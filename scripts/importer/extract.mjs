/**
 * PDF text extraction engine (pdf.js): column-first reconstruction of a page's
 * text runs.
 *
 * Runs identically in the browser and in Node (the tools harness): the worker
 * is only wired up when the module boots in Foundry (`wirePdfjs`); under Node
 * pdf.js falls back to its fake worker. Nothing here persists; callers
 * receive plain strings and decide caching.
 */
import { OPS } from "../../vendor/pdfjs/pdf.mjs";
import { openPdf } from "../lib/pdf.mjs";
import { BOOKS } from "./books.mjs";
import { liveDoc } from "./book-handle.mjs";
import { plainMarks } from "./printed-marks.mjs";
import { printKey } from "./printed-name.mjs";
import { TRACE_PITCH, storeyCrops, traceStoreys, traceWalls, wallTraceInputs } from "./wall-trace.mjs";

const FAMILY_BODY_PT = 9.5; // the body size every size test in the engine is calibrated to
const FOOTER_BAND = 32; // pt from page bottom: the stop for a document too short to profile
const FOOTER_ZONE_SHARE = 0.05; // the strip furniture can live in, as a share of trim height
const FOOTER_LINE_RUNS = 4; // a folio or running foot is a few runs wide; a line of type is many
const FOOTER_SHARE = 0.7; // a furniture line prints on this share of its parity's pages
const PROFILE_PAGES = 24; // pages sampled to learn a document's furniture
const PROFILE_MIN_RUNS = 20; // runs that make a page evidence rather than a plate
const PROFILE_MIN_PAGES = 3; // sampled pages a parity needs before its profile is trusted

/** A stone's sixths. */
const SIXTHS = 6;
/** What a component is called, and the bracket opened after it. */
const SPOIL_NAME = String.raw`(?<name>[A-Za-z][A-Za-z' -]*)\(`;
const SPOIL_COST = String.raw`(?<cost>\d[\d,]*)\s*gp`;
/** Its effects, brackets inside them included, up to the closing bracket; or, where the page prints none, to the next bullet, sentence or end. */
const SPOIL_EFFECTS = String.raw`(?:(?:,(?<effects>(?:[^()•]|\([^)]*\))+))?\)|,(?<unclosed>[^()•]+?)(?=•|$|\s[A-Z]))`;
/** Its weight: stone, sixths or both, the unit long, short, misspaced or left out. */
const SPOIL_WEIGHT = String.raw`(?:(?<stone>\d+)(?![\d/])\s*)?(?:(?<part>\d)\/(?<of>\d+)\s*)?(?:stone|st\.?|t s)?`;
/** The ways a component is printed: weight first, price first, told in a sentence with no weight, and price last with no weight. */
const SPOIL_FORMS = [
  String.raw`${SPOIL_NAME}${SPOIL_WEIGHT},\s*${SPOIL_COST}${SPOIL_EFFECTS}`,
  String.raw`${SPOIL_NAME}${SPOIL_COST},\s*${SPOIL_WEIGHT}${SPOIL_EFFECTS}`,
  String.raw`(?<whose>[A-Z][a-z ]+?) can also be harvested for an? ${SPOIL_NAME}${SPOIL_COST}${SPOIL_EFFECTS}`,
  String.raw`${SPOIL_NAME}(?<effects>[^()\d]+),\s*${SPOIL_COST}\)`,
  // ratchet-ok: the layout of a printed component list, its units and brackets; built from strings, so the check does not see it
].map((form) => new RegExp(form, "gu"));

/**
 * The spoil components a text lists, in page order: `name (weight, cost, effects)` and the ways the
 * page departs from it. `weight6` is 0 where no weight is printed, and `effects` is the list as printed.
 * @param {string} text
 * @returns {{name: string, weight6: number, cost: number, effects: string}[]}
 */
export function spoilsIn(text) {
  return SPOIL_FORMS.flatMap((form) => [...text.matchAll(form)])
    .toSorted((a, b) => a.index - b.index)
    .map(({ groups = {} }) => {
      const { name = "", whose, stone = "0", part, of = "", cost = "", effects, unclosed = "" } = /** @type {Record<string, string|undefined>} */ (groups);
      return {
        name: name.trim() + (whose ? ` (${whose})` : ""),
        weight6: Number(stone) * SIXTHS + (part ? sixthsOf(Number(part), of) : 0),
        cost: Number(cost.replaceAll(",", "")),
        effects: (effects ?? unclosed).trim(),
      };
    });
}

/**
 * A printed fraction of a stone in sixths; a whole number run into its fraction (`a/b6`) reads as `a b/6`.
 * @param {number} part
 * @param {string} of
 */
function sixthsOf(part, of) {
  return of.length > 1 ? part * SIXTHS + Number(of.charAt(0)) : Math.round((part * SIXTHS) / Number(of));
}

/**
 * Open a PDF. `book` names the registry row the file is being read as, so the
 * document carries that book's declared typography (`useTypography`) from its
 * first page read; a caller that learns the book only after opening tags it
 * itself.
 * @returns {Promise<{doc: {numPages: number}, numPages: number, title: string}>}
 */
