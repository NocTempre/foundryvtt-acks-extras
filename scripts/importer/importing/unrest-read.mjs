// @ts-check
/* global foundry, game */
/**
 * What stirs in a place, read from the book that prints it: how loud each act is
 * and how far it carries, the lairs that hear it, how the woken take to the party,
 * who may rise at dawn, who clears its rooms, and its altars and pools.
 */
import { creatureResolver } from "../../formation/creature-link.mjs";
import { capital, nameAt, numberAt, signedAt, spanAt, timeAt } from "../transforms/unrest-records.mjs";
import { rangeOf } from "../transforms/games-records.mjs";
import { cellsOfEntry, passagesOf } from "./games.mjs";
import { importedActor, importedItem } from "./target.mjs";

/** @typedef {import("../../location/unrest/fields.mjs").Unrest} Unrest */
/** @typedef {import("../../location/unrest/fields.mjs").Riser} Riser */
/** @typedef {import("../transforms/unrest-records.mjs").At} At */
/** @typedef {import("../transforms/unrest-records.mjs").Words} Words */
/** @typedef {import("../transforms/unrest-records.mjs").Span} Span */
/** @typedef {import("../transforms/unrest-records.mjs").StatedWay} StatedWay */
/** @typedef {import("../transforms/unrest-records.mjs").StatedRiser} StatedRiser */
/** @typedef {{name: Words, draws?: boolean, causes: Words[], also?: {entry: string, name: Words}[], steps: [para: number, feet: number, needs: number][]}} StatedLevel `also` are causes another passage tells */
/** @typedef {{rooms: string[], entry: string, name: Words, count?: At}} StatedRooms rooms whose sleepers another room's text tells: who is in each, one where it prints no count */
/** @typedef {{entry: string, levels: StatedLevel[], barrier: At, ways: StatedWay[], lairs: (string | StatedRooms)[]}} StatedNoise */
/** @typedef {{entry: string, table: string, every: At, arrive: At}} StatedKept */
/** @typedef {{entry: string, table: string, cap: At, passAt: At, reasons: {name: Span, talk?: boolean}[], bonus: At, results: {shift?: At, fights?: boolean}[], minds: Words[]}} StatedWaking `results` in the order of the table's rows */
/** @typedef {{entry: string, actor: string, perMind: At, wakes: (StatedRiser & {entry?: string})[], doors: {entry: string, rows: StatedRiser[]}}} StatedSleeper */
/** @typedef {{name: Words, actor?: string, stops: At, come?: At, every?: At, most: At}} StatedBand one kind of those who clear; one joins where the page prints no count, and each week where it prints no other */
/** @typedef {{band: number, roll?: At, up?: At, of?: At, rises?: boolean}} StatedLoss `band` counts in the order of the bands */
/** @typedef {{rooms: string[], chance: At, tolls: At[]}} StatedStand rooms with odds of their own and the losses set for each band */
/** @typedef {{entry: string, table: string, first: At, past: At, risen: {actor: string, name: Words}, bands: StatedBand[], tries: {beats?: string, losses: StatedLoss[]}[], rooms: (string | StatedRooms)[], stands: StatedStand, camps: string[], hoard: string, newcomers: string}} StatedClearing `tries` in the order of the table's rows, whose places are theirs */
/** @typedef {{place: string, count?: number, near?: boolean, pool?: boolean}} StatedAltar an altar in a place, or in a hall near it */
/** @typedef {{entry: string, list: StatedAltar[], needs: At, readers: {id?: string, name: Words, sure?: boolean}[], brings: Words[], level: number, gains: string, heals: At, resists: At, pools: {entry: string, harm: At, pleasedAt: At, quiet: At, pleasers: {name: Span, bonus: At, chaotic?: boolean}[]}}} StatedAltars `level` counts in the order of the noise's */
/** @typedef {{noise: StatedNoise, kept: StatedKept, waking: StatedWaking, sleeper: StatedSleeper, clearing: StatedClearing, altars: StatedAltars, pictures: Record<string, import("./games.mjs").Picture>, pages: Record<keyof Unrest["cites"], number[]>}} StatedUnrest `pages` are those each tab stands on */
/** @typedef {{uuid: string}} Linked */
/** @typedef {(id: string) => Promise<Linked | null>} Find */

const DESCRIPTION = "description";
const newId = () => foundry.utils.randomID();

/** @param {string} entry */
export const parasOf = (entry) => passagesOf(entry, DESCRIPTION);

/**
 * The actor imported for a cookbook id, both blank for none.
 * @param {string | undefined} id
 * @returns {Promise<{uuid: string, name: string}>}
 */
async function actorOf(id) {
  const { uuid, name } = /** @type {Linked & {name: string} | null} */ (id ? await importedActor(id, { copies: false }) : null) ?? { uuid: "", name: "" };
  return { uuid, name };
}

