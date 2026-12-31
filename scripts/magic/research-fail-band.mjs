// @ts-check
/**
 * The failing band a researcher's own class power narrows a research throw to
 * (JJ p. 316), read from the power's imported Outcome row.
 */
import { byCookbookIdAsync } from "../lib/library.mjs";
import { proficiencyRows } from "../lib/typed-modifiers.mjs";
import { docOf } from "../lib/util.mjs";

/**
 * The capability an imported entry answers to, the name a hand-made ability answers to, and the library definition whose
 * rows a holder copied before the row was imported falls back on. Kept apart from `PROFICIENCY_QUERIES`, which the
 * travel throws iterate.
 */
const FLAWLESS_PRECISION = Object.freeze({ token: "kw:flawlessprecision", pattern: /flawless\s*precision/iu, defId: "def.power.flawlessPrecision", cite: "JJ p.316" });

/**
 * @typedef {{type?: string, trigger?: string, naturalMax?: number}} Row
 * @typedef {{label: string, cite: string, rows: Row[], library: Row[]}} Found
 */

/** @type {(row: Row) => boolean} */
const narrows = ({ type, trigger, naturalMax }) => type === "outcome" && trigger === "naturalBand" && Number.isInteger(naturalMax) && Number(naturalMax) >= 1;

/**
 * The band, from the holder's own row, else the library definition's: the natural result at or below which the throw
 * fails. Null for a researcher who holds no such power or whose row is not read.
 * @param {string} uuid the researcher's
 * @returns {Promise<{naturalMax: number, label: string, cite: string} | null>}
 */
export async function failBandOf(uuid) {
  const actor = docOf(uuid) ?? (uuid === "" ? null : await fromUuid(uuid).catch(() => null));
  if (!actor) return null;
  await byCookbookIdAsync("Item", FLAWLESS_PRECISION.defId, { original: true });
  const found = /** @type {Found | null} */ (/** @type {unknown} */ (proficiencyRows(actor, FLAWLESS_PRECISION)));
  if (!found) return null;
  const row = found.rows.find((one) => narrows(one)) ?? found.library.find((one) => narrows(one));
  return row ? { naturalMax: Number(row.naturalMax), label: found.label, cite: found.cite } : null;
}
