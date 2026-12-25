// @ts-check
/* global foundry */
/**
 * What stirs in a place, from the book that prints it: how loud each act is and
 * how far it carries, the lairs that hear it, the encounter table a place keeps,
 * how the woken take to the party, and who may rise at dawn. It fills what is
 * empty and leaves what a Judge set, and runs once the places and tables stand.
 */
import { creatureResolver } from "../../formation/creature-link.mjs";
import * as unrestRecords from "../transforms/unrest-records.mjs";
import { figureOf, rangeOf } from "../transforms/games-records.mjs";
import { listed } from "./entry-import.mjs";
import { cellsOfEntry, passagesOf, picturesOf, rowsOfBook } from "./games.mjs";
import { cookbookCite } from "./state.mjs";
import { importedActor, importedItem } from "./target.mjs";

/** @typedef {import("../../location/unrest/fields.mjs").Unrest} Unrest */
/** @typedef {import("../../location/unrest/fields.mjs").UnrestPlace} UnrestPlace */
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
/** @typedef {{noise: StatedNoise, kept: StatedKept, waking: StatedWaking, sleeper: StatedSleeper, pictures: Record<string, import("./games.mjs").Picture>, pages: Record<keyof Unrest["cites"], number[]>}} StatedUnrest `pages` are those each tab stands on */
/** @typedef {{uuid: string}} Linked */
/** @typedef {(id: string) => Promise<Linked | null>} Find */

const SPEC = Object.freeze({ label: "unrest", noun: "unrest", serves: unrestRecords.serves });
const { nameAt, signedAt, spanAt, timeAt } = unrestRecords;
const DESCRIPTION = "description";
const newId = () => foundry.utils.randomID();

/** @param {string} entry */
const parasOf = (entry) => passagesOf(entry, DESCRIPTION);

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
async function noiseOf({ entry, levels, barrier, ways, lairs }) {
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
async function wakingOf({ entry, table, cap, passAt, reasons, bonus, results, minds }, tableOf) {
  const paras = await parasOf(entry);
  const starts = [...new Set((await cellsOfEntry(table, "rows")).map(({ section }) => rangeOf(section).from))];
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
async function sleeperOf({ entry, actor, perMind, wakes, doors }) {
  const { uuid } = await actorOf(actor);
  return { uuid, perMind: signedAt(await parasOf(entry), perMind), wakes: await risersOf(entry, wakes), doors: await risersOf(doors.entry, doors.rows) };
}

/**
 * Fill one place's unrest, each part only where a Judge has none of it yet.
 * @param {string} bookId
 * @param {string} id
 * @param {StatedUnrest} stated
 * @param {Find} tableOf
 */
async function fillPlace(bookId, id, { noise, kept, waking, sleeper, pictures, pages }, tableOf) {
  const place = /** @type {UnrestPlace | null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false })));
  if (!place) return;
  const { unrest: held } = place.system;
  /** @type {{[K in keyof Unrest]?: Partial<Unrest[K]>}} */
  const patch = {};
  const art = await picturesOf(bookId, pictures, held.pictures, "unrest");
  if (Object.keys(art).length) patch.pictures = art;
  const cite = cookbookCite(noise.entry);
  const cites = Object.fromEntries(Object.entries(pages)
    .filter(([key]) => !held.cites[/** @type {keyof Unrest["cites"]} */ (key)]).map(([key, on]) => [key, on.map((page) => cite.replace(/\d+$/u, String(page))).join(", ")]));
  if (Object.keys(cites).length) patch.cites = cites;
  if (!held.noise.levels.length) patch.noise = await noiseOf(noise);
  if (!held.kept.uuid) {
    const paras = await parasOf(kept.entry);
    patch.kept = { uuid: (await tableOf(kept.table))?.uuid ?? "", every: figureOf(timeAt(paras, kept.every)), arrive: timeAt(paras, kept.arrive) };
  }
  if (!held.waking.reasons.length && !held.waking.uuid) patch.waking = await wakingOf(waking, tableOf);
  if (!held.sleeper.uuid) patch.sleeper = await sleeperOf(sleeper);
  if (Object.keys(patch).length) await place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { unrest: patch } })));
}

/**
 * Fill what stirs in every place a book prints it of.
 * @param {string} bookId
 * @param {Find} tableOf the imported table of a cookbook id
 */
export async function fillUnrest(bookId, tableOf) {
  for (const [id, { unrest }] of Object.entries(rowsOfBook(bookId))) if (unrest && listed(SPEC, id)) await fillPlace(bookId, id, unrest, tableOf);
}
