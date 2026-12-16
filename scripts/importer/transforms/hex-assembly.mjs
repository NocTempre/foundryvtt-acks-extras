/**
 * Stage 2 transform: the merge of a region's held inputs into one output scene's
 * facts. `assembleRegion` takes the output row, the pictures held, the saved
 * decode of the region's base picture and each held carrier book's own places,
 * zones and links, and answers the one scene those facts make: the picture
 * order, the decoded base, and every place, zone and link on the output's frame.
 * It is the single owner of that merge. It opens no book, reads no file, holds
 * no Foundry global and takes no `ctx`; its inputs are plain data and it throws
 * on none of it.
 *
 * What it guards:
 * - **The base is taken whole or not at all.** The decode is used only when it
 *   was read from the picture the output's `decode` order puts first among the
 *   held and decodable (`pictureOrder().base`) and its stamp is the current one. Nothing is
 *   chosen per cell. Any other decode gives no base and a refusal that says why.
 * - **A book states only its own rows.** A row naming another adventure's row is
 *   refused (`foreign-row`), except a place's `sameAs` pair and a zone's or link
 *   end's `scene` when it names one of the output's inputs. A book stating
 *   terrain or routes is refused (`base-fact`): those come from the base alone.
 * - **Each contribution is read alone.** What a book's rows come to never
 *   depends on which other books are held. The one meeting is a place two or
 *   more held books print (a `sameAs` pair, or members of one `group`): they are
 *   one place, standing at the point of the latest printing (`laterBook`).
 * - **A held scene is repaired, never remade.** With a `prior` the result lists
 *   what is missing and never names a different picture.
 *
 * A place, zone or link is carried onto the output's frame through its own
 * picture's placement (`inputPlacement`), whether or not that picture is held:
 * the placement is a fact of the registered picture, so a zone laid over a
 * picture that is not on the shelf still lands.
 */
import { REGISTRY, RASTERS, laterBook } from "../books.mjs";
import { inputPlacement, latticeCell, outputProblems, pictureOrder } from "../scene-binding.mjs";

/** The refusal codes a refusal record's `code` is one of. */
export const ASSEMBLY_REFUSALS = Object.freeze([
  "bad-output", "bad-contribution", "foreign-row", "base-fact", "no-input", "bad-point", "bad-outline", "bad-box",
  "duplicate-row", "pair-unranked", "base-other", "base-stale", "base-malformed",
]);

/** Keys a book may not state: terrain and routes are the base picture's alone. */
const BASE_FACTS = Object.freeze(["country", "routes"]);

/** Blocks of a row that are read for a base fact besides its top level. */
const ROW_BLOCKS = Object.freeze(["scene", "zone", "link"]);

/** Keys the foreign-row walk does not read: a note is prose, `sameAs` is the one exempt pair, `group` names the printings of a pair's place. */
const NOT_WALKED = Object.freeze(["note", "sameAs", "group"]);

const isNum = (n) => typeof n === "number" && Number.isFinite(n);
const isPoint = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const round3 = (n) => Math.round(n * 1000) / 1000;

/** The book id a row id opens with, or "" when it has no stop. */
const bookOfId = (id) => {
  const at = typeof id === "string" ? id.indexOf(".") : -1;
  return at > 0 ? id.slice(0, at) : "";
};

/** A refusal record. */
const refusal = (code, book, id, why) => ({ code, book, id, why });

/**
 * Every string of a value with its path, `NOT_WALKED` keys skipped.
 * @returns {Array<[string, string]>} `[path, text]`
 */
function stringsOf(value, path = "", out = []) {
  if (typeof value === "string") out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => stringsOf(v, `${path}[${i}]`, out));
  else if (isObject(value)) {
    for (const [k, v] of Object.entries(value)) if (!NOT_WALKED.includes(k)) stringsOf(v, path ? `${path}.${k}` : k, out);
  }
  return out;
}

/**
 * The first base fact a row states (`country` or `routes`, at its top level or
 * in its `scene`, `zone` or `link` block), or null.
 */
function baseFactOf(row) {
  for (const key of BASE_FACTS) if (row?.[key] !== undefined) return key;
  for (const block of ROW_BLOCKS) for (const key of BASE_FACTS) if (row?.[block]?.[key] !== undefined) return `${block}.${key}`;
  return null;
}

