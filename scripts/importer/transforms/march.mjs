// @ts-check
/**
 * What a wide marching formation costs a party in the wild (RR p. 273), what a
 * sure-footed beast makes of mountains (RR p. 147) and the most a road lets a
 * vehicle make (RR p. 150), from the staging records the `travel` extraction
 * keeps to the engine tables `wideMarch`, `sureFoot` and `roadLimits`. It reads no source, and a figure that was not read is left out.
 */

/** The document the table joins. */
export const MARCH_DOC_ID = "travel";

/**
 * The engine tables and the raw table each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [MARCH_DOC_ID]: { wideMarch: "wideMarchProse", sureFoot: "sureFootProse", roadLimits: "roadLimitProse" } });

/**
 * A factor from its two printed figures, or null.
 * @param {unknown} top
 * @param {unknown} under
 * @returns {number | null}
 */
const factorOf = (top, under) => (typeof top === "number" && typeof under === "number" && under > 0 ? top / under : null);

/**
 * The engine tables from the raw ones, each left out where nothing was read.
 * @param {Record<string, unknown>} [raw]
 * @returns {{wideMarch?: Record<string, number>, sureFoot?: {mountains: number}, roadLimits?: Record<string, number>}} `roadLimits` miles a day; `freeFeet` the width that costs nothing, `speed` a factor, `surprise` and `evade` signed
 */
export function assembleMarch(raw = {}) {
  const { freeFeet, speedTop, speedUnder, surprise, evade } = /** @type {Record<string, unknown>} */ (raw["wideMarchProse"] ?? {});
  /** @type {Record<string, number>} */
  const out = {};
  if (typeof freeFeet === "number") out["freeFeet"] = freeFeet;
  const speed = factorOf(speedTop, speedUnder);
  if (speed !== null) out["speed"] = speed;
  if (typeof surprise === "number") out["surprise"] = surprise;
  if (typeof evade === "number") out["evade"] = evade;
  const foot = /** @type {Record<string, unknown>} */ (raw["sureFootProse"] ?? {});
  const mountains = factorOf(foot["top"], foot["under"]);
  const roadLimits = Object.fromEntries(Object.entries(/** @type {Record<string, unknown>} */ (raw["roadLimitProse"] ?? {})).filter(([, miles]) => typeof miles === "number" && miles > 0));
  return { ...(Object.keys(roadLimits).length > 0 ? { roadLimits: /** @type {Record<string, number>} */ (roadLimits) } : {}), ...(Object.keys(out).length > 0 ? { wideMarch: out } : {}), ...(mountains === null ? {} : { sureFoot: { mountains } }) };
}
