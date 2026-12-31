/**
 * An item a book introduces: imported once, and repaired by being made again.
 *
 * The items step (`cookbookImportAdventureItems`) passes a held item as
 * already present and, given a repair tally, writes the fresh build over it
 * under `REPAIR.adventureItem`: the slot, the magic mark and the cost return,
 * the quantity a Judge set and a description a Judge wrote stay. The book
 * repair (`cookbookReimportBook`) asks once, deletes the book's own items and
 * imports them again under their ids, whatever was changed on them.
 *
 * The book here is invented, two items with nothing to execute, so an open
 * book executes without a page being read; the builder is exercised apart on
 * an invented paragraph. The world is the bookless suite's shape with the two
 * halves a repair needs: `toObject` and an update that merges and deletes.
 */
import { noticeWord } from "../lang-mock.mjs";
import assert from "node:assert";
import { MODULE_ID } from "../../scripts/importer/constants.mjs";
import { TRAP_ITEM_TYPE } from "../../scripts/formation/constants.mjs";
import { libraryPackLabel } from "../../scripts/lib/library.mjs";
import { bookText } from "../../scripts/importer/prose.mjs";
import { setAsideMinted } from "../../scripts/importer/earlier-ids.mjs";
import { REPAIR, mergedTally, refreshPlan, repairTally, repairCounts } from "../../scripts/importer/refresh.mjs";
import {
  cookbookImportAbilities, cookbookImportIds, cookbookImportMonsters, cookbookUpdateAbilities, withRewrite, isRewriting,
  wasRewritten, createDoc, adventureItemData, cookbookImportAdventureItems, cookbookReimportBook, importedItemFor, forgetImportedIndex,
} from "../../scripts/importer/importing.mjs";
import { BOOKS, REGISTRY } from "../../scripts/importer/books.mjs";
import { importEquipment } from "../../scripts/importer/importing/equipment.mjs";
import { importFamily, refillMonster } from "../../scripts/importer/importing/monster.mjs";
import { nameSummonRows } from "../../scripts/importer/importing/variations.mjs";
import { creaturesNamed, makeNamedMembers, memberLabelled } from "../../scripts/importer/importing/family-members.mjs";
import { creatureHeld, importedActor, importedActorsOfType, importedDocs, importedKey, isDeferral, noteUnwritten } from "../../scripts/importer/importing/target.mjs";
import { applyLanguageImport } from "../../scripts/importer/language-binding.mjs";
import { extractIndentTree } from "../../scripts/importer/table-extract.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import "../../scripts/importer/raw-tables.mjs";
import { codecFor, decodeTable, toDocsOf } from "../../scripts/lib/table-codecs.mjs";
import { findSpares, removeSheets } from "../../scripts/importer/importing/clear-sheets.mjs";
import { listedLinks } from "../../scripts/formation/creature-link.mjs";
import { peopleUnder } from "../../scripts/importer/importing/encounter-people.mjs";
import { cookbookBookFile } from "../../scripts/importer/importing/state.mjs";
import { keepGood, restoreKept } from "../../scripts/lib/kept-ids.mjs";
import { fillThings } from "../../scripts/importer/importing/place-things.mjs";
import { clearUnused } from "../../scripts/importer/importing/clear-unused.mjs";
import { removeCopies } from "../../scripts/importer/importing/clear-copies.mjs";
import { outfitItem } from "../../scripts/importer/importing/item-outfit.mjs";
import { Coll } from "./coll-mock.mjs";
import { applyUpdate, Deletion } from "./update-mock.mjs";
import { importUtils, openCookbook, serving } from "./cookbook-mock.mjs";
import { bookPage, textRun } from "./page-mock.mjs";
import { gameOver, getFlag, id16, madeId, MockFolder, MockPack, noticesTo } from "./world-mock.mjs";
import { stateForm } from "../../scripts/lib/stored-form.mjs";
import { getPath } from "../../scripts/lib/dotted-path.mjs";
import { registerTable, setReadMode, setTableSource } from "../../scripts/lib/tables.mjs";
import { rankedCopies } from "../../scripts/classes/grants.mjs";
import { holds as ok, passed as pass } from "../suite.mjs";

/* --- the world -------------------------------------------------------------------------- */

const ITEM_PACK = "world.acks-cookbook--item";
const shelf = new MockPack(ITEM_PACK, "Item", libraryPackLabel("Item"));
const ACTOR_PACK = "world.acks-cookbook--actor";
const actorShelf = new MockPack(ACTOR_PACK, "Actor", libraryPackLabel("Actor", "Judge"));
const packs = new Coll([[ITEM_PACK, shelf], [ACTOR_PACK, actorShelf]]);
/** The world's own documents, by type. */
const worldDocs = { Item: new Coll(), Actor: new Coll() };
const DATA_KEYS = ["name", "type", "img", "folder", "system", "flags"];

/** An item an actor carries. */
class Carried {
  /** @type {(list: object[]|undefined) => Coll<string, Carried>|null} */
  static all(list) {
    return list ? new Coll(list.map((d) => new Carried(d)).map((item) => [item._id, item])) : null;
  }

  /** @type {(data: object) => void} */
  constructor(data) {
    this._id = id16("ow");
    Object.assign(this, structuredClone(data));
  }

  /** @returns {object} */
  toObject() {
    return structuredClone(Object.fromEntries(Object.entries(this)));
  }
}

class MockItem {
  static documentName = "Item";
  static async create(data, { pack } = {}) {
    const _id = madeId(data, pack ? packs.get(pack).docs : worldDocs[this.documentName], "it");
    const carried = Carried.all(/** @type {{items?: object[]}} */ (data).items);
    const doc = {
      ...structuredClone(data),
      id: _id,
      _id,
      pack: pack ?? null,
      documentName: this.documentName,
      constructor: this,
      uuid: pack ? `Compendium.${pack}.${this.documentName}.${_id}` : `${this.documentName}.${_id}`,
      getFlag,
      /** @type {(scope: string, key: string, value: unknown) => Promise<unknown>} */
      setFlag(scope, key, value) {
        return Promise.resolve(applyUpdate(this, { [`flags.${scope}.${key}`]: value }));
      },
      toObject() {
        const out = { _id: this._id };
        for (const k of DATA_KEYS) if (this[k] !== undefined) out[k] = structuredClone(this[k]);
        if (carried) out.items = carried.map((item) => item.toObject());
        return out;
      },
      /** @type {(type: string, list: object[]) => Promise<void>} */
      createEmbeddedDocuments: (_type, list) => {
        for (const item of Carried.all(list) ?? []) carried?.set(item._id, item);
        return Promise.resolve();
      },
      /** @type {(type: string, ids: string[]) => Promise<void>} */
      deleteEmbeddedDocuments: (_type, ids) => {
        for (const id of ids) carried?.delete(id);
        return Promise.resolve();
      },
      /** @type {(type: string, list: {_id: string}[]) => Promise<void>} */
      updateEmbeddedDocuments: (_type, list) => {
        for (const patch of list) applyUpdate(carried?.get(patch._id), patch);
        return Promise.resolve();
      },
      async update(patch) {
        applyUpdate(this, patch);
        return this;
      },
    };
    if (carried) Object.assign(doc, { items: carried });
    (pack ? packs.get(pack).docs : worldDocs[this.documentName]).set(_id, doc);
    return doc;
  }

  static async createDocuments(list, opts = {}) {
    return Promise.all(list.map((d) => this.create(d, opts)));
  }

  /**
   * @param {{_id: string}[]} list
   * @param {{pack?: string}} [opts]
   */
  static async updateDocuments(list, { pack = "" } = {}) {
    const docs = pack ? packs.get(pack).docs : worldDocs[this.documentName];
    for (const { _id, ...patch } of list) applyUpdate(docs.get(_id), patch);
  }

  /**
   * @param {string[]} ids
   * @param {{pack?: string}} [opts]
   */
  static async deleteDocuments(ids, { pack } = {}) {
    const target = pack ? packs.get(pack).docs : worldDocs[this.documentName];
    return ids.map((id) => {
      const doc = target.get(id);
      target.delete(id);
      return doc;
    }).filter(Boolean);
  }
}

/** @type {[string, string][]} */
const notices = [];
globalThis.ui = noticesTo(notices);
globalThis.game = Object.assign(
  gameOver(packs, (/** @type {string} */ k, /** @type {Record<string, unknown>} */ d) => noticeWord(k, d, (key, data) => `${key}|${JSON.stringify(data)}`)),
  { items: worldDocs.Item, actors: worldDocs.Actor, collections: new Map(Object.entries({ RollTable: new Coll(), JournalEntry: new Coll(), ...worldDocs })), scenes: new Coll() },
);
globalThis.Folder = MockFolder;
globalThis.Item = MockItem;
globalThis.Actor = class extends MockItem {
  static documentName = "Actor";
  static getDefaultArtwork() {
    return { img: "default.svg" };
  }
};
let confirms = 0;
let answer = true;
/** @type {{window: {title: string}, content: string}[]} */
const asked = [];
const chooserShown = [];
globalThis.foundry = {
  data: { operators: { ForcedDeletion: Deletion, ForcedReplacement: { create: (/** @type {unknown} */ value) => value } } },
  utils: { ...importUtils((url) => fetched(url), MockItem), getDocumentClass: (/** @type {"Item"} */ type) => globalThis[type], getProperty: getPath, randomID: () => id16("rd") },
  // The repair's choice dialog (`wait`) is closed unanswered, which keeps every edit.
  applications: { api: { DialogV2: { confirm: async (opts) => (confirms++, asked.push(opts), answer), wait: async (opts) => (chooserShown.push(opts), null) } } },
};

