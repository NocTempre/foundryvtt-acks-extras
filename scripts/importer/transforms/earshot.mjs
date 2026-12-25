// @ts-check
/**
 * How far a sound carries (RR p. 266) and what stands in its way (RR pp. 142,
 * 266), from the staging records the `formation` extraction keeps to the engine
 * tables `earshot`, one editable row for each kind of sound with its reach in
 * feet by environment, and `earshotLess`. It reads no source.
 */
import { DISTANCE_UNITS } from "../../lib/distance-units.mjs";

/** The document the tables join. */
export const EARSHOT_DOC_ID = "formation";

/** The environments a reach is given for, as the raw cells name them. */
const ENVIRONMENTS = Object.freeze(["quiet", "normal", "loud"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [EARSHOT_DOC_ID]: { earshot: "earshotGrid", earshotLess: ["earshotWallProse", "earplugProse"] },
});

/** @typedef {Record<string, unknown>} Raw */
/** @typedef {{sound: string} & Record<string, string | number | null>} EarshotRow a reach is `<environment>Auto` or `<environment>Heard` */

/**
 * One reach in feet; a cell that leaves a unit behind it is in miles.
 * @param {Raw} row
 * @param {string} key
 * @returns {number | null}
 */
function feetOf(row, key) {
  const n = row[key];
  if (typeof n !== "number") return null;
  return row[`${key}Far`] ? n * DISTANCE_UNITS.mi.feet : n;
}

/**
 * The engine tables from the raw ones, each left out where nothing was read.
 * @param {Raw} [raw]
 * @returns {{earshot?: {rows: EarshotRow[]}, earshotLess?: {doorFeet: number | null, stoneFeet: number | null, plugs: number | null}}}
 */
export function assembleEarshot(raw = {}) {
  /** @type {EarshotRow[]} */
  const rows = [];
  for (const row of Object.values(/** @type {Record<string, Raw>} */ (raw["earshotGrid"] ?? {}))) {
    if (typeof row["label"] !== "string") continue;
    /** @type {Array<[string, number | null]>} */
    const reaches = ENVIRONMENTS.flatMap((env) => [`${env}Auto`, `${env}Heard`]).map((key) => [key, feetOf(row, key)]);
    if (reaches.some(([, feet]) => feet !== null)) rows.push(/** @type {EarshotRow} */ ({ sound: row["label"], ...Object.fromEntries(reaches) }));
  }
  const wall = /** @type {Raw} */ (raw["earshotWallProse"] ?? {});
  const plugs = /** @type {Raw} */ (raw["earplugProse"] ?? {});
  const figure = (/** @type {unknown} */ n) => (typeof n === "number" ? n : null);
  const less = { doorFeet: figure(wall["door"]), stoneFeet: figure(wall["stone"]), plugs: figure(plugs["share"]) };
  return { ...(rows.length > 0 ? { earshot: { rows } } : {}), ...(Object.values(less).some((n) => n !== null) ? { earshotLess: less } : {}) };
}
