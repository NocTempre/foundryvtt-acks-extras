// @ts-check
/* global CONST, RollTable, foundry, game */
/**
 * A book's games: the lists a place's contests are rolled from, what each
 * result stands for, how many a day holds, what the house does about its bets,
 * and the pictures of its bill. It fills what is empty and leaves what a Judge
 * set, and runs once the places and tables stand.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import * as gamesRecords from "../transforms/games-records.mjs";
import { listed, pressedNode } from "./entry-import.mjs";
import { bookPicture } from "./book-pictures.mjs";
import { data, stampForEntry } from "./state.mjs";
import { createDoc, importedActor, targetFolder } from "./target.mjs";

/** @typedef {import("../../location/games/fields.mjs").Games} Games */
/** @typedef {import("../../location/games/fields.mjs").GameList} GameList */
/** @typedef {import("../transforms/games-records.mjs").Cell} Cell */
/** @typedef {{entry: string, field: string, para: number, word: number}} Said where a passage prints a figure */
/** @typedef {{page: number, box?: object, size?: object, crop?: object, at?: number}} Picture a placed picture by its box and size, or a part of the page as printed by its `crop` */
/** @typedef {{entry: string, field: string, para: number, name: number[], prize?: number, share?: number}} StatedList a list the prose describes: the words that name it, its prize and how many of a hundred contests are its */
/** @typedef {{list?: number, left?: Picture, right?: Picture}} StatedPair a pair of pictures, for the contests of the `list`th list or for any */
/** @typedef {{types?: string, tables?: string[], fighters?: {field: string, title: string, group: string}, lists?: StatedList[], volunteers?: boolean, levels?: string, marks?: Picture[], pairs?: StatedPair[], count?: Said, budget?: Said, fix?: Said, visitRoll?: Said, visitAt?: Said, pictures?: Record<string, Picture>}} StatedGames */
/** @typedef {{cite?: string, games?: StatedGames, unrest?: import("./unrest.mjs").StatedUnrest, portraits?: Record<string, Picture>, bouts?: import("../transforms/games-records.mjs").StatedBout[]}} Row */
/** @typedef {{uuid: string}} Linked */
/** @typedef {{system: {games: Games}, update: (data: object) => Promise<unknown>}} Place */

const SPEC = Object.freeze({ label: "games", noun: "games", serves: gamesRecords.serves, node: gamesRecords.nodeOf });
/** A share is said out of so many contests. */
const HUNDRED = 100;
/** Which part of a picture shows where its row does not say. */
const MIDDLE = 50;

/** @param {string} bookId */
export const rowsOfBook = (bookId) => /** @type {Map<string, {entries?: Record<string, Row>}>} */ (data.books).get(bookId)?.entries ?? {};

/**
 * What the press read of an entry, each field a list of cells.
 * @param {string} id
 * @returns {Promise<Record<string, unknown>>}
 */
async function read(id) {
  const { node } = /** @type {{node: {fields: Record<string, unknown>}|null}} */ (await pressedNode(id, SPEC));
  return node?.fields ?? {};
}

/**
 * The cells of a field; a name with a point in it is a field within a field.
 * @param {Record<string, unknown>} fields
 * @param {string} name
 * @returns {Cell[]}
 */
const cellsOf = (fields, name) => /** @type {Cell[]|undefined} */ (foundry.utils.getProperty(fields, name)) ?? [];

/**
 * The cells the press read of one field of an entry.
 * @param {string} entry
 * @param {string} field
 */
export const cellsOfEntry = async (entry, field) => cellsOf(await read(entry), field);

/**
 * The texts of every paragraph of a field.
 * @param {string} entry
 * @param {string} field
 */
export const passagesOf = async (entry, field) => (await cellsOfEntry(entry, field)).map(({ text }) => text);

/**
 * The text of one paragraph.
 * @param {{entry: string, field: string, para: number}} said
 */
export const passage = async ({ entry, field, para }) => cellsOf(await read(entry), field)[para]?.text ?? "";

/**
 * The one word a figure is printed as.
 * @param {Said | undefined} said
 */
export const wordOf = async (said) => (said ? gamesRecords.wordsAt(await passage(said), [said.word]) : "");

/**
 * The lists a place rolls on where each has a table of its own, and what every result of them stands for.
 * @param {string} bookId
 * @param {StatedGames} stated
 * @param {(id: string) => Promise<Linked|null>} tableOf
 * @returns {Promise<Pick<Games, "lists" | "rows">>}
 */
