/**
 * Stage 2 transform: a region's places and markets, from the staging records
 * the region press puts for each row (`region-press.mjs` `pressRegionRow`,
 * `pressMarketRows`). It reads records only: it opens no book and matches no
 * word.
 *
 * `REGION_PLACES` and `REGION_MARKETS` name the cookbook rows that stand on this
 * path: the region rows of the books that print a region (its overview and its
 * sites), and the market grids and records. `KEYED_BOOKS` names the books whose
 * keyed places (a key space and the keyed areas in it) stand on it, so the
 * keyed-place step asks `servesKeyed` of each id and imports none from a book it
 * does not list. A row's build is the same whether or not it is listed
 * (`placeBuild`, `marketBuild`), so a book that prints one and is not listed yet
 * is built the same way; the lists are what a ratchet row's `sources` leaves out.
 */
import { printedNameOf } from "../printed-name.mjs";
import { entryText } from "../prose.mjs";
import { placeName } from "../market-profile-binding.mjs";
import { isMapPlace } from "../poi-binding.mjs";
import { figureSpanProblems, readNameSpan, spanText } from "../text-spans.mjs";
import { cookbookEntry, bookOf } from "../importing/state.mjs";

/**
 * The books whose keyed places (a key space and the keyed areas in it) stand on
 * this path, by book id. A plain object, so a suite can add its invented books
 * for its run.
 */
export const KEYED_BOOKS = { ax1: true, ax2: true, ax3: true, ax4: true, ax5: true, ax6: true, jj: true, le: true, oys: true };

/**
 * The cookbook ids of the places this transform stands for: the region rows of
 * the books that print a region (an overview and sites), and the map places a
 * book draws on its region map (settlements, then lairs).
 */
export const REGION_PLACES = Object.freeze([
  "ax1.site1", "ax1.site2", "ax1.site3", "ax1.site4", "ax1.site5", "ax1.site6",
  "ax3.region",
  "ax3.site1", "ax3.site2", "ax3.site3", "ax3.site4", "ax3.site5", "ax3.site6", "ax3.site7", "ax3.site8", "ax3.site9",
  "ax3.site10", "ax3.site11", "ax3.site12", "ax3.site13", "ax3.site14", "ax3.site15", "ax3.site16", "ax3.site17",
  "ax3.site18", "ax3.site19", "ax3.site20", "ax3.site21", "ax3.site22", "ax3.site23", "ax3.site24", "ax3.site25",
  "ax3.site26", "ax3.site27", "ax3.site28", "ax3.site29", "ax3.site30", "ax3.site31", "ax3.site32", "ax3.site33",
  "ax3.site34", "ax3.site35", "ax3.site36", "ax3.site37", "ax3.site38", "ax3.site39", "ax3.site40", "ax3.site41",
  "ax3.site42", "ax3.site43", "ax3.site44", "ax3.site45", "ax3.site46", "ax3.site47", "ax3.site48", "ax3.site49",
  "ax3.site50", "ax3.site51", "ax3.site52", "ax3.site53",
  "jj.settlement1", "jj.settlement2", "jj.settlement3", "jj.settlement4", "jj.settlement5", "jj.settlement6", "jj.settlement8", "jj.settlement9",
  "jj.settlement10", "jj.settlement11", "jj.settlement12", "jj.settlement15", "jj.settlement17", "jj.settlement18", "jj.settlement19", "jj.settlement20",
  "jj.settlement22", "jj.settlement23", "jj.settlement26", "jj.settlement28", "jj.settlement29", "jj.settlement34", "jj.settlement36", "jj.settlement42",
  "jj.settlement43", "jj.settlement44",
  "jj.lair7", "jj.lair10", "jj.lair13", "jj.lair14", "jj.lair16", "jj.lair21", "jj.lair24", "jj.lair25",
  "jj.lair27", "jj.lair30", "jj.lair31", "jj.lair32", "jj.lair33", "jj.lair35", "jj.lair37", "jj.lair38",
  "jj.lair39", "jj.lair40", "jj.lair41", "jj.lair45", "jj.lair46", "jj.lair47", "jj.lair48", "jj.lair49",
  "jj.lair50", "jj.lair51", "jj.lair52", "jj.lair53",
]);

/**
 * The cookbook ids of the market rows this transform stands for: each market
 * grid and each market record of the books that print them.
 */
export const REGION_MARKETS = Object.freeze([
  "ax1.marketGrid1", "ax1.mkt2",
  "ax3.marketGrid1", "ax3.marketGrid2",
  "ax3.mkt1", "ax3.mkt2", "ax3.mkt3", "ax3.mkt4", "ax3.mkt5", "ax3.mkt6", "ax3.mkt7", "ax3.mkt8", "ax3.mkt9",
  "ax3.mkt10", "ax3.mkt11", "ax3.mkt12", "ax3.mkt13", "ax3.mkt14", "ax3.mkt15", "ax3.mkt16", "ax3.mkt17", "ax3.mkt18",
  "ax3.mkt19", "ax3.mkt20", "ax3.mkt21", "ax3.mkt22", "ax3.mkt23", "ax3.mkt24", "ax3.mkt25", "ax3.mkt26",
  "ax5.mkt25", "ax6.mkt25",
  "jj.mkt2", "jj.mkt5", "jj.mkt6", "jj.mkt10", "jj.mkt20", "jj.mkt21",
]);

