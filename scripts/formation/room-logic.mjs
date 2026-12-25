// @ts-check
/**
 * What a dungeon's rooms hold (JJ 236-243): which band a die falls in, when
 * several rooms of one monster are its lair, and how the treasure stands against
 * the experience. Pure: every band, chance and letter is a row of the imported
 * `stocking` tables, handed in; a figure not read gives nothing.
 */

/** What a room may hold. */
export const ROOM_KINDS = Object.freeze(/** @type {const} */ (["empty", "monster", "trap", "unique"]));

/** @typedef {typeof ROOM_KINDS[number]} RoomKind */
/** @typedef {{id: string, name: string, level: number | null, kind: RoomKind, what: string, uuid: string, count: number | null, xp: number | null, lair: boolean, letter: string, sovereign: boolean}} Room `xp` is one creature's. */
/** @typedef {{id: RoomKind, min: number, max: number, treasure?: number | null}} Contents */
/** @typedef {{contents: Contents[], uniques: {id: string, level: number, name: string}[], loose: {level: number, letters: string}[], figures: {gpPerXp?: number | null}}} RoomTables */
/** @typedef {{units: boolean, least: number | null, chance: number | null}} LairFacts `units`: its lair is counted in groups; `least`: the fewest there; `chance`: its lair, in a hundred. */

/**
 * The row for a dungeon's level, the deepest printed for a level below it.
 * @template {{level: number}} T
 * @param {T[]} rows
 * @param {number} level
 * @returns {T | null}
 */
const atLevel = (rows, level) => rows.findLast((row) => row.level <= level) ?? null;

/**
 * The treasure type a die gives for treasure nothing guards.
 * @param {RoomTables["loose"]} loose
 * @param {number} level
 * @param {number} face
 */
export const looseLetter = (loose, level, face) => atLevel(loose, level)?.letters[face - 1] ?? "";

/**
 * How many letters that die chooses among, none where the page was not read.
 * @param {RoomTables["loose"]} loose
 * @param {number} level
 */
export const looseFaces = (loose, level) => atLevel(loose, level)?.letters.length ?? 0;

/**
 * The creatures the page offers for a unique room of a level.
 * @param {RoomTables["uniques"]} uniques
 * @param {number | null} level
 */
export function uniquesFor(uniques, level) {
  const deepest = atLevel(uniques, level ?? 0)?.level;
  return uniques.filter((row) => row.level === deepest).map(({ name }) => name);
}

/**
 * A printed line of a wandering table as a creature and the dice it comes in: the last parenthesis is its number.
 * @param {string} line
 * @returns {{name: string, dice: string}}
 */
export function creatureLine(line) {
  const at = line.lastIndexOf("(");
  const dice = at === -1 ? "" : line.slice(at + 1).replace(/\)\s*$/u, "").replaceAll(/\s/gu, "");
  return /\d/u.test(dice) ? { name: line.slice(0, at).trim(), dice } : { name: line.trim(), dice: "" };
}

/** Whether two rooms of one level hold the same monster. */
const alike = (/** @type {Room} */ a, /** @type {Room} */ b) => a.kind === "monster" && b.kind === "monster" && a.what !== "" && a.level === b.level && a.what.toLowerCase() === b.what.toLowerCase();

/**
 * The monsters that came up in more than one room of a level.
 * @param {Room[]} rooms
 * @returns {{what: string, level: number | null, rooms: Room[]}[]}
 */
export function repeated(rooms) {
  const firsts = rooms.filter((room, i) => rooms.findIndex((other) => alike(room, other)) === i);
  return firsts.map((room) => ({ what: room.what, level: room.level, rooms: rooms.filter((other) => alike(room, other)) })).filter((found) => found.rooms.length > 1);
}

/**
 * How a room's monsters stand to their lair (JJ 237): a kind that lairs in several groups has it where it came up more
 * than once, and none where it came up once unless one group may be a whole lair; any other throws its own chance.
 * @param {Room} room
 * @param {Room[]} rooms every room of the dungeon, this one among them
 * @param {LairFacts} facts
 * @returns {"lair" | "none" | "throw"}
 */
export function lairOf(room, rooms, { units, least, chance }) {
  const others = rooms.filter((other) => other.id !== room.id && alike(room, other));
  if (units && others.length > 0) return others.some((other) => other.lair) ? "none" : "lair";
  if (chance === null || (units && least !== 1)) return "none";
  return "throw";
}

/** The first figure a printed average states, its thousands joined. */
export const averageGp = (/** @type {string | undefined} */ value) => {
  const found = /\d[\d,]*/u.exec(value ?? "")?.[0];
  return found === undefined ? null : Number(found.replaceAll(",", ""));
};

/** Whether a room's contents are a creature. */
export const holdsCreature = (/** @type {RoomKind} */ kind) => kind === "monster" || kind === "unique";

/**
 * What each level's monsters are worth in experience and its treasure in gold, beside what the page aims at.
 * @param {Room[]} rooms
 * @param {Record<string, {avgValue?: string}>} types the treasure types by letter
 * @param {number | null} gpPerXp
 * @returns {{level: number | null, rooms: number, xp: number, gp: number, aim: number | null, unknown: number}[]} `unknown`: monsters and treasure of no known worth
 */
export function levelsOf(rooms, types, gpPerXp) {
  const levels = [...new Set(rooms.map((room) => room.level))].toSorted((a, b) => (a ?? 0) - (b ?? 0));
  return levels.map((level) => {
    const here = rooms.filter((room) => room.level === level);
    const hoards = here.filter((room) => room.letter !== "").map((room) => averageGp(types[room.letter.toUpperCase()]?.avgValue));
    const foes = here.filter((room) => holdsCreature(room.kind) && room.count !== null && room.count > 0);
    const xp = foes.reduce((n, room) => n + (room.xp ?? 0) * (room.count ?? 0), 0);
    return {
      level, rooms: here.length, xp,
      gp: hoards.reduce((/** @type {number} */ n, gp) => n + (gp ?? 0), 0),
      aim: gpPerXp === null ? null : xp * gpPerXp,
      unknown: hoards.filter((gp) => gp === null).length + foes.filter((room) => room.xp === null).length,
    };
  });
}

/** What the monsters of a room are worth together. */
const strengthOf = (/** @type {Room} */ { count, xp }) => (count ?? 0) * (xp ?? 0);

/**
 * The room a monster that stays makes its lair in (RR 386-387): the deepest one nothing
 * lives in, or in a full dungeon the weakest lair, where the comer is the stronger.
 * @param {Room} comer
 * @param {Room[]} rooms
 * @param {boolean} full
 * @returns {Room | null} null where there is none for it
 */
export function roomFor(comer, rooms, full) {
  const lived = rooms.filter((room) => (room.kind === "monster" || room.kind === "unique") && (room.count ?? 0) > 0);
  const free = full ? [] : rooms.filter((room) => !lived.includes(room));
  const deepest = free.toSorted((a, b) => (b.level ?? 0) - (a.level ?? 0))[0];
  if (deepest) return deepest;
  const weakest = lived.filter((room) => room.lair || !full).toSorted((a, b) => strengthOf(a) - strengthOf(b))[0];
  return weakest && strengthOf(weakest) < strengthOf(comer) ? weakest : null;
}
