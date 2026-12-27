/**
 * Stage 2 transform: the routes of a region output, a road network or a river
 * stated as lines whose being a road or a river the Judge's copy proves. A
 * `scene.routes` item is `{serves, kind, reads: "stated", ref, keyFrom, ...}`;
 * each item is written whole or not at all, so a map is never left with half a
 * network.
 *
 * It holds no Foundry global, opens no file and reads no source: the items arrive
 * as plain data, the hints' answers as a map by item index, and nothing is read
 * off a picture. Nothing here weighs against the cap on stated cells: a line is a
 * point list that applies an imported value (that it is a road or a river) to a
 * course.
 *
 * What it guards:
 * - **A line is stated, never traced.** A river or coast item has one `line`; a road item
 *   has `lines`, one per course, and a picture's road network is one item. Points
 *   are the output's page points, shipped as anonymous courses. The decode carries
 *   them unresolved and unsnapped (`keyFrom` the hint rows, as a keyed terrain
 *   point carries its own); that a course is a road or a river, and its name, come
 *   from a sentence the Judge's copy prints (`kind.routeKey`, read with the
 *   `routeWord` table), and `applyRouteKeys` keeps the item only where the latest
 *   held printing's hint proves its own kind. An item no held book proves is
 *   written nowhere. A river item may omit `keyFrom`: it is unkeyed, no hint
 *   proves it, so it is written wherever its base is decoded, as a river with
 *   no name. A road or a coast always carries `keyFrom`.
 * - **An item is whole or absent.** Every line of an item rides on one verdict, so
 *   a road network is never written in part, and a picture is served by at most one
 *   road item.
 * - **Whether a boat may follow water is the item's word, else its kind's.** A
 *   river or coast item may say `navigable`; without it a river is navigable and
 *   a coast is not (`water.mjs`).
 */

/** The kind of a route's hint row. */
export const ROUTE_KEY_KIND = "kind.routeKey";

/** The route kinds an item may state, each with how its lines are read: all as stated lines. A coast is water kept as its own kind, so its wall is not navigable unless its item says `navigable` (`water.mjs`). */
export const ROUTE_KINDS = Object.freeze({
  road: Object.freeze({ reads: "stated" }),
  river: Object.freeze({ reads: "stated" }),
  coast: Object.freeze({ reads: "stated" }),
});

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isPoint = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isLine = (v) => Array.isArray(v) && v.length >= 2 && v.every(isPoint);

/** The kind of a trade route's row: a hint read against `tradeWord`, with the pairs of markets it joins. */
export const TRADE_ROUTE_KIND = "kind.tradeRoute";

/** @type {(item: unknown, at: string) => string[]} what is wrong with the way a river is said to run on its line */
const flowProblems = (item, at) => {
  const { flow } = /** @type {{flow?: unknown}} */ (item);
  return flow === undefined || flow === "along" || flow === "against" ? [] : [`${at}.flow must be along or against`];
};

/** The keys an item of each kind may carry. */
const ITEM_KEYS = Object.freeze({
  road: Object.freeze(["serves", "kind", "reads", "ref", "lines", "keyFrom", "note"]),
  river: Object.freeze(["serves", "kind", "reads", "ref", "line", "keyFrom", "navigable", "flow", "note"]),
  coast: Object.freeze(["serves", "kind", "reads", "ref", "line", "keyFrom", "navigable", "note"]),
});

