/**
 * A repair over a book whose file is gone writes nothing and deletes nothing.
 *
 * The shelved book is a registered `BookHandle` whose fetch answers 404. Three
 * repair entries are driven over it, after the book was imported while its
 * file was there: the book repair (`cookbookReimportBook`), which verifies the
 * book before it asks anything; the entry picker (`cookbookReimportEntries`),
 * which refuses an entry it cannot put back before anything is written; and
 * the items step on a repair tally (`cookbookImportAdventureItems`), which
 * also imports an item the world lacks through a reader that hands
 * `executeEntry` the session's document directly. None may write an item from
 * a read that found no file, and none may call a delete. A control run with
 * the file there shows the picker leaves no entry and the step does repair. The book is invented, two items with nothing to execute; the world
 * is the item-repair suite's shape.
 */
import { MODULE_ID } from "../../scripts/importer/constants.mjs";
import { BookHandle } from "../../scripts/importer/book-handle.mjs";
import { ParsedBooks } from "../../scripts/importer/parsed-book.mjs";
import { repairTally, repairCounts } from "../../scripts/importer/refresh.mjs";
import {
  cookbookImportAdventureItems,
  cookbookReimportBook,
  cookbookReimportEntries,
  importedItemFor,
  forgetImportedIndex,
} from "../../scripts/importer/importing.mjs";
import { BOOKS } from "../../scripts/importer/books.mjs";
import { applyUpdate } from "./update-mock.mjs";
import { importUtils, openCookbook, serving } from "./cookbook-mock.mjs";
import { bookDoc, bookPage, textRun } from "./page-mock.mjs";
import { endWorld, getFlag, itemWorld } from "./world-mock.mjs";
import { stableDocId } from "../../scripts/lib/source-stamp.mjs";
import { holds as ok, passed as pass } from "../suite.mjs";

/* --- the world -------------------------------------------------------------------------- */

const deletes = [];
const DATA_KEYS = ["name", "type", "img", "folder", "system", "flags"];
const own = {
  toObject() {
    const out = { _id: this._id };
    for (const k of DATA_KEYS) if (this[k] !== undefined) out[k] = structuredClone(this[k]);
    return out;
  },
  async update(patch) {
    applyUpdate(this, patch);
    return this;
  },
};

const { notices, Item: MockItem } = itemWorld({ own, onDelete: (ids) => deletes.push(...ids) });
const confirmed = [];

/* --- the book --------------------------------------------------------------------------- */

const SCHEMA = "acks-cookbook/2";
const BOOK = "zz";
const ID1 = `${BOOK}.item1`;
const ID2 = `${BOOK}.item2`;
const itemEntry = (n) => ({ kind: "kind.adventureItem", name: `Item ${n}`, cite: `ZZ ${n}`, pages: [n], fields: {} });
const BOOK_FILE = { schema: SCHEMA, book: { id: BOOK, label: "ZZ" }, entries: { [ID1]: itemEntry(1), [ID2]: itemEntry(2) }, scenes: {} };
globalThis.foundry = {
  utils: importUtils(serving({}, { [BOOK]: BOOK_FILE }), MockItem),
  applications: { api: { DialogV2: { confirm: async (opts) => Boolean(confirmed.push(opts)) } } },
};
/** The module's api as the import chain calls it: the items step alone, every other run answering an empty one. */
globalThis.acksExtras.importer = new Proxy({ cookbookImportAdventureItems }, { get: (runs, run) => runs[run] ?? (async () => []) });
const sessions = await openCookbook("the invented book loads");

/* --- the book was imported while its file was there --------------------------------------- */
const mine = (doc) => doc.flags?.[MODULE_ID] ?? {};
BOOKS[BOOK] = { label: "Invented" };
sessions.set(BOOK, { doc: {} });
await cookbookImportAdventureItems({ books: [BOOK], only: new Set([ID1]) });
const one = await importedItemFor(ID1);
ok("the book's first item is on the shelf", Boolean(one) && mine(one).cookbook?.id === ID1);
await one.update({ "system.cost": 99 });

/* --- the entry picker, which checks `rebuildable` before anything is written -------------- */
class MockActor {
  static documentName = "Actor";
  static async deleteDocuments(ids) {
    deletes.push(...ids.map((id) => `Actor:${id}`));
    for (const id of ids) game.actors.delete(id);
    return ids;
  }

  static async createDocuments(list) {
    return list.map((d) => ({ ...d, id: d._id }));
  }
}
foundry.utils.getDocumentClass = (type) => (type === "Actor" ? MockActor : MockItem);
const seedActor = () => {
  const _id = stableDocId(ID1);
  const actor = { id: _id, _id, name: "Held", type: "npc", documentName: "Actor", pack: null, flags: { [MODULE_ID]: { cookbook: { id: ID1, book: BOOK } } }, getFlag, toObject: () => ({ _id }) };
  game.actors.set(_id, actor);
  return actor;
};
foundry.applications.api.DialogV2.prompt = async (opts) =>
  opts.ok.callback(null, { form: { querySelectorAll: () => [{ value: `BookItems|${ID1}` }] } });
/** Press Rebuild in the picker on the one entry. */
const pickAndRebuild = () => cookbookReimportEntries().catch(() => null);

