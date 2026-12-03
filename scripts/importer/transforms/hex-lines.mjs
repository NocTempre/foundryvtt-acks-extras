/**
 * Stage 2 transform: the routes of a region output, a road read off a base
 * picture's dashes between stated ends and a river stated as a line whose
 * being a river the Judge's copy proves. A `scene.routes` item is
 * `{serves, kind, reads, ref, ...}`; each kind is written whole or not at all,
 * so a map is never left with half a network.
 *
 * It holds no Foundry global, opens no file and reads no source: the picture
 * arrives as the decode's gray raster, ink level and frame, the hints as plain
 * data, and which of two books is the later printing as a function. Nothing here
 * weighs against the cap on stated cells: an end, a join and a run-on are decided
 * by the page at both ends, and a river's line is a point list that applies an
 * imported value (that it is a river) to a line.
 *
 * What it guards:
 * - **A river is stated, never traced.** Its `line` is the output's page points,
 *   shipped as an anonymous course. The decode carries it unresolved and unsnapped
 *   (`keyFrom` the hint rows, as a keyed terrain point carries its own); that it
 *   is a river, and its name, come from a sentence the Judge's copy prints
 *   (`kind.routeKey`, read with the `routeWord` table), and `applyRouteKeys` keeps
 *   the line only where the latest held printing's hint proves. A river no held
 *   book names is written nowhere.
 * - **A kind is whole or absent.** Where a picture's road item has one piece that
 *   does not read, none of its pieces are written and the item says which.
 */

/** The kind of a river's hint row. */
export const ROUTE_KEY_KIND = "kind.routeKey";

/**
 * The route kinds an item may state, each with how its line is read: a road
 * from the picture's dashes, a river as a stated line.
 */
export const ROUTE_KINDS = Object.freeze({
  road: Object.freeze({ reads: "dashes" }),
  river: Object.freeze({ reads: "stated" }),
});

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isPoint = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The keys an item of each kind may carry. */
const ITEM_KEYS = Object.freeze({
  road: Object.freeze(["serves", "kind", "reads", "ref", "pieces", "joins", "note"]),
  river: Object.freeze(["serves", "kind", "reads", "ref", "line", "keyFrom", "note"]),
});

/**
 * Everything wrong with a region output's `routes`, as sentences; empty when it
 * holds together. An item `serves` pictures of the output's `decode` (when
 * given), a picture served by at most one road item (a network is one item); a
 * `kind` of `ROUTE_KINDS` with the `reads` that kind has, and a page `ref`. A
 * road item lists `pieces` (`{from, to}`, two `[x, y]` page points) and may list
 * `joins` (`{at, reach?}`, a point and a positive reach in cells). A river item
 * has a `line` of at least two `[x, y]` points and a `keyFrom` of hint row ids,
 * each, where `known` is given, one it answers to.
 * @param {*} routes the output's `scene.routes`
 * @param {string[]|null} [decode] the output's `scene.decode`
 * @param {((id: string) => boolean)|null} [known] whether an id is a `kind.routeKey` row
 * @returns {string[]}
 */
