// @ts-check
/**
 * The groups of a place as they come and go: who in a lair can think, a woken
 * lair sent to the encounter table, and one sent back to sleep.
 */
import { creatureKeys } from "../../lib/vocab.mjs";
import { LAIR } from "./fields.mjs";
import { mindsAwake } from "./logic.mjs";
import { addGroup, act, nameOf, patchLair, storedUnrest, takeOff, whoIn, keptTable, rowsOf } from "./store.mjs";

/** @typedef {import("./fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("./fields.mjs").Named} Named */
/** @typedef {import("./fields.mjs").Lair} Lair */

/**
 * How many a text names that can think, by the kinds a place holds for it.
 * @param {string} who names with their counts, as the encounter table writes them
 * @param {Named[]} minds
 */
export function thinkersIn(who, minds) {
  const known = minds.flatMap(({ uuid, name }) => [name, nameOf(uuid)]).filter(Boolean).flatMap((name) => [...creatureKeys(name)]);
  const kinds = new Set(known);
  return who.split(/(?<=\)),/u).reduce((sum, one) => {
    const { count = "1" } = /\((?<count>\d+)\)/u.exec(one)?.groups ?? {};
    const [name = ""] = one.split("(", 1);
    return [...creatureKeys(name.trim())].some((key) => kinds.has(key)) ? sum + Number(count) : sum;
  }, 0);
}

/**
 * How many of a lair can think: as typed, else counted.
 * @param {Lair} lair
 * @param {Named[]} minds
 */
export const mindsOf = (lair, minds) => lair.minds ?? thinkersIn(whoIn(lair), minds);

/**
 * How many are up who can think: on the table, and in the lairs woken but not on it yet.
 * @param {UnrestPlace} place
 */
export function mindsUp(place) {
  const { noise, waking } = storedUnrest(place);
  const stirring = noise.lairs.filter(({ state }) => state === LAIR.stirring).reduce((sum, lair) => sum + mindsOf(lair, waking.minds), 0);
  return stirring + mindsAwake(rowsOf(keptTable(place)));
}

/**
 * Send a woken lair to the encounter table.
 * @param {UnrestPlace} place
 * @param {string} lairId
 * @returns {Promise<number | null>} the row it took; null where there is no table or it already walks
 */
export const joinTable = (place, lairId) => act(place, async ({ noise, waking }) => {
  const lair = noise.lairs.find(({ id }) => id === lairId);
  if (!lair || rowsOf(keptTable(place)).some(({ groups }) => groups.some((group) => group.lair === lairId))) return null;
  const row = await addGroup(place, { text: whoIn(lair) || lair.name, from: lair.name, lair: lairId, minds: mindsOf(lair, waking.minds) });
  if (row !== null) await patchLair(place, lairId, { state: LAIR.walking });
  return row;
});

/**
 * Lay a lair's sleepers down again, off the table where they walk it.
 * @param {UnrestPlace} place
 * @param {string} lairId
 */
export const sleepAgain = (place, lairId) => act(place, async () => {
  const walking = rowsOf(keptTable(place)).flatMap(({ groups }) => groups).filter(({ lair }) => lair === lairId).map(({ id }) => id);
  await takeOff(place, walking, true);
  if (storedUnrest(place).noise.lairs.some(({ id, state }) => id === lairId && state)) await patchLair(place, lairId, { state: LAIR.asleep });
});
