/**
 * Pictures retrieved from Wikimedia Commons at import, never shipped: a
 * register row names a file, the sha1 of the version it was chosen at, its
 * artist and its licence (`picture`), and this file asks Commons for that
 * version and prepares it for a world. Commons answers a cross-site request
 * from its API (with `origin=*`) and from the thumbnail host, so the Judge's
 * own browser fetches it.
 *
 * One API query names every file wanted and every version each one holds, so
 * a version replaced on Commons since the row was written is still found by
 * its sha1; a file whose pinned version is gone is refused, never swapped for
 * a version nobody chose. A refused or failed request is retried after the
 * wait the server asks for, a bounded number of times, and a picture that
 * still cannot be had is answered with a reason so the caller leaves its
 * document as it is.
 *
 * `preparePicture` trims the transparent margin, mirrors where the row says,
 * scales to a bounded size and encodes as webp, so what reaches the server is
 * the module's resize of the artist's picture, which the credit line says.
 */

/** The Commons API, asked with `origin=*` so a browser may read the answer. */
const API = "https://commons.wikimedia.org/w/api.php";

/** The width of the thumbnail asked for: one of the widths Commons renders ahead of time. */
export const COMMONS_WIDTH = 1920;

/** The longest side a prepared picture keeps, in pixels. */
export const PICTURE_MAX_SIDE = 1024;

/** The most parts one query is followed through: a bound on a continuation that never ends. */
const MAX_PARTS = 20;

/** The most titles one API query may name. */
const TITLES_PER_QUERY = 50;

/** How many times a refused request is retried, and the longest wait between tries, in milliseconds. */
const TRIES = 4;
const MAX_WAIT_MS = 20_000;

/** Each licence a row may name, with the address of its deed: what a credit links to. */
export const COMMONS_LICENCES = Object.freeze({
  "CC0 1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
});

/** The extensions of the files a row may name: pictures a browser decodes. */
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);

/** The namespace a file's page title opens with. */
const FILE_PREFIX = "File:";

/** A file's name as Commons writes it in a title: spaces as underscores. */
const titleOf = (file) => String(file ?? "").replaceAll(" ", "_");

/** The address of a file's own page on Commons: where its credit points. */
export const commonsFilePage = (file) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(titleOf(file))}`;

/** A file's name without its extension: the title a credit line shows. */
export const commonsFileTitle = (file) => String(file ?? "").replace(/\.[a-z0-9]+$/i, "");

/**
 * The file stem a document's picture is kept under in the art directory: the
 * document's id and the version its row pins, so a row that pins another
 * version is another file.
 */
export const pictureStem = (id, picture) => `${String(id).replaceAll(".", "-")}-${String(picture?.sha1 ?? "").slice(0, 8)}`;

/**
 * The artists of some pictures, in the order they first appear: each one's
 * name, the address a credit sends a reader to (the artist's page where the
 * row names one, else the picture's own page, which needs one picture),
 * which of the two it is, the pictures and their licences.
 *
 * @param {object[]} pictures register `picture` objects
 * @returns {{by: string, url: string, artistPage: boolean, pictures: object[], licences: string[]}[]}
 */
export function artistsOf(pictures) {
  const by = new Map();
  for (const picture of pictures ?? []) {
    if (!picture?.by) continue;
    const held = by.get(picture.by) ?? { by: picture.by, pictures: [], page: null };
    held.pictures.push(picture);
    held.page ??= picture.page ?? null;
    by.set(picture.by, held);
  }
  return [...by.values()].map(({ by: name, pictures: own, page }) => ({
    by: name,
    url: page ?? commonsFilePage(own[0].file),
    artistPage: Boolean(page),
    pictures: own,
    licences: [...new Set(own.map((p) => p.licence))],
  }));
}

/** An address with its query string cut off: Commons appends tracking parameters to the ones it returns. */
const bare = (url) => String(url ?? "").split("?", 1)[0];

/**
 * The problems of a register row's `picture`, with no request made: what the
 * compile refuses.
 *
 * @param {object} picture
 * @returns {string[]}
 */
export function pictureProblems(picture) {
  const out = [];
  const bad = (msg) => out.push(msg);
  if (!picture || typeof picture !== "object") return ["picture is not an object"];
  const known = new Set(["file", "sha1", "by", "page", "licence", "flip"]);
  for (const k of Object.keys(picture)) if (!known.has(k)) bad(`picture has the key ${JSON.stringify(k)}`);
  const file = typeof picture.file === "string" ? picture.file : "";
  const ext = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
  if (!file || /[/\\|#<>[\]{}]/.test(file) || !IMAGE_EXTENSIONS.has(ext)) bad("picture.file is no image file's name");
  if (typeof picture.sha1 !== "string" || !/^[0-9a-f]{40}$/.test(picture.sha1)) bad("picture.sha1 is no sha1");
  if (typeof picture.by !== "string" || !picture.by.trim()) bad("picture.by names no artist");
  if (picture.page != null && (typeof picture.page !== "string" || !picture.page.startsWith("https://commons.wikimedia.org/wiki/User:"))) bad("picture.page is no Commons user page");
  if (!Object.hasOwn(COMMONS_LICENCES, picture.licence)) bad("picture.licence is no licence this module links");
  if (picture.flip != null && picture.flip !== true) bad("picture.flip is not true");
  return out;
}

/** Waits `ms` milliseconds. */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A fetch that waits and tries again when the server refuses for load (429,
 * 503) or the request fails, honouring a `Retry-After` it is sent.
 *
 * @param {string} url
 * @param {function} fetchImpl
 * @param {function(number): Promise<void>} wait
 * @returns {Promise<Response|null>} the answer, or null when no try got one
 */
async function patientFetch(url, fetchImpl, wait) {
  for (let i = 0; i < TRIES; i++) {
    const resp = await fetchImpl(url).catch(() => null);
    if (resp?.ok) return resp;
    if (resp && ![429, 502, 503, 504].includes(resp.status)) return resp;
    if (i === TRIES - 1) return resp;
    const asked = Number(resp?.headers?.get?.("retry-after"));
    await wait(Math.min(MAX_WAIT_MS, Number.isFinite(asked) && asked > 0 ? asked * 1000 : 2000 * 2 ** i));
  }
  return null;
}

/**
 * The thumbnail address of each picture's pinned version, by file name, from
 * one API query per fifty files. A file Commons does not hold, or one none of
 * whose versions has the pinned sha1, is answered with a reason.
 *
 * @param {{file: string, sha1: string}[]} pictures
 * @param {object} [o]
 * @param {function} [o.fetchImpl]
 * @param {function(number): Promise<void>} [o.wait]
 * @returns {Promise<Map<string, {url: string}|{reason: string}>>}
 */
export async function pinnedVersions(pictures, { fetchImpl = (...a) => globalThis.fetch(...a), wait = sleep } = {}) {
  const out = new Map();
  const files = [...new Set(pictures.map((p) => p.file))];
  for (let i = 0; i < files.length; i += TITLES_PER_QUERY) {
    const batch = files.slice(i, i + TITLES_PER_QUERY);
    const query = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", origin: "*",
      prop: "imageinfo", iiprop: "url|sha1", iilimit: "50", iiurlwidth: String(COMMONS_WIDTH),
      titles: batch.map((f) => `${FILE_PREFIX}${titleOf(f)}`).join("|"),
    });
    // A query whose versions run past one answer's limit says how to continue; each part adds versions to the pages already named.
    const named = new Map();
    let answered = true;
    let next = {};
    let parts = 0;
    do {
      const resp = await patientFetch(`${API}?${new URLSearchParams({ ...Object.fromEntries(query), ...next })}`, fetchImpl, wait);
      const answer = resp?.ok ? await resp.json().catch(() => null) : null;
      if (!answer) {
        answered = false;
        break;
      }
      for (const page of answer.query?.pages ?? []) {
        const title = String(page.title ?? "");
        const key = titleOf(title.startsWith(FILE_PREFIX) ? title.slice(FILE_PREFIX.length) : title);
        const held = named.get(key);
        if (held) held.imageinfo = [...(held.imageinfo ?? []), ...(page.imageinfo ?? [])];
        else named.set(key, { ...page });
      }
      next = answer.continue ?? null;
    } while (next && ++parts < MAX_PARTS);
    for (const file of batch) {
      if (!answered) {
        out.set(file, { reason: "unreachable" });
        continue;
      }
      const page = named.get(titleOf(file));
      if (!page || page.missing || !Array.isArray(page.imageinfo)) {
        out.set(file, { reason: "missing" });
        continue;
      }
      for (const pin of pictures.filter((p) => p.file === file)) {
        const version = page.imageinfo.find((v) => v.sha1 === pin.sha1);
        out.set(`${file}#${pin.sha1}`, version?.thumburl ? { url: bare(version.thumburl) } : { reason: "version" });
      }
    }
  }
  return out;
}