/* --- the book --------------------------------------------------------------------------- */

const SCHEMA = "acks-cookbook/2";
const BOOK = "zz";
const ID1 = `${BOOK}.item1`;
const ID2 = `${BOOK}.item2`;
const itemEntry = (n) => ({ kind: "kind.adventureItem", name: `Item ${n}`, cite: `ZZ ${n}`, pages: [n], fields: {} });
const BOOK_FILE = { schema: SCHEMA, book: { id: BOOK, label: "ZZ" }, entries: { [ID1]: itemEntry(1), [ID2]: itemEntry(2) }, scenes: {} };
/**
 * One of two books that each print a family of the same creature, in the order a whole import reads them; nothing in them is a book's.
 * @type {(book: string, variants: string[]) => object}
 */
const familyBook = (book, variants) => ({
  schema: SCHEMA, book: { id: book }, scenes: {},
  entries: Object.fromEntries(variants.map((v) => [`${book}.gloom${v}`, { kind: "kind.monsterLegacy", name: `Gloom ${v}`, cite: `${book} 1`, pages: [1], fields: {} }])),
  families: { [`${book}.familyGloom`]: { name: "Gloom", nameFormat: "{variant}", cite: `${book} 1`, pages: [1], members: variants.map((v) => ({ id: `${book}.gloom${v}`, variant: v })) } },
});
/** @type {Record<string, object>} */
const FAMILY_BOOKS = { ax2: familyBook("ax2", ["Red", "Blue"]), mm: familyBook("mm", ["Elder"]) };
/** @type {(kind: string, meta?: object) => object} */
const murk = (kind, meta = {}) => ({ kind, name: "Murk", cite: "ZZ 3", pages: [1], fields: {}, meta });
Object.assign(/** @type {{entries: object}} */ (FAMILY_BOOKS["ax2"]).entries, { "ax2.murk": murk("kind.monsterLegacy", { revisedBy: "mm.murk" }) });
const line = (/** @type {number} */ y0) => ({ page: 1, box: { x0: 0, x1: 600, y0, y1: y0 + 20 } });
const caster = { ...murk("kind.monster"), name: "Hexer", fields: { "stats.morale": { op: "value", pattern: "raw", ...line(100) }, "description": { op: "text", page: 1, paras: [line(200)] } } };
Object.assign(/** @type {{entries: object}} */ (FAMILY_BOOKS["mm"]).entries, { "mm.murk": murk("kind.monster"), "mm.delver": { ...murk("kind.monster"), name: "Delver", fields: { "stats.proficiencies": { op: "value", pattern: "refList", table: "proficiency", stripRoll: true, ...line(300) } } }, "mm.hexer": caster, "mm.hexlord": { ...caster, name: "Hexlord", leaderCells: { juvenile: { ac: { as: "int", at: 109, to: 110 }, speeds: { land: { as: "int", at: 118, to: 120 } }, hp: { as: "int", at: 122, to: 123 } } } } });
Object.assign(/** @type {{entries: object}} */ (FAMILY_BOOKS["ax2"]).entries, { "ax2.hexer": murk("kind.monsterLegacy", { revisedBy: "mm.hexer" }) });
// The later book names one of its two casters otherwise than the reprint did, and prints it second.
for (const [book, members] of Object.entries({ ax2: [["hexer", "Old"]], mm: [["hexlord", "Lord"], ["hexer", "Greater"]] })) {
  Object.assign(/** @type {{families: object}} */ (FAMILY_BOOKS[book]).families, { [`${book}.familyHexer`]: { name: "Hexers", nameFormat: "{variant}", cite: `${book} 1`, pages: [1], members: members.map(([id, variant]) => ({ id: `${book}.${id}`, variant })) } });
}
/** The one page a creature's entry is read from: a figure and a sentence, neither of them a book's. */
const pageOne = bookPage([textRun("1", 72, 110, 90, 9), textRun("It casts spells as a 2nd-level Murkmage. It uses grims wart (as the spell) thrice per day. Its young have AC 4, speed 90, 3 hp.", 72, 210, 90, 9), textRun("Gloomcraft 14+", 72, 310, 90, 9)]);
const CONTENT = {
  proficiencies: { schema: SCHEMA, entries: { "def.prof.gloom": { kind: "kind.proficiency", name: "Gloomcraft", cite: "RR 2", pages: [2], book: "rr", meta: { category: "proficiency" }, fields: {} } } },
  equipment: { schema: SCHEMA, entries: Object.fromEntries([["bta", "murkOld", "Murkcloth"], ["rr", "murk", "Murkcloth"], ["rr", "snare", "Snare"]].map(([book, key, name]) => [`def.equip.${key}`, { kind: "kind.equipment", name, cite: `${book} 4`, pages: [4], book, meta: { category: "equipment", group: "tack" }, fields: {} }])) },
};
const fetched = serving(CONTENT, { [BOOK]: BOOK_FILE, ...FAMILY_BOOKS }, { tables: { proficiency: { Gloomcraft: { key: "gloom", ref: "def.prof.gloom" } } } });
/** The module's api as the import chain calls it: the items and creatures steps alone, every other run answering an empty one. */
globalThis.acksExtras.importer = new Proxy({ cookbookImportAdventureItems, cookbookImportMonsters }, { get: (/** @type {Record<string|symbol, unknown>} */ runs, run) => runs[run] ?? (async () => []) });
const sessions = await openCookbook("the invented book loads");

const lastNotice = () => notices.at(-1)?.[1] ?? "";
const mine = (doc) => doc.flags?.[MODULE_ID] ?? {};

/* --- the builder, on an invented paragraph ----------------------------------------------- */
{
  const node = (text, title = null) => ({
    ok: true,
    book: BOOK,
    page: 7,
    fields: { name: title ? { title, caps: true } : undefined, description: [{ text }] },
  });
  const worn = adventureItemData(BOOK, ID1, itemEntry(1), node("Worn around the wrists, these bands steady the hands. Cost: 40 gp and 1 week to craft.", "BANDS OF ZZ"));
  ok("a worn, priced, crafted paragraph yields its slot", worn.flags[MODULE_ID].gear?.slots?.join() === "hands", JSON.stringify(worn.flags));
  ok("its magic mark", worn.flags[MODULE_ID].markets?.magic === true);
  ok("and its cost", worn.system.cost === 40, String(worn.system.cost));
  ok("the name is the page's, set as a title", worn.name === "Bands of Zz", worn.name);
  ok("the description is the stamped block of the entry", worn.system.description.includes(`data-acks-entry="${ID1}"`) && worn.system.description.includes("<p>Worn around"));
  ok("the cookbook stamp names the entry, the book, its kind and its page", JSON.stringify(worn.flags[MODULE_ID].cookbook) === JSON.stringify({ id: ID1, book: BOOK, kind: "kind.adventureItem", cite: "ZZ 1" }));
  ok("no folder unless one is given", worn.folder === null && adventureItemData(BOOK, ID1, itemEntry(1), node("x"), "fo1").folder === "fo1");

  const dose = adventureItemData(BOOK, ID2, itemEntry(2), node("A dose drunk at dawn. Cost: 5 sp."));
  ok("a dose has no slot and no mark", !mine(dose).gear && !mine(dose).markets);
  ok("and a price in silver reads in gold", dose.system.cost === 0.5, String(dose.system.cost));
  ok("a dose carries one, as the plain number the system stores", dose.system.quantity === 1);
  const lit = node("A blade that gives light.");
  lit.fields.effects = [{ field: "power", key: "illumination", spell: "def.spell.illumination", activation: "worn" }];
  const sword = adventureItemData(BOOK, "ax6.item1", { ...itemEntry(1), meta: { slot: "none", magic: true, category: "swords" } }, lit);
  ok("a row's category makes a weapon, its powers go on the item and make no passive effect", JSON.stringify([sword.type, sword.flags, sword.effects]) === JSON.stringify(["weapon", { [MODULE_ID]: { cookbook: { id: "ax6.item1", book: BOOK, kind: "kind.adventureItem", cite: "ZZ 1" }, markets: { magic: true }, magicItem: { powers: [{ key: "illumination", spell: "def.spell.illumination", activation: "worn", origin: "register" }] } } }, undefined]));
  ok("a paragraph with no price costs 0, never null", adventureItemData(BOOK, ID2, itemEntry(2), node("A cord.")).system.cost === 0);
  ok("a page that gave no name keeps the entry's label", dose.name === "Item 2", dose.name);

  /* --- the policy, on the stripped shape an item holds when it carries no binding ------- */
  const stripped = {
    type: "item",
    system: { description: worn.system.description, subtype: "item", quantity: 3, cost: 0, weight: 0, weight6: 0 },
    flags: { [MODULE_ID]: { cookbook: { id: ID1, book: BOOK, kind: "kind.adventureItem", cite: "ZZ 1" } } },
  };
  const plan = refreshPlan(stripped, worn, REPAIR.adventureItem);
  ok("the plan writes the slot and the mark", plan.update.flags[MODULE_ID].gear.slots.join() === "hands" && plan.update.flags[MODULE_ID].markets.magic === true, JSON.stringify(plan.update.flags));
  ok("and the cost", plan.update.system.cost === 40);
  ok("the quantity is left as the Judge's", plan.update.system.quantity === undefined);
  ok("the stamp is refreshed around its identity", plan.update.flags[MODULE_ID].cookbook.id === undefined && plan.update.flags[MODULE_ID].cookbook.cite === "ZZ 1");
  ok("a stamped description is the module's and is rewritten", plan.update.system.description !== undefined && plan.keptProse.length === 0);
  const judged = structuredClone(stripped);
  judged.system.description = `${worn.system.description}<p>Found in the well.</p>`;
  const kept = refreshPlan(judged, worn, REPAIR.adventureItem);
  ok("a description a Judge wrote in stays, and the plan says so", kept.update.system.description === undefined && kept.keptProse.join() === "description");
  ok("while its slot, mark and cost are still written", kept.update.flags[MODULE_ID].gear.slots.join() === "hands" && kept.update.system.cost === 40);
  const other = refreshPlan({ ...stripped, type: "weapon" }, worn, REPAIR.adventureItem);
  ok("a document of another type is refused", other.refused === "type");
}

