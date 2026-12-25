// @ts-check
/* global game */
/**
 * How far a sound carries (RR p. 266), printed for the Judge under the party's
 * listening throws: a row for each kind of sound with its reach in every
 * environment, what a door or a wall counts for, and the gear on a listener that
 * changes either (RR p. 142). Which row, environment and obstacle hold is the
 * Judge's to say, so nothing here decides what was heard. The figures are the
 * `earshot` and `earshotLess` tables of the formation document.
 */
import { DISTANCE_UNITS } from "../lib/distance-units.mjs";
import { findCarried, isWorn } from "../lib/item-model.mjs";
import { numOrNull } from "../lib/util.mjs";
import { formationValue } from "./constants.mjs";

/** @typedef {{sound: string} & Record<string, unknown>} EarshotRow */
/** @typedef {{doorFeet: number | null, stoneFeet: number | null, plugs: number | null}} EarshotLess */

const ENVIRONMENTS = Object.freeze(["quiet", "normal", "loud"]);
const TRUMPET = /\bear\s*trumpet/iu;
const EARPLUGS = /\bear\s*-?plugs?\b/iu;

/**
 * @param {string} key
 * @param {Record<string, string>} [data]
 * @returns {string}
 */
const loc = (key, data = {}) => game.i18n.format(`ACKS-FORMATION.earshot.${key}`, data);

/**
 * What lessens a sound, null for each figure not imported.
 * @returns {EarshotLess}
 */
function lessened() {
  const table = /** @type {Record<string, unknown> | null} */ (formationValue("earshotLess"));
  return { doorFeet: numOrNull(table?.["doorFeet"]), stoneFeet: numOrNull(table?.["stoneFeet"]), plugs: numOrNull(table?.["plugs"]) };
}

/**
 * A reach as the card prints it: whole miles as miles, the rest in feet, a dash for none.
 * @param {unknown} value
 * @returns {string}
 */
function reachText(value) {
  const feet = numOrNull(value);
  if (feet === null) return "—";
  const miles = feet / DISTANCE_UNITS.mi.feet;
  return miles > 0 && Number.isInteger(miles) ? loc("miles", { n: String(miles) }) : loc("feet", { n: String(feet) });
}

/**
 * The gear on a listener that changes a reach, in a few words; "" for none.
 * @param {unknown} actor
 * @returns {string}
 */
export function listenerGear(actor) {
  const { plugs } = lessened();
  const worn = /** @type {unknown} */ (findCarried(actor, EARPLUGS));
  return [
    worn !== null && isWorn(worn) && plugs !== null ? loc("plugs", { share: String(plugs) }) : "",
    findCarried(actor, TRUMPET) === null ? "" : loc("trumpet"),
  ].filter(Boolean).join(", ");
}

/**
 * The card's section of reaches, as `renderRollCard` takes one; none with nothing imported.
 * @returns {import("../lib/roll-card.mjs").RollCardSection[]}
 */
export function earshotSections() {
  const table = /** @type {{rows?: EarshotRow[]} | null} */ (formationValue("earshot"));
  const rows = table?.rows ?? [];
  if (rows.length === 0) return [];
  const { doorFeet, stoneFeet } = lessened();
  const chips = [
    doorFeet === null ? "" : loc("door", { feet: String(doorFeet) }),
    stoneFeet === null ? "" : loc("stone", { feet: String(stoneFeet) }),
  ].filter(Boolean).map((label) => ({ label, tooltipText: loc("lessTip") }));
  return ENVIRONMENTS.map((env, i) => ({
    title: loc(`env.${env}`),
    titleTooltip: loc("tip"),
    labels: { name: loc("sound"), aside: loc("auto"), total: loc("heard") },
    rows: rows.map((row) => ({ name: row.sound, aside: reachText(row[`${env}Auto`]), total: reachText(row[`${env}Heard`]) })),
    ...(i === ENVIRONMENTS.length - 1 ? { chips } : {}),
  }));
}
