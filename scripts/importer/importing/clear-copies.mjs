// @ts-check
/* global fromUuid, game */
/**
 * The spare copies of the items made for places: an earlier version made a new set at every repair. A copy goes only
 * where another one of the same claim and printed name stays, nobody edited it, and nothing names it any more once
 * what names it has been pointed at the one that stays. Clear Unused lists and removes them (`clear-unused.mjs`).
 */
import { MODULE_ID } from "../constants.mjs";
import { libraryPacks } from "../../lib/library.mjs";
import { stableDocId } from "../adventure-binding.mjs";
import { differsFromBook, movedFields } from "../clear-unused-logic.mjs";
import { bookOfCookbookId } from "./state.mjs";
import { deleteImported, placeGoods } from "./target.mjs";
import { ourPacksOfType } from "../../lib/imported-items.mjs";

/** @typedef {{createdTime?: number|null, modifiedTime?: number|null, compendiumSource?: string|null, duplicateSource?: string|null, exportSource?: object|null}} Stats */
/** @typedef {{id: string, uuid: string, name: string, pack: string|null, documentName: string, _stats?: Stats, _source?: Record<string, unknown>, toObject: () => Record<string, unknown>, update: (patch: object) => Promise<unknown>, constructor: {metadata?: {embedded?: Record<string, string>}}}} Held */
/** @typedef {{uuid: string, type: string, name: string, book: string, reasons?: {code: string, name?: string}[]}} Row  As Clear Unused lists it. */
/** @typedef {{spare: Held, keeper: Held, row: Row, named: Held[]}} Copy  `named` are the documents that name the spare. */
/** @typedef {{collection: string, index: Iterable<{_id: string}>, getDocument: (id: string) => Promise<Held|null|undefined>, getDocuments: () => Promise<Held[]>}} Shelf */

/** The types whose documents can be pointed at another copy; a map, an Adventure or a setting that names a copy keeps it. */
const MOVABLE = Object.freeze(["Actor", "Item", "JournalEntry", "RollTable"]);
const FIXED = Object.freeze(["Scene", "Macro", "Playlist", "Cards", "Combat"]);

/** Whether a document was written after its making. */
const touched = (/** @type {Held} */ { _stats }) => _stats?.modifiedTime !== _stats?.createdTime;

/**
 * Every document that may name a copy: the world's, and those of the library.
 * @returns {Promise<Held[]>}
 */
export async function namers() {
  const world = [...MOVABLE, ...FIXED].flatMap((type) => [.../** @type {Iterable<Held>} */ (/** @type {{get: (type: string) => unknown}} */ (/** @type {unknown} */ (game.collections)).get(type) ?? [])]);
  const shelves = /** @type {Shelf[]} */ (/** @type {unknown} */ (MOVABLE.flatMap((type) => ourPacksOfType(type))));
  // One by one: Clear Unused has just read the Adventures, the heaviest of all, and the shelf still holds them.
  const adventures = /** @type {Shelf[]} */ (/** @type {unknown} */ (libraryPacks("Adventure"))).flatMap((shelf) => [...shelf.index].map(async ({ _id }) => {
    const doc = await shelf.getDocument(_id);
    if (!doc) throw new Error(`${shelf.collection} does not give its Adventure ${_id}`);
    return doc;
  }));
  const shelved = await Promise.all([...shelves.map((shelf) => shelf.getDocuments()), Promise.all(adventures)]);
  return [...world, ...shelved.flat()];
}

/** A document's stored data to read and never change, without the copy `toObject` makes of it. */
export const storedOf = (/** @type {{_source?: Record<string, unknown>, toObject: () => Record<string, unknown>}} */ doc) => doc._source ?? doc.toObject();

/** The text of a document, in which a copy is named by its uuid. */
export const textOf = (/** @type {Held} */ doc) => JSON.stringify(storedOf(doc));

/**
 * The world's settings as documents that name what their value names.
 * @returns {{name: string, text: string}[]}
 */
export const settings = () => [.../** @type {Iterable<{key: string, value: unknown}>} */ (/** @type {unknown} */ (game.settings.storage.get("world") ?? []))].map(({ key, value }) => ({ name: key, text: JSON.stringify(value) }));

/**
 * Which of these uuids each text names. A text is read once for all of them: asked for each uuid apart, a large
 * library's texts would be read thousands of times over.
 * @param {string[]} uuids of documents on shelves
 * @returns {(text: string) => Set<string>}
 */
export function namesOf(uuids) {
  const wanted = new Set(uuids);
  const starts = [...new Set(uuids.map((uuid) => uuid.slice(0, uuid.lastIndexOf(".") + 1)))].map((start) => start.replaceAll(".", String.raw`\.`));
  const form = new RegExp(`(?:${starts.join("|")})[A-Za-z0-9]+`, "gu");
  return (text) => new Set((text.match(form) ?? []).filter((uuid) => wanted.has(uuid)));
}

/**
 * The items made for places that share a claim and a printed name, by the uuid each has on its shelf.
 * @returns {Promise<{claim: string, uuids: string[]}[]>}
 */
async function groups() {
  /** @type {Map<string, {claim: string, uuids: string[]}>} */
  const byName = new Map();
  for (const { shelf, row, claim, printed } of await placeGoods()) {
    const key = JSON.stringify([claim, printed]);
    const group = byName.get(key) ?? { claim, uuids: [] };
    group.uuids.push(`Compendium.${shelf.collection}.Item.${row._id}`);
    byName.set(key, group);
  }
  return [...byName.values()].filter(({ uuids }) => uuids.length > 1);
}