/* --- then its file goes: a registered handle whose fetch is a 404 ------------------------- */
let files = {};
const fetches = [];
const handle = new BookHandle({
  bookId: BOOK,
  src: "books/zz.pdf",
  numPages: 4,
  title: "Invented",
  fetchImpl: async (path) => (fetches.push(path), files[path] ? { ok: true, status: 200, arrayBuffer: async () => files[path].buffer } : { ok: false, status: 404 }),
  open: async () => ({ doc: { numPages: 4, getPage: async () => ({}), destroy: async () => {} }, numPages: 4, title: "Invented" }),
});
sessions.set(BOOK, { doc: handle });
const quietWarn = console.warn;
console.warn = () => {};
forgetImportedIndex();
const before = JSON.stringify(one.toObject());

const book = await cookbookReimportBook(BOOK);
ok("the book repair over a gone file runs no step", !book?.refill && !book?.mode, JSON.stringify(book));
ok("it says the book is not connected", notices.at(-1)?.[1].includes("reimportNotConnected"), notices.at(-1)?.[1]);
ok("it never asked to rebuild", confirmed.length === 0);
ok("it called no delete and wrote nothing", deletes.length === 0 && JSON.stringify(one.toObject()) === before, JSON.stringify(deletes));
ok("the handle is still unverified", handle.verified === false);

const held = seedActor();
const warnedBefore = notices.length;
await pickAndRebuild();
ok("the picker's rebuild over a gone file calls no delete and keeps the held document", deletes.length === 0 && game.actors.has(held.id), JSON.stringify(deletes));
ok("it says nothing was repaired", notices.slice(warnedBefore).some(([, m]) => m.includes("repairNothing")), JSON.stringify(notices.slice(warnedBefore)));
ok("and the handle is still unverified", handle.verified === false);

forgetImportedIndex();
const tally = repairTally({ force: true });
const step = await cookbookImportAdventureItems({ books: [BOOK], repair: tally });
ok("the items step over a gone file replaces nothing", repairCounts(tally).replaced === 0, JSON.stringify({ step, counts: repairCounts(tally) }));
ok("the held item keeps the price a Judge set", one.system.cost === 99, String(one.system.cost));
ok("and no delete was called", deletes.length === 0 && JSON.stringify(one.toObject()) === before, JSON.stringify(deletes));
forgetImportedIndex();
const fresh = await cookbookImportAdventureItems({ books: [BOOK] });
ok("an item the world lacks is refused, not written blank from a read that found no file", fresh.made === 0 && fresh.refused === 1 && !(await importedItemFor(ID2)), JSON.stringify(fresh));
ok("every read asked for the file and none got it", fetches.length >= 1 && fetches.every((p) => p === "books/zz.pdf") && handle.verified === false);
console.warn = quietWarn;

/* --- control: the file is back and the same step repairs ---------------------------------- */
files = { "books/zz.pdf": new Uint8Array([1]) };
forgetImportedIndex();
const back = repairTally({ force: true });
await cookbookImportAdventureItems({ books: [BOOK], only: new Set([ID1]), repair: back });
ok("with the file back the step replaces the item", repairCounts(back).replaced >= 1 && one.system.cost === 0, JSON.stringify(repairCounts(back)));
ok("and the handle is verified by that read", handle.verified === true);
forgetImportedIndex();
const leftBefore = notices.length;
await pickAndRebuild();
ok("control: with the file back the picker leaves no entry", notices.slice(leftBefore).every(([, m]) => !m.includes("repairNothing")), JSON.stringify(notices.slice(leftBefore)));
forgetImportedIndex();
const made = await cookbookImportAdventureItems({ books: [BOOK] });
ok("and the item the world lacked is imported", made.made === 1 && Boolean(await importedItemFor(ID2)), JSON.stringify(made));
await handle.destroy();

/* --- a No to the repair confirm leaves the world as it was ----------------------------------- */
// The file is there and the shelf holds no saved text, on a GM seat that may make it. The check
// ahead of the confirm opens and fingerprints the file and writes nothing: no upload, no pointer.
{
  /** A document whose pages parse: one text run each, no images. */
  const parsable = () => bookDoc(4, () => bookPage([textRun("x", 72, 92, 5, 9)]));
  const counts = { uploads: 0, pointerWrites: 0 };
  const shelf = { src: "books/zz.pdf", pointer: null };
  const parsed = new ParsedBooks({
    isGM: () => true,
    srcOf: (id) => (id === BOOK ? shelf.src : null),
    pointerOf: () => shelf.pointer,
    writePointer: async (id, pointer) => {
      counts.pointerWrites++;
      shelf.pointer = pointer;
    },
    upload: async (name) => {
      counts.uploads++;
      return `books/parsed/${name}`;
    },
    open: async () => ({ doc: parsable(), numPages: 4, title: "Invented" }),
    attempt: () => "a0",
  });
  const counted = new BookHandle({
    bookId: BOOK,
    src: "books/zz.pdf",
    numPages: 4,
    title: "Invented",
    fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1]).buffer }),
    open: async () => ({ doc: parsable(), numPages: 4, title: "Invented" }),
    parsed,
  });
  sessions.set(BOOK, { doc: counted });
  forgetImportedIndex();
  const asked = [];
  foundry.applications.api.DialogV2.confirm = async (opts) => (asked.push(opts), false);
  const no = await cookbookReimportBook(BOOK);
  ok("the book repair put its question", asked.length >= 1, JSON.stringify(asked));
  ok("answering No writes no pointer and uploads nothing", counts.pointerWrites === 0 && counts.uploads === 0 && shelf.pointer === null, JSON.stringify({ counts, no }));
  ok("the check still verified the file", counted.verified === true);
  await counted.destroy();
}

endWorld();
delete BOOKS[BOOK];
console.log(`test-gone-file-repair: ${pass} checks passed.`);
