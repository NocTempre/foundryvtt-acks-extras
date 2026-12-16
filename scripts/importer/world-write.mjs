/* global foundry, game */
/**
 * The world writes that more than one importer module makes: Foundry's file
 * picker, a data directory made before an upload, what such a directory holds,
 * the Your Books folder the
 * shelf's journals are filed under, and the one write of a pointer onto a
 * journal that two GM seats may make at once. Everything else Foundry-shaped
 * stays with the module that owns it, which injects it into its store.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";

/** The flag a shelf journal, and the Your Books folder, are stamped with. */
export const SHELF_FLAG = "shelf";

/** Foundry's file picker class: its `implementation` where the application namespace has one, else the global. */
export const filePicker = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;

/** Create a data directory; core refuses one that exists, which is the usual case, so a refusal is logged and not thrown. */
export const makeDirectory = (FP, dir) =>
  FP.createDirectory("data", dir).catch((error) => console.debug(`${MODULE_ID} | directory "${dir}" not created (it usually already exists)`, error));

/** The last segment of a served path, decoded: the file's own name. */
export const fileName = (path) => decodeURIComponent(String(path).split("/").pop());

/** The data directory a Judge's own files are kept in on the server: the books' PDFs, the maps' files and the posts' data. */
export const SERVER_DIR = "acks-extras-books";

/**
 * What the server says of a file that a directory listing named: its length in
 * bytes and the time it was last changed (0 where the server sends none). Only
 * a listed path is asked for, since a missing one is a console error.
 *
 * @param {string} path
 * @returns {Promise<{length: number, at: number}|null>} null where the server does not answer with the file
 */
export async function fileHead(path) {
  const head = await fetch(path, { method: "HEAD" }).catch(() => null);
  if (!head?.ok) return null;
  const length = parseInt(head.headers?.get("content-length") ?? "", 10);
  return { length: Number.isFinite(length) ? length : 0, at: Date.parse(head.headers?.get("last-modified") ?? "") || 0 };
}

/** The paths of the files in a data directory, or null when it does not exist. */
export async function serverFiles(dir) {
  try {
    return [...((await filePicker().browse("data", dir))?.files ?? [])];
  } catch {
    return null;
  }
}

/**
 * The sidebar folder every shelf journal is filed under: found by its own
 * stamp first, then by name, so a renamed folder is still found and an
 * existing one of that name is adopted, and made when neither is there.
 * Stamped with the shelf flag, never the cookbook one, so Remove Imports
 * leaves it alone.
 */
export async function shelfFolder() {
  const name = game.i18n.localize(`${LANG_PREFIX}.ui.shelfFolder`);
  const journals = (f) => f.type === "JournalEntry";
  const found
    = game.folders.find((f) => journals(f) && f.getFlag(MODULE_ID, SHELF_FLAG) === true)
      ?? game.folders.find((f) => journals(f) && !f.folder && f.name === name);
  if (found) return found;
  return game.folders.documentClass.create({ name, type: "JournalEntry", sorting: "a", flags: { [MODULE_ID]: { [SHELF_FLAG]: true } } });
}

/**
 * Write a pointer onto a book's record, making the record with the pointer in
 * one create where the book has none. A refused create means a peer made the
 * record with this id first (the id is derived from the book): the record is
 * waited for, a bounded while, since the peer's create may not have reached this
 * client, and then updated. A refusal with no record to be found is the
 * create's own failure and is rethrown.
 *
 * @param {object} o
 * @param {() => object|null} o.find the book's record in this client's world now (any record the book has)
 * @param {() => Promise<void>} o.create create the record with the pointer in it
 * @param {(record: object) => Promise<void>} o.update write the pointer onto a record
 * @param {number} [o.tries] how many times the peer's record is looked for after a refusal
 * @param {number} [o.waitMs] how long between those looks
 * @returns {Promise<void>}
 */
export async function putRecord({ find, create, update, tries = 10, waitMs = 200 }) {
  const held = find();
  if (held) return update(held);
  try {
    return await create();
  } catch (error) {
    let peer = find();
    for (let i = 0; !peer && i < tries; i++) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      peer = find();
    }
    if (!peer) throw error;
    return update(peer);
  }
}
