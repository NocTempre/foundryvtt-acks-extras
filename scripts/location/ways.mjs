// @ts-check
/* global game */
/**
 * The hidden ways out of a place: from where, to which place, how each is
 * hidden, and which side has found it. A side reads the ways it has found and
 * no other; how a way is hidden stays with the Judges.
 */
import { docOf } from "../lib/util.mjs";
import { sidesOf } from "./fire/choices.mjs";

/** @typedef {import("./fire/choices.mjs").Side} Side */
/** @typedef {import("./secret-fields.mjs").Way} Way */

/** @type {(place: object) => Way[]} A place's ways, a copy. */
export const storedWays = (place) => /** @type {{toObject: () => {system: {ways: Way[]}}}} */ (place).toObject().system.ways;

/** @type {(place: import("./fire/fields.mjs").FirePlace, ways: Way[]) => Promise<unknown>} */
export const writeWays = (place, ways) => place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { ways } })));

/** Every side that may find a way: the parties, and a player's character who marches in none. */
export const everySide = () => [...new Map(game.users.contents.flatMap((user) => sidesOf(user)).map((side) => [side.uuid, side])).values()];

/**
 * The ways a seat's sides have found.
 * @param {Way[]} ways
 * @param {Side[]} sides
 */
export function foundWays(ways, sides) {
  const mine = new Set(sides.map(({ uuid }) => uuid));
  return ways.filter(({ foundBy }) => foundBy.some(({ uuid }) => mine.has(uuid)));
}

/**
 * One end of a way as a seat reads it: its name, and the document to open where this seat may.
 * @param {string} uuid
 * @param {string} name
 */
export function endOf(uuid, name) {
  const doc = /** @type {{name: string, testUserPermission?: (user: unknown, level: string) => boolean} | null} */ (/** @type {unknown} */ (docOf(uuid)));
  // One in a compendium is a list entry until it is loaded, and a Judge may open it all the same.
  const opens = doc && (doc.testUserPermission?.(game.user, "LIMITED") ?? game.user.isGM);
  return { name: doc?.name ?? name, uuid: opens ? uuid : "" };
}
