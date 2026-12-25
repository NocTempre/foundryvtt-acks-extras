/**
 * An item a book introduces is repaired in place.
 *
 * The items step (`cookbookImportAdventureItems`) passes a held item as
 * already present and, given a repair tally, writes the fresh build over it
 * under `REPAIR.adventureItem`: the slot, the magic mark and the cost return,
 * the quantity a Judge set and a description a Judge wrote stay. The book
 * repair (`cookbookReimportBook`) reaches the same run for the book's own
 * items, holds the Judge's description as an edit, and writes it over only on
 * a second pass that takes it.
 *
 * The book here is invented, two items with nothing to execute, so an open
 * book executes without a page being read; the builder is exercised apart on
 * an invented paragraph. The world is the bookless suite's shape with the two
 * halves a repair needs: `toObject` and an update that merges and deletes.
 */
import { noticeWord } from "../lang-mock.mjs";
import assert from "node:assert";
import { MODULE_ID } from "../../scripts/importer/constants.mjs";
import { libraryPackLabel } from "../../scripts/lib/library.mjs";
import { bookText } from "../../scripts/importer/prose.mjs";
import { setAsideMinted } from "../../scripts/importer/earlier-ids.mjs";
import { REPAIR, mergedTally, refreshPlan, repairTally, repairCounts } from "../../scripts/importer/refresh.mjs";
import {
  initCookbook, loadCookbook, cookbookImportAbilities, cookbookImportIds, cookbookUpdateAbilities, withRewrite, isRewriting,
  wasRewritten, createDoc, adventureItemData, cookbookImportAdventureItems, cookbookReimportBook, importedItemFor, forgetImportedIndex,
} from "../../scripts/importer/importing.mjs";
import { BOOKS } from "../../scripts/importer/books.mjs";
import { importEquipment } from "../../scripts/importer/importing/equipment.mjs";
import { importFamily, refillMonster } from "../../scripts/importer/importing/monster.mjs";
import { nameSummonRows } from "../../scripts/importer/importing/variations.mjs";
import { importedActor, importedActorsOfType, isDeferral } from "../../scripts/importer/importing/target.mjs";
import { Coll } from "./coll-mock.mjs";
import { applyUpdate, Deletion } from "./update-mock.mjs";
import { getFlag, id16, MockFolder, MockPack, noticesTo } from "./world-mock.mjs";
import { stateForm } from "../../scripts/lib/stored-form.mjs";
import { getPath } from "../../scripts/lib/dotted-path.mjs";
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
    const _id = String(data._id ?? id16("it"));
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

  static async deleteDocuments(ids, { pack } = {}) {
    const target = pack ? packs.get(pack).docs : game.items;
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
globalThis.game = {
  user: { isGM: true },
  i18n: { localize: (k) => k, format: (/** @type {string} */ k, /** @type {Record<string, unknown>} */ d) => noticeWord(k, d, (key, data) => `${key}|${JSON.stringify(data)}`) },
  settings: { get: () => undefined },
  items: worldDocs.Item,
  actors: worldDocs.Actor,
  folders: new Coll(),
  collections: new Map(Object.entries(worldDocs)),
  packs,
};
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
const asked = [];
const chooserShown = [];
globalThis.foundry = {
  data: { operators: { ForcedDeletion: Deletion } },
  utils: {
    fetchJsonWithTimeout: async (url) => fetched(url),
    getDocumentClass: () => MockItem,
    escapeHTML: (x) => x,
    deepClone: (x) => structuredClone(x),
    getProperty: getPath,
    mergeObject: (a, b) => ({ ...structuredClone(a), ...structuredClone(b) }),
    setProperty: (obj, path, value) => applyUpdate(obj, { [path]: value }),
  },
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
Object.assign(/** @type {{entries: object}} */ (FAMILY_BOOKS["mm"]).entries, { "mm.murk": murk("kind.monster"), "mm.hexer": caster, "mm.hexlord": { ...caster, name: "Hexlord" } });
Object.assign(/** @type {{entries: object}} */ (FAMILY_BOOKS["ax2"]).entries, { "ax2.hexer": murk("kind.monsterLegacy", { revisedBy: "mm.hexer" }) });
// The later book names one of its two casters otherwise than the reprint did, and prints it second.
for (const [book, members] of Object.entries({ ax2: [["hexer", "Old"]], mm: [["hexlord", "Lord"], ["hexer", "Greater"]] })) {
  Object.assign(/** @type {{families: object}} */ (FAMILY_BOOKS[book]).families, { [`${book}.familyHexer`]: { name: "Hexers", nameFormat: "{variant}", cite: `${book} 1`, pages: [1], members: members.map(([id, variant]) => ({ id: `${book}.${id}`, variant })) } });
}
/** The one page a creature's entry is read from: a figure and a sentence, neither of them a book's. */
const pageOne = {
  getViewport: () => ({ width: 612, height: 792 }),
  getTextContent: () => Promise.resolve({ items: [["1", 110], ["It casts spells as a 2nd-level Murkmage. It uses grims wart (as the spell) thrice per day.", 210]].map(([str, y]) => ({ str, transform: [1, 0, 0, 1, 72, 792 - Number(y)], width: 90, height: 9, fontName: "F1" })) }),
  getOperatorList: () => Promise.resolve({ fnArray: [], argsArray: [] }),
};
function fetched(url) {
  const name = String(url).split("/").pop().replace(/\.json$/, "");
  if (name === "registers") return {};
  if (name === "index") return { books: [BOOK, ...Object.keys(FAMILY_BOOKS)], content: ["proficiencies", "equipment"] };
  if (name === "proficiencies") return { schema: SCHEMA, entries: { "def.prof.gloom": { kind: "kind.proficiency", name: "Gloomcraft", cite: "RR 2", pages: [2], book: "rr", meta: { category: "proficiency" }, fields: {} } } };
  if (name === "equipment") return { schema: SCHEMA, entries: Object.fromEntries([["bta", "Old"], ["rr", ""]].map(([book, tag]) => [`def.equip.murk${tag}`, { kind: "kind.equipment", name: "Murkcloth", cite: `${book} 4`, pages: [4], book, meta: { category: "equipment", group: "tack" }, fields: {} }])) };
  if (FAMILY_BOOKS[name]) return structuredClone(FAMILY_BOOKS[name]);
  if (name === BOOK) return structuredClone(BOOK_FILE);
  throw new Error(`404 ${url}`);
}

const sessions = new Map();
initCookbook({ sessionDocs: sessions });
ok("the invented book loads", await loadCookbook());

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
  const one = onShelf(ID1);
  const two = onShelf(ID2);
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

  /* --- the book repair reaches the book's own items ------------------------------------- */
  // The smith's note from above still stands on the second: the repair holds it as an edit.
  await one.update({ "system.cost": 99 });
  // A repair passes over a book the module does not offer; the invented book is offered for these checks.
  BOOKS[BOOK] = { label: "Invented" };
  confirms = 0;
  const byBook = await cookbookReimportBook(BOOK);
  ok("the book repair asks once and runs the items step", confirms === 1 && Boolean(byBook?.refill?.cookbookImportAdventureItems), JSON.stringify(byBook));
  ok("it replaced both items, refused none and held the one edit", byBook.mode === "repair" && byBook.replaced === 2 && byBook.refused === 0 && byBook.held === 1, JSON.stringify(byBook));
  ok("with no caller's choice, the Judge is asked about the edit once, and closing it keeps the edit",
    chooserShown.length === 1 && chooserShown[0].content.includes("<code>system.description</code>") && byBook.taken === 0, `${chooserShown.length}`);
  ok("and the price is the build's again", one.system.cost === 0 && two.system.cost === 0);

  /* --- the merged repair: an edit is held, and written only where it is taken ---------- */
  // The same world, then: a hand-made item beside them, a Judge's note on the
  // second, a price, a quantity and a slot on the first.
  const handMade = await Item.create(
    { name: "Item 1", type: "item", system: { description: "<p>Made at the table.</p>", cost: 5 }, flags: {} },
    { pack: ITEM_PACK },
  );
  await one.update({ "system.cost": 99, "system.quantity": 3, [`flags.${MODULE_ID}.gear`]: { slots: ["belt"] } });
  await two.update({ "system.cost": 7 });
  forgetImportedIndex();
  const snapshot = () => JSON.stringify([one.toObject(), two.toObject(), handMade.toObject()]);

  // Cancel: the confirm answers false, and not one document is written.
  answer = false;
  confirms = 0;
  asked.length = 0;
  const before = snapshot();
  let chosen = 0;
  const cancelled = await cookbookReimportBook(BOOK, { choose: async () => (chosen++, "take") });
  ok("a cancelled repair resolves null and asks nothing about edits", cancelled === null && chosen === 0, JSON.stringify(cancelled));
  ok("it asked exactly once, under the repair title", confirms === 1 && asked[0].window.title === "ACKS-IMPORTER.ui.repairMergedTitle", JSON.stringify(asked[0]?.window));
  ok("and wrote nothing to any document", snapshot() === before);
  answer = true;

  // Keep every edit: one pass, the note held and listed.
  confirms = 0;
  asked.length = 0;
  let offered = null;
  const kept = await cookbookReimportBook(BOOK, { choose: async (edits) => ((offered = edits), "keep") });
  ok("the confirm names the repair text and counts the two documents it will write", /repairMergedConfirmBook\|.*"n":2/.test(asked[0].content), asked[0]?.content);
  ok("and closes on what it keeps", asked[0].content.includes("ACKS-IMPORTER.ui.repairMergedKeeps"));
  ok("the Judge is offered the one edit, the second's description, with its page", offered?.length === 1 && offered[0].uuid === two.uuid && offered[0].path === "system.description"
  && /Kept by the smith/.test(offered[0].current) && !/Kept by the smith/.test(offered[0].page), JSON.stringify(offered));
  ok("keeping it runs no second pass", confirms === 1 && !("second" in kept) && kept.taken === 0 && kept.held === 1, JSON.stringify(kept));
  ok("the note stands", /Kept by the smith/.test(two.system.description));
  ok("and the price is the build's", one.system.cost === 0 && two.system.cost === 0);
  ok("a kept skip: the quantity is still the Judge's", one.system.quantity === 3);
  ok("a kept skip: a slot the page gave none stays", mine(one).gear?.slots?.join() === "belt");
  ok("a kept skip: an item made by hand is not touched", handMade.name === "Item 1" && handMade.system.cost === 5 && /Made at the table/.test(handMade.system.description) && !mine(handMade).cookbook);
  ok("the notice is the merged one", lastNotice().includes("repairMergedDone"), lastNotice());

  // Take it: a second pass under the decision writes the page's text, with no second confirm.
  await one.update({ "system.cost": 99 });
  confirms = 0;
  const taken = await cookbookReimportBook(BOOK, { choose: async (edits) => ({ take: new Set([edits[0].key]) }) });
  ok("taking it runs a second pass and asks no second confirm", confirms === 1 && "second" in taken, JSON.stringify(taken));
  ok("which writes the page's description over the note", !/Kept by the smith/.test(two.system.description) && two.system.description.includes(`data-acks-entry="${ID2}"`));
  ok("the merged counts: both written once, one edit taken, none held", taken.replaced === 2 && taken.taken === 1 && taken.held === 0 && taken.edits.length === 0, JSON.stringify(taken));
  ok("the price is the build's from the first pass", one.system.cost === 0);

  // A decision given by the caller answers before anything is asked: one pass.
  await two.update({ "system.description": `${two.system.description}<p>Kept by the smith.</p>` });
  chosen = 0;
  const told = await cookbookReimportBook(BOOK, { decision: "take", choose: async () => (chosen++, "keep") });
  ok("a caller's decision is not asked again and writes in one pass", chosen === 0 && !("second" in told) && told.held === 0 && !/Kept by the smith/.test(two.system.description), JSON.stringify(told));

  // The same run without a confirm answer of yes is the ordinary repair: the
  // force flag lives on the tally, not on the process.
  await two.update({ "system.description": `${two.system.description}<p>Kept by the smith.</p>` });
  const tallyOnly = repairTally();
  await cookbookImportAdventureItems({ books: [BOOK], repair: tallyOnly });
  ok("a tally made without force keeps the note", /Kept by the smith/.test(two.system.description) && tallyOnly.keptProse === 1);
  const forcedTally = repairTally({ force: true });
  await cookbookImportAdventureItems({ books: [BOOK], repair: forcedTally });
  ok("a tally made with force replaces it, counting nothing as kept", !/Kept by the smith/.test(two.system.description) && forcedTally.keptProse === 0 && forcedTally.replaced === 2, JSON.stringify(repairCounts(forcedTally)));

  ok("the shelf holds the two documents and the one made by hand, and no more", shelf.docs.size === 3 && (await importedItemFor(ID1)) === one, String(shelf.docs.size));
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
  const hexers = /** @type {Held & Family} */ (await importing("mm", "mm.familyHexer"));
  /** @typedef {{update: (patch: object) => Promise<unknown>, toObject: () => {items?: object[]}, getFlag: (scope: string, key: string) => {cite?: string}}} Held */
  const hexer = /** @type {Held} */ (await importedActor("mm.hexer"));
  await hexers.update({ img: "default.svg" });
  await hexer.update({ [`flags.${MODULE_ID}.extras.variants`]: [{ label: "Hexer in human form", uuid: "Actor.other" }] });
  sessions.set("rr", { doc: {} });
  await cookbookImportAbilities();
  const base = /** @type {Held} */ (onShelf("def.prof.gloom"));
  const picked = /** @type {Held} */ (await making(Item, { ...rankedCopies(/** @type {object} */ (base), { selection: "moss" })[0], _id: undefined }));
  sessions.set("bta", { doc: {} });
  await importEquipment("def.equip.murkOld");
  const cloth = /** @type {Held} */ (await importEquipment("def.equip.murk"));
  ok("two books' one item cites the book it answers for", cloth.getFlag(MODULE_ID, "cookbook").cite === "rr 4" && cloth === (await importedItemFor("def.equip.murkOld")));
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
  worldDocs.Actor.set("hero", { name: "Hero", type: "character", items: [typed, carried], getFlag });
  for (const repair of [null, mergedTally("take")]) await cookbookUpdateAbilities({ repair });
  ok("a typed ability with effects and no description is asked about, and stands unanswered", chooserShown.length > asks && JSON.stringify(typed) === held);
  /** @type {(more: object) => Promise<boolean>} */
  const adopts = async (set) => {
    const own = /** @type {{getFlag: (scope: string, key: string) => unknown}} */ (await making(Item, { name: "Gloomcraft", type: "ability", flags: {}, system: {}, ...set }));
    worldDocs.Item.clear();
    worldDocs.Actor.set("hero", { name: "Hero", type: "character", items: [own], getFlag });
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
  const beside = await cookbookReimportBook("mm", { choose: () => Promise.resolve("keep") });
  ok("a creature's leader template is no second copy of it that a repair leaves", beside.refused === 0, JSON.stringify(beside));
}

for (const name of ["foundry", "Folder", "Item", "Actor", "ui", "game"]) Reflect.deleteProperty(globalThis, name);
delete BOOKS[BOOK];
console.log(`test-adventure-item-repair: ${pass} checks passed.`);
