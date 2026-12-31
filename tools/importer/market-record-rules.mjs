// @ts-check
/** The register's rules for a market record beyond its cells: a line of a liege's list, and figures a sentence states. */

/** @typedef {{x0: number, x1: number, y0: number, y1: number}} Box */
/** @typedef {{box?: Box, hash?: string, at?: number[]}} Span */
/** @typedef {{nameBox?: Box, familiesBox?: Box, marketClassBox?: Box, figureSpans?: Record<string, Span>}} Assists */
/** @typedef {{id: string, kind?: string, anchor?: {hash?: string}, meta?: {listed?: boolean, place?: string}, assists?: Assists}} MarketRow */

/** The figures a sentence may state. */
const FIGURES = new Set(["families", "marketClass"]);

/** @type {(b: Box|undefined) => boolean} */
const isBox = (b) => b !== undefined && [b.x0, b.x1, b.y0, b.y1].every((n) => typeof n === "number") && b.x0 < b.x1 && b.y0 < b.y1;

/** @type {(s: Span) => boolean} */
const isSpan = ({ box, hash, at = [] }) => isBox(box) && typeof hash === "string" && at.length === 2 && at.every((n) => Number.isInteger(n));

/** @type {(a: Assists) => boolean} Whether a row reads a line's label and its families cell, and nothing else. */
const isListLine = (a) => isBox(a.nameBox) && isBox(a.familiesBox) && !a.marketClassBox && !a.figureSpans;

/** @type {(r: MarketRow, spans: Record<string, Span>, rows: Map<string, MarketRow>) => string[]} */
function statedProblems({ id, anchor, meta = {}, assists: a = {} }, spans, rows) {
  const out = [];
  if (a.nameBox || a.familiesBox || a.marketClassBox) out.push(`${id}: a market a sentence states has no cell boxes`);
  for (const [figure, span] of Object.entries(spans)) {
    if (!FIGURES.has(figure)) out.push(`${id}: figureSpans gives families and marketClass`);
    else if (!isSpan(span)) out.push(`${id}: figureSpans.${figure} is its line's box, the hash of its text and the figure's [from, to] in it`);
  }
  if (!anchor?.hash || anchor.hash !== spans["marketClass"]?.hash) out.push(`${id}: a market a sentence states anchors by the hash of the line that prints its class`);
  if (!rows.has(meta.place ?? "")) out.push(`${id}: a market a sentence states names the row its place is made from in meta.place`);
  return out;
}

/**
 * What is wrong with the market records that stand on a line of a liege's list (`meta.listed`) or in a
 * sentence (`assists.figureSpans`), over every row at once.
 * @param {Map<string, MarketRow>} rows
 * @returns {string[]}
 */
export const marketRecordProblems = (rows) => [...rows.values()].flatMap((r) => {
  const { id, kind, meta = {}, assists = {} } = r;
  if (meta.listed === undefined && !assists.figureSpans) return [];
  if (kind !== "kind.marketRecord") return [`${id}: meta.listed and assists.figureSpans belong on a market record only`];
  const line = meta.listed !== undefined && !(meta.listed && isListLine(assists)) ? [`${id}: a listed market reads its line's label and its families cell alone`] : [];
  return [...line, ...(assists.figureSpans ? statedProblems(r, assists.figureSpans, rows) : [])];
});