/* --- the step: a held item is passed over, and repaired on request ---------------------- */
const onShelf = (cbId) => shelf.docs.find((d) => d.getFlag(MODULE_ID, "cookbook")?.id === cbId) ?? null;
{
  ok("with the book closed the step has no jobs", JSON.stringify(await cookbookImportAdventureItems({ books: [BOOK] })) === JSON.stringify({ made: 0, already: 0, refused: 0, created: { items: [] } }));

  sessions.set(BOOK, { doc: {} });
  const first = await cookbookImportAdventureItems({ books: [BOOK] });
  ok("the open book's two items are imported", first.made === 2 && first.already === 0 && first.refused === 0 && first.created.items.length === 2, JSON.stringify(first));
  let one = onShelf(ID1);
  let two = onShelf(ID2);
  ok("each stands on the shelf under its id, in the book's folder", Boolean(one) && Boolean(two) && Boolean(one.folder), JSON.stringify({ one: Boolean(one), two: Boolean(two), folder: one?.folder }));
  ok("an item built from an empty page costs 0 and carries no slot", one.system.cost === 0 && !mine(one).gear);
  ok("the notice does not claim a repair", lastNotice().includes("2 imported, 0 already present."), lastNotice());

  // The world's hand on them: a price, a slot, a quantity, a Judge's note on the second.
  await one.update({ "system.cost": 99, "system.quantity": 3, [`flags.${MODULE_ID}.gear`]: { slots: ["belt"] } });
  await two.update({ "system.description": `${two.system.description}<p>Kept by the smith.</p>`, "system.cost": 7 });
  forgetImportedIndex();
  const plain = await cookbookImportAdventureItems({ books: [BOOK] });
  ok("a plain run passes both as already present and imports nothing", plain.made === 0 && plain.already === 2 && plain.refused === 0, JSON.stringify(plain));
  ok("and rewrites neither", one.system.cost === 99 && mine(one).gear.slots.join() === "belt" && two.system.cost === 7);
  ok("the notice still does not claim a repair", lastNotice().includes("0 imported, 2 already present."), lastNotice());

  const tally = repairTally();
  const repaired = await cookbookImportAdventureItems({ books: [BOOK], repair: tally });
  ok("a run with a tally passes both as already present", repaired.made === 0 && repaired.already === 2 && repaired.refused === 0, JSON.stringify(repaired));
  ok("and the tally replaced both, one keeping the Judge's prose", JSON.stringify(repairCounts(tally)) === JSON.stringify({ replaced: 2, keptProse: 1, refused: 0 }), JSON.stringify(repairCounts(tally)));
  ok("the first's cost is written back to its build's", one.system.cost === 0, String(one.system.cost));
  // A flag the build does not carry is not retracted: the binder writes its
  // own answers over the document and leaves what it has no answer for.
  ok("a slot a hand set where the page gave none is left", mine(one).gear?.slots?.join() === "belt", JSON.stringify(mine(one).gear));
  ok("its quantity of 3 is the Judge's and stays", one.system.quantity === 3, String(one.system.quantity));
  ok("the second's note stays while its cost is rewritten", /Kept by the smith/.test(two.system.description) && two.system.cost === 0);
  ok("the identity stamp survives the repair", mine(one).cookbook.id === ID1 && mine(one).cookbook.book === BOOK);
  ok("the notice says repaired in place", lastNotice().includes("already present; repaired in place."), lastNotice());

  const again = await cookbookImportAdventureItems({ books: [BOOK], repair: tally });
  ok("the same tally meets each document once", again.already === 2 && repairCounts(tally).replaced === 2, JSON.stringify(repairCounts(tally)));

  await one.update({ "system.cost": 99 });
  await two.update({ "system.cost": 99 });
  const narrow = repairTally();
  const only = await cookbookImportAdventureItems({ books: [BOOK], only: new Set([ID1]), repair: narrow });
  ok("`only` narrows the run to the one entry", only.already === 1 && repairCounts(narrow).replaced === 1, JSON.stringify(only));
  ok("which is repaired while the other is left", one.system.cost === 0 && two.system.cost === 99);

  /* --- the book repair makes the book's own items again ---------------------------------- */
  // Ben: "repair should blindly repair", "match on id, so copies are ignored". The smith's note still stands on the second.
  const handMade = await Item.create(
    { name: "Item 1", type: "item", system: { description: "<p>Made at the table.</p>", cost: 5 }, flags: {} },
    { pack: ITEM_PACK },
  );
  const copy = await Item.create({ ...two.toObject(), _id: undefined, name: "Kept" }, { pack: ITEM_PACK });
  await one.update({ "name": "Renamed", "system.cost": 99, "system.quantity": 3, [`flags.${MODULE_ID}.gear`]: { slots: ["belt"] } });
  // A repair passes over a book the module does not offer; the invented book is offered for these checks.
  BOOKS[BOOK] = { label: "Invented" };
  forgetImportedIndex();
  const others = JSON.stringify([handMade.toObject(), copy.toObject()]);
  const all = () => JSON.stringify(shelf.docs.map((/** @type {{toObject: () => object}} */ doc) => doc.toObject()));

  answer = false;
  confirms = 0;
  asked.length = 0;
  const before = all();
  ok("a repair answered No resolves null, having asked once", (await cookbookReimportBook(BOOK)) === null && confirms === 1);
  ok("under the repair title, naming the two items it would delete", asked[0].window.title.startsWith("ACKS-IMPORTER.ui.repairTitle") && /repairWhat\|.*"n":2/.test(asked[0].content), asked[0]?.content);
  ok("saying what is lost and what is kept", asked[0].content.includes("ACKS-IMPORTER.ui.repairLoses") && asked[0].content.includes("ACKS-IMPORTER.ui.repairKeeps"));
  ok("and writes nothing to any document", all() === before);
  answer = true;

  confirms = 0;
  chooserShown.length = 0;
  const byBook = await cookbookReimportBook(BOOK);
  ok("answered Yes it asks nothing more, about edits or anything else", confirms === 1 && chooserShown.length === 0, String(confirms));
  ok("and takes the book's two items", byBook.replaced === 2 && byBook.left === 0, JSON.stringify(byBook));
  forgetImportedIndex();
  const again1 = await importedItemFor(ID1);
  const again2 = await importedItemFor(ID2);
  ok("each stands again under the id it had, a new document", again1.id === one.id && again2.id === two.id && again1 !== one && again2 !== two);
  ok("with the book's name, price, quantity and slot, and no note", again1.name === "Item 1" && again1.system.cost === 0 && again1.system.quantity !== 3 && !mine(again1).gear && !/Kept by the smith/.test(again2.system.description));
  ok("the item made by hand and the renamed copy, note and all, stand as they were", JSON.stringify([handMade.toObject(), copy.toObject()]) === others && /Kept by the smith/.test(copy.system.description)
  && [handMade, copy].every((/** @type {{id: string}} */ doc) => shelf.docs.get(doc.id) === doc));
  const settled = all();
  forgetImportedIndex();
  await cookbookImportAdventureItems({ books: [BOOK] });
  ok("an import after it changes nothing", all() === settled);
  [one, two] = [again1, again2];

  // The same run without a confirm answer of yes is the ordinary repair: the
  // force flag lives on the tally, not on the process.
  await two.update({ "system.description": `${two.system.description}<p>Kept by the smith.</p>` });
  const tallyOnly = repairTally();
  await cookbookImportAdventureItems({ books: [BOOK], repair: tallyOnly });
  ok("a tally made without force keeps the note", /Kept by the smith/.test(two.system.description) && tallyOnly.keptProse === 1);
  const forcedTally = repairTally({ force: true });
  await cookbookImportAdventureItems({ books: [BOOK], repair: forcedTally });
  ok("a tally made with force replaces it, counting nothing as kept", !/Kept by the smith/.test(two.system.description) && forcedTally.keptProse === 0 && forcedTally.replaced === 2, JSON.stringify(repairCounts(forcedTally)));

  ok("the shelf holds the two documents, the copy and the one made by hand, and no more", shelf.docs.size === 4 && (await importedItemFor(ID1)) === one, String(shelf.docs.size));
}

