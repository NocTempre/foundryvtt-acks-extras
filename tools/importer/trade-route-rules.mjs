// @ts-check
/** The shape of the trade route rows (`kind.tradeRoute`), for the register lint. */
import { TRADE_ROUTE_KIND } from "../../scripts/importer/transforms/hex-lines.mjs";
import { hintRowProblems } from "./register-rules.mjs";
import { joinProblems } from "./scenario-rules.mjs";

/** @typedef {Record<string, unknown>} Bag */
/** @typedef {import("./register-rules.mjs").Row} Row */

/** @type {(row: Row) => boolean} whether a trade route row is read off the book's region map, which states its way in place of a printed line's word */
const drawnTrade = (row) => /** @type {{way?: unknown} | undefined} */ (row["tradeRoute"])?.way !== undefined;

/** @type {(row: Row) => string[]} what is wrong with such a row: one page, a way, and no key but its pairs beside it */
function drawnTradeProblems({ id, pages, tradeRoute }) {
  const block = /** @type {Bag} */ (tradeRoute);
  return [
    ...(Array.isArray(pages) && pages.length === 1 ? [] : [`${id}: a trade route reads one page`]),
    ...(["road", "water"].includes(String(block["way"])) ? [] : [`${id}: tradeRoute.way is "road" or "water"`]),
    ...Object.keys(block).filter((key) => key !== "way" && key !== "joins").map((key) => `${id}: a trade route read off a map has no "${key}"`),
  ];
}

/** @type {(rows: Map<string, Row>) => string[]} the trade route rows (`kind.tradeRoute`) against their shape: a hint row, or one read off the map, with the pairs of markets it joins */
export function tradeRouteProblems(rows) {
  const drawn = [...rows.values()].filter((row) => row.kind === TRADE_ROUTE_KIND && drawnTrade(row));
  const printed = new Map([...rows].filter(([, row]) => !drawn.includes(row)));
  return [...hintRowProblems(printed, TRADE_ROUTE_KIND, "tradeRoute", "trade route"), ...drawn.flatMap(drawnTradeProblems), ...joinProblems(/** @type {never} */ ([...rows.values()]))];
}

/** @typedef {{kind?: string, way?: string, key?: {hash: string, at: number[], fields?: {text?: {op: string, pattern?: string}}}}} Compiled a compiled row of a section of printed lines */

/**
 * A section's compiled rows that prove a printed line. One read off a map has a way in place of the line, and is judged here.
 * @param {Record<string, Record<string, Compiled>>} book the compiled cookbook
 * @param {string} section
 * @param {(said: string) => void} err
 * @returns {[string, Compiled][]}
 */
export function keyedRows(book, section, err) {
  return Object.entries(book[section] ?? {}).filter(([id, { kind, way, key }]) => {
    if (section !== "tradeRoutes" || way === undefined) return true;
    if (kind !== TRADE_ROUTE_KIND || key || !["road", "water"].includes(way)) err(`${section}.${id} is read off a map: a way, "road" or "water", and no key`);
    if (book["entries"]?.[id] || book["scenes"]?.[id]) err(`${section}.${id} shares its id with an entry or a scene`);
    return false;
  });
}
