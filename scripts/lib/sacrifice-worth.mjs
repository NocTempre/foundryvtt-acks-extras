// @ts-check
/**
 * What a sacrificed creature is worth.
 */

/** @typedef {import("../magic/devotion-logic.mjs").Den} Den */

export const lives = (/** @type {Den} */ { kind, count }) => (kind === "monster" || kind === "unique") && (count ?? 0) > 0;

/**
 * What the monsters of a dungeon are worth in experience.
 * @param {readonly Den[]} rooms
 * @returns {{all: number, sworn: number}} `sworn`: those who hold the caster sovereign
 */
export function worthOf(rooms) {
  const xp = (/** @type {readonly Den[]} */ some) => some.filter(lives).reduce((n, room) => n + (room.count ?? 0) * (room.xp ?? 0), 0);
  return { all: xp(rooms), sworn: xp(rooms.filter((room) => room.sovereign)) };
}
