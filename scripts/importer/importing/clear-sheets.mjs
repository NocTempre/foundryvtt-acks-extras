// @ts-check
/* global CONST, game, Hooks */
/**
 * The spare sheets a repair leaves on the shelf: a creature made from a place's own stat line, which the place makes no
 * more since its creatures have sheets of their own. One goes only where nothing names it and nobody changed it. Clear
 * Unused lists and removes them (`clear-unused.mjs`).
 */
import { shelfIndex } from "../../lib/library.mjs";
import { MODULE_ID } from "../constants.mjs";
import { namedIn } from "../clear-unused-logic.mjs";
import { copyFinder, namers, namesOf, removeCopies, settings, storedOf, textOf } from "./clear-copies.mjs";
import { bookOfCookbookId, statLinePlace } from "./state.mjs";
import { deleteImported } from "./target.mjs";
import { ourPacksOfType } from "../../lib/imported-items.mjs";

/** @typedef {import("./clear-copies.mjs").Held} Held */
/** @typedef {import("./clear-copies.mjs").Row} Row */
/** @typedef {import("./clear-copies.mjs").Copy} Copy */
/** @typedef {{doc: Held, row: Row}} Sheet */
/** @typedef {{copies: Copy[], sheets: Sheet[]}} Spares */
/** @typedef {{_id: string, _stats?: {compendiumSource?: string}}} Source a document as an Adventure carries it */
/** @typedef {{_id: string, flags?: Record<string, {cookbook?: {id?: string}}>}} Marked */

/**
 * The sheets made from a place's stat line, as `uuid -> claim`, from the shelves' indexes.
 * @returns {Promise<Map<string, string>>}
 */
async function statLineSheets() {
  const shelves = /** @type {{collection: string}[]} */ (/** @type {unknown} */ (ourPacksOfType("Actor")));
  const read = await Promise.all(shelves.map(async (shelf) => {
    const index = /** @type {Iterable<Marked>} */ (/** @type {unknown} */ ((await shelfIndex(/** @type {never} */ (shelf))).values()));
    return [...index].flatMap(({ _id, flags }) => {
      const claim = flags?.[MODULE_ID]?.cookbook?.id ?? "";
      return statLinePlace(claim) ? [/** @type {[string, string]} */ ([`Compendium.${shelf.collection}.Actor.${_id}`, claim])] : [];
    });
  }));
  return new Map(read.flat());
}

/**
 * The sheets an Adventure's documents name. It carries every sheet of its book, so the copy it carries of one names nothing;
 * the rest name that copy by the id it is carried under.
 * @param {Record<string, unknown>} adventure as stored
 * @param {(text: string) => Set<string>} names
 * @returns {string[]}
 */
function namedInside(adventure, names) {
  const inside = /** @type {Source[]} */ (Object.values(adventure).filter(Array.isArray).flat()).filter((doc) => typeof doc === "object");
  const sheets = new Map(inside.flatMap(({ _id, _stats }) => [...names(_stats?.compendiumSource ?? "")].map((uuid) => /** @type {[string, string]} */ ([`Actor.${_id}`, uuid]))));
  return inside.flatMap((doc) => {
    const own = sheets.get(`Actor.${doc._id}`);
    const text = JSON.stringify(doc);
    return [...names(text), ...[...namedIn(text)].flatMap((key) => sheets.get(key) ?? [])].filter((uuid) => uuid !== own);
  });
}

/**
 * How long after its making a sheet may still be written by its import, in milliseconds. What answers a new sheet, such as a
 * potion's bearer being noted, writes it within a few; nobody can open a sheet, change it and have it stored in this time.
 */
const MAKING_MS = 1000;

/**
 * Whether anyone may have changed a sheet since its import made it: it was written later than its making takes, does not say
 * when, or was brought to the shelf from another document. No record of what the import wrote stands beside it to compare:
 * the copy its book's Adventure carries is taken from the sheet as it is.
 */
function changed(/** @type {Held} */ { _stats }) {
  const { createdTime, modifiedTime, compendiumSource, duplicateSource, exportSource } = _stats ?? {};
  if (!createdTime || !modifiedTime || compendiumSource || duplicateSource || exportSource) return true;
  return modifiedTime - createdTime > MAKING_MS;
}

/**
 * What finds the spare sheets nothing names while every document is read once. One changed since its import stays, and its row says so.
 * @returns {Promise<{see: (doc: Held, text: string) => void, found: () => Sheet[]}|null>} null where no place made a sheet
 */
