// @ts-check
/**
 * What a dungeon's rooms hold (JJ 236, 242-243), from the staging records of
 * the `stocking` document. A figure not read is blank.
 */

/** The document the tables join. */
export const STOCKING_DOC_ID = "stocking";

/** What a room may hold, in the page's own order. */
const KINDS = Object.freeze(["empty", "monster", "trap", "unique"]);

/** @type {Readonly<Record<string, string[]>>} */
const SOURCES = Object.freeze({ contents: ["contentsGrid"], uniques: ["uniqueGrid"], loose: ["looseGrid"], figures: ["stockingProse"] });

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [STOCKING_DOC_ID]: SOURCES });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, object | undefined>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
const numbers = (/** @type {unknown} */ value) => (text(value).match(/\d+/gu) ?? []).map(Number);
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/**
 * The names of a printed list, split at the commas that stand outside parentheses.
 * @param {unknown} value
 * @returns {string[]}
 */
function namesIn(value) {
  let depth = 0;
  let one = "";
  const parts = [];
  for (const char of text(value)) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(one);
      one = "";
    } else one += char;
  }
  return [...parts, one].map((part) => part.trim()).filter(Boolean);
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleStocking(raw = {}) {
  /** @type {Record<string, object[]>} */
  const rows = {
    contents: rowsOf(raw, "contentsGrid").map((row, i) => {
      const [min = null, max = min] = numbers(row["label"]);
      return { id: KINDS[i] ?? "", min, max, treasure: numbers(row["treasure"])[0] ?? null };
    }),
    uniques: rowsOf(raw, "uniqueGrid").flatMap((row) => namesIn(row["names"]).map((name, i) => ({ id: `${text(row["label"])}-${i + 1}`, level: numbers(row["label"])[0] ?? null, name }))),
    loose: rowsOf(raw, "looseGrid").map((row) => ({ level: numbers(row["label"])[0] ?? null, letters: ["t1", "t2", "t3", "t4", "t5", "t6"].map((key) => text(row[key]).toUpperCase()).join("") })),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const { gpPerXp } = /** @type {{gpPerXp?: unknown}} */ (raw["stockingProse"] ?? {});
  return typeof gpPerXp === "number" ? { ...tables, figures: { gpPerXp } } : tables;
}