/**
 * Everything wrong with a region output's `routes`, as sentences; empty when it
 * holds together. An item `serves` pictures of the output's `decode` (when
 * given), a picture served by at most one road item (a network is one item); a
 * `kind` of `ROUTE_KINDS` with the `reads` that kind has, and a page `ref`. A road
 * item has `lines`, at least one line of at least two `[x, y]` points; a river or coast item
 * has one `line` of at least two, and may say `navigable`, true or false; a river may say `flow`, which way it runs on its line ("along" or "against"). Each has a `keyFrom` of hint row ids, each,
 * where `known` is given, one it answers to; only a river may omit `keyFrom`
 * altogether (an unkeyed river), and a `keyFrom` that is present must still be
 * a valid list.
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
      if (!Array.isArray(item.lines) || !item.lines.length || !item.lines.every(isLine)) out.push(`${at}.lines must list at least one line of at least two [x, y] points`);
    } else if (kind === "river" || kind === "coast") {
      if (!isLine(item.line)) out.push(`${at}.line must list at least two [x, y] points`);
      if (item.navigable !== undefined && typeof item.navigable !== "boolean") out.push(`${at}.navigable must be true or false`);
      out.push(...flowProblems(item, at));
    }
    if (!kind) return;
    if (kind === "river" && item.keyFrom === undefined) return;
    if (!Array.isArray(item.keyFrom) || !item.keyFrom.length || item.keyFrom.some((id) => typeof id !== "string" || !id.includes("."))) out.push(`${at}.keyFrom must list hint row ids`);
    else {
      if (new Set(item.keyFrom).size !== item.keyFrom.length) out.push(`${at}.keyFrom lists a hint row twice`);
      if (known) for (const id of item.keyFrom) if (!known(id)) out.push(`${at}.keyFrom names ${JSON.stringify(id)}, which is no route key row`);
    }
  });
  return out;
}

/**
 * The routes an item list gives, read against one picture: the items that serve
 * it. Each line comes out as a route `{kind, line, item, keyFrom}`, unresolved
 * (`keyFrom` and the item's index ride on it), never simplified or snapped; a road
 * item gives one route per line, all with the same `item`. An unkeyed river's route
 * has no `keyFrom` property and its report entry's `state` is `"unkeyed"`.
 * @param {object} o
 * @param {object[]} o.items the `scene.routes` items that serve the picture
 * @returns {{routes: object[], report: object[]}} `report` has one entry per item
 */
export function readRoutes({ items }) {
  const routes = [];
  const report = [];
  items.forEach((item, i) => {
    const lines = item.kind === "road" ? item.lines : [item.line];
    const keyed = Array.isArray(item.keyFrom);
    for (const line of lines) routes.push({ kind: item.kind, line: line.map((p) => [p[0], p[1]]), item: i, ...(keyed ? { keyFrom: [...item.keyFrom] } : {}) });
    report.push({ item: i, kind: item.kind, state: keyed ? "keyed" : "unkeyed", ...(keyed ? { keyFrom: [...item.keyFrom] } : {}), lines: lines.length, points: lines.reduce((n, l) => n + l.length, 0) });
  });
  return { routes, report };
}

/**
 * Keep the items the Judge's copy proves. A route carries `keyFrom` and its `item`
 * index; `keys[item]` is `resolveKey`'s answer over that item's hint rows read with
 * the `routeWord` table (`terrain-keys.mjs`), the latest held printing deciding.
 * An item whose answer is its own kind (`road` for a road, `river` for a river)
 * stays with every line, unchanged; any other (no held book hints it, the deciding
 * hint reads nothing, books that cannot be ordered disagree or read nothing, or the
 * word is the other kind's: `not-a-<kind>`) is dropped whole and its report entry
 * says why. A route without `keyFrom` (an unkeyed river), and a read with none, come
 * back as they were: the route is kept and its report entry is left as read.
 * @param {{routes: object[], report: object}} read a decode (`decodeHexMap`)
 * @param {Record<number, {key: string|null, why: string}|null>} keys one resolution per item, by its index among the items given to the decode
 * @returns {{routes: object[], report: object}}
 */
export function applyRouteKeys(read, keys) {
  if (read.routes.every((r) => !r.keyFrom)) return read;
  const verdict = new Map();
  const routes = [];
  for (const r of read.routes) {
    if (!r.keyFrom) { routes.push(r); continue; }
    const k = keys?.[r.item] ?? null;
    if (k?.key === r.kind) { routes.push(r); verdict.set(r.item, { state: "written", why: k.why }); } else verdict.set(r.item, { state: "refused", why: k ? (k.key === null ? k.why : `not-a-${r.kind}`) : "unheld" });
  }
  const entries = (read.report.routes ?? []).map((e) => (verdict.has(e.item) ? { ...e, ...verdict.get(e.item) } : e));
  return { ...read, routes, report: { ...read.report, routes: entries } };
}
