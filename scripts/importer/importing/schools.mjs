// @ts-check
/* global foundry, game */
/**
 * A book's gladiator schools: who keeps each, its fighters with what they rent
 * for, its staff and the terms its page gives. It fills a school that is empty
 * and leaves one a Judge has touched, and runs once the people and places stand.
 * A fighter whose person is shared, or lies in a compendium, gets a character of
 * its own when a Judge first opens the school (`location/school/settle-in.mjs`).
 */
import { MODULE_ID } from "../constants.mjs";
import * as gamesRecords from "../transforms/games-records.mjs";
import { passage, picturesOf, rowsOfBook, wordOf } from "./games.mjs";
import { importedActor } from "./target.mjs";

/** @typedef {import("../../location/school/fields.mjs").School} School */
/** @typedef {import("../../location/school/fields.mjs").Fighter} Fighter */
/** @typedef {import("../../location/school/fields.mjs").Staff} Staff */
/** @typedef {import("./games.mjs").Said} Said */
/** @typedef {{entry: string, field: string, para: number, words: number[]}} Named the words of a passage that name somebody */
/** @typedef {{npc?: string, count?: Said, name?: Named, nickname?: Named, rent?: Said, prize?: Said}} StatedFighter */
/** @typedef {{keeper: string, fighters: StatedFighter[], staff: {role: string, count?: Said}[], pay?: Said, terms: Record<string, Said>, pictures?: Record<string, import("./games.mjs").Picture>}} StatedSchool `pay` is one sum for the whole staff */
/** @typedef {{uuid: string, system: {school: School}, getFlag: (scope: string, key: string) => unknown, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>, update: (data: object) => Promise<unknown>}} Doc */

/** The dice a page's chances in a hundred are thrown on. */
const PERCENTILE = "1d100";

/** @param {string} id */
const personOf = async (id) => /** @type {Doc | null} */ (/** @type {unknown} */ (id ? await importedActor(id, { copies: false }) : null));

/** @param {Said | undefined} said */
const figure = async (said) => gamesRecords.numberOf(await wordOf(said));

/**
 * A name off a passage, without the marks around it.
 * @param {Named | undefined} named
 */
const nameOf = async (named) => (named ? gamesRecords.bareName(gamesRecords.wordsAt(await passage(named), named.words)) : "");

/**
 * Whether nobody has touched a school yet.
 * @param {School} school
 */
const untouched = ({ keeper, fighters, staff }) => !keeper && fighters.length === 0 && staff.length === 0;

/**
 * A row for each fighter a page gives, those of one kind sharing a person.
 * @param {StatedFighter[]} stated
 * @returns {Promise<Fighter[]>}
 */
async function fightersOf(stated) {
  const rows = [];
  for (const { npc = "", count, name, nickname, rent, prize } of stated) {
    const person = await personOf(npc);
    const known = await nameOf(nickname);
    if (person && known && !person.getFlag(MODULE_ID, "ringRecord")) await person.setFlag(MODULE_ID, "ringRecord", { won: 0, lost: 0, nickname: known });
    const row = { uuid: person?.uuid ?? "", name: await nameOf(name), style: "", state: /** @type {const} */ ("ready"), unfit: false, ready: null, worth: null, rent: await figure(rent), prize: await figure(prize), fights: [], booked: { place: "", bout: "", rent: 0, prize: 0, death: false }, last: { bout: "", rent: 0 } };
    const heads = count ? (await figure(count)) ?? 1 : 1;
    rows.push(...Array.from({ length: heads }, () => ({ id: foundry.utils.randomID(), ...row })));
  }
  return rows;
}

/**
 * A page's staff, and its one sum for all of them as a row of its own.
 * @param {StatedSchool} stated
 * @returns {Promise<Staff[]>}
 */
async function staffOf({ staff, pay }) {
  const rows = [];
  for (const { role, count } of staff) rows.push({ id: foundry.utils.randomID(), role, uuid: "", name: "", count: count ? (await figure(count)) ?? 1 : 1, wage: null, note: "" });
  const wage = await figure(pay);
  return wage === null ? rows : [...rows, { id: foundry.utils.randomID(), role: "other", uuid: "", name: "", count: 1, wage, note: game.i18n.localize("ACKS-LOCATION.school.allStaff") }];
}

/**
 * The terms a page gives, blank where it gives none.
 * @param {Record<string, Said>} stated `slain` and `lost` are chances in a hundred
 */
async function termsOf({ slain, lost, ...stated }) {
  /** @type {Record<string, number | string>} */
  const terms = {};
  for (const [key, said] of Object.entries(stated)) {
    const value = await figure(said);
    if (value !== null) terms[key] = value;
  }
  const [dies, beaten] = [await figure(slain), await figure(lost)];
  // To the death, whoever would have been beaten is slain.
  return dies === null || beaten === null ? terms : { ...terms, fateRoll: PERCENTILE, slain: dies, lost: dies + beaten, slainDeath: dies + beaten };
}

/**
 * Fill every school a book prints.
 * @param {string} bookId
 */
export async function fillSchools(bookId) {
  const made = [];
  for (const [id, row] of Object.entries(rowsOfBook(bookId))) {
    const { school: stated } = /** @type {{school?: StatedSchool}} */ (row);
    const place = stated ? await personOf(id) : null;
    if (!stated || !place || !untouched(place.system.school)) continue;
    const fighters = await fightersOf(stated.fighters);
    made.push({ place, patch: { keeper: (await personOf(stated.keeper))?.uuid ?? "", fighters, staff: await staffOf(stated), terms: await termsOf(stated.terms), ...(await picturesOf(bookId, stated.pictures ?? {}, { ...place.system.school }, "school")) } });
  }
  const all = made.reduce((sum, { patch }) => sum + patch.fighters.length, 0);
  // The schools of one book share a town.
  for (const { place, patch } of made) await place.update({ system: { school: { ...patch, terms: { ...patch.terms, rivals: all - patch.fighters.length } } } });
}
