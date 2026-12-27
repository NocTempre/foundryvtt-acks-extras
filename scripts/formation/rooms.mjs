// @ts-check
/* global ChatMessage, Roll, foundry, fromUuid */
/**
 * Stocking a dungeon room by room (JJ 236-243), kept on the place the dungeon
 * is: what each room holds, which monsters are in their lair, what treasure is
 * there. Every result lands in a field of the place's Forays tab. The
 * arithmetic is `room-logic.mjs`.
 */
import { lairChanceOf, lineReading } from "../lib/group-encounter-logic.mjs";
import { variantAt } from "../lib/library-choices.mjs";
import { xpValueOf } from "../lib/monster-xp.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { fullness } from "../magic/devotion-logic.mjs";
import * as services from "../lib/services.mjs";
import { bandDie, bracketRow, optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { DELVE_ENCOUNTER_DOC } from "./constants.mjs";
import { creatureNamed, creatureOf } from "./creature-member.mjs";
import { averageGp, creatureLine, lairOf, levelsOf, looseFaces, looseLetter, repeated, roomFor } from "./room-logic.mjs";
import { formationSets } from "./rules.mjs";

/** @typedef {import("./room-logic.mjs").Room} Room */
/** @typedef {import("./room-logic.mjs").RoomKind} RoomKind */
/** @typedef {import("./room-logic.mjs").RoomTables} RoomTables */
/** @typedef {import("./room-logic.mjs").LairFacts} LairFacts */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */
/** @typedef {{level: number | null, rooms: number | null, empty: number | null, trap: number | null}} Stocking */
/** @typedef {Actor.Stored & {system: {rooms: Room[], stocking: Stocking}}} Place */
/** @typedef {{kind?: RoomKind | "", uuid?: string, count?: number | null}} Said What a hand said a room holds, `uuid` its creature or trap; the rest is thrown. */
/** @typedef {{room: Room, how: string[], stays?: LairFacts}} Stocked `stays` waits for every room to be known. */

export const ROOM_PREFIX = "ACKS-FORMATION.room";
const loc = makeLoc(ROOM_PREFIX);

/** The tables a dungeon is stocked from, loaded as a press begins. */
export const roomSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["rooms"]);

/** The most rooms one press stocks. */
const MOST_ROOMS = 100;
const PERCENT = 100;

/**
 * The imported tables, empty where none are read.
 * @returns {RoomTables}
 */
export function roomTables() {
  const rows = (/** @type {string} */ id) => /** @type {{rows?: unknown[]} | null} */ (optTable("stocking", id))?.rows ?? [];
  return /** @type {RoomTables} */ (/** @type {unknown} */ ({ contents: rows("contents"), uniques: rows("uniques"), loose: rows("loose"), figures: optTable("stocking", "figures") ?? {} }));
}

/** The treasure types by letter, empty where none are read. */
const treasureTypes = () => /** @type {Record<string, {avgValue?: string}>} */ (optTable("treasure", "typeClassic") ?? {});

/**
 * How each level's treasure stands against its monsters.
 * @param {Room[]} rooms
 */
export const levelsNow = (rooms) => levelsOf(rooms, treasureTypes(), roomTables().figures.gpPerXp ?? null);

/**
 * The chance of treasure in a room nothing guards: a hand's own over the page's, null for a room that has none of its own.
 * @param {Partial<Stocking>} stocking
 * @param {RoomKind} kind
 * @returns {number | null}
 */
export function treasureChance(stocking, kind) {
  if (kind !== "empty" && kind !== "trap") return null;
  return stocking[kind] ?? roomTables().contents.find((row) => row.id === kind)?.treasure ?? null;
}

/* ------------------------- the record ------------------------- */

/** @param {Place} place */
const plainRooms = (place) => /** @type {{rooms: Room[]}} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (place.system)).toObject())).rooms;

/**
 * Write the place's rooms, each write in its turn, so it changes what the one before it left.
 * @param {Place} place
 * @param {(rooms: Room[]) => Room[] | Promise<Room[]>} change
 */
export const writeRooms = (place, change) => inTurn(place, async () => {
  await place.update(/** @type {never} */ ({ "system.rooms": await change(plainRooms(place)) }));
});