/** The corners of an `{x0, x1, y0, y1}` box, or null when it is not a box. */
function boxCorners(box) {
  if (!isObject(box) || ["x0", "x1", "y0", "y1"].some((k) => !isNum(box[k]))) return null;
  return [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]];
}

/**
 * The placement of the output's pictures by id: every registered input row
 * (`inputs`, the scene blocks that name this output in `inputOf`) and every
 * raster entry of the output. A picture whose placement cannot be computed is
 * absent, so a row on it is refused as `no-input`.
 * @returns {Map<string, {toRef: (p: number[]) => number[]}>}
 */
function placementsOf(scene, outputId, inputs) {
  const out = new Map();
  const add = (id, block) => {
    try {
      const placement = inputPlacement(block, scene);
      if (!isPoint(placement.toRef([0, 0]))) return;
      out.set(id, placement);
    } catch {
      /* a malformed picture has no placement; rows on it are refused */
    }
  };
  for (const [id, block] of Object.entries(isObject(inputs) ? inputs : {})) {
    if (isObject(block) && block.inputOf === outputId) add(id, block);
  }
  for (const entry of Array.isArray(scene.rasters) ? scene.rasters : []) if (typeof entry?.key === "string") add(entry.key, entry);
  return out;
}

/** The decode as the base the result carries: taken whole, or the refusal and the reason it was not. */
function baseOf(decode, stamp, order) {
  if (decode === null || decode === undefined) return { base: null, state: "none", why: "no decode is saved for this region" };
  if (!isObject(decode)) return { base: null, state: "malformed", refuse: refusal("base-malformed", null, "", "the saved decode is not an object") };
  if (order.base === null || decode.base !== order.base) {
    const why = order.base === null ? "no picture the output decodes from is held and decodable" : `the decode was read from ${String(decode.base)}, and the base picture now is ${order.base}`;
    return { base: null, state: "other", refuse: refusal("base-other", null, String(decode.base ?? ""), why) };
  }
  if (typeof stamp !== "string" || !stamp || decode.stamp !== stamp) {
    return { base: null, state: "stale", refuse: refusal("base-stale", null, decode.base, "the decode's stamp is not the current one of the base picture") };
  }
  if (!Array.isArray(decode.cells)) return { base: null, state: "malformed", refuse: refusal("base-malformed", null, decode.base, "the decode holds no cells list") };
  return { base: { id: decode.base, ground: decode.ground, cells: decode.cells, defaulted: decode.defaulted ?? [], routes: decode.routes ?? [] }, state: "taken", why: "" };
}

/**
 * One place, zone or link of a contribution carried onto the output: its
 * refusal, or its row. `ctx` holds the picture placements and the output.
 */