/** The answer `pinnedVersions` gave for one picture. */
export const versionOf = (versions, picture) => versions.get(`${picture.file}#${picture.sha1}`) ?? versions.get(picture.file) ?? { reason: "missing" };

/**
 * The bounding box of the pixels an image's alpha shows, from its RGBA bytes:
 * `{x, y, w, h}`, or null for an image that shows none.
 *
 * @param {Uint8ClampedArray} rgba
 * @param {number} width
 * @param {number} height
 * @param {number} [threshold] the least alpha that counts as shown
 */
export function shownBox(rgba, width, height, threshold = 16) {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (rgba[row + x * 4 + 3] < threshold) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Fetch a picture's pinned version and prepare it: trimmed to what it shows,
 * mirrored where the row says, its longest side at most `PICTURE_MAX_SIDE`,
 * encoded as webp. Browser only (`createImageBitmap`, `OffscreenCanvas`).
 *
 * @param {string} url the thumbnail address `pinnedVersions` gave
 * @param {{flip?: boolean}} picture
 * @param {object} [o]
 * @param {function} [o.fetchImpl]
 * @param {function(number): Promise<void>} [o.wait]
 * @returns {Promise<{blob: Blob, ext: string}|{reason: string}>}
 */
export async function preparePicture(url, picture, { fetchImpl = (...a) => globalThis.fetch(...a), wait = sleep } = {}) {
  const resp = await patientFetch(url, fetchImpl, wait);
  if (!resp?.ok) return { reason: "unreachable" };
  const bitmap = await createImageBitmap(await resp.blob()).catch(() => null);
  if (!bitmap) return { reason: "decode" };
  const whole = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = whole.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  const box = shownBox(ctx.getImageData(0, 0, whole.width, whole.height).data, whole.width, whole.height);
  if (!box) return { reason: "decode" };
  const scale = Math.min(1, PICTURE_MAX_SIDE / Math.max(box.w, box.h));
  const out = new OffscreenCanvas(Math.max(1, Math.round(box.w * scale)), Math.max(1, Math.round(box.h * scale)));
  const draw = out.getContext("2d");
  draw.imageSmoothingQuality = "high";
  if (picture.flip) {
    draw.translate(out.width, 0);
    draw.scale(-1, 1);
  }
  draw.drawImage(whole, box.x, box.y, box.w, box.h, 0, 0, out.width, out.height);
  const blob = await out.convertToBlob({ type: "image/webp", quality: 0.9 });
  return blob?.size ? { blob, ext: blob.type === "image/webp" ? "webp" : "png" } : { reason: "decode" };
}