/**
 * Write fields of one room; a room no longer listed writes nothing.
 * @param {Place} place
 * @param {string} id
 * @param {(room: Room) => Partial<Room> | Promise<Partial<Room>>} change
 */
export const writeRoom = (place, id, change) => writeRooms(place, (rooms) => Promise.all(rooms.map(async (room) => (room.id === id ? { ...room, ...(await change(room)) } : room))));

/**
 * A room nobody has stocked, numbered after the ones already listed.
 * @param {number} number
 * @param {number | null} level
 * @returns {Room}
 */
export const freshRoom = (number, level) => ({ id: foundry.utils.randomID(), name: loc("numbered", { n: String(number) }), level, kind: "empty", what: "", uuid: "", count: null, xp: null, lair: false, letter: "", sovereign: false });

/* ------------------------- the creatures ------------------------- */

/**
 * What a room keeps of a creature: its document, its name and what one of it is worth in experience.
 * @param {string} name
 * @param {Actor.Stored | null} actor
 * @returns {{what: string, uuid: string, xp: number | null}}
 */
function readCreature(name, actor) {
  const worth = xpValueOf(actor);
  return { what: actor?.name ?? name, uuid: actor?.uuid ?? "", xp: worth === null ? null : Math.trunc(worth) };
}

/**
 * What a room keeps of the creature or trap a hand put in it, and the kind of room that makes it.
 * @param {string} key its document, or a variant's key in the list of creatures
 * @returns {Promise<{kind: RoomKind, actor: Actor.Stored | null, held: {what: string, uuid: string, xp: number | null}} | null>} null where nothing answers
 */