async function tabled(bookId, { types = "", tables = [] }, tableOf) {
  const shares = gamesRecords.sharesOf(cellsOf(await read(types), "rows"));
  const ids = new Map(tables.map((table) => [table, foundry.utils.randomID()]));
  /** @type {Map<string, string>} */
  const uuids = new Map();
  const lists = [];
  const rows = [];
  for (const [i, table] of tables.entries()) {
    const { bouts = [] } = rowsOfBook(bookId)[table] ?? {};
    for (const one of bouts.flatMap((bout) => [...(bout.a ?? []), ...(bout.b ?? [])])) if (one.table && !uuids.has(one.table)) uuids.set(one.table, (await tableOf(one.table))?.uuid ?? "");
    const id = ids.get(table) ?? "";
    lists.push({ id, name: shares[i]?.text ?? "", share: shares[i]?.share ?? 1, prize: null, tableUuid: (await tableOf(table))?.uuid ?? "", fighters: false, fresh: true, ends: "" });
    const known = { listOf: (/** @type {string} */ other) => ids.get(other) ?? "", uuidOf: (/** @type {string} */ other) => uuids.get(other) ?? "" };
    rows.push(...gamesRecords.rowsOf(cellsOf(await read(table), "rows"), bouts, id, known).map((row) => ({ id: foundry.utils.randomID(), ...row })));
  }
  return { lists, rows };
}

/**
 * One table of an import, made where there is none yet.
 * @param {string} bookId
 * @param {{id: string, name: string, cite: string, group: string, formula: string}} about
 * @param {object[]} results
 * @param {(id: string) => Promise<Linked|null>} tableOf
 * @returns {Promise<Linked|null>}
 */
export async function makeTable(bookId, { id, name, cite, group, formula }, results, tableOf) {
  const held = await tableOf(id);
  if (held) return held;
  const folder = /** @type {{id: string}|null} */ (await targetFolder("RollTable", bookId, group));
  const cookbook = /** @type {unknown} */ (stampForEntry({}, { id, cite, book: bookId, kind: "kind.rolltable" }));
  /** @type {unknown} */
  const made = await createDoc(RollTable, { name, folder: folder?.id ?? null, formula, results, flags: { [MODULE_ID]: { cookbook } } });
  return /** @type {Linked|null} */ (made);
}

/**
 * The fighters a page prints on two dice, as a table for the first whose results are a table each for the second.
 * @param {string} bookId
 * @param {string} id the place's cookbook id
 * @param {string} cite
 * @param {NonNullable<StatedGames["fighters"]>} stated
 * @param {(id: string) => Promise<Linked|null>} tableOf
 */
async function fightersTable(bookId, id, cite, { field, title, group }, tableOf) {
  const columns = /** @type {Record<string, Cell[]>|undefined} */ ((await read(id))[field]) ?? {};
  const name = game.i18n.localize(`${LANG_PREFIX}.${title}`);
  const results = [];
  for (const { from, to, faces } of gamesRecords.acrossOf(columns)) {
    const about = { id: `${id}.${field}${from}`, name: `${name} (${from}-${to})`, cite, group, formula: `1d${faces.length}` };
    const made = await makeTable(bookId, about, faces.map((text, i) => ({ type: CONST.TABLE_RESULT_TYPES.TEXT, text, range: [i + 1, i + 1] })), tableOf);
    if (made) results.push({ type: CONST.TABLE_RESULT_TYPES.DOCUMENT, name: about.name, documentUuid: made.uuid, range: [from, to] });
  }
  const last = results.at(-1)?.range[1];
  return last ? makeTable(bookId, { id: `${id}.${field}`, name, cite, group, formula: `1d${last}` }, results, tableOf) : null;
}

/**
 * The lists the prose describes, each thrown for on the place's table of fighters.
 * @param {StatedList[]} stated
 * @param {string} tableUuid
 * @returns {Promise<GameList[]>}
 */
async function described(stated, tableUuid) {
  const lists = [];
  for (const one of stated) {
    const text = await passage(one);
    const figure = (/** @type {number | undefined} */ at) => (at === undefined ? null : gamesRecords.figureOf(gamesRecords.wordsAt(text, [at])));
    lists.push({ id: foundry.utils.randomID(), name: gamesRecords.wordsAt(text, one.name), share: figure(one.share), prize: figure(one.prize), tableUuid, fighters: true, fresh: false, ends: "" });
  }
  // The list with no share printed takes what the others leave.
  const left = Math.max(0, HUNDRED - lists.reduce((sum, { share }) => sum + (share ?? 0), 0));
  return lists.map((list) => ({ ...list, share: list.share ?? left }));
}

/**
 * The figures a page gives of a place's day and its bookies, those it holds none of left out.
 * @param {StatedGames} stated
 */
