// @ts-check
/**
 * The disease table (JJ p. 84), from the staging grid the `encounters`
 * extraction keeps (`diseasesRaw`) to the engine table `diseases` of the
 * `encounters` document, one editable row for each disease. It reads no source.
 * A cell that is not read is left blank, and the save card opens blank on it.
 */
/** The document the table joins; the same id the encounters binding writes. */
export const DISEASES_DOC_ID = "encounters";

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [DISEASES_DOC_ID]: { diseases: ["diseasesRaw"] },
});

/** @typedef {{min?: number | null, max?: number | null, name?: string | null, save?: number | null, onset?: string | null, onsetUnit?: string | null, lasts?: string | null, lastsUnit?: string | null, margin?: number[] | null}} RawDisease `margin` opens on the least a save is missed by */
/** @typedef {{name: string, min: number | null, max: number | null, saveBonus?: number, onset?: string, onsetUnit?: string, lasts?: string, lastsUnit?: string, margin: number | null}} DiseaseRow */

/**
 * The engine table from the raw one, or nothing. The lowest band is open
 * downward: country may take the roll below the die, and the page prints that
 * band's one figure with no lower edge.
 * @param {{diseasesRaw?: Record<string, RawDisease | null | undefined>}} [raw]
 * @returns {{diseases?: {rows: DiseaseRow[]}}}
 */
export function assembleDiseases({ diseasesRaw } = {}) {
  /** @type {DiseaseRow[]} */
  const rows = [];
  for (const raw of Object.values(diseasesRaw ?? {})) {
    const { min, max, name, save, onset, onsetUnit, lasts, lastsUnit, margin } = raw ?? {};
    if (!name || typeof min !== "number") continue;
    rows.push({
      name,
      min: min === max ? null : min,
      max: max ?? null,
      ...(typeof save === "number" ? { saveBonus: save } : {}),
      ...(onset && onsetUnit ? { onset, onsetUnit } : {}),
      ...(lasts && lastsUnit ? { lasts, lastsUnit } : {}),
      margin: margin?.[0] ?? null,
    });
  }
  return rows.length > 0 ? { diseases: { rows } } : {};
}