/**
 * Each lair by its cookbook id, with who sleeps there where its own room does not say.
 * @param {(string | StatedRooms)[]} stated
 */
async function lairsOf(stated) {
  const lairs = [];
  let nth = 0;
  for (const one of stated) {
    if (typeof one === "string") lairs.push({ id: one, who: "", nth: "" });
    else {
      const paras = await parasOf(one.entry);
      const who = `${nameAt(paras, one.name)} (${timeAt(paras, one.count) || "1"})`;
      for (const id of one.rooms) {
        nth += 1;
        lairs.push({ id, who, nth: `, ${nth}` });
      }
    }
  }
  return lairs;
}

/**
 * How loud each act is, how far it carries, the ways out and the lairs that hear it.
 * @param {StatedNoise} stated
 * @returns {Promise<Partial<Unrest["noise"]>>}
 */
export async function noiseOf({ entry, levels, barrier, ways, lairs }) {
  const paras = await parasOf(entry);
  const rows = levels.map((level) => ({ id: newId(), ...level }));
  const figure = (/** @type {number} */ para, /** @type {number} */ word) => signedAt(paras, [para, word]);
  const outs = [];
  for (const { door, time, unit = "" } of ways) {
    /** @type {unknown} */
    const type = await importedItem(door);
    const { name = "", uuid = "" } = /** @type {{name?: string, uuid?: string} | null} */ (type) ?? {};
    outs.push({ id: newId(), name, time: timeAt(paras, time), unit, door: uuid });
  }
  const held = [];
  for (const { id, who, nth } of await lairsOf(lairs)) {
    const { uuid, name } = await actorOf(id);
    held.push({ id: newId(), uuid, name: name + nth, who, minds: null, way: "", feet: null, needs: null, needsFor: "", state: "" });
  }
  const causes = [];
  for (const { id, causes: here, also = [] } of rows) {
    const named = here.map((cause) => nameAt(paras, cause));
    for (const { entry: from, name } of also) named.push(nameAt(await parasOf(from), name));
    causes.push(...named.map((name) => ({ id: newId(), name, level: id })));
  }
  const [first] = rows;
  return {
    levels: rows.map(({ id, name, draws = false, steps }) => ({ id, name: nameAt(paras, name), draws, steps: steps.map(([para, feet, needs]) => ({ feet: figure(para, feet), needs: figure(para, needs) })) })),
    causes,
    barrier: signedAt(paras, barrier), ways: outs, lairs: held.filter(({ uuid }) => uuid), level: first?.id ?? "", then: Boolean(first?.draws),
  };
}

/**
 * How the woken take to the party.
 * @param {StatedWaking} stated
 * @param {Find} tableOf
 * @returns {Promise<Unrest["waking"]>}
 */
export async function wakingOf({ entry, table, cap, passAt, reasons, bonus, results, minds }, tableOf) {
  const paras = await parasOf(entry);
  const starts = await startsOf(table);
  const creature = /** @type {(name: string) => {uuid?: string} | null} */ (/** @type {unknown} */ (creatureResolver()));
  const kinds = minds.map((at) => nameAt(paras, at)).filter(Boolean);
  return {
    uuid: (await tableOf(table))?.uuid ?? "", cap: signedAt(paras, cap), passAt: signedAt(paras, passAt),
    reasons: reasons.map(({ name, talk = false }) => ({ id: newId(), name: spanAt(paras, name), bonus: signedAt(paras, bonus) ?? 0, talk })),
    results: starts.map((at, i) => ({ at, shift: signedAt(paras, results[i]?.shift), fights: results[i]?.fights === true })),
    minds: kinds.map((name) => ({ name, uuid: creature(name)?.uuid ?? "" })),
  };
}

/**
 * Who or what stirs, and when.
 * @param {string} entry the passage that says so
 * @param {(StatedRiser & {entry?: string})[]} stated each in that passage, or in one of its own
 * @returns {Promise<Riser[]>}
 */
async function risersOf(entry, stated) {
  const rows = [];
  for (const { entry: own = entry, actor, name, note, roll, unit = "", after = false } of stated) {
    const paras = await parasOf(own);
    rows.push({ id: newId(), uuid: (await actorOf(actor)).uuid, name: nameAt(paras, name), note: spanAt(paras, note), roll: timeAt(paras, roll), unit, after });
  }
  return rows;
}

/**
 * The one who may rise at dawn, the chance, and what follows.
 * @param {StatedSleeper} stated
 * @returns {Promise<Partial<Unrest["sleeper"]>>}
 */
export async function sleeperOf({ entry, actor, perMind, wakes, doors }) {
  const { uuid } = await actorOf(actor);
  return { uuid, perMind: signedAt(await parasOf(entry), perMind), wakes: await risersOf(entry, wakes), doors: await risersOf(doors.entry, doors.rows) };
}