/**
 * What finds the spare copies while every document is read once (`clear-sheets.mjs`), each with the one that stays: one
 * a map, an Adventure or a setting names, else the one the most documents name, else the one under the id its import
 * derives, else the first. A copy with `reasons` on its row stays as well.
 * @returns {Promise<{see: (doc: Held, text: string) => void, found: () => Copy[]}|null>} null where no item has a second copy
 */
export async function copyFinder() {
  const found = await groups();
  if (!found.length) return null;
  const names = namesOf(found.flatMap(({ uuids }) => uuids));
  /** @type {Map<string, Held>} */
  const held = new Map();
  /** @type {Map<string, Held[]>} */
  const naming = new Map();
  return {
    see(doc, text) {
      held.set(doc.uuid, doc);
      for (const uuid of names(text)) if (uuid !== doc.uuid) naming.set(uuid, [...(naming.get(uuid) ?? []), doc]);
    },
    found: () => sparesAmong(found, names, held, naming),
  };
}

/** @type {(found: {claim: string, uuids: string[]}[], names: (text: string) => Set<string>, held: Map<string, Held>, naming: Map<string, Held[]>) => Copy[]} The spares of each group, by what names each copy. */
function sparesAmong(found, names, held, naming) {
  /** @type {Map<string, string>} the setting that names a copy */
  const fixed = new Map();
  for (const { name, text } of settings()) for (const uuid of names(text)) if (!fixed.has(uuid)) fixed.set(uuid, name);
  return found.flatMap(({ claim, uuids }) => {
    const docs = uuids.flatMap((uuid) => held.get(uuid) ?? []);
    const count = (/** @type {Held} */ { uuid }) => naming.get(uuid)?.length ?? 0;
    const holder = (/** @type {Held} */ { uuid }) => naming.get(uuid)?.find(({ documentName }) => !MOVABLE.includes(documentName))?.name ?? fixed.get(uuid);
    const isHeld = (/** @type {Held} */ copy) => Number(holder(copy) !== undefined);
    const [keeper, ...spares] = docs.toSorted((a, b) => isHeld(b) - isHeld(a) || count(b) - count(a) || Number(b.id === stableDocId(claim)) - Number(a.id === stableDocId(claim)));
    if (!keeper) return [];
    return spares.map((spare) => {
      const holds = holder(spare);
      const edited = touched(spare) && differsFromBook("Item", spare.toObject(), [keeper.toObject()]);
      const reasons = [...(edited ? [{ code: "editedCopy" }] : []), ...(holds === undefined ? [] : [{ code: "namedBy", name: holds }])];
      const row = { uuid: spare.uuid, type: "Item", name: spare.name, book: String(bookOfCookbookId(claim)), ...(reasons.length ? { reasons } : {}) };
      return { spare, keeper, row, named: naming.get(spare.uuid) ?? [] };
    });
  });
}

/**
 * Point a document, and what is embedded in it, at the copies that stay.
 * @param {Held} doc
 * @param {Map<string, string>} moves the uuid that stays, by the one that goes
 */
async function repoint(doc, moves) {
  const embedded = Object.values(doc.constructor.metadata?.embedded ?? {});
  const patch = movedFields(doc.toObject(), moves, embedded);
  if (Object.keys(patch).length) await doc.update(patch);
  const lists = /** @type {Record<string, Iterable<Held>|undefined>} */ (/** @type {unknown} */ (doc));
  for (const child of embedded.flatMap((name) => [...(lists[name] ?? [])])) await repoint(child, moves);
}

/**
 * Remove spare copies: what names one is pointed at the copy that stays, and only one nothing names any more goes.
 * @param {Copy[]} copies
 * @returns {Promise<{removed: string[], refused: {uuid: string, error: string}[]}>}
 */
export async function removeCopies(copies) {
  const moves = new Map(copies.map(({ spare, keeper }) => [spare.uuid, keeper.uuid]));
  const names = namesOf([...moves.keys()]);
  /** @type {Set<string>} */
  const still = new Set();
  for (const doc of new Set(copies.flatMap(({ named }) => named))) {
    const own = names(textOf(doc));
    await repoint(doc, new Map([...moves].filter(([from]) => own.has(from)))).catch((/** @type {unknown} */ error) => {
      console.warn(`${MODULE_ID} | clear unused: ${doc.name} could not be pointed at the copy that stays`, error);
    });
    // Read again as the collection holds it: a copy it still names stays.
    for (const uuid of names(textOf(/** @type {Held} */ (/** @type {unknown} */ (await fromUuid(doc.uuid))) ?? doc))) still.add(uuid);
  }
  const free = copies.filter(({ spare }) => !still.has(spare.uuid));
  await deleteImported("Item", free.map(({ spare }) => spare));
  const gone = (/** @type {Copy} */ { spare }) => !game.packs.get(spare.pack ?? "")?.index.has(spare.id);
  return {
    removed: free.filter(gone).map(({ spare }) => spare.uuid),
    refused: copies.filter((copy) => !free.includes(copy) || !gone(copy)).map(({ spare }) => ({ uuid: spare.uuid, error: free.some((copy) => copy.spare === spare) ? "not deleted" : "still named" })),
  };
}
