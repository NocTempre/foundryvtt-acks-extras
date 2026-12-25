// @ts-check
/**
 * The libraries a book gives one place and the terms its order asks of members:
 * what each room is worth, who may use it and which formulas it holds. It fills
 * only what is still blank, and runs once the people and places stand.
 */
import { NECROMANCY } from "../../factions/terms.mjs";
import { SPELL_TYPES } from "../../lib/magic-vocab.mjs";
import { recordOf, researchApi } from "../../magic/research-project-live.mjs";
import * as gamesRecords from "../transforms/games-records.mjs";
import { passage, rowsOfBook, wordOf } from "./games.mjs";
import { importedActor, importedItemsByName } from "./target.mjs";

/** @typedef {import("./games.mjs").Said} Said */
/** @typedef {{entry: string, field: string, para: number}} Where */
/** @typedef {Where & {words: number[]}} Named */
/** @typedef {{key: string, room: string, gp?: Said, members?: boolean, level?: Said, rank?: Said, named?: string[], from?: Said, to?: Said, types?: Named, spells?: Named[]}} StatedRoom `room` is the entry whose printed name the library takes; `rank` is a word that some class's level title explains */
/** @typedef {{order: string, dues?: Said, share?: Said, copies?: boolean, barred?: Named}} StatedTerms `order` is the entry of the organisation that asks them */
/** @typedef {{uuid: string, name: string, system: {terms: import("../../factions/terms.mjs").Terms}, update: (data: object) => Promise<unknown>}} Doc */

/** @param {string} id */
const docFor = async (id) => /** @type {Doc | null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false })));
/** @param {Said | undefined} said */
const figure = async (said) => gamesRecords.numberOf(await wordOf(said));
/** @param {string} word */
const plain = (word) => gamesRecords.bareName(word).toLowerCase();

/**
 * The keys that some words of a passage name, a word that names none left out.
 * @param {Named | undefined} named
 * @param {string[]} keys
 */
async function keysIn(named, keys) {
  if (!named) return [];
  const text = await passage(named);
  return named.words.map((at) => plain(gamesRecords.wordsAt(text, [at]))).filter((word) => keys.includes(word));
}

/**
 * The least level at which an imported class bears a title, or null.
 * @param {Said | undefined} said
 */
async function levelTitled(said) {
  const title = plain(await wordOf(said));
  if (title === "") return null;
  const levels = [...(await importedItemsByName()).values()].flatMap((/** @type {{system: {levels?: {level: number, title?: string}[]}}} */ item) => item.system.levels ?? []);
  const borne = levels.filter((row) => plain(row.title ?? "") === title).map(({ level }) => level);
  return borne.length > 0 ? Math.min(...borne) : null;
}

/** @param {StatedRoom} stated */
async function roomOf({ key, room, gp, members = false, level, rank, named = [], from, to, types, spells = [] }) {
  const people = await Promise.all(named.map(docFor));
  const shelf = await Promise.all(spells.map(async (one) => ({ uuid: "", name: gamesRecords.bareName(gamesRecords.wordsAt(await passage(one), one.words)), level: null })));
  return {
    key, name: (await docFor(room))?.name ?? "", gp: await figure(gp), members,
    level: (await figure(level)) ?? (await levelTitled(rank)), named: people.flatMap((person) => person?.uuid ?? []),
    stock: { from: await figure(from), to: await figure(to), types: await keysIn(types, Object.keys(SPELL_TYPES)) }, spells: shelf,
  };
}

/**
 * Whether an order asks nothing yet.
 * @param {import("../../factions/terms.mjs").Terms} terms
 */
const untouched = ({ dues, share, copies, barred }) => dues === null && share === null && !copies && barred.length === 0;

/**
 * Fill the libraries and the members' terms a book prints.
 * @param {string} bookId
 */
export async function fillLibraries(bookId) {
  for (const [id, row] of Object.entries(rowsOfBook(bookId))) {
    const { rooms, terms } = /** @type {{rooms?: StatedRoom[], terms?: StatedTerms}} */ (row);
    const place = rooms ? await docFor(id) : null;
    if (place && rooms && recordOf(place).rooms.length === 0) for (const stated of rooms) await researchApi.setRoom(place, "", await roomOf(stated));
    const order = terms ? await docFor(terms.order) : null;
    if (order && terms && untouched(order.system.terms)) {
      await order.update({ system: { terms: { dues: await figure(terms.dues), share: await figure(terms.share), copies: terms.copies === true, barred: await keysIn(terms.barred, [...Object.keys(SPELL_TYPES), NECROMANCY]) } } });
    }
  }
}