export function routesProblems(routes, decode = null, known = null) {
  if (routes === undefined) return [];
  if (!Array.isArray(routes) || !routes.length) return ["routes must list at least one item"];
  const out = [];
  const roads = new Map();
  routes.forEach((item, i) => {
    const at = `routes[${i}]`;
    if (!isObject(item)) return void out.push(`${at} must be an object`);
    const kind = Object.hasOwn(ROUTE_KINDS, item.kind) ? item.kind : null;
    if (!kind) out.push(`${at}.kind must be one of ${Object.keys(ROUTE_KINDS).join(", ")}`);
    for (const k of Object.keys(item)) if (!(ITEM_KEYS[kind] ?? ITEM_KEYS.road).includes(k)) out.push(`${at} has an unknown key "${k}"`);
    if (kind && item.reads !== ROUTE_KINDS[kind].reads) out.push(`${at}.reads must be "${ROUTE_KINDS[kind].reads}" for a ${kind}`);
    if (typeof item.ref !== "string" || !item.ref) out.push(`${at}.ref must be a page reference`);
    if (!Array.isArray(item.serves) || !item.serves.length || item.serves.some((id) => typeof id !== "string" || !id)) out.push(`${at}.serves must list picture ids`);
    else {
      for (const id of item.serves) {
        if (decode && !decode.includes(id)) out.push(`${at}.serves names ${id}, which decode does not list`);
        if (kind === "road") {
          if (roads.has(id)) out.push(`${at}.serves names ${id}, which routes[${roads.get(id)}] already serves with a road item`);
          else roads.set(id, i);
        }
      }
    }
    if (kind === "road") {
      if (!Array.isArray(item.pieces) || !item.pieces.length) out.push(`${at}.pieces must list at least one piece`);
      else {
        item.pieces.forEach((p, k) => {
          if (!isObject(p) || Object.keys(p).some((key) => key !== "from" && key !== "to")) return void out.push(`${at}.pieces[${k}] must be {from, to}`);
          if (!isPoint(p.from)) out.push(`${at}.pieces[${k}].from must be [x, y]`);
          if (!isPoint(p.to)) out.push(`${at}.pieces[${k}].to must be [x, y]`);
        });
      }
      if (item.joins !== undefined) {
        if (!Array.isArray(item.joins)) out.push(`${at}.joins must list joins`);
        else {
          item.joins.forEach((j, k) => {
            if (!isObject(j) || Object.keys(j).some((key) => key !== "at" && key !== "reach")) return void out.push(`${at}.joins[${k}] must be {at, reach?}`);
            if (!isPoint(j.at)) out.push(`${at}.joins[${k}].at must be [x, y]`);
            if (j.reach !== undefined && !(isNum(j.reach) && j.reach > 0)) out.push(`${at}.joins[${k}].reach must be a positive number of cells`);
          });
        }
      }
    } else if (kind === "river") {
      if (!Array.isArray(item.line) || item.line.length < 2 || !item.line.every(isPoint)) out.push(`${at}.line must list at least two [x, y] points`);
      if (!Array.isArray(item.keyFrom) || !item.keyFrom.length || item.keyFrom.some((id) => typeof id !== "string" || !id.includes("."))) out.push(`${at}.keyFrom must list hint row ids`);
      else {
        if (new Set(item.keyFrom).size !== item.keyFrom.length) out.push(`${at}.keyFrom lists a hint row twice`);
        if (known) for (const id of item.keyFrom) if (!known(id)) out.push(`${at}.keyFrom names ${JSON.stringify(id)}, which is no route key row`);
      }
    }
  });
  return out;
}

/**
 * The routes an item list gives, read against one picture: the items that
 * serve it. A river item comes out as its stated line, unresolved
 * (`keyFrom` and its `item` index ride on it), never simplified or snapped.
 * @param {object} o
 * @param {object[]} o.items the `scene.routes` items that serve the picture
 * @returns {{routes: object[], report: object[]}} `report` has one entry per item
 */
export function readRoutes({ items }) {
  const routes = [];
  const report = [];
  items.forEach((item, i) => {
    if (item.kind === "river") {
      routes.push({ kind: "river", line: item.line.map((p) => [p[0], p[1]]), item: i, keyFrom: [...item.keyFrom] });
      report.push({ item: i, kind: "river", state: "keyed", keyFrom: [...item.keyFrom], points: item.line.length });
    }
  });
  return { routes, report };
}

/**
 * Keep the rivers the Judge's copy proves. A river route carries `keyFrom` and
 * its `item` index; `keys[item]` is `resolveKey`'s answer over that item's hint
 * rows read with the `routeWord` table (`terrain-keys.mjs`), the latest held
 * printing deciding. A river whose answer is `river` stays, unchanged; any other
 * (no held book hints it, the deciding hint reads nothing or another word, or
 * books that cannot be ordered disagree or read nothing) is dropped and its
 * report entry says why. Every other route, and a read with no river, comes back
 * as it was.
 * @param {{routes: object[], report: object}} read a decode (`decodeHexMap`)
 * @param {Record<number, {key: string|null, why: string}|null>} keys one resolution per river item, by its index among the items given to the decode
 * @returns {{routes: object[], report: object}}
 */
export function applyRouteKeys(read, keys) {
  if (!read.routes.some((r) => r.keyFrom)) return read;
  const verdict = new Map();
  const routes = [];
  for (const r of read.routes) {
    if (!r.keyFrom) { routes.push(r); continue; }
    const k = keys?.[r.item] ?? null;
    if (k?.key === "river") { routes.push(r); verdict.set(r.item, { state: "written", why: k.why }); }
    else verdict.set(r.item, { state: "refused", why: k ? (k.key === null ? k.why : "not-a-river") : "unheld" });
  }
  const entries = (read.report.routes ?? []).map((e) => (e.kind === "river" && verdict.has(e.item) ? { ...e, ...verdict.get(e.item) } : e));
  return { ...read, routes, report: { ...read.report, routes: entries } };
}
