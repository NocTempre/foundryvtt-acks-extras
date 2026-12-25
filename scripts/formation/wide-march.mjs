// @ts-check
/**
 * A marching order too wide for the wild (RR p. 273). A party's width is its
 * widest rank, each body at the frontage it stands at; past the width the
 * imported `wideMarch` table gives, the party is off every road, and outside
 * grassland it is slower, easier to surprise and easier to catch. Without the
 * frontage figures or the table no party is wide.
 */
import { optTable } from "../lib/tables.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { numOrNull } from "../lib/util.mjs";
import { TRAVEL_DOC } from "../vehicles/vehicle-speed.mjs";
import { atRestFormation } from "./at-rest.mjs";
import { bodyWides } from "./column.mjs";
import { getFrontage } from "./formation-model.mjs";

/** The table's name in the travel document. */
const WIDE_MARCH_TABLE = "wideMarch";

/** The ground a wide order keeps its pace, its watch and its flight on. */
const OPEN_GROUND = "grassland";

/**
 * The width in feet of the widest rank, or null while the frontage figures are not known.
 * @param {readonly boolean[]} wides whether each body stands wide, in marching order
 * @param {{abreast: number, march: number | null, wide: number | null}} how
 * @returns {number | null}
 */
function widestRank(wides, { abreast, march, wide }) {
  if (march === null || wide === null || abreast < 1) return null;
  let widest = 0;
  for (let at = 0; at < wides.length; at += abreast) {
    widest = Math.max(widest, wides.slice(at, at + abreast).reduce((feet, stands) => feet + (stands ? wide : march), 0));
  }
  return widest;
}

/**
 * One figure of the table, or null.
 * @param {"freeFeet" | "speed" | "surprise" | "evade"} key
 * @returns {number | null}
 */
export function wideFigure(key) {
  const table = optTable(TRAVEL_DOC, WIDE_MARCH_TABLE);
  return isRecord(table) ? numOrNull(table[key]) : null;
}

/**
 * Whether a party marches wider than the wild lets it for free.
 * @param {unknown} formation the formation record
 * @returns {boolean}
 */
function marchesWide(formation) {
  const free = wideFigure("freeFeet");
  const width = widestRank(bodyWides(formation), {
    abreast: getFrontage(formation),
    march: atRestFormation(formation, "marchFrontageFeet"),
    wide: atRestFormation(formation, "wideFrontageFeet"),
  });
  return free !== null && width !== null && width > free;
}

/**
 * What a wide order costs a party on a ground: null for a party that is not wide, on open ground, or a figure not imported.
 * @param {unknown} formation the formation record
 * @param {unknown} ground a terrain key
 * @param {"speed" | "surprise" | "evade"} key
 * @returns {number | null}
 */
export const wideCost = (formation, ground, key) => (ground !== OPEN_GROUND && marchesWide(formation) ? wideFigure(key) : null);

/**
 * The factor of the day's pace a wide order adds, as a list of one, or of none; a party in the air marches in no order.
 * @param {unknown} formation the formation record
 * @param {unknown} ground a terrain key
 * @param {unknown} mode how the party moves
 * @returns {{key: string, factor: number}[]}
 */
export function widePace(formation, ground, mode) {
  const factor = mode === "flying" ? null : wideCost(formation, ground, "speed");
  return factor === null ? [] : [{ key: "pace.wide", factor }];
}

/**
 * The road a party has the use of: the one it is on, or none for a wide order.
 * @param {unknown} formation the formation record
 * @param {unknown} road
 * @returns {unknown}
 */
export const roadUsed = (formation, road) => (road !== "none" && marchesWide(formation) ? "none" : road);