function carry(kind, row, book, ctx) {
  const { placements, scene, outputId, isInput } = ctx;
  const id = row?.id;
  if (!isObject(row) || typeof id !== "string" || !id) return { refused: refusal("bad-contribution", book, String(id ?? ""), `a ${kind} row has no id`) };
  if (bookOfId(id) !== book) return { refused: refusal("foreign-row", book, id, `${id} is a row of ${bookOfId(id) || "no book"}, not ${book}`) };
  for (const [path, text] of stringsOf(row)) {
    const other = bookOfId(text);
    if (!other || other === book || !Number.isInteger(REGISTRY[other]?.seriesOrder)) continue;
    // A zone's `scene` and a link end's `scene` name the map the rule or the way is laid over.
    const exempt = (kind === "zone" && path === "zone.scene") || (kind === "link" && path.startsWith("link.ends[") && path.endsWith("].scene"));
    if (exempt && isInput(text)) continue;
    return { refused: refusal("foreign-row", book, id, `${path} names ${text}, a row of another adventure`) };
  }
  const fact = baseFactOf(row);
  if (fact) return { refused: refusal("base-fact", book, id, `${fact} is stated; terrain and routes come from the base picture alone`) };

  const place = (picture) => {
    const placement = placements.get(picture);
    return placement ? placement.toRef : null;
  };
  if (kind === "place") {
    const toRef = place(row.picture);
    if (!toRef) return { refused: refusal("no-input", book, id, `${String(row.picture)} is no input of ${outputId}`) };
    if (!isPoint(row.at)) return { refused: refusal("bad-point", book, id, "at must be [x, y]") };
    const at = toRef(row.at).map(round3);
    const cell = latticeCell(scene.grid, scene.turn, at);
    return {
      row: {
        id, book, at, cell: { q: cell.q, r: cell.r }, off: round3(cell.off), from: { picture: row.picture, at: [...row.at] },
        ids: [id], merged: [], ...(typeof row.sameAs === "string" && row.sameAs ? { sameAs: row.sameAs } : {}),
        ...(Array.isArray(row.group) && row.group.every((g) => typeof g === "string") ? { group: [...row.group] } : {}),
      },
    };
  }
  if (kind === "zone") {
    const toRef = place(row.zone?.scene);
    if (!toRef) return { refused: refusal("no-input", book, id, `${String(row.zone?.scene)} is no input of ${outputId}`) };
    const ring = row.zone.outline;
    if (!Array.isArray(ring) || ring.length < 6 || ring.length % 2 || !ring.every(isNum)) {
      return { refused: refusal("bad-outline", book, id, "outline needs at least three numeric points") };
    }
    const outline = [];
    for (let i = 0; i < ring.length; i += 2) outline.push(...toRef([ring[i], ring[i + 1]]).map(round3));
    return { row: { ...row, book, picture: row.zone.scene, zone: { ...row.zone, scene: outputId, outline } } };
  }
  const ends = Array.isArray(row.link?.ends) ? row.link.ends : [];
  let onRegion = 0;
  const carried = [];
  for (const end of ends) {
    const toRef = isObject(end) ? place(end.scene) : null;
    if (!toRef) {
      carried.push(end);
      continue;
    }
    const corners = boxCorners(end.box);
    if (!corners) return { refused: refusal("bad-box", book, id, `an end's box on ${end.scene} is not {x0, x1, y0, y1}`) };
    const pts = corners.map(toRef);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    onRegion += 1;
    carried.push({ ...end, scene: outputId, picture: end.scene, box: { x0: round3(Math.min(...xs)), x1: round3(Math.max(...xs)), y0: round3(Math.min(...ys)), y1: round3(Math.max(...ys)) } });
  }
  if (!onRegion) return { refused: refusal("no-input", book, id, `no end of ${id} lies on an input of ${outputId}`) };
  return { row: { ...row, book, link: { ...row.link, ends: carried } } };
}

/**
 * Folds `sameAs` pairs and groups among the places that were carried. A pair is
 * joined where one place names the other's id in `sameAs` and both stand in the
 * list; places that carry one `group` (the claim ids of every printing of a
 * place) are joined whichever of its members are carried, so a printing is
 * joined to another through a third that is not held. A set of joined places
 * becomes the one place of the later printing (`laterBook`), at that place's
 * point, its `ids` listing every member and its `merged` the others as they
 * stood. A set whose books `laterBook` cannot order is left as it stands and
 * refused as `pair-unranked`. No place is joined by where it stands. The
 * result's places do not carry `group`.
 * @returns {{places: object[], merged: object[], refused: object[]}}
 */