/* --- the rewrite scope: a create for a held id becomes a write over the held document ----- */
{
  const one = await importedItemFor(ID1);
  const two = await importedItemFor(ID2);
  const before = shelf.docs.size;
  await one.update({ "system.cost": 77 });
  const rebuilt = adventureItemData(
    BOOK,
    ID1,
    itemEntry(1),
    { ok: true, book: BOOK, page: 7, fields: { description: [{ text: "A cord. Cost: 3 gp." }] } },
  );
  const scoped = repairTally({ force: true });
  const made = await withRewrite({ held: new Map([[ID1, one], [ID2, two]]), tally: scoped }, async () => {
    ok("an id the scope holds reports as rewriting, one it does not hold does not", isRewriting(ID1) && !isRewriting("zz.other"));
    const doc = await createDoc(Item, rebuilt);
    ok("a document the scope has written is reported as rewritten, one it has not is not", wasRewritten(one) && !wasRewritten(two));
    return doc;
  });
  ok("and nothing is rewritten once the scope ends", !wasRewritten(one));
  ok("a create for a held id returns the held document and makes no new one", made === one && shelf.docs.size === before, String(shelf.docs.size));
  ok("the held document carries the build's figures", one.system.cost === 3, String(one.system.cost));
  ok("the write is counted once, and the held document nobody wrote is counted as left", scoped.replaced === 1 && scoped.refused === 1, JSON.stringify(repairCounts(scoped)));
  ok("the scope clears when the run ends", !isRewriting(ID1));
  const said = /** @type {string[]} */ ([]);
  const { warn } = console;
  console.warn = (/** @type {unknown} */ named) => {
    said.push(String(named));
  };
  const [room, bare, unread] = ["place", "bare", "unread"].map((name) => /** @type {never} */ ({ name, uuid: name }));
  const leaving = { ...repairTally(), seen: new Set(["place"]) };
  await withRewrite({ held: new Map([["zz.p1", room], ["zz.p1-o0", bare], ["zz.npc9", unread]]), tally: leaving }, () => {
    noteUnwritten("zz.npc9", "needs-pdf");
    return Promise.resolve();
  });
  console.warn = warn;
  ok("each document left is named with why: a place's own creature it makes no more, and an entry that did not read", said.length === 2 && leaving.refused === 2 && Boolean(said[0]?.includes("bare (bare): a spare: zz.p1 ")) && Boolean(said[1]?.endsWith("unread (unread): needs-pdf")), said.join("\n"));
  const fresh = await createDoc(Item, { ...rebuilt, flags: { [MODULE_ID]: { cookbook: { id: "zz.fresh", book: BOOK, kind: "kind.adventureItem", cite: "ZZ 9" } } } });
  ok("outside a scope a create makes a document", fresh && shelf.docs.size === before + 1);
  await Item.deleteDocuments([fresh.id], { pack: ITEM_PACK });
}