export async function thingAt(key) {
  const variant = key.includes(".") ? null : await variantAt(key);
  const uuid = variant?.uuid ?? key;
  const doc = /** @type {{documentName: string, name: string} | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid))));
  if (!doc) return null;
  if (doc.documentName !== "Actor") return { kind: "trap", actor: null, held: { what: doc.name, uuid, xp: null } };
  const name = variant?.name ?? doc.name;
  const actor = await creatureOf(name, uuid);
  return { kind: "monster", actor, held: readCreature(name, actor) };
}

/** What a room keeps of the creature or trap a hand put in it, nothing where none answers. */
export const heldAt = async (/** @type {string} */ uuid) => (await thingAt(uuid))?.held ?? { what: "", uuid: "", xp: null };

/** What a room keeps of a creature the page names, its document where one is held. */
export const creatureTold = async (/** @type {string} */ name) => readCreature(name, await creatureNamed(name));

/** The treasure type a creature's sheet states. */
const letterOn = (/** @type {Actor.Stored | null} */ actor) => (/** @type {{details?: {treasure?: {type?: string}}} | undefined} */ (actor?.system)?.details?.treasure?.type ?? "").trim();

/**
 * How a creature keeps its lair in a dungeon: in groups or not, the fewest groups, and its chance.
 * @param {Actor.Stored | null} actor
 * @returns {Promise<LairFacts>}
 */
async function lairFacts(actor) {
  if (!actor) return { units: false, least: null, chance: null };
  const { unit, count } = lineReading(actor, "dungeon", "lair");
  const formula = unit ? count.slice(0, count.length - unit.length).trim() : "";
  const least = formula && Roll.validate(formula) ? (await new Roll(formula).evaluate({ minimize: true })).total : null;
  return { units: unit !== "", least, chance: lairChanceOf(actor) };
}

/* ------------------------- the throws ------------------------- */

/**
 * @param {string} formula
 * @param {Rolled[]} dice
 */
async function throwDice(formula, dice) {
  const roll = await new Roll(formula).evaluate();
  dice.push(roll);
  return roll.total;
}

/**
 * The page's throws for a monster: its level by the dungeon's, then its line of that level's list (JJ 36-37).
 * @param {number | null} level
 * @param {Rolled[]} dice
 * @returns {Promise<{name: string, dice: string, how: string}>}
 */
async function drawMonster(level, dice) {
  const levels = /** @type {Record<string, {min: number, max: number, level: number}[]> | null} */ (optTable(DELVE_ENCOUNTER_DOC, "monsterLevels"));
  const lists = /** @type {Record<string, {min: number, max: number, name: string}[]> | null} */ (optTable(DELVE_ENCOUNTER_DOC, "wandering"));
  const bands = levels?.[String(level)] ?? [];
  const first = bandDie(bands);
  if (!first) return { name: "", dice: "", how: loc(level === null ? "card.noLevel" : "card.noMonsters") };
  const one = await throwDice(first, dice);
  const monster = /** @type {{level?: number} | null} */ (bracketRow(bands, one))?.level ?? 0;
  const list = lists?.[String(monster)] ?? [];
  const second = bandDie(list);
  if (!second) return { name: "", dice: "", how: loc("card.noMonsters") };
  const two = await throwDice(second, dice);
  const line = creatureLine(/** @type {{name?: string} | null} */ (bracketRow(list, two))?.name ?? "");
  return { ...line, how: loc("card.drawn", { first: String(one), level: String(monster), second: String(two) }) };
}

/**
 * Treasure nothing guards: the chance of any, then the type the level gives.
 * @param {number | null} chance
 * @param {number | null} level
 * @param {Rolled[]} dice
 * @returns {Promise<{letter: string, how: string}>}
 */
async function throwLoose(chance, level, dice) {
  if (chance === null) return { letter: "", how: "" };
  const roll = await throwDice(`1d${PERCENT}`, dice);
  const how = loc("card.treasureThrow", { roll: String(roll), chance: String(chance) });
  if (roll > chance) return { letter: "", how };
  const { loose } = roomTables();
  const faces = looseFaces(loose, level ?? 0);
  if (faces === 0) return { letter: "", how: `${how} ${loc("card.noLetter")}` };
  return { letter: looseLetter(loose, level ?? 0, await throwDice(`1d${faces}`, dice)), how };
}

/**
 * Whether a room's monsters are in their lair, with every room beside it known.
 * @param {Stocked} stocked
 * @param {Room[]} rooms
 * @param {Rolled[]} dice
 */
async function settleLair({ room, how, stays }, rooms, dice) {
  if (!stays) return;
  const stands = lairOf(room, rooms, stays);
  let lair = stands === "lair";
  if (stands === "throw") {
    const roll = await throwDice(`1d${PERCENT}`, dice);
    lair = roll <= (stays.chance ?? 0);
    how.push(loc("card.lairThrow", { roll: String(roll), chance: String(stays.chance) }));
  } else if (lair) how.push(loc("card.lairShared"));
  const actor = await creatureOf(room.what, room.uuid);
  Object.assign(room, { lair, letter: lair ? letterOn(actor) : "" });
}

/** How many a line's dice give, null where it prints none that can be thrown. */
const throwCount = async (/** @type {string} */ formula, /** @type {Rolled[]} */ dice) => (formula && Roll.validate(formula) ? throwDice(formula, dice) : null);

/**
 * The kind of room a hand said, else the one what it put there makes. A creature is no trap, nor a trap a creature, whatever was said.
 * @param {Said} said
 * @param {RoomKind | ""} [made] what the thing put there makes the room
 * @returns {RoomKind | ""}
 */
export const kindSaid = ({ kind = "" }, made = "") => {
  const clashes = made !== "" && kind !== "empty" && (kind === "trap") !== (made === "trap");
  return kind === "" || clashes ? made : kind;
};

/**
 * Throw for what one room holds, or take what a hand said.
 * @param {Room} room
 * @param {Partial<Stocking>} stocking
 * @param {Said} said
 * @param {Rolled[]} dice
 * @returns {Promise<Stocked>}
 */
async function stockRoom(room, stocking, said, dice) {
  const how = [];
  const put = said.uuid ? await thingAt(said.uuid) : null;
  let kind = kindSaid(said, put?.kind);
  if (kind === "") {
    const { contents } = roomTables();
    const roll = await throwDice(bandDie(contents) ?? "", dice);
    kind = /** @type {{id?: RoomKind} | null} */ (bracketRow(contents, roll))?.id ?? "empty";
    how.push(loc("card.contentsThrow", { roll: String(roll) }));
  }
  const held = /** @type {Room} */ ({ ...room, kind, what: "", uuid: "", count: said.count ?? null, xp: null, lair: false, letter: "", sovereign: false });
  if (kind !== "monster") {
    const { letter, how: thrown } = await throwLoose(treasureChance(stocking, kind), room.level, dice);
    if (thrown) how.push(thrown);
    return { room: { ...held, ...put?.held, letter }, how };
  }
  const drawn = put?.actor ? { name: put.held.what, dice: "", how: "" } : await drawMonster(room.level, dice);
  if (drawn.how) how.push(drawn.how);
  const actor = put?.actor ?? await creatureNamed(drawn.name);
  const formula = drawn.dice || (actor ? lineReading(actor, "dungeon", "wandering").formula : "");
  const count = said.count ?? await throwCount(formula, dice);
  return { room: { ...held, ...readCreature(drawn.name, actor), count }, how, stays: await lairFacts(actor) };
}

/* ------------------------- the presses ------------------------- */

/** What a room holds, in a few words. */
export const holdsText = (/** @type {Room} */ room) => {
  const what = room.what || (room.kind === "monster" ? loc("unnamed") : "");
  return [loc(`kind.${room.kind}`), [what, room.count === null ? "" : `× ${room.count}`].filter(Boolean).join(" ")].filter(Boolean).join(": ");
};

/**
 * Tell the Judges what was stocked, and which kinds came up more than once.
 * @param {Place} place
 * @param {Stocked[]} stocked
 * @param {Room[]} rooms
 * @param {Rolled[]} rolls
 */
async function postRooms(place, stocked, rooms, rolls) {
  const touched = new Set(stocked.map(({ room }) => room.id));
  const shared = repeated(rooms).filter((found) => found.rooms.some(({ id }) => touched.has(id)));
  const content = renderRollCard({
    title: loc("card.title"),
    subtitle: place.name,
    sections: [{ rows: stocked.map(({ room, how }) => ({
      name: room.name,
      detail: how.join(" "),
      outcome: [holdsText(room), room.lair ? loc("card.inLair") : ""].filter(Boolean).join(", "),
      total: room.letter ? loc("card.type", { letter: room.letter }) : "",
      emphasis: /** @type {const} */ ("neutral"),
    })) }],
    lines: [...shared.map((found) => loc("card.shared", { what: found.what, rooms: found.rooms.map(({ name }) => name).join(", ") })), loc("card.cite")],
  });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
}

/**
 * Stock new rooms, as many as are asked for.
 * @param {Place} place
 * @param {Partial<Stocking>} [said] what a hand set over the place's own figures
 * @returns {Promise<boolean>} false where the page the rooms are thrown on is not read
 */
export async function stockRooms(place, said = {}) {
  if (roomTables().contents.length === 0) return false;
  const stocking = { ...place.system.stocking, ...said };
  const had = plainRooms(place);
  const wanted = Math.min(MOST_ROOMS, Math.max(1, stocking.rooms ?? 1));
  /** @type {Rolled[]} */
  const dice = [];
  /** @type {Stocked[]} */
  const stocked = [];
  for (let i = 1; i <= wanted; i += 1) stocked.push(await stockRoom(freshRoom(had.length + i, stocking.level ?? null), stocking, {}, dice));
  const all = [...had, ...stocked.map(({ room }) => room)];
  for (const one of stocked) await settleLair(one, all, dice);
  await writeRooms(place, (rooms) => [...rooms, ...stocked.map(({ room }) => room)]);
  await postRooms(place, stocked, all, dice);
  return true;
}

/**
 * Stock one room anew, by the dice or as a hand said.
 * @param {Place} place
 * @param {Room} room
 * @param {Said} [said]
 * @returns {Promise<boolean>} false where the page is not read and nothing was said
 */
export async function restockRoom(place, room, said = {}) {
  if (roomTables().contents.length === 0 && !said.kind) return false;
  /** @type {Rolled[]} */
  const dice = [];
  const one = await stockRoom(room, place.system.stocking, said, dice);
  const all = plainRooms(place).map((held) => (held.id === room.id ? one.room : held));
  await settleLair(one, all, dice);
  await writeRoom(place, room.id, () => one.room);
  await postRooms(place, [one], all, dice);
  return true;
}

/**
 * What the rooms nothing guards hold in treasure, at the average of each type.
 * @param {Room[]} rooms
 */
const unclaimedGp = (rooms) => rooms.reduce((n, room) => n + (room.kind !== "monster" && room.kind !== "unique" && room.letter ? worthOfType(room.letter) : 0), 0);

/** The average worth of a treasure type, 0 for one that is not read. */
const worthOfType = (/** @type {string} */ letter) => averageGp(treasureTypes()[letter.toUpperCase()]?.avgValue) ?? 0;

/**
 * The chance a newcomer makes its lair here, and what unclaimed treasure multiplies it by where it draws the creature; no chance where a figure it needs is not read.
 * @param {Actor.Stored | null} actor
 * @param {Room[]} rooms
 * @returns {{chance: number | null, times: number | null}}
 */
function stayingOf(actor, rooms) {
  const own = actor ? lairChanceOf(actor) : null;
  const wants = worthOfType(letterOn(actor));
  if (own === null || wants === 0 || unclaimedGp(rooms) < wants) return { chance: own, times: null };
  const { lairTimes = null } = /** @type {{lairTimes?: number | null}} */ (optTable("devotion", "enticeProse") ?? {});
  return { chance: lairTimes === null ? null : own * lairTimes, times: lairTimes };
}

/**
 * A monster finds its way into the dungeon and may make its lair there (RR
 * 386-387): its lair chance, raised by the page's measure where treasure enough
 * for its kind lies unclaimed, then the deepest room free. A full dungeon gives up its weakest lair to a stronger one.
 * @param {Place} place
 * @param {Said & {chance?: number | null}} [said]
 * @returns {Promise<boolean>} false where no monster can be named
 */
export async function arrive(place, said = {}) {
  /** @type {Rolled[]} */
  const dice = [];
  const had = plainRooms(place);
  const { stocking } = place.system;
  const { room: comer, how } = await stockRoom(freshRoom(had.length + 1, stocking.level ?? null), stocking, { ...said, kind: "monster" }, dice);
  if (comer.what === "") return false;
  const actor = await creatureOf(comer.what, comer.uuid);
  const { chance, times } = said.chance === undefined || said.chance === null ? stayingOf(actor, had) : { chance: said.chance, times: null };
  if (chance === null) {
    await postArrival(place, comer, [...how, loc("card.noChance")], "", dice);
    return true;
  }
  const roll = await throwDice(`1d${PERCENT}`, dice);
  how.push(loc("card.lairThrow", { roll: String(roll), chance: String(chance) }), times === null ? "" : loc("card.enticed", { n: String(times) }));
  if (roll > chance) {
    await postArrival(place, comer, how, loc("card.passed"), dice);
    return true;
  }
  const { lairs, most } = fullness(/** @type {import("../magic/devotion-logic.mjs").Den[]} */ (had), /** @type {import("../magic/devotion-logic.mjs").Figures} */ (optTable("devotion", "attuneProse") ?? {}));
  const taken = roomFor(comer, had, most !== null && lairs >= most);
  if (!taken) {
    await postArrival(place, comer, how, loc("card.noRoom"), dice);
    return true;
  }
  const { kind, what, uuid, count, xp } = comer;
  await writeRoom(place, taken.id, () => ({ kind, what, uuid, count, xp, lair: true, sovereign: false }));
  await postArrival(place, comer, how, loc(taken.lair ? "card.ousted" : "card.settled", { room: taken.name, what: taken.what }), dice);
  return true;
}

/**
 * Tell the Judges who came and where they settled.
 * @param {Place} place
 * @param {Room} comer
 * @param {string[]} how
 * @param {string} outcome
 * @param {Rolled[]} rolls
 */
async function postArrival(place, comer, how, outcome, rolls) {
  const content = renderRollCard({ title: loc("card.arrivalTitle"), subtitle: place.name, sections: [{ rows: [{ name: holdsText(comer), detail: how.filter(Boolean).join(" "), outcome, total: "", emphasis: "neutral" }] }], lines: [loc("card.arrivalCite")] });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
}

/**
 * Open a pot with a room's treasure listed to deal.
 * @param {Place} place
 * @param {Room} room
 */
export async function dealRoom(place, room) {
  const finds = /** @type {{offer?: (found: {name: string, what: string, letter: string, creature: unknown}) => Promise<unknown>} | null} */ (services.get("treasure-finds"));
  const creature = room.kind === "monster" ? await creatureOf(room.what, room.uuid) : null;
  await finds?.offer?.({ name: `${place.name}: ${room.name}`, what: room.what || room.name, letter: room.letter, creature });
}
