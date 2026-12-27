// @ts-check
/* global foundry, game */
/**
 * A book's gladiator schools: who keeps each, its fighters with what they rent
 * for, its staff and the terms its page gives, written onto the organisation
 * seated at the place the page describes. It fills a school that is empty and
 * leaves one a Judge has touched, and runs once the people, the places and the
 * organisations stand.
 * A fighter whose person is shared, or lies in a compendium, gets a character of
 * its own when a Judge first opens the school (`location/school/settle-in.mjs`).
 */
import { MODULE_ID } from "../constants.mjs";
import * as gamesRecords from "../transforms/games-records.mjs";
import { isOrganisationRow, organisationPlan } from "../faction-binding.mjs";
import { passage, picturesOf, rowsOfBook, wordOf } from "./games.mjs";
import { importedActor } from "./target.mjs";

/** @typedef {import("../../location/school/fields.mjs").School} School */
/** @typedef {import("../../location/school/fields.mjs").Fighter} Fighter */
/** @typedef {import("../../location/school/fields.mjs").Staff} Staff */
/** @typedef {import("./games.mjs").Said} Said */
/** @typedef {{entry: string, field: string, para: number, words: number[]}} Named the words of a passage that name somebody */
/** @typedef {{npc?: string, count?: Said, name?: Named, nickname?: Named, rent?: Said, prize?: Said}} StatedFighter */
/** @typedef {{keeper: string, fighters: StatedFighter[], staff: {role: string, count?: Said}[], pay?: Said, terms: Record<string, Said>, pictures?: Record<string, import("./games.mjs").Picture>}} StatedSchool `pay` is one sum for the whole staff */
/** @typedef {import("../../location/school/fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("../../location/school/fields.mjs").SchoolPlace} SchoolPlace */
/** @typedef {{uuid: string, getFlag: (scope: string, key: string) => unknown, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>, update: (data: object) => Promise<unknown>}} Doc */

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
const untouched = ({ fighters, staff }) => fighters.length === 0 && staff.length === 0;

/**
 * The library's organisation a book seats at a place, or null where it is not imported.
 * @param {string} bookId
 * @param {string} placeId
 * @param {string} keeper
 */
async function houseAt(bookId, placeId, keeper) {
  const entries = rowsOfBook(bookId);
  const [id = ""] = Object.entries(entries).find(([, row]) => {
    const plan = isOrganisationRow(row) ? organisationPlan(bookId, row, entries) : null;
    return plan?.seat === placeId && plan.leader === keeper;
  }) ?? [];
  return /** @type {SchoolHouse | null} */ (/** @type {unknown} */ (await personOf(id)));
}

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
    if (person && known && !person.getFlag(MODULE_ID, "ringRecord")) await person.setFlag(MODULE_ID, "ringRecord", { won: 0, lost: 0, nickname: known, repute: "" });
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
  if (Object.values(rowsOfBook(bookId)).every((row) => !("school" in row))) return;
  // Read when a book has a school: these listen on the module's channel, which no importer check runs with.
  const [{ heldSchool, moveSchool }, { schoolPatch, storedSchool }] = await Promise.all([import("../../location/school/move.mjs"), import("../../location/school/store.mjs")]);
  const made = [];
  for (const [id, row] of Object.entries(rowsOfBook(bookId))) {
    const { school: stated } = /** @type {{school?: StatedSchool}} */ (row);
    const house = stated ? await houseAt(bookId, id, stated.keeper) : null;
    if (!stated || !house) continue;
    // A place imported before a school was an organisation holds it still, with what a Judge changed.
    const place = /** @type {SchoolPlace | null} */ (/** @type {unknown} */ (await personOf(id)));
    if (place && heldSchool(place) && untouched(storedSchool(house))) await moveSchool(place, { into: house });
    const school = storedSchool(house);
    if (!untouched(school)) continue;
    const fighters = await fightersOf(stated.fighters);
    const typed = Object.fromEntries(/** @type {[string, string | number | null][]} */ (Object.entries(school.terms)).filter(([, value]) => value !== null && value !== ""));
    made.push({ house, patch: { keeper: school.keeper || ((await personOf(stated.keeper))?.uuid ?? ""), fighters, staff: await staffOf(stated), terms: { ...(await termsOf(stated.terms)), ...typed }, ...(await picturesOf(bookId, stated.pictures ?? {}, { ...school }, "school")) } });
  }
  const all = made.reduce((sum, { patch }) => sum + patch.fighters.length, 0);
  // The schools of one book share a town.
  for (const { house, patch } of made) await house.update(/** @type {never} */ ({ system: { kind: "school", ...schoolPatch({ ...patch, terms: /** @type {School["terms"]} */ (/** @type {unknown} */ ({ rivals: all - patch.fighters.length, ...patch.terms })) }) } }));
}
