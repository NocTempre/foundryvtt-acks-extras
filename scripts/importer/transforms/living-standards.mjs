// @ts-check
/**
 * What each standard of living costs a month (RR p. 123), from the staging
 * record the `wages` extraction keeps to the engine table `livingStandards`, one
 * editable row for each standard, lowest first. It reads no source.
 */
/** The document the table joins, beside the living expenses. */
export const LIVING_STANDARDS_DOC_ID = "wages";

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [LIVING_STANDARDS_DOC_ID]: { livingStandards: "livingStandardsRaw" } });

/** @typedef {{standard: string, from: number, to: number | null}} LivingStandardRow the gold a month it runs between, `to` null for the open top */

/**
 * The engine table from the raw one, or nothing.
 * @param {Record<string, unknown>} [raw]
 * @returns {{livingStandards?: {rows: LivingStandardRow[]}}}
 */
export function assembleLivingStandards(raw = {}) {
  const grid = /** @type {Record<string, {label?: string, from?: number | null, to?: number | null}>} */ (raw["livingStandardsRaw"] ?? {});
  const rows = Object.values(grid).flatMap(({ label, from, to }) => (label && typeof from === "number" ? [{ standard: label, from, to: to ?? null }] : []));
  return rows.length > 0 ? { livingStandards: { rows } } : {};
}
