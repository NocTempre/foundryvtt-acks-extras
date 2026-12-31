// @ts-check
/**
 * A book's own kinds of door coming into a world, offline (`importBookDoors`):
 * one door type per row of an open book, with the book's picture where the row
 * names one, a held one passed over, and one written over in place on a repair;
 * and the pictures a book prints of its people (`fillPictures`).
 * The book and its doors are invented.
 *
 * Usage: node tools/importer/test-door-import.mjs
 */
import assert from "node:assert/strict";
import { passed, testAsync } from "../suite.mjs";
import { stableDocId } from "../../scripts/lib/source-stamp.mjs";
import { applyUpdate } from "./update-mock.mjs";
import { gameOver, itemClass, itemShelf, MockFolder, noticesTo } from "./world-mock.mjs";

/** @typedef {{img: string, name: string, type: string, system: {helpers: {single: number}}, update: (patch: object) => Promise<unknown>}} Door */

const { packs } = itemShelf();
const own = {
  toObject() { return /** @type {unknown} */ (JSON.parse(JSON.stringify(this))); },
  update(/** @type {Parameters<typeof applyUpdate>[1]} */ patch) {
    applyUpdate(/** @type {never} */ (this), patch);
    return Promise.resolve(this);
  },
};
const row = (/** @type {number} */ n, /** @type {object} */ fields) => ({ kind: "kind.door", name: `Door ${n}`, cite: `ZZ ${n}`, pages: [n], statedDoor: { alone: true }, fields });
const whole = { x0: 10, y0: 20, x1: 180, y1: 260 };
const head = { x0: 60, y0: 30, x1: 120, y1: 90 };
const portraits = { "zz.npc1": { page: 5, crop: whole, head }, "zz.npc2": { page: 6, crop: whole }, "zz.npc3": { page: 7, crop: whole, head }, "zz.npc4": { page: 8, crop: whole, head } };
const book = { schema: "acks-cookbook/2", book: { id: "zz", label: "ZZ" }, entries: { "zz.door1": row(1, { art: { op: "art", page: 4, box: { x: 1, y: 2, w: 30, h: 40 } } }), "zz.door2": row(2, {}), "zz.place1": { portraits } }, scenes: {} };
const files = /** @type {Record<string, object>} */ ({ registers: {}, index: { books: ["zz"], content: [] }, zz: book });
const MockItem = itemClass(packs, own, () => null);
Object.assign(globalThis, {
  ui: noticesTo([]), game: gameOver(packs), Item: MockItem, Folder: MockFolder,
  CONFIG: { Item: { dataModels: { "acks-extras.door": Object } } },
  foundry: { utils: {
    fetchJsonWithTimeout: (/** @type {string} */ url) => Promise.resolve(structuredClone(files[url.split("/").pop()?.replace(".json", "") ?? ""])),
    getDocumentClass: () => MockItem, escapeHTML: String, deepClone: structuredClone,
    setProperty: (/** @type {object} */ held, /** @type {string} */ path, /** @type {unknown} */ value) => { applyUpdate(/** @type {never} */ (held), { [path]: value }); },
  }, applications: { api: {} } },
});

const { importBookDoors, importedItemFor, initCookbook, loadCookbook } = await import("../../scripts/importer/importing.mjs");
const { BOOKS } = await import("../../scripts/importer/books.mjs");
const { fillPictures } = await import("../../scripts/importer/importing/portraits.mjs");
const { DOOR_IMG } = await import("../../scripts/formation/door-types.mjs");
const sessions = new Map();
initCookbook(/** @type {never} */ ({ sessionDocs: sessions, uploadPageArt: (/** @type {unknown} */ _doc, /** @type {{id: string}} */ { id }) => Promise.resolve({ path: `art/${id}.webp` }), uploadBookPicture: (/** @type {unknown} */ _doc, /** @type {{stem: string}} */ { stem }) => Promise.resolve({ path: `art/${stem}.webp` }) }));
await loadCookbook();
Object.assign(BOOKS, { zz: { label: "Invented" } });

const held = async (/** @type {number} */ n) => {
  /** @type {unknown} */
  const door = await importedItemFor(`zz.door${n}`);
  return /** @type {Door} */ (door);
};
const run = async (/** @type {object} */ options = {}) => /** @type {unknown[]} */ (await importBookDoors(options)).length;

await testAsync("a closed book's doors are left alone, and an open one's are made once, pictured where the row names a picture", async () => {
  assert.equal(await run(), 0);
  sessions.set("zz", { doc: {} });
  assert.equal(await run(), 2);
  const [first, second] = [await held(1), await held(2)];
  assert.deepEqual([first.type, first.img, second.img], ["acks-extras.door", "art/zz.door1.webp", DOOR_IMG]);
  assert.equal(await run(), 0);
});

await testAsync("a door a Judge changed stands, and a repair writes its figures and leaves its picture", async () => {
  const door = await held(1);
  await door.update({ "img": "mine.webp", "system.helpers.single": 3 });
  await run();
  assert.deepEqual([door.img, door.system.helpers.single], ["mine.webp", 3]);
  await run({ repair: { force: true } });
  const repaired = await held(1);
  assert.deepEqual([repaired.img, repaired.system.helpers.single], ["mine.webp", 0]);
});

await testAsync("a person wears the book's picture and their token its head, where it states one, and neither goes over a Judge's own", async () => {
  class Person {
    static DEFAULT_ICON = "stock.svg";
    documentName = "Actor";
    type = "character";
    system = {};
    constructor(/** @type {number} */ n, img = "stock.svg", src = "stock.svg") {
      Object.assign(this, { id: stableDocId(`zz.npc${n}`), name: `NPC ${n}`, img, prototypeToken: { texture: { src } }, flags: { "acks-extras": { cookbook: { id: `zz.npc${n}` } } } });
    }

    getFlag() {
      return /** @type {{flags?: Record<string, {cookbook: object}>}} */ (this).flags?.["acks-extras"]?.cookbook;
    }

    update(/** @type {Parameters<typeof applyUpdate>[1]} */ patch) {
      return own.update.call(this, patch);
    }
  }
  const people = [new Person(1), new Person(2), new Person(3, "mine.webp"), new Person(4, undefined, "mine.webp")];
  Object.assign(game, { actors: people });
  await fillPictures("zz");
  const worn = /** @type {{img?: string, prototypeToken?: {texture: {src: string}}}[]} */ (people).map(({ img, prototypeToken }) => [img, prototypeToken?.texture.src]);
  assert.deepEqual(worn, [["art/zz-npc1-5.webp", "art/zz-npc1-head-5.webp"], ["art/zz-npc2-6.webp", "art/zz-npc2-6.webp"], ["mine.webp", "stock.svg"], ["art/zz-npc4-8.webp", "mine.webp"]]);
});

console.log(`test-door-import: ${passed} cases passed.`);