/* --- a family a second book adds to: the import's own write is no edit --------------------- */
{
  const [FIRST, SECOND] = ["ax2.familyGloom", "mm.familyGloom"];
  /** @type {(cls: unknown, data: object) => Promise<unknown>} */
  const making = (cls, data) => /** @type {{create: (data: object) => Promise<unknown>}} */ (cls).create(data);
  for (const book of Object.keys(FAMILY_BOOKS)) sessions.set(book, { doc: {} });
  /** @typedef {{system: {axes: {key: string, options: {label: string}[]}[]}, flags: Record<string, {cookbook: {id: string}}>, update: (patch: object) => Promise<unknown>}} Family */
  /** @type {(book: string, id: string) => Promise<unknown>} */
  const importing = (book, id) => importFamily(book, id, null);
  /** @type {(actor: Family) => string} */
  const variantsOf = (actor) => (actor.system.axes.find((axis) => axis.key === "variant")?.options ?? []).map((o) => o.label).join();
  /**
   * The actors a merged repair's first pass puts to the Judge for a held family.
   * @type {(actor: Family) => Promise<string>}
   */
  const listed = async (actor) => {
    /** @type {{pregens?: {name: string}[]}} */
    const tally = { ...mergedTally("keep"), asking: true };
    const held = new Map([[SECOND, /** @type {never} */ (/** @type {unknown} */ (actor))]]);
    await withRewrite({ held, tally, decision: "keep" }, () => importing("mm", SECOND)).catch((/** @type {unknown} */ error) => {
      if (!isDeferral(error)) throw error;
    });
    return (tally.pregens ?? []).map((p) => p.name).join();
  };
  /** @type {(between?: (actor: Family) => Promise<unknown>) => Promise<Family>} */
  const imported = async (between) => {
    actorShelf.docs.clear();
    const held = /** @type {Family} */ (await importing("ax2", FIRST));
    await between?.(held);
    const merged = /** @type {Family} */ (await importing("mm", SECOND));
    ok("the second book's variant joins the first's family", merged === held && actorShelf.docs.size === 1 && variantsOf(held) === "Red,Blue,Elder" && held.flags[MODULE_ID]?.cookbook.id === SECOND, variantsOf(held));
    return held;
  };

  const untouched = await imported();
  ok("a family nobody edited is not put to the Judge", (await listed(untouched)) === "");
  ok("and a second repair does not list it either", (await listed(untouched)) === "" && ["Red", "Blue", "Elder"].every((name) => variantsOf(untouched).split(",").includes(name)));
  await untouched.update({ "system.output.nameFormat": "Old {variant}" });
  ok("one edited after the import is", (await listed(untouched)) === "Gloom");
  const before = await imported((actor) => actor.update({ "system.output.nameFormat": "Old {variant}" }));
  ok("so is one edited before the second book was imported", (await listed(before)) === "Gloom");

  const ranked = await imported((actor) => actor.update({ "system.axes": [...actor.system.axes, { key: "role", options: [] }], "system.output.nameFormat": "{variant}" }));
  ok("a family that holds roles says them in its names from the import on", getPath(ranked, "system.output.nameFormat") === "{variant} {role}");

  actorShelf.docs.clear();
  await cookbookImportIds(["ax2.murk", "mm.murk"]);
  const first = /** @type {{_id: string}} */ (await importedActor("mm.murk"));
  ok("a creature an adventure reprints is made once in one run", worldDocs.Actor.size === 1);
  worldDocs.Actor.clear();
  for (const copy of [{ ...first, _id: "0" }, first]) worldDocs.Actor.set(copy._id, copy);
  ok("a world that holds it twice links to the first made", /** @type {unknown[]} */ ((await importedActorsOfType("monster")).concat(await importedActor("mm.murk"))).every((a) => a === first));
  worldDocs.Actor.clear();

  /* --- a repair of what nobody edited changes nothing --------------------------------------- */
  stateForm("monster", "extras", (raw) => ({ variants: [], .../** @type {object} */ (raw) }));
  stateForm("ability", "extras", (raw) => ({ selections: [], .../** @type {object} */ (raw) }));
  sessions.set("mm", { doc: { numPages: 1, getPage: () => Promise.resolve(pageOne) } });
  await making(Item, { name: "Murkmage", type: "acks-extras.class", flags: {}, system: { key: "murkmage", casting: [{ key: "arcane", label: "Arcane", kind: "vancian", slots: [{ atLevel: 1, s1: 3 }], spellList: [] }] } });
  for (let n = 1; n < 40; n++) await making(Item, { name: `Hex ${"abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz"[n]}${n}`, type: "spell", system: { lvl: 1 }, flags: { [MODULE_ID]: { spell: { lists: [{ key: "arcane", level: 1 }] } } } });
  await making(Item, { name: "Grim Wart", type: "spell", system: { lvl: 2 }, flags: { [MODULE_ID]: { spell: { lists: [] } } } });
  await cookbookImportIds(["mm.hexer"]);
  await importing("ax2", "ax2.familyHexer");
  // The running table is not in hand, as after a reload: the import loads it before the young's speeds are read.
  let running = false;
  setReadMode("travel", "refuse");
  setTableSource({
    present: (doc, table) => doc === "travel" && (table ?? "runPaceProse") === "runPaceProse",
    decoded: () => running,
    ensure: (doc) => {
      running ||= doc === "travel";
      if (running) registerTable({ id: "travel", tables: { runPaceProse: { times: 3 } } });
      return Promise.resolve();
    },
  });
  const hexers = /** @type {Held & Family} */ (await importing("mm", "mm.familyHexer"));
  const young = /** @type {{key: string, flags: Record<string, {extras: {speeds: object[]}}>}[]} */ (getPath(hexers, "system.cells")).find(({ key }) => key === "lord|juvenile");
  ok("a family read before the running table loads waits for it, and gives its young both speeds", JSON.stringify(young?.flags[MODULE_ID]?.extras.speeds).includes('"combat":30,"run":90'));
  /** @typedef {{update: (patch: object) => Promise<unknown>, toObject: () => {items?: object[]}, getFlag: (scope: string, key: string) => {cite?: string}}} Held */
  const hexer = /** @type {Held} */ (await importedActor("mm.hexer"));
  await hexers.update({ img: "default.svg" });
  await hexer.update({ [`flags.${MODULE_ID}.extras.variants`]: [{ label: "Hexer in human form", uuid: "Actor.other" }] });
  sessions.set("rr", { doc: {} });
  await cookbookImportAbilities();
  const base = /** @type {Held} */ (onShelf("def.prof.gloom"));
  const picked = /** @type {Held} */ (await making(Item, { ...rankedCopies(/** @type {object} */ (base), { selection: "moss" })[0], _id: undefined }));
  const { system: written } = /** @type {{system: object}} */ (structuredClone(base.toObject()));
  await base.update({ "system.description": "<p>The library's words.</p>", "system.roll": "1d20" });
  await cookbookImportIds(["mm.delver"]);
  const delver = /** @type {Held} */ (await importedActor("mm.delver"));
  // As after a reload: nothing has asked for the library's items yet.
  const carriedWords = async () => {
    forgetImportedIndex();
    await refillMonster(delver, { whole: true, repair: mergedTally("take") });
    return /** @type {{system: {description: string, roll: string, rollTarget: number}}[]} */ (delver.toObject().items ?? []).map(({ system }) => [system.description, system.roll, system.rollTarget]);
  };
  assert.deepEqual(await carriedWords(), [["<p>The library's words.</p>", "1d20", 14]]);
  ok("a creature repaired after a reload keeps its proficiency's words and throw", true);
  Object.assign(base, { system: written });
  for (const docs of [actorShelf.docs, worldDocs.Actor]) docs.delete(/** @type {{_id: string}} */ (/** @type {unknown} */ (delver))._id);
  sessions.set("bta", { doc: {} });
  await importEquipment("def.equip.murkOld");
  const cloth = /** @type {Held} */ (await importEquipment("def.equip.murk"));
  ok("two books' one item cites the book it answers for", cloth.getFlag(MODULE_ID, "cookbook").cite === "rr 4" && cloth === (await importedItemFor("def.equip.murkOld")));
  // A repair imports the gear while the other book's trap still stands.
  await createDoc(Item, { name: "Snare", type: TRAP_ITEM_TYPE, system: {}, flags: { [MODULE_ID]: { cookbook: { id: "def.trap.snare", book: "bta" } } } });
  await importEquipment("def.equip.snare");
  const snares = ["def.equip.snare", "def.trap.snare"].map((id) => /** @type {{name?: string}|null} */ (onShelf(id))?.name);
  ok("gear and a trap two books name alike each keep the plain name", snares.join() === "Snare,Snare", snares.join());
  const now = () => [hexer, base, picked, cloth, hexers].map((doc) => doc.toObject());
  const asImported = now();
  for (const repair of [mergedTally("keep"), mergedTally("take")]) {
    await refillMonster(hexer, { whole: true, repair });
    await withRewrite({ held: new Map([["mm.familyHexer", /** @type {never} */ (/** @type {unknown} */ (hexers))]]), tally: repair, decision: "take" }, () => importing("mm", "mm.familyHexer"));
    await cookbookUpdateAbilities({ repair });
    await importEquipment("def.equip.murk", null, { repair });
  }
  assert.deepEqual(now(), asImported);
  ok("a repair of a creature, its drawn spells and form link, of an ability with its pick and of an item two books print writes nothing new", asImported[0]?.items?.length === 4 && variantsOf(hexers) === "Old,Lord");

  /* --- a family member an adventure names comes from the template, and a book's repair takes it up --- */
  const alone = { fromUuid: globalThis.fromUuid, Hooks: /** @type {unknown} */ (Reflect.get(globalThis, "Hooks")) };
  Object.assign(globalThis, { fromUuid: () => Promise.resolve(hexers), Hooks: { callAll: () => true, once: () => 0 } });
  /** @type {unknown} */
  const legacy = cookbookBookFile("ax2");
  const named = /** @type {{entries: Record<string, object>}} */ (legacy).entries;
  named["ax2.den"] = { kind: "kind.place", meta: { roster: ["mm.hexlord"] } };
  await makeNamedMembers("ax2");
  delete named["ax2.den"];
  const street = { "ax2.street": { brings: { r1: { who: [{ ref: "mm.hexlord" }], outcomes: [{ on: [0, 1], who: [{ ref: "mm.hexerOld" }] }] }, r2: { outcomes: [{ on: [2, 3], who: [] }] } } } };
  assert.deepEqual([...creaturesNamed("ax2", /** @type {never} */ (/** @type {unknown} */ (street)), {})], ["mm.hexlord", "mm.hexerOld"]);
  ok("a creature only an encounter table's row brings is named by its book", true);
  named["ax2.hexerOld"] = { kind: "kind.monsterLegacy", name: "Hexer, Old", meta: { revisedBy: "mm.hexer" } };
  const families = /** @type {{families: Record<string, object>}} */ (legacy).families;
  families["ax2.familyHexer"] = { members: [{ id: "ax2.hexerOld" }] };
  const labelled = [await memberLabelled("ax2", { name: { text: "Old hexers" }, stats: {} }), await creatureHeld("ax2.hexerOld")];
  ok("a room's label finds the family member it names, and a creature printed again later is that later one", labelled.every((one) => /** @type {{uuid?: string}|null} */ (one)?.uuid === /** @type {{uuid?: string}} */ (hexer).uuid) && (await memberLabelled("ax2", { name: { text: "Old crones" }, stats: {} })) === null);
  /* A row whose people hang on a second throw: each outcome of its table lists its own as the card reads them. */
  const tables = /** @type {{results: {text: string, range: number[]}[]}[]} */ ([]);
  Object.assign(globalThis, { CONST: { TABLE_RESULT_TYPES: { TEXT: "text" } }, RollTable: { create: (/** @type {typeof tables[number]} */ table) => Promise.resolve({ ...table, uuid: `RollTable.${tables.push(table)}` }) } });
  const lane = { r1: { die: [0, 3], outcomes: [{ on: [4, 5], who: [{ ref: "mm.hexlord" }] }] } };
  const from = { id: "ax2.lane", bookId: "ax2", cite: "AX2 1", name: "Lane", group: "Tables", tableOf: () => Promise.resolve(null) };
  /** @typedef {(key: string, data?: {who?: string}) => string} Format */
  const { i18n } = /** @type {{game: {i18n: {format: Format}}}} */ (/** @type {unknown} */ (globalThis)).game;
  const { format } = i18n;
  i18n.format = (key, data) => (data?.who ? `On the map: ${data.who}` : key);
  const under = await peopleUnder(/** @type {never} */ (/** @type {unknown} */ (lane)), new Map([["r1", "1d6 2 a lord"]]), from);
  ok("an outcome lists whom it brings", listedLinks(under.get("r1") ?? "")[0]?.uuid === "RollTable.1" && tables[0]?.results.filter(({ text: said }) => listedLinks(said).length === 1).length === 1, JSON.stringify([...under, tables]));
  i18n.format = format;
  delete named["ax2.hexerOld"];
  delete families["ax2.familyHexer"];
  forgetImportedIndex();
  const lord = /** @type {Held} */ (await importedActor("mm.hexlord"));
  const lordMade = lord.toObject();
  /** @type {unknown} */
  const mended = await cookbookReimportBook("mm");
  forgetImportedIndex();
  const lordAgain = /** @type {Held} */ (await importedActor("mm.hexlord"));
  ok("the repair makes the member a new document", Boolean(lordAgain) && lordAgain !== lord);
  // What it carries is made with it, under ids of its own.
  const carrying = (/** @type {{items?: object[]}} */ made) => ({ ...made, items: made.items?.map((item) => ({ ...item, _id: "" })) });
  assert.deepEqual(carrying(lordAgain.toObject()), carrying(lordMade));
  Object.assign(globalThis, alone);
  ok("a member made from its template is repaired with its book, and stands as its own import would make it", /** @type {{replaced: number}} */ (mended).replaced === 3, JSON.stringify(mended));

  /* --- a character's items made again keep the ids they had ---------------------------------- */
  const gear = (/** @type {string} */ sack, /** @type {string} */ rope, /** @type {string} */ effect) => [
    { _id: sack, name: "Sack", type: "item", effects: [{ _id: effect, name: "Heavy" }], flags: { [MODULE_ID]: { minted: true } } },
    { _id: rope, name: "Rope", type: "item", effects: [], flags: { [MODULE_ID]: { minted: true, containedIn: sack } } },
  ];
  const theirs = gear("sack000000000001", "rope000000000001", "heft000000000001");
  const lamp = { _id: "lamp000000000001", name: "Lamp", type: "item", flags: { [MODULE_ID]: { containedIn: "sack000000000001" } } };
  const person = /** @type {import("../../scripts/importer/earlier-ids.mjs").Owner & {items: Coll<string, Carried>}} */ (await making(Actor, { name: "Person", type: "character", items: [...theirs, lamp] }));
  /** @type {string[]} */
  const takenOff = [];
  const take = person.deleteEmbeddedDocuments.bind(person);
  person.deleteEmbeddedDocuments = (type, ids) => {
    takenOff.push(...ids, "|");
    return take(type, ids);
  };
  const restore = await setAsideMinted(person);
  ok("what the import granted is taken off and what a Judge gave stays", person.items.size === 1);
  await person.updateEmbeddedDocuments("Item", [{ _id: lamp._id, [`flags.${MODULE_ID}.containedIn`]: "" }]);
  await person.createEmbeddedDocuments("Item", gear("sack000000000002", "rope000000000002", "heft000000000002"));
  await restore();
  assert.deepEqual(new Set([...person.items].map((item) => item.toObject())), new Set([...theirs, lamp]));
  ok("what lies in a container is taken off ahead of it, so nothing is handed back to the character", takenOff.join() === "rope000000000001,|,sack000000000001,|,rope000000000002,|,sack000000000002,|");
  ok("what it grants again keeps its ids, its effects' and the container it lies in, and so does a Judge's item", person.items.size === 3);

  /* --- a ready-made character's lines and spells, whatever order the library came in ------------ */
  const calling = { type: "spell", flags: { [MODULE_ID]: { minted: true, spell: { effects: [{ type: "summon", ref: "mm.hexer" }] } } } };
  const caller = /** @type {{items: Coll<string, object>}} */ (await making(Actor, { name: "Caller", type: "character", items: [calling], flags: { [MODULE_ID]: { cookbook: { id: "mm.caller" } } } }));
  await nameSummonRows();
  ok("a character's own copy of a spell names the creature imported after it", JSON.stringify([...caller.items]).includes('"name":"Hexer"'));
  worldDocs.Actor.clear();
  Object.assign(globalThis, { Hooks: Object.fromEntries(["on", "once", "callAll"].map((name) => [name, () => null])) });
  const { typedGear } = await import("../../scripts/character-sheet/pdf/match.mjs");
  /** @type {(names: string[][], line: string, book?: string) => Promise<string>} */
  const answered = async (names, printed, book) => {
    shelf.docs.clear();
    for (const [name = "", id = ""] of names) await making(Item, { name, type: "item", system: {}, flags: { [MODULE_ID]: { cookbook: { id, cite: `${id.split(".", 1)[0]?.toUpperCase()} p.1` } } } });
    const { data } = /** @type {{data: {flags: Record<string, {cookbook?: {id: string}}>}}} */ (await typedGear(printed, { book }));
    return data.flags[MODULE_ID]?.cookbook?.id ?? "";
  };
  /** @type {typeof answered} */ const answers = async (names, ...rest) => `${await answered(names, ...rest)},${await answered(names.toReversed(), ...rest)}`;
  const wax = [["Lamp Wax", "ax2.wax"], ["Lamp Wax", "bta.wax"], ["Wax, Lamp (1 pint)", "rr.wax"]];
  ok("of two books' things of one name a line means its own book's, else the core book's", (await answers(wax, "Jar of Lamp Wax", "jj")) + (await answers(wax, "Jar of Lamp Wax", "ax2")) === "rr.wax,rr.waxax2.wax,ax2.wax");
  ok("of two names as long, a line means the one written first", (await answers([["Gloves", "rr.gloves"], ["Mantle", "rr.mantle"]], "Silk Mantle Gloves")) === "rr.mantle,rr.mantle");
  ok("a thing holding another is the thing that holds it", (await answers([["Satchel", "rr.satchel"], ["Mending Salves", "tt.salves"]], "Satchel with 2 Mending Salves")) === "rr.satchel,rr.satchel");
  ok("a counted line means the one thing it counts", (await answers([["Vial of Mending", "rr.vial"]], "Vials of Mending")) === "rr.vial,rr.vial");
  const { syncLoadoutEffect } = await import("../../scripts/equipment/effects.mjs");
  const effects = new Coll(["training", "acksExtLoadout00", "age"].map((id) => [id, { id, changes: [], getFlag: () => id === "acksExtLoadout00", update: () => Promise.resolve(), delete: () => Promise.resolve(effects.delete(id)) }]));
  Object.defineProperty(effects, "contents", { get: () => [...effects.values()] });
  const dressed = { isOwner: true, type: "character", items: [], effects, system: { scores: { dex: { mod: 1 } } }, createEmbeddedDocuments: (/** @type {string} */ _type, /** @type {{_id: string}[]} */ [made]) => Promise.resolve(effects.set(made?._id ?? "", { ...made, id: made?._id })) };
  await syncLoadoutEffect(/** @type {never} */ (dressed), { nonProficientUse: true, specializedStyles: new Set() }, { last: true });
  ok("an import and a repair end with it last", [...effects.keys()].join() === "training,age,acksExtLoadout00", [...effects.keys()].join());

  /* --- what a person made, beside the same import ----------------------------------------- */
  /** @typedef {{name: string, system: object, flags: Record<string, {extras: {effects: object[]}}>, update: (patch: object) => Promise<unknown>, toObject: () => object}} Ability */
  const options = structuredClone(before.system.axes[0]?.options);
  actorShelf.docs.clear();
  const homebrew = /** @type {Family} */ (await making(Actor, { name: "Gloom", type: "acks-extras.template", items: [], system: { axes: [{ key: "variant", options: options?.slice(0, 1) }] }, flags: {} }));
  ok("a hand-made template holding an imported variant is no family's to add to", (await importing("ax2", FIRST)) !== homebrew && variantsOf(homebrew) === "Red" && actorShelf.docs.size === 1);

  sessions.set("rr", { doc: {} });
  await cookbookImportAbilities();
  const [pageRow, addedRow] = [{ type: "bonus", target: "page" }, { type: "bonus", target: "mine" }];
  const library = /** @type {Ability} */ (/** @type {unknown[]} */ ([...shelf.docs]).find((d) => /** @type {Ability} */ (d).name === "Gloomcraft"));
  await library.update({ [`flags.${MODULE_ID}.extras.effects`]: [pageRow] });
  const typed = /** @type {Ability} */ (await making(Item, { name: "Gloomcraft", type: "ability", system: { description: "" }, flags: { [MODULE_ID]: { extras: { effects: [addedRow] } } } }));
  const carried = /** @type {Ability} */ (await making(Item, { ...library.toObject(), _id: undefined }));
  await carried.update({ [`flags.${MODULE_ID}.extras.effects`]: [{ ...pageRow, note: "" }, addedRow] });
  const [held, asks] = [JSON.stringify(typed), chooserShown.length];
  worldDocs.Item.clear();
  worldDocs.Actor.set("hero", { name: "Hero", type: "character", items: [typed, carried], getFlag, toObject: () => ({}) });
  for (const repair of [null, mergedTally("take")]) await cookbookUpdateAbilities({ repair });
  ok("a typed ability with effects and no description is asked about, and stands unanswered", chooserShown.length > asks && JSON.stringify(typed) === held);
  /** @type {(more: object) => Promise<boolean>} */
  const adopts = async (set) => {
    const own = /** @type {{getFlag: (scope: string, key: string) => unknown}} */ (await making(Item, { name: "Gloomcraft", type: "ability", flags: {}, system: {}, ...set }));
    worldDocs.Item.clear();
    worldDocs.Actor.set("hero", { name: "Hero", type: "character", items: [own], getFlag, toObject: () => ({}) });
    await cookbookUpdateAbilities();
    return Boolean(own.getFlag(MODULE_ID, "cookbook"));
  };
  for (const more of [{ effects: new Coll([["fx", {}]]) }, { system: { rollTarget: 11 } }, { img: "mine.webp" }, { flags: { [MODULE_ID]: { extras: { choice: { prompt: "Which?" } } } } }]) ok("a typed ability anyone set something on stays theirs", !(await adopts(more)), JSON.stringify(more));
  ok("one with a name and a filing alone is the book's", await adopts({ flags: { [MODULE_ID]: { extras: { category: "proficiency", selections: ["moss"] } } } }));
  const rows = JSON.stringify(carried.flags[MODULE_ID]?.extras.effects);
  ok("an effect added to a character's copy outlasts the book's own", rows === JSON.stringify([addedRow]), rows);

  await making(Actor, { name: "Hexer (leaders)", type: "acks-extras.template", items: [], system: { axes: [], cells: [] }, flags: { [MODULE_ID]: { cookbook: { id: "mm.hexer.leaders", leadersOf: "mm.hexer" } } } });
  forgetImportedIndex();
  answer = true;
  const beside = await cookbookReimportBook("mm");
  ok("a creature's leader template goes with it, and is not counted as left", beside.left === 0 && (await importedActorsOfType("acks-extras.template")).every((a) => !mine(a).cookbook?.leadersOf), JSON.stringify(beside));

  /* --- a language printed with an aside after its name ----------------------------------------- */
  /** @typedef {{_id: string, name: string, system: {languages: {granted: string[]}}, uuid: string, type: string, getFlag: (scope: string, key: string) => {id: string}}} Tongue */
  const runs = [[72, "Mirish"], [108, "(and so on)"], [72, "Fennish"], [108, "(and so on)"]].map(([x, str], i) => ({ x, str, y: 200 + 10 * Math.floor(i / 2), h: 9 }));
  // As the import has it: read by the book's own extraction, stored, and read back from the store.
  const stored = toDocsOf(/** @type {never} */ (codecFor("languages.tree")), extractIndentTree(/** @type {never} */ (runs), TABLE_EXTRACTIONS.languages.tables.tree));
  const table = decodeTable("languages.tree", structuredClone(stored).map(({ subKey, data }) => ({ subKey, doc: data })))?.table;
  const tongue = async (/** @type {string} */ name, /** @type {string} */ id) => /** @type {Tongue} */ (await making(Item, { name, type: "language", system: { description: "" }, flags: { [MODULE_ID]: { cookbook: { id: `def.language.${id}` } } } }));
  worldDocs.Actor.clear();
  const [mirish, twice, fennish] = [await tongue("Mirish(and so on)", "mirishandSoOn"), await tongue("Fennish(and so on)", "fennishandSoOn"), await tongue("Fennish", "fennish")];
  const folk = /** @type {Tongue} */ (await making(Item, { name: "Marshfolk", type: "acks-extras.race", system: { languages: { granted: [`uuid:${twice.uuid}`, "Mirish(and so on)"] } }, flags: { [MODULE_ID]: { cookbook: { id: "def.race.marsh" } } } }));
  const speaker = /** @type {{items: Coll<string, Tongue>}} */ (await making(Actor, { name: "Speaker", type: "character", flags: {}, items: [mirish, twice, fennish].map((doc, i) => ({ .../** @type {{toObject: () => object}} */ (/** @type {unknown} */ (doc)).toObject(), _id: `tongue000000000${i}` })) }));
  for (let run = 0; run < 2; run++) await applyLanguageImport(/** @type {never} */ (table));
  forgetImportedIndex();
  const spoken = /** @type {Tongue[]} */ (/** @type {unknown} */ ([...worldDocs.Item.values()])).filter(({ type }) => type === "language");
  ok("each language is held once, under its own name and id", spoken.map((doc) => `${doc.name} ${doc.getFlag(MODULE_ID, "cookbook").id}`).join() === "Mirish def.language.mirish,Fennish def.language.fennish", JSON.stringify(spoken));
  ok("who speaks one keeps it, on the item they had", [...speaker.items].map(({ _id, name }) => `${_id} ${name}`).join() === "tongue0000000000 Mirish,tongue0000000002 Fennish", JSON.stringify([...speaker.items]));
  ok("a people that speaks one speaks the one that stays, by its present name", folk.system.languages.granted.join() === `uuid:${fennish.uuid},Mirish`, folk.system.languages.granted.join());
}

