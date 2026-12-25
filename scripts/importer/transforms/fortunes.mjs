// @ts-check
/**
 * What a month brings an investment (RR pp. 384-386), from the staging records
 * of the `fortunes` document: a table for each kind of investment, a row for
 * each line of the page's, with the lowest roll that comes to it at each risk
 * and what it does. Every roll, name and figure is the page's; which of them
 * a line of the page takes is told by its place.
 */

/** The document the tables join. */
export const FORTUNES_DOC_ID = "fortunes";

const FIGURES = Object.freeze(["earlyFortunes", "middleFortunes", "lateFortunes"]);
const FROM = Object.freeze(["fortuneGrid", ...FIGURES]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [FORTUNES_DOC_ID]: { business: [...FROM], expedition: [...FROM], lending: [...FROM] } });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {{returnPct?: number, worthDice?: string, worthEach?: number, factorPct?: number, months?: string, idle?: string, closed?: boolean}} Effect */

/** Nothing comes in, the whole of it. */
const NONE = -100;
/** @type {Effect} */
const LOST = Object.freeze({ returnPct: NONE, worthEach: NONE, closed: true });

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const lowest = (/** @type {unknown} */ value) => {
  const found = /\d+/u.exec(text(value));
  return found ? Number(found[0]) : null;
};

/** A cell that changes the month's return by the percentage it prints. */
const returned = (/** @type {string} */ cell) => ({ returnPct: Number(/[-+]\d+/u.exec(cell)?.[0] ?? 0) });

/** A cell that raises what the investment is worth: a count, a die and what each point is worth, or one flat percentage. */
const raised = (/** @type {string} */ cell) => {
  const [first = 0, sides, each = 1] = (cell.match(/\d+/gu) ?? []).map(Number);
  return sides === undefined ? { worthDice: "", worthEach: first } : { worthDice: `${first}d${sides}`, worthEach: each };
};

/** @type {(dice: unknown, each?: unknown) => Effect} */
const cut = (dice, each = 1) => ({ worthDice: text(dice), worthEach: 0 - Number(each) });
const noted = () => ({});

/**
 * What each line of the page's table does, by its place in the column.
 * @param {Cells} figures
 * @returns {Record<"business" | "expedition" | "lending", ((cell: string) => Effect)[]>}
 */
function effectsOf(figures) {
  const rate = (/** @type {string} */ key) => () => ({ factorPct: Number(figures[`${key}Times`] ?? 1) * 100, months: text(figures[`${key}Months`]) });
  const less = (/** @type {string} */ key) => () => ({ factorPct: 100 - Number(figures[`${key}Less`] ?? 0), months: text(figures[`${key}Months`]) });
  const patron = () => ({ factorPct: 100 + Number(figures["patronMore"] ?? 0), months: text(figures["patronMonths"]) });
  const wait = (/** @type {string} */ key) => () => ({ returnPct: NONE, idle: text(figures[`${key}Months`]) });
  const lost = () => LOST;
  const returns = Array.from({ length: 9 }, () => returned);
  const gains = [raised, raised, raised];
  return {
    business: [lost, () => ({ returnPct: NONE, ...cut(figures["calamityDice"], figures["calamityEach"]) }), () => cut(figures["feeDice"]), rate("disrepute"), less("racket"), ...returns, patron, rate("acclamation"), ...gains],
    expedition: [lost, wait("delay"), () => ({ returnPct: NONE, ...cut(figures["decimationDice"]) }), rate("rival"), less("brigandage"), ...returns, noted, rate("monopoly"), ...gains],
    lending: [lost, wait("deferment"), () => ({ returnPct: NONE, ...cut(figures["writedownDice"], figures["writedownEach"]) }), noted, noted, noted, noted, noted, noted, noted, noted, noted, returned, noted, noted, noted, noted, () => ({ closed: true }), noted],
  };
}

/**
 * The engine tables from the raw ones, none where the page's table was not read.
 * @param {Record<string, unknown>} [raw]
 * @returns {Record<string, object>}
 */
export function assembleFortunes(raw = {}) {
  const lines = Object.values(/** @type {Record<string, Cells> | undefined} */ (raw["fortuneGrid"]) ?? {});
  if (lines.length === 0) return {};
  const effects = effectsOf(Object.fromEntries(FIGURES.flatMap((id) => Object.entries(/** @type {Cells} */ (raw[id] ?? {})))));
  return Object.fromEntries(Object.entries(effects).map(([kind, column]) => [kind, {
    rows: lines.map((line, at) => {
      const cell = text(line[kind]);
      return {
        id: String(at + 1), name: cell, safe: lowest(line["label"]), cautious: lowest(line["cautious"]), balanced: lowest(line["balanced"]), risky: lowest(line["risky"]), perilous: lowest(line["perilous"]),
        ...column[at]?.(cell),
      };
    }),
  }]));
}