async function sheetFinder() {
  const claims = await statLineSheets();
  if (claims.size === 0) return null;
  const names = namesOf([...claims.keys()]);
  const used = new Set(settings().flatMap(({ text }) => [...names(text)]));
  /** @type {Held[]} */
  const held = [];
  return {
    see(doc, text) {
      if (claims.has(doc.uuid)) held.push(doc);
      const named = doc.documentName === "Adventure" ? namedInside(storedOf(doc), names) : names(text);
      for (const uuid of named) if (uuid !== doc.uuid) used.add(uuid);
    },
    found: () => held.filter(({ uuid }) => !used.has(uuid)).map((doc) => ({
      doc,
      row: { uuid: doc.uuid, type: "Actor", name: doc.name, book: String(bookOfCookbookId(claims.get(doc.uuid))), ...(changed(doc) ? { reasons: [{ code: "changedSheet" }] } : {}) },
    })),
  };
}

/** How long an answer serves, in milliseconds: less than core keeps a shelf's documents, and only a kept one tells of a change by another seat. */
const ANSWER_LIFE = 240_000;

/** @type {{spares: Spares, at: number}|null} The last answer, dropped by any change to a document or a setting. */
let answer = null;
/** How many changes were heard of: a scan that a change ran into is answered and not kept. */
let changes = 0;
let watching = false;

/** Hear of every change that could make an answer wrong. */
function watch() {
  if (watching) return;
  watching = true;
  const hooks = /** @type {{on: (name: string, fn: () => void) => unknown}} */ (/** @type {unknown} */ (Hooks));
  const heard = () => {
    changes++;
    answer = null;
  };
  for (const type of [...CONST.ALL_DOCUMENT_TYPES, "Compendium"]) for (const act of ["create", "update", "delete"]) hooks.on(`${act}${type}`, heard);
}

/** @type {(spares: Spares, at: number, before: number) => void} Keep an answer read since `at`, unless a change came after the `before` first ones. */
function keepAnswer(spares, at, before) {
  if (changes === before) answer = { spares, at };
}

/** @returns {Promise<Spares>} the spares as the world and the library hold them now, every document read and written out as text once */
async function readSpares() {
  const [copies, sheets] = await Promise.all([copyFinder(), sheetFinder()]);
  const finders = [copies, sheets].filter((one) => one !== null);
  if (finders.length) {
    for (const doc of await namers()) {
      const text = textOf(doc);
      for (const { see } of finders) see(doc, text);
    }
  }
  return { copies: copies?.found() ?? [], sheets: sheets?.found() ?? [] };
}

/**
 * The spare copies of items and the spare sheets. The answer serves again until a document or a setting changes.
 * @returns {Promise<Spares>} one with `reasons` on its row stays
 */
export async function findSpares() {
  watch();
  if (answer && Date.now() - answer.at < ANSWER_LIFE) return answer.spares;
  const [before, at] = [changes, Date.now()];
  const spares = await readSpares();
  keepAnswer(spares, at, before);
  return spares;
}

/**
 * Remove spare sheets.
 * @param {Sheet[]} sheets
 * @returns {Promise<{removed: string[], refused: {uuid: string, error: string}[]}>}
 */
export async function removeSheets(sheets) {
  await deleteImported("Actor", sheets.map(({ doc }) => doc));
  const stands = (/** @type {Sheet} */ { doc }) => game.packs.get(doc.pack ?? "")?.index.has(doc.id) === true;
  return {
    removed: sheets.filter((sheet) => !stands(sheet)).map(({ doc }) => doc.uuid),
    refused: sheets.filter(stands).map(({ doc }) => ({ uuid: doc.uuid, error: "not deleted" })),
  };
}

/**
 * Every spare a clear may take off a shelf, the copies of a place's items and its creatures' sheets, by what becomes of it.
 * @param {string[]} keep uuids the Judge asked to keep
 * @param {string[] | null} only the uuids the Judge was shown; nothing else goes
 * @returns {Promise<{going: Row[], staying: Row[], clear: () => Promise<{removed: string[], refused: {uuid: string, error: string}[]}>}>}
 */
export async function shelfSpares(keep, only) {
  /**
   * @template {{row: Row}} T
   * @param {T[]} spares
   * @returns {T[]}
   */
  const judged = (spares) => spares.map((one) => (keep.includes(one.row.uuid) ? { ...one, row: { ...one.row, reasons: [{ code: "handKept" }] } } : one));
  const goes = (/** @type {{row: Row}} */ { row }) => !row.reasons && (!only || only.includes(row.uuid));
  const spares = await findSpares();
  const [copies, sheets] = [judged(spares.copies), judged(spares.sheets)];
  const all = [...copies, ...sheets];
  return {
    going: all.filter(goes).map(({ row }) => row),
    staying: all.filter(({ row }) => row.reasons).map(({ row }) => row),
    async clear() {
      const [gone, off] = [await removeCopies(copies.filter(goes)), await removeSheets(sheets.filter(goes))];
      return { removed: [...gone.removed, ...off.removed], refused: [...gone.refused, ...off.refused] };
    },
  };
}