async function figuresOf(stated) {
  const count = await wordOf(stated.count);
  return Object.fromEntries(Object.entries({
    count: gamesRecords.countOf(count) || null,
    budget: gamesRecords.figureOf(await wordOf(stated.budget)),
    fix: gamesRecords.figureOf(await wordOf(stated.fix)),
    visitRoll: gamesRecords.diceOf(await wordOf(stated.visitRoll)) || null,
    visitAt: gamesRecords.figureOf(await wordOf(stated.visitAt)),
  }).filter(([, value]) => value !== null));
}

/**
 * The bill's pictures, cut from the open book into the world; one that cannot be cut is left out.
 * @param {string} bookId
 * @param {Record<string, Picture>} pictures
 * @param {Record<string, unknown>} held what the place holds already
 * @param {string} [stem] what the files are named for
 */
export async function picturesOf(bookId, pictures, held, stem = "games") {
  /** @type {Record<string, string | number>} */
  const patch = {};
  for (const [key, { at = MIDDLE, ...picture }] of Object.entries(pictures)) {
    if (held[key]) continue;
    const path = await bookPicture(bookId, stem, picture);
    if (!path) continue;
    patch[key] = path;
    if (key === "left" || key === "right") patch[`${key}At`] = at;
  }
  return patch;
}

/**
 * The bill's other marks, one that cannot be cut left out.
 * @param {string} bookId
 * @param {Picture[]} stated
 */
async function marksOf(bookId, stated) {
  const paths = [];
  for (const picture of stated) paths.push(await bookPicture(bookId, "games", picture));
  return paths.filter(Boolean);
}

/**
 * The bill's other pairs of pictures, one with nothing cut left out.
 * @param {string} bookId
 * @param {StatedPair[]} stated
 * @param {GameList[]} lists the place's lists, in the order its book states them
 * @returns {Promise<Games["pairs"]>}
 */
async function pairsOf(bookId, stated, lists) {
  const pairs = [];
  for (const { list, left, right } of stated) {
    const cut = /** @type {{left?: string, right?: string, leftAt?: number, rightAt?: number}} */ (await picturesOf(bookId, { ...(left && { left }), ...(right && { right }) }, {}));
    if (cut.left || cut.right) pairs.push({ id: foundry.utils.randomID(), list: list === undefined ? "" : lists[list]?.id ?? "", left: "", right: "", leftAt: MIDDLE, rightAt: MIDDLE, ...cut });
  }
  return pairs;
}

/**
 * The table of the fighters' levels, and the first throw that gives one: the second line of the fighters' table.
 * @param {string} id the place's cookbook id
 * @param {StatedGames} stated
 * @param {(id: string) => Promise<Linked|null>} tableOf
 */
async function levelsOf(id, { levels = "", fighters }, tableOf) {
  const table = await tableOf(levels);
  if (!table || !fighters) return {};
  const [, trained] = gamesRecords.acrossOf(/** @type {Record<string, Cell[]>|undefined} */ ((await read(id))[fighters.field]) ?? {});
  return { levelUuid: table.uuid, levelAt: trained?.from ?? null };
}

/**
 * Fill one place's games.
 * @param {string} bookId
 * @param {string} id
 * @param {string} cite
 * @param {StatedGames} stated
 * @param {(id: string) => Promise<Linked|null>} tableOf
 */
async function fillPlace(bookId, id, cite, stated, tableOf) {
  const place = /** @type {Place|null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false })));
  if (!place) return;
  const { games } = place.system;
  /** @type {Partial<Games>} */
  const patch = await picturesOf(bookId, stated.pictures ?? {}, games);
  if (stated.marks && !games.marks.length) patch.marks = await marksOf(bookId, stated.marks);
  if (!games.levelUuid && stated.levels) Object.assign(patch, await levelsOf(id, stated, tableOf));
  if (!games.lists.length) {
    const fighters = stated.fighters ? await fightersTable(bookId, id, cite, stated.fighters, tableOf) : null;
    const found = stated.lists ? { lists: await described(stated.lists, fighters?.uuid ?? "") } : await tabled(bookId, stated, tableOf);
    Object.assign(patch, found, await figuresOf(stated), { volunteers: stated.volunteers === true });
  }
  if (stated.pairs && !games.pairs.length) patch.pairs = await pairsOf(bookId, stated.pairs, patch.lists ?? games.lists);
  if (Object.keys(patch).length) await place.update({ system: { games: patch } });
}

/**
 * Fill every place's games a book prints.
 * @param {string} bookId
 * @param {(id: string) => Promise<Linked|null>} tableOf the imported table of a cookbook id
 */
export async function fillGames(bookId, tableOf) {
  for (const [id, { cite = "", games }] of Object.entries(rowsOfBook(bookId))) if (games && listed(SPEC, id)) await fillPlace(bookId, id, cite, games, tableOf);
}