function foldPairs(places) {
  const byId = new Map(places.map((p) => [p.id, p]));
  const group = new Map(); // id -> the group's member ids
  const join = (a, b) => {
    const ga = group.get(a) ?? new Set([a]);
    const gb = group.get(b) ?? new Set([b]);
    const all = new Set([...ga, ...gb]);
    for (const id of all) group.set(id, all);
  };
  for (const p of places) if (p.sameAs && byId.has(p.sameAs) && byId.get(p.sameAs).book !== p.book) join(p.id, p.sameAs);
  const standing = new Map(); // a group's key -> the first carried place in it
  for (const p of places) {
    if (!Array.isArray(p.group)) continue;
    const key = p.group.join(" ");
    const first = standing.get(key);
    if (!first) standing.set(key, p);
    else if (first.book !== p.book) join(first.id, p.id);
  }

  const out = [];
  const merged = [];
  const refused = [];
  const done = new Set();
  for (const p of places) {
    if (done.has(p.id)) continue;
    const members = group.get(p.id);
    if (!members) {
      out.push(p);
      continue;
    }
    const rows = places.filter((x) => members.has(x.id));
    for (const x of rows) done.add(x.id);
    let winner = rows[0];
    let ranked = true;
    for (const x of rows.slice(1)) {
      const later = laterBook(winner.book, x.book);
      if (later === null) ranked = false;
      else if (later === x.book) winner = x;
    }
    if (!ranked) {
      out.push(...rows);
      for (const x of rows) if (x.sameAs) refused.push(refusal("pair-unranked", x.book, x.id, `no printing order ranks ${x.book} and the book of ${x.sameAs}; both places stand`));
      continue;
    }
    const losers = rows.filter((x) => x !== winner);
    out.push({
      ...winner,
      ids: [winner.id, ...losers.map((x) => x.id)],
      merged: losers.map((x) => ({ id: x.id, book: x.book, at: x.at, cell: x.cell })),
    });
    for (const x of losers) merged.push({ id: x.id, book: x.book, into: winner.id });
  }
  const bare = (p) => (Array.isArray(p.group) ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== "group")) : p);
  return { places: out.map(bare), merged, refused };
}

/**
 * What a held scene already has, and so what is left to add. A place counts as
 * held when the prior has any of its `ids` (a pin made for one twin stays the
 * pair's pin), a zone or link when it has its id. The picture is the prior's,
 * always: it is never the result's own `order.shown`.
 * @returns {{picture: string|null, add: object, kept: object, absent: object}}
 */
function repairOf(prior, result) {
  const has = (list) => new Set(Array.isArray(list) ? list : []);
  const own = { places: has(prior.places), zones: has(prior.zones), links: has(prior.links) };
  const split = (rows, held) => ({ add: rows.filter((r) => !held(r)), kept: rows.filter(held).map((r) => r.id) });
  const places = split(result.places, (p) => p.ids.some((id) => own.places.has(id)));
  const zones = split(result.zones, (z) => own.zones.has(z.id));
  const links = split(result.links, (l) => own.links.has(l.id));
  const seen = new Set(result.places.flatMap((p) => p.ids));
  return {
    picture: typeof prior.picture === "string" ? prior.picture : null,
    add: { places: places.add, zones: zones.add, links: links.add },
    kept: { places: places.kept, zones: zones.kept, links: links.kept },
    absent: {
      places: [...own.places].filter((id) => !seen.has(id)),
      zones: [...own.zones].filter((id) => result.zones.every((z) => !(z.id === id))),
      links: [...own.links].filter((id) => result.links.every((l) => !(l.id === id))),
    },
  };
}

/**
 * Merges a region's held inputs into the facts of its one output scene.
 *
 * `contributions` holds one entry per held carrier book, each that book's own
 * rows: `places` as `{id, picture, at, sameAs?, group?}` (a point on the input
 * picture `picture`, in that picture's page points; `sameAs` is the place row's
 * `meta.sameAs` and `group` the claim ids of every printing of the place), `zones` as zone rows (`{id, zone: {scene, outline, …}}`) and
 * `links` as link rows (`{id, link: {ends: [{scene, box, …}]}}`). A row that
 * fails is refused alone and its book's other rows stand. A contribution that
 * is not an object, or that itself states `country` or `routes`, is refused
 * whole.
 *
 * @param {object} args
 * @param {{id?: string, scene?: object}} args.output the output row (`id` and its `scene` block), or its scene block with `outputId`
 * @param {string} [args.outputId] the output's id when `output` carries none
 * @param {Iterable<string>|((id: string) => boolean)} args.held which of the output's pictures are held
 * @param {Iterable<string>|((id: string) => boolean)} [args.decodable] which of the held pictures terrain may be read from (a file not aligned, a picture no recipe serves, is not); the held pictures when absent
 * @param {{base: string, stamp: string, cells: object[], defaulted?: object[], ground?: *, routes?: object[]}|null} [args.decode] the saved decode, or null
 * @param {string|null} [args.stamp] the current stamp of the base picture, which the decode's must equal; absent means the decode is stale
 * @param {Record<string, object>} [args.inputs] every registered input's scene block by id, held or not
 * @param {Array<{book: string, places?: object[], zones?: object[], links?: object[]}>} [args.contributions]
 * @param {{picture?: string, places?: string[], zones?: string[], links?: string[]}|null} [args.prior] what a held scene already has
 * @returns {{
 *   order: {shown: string|null, base: string|null, listed: string[]},
 *   base: {id: string, ground: *, cells: object[], defaulted: object[], routes: object[]}|null,
 *   places: object[], zones: object[], links: object[],
 *   repair: {picture: string|null, add: object, kept: object, absent: object}|null,
 *   refused: Array<{code: string, book: string|null, id: string, why: string}>,
 *   report: {base: {state: string, why: string}, merged: object[], books: Record<string, object>}
 * }} Places carry `{id, book, at, cell: {q, r}, off, from, ids, merged}`, with
 *   `at` in the output's page points; zones and links are their rows with the
 *   region's `scene` ends rewritten to the output and the original in `picture`.
 *   `repair` is null without a `prior`, else the rows to add beside the ids kept
 *   (`absent` lists prior ids no held row accounts for) under the prior's picture.
 */