/** What the printed table's rows start at, in order. */
const startsOf = async (/** @type {string} */ table) => [...new Set((await cellsOfEntry(table, "rows")).map(({ section }) => rangeOf(section).from))];

/**
 * Who clears a place's rooms: in what order, what a try costs both sides, and who joins them.
 * @param {StatedClearing} stated
 * @param {Find} tableOf
 * @returns {Promise<Partial<Unrest["clearing"]>>}
 */
export async function clearingOf({ entry, table, first, past, risen, bands, tries, rooms, stands, camps, hoard, newcomers }, tableOf) {
  const paras = await parasOf(entry);
  const joins = await parasOf(table);
  const cells = await passagesOf(table, "rows");
  const starts = await startsOf(table);
  const ids = bands.map(() => newId());
  const idAt = (/** @type {number} */ i) => ids[i] ?? "";
  const kinds = [];
  for (const [i, { name, actor, stops, come, every, most }] of bands.entries()) {
    kinds.push({ id: idAt(i), name: nameAt(cells, name), uuid: (await actorOf(actor)).uuid, here: null, lost: 0, stops: signedAt(paras, stops), stopped: false, come: come ? numberAt(joins, come) : 1, every: every ? numberAt(joins, every) : 1, most: signedAt(joins, most), came: 0 });
  }
  const chambers = [];
  const blank = { was: null, tries: 0, done: false };
  for (const { id, who, nth } of await lairsOf(rooms)) {
    const { uuid, name } = await actorOf(id);
    chambers.push({ id: newId(), uuid, name: name + nth, who, ...blank, chance: null, tolls: [] });
  }
  for (const id of stands.rooms) {
    chambers.push({ id: newId(), ...(await actorOf(id)), who: "", ...blank, chance: signedAt(paras, stands.chance), tolls: stands.tolls.map((at, i) => ({ band: idAt(i), n: signedAt(paras, at) ?? 0 })) });
  }
  const outcomes = tries.map(({ beats = "", losses }, i) => ({
    at: starts[i] ?? 0, beats,
    losses: losses.map(({ band, roll, up, of, rises = false }) => ({ band: idAt(band), roll: timeAt(cells, roll), up: signedAt(cells, up), of: signedAt(cells, of), rises })),
  }));
  return {
    uuid: (await tableOf(table))?.uuid ?? "", first: numberAt(paras, first),
    risen: { uuid: (await actorOf(risen.actor)).uuid, name: nameAt(paras, risen.name), past: signedAt(paras, past) },
    bands: kinds, rooms: chambers.filter(({ uuid }) => uuid), outcomes,
    camps: (await Promise.all(camps.map(actorOf))).filter(({ uuid }) => uuid),
    hoard: (await actorOf(hoard)).uuid, newcomers: (await actorOf(newcomers)).uuid,
  };
}

/**
 * The altars and pools of a place, what undoes them and what they give while they stand.
 * @param {StatedAltars} stated
 * @param {string} level the loudness smashing one makes
 * @returns {Promise<Partial<Unrest["altars"]>>}
 */
export async function altarsOf({ entry, list, needs, readers, brings, gains, heals, resists, pools }, level) {
  const paras = await parasOf(entry);
  const told = await parasOf(pools.entry);
  const creature = /** @type {(name: string) => {uuid?: string} | null} */ (/** @type {unknown} */ (creatureResolver()));
  const stand = [];
  for (const { place, count = 1, near = false, pool = false } of list) {
    const { uuid, name } = await actorOf(place);
    const each = uuid ? Array.from({ length: count }, (_, i) => (count > 1 ? `${name}, ${i + 1}` : name)) : [];
    for (const room of each) {
      stand.push({ id: newId(), pool, uuid: near ? "" : uuid, name: near ? game.i18n.format("ACKS-LOCATION.unrest.hallBy", { name }) : room, state: "", until: null, stilled: [] });
    }
  }
  const scholars = [];
  for (const { id, name, sure = false } of readers) {
    /** @type {unknown} */
    const item = id ? await importedItem(id) : null;
    scholars.push({ uuid: /** @type {Linked | null} */ (item)?.uuid ?? "", name: nameAt(paras, name), sure });
  }
  const come = brings.map((at) => nameAt(paras, at)).filter(Boolean);
  return {
    list: stand, needs: signedAt(paras, needs), readers: scholars,
    brings: come.map((name) => ({ id: newId(), uuid: creature(name)?.uuid ?? "", name, roll: "" })),
    level, gains: (await actorOf(gains)).uuid, heals: signedAt(paras, heals), resists: signedAt(paras, resists),
    harm: timeAt(told, pools.harm), pleasedAt: signedAt(told, pools.pleasedAt), quiet: numberAt(told, pools.quiet),
    pleasers: pools.pleasers.map(({ name, bonus, chaotic = false }) => ({ id: newId(), name: capital(spanAt(told, name)), bonus: signedAt(told, bonus) ?? 0, chaotic })),
  };
}