/** Whether the keyed place `id` belongs to a book listed in `KEYED_BOOKS`. */
export const servesKeyed = (id) => KEYED_BOOKS[bookOf(cookbookEntry(id))] === true;

/**
 * The executed node a row's records stand for, in the shape the binders read
 * (`{book, page, fields}`), or null where the press put none for `id`.
 * @param {{entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[]} records
 * @param {string} id
 * @returns {{book: string|null, page: number|null, fields: object}|null}
 */
export function placeNode(records, id) {
  const mine = (records ?? []).filter((r) => r.entry === id);
  if (!mine.length) return null;
  return { book: mine[0].in?.book ?? null, page: mine[0].in?.page ?? null, fields: Object.fromEntries(mine.map((r) => [r.field, r.value])) };
}

/**
 * The name a map place's row reads off the page, or null where it reads none: a
 * name cell's heading, or the span of running text the row locates (`readNameSpan`,
 * which reads nothing from another printing). The neutral label is never a read name.
 * @param {{fields: object}} node the row's executed node
 * @param {{name?: string, nameSpan?: {hash: string, at: number[], key: string}}} entry the row's cookbook entry
 * @returns {string|null}
 */
function mapPlaceName(node, entry) {
  if (entry.nameSpan) {
    const text = node.fields.nameText?.[0]?.text;
    return typeof text === "string" ? readNameSpan(text, entry.nameSpan, entry.nameSpan.key) : null;
  }
  return printedNameOf(node, "") || null;
}

/**
 * A place's name and notes from its row's records: the heading the page prints,
 * set as a title where it is in capitals (else the row's neutral label), and the
 * page's paragraphs in the stamped block with the citation closing it. A map
 * place (`isMapPlace`) has no neutral fallback: its name is null where its row
 * reads none, so a join passes no name and the label stays only on a place made.
 * @param {{entry: string, field: string, value: *, in: object}[]} records the press's records
 * @param {{id: string, entry: {name?: string, cite?: string}}} row the row's cookbook id and entry
 * @returns {{name: string|null, notes: string}|null} null where the press put no record for the row
 */
export function placeBuild(records, { id, entry }) {
  const node = placeNode(records, id);
  if (!node) return null;
  return { name: isMapPlace(entry) ? mapPlaceName(node, entry) : printedNameOf(node, entry.name), notes: entryText(node, id, entry.cite) };
}

/** @typedef {{families?: string|null, marketClass?: string|null}} MarketFigures a market record's figures, as printed */

/**
 * A market record's figures: its two cells, or the characters its row's spans point at.
 * @param {{fields: object}} node
 * @param {{figureSpans?: Record<string, import("../text-spans.mjs").FigureSpan>}} entry
 * @returns {MarketFigures|null} null where a line is another printing's
 */
function recordFigures({ fields }, { figureSpans }) {
  if (!figureSpans) return /** @type {MarketFigures} */ (fields);
  const lines = /** @type {Record<string, {text: string}[]|undefined>} */ (fields);
  /** @type {Record<string, string|null>} */
  const read = {};
  for (const [figure, span] of Object.entries(figureSpans)) {
    const text = lines[figure]?.[0]?.text ?? "";
    if (figureSpanProblems(text, span, figure).length) return null;
    read[figure] = spanText(text, span.at);
  }
  return read;
}

/** @typedef {{market: string, listed?: boolean, gridClassErratum?: string | null, familiesErratum?: string | null, gateToll?: string | null, treasureTax?: object | null}} MarketMeta what a market record states of its market */

/**
 * A book's market rows from the records the press put: each market record's
 * figures, printed name and erratum marks keyed by its market, and each grid's
 * rows. A record whose row did not run, or names no market, is counted refused;
 * a grid whose row did not run, or read no grid, maps to null (the caller
 * counts it).
 * @param {{entry: string, field: string, value: *, in: object}[]} records the press's records for the book's market rows
 * @param {{records: [string, object][], grids: [string, object][]}} rows the book's market record and market grid entries as `[id, entry]`
 * @returns {{recordOf: Record<string, object>, grids: Map<string, object|null>, refused: number}}
 */
export function marketBuild(records, { records: recordRows, grids: gridRows }) {
  const recordOf = {};
  let refused = 0;
  for (const [id, e] of recordRows) {
    const node = placeNode(records, id);
    const figures = node && recordFigures(node, e);
    if (!figures || !e.meta?.market) {
      refused++;
      continue;
    }
    const { market, listed = false, gridClassErratum = null, familiesErratum = null, gateToll = null, treasureTax = null } = /** @type {MarketMeta} */ (e.meta);
    recordOf[market] = {
      // A line of a liege's list counts peasant families, then urban ones.
      families: listed ? figures.families?.split("/", 2).at(1) : figures.families,
      marketClass: figures.marketClass,
      // A line of a liege's list opens with the ruler, so it names no place.
      name: listed ? "" : placeName(printedNameOf(node, "")),
      gridClassErratum,
      familiesErratum,
      gateToll,
      treasureTax,
      cite: e.cite ?? "",
      page: e.pages?.[0],
    };
  }
  const grids = new Map(gridRows.map(([id]) => [id, placeNode(records, id)?.fields?.grids?.markets ?? null]));
  return { recordOf, grids, refused };
}
