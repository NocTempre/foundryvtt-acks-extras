// @ts-check
/**
 * What each healing herb does (RR p. 143), from the staging record the
 * `equipment` extraction keeps to the engine table `herbs`, one editable row
 * for each herb. It reads no source. An herb whose figure was not read has no row.
 */
/** The document the table joins. */
export const HERBS_DOC_ID = "equipment";

/** The herbs whose figure is dice their patient is healed by. */
const HEAL = Object.freeze(["Aloe", "Comfrey"]);

/** The herbs whose figure goes on a Healing throw, and which. */
const HELP = Object.freeze({ Birthwort: "poison", Goldenrod: "disease", Woundwort: "injury" });

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [HERBS_DOC_ID]: { herbs: "herbFigures" } });

/** @typedef {{herb: string, heals: string | null, bonus: number | null, helps: string | null}} HerbRow */

/**
 * The engine table from the raw one, or nothing.
 * @param {Record<string, unknown>} [raw]
 * @returns {{herbs?: {rows: HerbRow[]}}}
 */
export function assembleHerbs(raw = {}) {
  const said = /** @type {Record<string, string | number | null | undefined>} */ (raw["herbFigures"] ?? {});
  /** @type {HerbRow[]} */
  const rows = [];
  for (const herb of HEAL) {
    const dice = said[herb.toLowerCase()];
    if (typeof dice === "string" && dice) rows.push({ herb, heals: dice, bonus: null, helps: null });
  }
  for (const [herb, helps] of Object.entries(HELP)) {
    const bonus = said[herb.toLowerCase()];
    if (typeof bonus === "number") rows.push({ herb, heals: null, bonus, helps });
  }
  return rows.length > 0 ? { herbs: { rows } } : {};
}
