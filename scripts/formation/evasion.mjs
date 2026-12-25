// @ts-check
/**
 * What an evasion throw is worked out from (RR p. 284): the target the terrain
 * and the size of the fleeing group set, and a modifier for each circumstance
 * that holds. The circumstances are read off the party and the creature where
 * the module can tell them, and every one is open to change before the throw.
 * The magnitudes are the imported `evasion` and `evasionModifiers` tables'.
 */
import { evasionModifiers, evasionTarget } from "./encounters.mjs";
import { positiveFigure } from "../lib/util.mjs";

/** How the two sides' speeds compare: neither side is wholly faster, the fastest creature outpaces the slowest of the party, or the reverse. */
export const SPEED_ORDERS = Object.freeze(/** @type {const} */ (["even", "theyFaster", "partyFaster"]));

/**
 * @typedef {typeof SPEED_ORDERS[number]} SpeedOrder
 * @typedef {{size: number, speeds: SpeedOrder, theyFly: boolean, partyFlies: boolean, explorer: boolean, forlornHope: boolean, wide: boolean, sure: boolean}} Circumstances
 *   `size` counts the fleeing group in men; `wide` is a marching order too wide for the ground; `sure` is a flight that needs no throw because every creature is surprised
 * @typedef {{key: string, value: number}} EvasionPart
 * @typedef {{type?: unknown, run?: unknown}} SpeedRow
 */

/**
 * How the slowest of the party compares with the fastest creature; even where either is unknown.
 * @param {number | null | undefined} partySlowest
 * @param {number | null | undefined} creatureFastest
 * @returns {SpeedOrder}
 */
export function speedOrder(partySlowest, creatureFastest) {
  const party = positiveFigure(partySlowest);
  const creature = positiveFigure(creatureFastest);
  if (party === null || creature === null || party === creature) return "even";
  return creature > party ? "theyFaster" : "partyFaster";
}

/**
 * A creature's fastest pace and whether it flies, from its own land pace and the rows of its Speed table.
 * @param {number | null | undefined} land
 * @param {readonly (SpeedRow | null)[]} [rows]
 * @returns {{fastest: number | null, flies: boolean}}
 */
export function creaturePace(land, rows = []) {
  const paces = [land, ...rows.map((row) => row?.run)].map(positiveFigure).filter((n) => n !== null);
  return {
    fastest: paces.length > 0 ? Math.max(...paces) : null,
    flies: rows.some((row) => row?.type === "fly" && positiveFigure(row.run) !== null),
  };
}

/**
 * The throw's figures under the circumstances given. `sure` is true where no
 * throw is needed; `target` is null where the table or its terrain row is missing.
 * @param {string} terrain
 * @param {Circumstances} now
 * @param {number | null} [wideEvade] what a wide marching order costs the throw, null while not imported
 * @returns {{target: number | null, parts: EvasionPart[], modifier: number, sure: boolean}}
 */
export function evasionFigures(terrain, now, wideEvade = null) {
  const { sure, size, partyFlies, theyFly } = now;
  const read = evasionTarget({ terrain, partySize: size });
  const mods = evasionModifiers({
    terrain,
    monstersFly: theyFly,
    monstersWalk: !theyFly,
    partyFlies,
    explorerGuide: now.explorer,
    forlornHope: now.forlornHope,
    fasterMonsters: now.speeds === "theyFaster",
    slowerMonsters: now.speeds === "partyFaster",
  });
  /** @type {EvasionPart[]} */
  const parts = mods.parts;
  if (now.wide && wideEvade !== null && !mods.autoEvade) parts.push({ key: "wide", value: wideEvade });
  let modifier = 0;
  for (const part of parts) modifier += part.value;
  return { target: read.ok ? Number(read.target) : null, parts, modifier, sure: sure || mods.autoEvade };
}
