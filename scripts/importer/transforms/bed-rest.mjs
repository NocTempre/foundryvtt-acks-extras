// @ts-check
/**
 * How long the wounded keep to bed (RR p. 518), from the staging grid the
 * `wounds` extraction keeps (`bedRestRaw`) to the engine table `bedRest` of that
 * document: a row for each band of the d20 that states a rest, `count` and `unit`
 * without magic and `magicDays` what is left with magical healing, absent where
 * magic does not shorten it. `bedRestHeal` is the most hit points a body in bed
 * can be healed to (RR p. 301). It reads no source.
 */
import { readFigure } from "../../lib/wound-cells.mjs";

/** The document the table joins. */
export const BED_REST_DOC_ID = "wounds";

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [BED_REST_DOC_ID]: { bedRest: ["bedRestRaw"], bedRestHeal: ["bedRestProse"] },
});

/** @typedef {{count?: number | null, unit?: string | null, night?: string | null, nights?: string | null, altCount?: number | null, altUnit?: string | null}} RawRest `nights` is the count of nights as printed, and `night` the word before it: what magical healing is joined to them by */
/** @typedef {{count: number, unit: string, magicDays?: number}} BedRest */

/**
 * One band's rest, or null where the cell states none. Nights "and" magic is
 * what magic leaves of the longer rest; nights "or" magic are the rest itself.
 * @param {RawRest | null | undefined} raw
 * @returns {BedRest | null}
 */
function restOf(raw) {
  const { count, unit, night, nights, altCount, altUnit } = raw ?? {};
  if (count && unit) return { count, unit };
  const days = readFigure(nights);
  if (typeof days !== "number") return null;
  if (night === "or") return { count: days, unit: "day", magicDays: 0 };
  return night && altCount && altUnit ? { count: altCount, unit: altUnit, magicDays: days } : null;
}

/**
 * The engine tables from the raw ones, each absent where nothing was read.
 * @param {{bedRestRaw?: Record<string, RawRest | null | undefined>, bedRestProse?: {healsTo?: number | null}}} [raw]
 * @returns {{bedRest?: Record<string, BedRest>, bedRestHeal?: {healsTo: number}}}
 */
export function assembleBedRest({ bedRestRaw, bedRestProse } = {}) {
  /** @type {Record<string, BedRest>} */
  const bedRest = {};
  for (const [band, cell] of Object.entries(bedRestRaw ?? {})) {
    const rest = restOf(cell);
    if (rest) bedRest[band] = rest;
  }
  const healsTo = bedRestProse?.healsTo;
  return { ...(Object.keys(bedRest).length > 0 ? { bedRest } : {}), ...(typeof healsTo === "number" ? { bedRestHeal: { healsTo } } : {}) };
}