export function assembleRegion(args) {
  const { output, outputId, decode = null, stamp = null, inputs = {}, contributions = [], prior = null } = args ?? {};
  const held = typeof args?.held === "function" || typeof args?.held?.[Symbol.iterator] === "function" ? args.held : [];
  const scene = isObject(output?.scene) ? output.scene : output;
  const id = output?.id ?? outputId;
  const refused = [];
  const empty = { order: { shown: null, base: null, listed: [] }, base: null, places: [], zones: [], links: [], repair: null };
  if (!isObject(scene) || typeof id !== "string" || !id || outputProblems(scene, RASTERS).length) {
    refused.push(refusal("bad-output", null, String(id ?? ""), "the output row is missing its id or holds a scene block no region output may"));
    return { ...empty, refused, report: { base: { state: "none", why: "no output" }, merged: [], books: {} } };
  }

  const decodable = typeof args?.decodable === "function" || typeof args?.decodable?.[Symbol.iterator] === "function" ? args.decodable : undefined;
  const order = pictureOrder(scene, held, decodable);
  const taken = baseOf(decode, stamp, order);
  if (taken.refuse) refused.push(taken.refuse);

  const placements = placementsOf(scene, id, inputs);
  const ctx = { placements, scene, outputId: id, isInput: (text) => placements.has(text) };
  const places = [];
  const zones = [];
  const links = [];
  const books = {};
  const seen = new Set();
  const list = Array.isArray(contributions) ? contributions : [];
  for (const c of list) {
    if (!isObject(c) || typeof c.book !== "string" || !c.book) {
      refused.push(refusal("bad-contribution", null, "", "a contribution needs a book"));
      continue;
    }
    const mine = { places: 0, zones: 0, links: 0, refused: 0 };
    books[c.book] = mine;
    const fact = baseFactOf(c);
    if (fact) {
      refused.push(refusal("base-fact", c.book, c.book, `${fact} is stated; terrain and routes come from the base picture alone`));
      mine.refused += 1;
      continue;
    }
    for (const [kind, rows, into, key] of [["place", c.places, places, "places"], ["zone", c.zones, zones, "zones"], ["link", c.links, links, "links"]]) {
      for (const row of Array.isArray(rows) ? rows : []) {
        const result = carry(kind, row, c.book, ctx);
        if (!result.refused && seen.has(`${kind} ${row.id}`)) result.refused = refusal("duplicate-row", c.book, row.id, `${row.id} is stated twice`);
        if (result.refused) {
          refused.push(result.refused);
          mine.refused += 1;
          continue;
        }
        seen.add(`${kind} ${row.id}`);
        into.push(result.row);
        mine[key] += 1;
      }
    }
  }

  const folded = foldPairs(places);
  refused.push(...folded.refused);
  const result = { order, base: taken.base, places: folded.places, zones, links };
  return {
    ...result,
    repair: isObject(prior) ? repairOf(prior, result) : null,
    refused,
    report: { base: { state: taken.state, why: taken.why ?? taken.refuse?.why ?? "" }, merged: folded.merged, books },
  };
}