/* --- an item that is a plain weapon with something added, and a book of spells -------------- */
{
  const text = "This pike +4 does 3d4, or 3d6 in two hands. It weighs 2 st. 1. hush, glow 3. roar";
  const at = (/** @type {string} */ words, from = 0) => [text.indexOf(words, from), text.indexOf(words, from) + words.length];
  const node = { ok: true, book: BOOK, page: 7, fields: { description: [{ text }] } };
  const arm = { ...itemEntry(1), meta: { category: "weapons", base: "def.weapon.pike" }, statedFigures: { plus: at("4"), weight: { at: at("2 st").map((n, i) => n - 3 * i), unit: at("st.").map((n, i) => n - i) } } };
  /** @typedef {{system: {weight6: number, size: string, bonus: {attack: number, damage: number}, damage: Record<"base"|"alternate", {formula: string}>}}} Arm */
  const make = async (/** @type {string} */ id, /** @type {object} */ entry) => /** @type {Arm} */ (await createDoc(Item, adventureItemData(BOOK, id, entry, node)));
  const early = await make("zz.pike", arm);
  ok("its bonus counts for the attack and the damage, its weight is the page's", early.system.bonus.attack === 4 && early.system.bonus.damage === 4 && early.system.weight6 === 12, JSON.stringify(early.system));
  await outfitItem(early, arm, BOOK);
  ok("with its plain kind not imported it shows no die, not the system's own", early.system.damage.base.formula === "", JSON.stringify(early.system));
  await createDoc(Item, { name: "Pike", type: "weapon", system: { damage: { base: { formula: "1d11" } }, size: "large", weight6: 5 }, flags: { [MODULE_ID]: { cookbook: { id: "def.weapon.pike" } } } });
  await outfitItem(early, arm, BOOK);
  ok("once that is imported it takes the die and the size, and keeps the page's weight", early.system.damage.base.formula === "1d11" && early.system.size === "large" && early.system.weight6 === 12, JSON.stringify(early.system));
  early.system.damage.base.formula = "1d5";
  await outfitItem(early, arm, BOOK);
  ok("a die a Judge changed since stays", early.system.damage.base.formula === "1d5");
  const own = { ...arm, statedFigures: { damage: at("3d4"), alternate: at("3d6") } };
  const second = await make("zz.pike2", own);
  await outfitItem(second, own, BOOK);
  ok("dice the page states stand over the plain kind's", second.system.damage.base.formula === "3d4" && second.system.damage.alternate.formula === "3d6" && second.system.size === "large", JSON.stringify(second.system));

  await createDoc(Item, { name: "Hush", type: "spell", system: { lvl: 1 }, flags: { [MODULE_ID]: { cookbook: { id: "def.spell.hush" } } } });
  const tome = { ...itemEntry(2), meta: { slot: "none" }, spells: [{ level: at("1", 50), names: [at("hush"), at("glow")] }, { level: at("3", 70), names: [at("roar")] }] };
  const book = await make("zz.tome", tome);
  await outfitItem(book, tome, BOOK);
  /** @type {unknown} */
  const flags = mine(book);
  const { spells } = /** @type {{spellbook: {spells: {name: string, lvl: number, uuid?: string}[]}}} */ (flags).spellbook;
  ok("a spell book holds each spell at its level", spells.map((s) => `${s.name} ${s.lvl}`).join() === "hush 1,glow 1,roar 3", JSON.stringify(spells));
  ok("a spell the world holds is linked, one it does not is left as printed", Boolean(spells[0]?.uuid) && !spells[1]?.uuid);
}