export async function openBook(data, { book = null } = {}) {
  const opened = await openPdf(data);
  if (book) useTypography(opened.doc, book);
  return opened;
}

/**
 * The strip furniture can occupy, as a share of the trim. Proportional to page
 * height, since a fixed distance misses the folio on a larger page and reaches
 * type on a smaller one.
 */
const footerZone = (height) => Math.max(FOOTER_BAND, height * FOOTER_ZONE_SHARE);

/**
 * A footer line's identity: page parity, baseline, type size. Parity because
 * furniture mirrors recto to verso; type size because a last line of type can
 * land within a point of the folio's baseline.
 */
const footerKey = (pageNo, it) => `${pageNo % 2}@${it.transform[5].toFixed(1)}@${it.height.toFixed(1)}`;

/**
 * A page's non-empty text runs, coincident duplicates removed.
 *
 * Faux-bold headings and folios are double-struck: the same glyph painted twice
 * at the same coordinates. Dropping exact (str,x,y) coincidences makes a
 * heading read once and a folio count as one run, which the footer profile's
 * width test depends on. Runs before the footer test so compiler and runtime
 * dedupe identically.
 */
export function textRuns(content) {
  const seen = new Set();
  const runs = [];
  // pdf.js sets a tight word space as its own zero-width " " item and marks a
  // line end with an empty one. Neither is a run; the boundary is kept on the
  // run that follows (`spaceBefore`) so a joiner can restore the space.
  let spaceBefore = false;
  for (const it of content.items) {
    if (typeof it.str !== "string") continue;
    if (!it.str.trim()) {
      spaceBefore = true;
      continue;
    }
    const key = `${it.str}|${it.transform[4].toFixed(1)}|${it.transform[5].toFixed(1)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (spaceBefore) it.spaceBefore = true;
    spaceBefore = false;
    runs.push(it);
  }
  return runs;
}

/** How many runs each footer key carries on one page. */
function footerLines(pageNo, runs, zone) {
  const per = new Map();
  for (const it of runs) {
    if (it.transform[5] > zone) continue;
    const key = footerKey(pageNo, it);
    per.set(key, (per.get(key) ?? 0) + 1);
  }
  return per;
}

/**
 * The pages a profile is built from: consecutive pairs spread through the
 * document, so both page parities are sampled (an even stride lands on one).
 * Derived from the page count alone, so the compiler and the runtime executor
 * learn the same profile.
 */
function profilePages(numPages) {
  const pairs = Math.max(1, Math.min(Math.ceil(numPages / 2), Math.floor(PROFILE_PAGES / 2)));
  const out = new Set();
  for (let i = 0; i < pairs; i++) {
    const p = 1 + Math.round((i * (numPages - 1)) / Math.max(1, pairs - 1));
    out.add(p);
    out.add(p < numPages ? p + 1 : p - 1);
  }
  return [...out].filter((p) => p >= 1 && p <= numPages).sort((a, b) => a - b);
}

/** Footer profiles, one per open document; the promise is cached so concurrent page reads share one sampling pass. */
const profiles = new WeakMap();

/**
 * Which lines of this document are page furniture.
 *
 * Furniture is what repeats: a folio or running foot prints on nearly every
 * page of its parity, on one baseline, in one size, a few runs wide. Both
 * tests are needed: recurrence alone cannot separate a justified block that
 * bottoms out on a fixed grid from the folio, and thinness alone calls every
 * short line furniture.
 *
 * @returns `{ keys, parity }` — the footer keys to drop, and per page parity
 *          whether the sample is enough to trust them.
 */
async function footerProfile(doc) {
  if (profiles.has(doc)) return profiles.get(doc);
  const job = (async () => {
    const evidence = [0, 0];
    const found = [0, 0];
    const lines = new Map();
    for (const p of profilePages(doc.numPages)) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const runs = textRuns(await page.getTextContent());
      // A plate or blank leaf says nothing about where furniture sits.
      if (runs.length < PROFILE_MIN_RUNS) continue;
      evidence[p % 2]++;
      for (const [key, n] of footerLines(p, runs, footerZone(vp.height))) {
        const rec = lines.get(key) ?? { pages: 0, widest: 0 };
        rec.pages++;
        rec.widest = Math.max(rec.widest, n);
        lines.set(key, rec);
      }
    }
    const keys = new Set();
    for (const [key, rec] of lines) {
      const seen = evidence[+key[0]];
      if (seen < PROFILE_MIN_PAGES) continue;
      if (rec.widest > FOOTER_LINE_RUNS) continue;
      if (rec.pages < seen * FOOTER_SHARE) continue;
      keys.add(key);
      found[+key[0]]++;
    }
    // A parity sampled well and yielding no furniture line keeps the flat band:
    // trusting its empty profile would leak a folio into every page.
    return {
      keys,
      parity: [
        evidence[0] >= PROFILE_MIN_PAGES && found[0] > 0,
        evidence[1] >= PROFILE_MIN_PAGES && found[1] > 0,
      ],
    };
  })();
  profiles.set(doc, job);
  return job;
}

/**
 * Mark an opened document with its book's declared typography (`typography`
 * on the registry row), where the row declares one. `bodyPt` scales every
 * run's height by `FAMILY_BODY_PT / bodyPt`, since every size test is
 * calibrated to the family body size; `glyphs` maps a book's ligature code
 * points to the letters they stand for; `footless` says its pages print no
 * footer, so a last line of type is never taken for one. All apply in `pageItems`, so the
 * compiler and the runtime read one book identically; each calls this once
 * when it opens a book by its id. A document with no declaration is untouched.
 */
export function useTypography(doc, bookId) {
  const typography = BOOKS[bookId]?.typography;
  if (typography) doc.acksTypography = typography;
  return doc;
}

/** A run's text with its book's ligature code points put back as letters. */
function mapGlyphs(str, glyphs) {
  let out = "";
  for (const ch of str) out += glyphs[ch] ?? ch;
  return out;
}

/** @typedef {{str: string, x: number, y: number, w: number, h: number, alias: string, sp: boolean, lig?: boolean}} Item one run of a page's text: `alias` its font's name in the document, `sp` whether a space comes before it, `lig` a run that is nothing but a ligature */

/**
 * All positioned text items of a page (top-origin y), furniture filtered.
 * @returns {Promise<{items: Item[], width: number, height: number, typography?: object}>}
 */
export async function pageItems(doc, pageNo) {
  const page = await doc.getPage(pageNo);
  const vp = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const profile = await footerProfile(doc);
  const runs = textRuns(content);
  const zone = footerZone(vp.height);
  const lines = footerLines(pageNo, runs, zone);
  const profiled = profile.parity[pageNo % 2];
  const typography = /** @type {Typography} */ (doc.acksTypography ?? {});
  const { glyphs, bodyPt = 0, strays, splitDigits } = typography;
  const hScale = bodyPt > 0 ? FAMILY_BODY_PT / bodyPt : 1;
  const stray = await strayRuns(/** @type {PageSource} */ (doc), strays, Number(pageNo));
  const items = runs
    .filter((it) => {
      if (stray(/** @type {TextRun} */ (it))) return false;
      // The retailer's order stamp is not on a repeatable baseline, so it is dropped wherever it lands.
      if (ORDER_STAMP.test(it.str)) return false;
      if (it.transform[5] > zone || typography.footless) return true;
      // No profile (too short a document, or an unrecognised parity): the flat band is the only stop.
      if (!profiled) return it.transform[5] > FOOTER_BAND;
      const key = footerKey(pageNo, it);
      // A footer line carrying a whole line of type on this page is a collision: keep the line.
      return !(profile.keys.has(key) && lines.get(key) <= FOOTER_LINE_RUNS);
    })
    .map((it) => ({
      str: plainMarks(String(glyphs ? mapGlyphs(it.str, glyphs) : it.str)),
      x: it.transform[4],
      y: vp.height - it.transform[5],
      w: it.width,
      h: it.height * hScale,
      alias: it.fontName,
      sp: it.spaceBefore === true,
      // A run printed up the page, for a reader of cells: it takes its width in height.
      ...(it.transform[0] === 0 && it.transform[1] > 0 ? { up: true } : {}),
      // A run that is nothing but a ligature, for `fuseRuns`.
      ...(glyphs && it.str && (LIGATURES.has(it.str) || [...it.str].every((ch) => /^[a-z]+$/.test(glyphs[ch] ?? "")))
        ? { lig: true }
        : {}),
    }));
  const placed = fuseRuns(closeFigures(/** @type {TextRun[]} */ (/** @type {unknown} */ (items)), splitDigits), typography);
  // The page box rides on the items for an extraction's `turn` (table-extract.mjs), out of sight of a comparison or a copy.
  Object.defineProperty(placed, "box", { value: { width: vp.width, height: vp.height } });
  return {
    items: placed,
    width: vp.width,
    height: vp.height,
    // The book's declared measures (paragraph gap, leading, body top) ride with the page.
    ...(doc.acksTypography ? { typography } : {}),
  };
}

/**
 * One run, or two where it opens with a figure (digits and thousands commas),
 * one space and then more text: the figure and the rest, each placed by its
 * share of the run's width. A run that is only a figure, or opens with a word,
 * is returned whole.
 */
function splitFigureRun(it) {
  const s = it.str;
  let n = 0;
  while (n < s.length && ((s[n] >= "0" && s[n] <= "9") || (s[n] === "," && n > 0))) n++;
  if (n === 0 || s[n] !== " " || !s.slice(n + 1).trim()) return [it];
  const rest = s.slice(n + 1);
  const share = (s.length - rest.length) / s.length;
  return [
    { ...it, str: s.slice(0, n), w: (it.w ?? 0) * (n / s.length) },
    { ...it, str: rest, x: it.x + (it.w ?? 0) * share, w: (it.w ?? 0) * (rest.length / s.length), sp: true },
  ];
}

/** The spaces inside a figure: never the one before a whole price, nor before a throw set after a bonus. */
const SPLIT_FIGURE = [
  /(?<=\d)(?<!\+\d(?= \d\+)) (?=\d)(?!\d{2,3},\d{3})/gu,
  /(?<=\d) (?=[a-z]\d|[*,.:)’”]|\+(?! )|\/\S|-(?:\d|$))/gu,
  /(?<=\d) (?=\+ \d)|(?<=\d \+) (?=\d)/gu,
  /(?<=(?:^|[A-Z] )-) (?=\d)/gu,
];

/** The short ending set apart from a figure, with the space before it. */
const FIGURE_ENDING = /(?<=\d) [a-z]{1,3}(?![a-z])/gu;

/** @typedef {{str: string, transform: number[]}} TextRun */
/**
 * What a book's text layer is set like (`REGISTRY`'s `typography`), as far as `pageItems` reads it.
 * @typedef {{glyphs?: Record<string, string>, bodyPt?: number, strays?: {page: number, keys: string[]}, splitDigits?: {endings: string[]}, ligatureRuns?: boolean, labelColon?: boolean, figureRuns?: boolean, footless?: boolean}} Typography
 */
/** @typedef {{getPage: (page: number) => Promise<{getTextContent: () => Promise<object>}>}} PageSource */

/**
 * A run's figures closed up; `endings` are the ones the book sets apart.
 * @type {(text: string, endings: string[]) => string}
 */
const closeDigits = (text, endings) => SPLIT_FIGURE.reduce(
  (closed, space) => closed.replaceAll(space, ""),
  text.replaceAll(FIGURE_ENDING, (/** @type {string} */ set) => (endings.includes(set.slice(1)) ? set.slice(1) : set)),
);

/**
 * The runs of a book whose figures are set with spaces between their digits (`splitDigits`), closed within a run, never across two.
 * @param {TextRun[]} items
 * @param {{endings: string[]}|undefined} splitDigits
 */
const closeFigures = (items, splitDigits) => (splitDigits ? items.map((it) => ({ ...it, str: closeDigits(it.str, splitDigits.endings) })) : items);

/** @type {(it: TextRun) => string} */
const placeKey = (it) => `${it.str}|${it.transform[4].toFixed(1)}|${it.transform[5].toFixed(1)}`;

/**
 * The runs of each open document's placeholder page, as `placeKey`s.
 * @type {WeakMap<PageSource, Promise<Set<string>>>}
 */
const templates = new WeakMap();

/**
 * The test for a run the page does not show: its text answers to one of `keys`, or it stands on the placeholder `page` in the same place.
 * @param {PageSource} doc
 * @param {{page: number, keys: string[]}|undefined} strays
 * @param {number} pageNo
 * @returns {Promise<(it: TextRun) => boolean>}
 */
async function strayRuns(doc, strays, pageNo) {
  if (!strays) return () => false;
  const { page, keys } = strays;
  const placesOf = async () => new Set(/** @type {TextRun[]} */ (textRuns(await (await doc.getPage(page)).getTextContent())).map(placeKey));
  const held = templates.get(doc) ?? placesOf();
  templates.set(doc, held);
  const template = pageNo === page ? new Set() : await held;
  return (it) => template.has(placeKey(it)) || keys.includes(printKey(it.str));
}

/** The standard ligatures a text layer sets as a run of their own. */
const LIGATURES = new Set(["fi", "fl", "ff", "ffi", "ffl"]);

/**
 * Two run shapes a book's text layer may set, put back the way a reader sees
 * the line. `ligatureRuns`: each ligature is a run of its own, so a word
 * arrives in pieces; a ligature run rejoins the run it touches on either side
 * unless a word space opens between them. `labelColon`: a label's colon is set
 * with the value, so no label ends in one; the colon moves onto the touching
 * run before it. Touching is a gap under 1.5pt on one baseline. Items keep
 * their order; a run absorbed into another, or left empty, goes.
 * `figureRuns`: a table cell that sets a right-aligned figure and the word cell
 * beside it in one text object arrives as one run opening with the figure; it
 * splits at the space after the figure into two runs, the word run starting
 * where its characters stand in the run's width.
 */
function fuseRuns(items, { ligatureRuns = false, labelColon = false, figureRuns = false } = {}) {
  const strip = ({ lig: _lig, ...it }) => it;
  if (figureRuns) items = items.flatMap(splitFigureRun);
  if (!ligatureRuns && !labelColon) return items.map(strip);
  const TOUCH = 1.5;
  const gone = new Set();
  const lines = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const ln = lines[lines.length - 1];
    if (ln && Math.abs(ln[0].y - it.y) <= 0.8) ln.push(it);
    else lines.push([it]);
  }
  for (const line of lines) {
    let prev = line[0];
    let ligEnd = !!prev.lig;
    for (let i = 1; i < line.length; i++) {
      const cur = line[i];
      const gap = cur.x - (prev.x + (prev.w ?? 0));
      const touching = Math.abs(gap) < TOUCH;
      if (ligatureRuns && touching && !cur.sp && (cur.lig || ligEnd)) {
        prev.str += cur.str;
        prev.w = cur.x + (cur.w ?? 0) - prev.x;
        ligEnd = !!cur.lig;
        gone.add(cur);
        continue;
      }
      if (labelColon && touching && cur.str.startsWith(":") && prev.str.trim() && !/:$/.test(prev.str)) {
        const cw = (cur.w ?? 0) / cur.str.length;
        prev.str += ":";
        prev.w = (prev.w ?? 0) + cw;
        cur.str = cur.str.slice(1);
        cur.x += cw;
        cur.w = (cur.w ?? 0) - cw;
        if (!cur.str) {
          gone.add(cur);
          continue;
        }
      }
      prev = cur;
      ligEnd = !!cur.lig;
    }
  }
  return items.filter((it) => !gone.has(it)).map(strip);
}

/**
 * Ordered text runs containing any of the given codepoints, with their fill
 * colors, from the page's operator list. Stream order is deterministic per
 * printing, and run indexes are stable because only runs containing the target
 * codepoints are counted (a retailer's watermark never contains them). Used by
 * the executor's glyphColor instruction and by the compiler to choose pick
 * indexes.
 */
export async function glyphColorRuns(doc, pageNo, codepoints) {
  doc = await liveDoc(doc);
  const want = new Set(codepoints.map((c) => (typeof c === "number" ? c : c.codePointAt(0))));
  const page = await doc.getPage(pageNo);
  const vp = page.getViewport({ scale: 1 });
  const ops = await page.getOperatorList();
  let fill = null;
  let tx = 0;
  let ty = 0;
  const runs = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === OPS.setFillRGBColor) {
      fill = typeof args?.[0] === "string" ? args[0] : Array.isArray(args) || ArrayBuffer.isView(args) ? `rgb(${[...args].join(",")})` : String(args);
    } else if (fn === OPS.setTextMatrix) {
      tx = args[4];
      ty = args[5];
    } else if (fn === OPS.moveText) {
      tx += args[0];
      ty += args[1];
    } else if (fn === OPS.showText) {
      let text = "";
      let hit = false;
      for (const g of args?.[0] ?? []) {
        if (g && typeof g === "object" && typeof g.unicode === "string") {
          text += g.unicode;
          if (want.has(g.unicode.codePointAt(0))) hit = true;
        }
      }
      if (hit) runs.push({ text, fill, x: tx, y: vp.height - ty });
    }
  }
  return runs;
}

/** The index of the column whose left edge `x` falls at or after (within 5pt). */
export const colOf = (x, cols) => {
  let best = 0;
  for (let i = 0; i < cols.length; i++) if (x >= cols[i] - 5) best = i;
  return best;
};

/* -------------------------------------------- */
/*  Page artwork                                */
/* -------------------------------------------- */

/**
 * A page's object by name, or null when it does not arrive within `waitMs`.
 * An object pdf.js caches for the whole document (an image an earlier page
 * painted, a font, a Type3 glyph) is named `g_…` and delivered to the
 * document's `commonObjs`, every other to the page's `objs` (pdf.js's own
 * rule). A `get` with a callback waits for its name and never throws, so
 * asking the wrong store spends the whole wait and answers null.
 *
 * @param {object} page a pdf.js page whose operator list has been read
 * @param {string} name an object name from that operator list
 * @param {number} waitMs
 */
export function pageObject(page, name, waitMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), waitMs);
    const done = (value) => {
      clearTimeout(timer);
      resolve(value ?? null);
    };
    try {
      (name.startsWith("g_") ? page.commonObjs : page.objs).get(name, done);
    } catch {
      done(null);
    }
  });
}

/**
 * How long one page image may take to arrive before it is reported
 * unavailable, in milliseconds. An image pdf.js cannot decode arrives as null
 * at once, so the wait is spent only on one still decoding.
 */
const ART_WAIT_MS = 10000;

/** Image XObjects painted on a page: [{ name, width, height, kind, img }]. An image that never arrives is left out. */
export async function pageArtInfo(doc, pageNo) {
  doc = await liveDoc(doc);
  const page = await doc.getPage(pageNo);
  const ops = await page.getOperatorList();
  const names = new Set();
  for (let i = 0; i < ops.fnArray.length; i++) {
    if (ops.fnArray[i] === OPS.paintImageXObject) names.add(ops.argsArray[i][0]);
  }
  const out = [];
  for (const name of names) {
    const img = await pageObject(page, name, ART_WAIT_MS);
    if (img) out.push({ name, width: img.width, height: img.height, kind: img.kind, img });
  }
  return out;
}

/**
 * Placed image rectangles from a page's operator list: a pure operator walk
 * that waits on no object. Top-origin y like `pageItems`. The offline compiler
 * uses placement to associate an entry with the illustration printed inside
 * its claimed region.
 *
 * @param {object} page a pdf.js page
 * @returns {Promise<{name: string, x: number, y: number, w: number, h: number}[]>}
 */
export async function placementsOfPage(page) {
  const vp = page.getViewport({ scale: 1 });
  const ops = await page.getOperatorList();
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const out = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(ctm, ops.argsArray[i]);
    else if (fn === OPS.paintImageXObject) {
      // The image paints as the unit square through the CTM.
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [
        ctm[0] * x + ctm[2] * y + ctm[4],
        ctm[1] * x + ctm[3] * y + ctm[5],
      ]);
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      out.push({
        name: ops.argsArray[i][0],
        x: Math.min(...xs),
        y: vp.height - Math.max(...ys),
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
      });
    }
  }
  return out;
}

/**
 * Placed image rectangles of one page (`placementsOfPage`). A shelved book's
 * handle answers from the placements saved with its text when it holds the
 * page's (`savedPlacements`), and then the boxes alone: an image pdf.js keeps
 * for the whole document is named by the open that loaded it, so a name is not
 * saved. Any other document, and a saved text that lacks the page, takes the
 * live document, whose answer carries the names.
 */
export async function pageArtPlacements(doc, pageNo) {
  const saved = await doc?.savedPlacements?.(pageNo);
  if (saved) return saved;
  doc = await liveDoc(doc);
  return placementsOfPage(await doc.getPage(pageNo));
}

/**
 * The one placement of `placements` within `slack` points of `box` on every
 * edge, or null when none is or more than one is. Pure. A book-art extraction's
 * box selects its picture this way, so two pictures of one size on a page are
 * told apart by where they print.
 *
 * @param {{x: number, y: number, w: number, h: number}[]} placements
 * @param {{x: number, y: number, w: number, h: number}} box
 * @param {number} [slack]
 * @returns {object|null}
 */
export function placementAt(placements, box, slack = 2) {
  if (!box) return null;
  const held = (placements ?? []).filter(
    (p) =>
      Math.abs(p.x - box.x) <= slack &&
      Math.abs(p.y - box.y) <= slack &&
      Math.abs(p.x + p.w - (box.x + box.w)) <= slack &&
      Math.abs(p.y + p.h - (box.y + box.h)) <= slack,
  );
  return held.length === 1 ? held[0] : null;
}

/**
 * A book-art picture found by its placement box and verified by its decoded
 * size: `{img}` (the pdf.js image object), or `{reason}`: "box" when the box
 * selects no placement or more than one, "size" when the picture decodes at
 * another size (another printing), "decode" when it never arrives. The box is
 * checked against `pageArtPlacements` (a handle's saved boxes when it holds the
 * page), then selected again among the live page's named placements, and only
 * that one object is fetched. The name is used within this read and never
 * returned. Needs no canvas, so it runs under Node as in the browser.
 *
 * @param {object} doc a session document or book handle
 * @param {number} pageNo
 * @param {{box: {x: number, y: number, w: number, h: number}, size: {w: number, h: number}}} want
 * @returns {Promise<{img: object}|{reason: string}>}
 */
export async function placedPicture(doc, pageNo, { box, size } = {}) {
  const hit = placementAt(await pageArtPlacements(doc, pageNo), box);
  if (!hit) return { reason: "box" };
  const page = await (await liveDoc(doc)).getPage(pageNo);
  // Saved boxes carry no name, so the live page's own walk (its operator list cached by pdf.js) names the picture.
  const named = placementAt(await placementsOfPage(page), box);
  if (!named?.name) return { reason: "box" };
  const img = await pageObject(page, named.name, ART_WAIT_MS);
  if (!img) return { reason: "decode" };
  if (img.width !== size?.w || img.height !== size?.h) return { reason: "size" };
  return { img };
}

/**
 * A book-art crop `{x0, y0, x1, y1}` (top-origin page points) as the
 * `{x, y, w, h}` box the page renderers take. Pure.
 */
export const cropBox = (crop) => ({ x: crop.x0, y: crop.y0, w: crop.x1 - crop.x0, h: crop.y1 - crop.y0 });

/**
 * The pixels to a point a book-art crop is drawn at: its short side reaches 512
 * pixels, its long side stays under 2048, and it is drawn at 2 to 8.
 * @param {{x0: number, y0: number, x1: number, y1: number}} crop
 * @returns {number}
 */
export function cropScale({ x0, y0, x1, y1 }) {
  const [short = 1, long = 1] = [x1 - x0, y1 - y0].sort((a, b) => a - b);
  return Math.max(2, Math.min(8, 512 / short, 2048 / long));
}

/**
 * Pick the page's illustration: exclude page-background rasters (very wide)
 * and ornament strips (extreme aspect), take the largest remainder above a
 * minimum size. Returns the info entry or null.
 */
export function pickArt(infos) {
  return (
    infos
      .filter((i) => i.width >= 200 && i.height >= 200 && i.width < 1500)
      .filter((i) => i.width / i.height < 3 && i.height / i.width < 3)
      .sort((a, b) => b.width * b.height - a.width * a.height)[0] ?? null
  );
}

/**
 * Extract a region of the rendered page as a PNG blob (browser only). Used
 * when the cookbook ships a placement box: a render paints the box as printed
 * and needs no image object to arrive by name.
 */
export async function extractPageArtRegion(doc, pageNo, box) {
  if (typeof document === "undefined") return null;
  doc = await liveDoc(doc);
  const page = await doc.getPage(pageNo);
  const scale = 2;
  const vp = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = vp.width;
  canvas.height = vp.height;
  // Raced against a timeout: a render waiting on an undecodable image degrades to "no art".
  const task = page.render({ canvasContext: canvas.getContext("2d"), viewport: vp, operationsFilter: await unstamped(page, "display") });
  const done = await Promise.race([
    task.promise.then(() => true),
    new Promise((r) => setTimeout(() => r(false), 20000)),
  ]);
  if (!done) {
    try {
      task.cancel();
    } catch {
      /* already settled */
    }
    return null;
  }
  const sx = Math.max(0, Math.round(box.x * scale));
  const sy = Math.max(0, Math.round(box.y * scale));
  const sw = Math.min(canvas.width - sx, Math.round(box.w * scale));
  const sh = Math.min(canvas.height - sy, Math.round(box.h * scale));
  if (sw < 8 || sh < 8) return null;
  const out = document.createElement("canvas");
  out.width = sw;
  out.height = sh;
  out.getContext("2d").drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  const blob = await new Promise((resolve) => out.toBlob(resolve, "image/png"));
  return blob ? { blob, width: sw, height: sh } : null;
}

/** The line a retailer stamps on every page: the buyer's name and order number. */
const ORDER_STAMP = /Order #\d+/;

/** @typedef {{getOperatorList: (o: {intent: string}) => Promise<{fnArray: number[], argsArray: unknown[][]}>}} Drawn */

/**
 * What to draw of a page so that the buyer's stamp stays out of a picture
 * players see: a filter over its drawing steps, null where the page bears none.
 * @param {unknown} page
 * @param {"print"|"display"} intent the intent the page is then rendered with
 * @returns {Promise<((step: number) => boolean)|null>}
 */
async function unstamped(page, intent) {
  const { fnArray, argsArray } = await /** @type {Drawn} */ (page).getOperatorList({ intent });
  const text = /** @type {number} */ (OPS.showText);
  const stamps = new Set(fnArray.flatMap((fn, i) => {
    const glyphs = /** @type {{unicode?: string}[]} */ (fn === text && Array.isArray(argsArray[i]?.[0]) ? argsArray[i][0] : []);
    return ORDER_STAMP.test(glyphs.map((g) => g.unicode ?? "").join("")) ? [i] : [];
  }));
  return stamps.size ? (step) => !stamps.has(step) : null;
}

/**
 * Render a crop of a page as a map picture, turned upright (browser only).
 * `frame` is `sceneFrame(extraction)` and the only authority on size and turn: the
 * crop is rendered into a canvas of the frame's cut size through an offset
 * viewport, so nothing outside the crop is painted, then drawn through the
 * frame's transform. WebP where the browser encodes it, PNG otherwise.
 *
 * @param {{x: number, y: number}} crop the extraction's crop, in page points
 * @param {{scale: number, cut: {w: number, h: number}, width: number, height: number}} frame
 * @param {number[]} matrix `turnMatrix(frame)`
 * @returns {Promise<{blob: Blob, width: number, height: number, ext: string}|null>}
 */
export async function extractPageMap(doc, pageNo, crop, frame, matrix) {
  if (typeof document === "undefined") return null;
  doc = await liveDoc(doc);
  const page = await doc.getPage(pageNo);
  const vp = page.getViewport({ scale: frame.scale, offsetX: -crop.x * frame.scale, offsetY: -crop.y * frame.scale });
  const cut = document.createElement("canvas");
  cut.width = frame.cut.w;
  cut.height = frame.cut.h;
  // The print intent: a display render is paced by animation frames, which a
  // background tab is never given. The timeout race is longer than the
  // illustration crop's, since a map crop is several times its pixels.
  const task = page.render({ canvasContext: cut.getContext("2d"), viewport: vp, intent: "print", operationsFilter: await unstamped(page, "print") });
  const done = await Promise.race([
    task.promise.then(() => true),
    new Promise((r) => setTimeout(() => r(false), 90000)),
  ]);
  if (!done) {
    try {
      task.cancel();
    } catch {
      /* already settled */
    }
    return null;
  }
  const out = document.createElement("canvas");
  out.width = frame.width;
  out.height = frame.height;
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.setTransform(...matrix);
  ctx.drawImage(cut, 0, 0);
  const blob = await new Promise((resolve) => out.toBlob(resolve, "image/webp", 0.92));
  if (!blob) return null;
  return { blob, width: out.width, height: out.height, ext: blob.type === "image/webp" ? "webp" : "png" };
}

/**
 * Render a crop of a page to gray for a wall trace (browser only): one byte
 * per pixel, top-left first, at `scale` pixels to the page point and never
 * turned. Rendered with the print intent and raced against a timeout, as in
 * `extractPageMap`.
 *
 * @param {{x: number, y: number, w: number, h: number}} crop the extraction's crop, in page points
 * @returns {Promise<{gray: Uint8Array, width: number, height: number}|null>}
 */
export async function extractPageGray(doc, pageNo, crop, scale) {
  if (typeof document === "undefined") return null;
  doc = await liveDoc(doc);
  const page = await doc.getPage(pageNo);
  const vp = page.getViewport({ scale, offsetX: -crop.x * scale, offsetY: -crop.y * scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(crop.w * scale);
  canvas.height = Math.round(crop.h * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvasContext: ctx, viewport: vp, intent: "print" });
  const done = await Promise.race([
    task.promise.then(() => true),
    new Promise((r) => setTimeout(() => r(false), 90000)),
  ]);
  if (!done) {
    try {
      task.cancel();
    } catch {
      /* already settled */
    }
    return null;
  }
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const gray = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114 + 500) / 1000;
  return { gray, width: canvas.width, height: canvas.height };
}

/**
 * Trace a scene extraction's walls off the page itself (browser only): the crop,
 * or on a plan of storeys every storey's crop, rendered to gray at
 * `TRACE_PITCH` pixels to the drawn cell (`extractPageGray`) and read by
 * `traceWalls` or `traceStoreys`. Returns `{walls, digest}`, or null when a
 * render failed; throws where the trace does. Takes the live document, so a
 * shelved book's handle opens the PDF for it.
 *
 * @param {object} extraction a compiled scene extraction carrying `walls` and a square `grid`
 */
export async function traceExtractionWalls(doc, extraction) {
  const scale = TRACE_PITCH / Number(extraction.grid?.box?.w);
  const crops = [extraction.crop, ...storeyCrops(extraction)];
  const images = [];
  for (const crop of crops) images.push(await extractPageGray(doc, extraction.page, crop, scale));
  if (images.some((image) => !image)) return null;
  return crops.length > 1 ? traceStoreys(images, extraction, scale) : traceWalls(images[0], extraction, scale);
}

/**
 * A scene extraction's traced walls: the ones saved with the book's text when its
 * handle holds a trace for this scene made from the same inputs
 * (`wallTraceInputs`), and otherwise a live trace of the page. A saved answer
 * is the live trace's exact value, so the map is the same either way; it needs
 * no render and no open. Any other document takes the live trace.
 *
 * @param {object} doc a session document: a handle, or a pdf.js document
 * @param {string} id the scene's cookbook id
 * @param {object} extraction a compiled scene extraction carrying `walls`
 * @param {typeof traceExtractionWalls} [trace] the live tracer
 * @returns {Promise<{traced: {walls: object[], digest: object}|null, saved: boolean}>} `traced` is null when a render failed
 */
export async function sceneWallTrace(doc, id, extraction, trace = traceExtractionWalls) {
  const saved = await doc?.savedWalls?.(id, wallTraceInputs(extraction));
  if (saved?.walls?.length) return { traced: saved, saved: true };
  return { traced: await trace(doc, extraction), saved: false };
}

/**
 * Encode a pdf.js image object (browser only; needs canvas): a bitmap, or raw
 * RGB or RGBA data; any other kind is null. WebP at 0.92 by default, alpha
 * kept (no background is painted), and PNG where WebP does not encode; `type`
 * asks for another format. Returns `{blob, width, height, ext}` or null.
 *
 * @param {object} img a pdf.js image object
 * @param {{type?: string}} [opts]
 */
export async function pictureBlob(img, { type = "image/webp" } = {}) {
  if (typeof document === "undefined" || !img) return null;
  const { width, height } = img;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0, width, height);
  } else if (img.data) {
    const rgba = new Uint8ClampedArray(width * height * 4);
    const d = img.data;
    if (img.kind === 3) {
      rgba.set(d.subarray(0, rgba.length));
    } else if (img.kind === 2) {
      for (let i = 0, j = 0; j < rgba.length; i += 3, j += 4) {
        rgba[j] = d[i];
        rgba[j + 1] = d[i + 1];
        rgba[j + 2] = d[i + 2];
        rgba[j + 3] = 255;
      }
    } else {
      return null; // exotic formats: extraction-direction territory
    }
    ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  } else {
    return null;
  }
  const encode = (as) => new Promise((resolve) => canvas.toBlob(resolve, as, 0.92));
  const blob = (await encode(type)) ?? (type === "image/png" ? null : await encode("image/png"));
  return blob ? { blob, width, height, ext: blob.type === "image/webp" ? "webp" : "png" } : null;
}

/**
 * Extract the page illustration as a PNG blob (browser only; needs canvas).
 * Handles pdf.js bitmap images and raw RGB/RGBA/gray data (`pictureBlob`).
 */
export async function extractPageArt(doc, pageNo, name = null) {
  if (typeof document === "undefined") return null;
  const infos = await pageArtInfo(doc, pageNo);
  // A shipped XObject name is a compile-time association and outranks the largest-image rule.
  const chosen = (name ? infos.find((i) => i.name === name) : null) ?? pickArt(infos);
  if (!chosen) return null;
  const art = await pictureBlob(chosen.img, { type: "image/png" });
  return art ? { blob: art.blob, width: art.width, height: art.height } : null;
}