/* --- what a room holds: a repair writes over the items it made, and the copies older repairs left can go --- */
{
  /** @typedef {{create: (data: object, opts?: object) => Promise<unknown>}} Maker */
  /** @typedef {{id: string, uuid: string, name: string, pack: string|null, system: {trigger?: string}, flags: Record<string, {things?: {ref: string}[]}>, toObject: () => object}} PlaceDoc */
  const world = /** @type {{game: {settings: object}, Actor: Maker, Item: Maker}} */ (/** @type {unknown} */ (globalThis));
  Object.assign(world.game.settings, { storage: new Map() });
  // The suite's earlier documents stand for no more than their figures; none names a copy.
  for (const docs of [shelf.docs, actorShelf.docs, worldDocs.Item, worldDocs.Actor]) docs.clear();
  Object.assign(globalThis, { fromUuid: () => Promise.resolve(null) });
  const text = "A pit gapes here. Save or fall for 2d9 damage.";
  const row = { cite: "ZZ 8", things: [{ kind: "trap", name: [2, 5], trap: { text: [18, 46], damage: [35, 38] } }] };
  const book = /** @type {{entries: Record<string, object>}} */ (/** @type {unknown} */ (cookbookBookFile(BOOK)));
  book.entries["zz.p8"] = row;
  const node = { page: 8, fields: { description: [{ text }] } };
  const make = (/** @type {Maker} */ cls, /** @type {object} */ of, /** @type {string} */ pack) => /** @type {Promise<PlaceDoc>} */ (cls.create(of, { pack }));
  const place = await make(world.Actor, { name: "Room", type: "acks-extras.location", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "zz.p8", book: BOOK } } } }, ACTOR_PACK);
  const goods = () => /** @type {PlaceDoc[]} */ (shelf.docs.filter((d) => d.flags?.[MODULE_ID]?.templatePart?.kind === "placeGood"));
  const ref = (/** @type {PlaceDoc} */ of) => of.flags[MODULE_ID]?.things?.[0]?.ref;
  const fill = () => fillThings(place, BOOK, "zz.p8", { tally: { things: 0 }, nodeAt: () => Promise.resolve(null) }, { node });
  await fill();
  const first = /** @type {PlaceDoc} */ (goods()[0]);
  ok("a room's trap is made once, and the room names it", goods().length === 1 && ref(place) === first.uuid, JSON.stringify(place.flags));
  forgetImportedIndex();
  const key = await importedKey("zz.p8-t0");
  ok("a lock finds the item a room made, after the import too", key?.uuid === first.uuid && (await importedKey("zz.p8-t9")) === null, JSON.stringify(key));
  for (let i = 0; i < 2; i++) {
    first.system.trigger = "stale";
    forgetImportedIndex();
    await withRewrite({ held: new Map([["zz.p8", /** @type {never} */ (place)]]), tally: repairTally({ force: true }) }, fill);
  }
  ok("two repairs write over it and make no other", goods().length === 1 && ref(place) === first.uuid && first.system.trigger === "", JSON.stringify([goods().length, first.system.trigger]));

  /* A room whose potion was its own item, and is now the listed one: the find after it is still the same item. */
  const printed = "Zub Draught, Red Cup";
  const holds = (/** @type {object} */ more) => ({ cite: "ZZ 9", things: [{ kind: "fixture", holds: [{ good: [0, 11], magic: true, ...more }, { good: [13, 20], magic: true }] }] });
  const hall = await make(world.Actor, { name: "Hall", type: "acks-extras.location", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "zz.p9", book: BOOK } } } }, ACTOR_PACK);
  const stock = async (/** @type {object} */ more) => {
    book.entries["zz.p9"] = holds(more);
    forgetImportedIndex();
    await withRewrite({ held: new Map([["zz.p9", /** @type {never} */ (hall)]]), tally: repairTally({ force: true }) }, () => fillThings(hall, BOOK, "zz.p9", { tally: { things: 0 }, nodeAt: () => Promise.resolve(null) }, { node: { page: 9, fields: { description: [{ text: printed }] } } }));
  };
  await stock({});
  const cup = goods().find(({ name }) => name === "Red Cup");
  const listedPotion = await make(world.Item, { name: "Potion of Zub", type: "item", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "def.magicrow.potion-zub" } } } }, ITEM_PACK);
  await stock({ item: "def.magicrow.potion-zub" });
  const kept = JSON.stringify(hall.flags);
  ok("a potion a room held as its own becomes the listed one, and the find after it stays the item it was", kept.includes(listedPotion.uuid) && kept.includes(String(cup?.uuid)) && goods().filter(({ name }) => name === "Red Cup").length === 1, kept);

  /* A door names a room's key by the number the page gives it: a find the library answers for still counts, and a repair keeps no older number. */
  await make(world.Item, { name: "Mug", type: "item", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "zz.mug" } } } }, ITEM_PACK);
  const cellar = await make(world.Actor, { name: "Cellar", type: "acks-extras.location", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "zz.p10", book: BOOK } } } }, ACTOR_PACK);
  book.entries["zz.p10"] = { cite: "ZZ 10", things: [{ kind: "floor", holds: [{ good: [0, 3], item: "zz.mug" }, { good: [5, 12], magic: true }] }], keys: [{ at: [14, 21], held: ["zz.p10-o0"] }] };
  for (const older of ["", "zz.p10-t1", "zz.p10-t2"]) {
    for (const made of goods().filter(({ name }) => name === "Tin Key")) shelf.docs.delete(made.id);
    if (older) keepGood("zz.p10", "Tin Key", older);
    forgetImportedIndex();
    await withRewrite({ held: new Map([["zz.p10", /** @type {never} */ (cellar)]]), tally: repairTally({ force: true }) }, () => fillThings(cellar, BOOK, "zz.p10", { tally: { things: 0 }, nodeAt: () => Promise.resolve(null) }, { node: { page: 10, fields: { description: [{ text: "Mug, Red Jug, Tin Key" }] } } }));
    forgetImportedIndex();
    ok(`a key keeps the number the page gives it${older && `, not the ${older} it stood under`}`, (await importedKey("zz.p10-t2"))?.name === "Tin Key", JSON.stringify(goods().map(({ flags }) => flags)));
    restoreKept({ ids: [], goods: [] });
  }

  /* A magic arm is built from the library's plain one, which older imports wrote down as its source: a repair takes that one too, and two in a row make nothing beside it. */
  const pike = await make(world.Item, { name: "Pike", type: "weapon", system: {}, inCompendium: true, flags: { [MODULE_ID]: { cookbook: { id: "def.weapon.pike" } } } }, ITEM_PACK);
  // Core's own way out of a compendium names the source on the copy.
  Object.assign(worldDocs.Item, { fromCompendium: (/** @type {PlaceDoc} */ of) => ({ ...of.toObject(), _stats: { compendiumSource: of.uuid } }) });
  const armory = await make(world.Actor, { name: "Armory", type: "acks-extras.location", system: {}, flags: { [MODULE_ID]: { cookbook: { id: "zz.p11", book: BOOK } } } }, ACTOR_PACK);
  book.entries["zz.p11"] = { cite: "ZZ 11", things: [{ kind: "floor", holds: [{ good: [0, 7], gear: true, magic: true }] }, { kind: "trap", name: [9, 14], trap: { text: [9, 14] } }] };
  const arms = () => /** @type {(PlaceDoc & {_stats?: {compendiumSource?: string}})[]} */ (goods().filter(({ name }) => name === "Pike +1"));
  const arm = () => fillThings(armory, BOOK, "zz.p11", { tally: { things: 0 }, nodeAt: () => Promise.resolve(null) }, { node: { page: 11, fields: { description: [{ text: "Pike +1. Snare" }] } } });
  await arm();
  const armId = arms()[0]?.id;
  ok("a magic arm names no source", arms().length === 1 && !arms()[0]?._stats?.compendiumSource, JSON.stringify(arms()[0]?._stats));
  // An older one stands under the number the trap has today.
  const snares = () => goods().filter(({ name }) => name === "Snare").map(({ id }) => id).join();
  const snareId = snares();
  shelf.docs.delete(snareId);
  Object.assign(await make(world.Item, { name: "Pike +1", type: "weapon", system: {}, _id: snareId, flags: { [MODULE_ID]: { cookbook: { id: "zz.p11-t1", book: BOOK }, templatePart: { kind: "placeGood", key: "zz.p11-t1", name: "Pike +1" } } } }, ITEM_PACK), { _stats: { compendiumSource: pike.uuid } });
  for (let i = 0; i < 2; i++) {
    for (const { id, name } of await importedDocs("Item")) if (name === "Pike +1") shelf.docs.delete(String(id));
    ok("a repair clears it whatever source it names", arms().length === 0, JSON.stringify(arms()));
    Object.assign(armory.flags[MODULE_ID] ?? {}, { things: undefined });
    forgetImportedIndex();
    await arm();
    ok("and makes one again under the same id", arms().map(({ id }) => id).join() === armId, JSON.stringify(arms().map(({ id }) => id)));
    ok("and the room's trap once, under its own", snares() === snareId, snares());
  }
  for (const made of shelf.docs.filter((doc) => doc !== /** @type {unknown} */ (first))) shelf.docs.delete(String(made._id));

  const copy = (/** @type {object} */ more) => make(world.Item, { ...first.toObject(), _id: undefined, ...more }, ITEM_PACK);
  const [spare, edited] = [await copy({}), await copy({ name: first.name, img: "mine.webp", _stats: { createdTime: 1, modifiedTime: 9 } })];
  const dragged = await make(world.Actor, { name: "Room", system: {}, flags: { [MODULE_ID]: { things: [{ ref: spare.uuid }] } } }, "");
  /** @type {Map<string, () => void>} */
  const heard = new Map();
  Object.assign(globalThis, { CONST: { ALL_DOCUMENT_TYPES: ["Actor", "Item"] }, Hooks: { on: (/** @type {string} */ name, /** @type {() => void} */ fn) => heard.set(name, fn) } });
  const spares = await findSpares();
  const { copies } = spares;
  const again = await findSpares();
  heard.get("updateItem")?.();
  ok("a second scan is the first one's answer, until a document changes", again === spares && (await findSpares()) !== spares);
  ok("of three, the one the book's room names stays, and an edited one is kept with why", JSON.stringify(copies.map(({ spare: { uuid }, keeper, row: { reasons } }) => [uuid, keeper.uuid, reasons?.[0]?.code])) === JSON.stringify([[spare.uuid, first.uuid, undefined], [edited.uuid, first.uuid, "editedCopy"]]), JSON.stringify(copies.map(({ row: one }) => one)));
  const { removed } = await removeCopies(copies.filter(({ row: { reasons } }) => !reasons));
  ok("the spare goes, and the room that named it names the one that stays", removed.join() === spare.uuid && ref(dragged) === first.uuid && goods().length === 2, JSON.stringify([removed, ref(dragged), goods().length]));

  const sheet = (/** @type {number} */ n, /** @type {object} */ more = {}) => make(world.Actor, { name: `Lurker ${n}`, type: "monster", system: {}, flags: { [MODULE_ID]: { cookbook: { id: `zz.p8-o${n}`, book: BOOK } } }, _stats: { createdTime: 50_000, modifiedTime: 50_002 }, ...more }, ACTOR_PACK);
  const [left, listed, mapped] = [await sheet(1), await sheet(2), await sheet(3)];
  // Its import writes a sheet once more as it makes it; a person's change comes later, and a sheet dragged here is a person's.
  const theirs = await Promise.all([
    { createdTime: 50_000, modifiedTime: 53_000 }, { createdTime: 50_000, modifiedTime: 50_000, exportSource: { uuid: "Actor.mine" } }, {},
  ].map((_stats, i) => sheet(i + 4, { _stats })));
  await make(world.Actor, { name: "Room", system: { roster: [{ uuid: listed.uuid }] } }, "");
  // The book's Adventure carries every sheet, and a map of it stands one on a token.
  const stoodUp = [left, mapped].map(({ uuid }, i) => ({ _id: `carried00000000${i}`, _stats: { compendiumSource: uuid } }));
  const adventure = { _id: "adventure0000001", id: "adventure0000001", uuid: "Compendium.world.adv.Adventure.adventure0000001", name: "Book", documentName: "Adventure", toObject: () => ({ actors: stoodUp, scenes: [{ _id: "map0000000000001", tokens: [{ actorId: "carried000000001" }] }] }) };
  const adventures = new MockPack("world.acks-cookbook--adventure", "Adventure", libraryPackLabel("Adventure", "Judge"));
  packs.set(adventures.collection, adventures);
  adventures.docs.set(adventure._id, /** @type {never} */ (adventure));
  heard.get("createActor")?.();
  const { sheets } = await findSpares();
  ok("a sheet no place, map or list names is a spare one though its import wrote it twice, and one a person changed or brought is kept with why", JSON.stringify(sheets.map(({ row: { uuid, reasons } }) => [uuid, reasons?.[0]?.code])) === JSON.stringify([[left.uuid, undefined], ...theirs.map(({ uuid }) => [uuid, "changedSheet"])]), JSON.stringify(sheets.map(({ row: one }) => one)));
  const cleared = await removeSheets(sheets.filter(({ row: { reasons } }) => !reasons));
  ok("the spare sheet goes and no other", cleared.removed.join() === left.uuid && theirs.every(({ id }) => actorShelf.docs.has(id)) && actorShelf.docs.has(listed.id), JSON.stringify(cleared));

  // A rebuilt Adventure carries a creature under the id of the world's own copy, dragged in or put there by an import.
  const theirsAndOurs = await Promise.all([{}, { worldCopy: true }].map((mark, i) => make(world.Actor, { ...mapped.toObject(), _id: `inworld00000000${i}`, flags: { [MODULE_ID]: { cookbook: { id: `zz.p8-o${i + 20}`, book: BOOK }, ...mark } }, _stats: { compendiumSource: mapped.uuid } }, "")));
  Object.assign(adventure, { flags: { [MODULE_ID]: { cookbook: { kind: "kind.bookAdventure", book: BOOK } } }, actors: theirsAndOurs.map((doc) => ({ ...doc, toObject: () => doc.toObject() })) });
  Object.assign(world.game, { user: { isGM: true }, users: [], combats: [], folders: new Coll(), collections: new Coll(Object.entries({ Actor: new Coll(theirsAndOurs.map((doc) => [doc.id, doc])) })) });
  Object.assign(REGISTRY, { [BOOK]: { judge: true } });
  const { remove, keep } = await clearUnused();
  const said = (/** @type {{uuid: string, reasons?: {code: string}[]}[]} */ rows) => rows.filter(({ uuid }) => theirsAndOurs.some((doc) => doc.uuid === uuid)).map(({ uuid, reasons }) => `${uuid} ${reasons?.[0]?.code ?? ""}`).join();
  ok("a creature a person brought from the shelf stays, and the one an import put in the world may go", said(remove) === `${theirsAndOurs[1]?.uuid} ` && said(keep) === `${theirsAndOurs[0]?.uuid} broughtIn`, JSON.stringify([remove, keep]));
}

for (const name of ["foundry", "Folder", "Item", "Actor", "ui", "game"]) Reflect.deleteProperty(globalThis, name);
delete BOOKS[BOOK];
Reflect.deleteProperty(REGISTRY, BOOK);
console.log(`test-adventure-item-repair: ${pass} checks passed.`);
