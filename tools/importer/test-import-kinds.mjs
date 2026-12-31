/**
 * The import kind declaration (`IMPORT_KINDS`), and what the repairs delete by it.
 *
 * A kind is one family of imported documents with the claims it owns, the book
 * each is read from and the run that re-creates it. The first half drives the
 * pure derivation (`import-kinds.mjs`) over a toy declaration. The second half
 * loads a small cookbook with one entry of every kind and holds the live
 * declaration to four lines: every claim is owned by at most one kind, counted
 * per claim so no overlap hides behind an array order; and every entry source,
 * table shelf and refill run maps to a kind. The repair commands are then driven with a recording api
 * in place of the importers, and held to what they delete.
 */
import { Coll } from "./coll-mock.mjs";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  ancestorsOf, groupBookOf, groupId, ownersOf, kindOf, booksOfKind,
} from "../../scripts/importer/import-kinds.mjs";
import { isOrganisationRow, isStrengthGridRow } from "../../scripts/importer/faction-binding.mjs";
import { isKeyedPlace, isPoiEntry, keySpacesOf } from "../../scripts/importer/poi-binding.mjs";
import {
  IMPORT_KINDS, ENTRY_SOURCES, SHELF_REFILL, TABLE_BOOKS, cookbookReimportShelf, cookbookReimportBook,
  cookbookImportMonsters, cookbookImportIds, cookbookReimportAdventure, cookbookReimportEntries, cookbookReimportEverything, reimportableShelves, initCookbook, loadCookbook,
  withRewrite, createDoc, keepsJudgeProse, keepsJudgeFigure, marketTakes, rewriteTable, writeRowBlock,
  writeJournalPage, cookbookCount, LISTED_SHELF,
} from "../../scripts/importer/importing.mjs";
import { mergedTally } from "../../scripts/importer/refresh.mjs";
import { blockDigest, bookTable, bookText, sumKey, sumsUpdate } from "../../scripts/importer/prose.mjs";
import { readableText } from "../../scripts/lib/book-prose.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { BOOK_CODE } from "../../scripts/importer/books/index.mjs";
import { BOOKS, REGISTRY } from "../../scripts/importer/books.mjs";
import { GM_STEPS } from "../../scripts/importer/getting-started.mjs";
import { libraryPackLabel } from "../../scripts/lib/library.mjs";
import { stableDocId } from "../../scripts/lib/source-stamp.mjs";
import { importingSource } from "./importing-source.mjs";
import { fillCarousing } from "../../scripts/importer/importing/carousing.mjs";
import { journalBound } from "../../scripts/importer/importing/adventure-places.mjs";
import { data as cookbookData } from "../../scripts/importer/importing/state.mjs";
import { holds as check, passed as pass, same } from "../suite.mjs";

// The books switched off, which are not loaded.
const offIds = Object.entries(/** @type {Record<string, {off?: boolean}>} */ (REGISTRY)).filter(([, { off }]) => off).map(([id]) => id);

/**
 * Empties the loaded cookbook data. A `?shipped` copy of the facade shares
 * `importing/state.mjs` with the first, so its data outlives the copy.
 */
const resetCookbookData = () => {
  cookbookData.registers = null;
  cookbookData.books.clear();
  cookbookData.content.clear();
};

/* --- the pure derivation, over a toy declaration --- */

{
  same("a claim's ancestors are its dot-prefixes of two segments or more, longest first", ancestorsOf("a.b.c.d"), ["a.b.c.d", "a.b.c", "a.b"]);
  same("a single segment names no entry", ancestorsOf("a"), []);
  // The picker lists a per-step creature under its generator's id, and a rebuild
  // has to find that id's book to refuse a closed one.
  same("a generator id names its book and its group", groupId("zzb", "kind"), "zzb.group.kind");
  same("the book is read back from a generator id", groupBookOf(groupId("zzb", "kind")), "zzb");
  same("a dotted book id survives the round trip", groupBookOf(groupId("zz.rt", "kind")), "zz.rt");
  same("an entry's own id is not a generator id", groupBookOf("zzb.entry1"), null);
  same("a group key with a dot is not a generator id", groupBookOf("zzb.group.a.b"), null);
  same("a missing id is not a generator id", groupBookOf(undefined), null);

  const kind = (key, run, extra = {}) => ({
    key,
    entries: () => [[`${key}.1`, {}]],
    owns: (claim) => claim.startsWith(`${key}.`),
    make: { run, takes: [] },
    ...extra,
    book: () => extra.readFrom ?? "x",
  });
  const kinds = [
    kind("A", "runA", {}),
    kind("B", "runB", {}),
    kind("C", "runC", { own: true }),
    kind("D", "runC", { readFrom: "y" }),
  ];
  try {
    kindOf([kind("A", "r"), { ...kind("A2", "r"), owns: (c) => c.startsWith("A.") }], "A.1");
    check("two owners of one claim throw", false);
  } catch (error) {
    check("two owners of one claim throw", /owned by A, A2/.test(error.message));
  }
  check("no owner is null", kindOf(kinds, "ghost.1") === null);
  check("booksOfKind reads a kind's own books first, else its claims'", booksOfKind({ books: () => ["q"] }).join() === "q" && booksOfKind(kinds[3]).join() === "y");
}

/* --- the mocks: a library of Item and Actor shelves, and a recording api --- */

const MODULE_ID = "acks-extras";
const claim = (id) => ({ [MODULE_ID]: { cookbook: { id } } });
let minted = 0;
const mint = () => `minted${String(++minted).padStart(10, "0")}`;

const makeShelf = (type) => {
  const collection = `world.acks-cookbook--${type.toLowerCase()}`;
  const shelf = {
    collection,
    documentName: type,
    metadata: { packageType: "world", label: libraryPackLabel(type), type },
    index: new Map(),
    docs: new Map(),
    async getDocuments() {
      return [...this.docs.values()].map((/** @type {{system: object, flags: object}} */ doc) => Object.assign(doc, { toObject: () => ({ system: doc.system, flags: doc.flags }) }));
    },
    async getIndex() {
      return [...this.docs.values()].map((d) => ({ _id: d.id, flags: d.flags }));
    },
    async getDocument(id) {
      return this.docs.get(id) ?? null;
    },
  };
  const cls = {
    documentName: type,
    async deleteDocuments(ids, { pack } = {}) {
      const target = pack === collection ? shelf : null;
      return ids.map((id) => {
        const doc = target?.docs.get(id);
        target?.docs.delete(id);
        target?.index.delete(id);
        return doc;
      }).filter(Boolean);
    },
  };
  return { shelf, cls };
};
const items = makeShelf("Item");
const actors = makeShelf("Actor");

/** An imported Item as the library holds it, under the id its claim derives; `extra` joins what it holds. */
const stockItem = (id, _id = stableDocId(id), extra = {}) => {
  const doc = {
    id: _id,
    _id,
    name: id,
    type: "item",
    pack: items.shelf.collection,
    documentName: "Item",
    flags: claim(id),
    ...extra,
    get uuid() {
      return `Compendium.${items.shelf.collection}.Item.${this.id}`;
    },
    getFlag(scope, key) {
      return this.flags?.[scope]?.[key] ?? null;
    },
  };
  items.shelf.docs.set(_id, doc);
  items.shelf.index.set(_id, { _id });
};
const emptyShelves = () => {
  for (const { shelf } of [items, actors]) {
    shelf.docs.clear();
    shelf.index.clear();
  }
};

const packs = [items.shelf, actors.shelf];
const confirmed = [];
globalThis.game = {
  packs: {
    filter: (fn) => packs.filter(fn),
    find: (fn) => packs.find(fn),
    get: (collection) => packs.find((p) => p.collection === collection) ?? null,
  },
  items: [],
  actors: [],
  journal: [],
  tables: [],
  scenes: [],
  folders: [],
  collections: new Map([["Item", []], ["Actor", []], ["JournalEntry", []], ["RollTable", []], ["Scene", []]]),
  user: { isGM: true },
  settings: { get: () => ({}), set: () => Promise.resolve() },
  i18n: { format: () => "", localize: () => "" },
};
globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };

/** The picker's ticked rows, set before each drive; the mocked prompt presses OK on them. */
let ticked = [];
globalThis.foundry = {
  utils: {
    getDocumentClass: (type) => (type === "Actor" ? actors.cls : items.cls),
    escapeHTML: (x) => x,
    randomID: () => "run",
    fetchJsonWithTimeout: async (url) => {
      const name = String(url).split("/").pop();
      if (!(name in served)) throw new Error(`not served: ${name}`);
      return served[name];
    },
  },
  applications: {
    api: {
      DialogV2: {
        confirm: async (config) => {
          confirmed.push(config);
          return true;
        },
        prompt: async (config) =>
          config.ok.callback(null, {
            form: {
              querySelectorAll: () => ticked.map(([key, id]) => ({ value: `${key}|${id}` })),
              elements: { mode: { value: "drop" } },
            },
          }),
      },
    },
  },
};

/* --- a cookbook with one entry of every kind --- */

const crop = { x: 0, y: 0, w: 1, h: 1 };
const served = {
  "registers.json": {},
  "index.json": { books: ["mm", "ax1"], content: ["definitions"] },
  "mm.json": {
    schema: "acks-cookbook/3",
    book: { id: "mm" },
    entries: {
      "mm.alpha": { kind: "kind.monster", name: "Alpha", pages: [1] },
      "mm.beta": { name: "Beta", pages: [2] },
      "mm.legacy": { kind: "kind.monsterLegacy", name: "Legacy", pages: [3] },
      "zz.npc1": { kind: "kind.pregen", name: "Restorable", pages: [5] },
    },
    families: { "mm.fam": { name: "Family", cite: "", pages: [4], members: [{ id: "mm.alpha" }] } },
  },
  "ax1.json": {
    book: { id: "ax1" },
    entries: {
      "ax1.npc1": { kind: "kind.npc", name: "Npc", pages: [1] },
      "ax1.pregen1": { kind: "kind.pregen", name: "Pregen", pages: [2] },
      "ax1.area": { kind: "kind.location", name: "Area", pages: [3] },
      "ax1.room1": { kind: "kind.location", name: "Room", pages: [3], meta: { space: "ax1.area" } },
      "ax1.page1": { kind: "kind.location", name: "Page", pages: [4] },
      "ax1.prose1": { kind: "kind.prose", name: "Prose", pages: [5] },
      "ax1.table1": { kind: "kind.settingTable", name: "Table", pages: [6] },
      "ax1.org1": { kind: "kind.organisation", name: "Org", pages: [7], organisation: { kind: "x" } },
      "ax1.grid1": { kind: "kind.strengthGrid", name: "Grid", pages: [8], strength: { columns: { a: 1 } } },
      "ax1.mgrid": { kind: "kind.marketGrid", name: "Market grid", pages: [9] },
      "ax1.mrec": { kind: "kind.marketRecord", name: "Market record", pages: [10] },
      "ax1.rt1": { kind: "kind.rolltable", name: "Roll table", pages: [11] },
      "ax1.item1": { kind: "kind.adventureItem", name: "Item", pages: [12] },
    },
    scenes: {
      "ax1.map1": { kind: "kind.scene", scene: { crop } },
      "ax1.zone1": { kind: "kind.sceneZone", zone: { scene: "ax1.map1" } },
      "ax1.link1": { kind: "kind.sceneLink", link: { mode: "m", ends: ["a", "b"] } },
      "ax1.notes": { kind: "kind.other" },
    },
  },
  "definitions.json": {
    entries: {
      "def.class.alpha": { kind: "kind.class", name: "Alpha", book: "rr" },
      "def.class.adv": { kind: "kind.class", name: "Adv", book: "ax1" },
      "def.equip.gear": { kind: "kind.equipment", name: "Gear", book: "rr", meta: { group: "gear" } },
      "def.equip.mule": { kind: "kind.equipment", name: "Mule", book: "rr", meta: { group: "animal" } },
      "def.trap.one": { kind: "kind.trap", name: "Trap", book: "rr" },
      "def.spell.one": { kind: "kind.spell", name: "Spell", book: "rr" },
      "def.variation.one": { kind: "kind.variation", name: "Variation", book: "rr" },
      "def.vehicle.cart": { kind: "kind.vehicle", name: "Cart", book: "rr" },
      "def.merchandise.goods": { kind: "kind.merchandise", name: "Goods", book: "rr" },
      "def.merchandise.demand": { kind: "kind.merchandiseDemand", name: "Demand", book: "jj" },
      "def.prof.alpha": { name: "Proficiency", book: "rr" },
      "def.power.one": { name: "Power", book: "rr" },
      "def.skill.one": { name: "Skill", book: "rr" },
      "def.drawback.one": { name: "Drawback", book: "rr" },
      "def.classmeta.spellRepertoires": { kind: "kind.classMeta", name: "Meta", book: "rr" },
      "def.constant.one": { kind: "kind.constant", name: "Constant", book: "rr" },
    },
  },
};

const OPEN = new Map(["rr", "jj", "mm", "ax1"].map((id) => [id, { doc: {} }]));
initCookbook({ sessionDocs: OPEN });
{
  const log = console.log;
  console.log = () => {}; // the load announces itself
  const loaded = await loadCookbook();
  console.log = log;
  check("the cookbook loaded", loaded === true);
}
const namespace = globalThis.acksExtras;
const importerWas = namespace.importer;
/** The api the kinds name, as a recorder: each call is `{run, arg}`, and a stub answers an empty run. */
const calls = [];
const RUNS = new Set([
  ...Object.values(SHELF_REFILL),
  ...ENTRY_SOURCES.flatMap((s) => [s.refill, s.idsRefill].filter(Boolean)),
  ...IMPORT_KINDS.flatMap((k) => [k.make.run, k.make.whole].filter(Boolean)),
]);
RUNS.delete("importMany");
RUNS.add("cookbookImportLinks"); // the adventure book run's links step
const recorder = () => {
  const api = {};
  for (const run of RUNS) {
    api[run] = async (arg) => {
      calls.push({ run, arg });
      return [];
    };
  }
  return api;
};
namespace.importer = recorder();
const drive = async (fn) => {
  calls.length = 0;
  // The creatures step imports through the module's own function, which a mock library cannot open a compendium for;
  // the step catches and reports that, and the console is where it says so.
  const was = { log: console.log, info: console.info, debug: console.debug, warn: console.warn, error: console.error };
  console.log = console.info = console.debug = console.warn = console.error = () => {};
  try {
    await fn();
  } finally {
    Object.assign(console, was);
  }
  return [...calls];
};
const names = (list) => list.map((c) => c.run);

/* --- every claim is owned by at most one kind --- */

const OWNED = [
  ["def.class.alpha", "Classes"],
  ["def.class.alpha.rung", "Classes"],
  ["def.class.adv", "Classes"],
  ["def.equip.gear", "Equipment"],
  ["def.equip.mule", "Equipment"],
  ["def.trap.one", "Traps"],
  ["def.spell.one", "Spells"],
  ["def.variation.one", "Variations"],
  ["def.vehicle.cart", "Vehicles"],
  ["def.vehicle.cart.row", "Vehicles"],
  ["def.merchandise.goods", "Merchandise"],
  ["def.merchandise.demand", "Merchandise"],
  ["def.prof.alpha", "Abilities"],
  ["def.power.one", "Abilities"],
  ["def.skill.one", "Abilities"],
  ["def.drawback.one", "Abilities"],
  ["def.weapon.blade", "Weapons"],
  ["def.armor.mail", "Armor"],
  ["def.priced.rope", "PriceList"],
  ["def.language.tongue", "Languages"],
  ["def.race.kin", "Races"],
  ["mm.alpha", "Monsters"],
  ["mm.alpha.leaders", "Monsters"],
  ["mm.beta", "Monsters"],
  ["mm.legacy", "Monsters"],
  ["mm.fam", "Monsters"],
  ["ax1.npc1", "Monsters"],
  ["ax1.pregen1", "Monsters"],
  ["ax1.area", "Places"],
  ["ax1.room1", "Places"],
  ["ax1.room1-o2", "Places"],
  ["ax1.district.north", "Places"],
  ["ax1.region", "Places"],
  ["ax1.adventure", "Places"],
  ["ax1.page1", "Journals"],
  ["ax1.prose1", "Journals"],
  ["ax1.table1", "Journals"],
  ["ax1.journal-abc123", "Journals"],
  ["ax1.org1", "Organisations"],
  ["ax1.grid1", "Organisations"],
  ["ax1.mgrid", "Markets"],
  ["ax1.mrec", "Markets"],
  ["ax1.rt1", "RollTables"],
  ["ax1.item1", "BookItems"],
  ["ax1.map1", "Scenes"],
  ["ax1.zone1", "Scenes"],
  ["ax1.link1", "Scenes"],
  ["ax1.book", "Adventures"],
  ...Object.keys(TABLE_EXTRACTIONS).map((docId) => [docId, "Tables"]),
];
const UNOWNED = [
  "def.classmeta.spellRepertoires",
  "def.constant.one",
  "def.class.ghost",
  "ax1.notes",
  "ax1.ghost",
  "zz.unknown.thing",
  "mm.book",
  "ax1.map1-o1",
  // The derived shapes name a book that is not loaded.
  "zz.region",
  "zz.district.north",
  "zz.adventure",
  "zz.journal-abc123",
  "zz.book",
  // A book with no art extraction in the manifest has no art claim.
  "zz.bookArt",
  "",
];
for (const [id, key] of OWNED) {
  const owners = ownersOf(IMPORT_KINDS, id).map((k) => k.key);
  check(`${id} is owned by ${key} alone (${owners.join(", ") || "nobody"})`, owners.length === 1 && owners[0] === key);
}
for (const id of UNOWNED) check(`"${id}" is owned by no kind`, ownersOf(IMPORT_KINDS, id).length === 0);
check("the kinds' keys are unique", new Set(IMPORT_KINDS.map((k) => k.key)).size === IMPORT_KINDS.length);

// Every claim a kind itself names is owned by that kind alone, and read from the
// book the cookbook names.
for (const kind of IMPORT_KINDS) {
  for (const [id] of kind.entries()) {
    const owners = ownersOf(IMPORT_KINDS, id).map((k) => k.key);
    check(`${kind.key}'s own row ${id} is owned by it alone`, owners.length === 1 && owners[0] === kind.key);
  }
}
for (const kind of ENTRY_SOURCES) {
  check(`${kind.key}'s run is its refill, else its idsRefill, else the picker's own import`, kind.make.run === (kind.refill ?? kind.idsRefill ?? "importMany"));
}
{
  // The art kind's claims come from the manifest; no book declares art until its extraction lands.
  const art = ENTRY_SOURCES.find((k) => k.key === "BookArt");
  check("the book art kind is an entry source", Boolean(art) && IMPORT_KINDS.includes(art));
  check("the book art kind writes no document and takes the books", art.type === null && art.make.takes.join() === "books" && art.chain === "stepBookArt");
  check("the book art kind re-runs through its idsRefill", art.idsRefill === "cookbookImportBookArt" && !art.refill);
  check("the book art kind is no book's own rows and no shelf's", !art.own && !art.shelves);
}
same("an entry's book is the book its cookbook names", IMPORT_KINDS.find((k) => k.key === "Classes").book("def.class.adv"), "ax1");
same("a row filed beneath its entry is read from the entry's book", IMPORT_KINDS.find((k) => k.key === "Monsters").book("mm.alpha.leaders"), "mm");
same("a stat-line creature is read from its place's book", IMPORT_KINDS.find((k) => k.key === "Places").book("ax1.room1-o2"), "ax1");

/* --- every source, table shelf, step and run maps to a kind --- */

{
  const keyOf = (id) => ownersOf(IMPORT_KINDS, id)[0]?.key;
  const SAMPLE = { Weapons: "def.weapon.x", Armor: "def.armor.x", priced: "def.priced.x", Languages: "def.language.x", Races: "def.race.x", [LISTED_SHELF]: "def.magicrow.x" };
  same("every table shelf is sampled", Object.keys(TABLE_BOOKS).sort(), Object.keys(SAMPLE).sort());
  const kindOfShelf = Object.fromEntries(Object.entries(SAMPLE).map(([shelf, id]) => [shelf, keyOf(id)]));
  same("every table shelf is one kind", kindOfShelf, { Weapons: "Weapons", Armor: "Armor", priced: "PriceList", Languages: "Languages", Races: "Races", [LISTED_SHELF]: "MagicRows" });
  check("and each table shelf's kind reads its book off the table", Object.entries(SAMPLE).every(([shelf, id]) => ownersOf(IMPORT_KINDS, id)[0].books().join() === (TABLE_BOOKS[shelf]() ?? "")));
  for (const src of ENTRY_SOURCES) check(`the entry source ${src.key} is a kind`, IMPORT_KINDS.includes(src));

  // Every shelf a kind files on is a shelf the refill table knows, and every
  // refill shelf has a kind.
  const shelved = new Set(IMPORT_KINDS.flatMap((k) => k.shelves ?? []));
  same("the kinds' shelves are the refill table's shelves", [...shelved].sort(), Object.keys(SHELF_REFILL).sort());

  // Every run any command names is a kind's run.
  const made = new Set(IMPORT_KINDS.flatMap((k) => [k.make.run, k.make.whole].filter(Boolean)));
  for (const run of [...Object.values(SHELF_REFILL), ...ENTRY_SOURCES.flatMap((s) => [s.refill, s.idsRefill].filter(Boolean))]) {
    check(`the run ${run} is a kind's`, made.has(run));
  }
  // A run that two kinds share is one run, written once. These are the only ones.
  const sharing = {};
  for (const k of IMPORT_KINDS) (sharing[k.make.run] ??= []).push(k.key);
  same(
    "the runs more than one kind names",
    Object.fromEntries(Object.entries(sharing).filter(([, keys]) => keys.length > 1)),
    { importAllEquipment: ["Equipment", "PriceList"], cookbookImportTables: ["Tables", "Languages", "Races"] },
  );
}

/* --- the chain's order and what it calls --- */

{
  const recorded = {};
  for (const [key, run] of GM_STEPS) {
    const seen = [];
    const api = new Proxy({}, { get: (_t, name) => (...args) => (seen.push(String(name)), Promise.resolve(null)) });
    await run(api, { quiet: true });
    recorded[key] = seen;
  }
  const chain = GM_STEPS.map(([key]) => key);
  for (const kind of IMPORT_KINDS) {
    check(`${kind.key} names a step of the chain`, chain.includes(kind.chain));
    check(`the step ${kind.chain} calls ${kind.key}'s whole run`, recorded[kind.chain].includes(kind.make.whole ?? kind.make.run));
  }
  const tail = new Set(["importTemplatePackages", "cookbookFillCompanions"]);
  const imported = new Set(Object.values(recorded).flat().filter((name) => !tail.has(name)));
  same("the kinds' whole runs are what the chain imports, less its tail", new Set(IMPORT_KINDS.map((k) => k.make.whole ?? k.make.run)), imported);
  check("the chain's tail is no kind's", [...tail].every((name) => IMPORT_KINDS.every((k) => ![k.make.run, k.make.whole].includes(name))));
  check("the tables are read first", chain[0] === "stepTables");
  check("the tables' documents are written right after the classes, before the packages",
    chain.indexOf("stepTablesApply") === chain.indexOf("stepClasses") + 1 && chain.indexOf("stepTemplatePackages") === chain.indexOf("stepTablesApply") + 1);
  check("the adventures are written last", chain.at(-1) === "stepAdventures");
  check("the books' items come right before the creatures that carry them, and the book art after them, right before the maps",
    chain.join().includes("stepAdventureItems,stepMagicItems,stepMonsters") && chain.indexOf("stepBookArt") > chain.indexOf("stepMagicItems") && chain.indexOf("stepScenes") === chain.indexOf("stepBookArt") + 1);
  check("the book art step calls the book art run alone", recorded.stepBookArt.join() === "cookbookImportBookArt");
  check("the chain has thirty-four steps, the trade routes right after the markets they join", chain.length === 34 && chain.indexOf("stepTradeRoutes") === chain.indexOf("stepMarkets") + 1);
  check("the pieces of a spell follow the charts, the spells and the creatures they are read from", chain.indexOf("stepSpellPieces") > Math.max(chain.indexOf("stepTablesApply"), chain.indexOf("stepSpells"), chain.indexOf("stepMonsters")));
  check("the structures follow the tables they are read from", chain.indexOf("stepStructures") > chain.indexOf("stepTablesApply"));
  check("the door types follow the tables they are read from, and come before the books' own doors",
    chain.indexOf("stepDoorTypes") > chain.indexOf("stepTablesApply") && chain.indexOf("stepDoorTypes") < chain.indexOf("stepAdventureItems"));
  check("the hazards step follows the traps and calls no run of the api", chain.indexOf("stepHazards") === chain.indexOf("stepTraps") + 1 && recorded.stepHazards.length === 0);
  check("run alone, the apply step reads and applies in one call", recorded.stepTablesApply.join() === "cookbookImportTables");
}

/* --- the creatures step asks alone and not inside the chain --- */

{
  const step = GM_STEPS.find(([key]) => key === "stepMonsters")[1];
  const api = { cookbookImportMonsters };
  const asked = async (opts, call = (a) => (opts ? step(a, opts) : step(a))) => {
    emptyShelves();
    const before = confirmed.length;
    await drive(async () => {
      try {
        await call(api);
      } catch {
        // the mock library's missing compendium
      }
    });
    return confirmed.length - before;
  };
  check("run alone, the creatures step asks for the go-ahead", (await asked(null)) === 1);
  check("inside the chain it builds no dialog, the click on Import Everything being the consent", (await asked({ quiet: true, run: {} })) === 0);
  check("the api's own call still asks by default", (await asked(null, (a) => a.cookbookImportMonsters())) === 1);
}

/* --- an id list names what it leaves out --- */

{
  const { format, localize } = game.i18n;
  const warned = [];
  const warn = ui.notifications.warn;
  game.i18n.format = (key, args) => (warned.push({ key, args }), "");
  ui.notifications.warn = () => {};
  const declinedBy = async (ids) => {
    emptyShelves();
    warned.length = 0;
    await drive(async () => {
      try {
        await cookbookImportIds(ids);
      } catch {
        // the mock library's missing compendium
      }
    });
    return warned.filter((w) => w.key.endsWith(".ui.cookbookIdsDeclined"));
  };
  try {
    const mixed = await declinedBy(["mm.alpha", "ax1.area", "no.such.id", "ax1.npc1", "def.prof.alpha"]);
    check("a list mixing builds and non-builds raises one warning", mixed.length === 1);
    same("it names the count and the ids left out, in the list's order (a content entry with no kind among them)",
      mixed[0]?.args, { n: 3, list: "ax1.area, no.such.id, def.prof.alpha" });
    const closed = OPEN.get("ax1");
    OPEN.delete("ax1");
    try {
      same("an actor entry of a book that is not open is left out too", (await declinedBy(["mm.alpha", "ax1.npc1"]))[0]?.args, { n: 1, list: "ax1.npc1" });
    } finally {
      OPEN.set("ax1", closed);
    }
    check("a list of actor entries raises none", (await declinedBy(["mm.alpha", "ax1.pregen1"])).length === 0);
    check("an empty list raises none", (await declinedBy([])).length === 0 && (await declinedBy(undefined)).length === 0);
  } finally {
    Object.assign(game.i18n, { format, localize });
    ui.notifications.warn = warn;
  }
}

/* --- a repair deletes the import's own documents of its scope, and no others, then imports --- */

// Ben: "import = add only, repair = wipe and readd", "repair should blindly repair", "match on id, so copies are ignored".
{
  const stockActor = (/** @type {string} */ id, _id = stableDocId(id)) => {
    const doc = {
      id: _id, _id, name: id, type: "npc", pack: actors.shelf.collection, documentName: "Actor", flags: claim(id), system: {}, items: [],
      uuid: `Compendium.${actors.shelf.collection}.Actor.${_id}`,
      getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => (scope === MODULE_ID && key === "cookbook" ? { id } : null),
    };
    actors.shelf.docs.set(_id, doc);
    actors.shelf.index.set(_id, { _id });
  };
  const OWN = [
    "def.class.alpha", "def.class.adv", "def.equip.gear", "def.trap.one", "def.spell.one", "def.variation.one", "def.merchandise.goods", "def.prof.alpha",
    "def.weapon.blade", "ax1.item1",
  ];
  const BODIES = ["mm.alpha", "mm.fam", "ax1.npc1", "ax1.room1", "ax1.room1-o2", "def.vehicle.cart.row"];
  // A copy keeps the claim under an id of its own; a claim nothing loaded owns is made again by no run.
  const LEFT = ["copy of def.class.alpha", "def.class.ghost", "made by hand"];
  const stock = () => {
    emptyShelves();
    for (const id of OWN) stockItem(id);
    for (const id of BODIES) stockActor(id);
    stockItem("def.class.alpha", mint(), { name: LEFT[0] });
    stockItem(LEFT[1]);
    stockItem("", mint(), { name: LEFT[2], flags: {} });
  };
  const standing = () => [items, actors].flatMap(({ shelf }) => [...shelf.docs.values()].map((d) => d.name));
  /** What a command deleted, and the runs it made, each once, in order. */
  const wiped = async (/** @type {() => Promise<unknown>} */ command) => {
    stock();
    const before = standing();
    const asked = confirmed.length;
    const made = await drive(command);
    const after = new Set(standing());
    check("the command asks once", confirmed.length === asked + 1);
    check("a copy, a document made by hand and an entry nothing loaded makes stand", LEFT.every((name) => after.has(name)));
    return { gone: before.filter((name) => !after.has(name)).sort(), runs: new Set(names(made)) };
  };
  const imports = (/** @type {Set<string>} */ runs) => ["cookbookImportAbilities", "importClasses", "importSpells"].every((run) => runs.has(run));

  const everything = await wiped(() => cookbookReimportEverything());
  same("a repair of everything deletes each of the import's own documents", everything.gone, [...OWN, ...BODIES].sort());
  check("and runs the import, the rules tables read again with it", imports(everything.runs) && everything.runs.has("cookbookImportTables"));

  const shelves = reimportableShelves();
  check("the shelves the rebuild offers are the refill table's", shelves.join() === Object.keys(SHELF_REFILL).sort().join());
  const ON = { Classes: ["def.class.adv", "def.class.alpha"], Equipment: ["def.equip.gear"], Weapons: ["def.weapon.blade"], Spells: ["def.spell.one"], Races: [] };
  for (const [shelf, ids] of Object.entries(ON)) {
    const out = await wiped(() => cookbookReimportShelf(shelf));
    same(`a repair of the ${shelf} shelf deletes that shelf's alone`, out.gone, ids);
    check("and runs the import", imports(out.runs));
  }

  const BOOK = {
    rr: ["def.class.alpha", "def.equip.gear", "def.merchandise.goods", "def.prof.alpha", "def.spell.one", "def.trap.one", "def.variation.one", "def.vehicle.cart.row", "def.weapon.blade"],
    mm: ["mm.alpha", "mm.fam"],
    ax1: ["ax1.item1", "ax1.npc1", "ax1.room1", "ax1.room1-o2", "def.class.adv"],
  };
  for (const [book, ids] of Object.entries(BOOK)) same(`a repair of ${book} deletes what it prints alone`, (await wiped(() => cookbookReimportBook(book))).gone, ids);
  same("an adventure's repair is its book's", (await wiped(() => cookbookReimportAdventure("ax1"))).gone, BOOK.ax1);

  const closed = OPEN.get("mm");
  OPEN.delete("mm");
  same("a repair of everything leaves a closed book's", (await wiped(() => cookbookReimportEverything())).gone, [...OWN, ...BODIES].filter((id) => !id.startsWith("mm.")).sort());
  OPEN.set("mm", closed);

  // An edit, a play figure or a merged claim holds nothing back; a No holds everything.
  const { confirm } = foundry.applications.api.DialogV2;
  foundry.applications.api.DialogV2.confirm = async () => false;
  stock();
  const made = await drive(() => cookbookReimportEverything());
  foundry.applications.api.DialogV2.confirm = confirm;
  same("a No deletes nothing and runs nothing", [standing().length, made.length], [OWN.length + BODIES.length + LEFT.length, 0]);

  // Ticked entries: each source's run is handed its ids, and only they are deleted.
  const pick = [
    ["Abilities", "def.prof.alpha"], ["Classes", "def.class.alpha"], ["Equipment", "def.equip.gear"], ["Equipment", "def.equip.mule"], ["Traps", "def.trap.one"],
    ["BookItems", "ax1.item1"], ["Spells", "def.spell.one"], ["Variations", "def.variation.one"], ["Vehicles", "def.vehicle.cart"], ["Merchandise", "def.merchandise.goods"],
  ];
  ticked = pick;
  const ids = pick.map(([, id]) => id);
  same("every ticked row is owned by the source it was ticked under", ids.map((id) => kindOf(IMPORT_KINDS, id).key), pick.map(([key]) => key));
  stock();
  const calledFor = await drive(() => cookbookReimportEntries());
  const after = new Set(standing());
  same("a ticked repair deletes the ticked entries, the rows filed beneath one with it", [...OWN, ...BODIES].filter((id) => !after.has(id)).sort(),
    ["ax1.item1", "def.class.alpha", "def.equip.gear", "def.merchandise.goods", "def.prof.alpha", "def.spell.one", "def.trap.one", "def.variation.one", "def.vehicle.cart.row"]);
  for (const [run, handed] of Map.groupBy(ids, (id) => kindOf(IMPORT_KINDS, id).make.run)) {
    const call = calledFor.find((c) => c.run === run);
    same(`the ${run} run is handed the ticked ids it makes`, [...(call?.arg?.only ?? call?.arg ?? [])].sort(), handed.toSorted());
  }
  ticked = [];
  emptyShelves();
}

/* --- a whole-build write under a decision holds the Judge's prose --- */

{
  const stampedBio = (text) => bookText([text], "AX 1", { id: "ax1.npc1", book: "ax1", page: 1 });
  const judged = `${stampedBio("Old.")}<p>The Judge's line.</p>`;
  const heldDoc = () => {
    const doc = {
      id: "held0000000001",
      uuid: "Actor.held0000000001",
      name: "Npc",
      type: "npc",
      documentName: "Actor",
      system: { details: { biography: judged } },
      flags: { [MODULE_ID]: { cookbook: { id: "ax1.npc1" } } },
      writes: [],
      toObject() {
        return structuredClone({ name: this.name, type: this.type, system: this.system, flags: this.flags });
      },
      async update(patch) {
        this.writes.push(patch);
        return this;
      },
    };
    return doc;
  };
  const build = { name: "Npc", type: "npc", system: { details: { biography: stampedBio("New.") } }, flags: { [MODULE_ID]: { cookbook: { id: "ax1.npc1", cite: "AX 1" } } } };
  const run = async (scope) => {
    const doc = heldDoc();
    const tally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, force: true, seen: new Set(), edits: [] };
    await withRewrite({ held: new Map([["ax1.npc1", doc]]), tally, ...scope }, () => createDoc({ documentName: "Actor" }, structuredClone(build)));
    const bio = doc.writes.map((w) => w.system?.details?.biography).find((b) => b !== undefined);
    return { tally, bio };
  };
  const kept = await run({ decision: null });
  same("under a decision that takes nothing, the Judge's biography is held and listed",
    [kept.bio, kept.tally.edits.map((e) => [e.uuid, e.path, e.cite])], [undefined, [["Actor.held0000000001", "system.details.biography", "AX 1"]]]);
  const taken = await run({ decision: { take: new Set(["Actor.held0000000001#system.details.biography"]) } });
  check("a decision that takes it writes the page's biography, holding nothing", taken.bio === build.system.details.biography && taken.tally.edits.length === 0);
  const legacy = await run({});
  check("a scope with no decision writes as the tally's force says", legacy.bio === build.system.details.biography && legacy.tally.edits.length === 0);

  // A write an importer makes after its create (a character's biography) asks the same decision.
  const page = stampedBio("New.");
  const after = async (scope, current) => {
    const doc = heldDoc();
    const tally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, force: true, seen: new Set(), edits: [] };
    let keeps = null;
    await withRewrite({ held: new Map([["ax1.npc1", doc]]), tally, ...scope }, async () => {
      keeps = keepsJudgeProse(doc, "system.details.biography", current, page, "AX 1");
    });
    return { keeps, edits: tally.edits.map((e) => [e.key, e.current, e.page]) };
  };
  same("under a decision a later write keeps the Judge's prose and lists it",
    await after({ decision: null }, judged), { keeps: true, edits: [["Actor.held0000000001#system.details.biography", judged, page]] });
  same("prose that is only the stamped text is written", await after({ decision: null }, stampedBio("Old.")), { keeps: false, edits: [] });
  same("a decision taking it writes it", await after({ decision: "take" }, judged), { keeps: false, edits: [] });
  same("a scope with no decision writes it", await after({}, judged), { keeps: false, edits: [] });
  check("outside a rewrite nothing is kept", keepsJudgeProse(heldDoc(), "system.details.biography", judged, page) === false);
  const source = importingSource();
  const character = source.slice(source.indexOf("async function importCharacter"), source.indexOf("/** The kinds that bind to a journal page"));
  check("a character's biography write asks keepsJudgeProse under its rewrite",
    character.includes('isRewriting(id) && keepsJudgeProse(actor, "system.details.biography",') && character.includes("keepBiography ? {} :"));
}

/* --- an edit inside a stamped block: a character's biography, a roll table's description, a created document, an ability --- */

{
  const ID = "ax1.npc2";
  const para = (text) => bookText([text], "AX 1", { id: ID, book: "ax1", page: 1 });
  const bioKey = sumKey("system.details.biography", ID);
  const doc = (biography, sums) => ({
    uuid: "Actor.bio0000000001",
    name: "Npc",
    documentName: "Actor",
    flags: { [MODULE_ID]: { cookbook: { id: ID, ...(sums ? { sums } : {}) } } },
    system: { details: { biography } },
  });
  const sums = { [bioKey]: blockDigest(para("Old.")) };
  const page = para("New.");
  const keeps = async (stored, scope = { decision: null }) => {
    const tally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, seen: new Set(), edits: [] };
    let kept = null;
    await withRewrite({ held: new Map(), tally, ...scope }, async () => {
      kept = keepsJudgeProse(stored, "system.details.biography", stored.system.details.biography, page, "AX 1");
    });
    return [kept, tally.edits.length];
  };
  const wrapped = para("Old.").replace('<div data-acks-entry="ax1.npc2" class="acks-extras-importer-book-text">', '<div class="acks-extras-importer-book-text" data-acks-entry="ax1.npc2">\n').replaceAll("</p>", "</p>\n").replace(' href="#"', "");
  same("a biography whose block reads as it was written is rewritten", await keeps(doc(para("Old."), sums)), [false, 0]);
  same("one the editor re-serialized, its words as written, is rewritten", await keeps(doc(wrapped, sums)), [false, 0]);
  same("an edit inside its block is kept and listed under a decision", await keeps(doc(para("Old, and a word the Judge added."), sums)), [true, 1]);
  same("with no stamp the same block reads as unedited", await keeps(doc(para("Old, and a word the Judge added."), null)), [false, 0]);
  same("a decision taking it writes it", await keeps(doc(para("Old, and a word the Judge added."), sums), { decision: "take" }), [false, 0]);
  const upd = sumsUpdate(page, "system.details.biography");
  same("the write records the digest of the biography it wrote, as one flat key under the stamp",
    upd, { [`flags.${MODULE_ID}.cookbook.sums.${bioKey}`]: blockDigest(page) });
  check("and its key nests nothing in an update path", Object.keys(upd).every((k) => !k.slice(`flags.${MODULE_ID}.cookbook.sums.`.length).includes(".")));

  const source = importingSource();
  const character = source.slice(source.indexOf("async function importCharacter"), source.indexOf("/** The kinds that bind to a journal page"));
  check("a character's biography write records its digest when it writes the biography",
    character.includes('"system.details.biography": biography, ...sumsUpdate(biography, "system.details.biography")'));

  // A roll table's description: its own slot, `description`.
  const tableKey = sumKey("description", "ax1.tab1");
  const tablePara = (text) => bookText([text], "AX 1", { id: "ax1.tab1", book: "ax1", page: 2 });
  const table = (description, tableSums) => ({
    uuid: "RollTable.tab0000000002",
    name: "Table",
    description,
    flags: { [MODULE_ID]: { cookbook: { id: "ax1.tab1", ...(tableSums ? { sums: tableSums } : {}) } } },
    results: [],
    writes: [],
    async update(patch) {
      this.writes.push(patch);
    },
    async deleteEmbeddedDocuments() {},
    async createEmbeddedDocuments() {},
  });
  const builtTable = { formula: "1d6", description: tablePara("Rows, reread."), results: [{ text: "a" }], flags: { [MODULE_ID]: { cookbook: { cite: "AX 1" } } } };
  const tableSums = { [tableKey]: blockDigest(tablePara("Rows.")) };
  const repaired = async (t, decision = "keep") => {
    const repair = mergedTally(decision);
    await rewriteTable(t, builtTable, repair);
    return { update: t.writes[0], edits: repair.edits.length };
  };
  const untouched = await repaired(table(tablePara("Rows."), tableSums));
  same("an untouched description is rewritten and its digest recorded",
    [untouched.update.description, untouched.update[`flags.${MODULE_ID}.cookbook.sums.${tableKey}`], untouched.edits], [builtTable.description, blockDigest(builtTable.description), 0]);
  const handEdited = await repaired(table(tablePara("Rows, a word the Judge changed."), tableSums));
  same("an edit inside the description's block is kept, listed, and the digest left as it was", [handEdited.update, handEdited.edits], [{ formula: "1d6" }, 1]);
  same("with no stamp it reads as unedited and is rewritten",
    (await repaired(table(tablePara("Rows, a word the Judge changed."), null))).update.description, builtTable.description);
  same("a re-serialized description is rewritten",
    (await repaired(table(tablePara("Rows.").replace(' href="#"', "").replaceAll("</p>", "</p>\n"), tableSums))).update.description, builtTable.description);
  same("a decision taking the edit writes the page and records its digest",
    (await repaired(table(tablePara("Rows, a word the Judge changed."), tableSums), { take: new Set(["RollTable.tab0000000002#description"]) })).update[`flags.${MODULE_ID}.cookbook.sums.${tableKey}`],
    blockDigest(builtTable.description));

  // The abilities pass: an edit inside the block the import wrote is the Judge's, kept with the description it wrote.
  const abilities = source.slice(source.indexOf("const writeGenerated"), source.indexOf("// Counted first: this walks every ability"));
  check("the abilities write records the digest of the description it writes, and none when it keeps the Judge's",
    /keepProse\s*\? built\.flags\[MODULE_ID\]\.cookbook\s*: \{ \.\.\.built\.flags\[MODULE_ID\]\.cookbook, sums: blockSums\(built\.system\.description, "system\.description"\) \}/.test(abilities));
  const refresh = source.slice(source.indexOf("// Authorship of the ITEM"), source.indexOf("if (flagged && annotated && repair"));
  check("and reads an edit inside the block of a document it made as an annotated description",
    refresh.includes('editedInBlocks(doc.flags?.[MODULE_ID]?.cookbook?.sums, "system.description", prose)') && refresh.includes("handWrittenProse(prose) || edited"));
}

/* --- a book id the registry does not know --- */

{
  const [known] = Object.keys(BOOKS);
  const warned = [];
  const warn = console.warn;
  console.warn = (...args) => warned.push(args.join(" "));
  try {
    check("a known book answers a number, with nothing said", Number.isInteger(cookbookCount(known)) && warned.length === 0);
    check("an id the registry does not know answers null, never 0", cookbookCount("zz-unknown") === null);
    check("and names the id on the console", warned.length === 1 && warned[0].includes('"zz-unknown"'));
  } finally {
    console.warn = warn;
  }
}

/* --- a journal page a Judge edited: kept outside a repair, held and decided inside one --- */

{
  const stamped = (text) => bookText([text], "ZZ 1", { id: "zz.room1", book: "zz", page: 3 });
  const creatureLine = "<p><strong>Creatures:</strong> Gloam Hound · Tin Rat</p>";
  const made = (content, sort = 100) => ({
    uuid: "JournalEntry.jrn0000000001.JournalEntryPage.pag0000000001",
    name: "Room",
    sort,
    text: { content },
    writes: [],
    async update(patch) {
      this.writes.push(patch);
      return this;
    },
  });
  const built = stamped("New text.") + creatureLine;
  const judged = `${stamped("Old text.")}${creatureLine}<p>The Judge's own note.</p>`;
  const KEY = "JournalEntry.jrn0000000001.JournalEntryPage.pag0000000001#text.content";
  const outcome = async (content, scope = null, { sort = 200, pageSort = 100 } = {}) => {
    const page = made(content, pageSort);
    const tally = { ...mergedTally(scope?.decision ?? "keep"), ...scope?.tally };
    const run = () => writeJournalPage(page, built, sort, "ZZ 1");
    const how = scope ? await withRewrite({ held: new Map(), tally, ...(scope.decision === undefined ? {} : { decision: scope.decision }) }, run) : await run();
    return { how, writes: page.writes, edits: tally.edits.map((e) => [e.key, e.path, e.current, e.page, e.cite]) };
  };

  same("an edited page outside a repair is kept: only its sort is written, nothing is listed",
    await outcome(judged), { how: "kept", writes: [{ sort: 200 }], edits: [] });
  same("an edited page already at its sort is left untouched", (await outcome(judged, null, { pageSort: 200 })).writes, []);
  same("a page of only the import's own text is written whole, however the build moved",
    (await outcome(stamped("Old text.") + creatureLine)).writes, [{ "text.content": built, "sort": 200 }]);
  same("a page with no creature line is written whole", (await outcome(stamped("Old text."))).writes, [{ "text.content": built, "sort": 200 }]);
  same("a page already holding the build is written as it was", (await outcome(built)).how, "written");

  const kept = await outcome(judged, { decision: "keep" });
  same("under keep the edited page is held and listed with its text, the build's and the page reference",
    [kept.how, kept.writes, kept.edits], ["kept", [{ sort: 200 }], [[KEY, "text.content", judged, built, "ZZ 1"]]]);
  const taken = await outcome(judged, { decision: { take: new Set([KEY]) } });
  same("under a decision taking it the build is written and nothing is listed", [taken.how, taken.writes, taken.edits], ["written", [{ "text.content": built, "sort": 200 }], []]);
  same("a decision that names another page keeps this one", (await outcome(judged, { decision: { take: new Set(["Other#text.content"]) } })).how, "kept");
  same("a rewrite without a decision writes where the tally is forced", (await outcome(judged, { tally: { force: true } })).how, "written");
  same("and keeps the page where it is not", (await outcome(judged, { tally: { force: false } })).how, "kept");

  // An edit inside the import's own block: the page records the digest of the
  // block it was written with, and a stored block that no longer reads as it did is the Judge's.
  const ROOM = "zz.room1";
  const SUM = `flags.${MODULE_ID}.cookbook.sum`;
  const sealed = (content, flags = { id: ROOM, sum: blockDigest(stamped("Old text.")) }, pageSort = 100) => {
    const page = made(content, pageSort);
    page.flags = { [MODULE_ID]: { cookbook: flags } };
    return page;
  };
  const settle = async (page, scope = null) => {
    const tally = { ...mergedTally(scope?.decision ?? "keep") };
    const run = () => writeJournalPage(page, built, 200, "ZZ 1");
    const how = scope ? await withRewrite({ held: new Map(), tally, decision: scope.decision }, run) : await run();
    return { how, writes: page.writes, edits: tally.edits.map((e) => [e.key, e.path]) };
  };
  const reworded = stamped("Old text, as the Judge reads it.") + creatureLine;
  const rewrittenWhole = [{ "text.content": built, [SUM]: blockDigest(stamped("New text.")), "sort": 200 }];

  same("an edit inside the block is kept outside a repair: only its sort is written, the digest stays",
    await settle(sealed(reworded)).then((r) => [r.how, r.writes]), ["kept", [{ sort: 200 }]]);
  same("and under keep it is listed as a held edit of the page's text",
    await settle(sealed(reworded), { decision: "keep" }).then((r) => [r.how, r.edits]), ["kept", [[KEY, "text.content"]]]);
  same("a decision that takes it writes the build and records the new digest",
    await settle(sealed(reworded), { decision: { take: new Set([KEY]) } }).then((r) => [r.how, r.writes]), ["written", rewrittenWhole]);
  same("a block written before the digest was recorded is the import's own, edited or not",
    await settle(sealed(reworded, { id: ROOM })).then((r) => [r.how, r.writes]), ["written", rewrittenWhole]);
  same("a block the editor re-serialized, its words as written, is untouched and is refreshed",
    await settle(sealed(
      `<div data-acks-entry="${ROOM}" class="acks-extras-importer-book-text">\n  <p>Old&nbsp;text.</p>\n  <p class="acks-extras-importer-cite"><a href="#" data-page="3" data-book="zz" class="acks-extras-importer-cite-link">ZZ 1</a></p>\n</div>${creatureLine}`,
    )).then((r) => [r.how, r.writes]), ["written", rewrittenWhole]);
  same("a page whose block was taken out holds no edit of this kind", await settle(sealed(creatureLine)).then((r) => r.how), "written");
  same("an edit beside the block is held with or without a digest", await settle(sealed(judged)).then((r) => r.how), "kept");
  same("a page the build writes records the digest of the block it wrote",
    await settle(sealed(stamped("Old text.") + creatureLine, { id: ROOM })).then((r) => r.writes), rewrittenWhole);
  same("a page already recording the written digest is not asked to record it again",
    await settle(sealed(built, { id: ROOM, sum: blockDigest(stamped("New text.")) })).then((r) => r.writes),
    [{ "text.content": built, "sort": 200 }]);

  // A table's cells come back from the editor as paragraphs; the reading of the block ignores that.
  const table = bookTable(["Roll", "Result"], [["1", "Alpha row"], ["2", "Beta row"]], "ZZ 1", { id: ROOM, book: "zz", page: 3 });
  const wrapped = table.replaceAll(/<(td|th)>([^<]*)<\/\1>/g, "<$1><p>$2</p></$1>").replace("<thead>", "<thead>\n").replaceAll("</tr>", "</tr>\n");
  check("a table block with its cells wrapped in paragraphs reads the same", blockDigest(wrapped) === blockDigest(table));
  check("a table block with a cell reworded does not", blockDigest(wrapped.replace("Beta row", "Gamma row")) !== blockDigest(table));
  check("a changed word reads differently", blockDigest(stamped("Old text.")) !== blockDigest(stamped("Old text!")));
  same("escaped angle brackets stay text and are not read as tags", readableText("<p>&lt;b&gt; 1 &amp; 2</p>"), "<b> 1 & 2");
  same("an image counts by its source, so one added inside the block is seen", readableText('<p>x</p><img class="a" src="art/a.webp">'), "x [image art/a.webp]");
}

/* --- figures only a forced repair wrote: under a decision each is an edit --- */

{
  // A place whose roster the Judge changed: the build gives one row, the place holds another.
  const pageRow = { uuid: "Actor.mob0000000001", quantity: 2, notes: "2d4" };
  const place = (roster) => ({
    id: "place000000001",
    uuid: "Actor.place000000001",
    name: "Room",
    type: "location",
    documentName: "Actor",
    system: { notes: "", roster },
    flags: { [MODULE_ID]: { cookbook: { id: "ax1.room1" } } },
    writes: [],
    toObject() {
      return structuredClone({ name: this.name, type: this.type, system: this.system, flags: this.flags });
    },
    async update(patch) {
      this.writes.push(patch);
      return this;
    },
  });
  const build = { name: "Room", type: "location", system: { notes: "", roster: [pageRow] }, flags: { [MODULE_ID]: { cookbook: { id: "ax1.room1", cite: "AX 3" } } } };
  const write = async (doc, decision) => {
    const tally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, seen: new Set(), edits: [], decision };
    await withRewrite({ held: new Map([["ax1.room1", doc]]), tally, retract: ["roster"], decision }, () => createDoc({ documentName: "Actor" }, structuredClone(build)));
    const rosterWritten = doc.writes.some((w) => w.system?.roster !== undefined || "system.roster" in w);
    return { tally, rosterWritten };
  };
  const judged = [{ ...pageRow, quantity: 5 }];
  const kept = await write(place(judged), "keep");
  check("pass one under keep leaves a roster the Judge changed as it stands", !kept.rosterWritten);
  same("and lists it as an unstamped edit, with the page's rows beside it",
    kept.tally.edits.map((e) => [e.key, e.unstamped, e.current[0].quantity, e.page[0].quantity]), [["Actor.place000000001#system.roster", true, 5, 2]]);
  const taken = await write(place(judged), { take: new Set(["Actor.place000000001#system.roster"]) });
  check("a decision taking it writes the page's roster and lists nothing", taken.rosterWritten && taken.tally.edits.length === 0);
  const same1 = await write(place([{ ...pageRow, hidden: true }]), "keep");
  check("a roster that still holds the page's rows is no edit", same1.tally.edits.length === 0);
  const empty = await write(place([]), "keep");
  check("an empty roster takes the build's and is no edit", empty.rosterWritten && empty.tally.edits.length === 0);

  // A place's build stamps no cite of its own; the edit it holds names its row's.
  const roomRow = served["ax1.json"].entries["ax1.room1"];
  roomRow.cite = "AX 1 p.3";
  const uncited = { ...build, flags: { [MODULE_ID]: { cookbook: { id: "ax1.room1" } } } };
  const citeTally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, seen: new Set(), edits: [], decision: "keep" };
  await withRewrite({ held: new Map([["ax1.room1", place(judged)]]), tally: citeTally, retract: ["roster"], decision: "keep" }, () => createDoc({ documentName: "Actor" }, structuredClone(uncited)));
  same("a held roster on a place whose build stamps no cite names its row's page", citeTally.edits.map((e) => [e.path, e.cite]), [["system.roster", "AX 1 p.3"]]);
  delete roomRow.cite;
  const noRow = { ...uncited, flags: { [MODULE_ID]: { cookbook: { id: "ax1.ghost" } } } };
  const ghostTally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, seen: new Set(), edits: [], decision: "keep" };
  await withRewrite({ held: new Map([["ax1.ghost", place(judged)]]), tally: ghostTally, retract: ["roster"], decision: "keep" }, () => createDoc({ documentName: "Actor" }, structuredClone(noRow)));
  same("and one whose id no row answers to names none", ghostTally.edits.map((e) => e.cite), [""]);

  // An organisation's strength figures: a write after the create asks keepsJudgeFigure.
  const body = place([]);
  const pageStrength = { rows: [{ key: "a", n: 10 }] };
  const figure = async (scope, current) => {
    const tally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, seen: new Set(), edits: [] };
    let keeps = null;
    await withRewrite({ held: new Map(), tally, ...scope }, async () => {
      keeps = keepsJudgeFigure(body, "system.strength", current, pageStrength, "AX 3");
    });
    return { keeps, edits: tally.edits.map((e) => [e.path, e.unstamped]) };
  };
  same("under keep, figures the Judge changed are kept and listed unstamped",
    await figure({ decision: "keep" }, { rows: [{ key: "a", n: 14 }] }), { keeps: true, edits: [["system.strength", true]] });
  same("figures still holding the grid's are written", await figure({ decision: "keep" }, { rows: [{ key: "a", n: 10, extra: 1 }] }), { keeps: false, edits: [] });
  same("a decision taking them writes them", await figure({ decision: "take" }, { rows: [{ key: "a", n: 14 }] }), { keeps: false, edits: [] });
  same("a scope with no decision writes them", await figure({}, { rows: [{ key: "a", n: 14 }] }), { keeps: false, edits: [] });
  check("outside a rewrite nothing is kept", keepsJudgeFigure(body, "system.strength", { rows: [] }, pageStrength) === false);

  // A body's relations: one the Judge deleted is what the page gives and the body lacks.
  const kin = { uuid: "Actor.kin0000000001", name: "Kin", stance: "ally", note: "", hidden: false };
  const foe = { uuid: "Actor.foe0000000001", name: "Foe", stance: "enemy", note: "AX 3", hidden: false };
  const related = async (scope) => {
    const tally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, seen: new Set(), edits: [] };
    let keeps = null;
    await withRewrite({ held: new Map(), tally, ...scope }, async () => {
      keeps = keepsJudgeFigure(body, "system.relations", [kin], [kin, foe], "AX 3");
    });
    return { keeps, edits: tally.edits.map((e) => [e.path, e.unstamped, e.current.length, e.page.length]) };
  };
  same("under keep, a relation the Judge deleted is kept deleted and listed unstamped",
    await related({ decision: "keep" }), { keeps: true, edits: [["system.relations", true, 1, 2]] });
  same("a decision taking it puts the page's relation back", await related({ decision: { take: new Set(["Actor.place000000001#system.relations"]) } }), { keeps: false, edits: [] });

  // A place's market figures: what only a forced write changed is an edit.
  const source = { book: "ax3", page: "AX 3 p.1" };
  const marketPlace = (market) => ({ uuid: "Actor.mkt0000000001", name: "Market", toObject: () => ({ system: { market: structuredClone(market) } }), system: { market } });
  const profile = { market: "m1", marketClass: 2, families: 300, demand: [{ key: "salt", dm: -1 }] };
  const judgedMarket = { marketClassOverride: 4, urbanFamilies: 300, goods: { demand: [{ key: "salt", dm: 1 }], dmProfile: { source: null } } };
  const keepRepair = { decision: "keep", edits: [] };
  same("under keep no market figure is forced", marketTakes(marketPlace(judgedMarket), profile, source, { repair: keepRepair, cite: "AX 3" }), {});
  same("the class and the base the Judge set are listed unstamped; a family count equal to the page's is not",
    keepRepair.edits.map((e) => [e.path, e.unstamped]), [["system.market.marketClassOverride", true], ["system.market.goods.demand", true]]);
  const takeRepair = { decision: { take: new Set(["Actor.mkt0000000001#system.market.marketClassOverride"]) }, edits: [] };
  same("a decision taking the class forces that field alone", marketTakes(marketPlace(judgedMarket), profile, source, { repair: takeRepair }), { marketClass: true });
  same("and lists the base it did not take", takeRepair.edits.map((e) => e.path), ["system.market.goods.demand"]);
  const fillRepair = { decision: "keep", edits: [] };
  same("an empty market is filled unforced and lists nothing", [marketTakes(marketPlace(null), profile, source, { repair: fillRepair }), fillRepair.edits.length], [{}, 0]);

  // The wiring that keeps a decided pass from writing what only force wrote.
  const source2 = importingSource();

  // Every writer converted to the merged repair hands its scope's tally to repairWrite as it came.
  const language = fs.readFileSync(new URL("../../scripts/importer/language-binding.mjs", import.meta.url), "utf8");
  const lastArgs = (text) => {
    const out = [];
    for (let at = text.indexOf("repairWrite("); at >= 0; at = text.indexOf("repairWrite(", at + 1)) {
      if (/function\s+$/.test(text.slice(Math.max(0, at - 16), at))) continue;
      let depth = 0;
      const args = [];
      let last = at + "repairWrite(".length;
      for (let i = last; i < text.length; i++) {
        const c = text[i];
        if ("([{".includes(c)) depth++;
        else if (")]}".includes(c) && depth > 0) depth--;
        else if ((c === "," || c === ")") && depth === 0) {
          args.push(text.slice(last, i).trim());
          last = i + 1;
          if (c === ")") break;
        }
      }
      out.push(args.filter(Boolean).pop());
    }
    return out;
  };
  const handed = [...lastArgs(source2), ...lastArgs(language)];
  same("fourteen writers call repairWrite", handed.length, 14);
  same("each hands on the tally it was given (a creature's refill names force only where no decision is carried)",
    handed.filter((a) => !["repair", "tally"].includes(a)), []);
  check("a creature's refill and its leader template are written under one tally, force only where no decision is carried",
    source2.includes('const tally = repair && "decision" in repair ? repair : { force };') && source2.includes("repair: tally,"));
}

/* --- a rules table's description under a decision --- */

{
  /** The row the world holds, built through its class as a repair builds one. */
  class Row {
    /** @type {(data: object) => void} */
    constructor(data) {
      Object.assign(this, data);
    }

    /** @returns {object} */
    toObject() {
      return Object.fromEntries(Object.entries(this));
    }
  }
  const heldRow = new Row({ _id: "row0000000001", range: [1, 1], text: "old" });
  const table = (/** @type {string} */ description) => ({
    uuid: "RollTable.tab0000000001",
    name: "Table",
    description,
    results: new Coll([["row0000000001", heldRow]]),
    writes: [],
    async update(patch) {
      this.writes.push(["update", patch]);
    },
    async deleteEmbeddedDocuments(_type, ids) {
      this.writes.push(["delete", ids]);
    },
    async createEmbeddedDocuments(_type, rows) {
      this.writes.push(["create", rows.length]);
    },
    updateEmbeddedDocuments(/** @type {string} */ _type, /** @type {object[]} */ rows) {
      return Promise.resolve(this.writes.push(["change", rows]));
    },
  });
  const built = { formula: "1d6", description: "<p>Page text.</p>", results: [{ range: [2, 2], text: "a" }, { range: [1, 1], text: "b" }], flags: { [MODULE_ID]: { cookbook: { cite: "BK 1" } } } };
  const run = async (/** @type {Parameters<typeof mergedTally>[0]} */ decision, description = "<p>A note of the Judge's.</p>") => {
    const t = table(description);
    const repair = mergedTally(decision);
    await rewriteTable(t, built, repair);
    return { update: t.writes[0][1], rows: t.writes.slice(1), repair };
  };
  const kept = await run("keep");
  same("under keep the Judge's description stands and is listed, and a row keeps its id",
    [kept.update, kept.rows, kept.repair.edits.map((e) => [e.key, e.page]), kept.repair.keptProse],
    [{ formula: "1d6" }, [["change", [{ _id: "row0000000001", text: "b" }]], ["create", 1]], [["RollTable.tab0000000001#description", "<p>Page text.</p>"]], 1]);
  const taken = await run({ take: new Set(["RollTable.tab0000000001#description"]) });
  same("a decision taking it writes the page's description and lists nothing", [taken.update.description, taken.repair.edits.length], ["<p>Page text.</p>", 0]);
  const empty = await run("keep", "");
  same("an empty description is written and is no edit", [empty.update.description, empty.repair.edits.length], ["<p>Page text.</p>", 0]);
}

/* --- a row's block written in place: a place counts replaced only where something was written --- */

{
  const rowId = "ax1.mkt1";
  const stamped = (text) => bookText([text], "AX 1", { id: rowId, book: "ax1", page: 1 });
  const onPage = stamped("As the page reads.");
  const reread = stamped("As the page reads now.");
  const judged = stamped("As the Judge reworded it.");
  // A block whose stamp records the page's text, so a block that differs is a Judge's edit.
  const place = (notes, cookbook = {}) => ({
    id: "blk00000000001",
    uuid: "Actor.blk00000000001",
    name: "Market",
    documentName: "Actor",
    system: { notes },
    flags: { [MODULE_ID]: { cookbook: { id: rowId, sums: { [sumKey("system.notes", rowId)]: blockDigest(onPage) }, ...cookbook } } },
    writes: [],
    toObject() {
      return structuredClone({ name: this.name, system: this.system, flags: this.flags });
    },
    async update(patch) {
      this.writes.push(patch);
      return this;
    },
  });
  const run = async (doc, rows, decision = "keep") => {
    const tally = { replaced: 0, keptProse: 0, refused: 0, handMade: 0, seen: new Set(), edits: [] };
    await withRewrite({ held: new Map(), blocks: new Map([[rowId, doc]]), tally, decision }, async () => {
      for (const row of rows) await writeRowBlock(doc, row);
    });
    return { tally, writes: doc.writes.length };
  };
  const counts = (r) => [r.tally.replaced, r.tally.refused, r.tally.edits.length, r.writes];

  same("a place whose only difference is the Judge's edit is held: nothing written, nothing replaced, nothing refused",
    counts(await run(place(judged), [{ id: rowId, notes: reread }])), [0, 0, 1, 0]);
  same("the same place under a decision that takes the edit is written and counted replaced",
    counts(await run(place(judged), [{ id: rowId, notes: reread }], "take")), [1, 0, 0, 1]);
  same("a place whose block the page changes is written and counted replaced",
    counts(await run(place(onPage), [{ id: rowId, notes: reread }])), [1, 0, 0, 1]);
  same("a place that already holds the build is counted as written",
    counts(await run(place(onPage), [{ id: rowId, notes: onPage }])), [1, 0, 0, 0]);
  same("a held row followed by a row that writes counts the place once",
    counts(await run(place(judged), [{ id: rowId, notes: reread }, { id: rowId, name: "Named", notes: reread }])), [1, 0, 2, 1]);
  same("a row that writes followed by a held one counts the place once",
    counts(await run(place(judged), [{ id: rowId, name: "Named", notes: reread }, { id: rowId, notes: reread }])), [1, 0, 2, 1]);
  const refusing = place(onPage);
  refusing.update = async () => {
    throw new Error("refused");
  };
  const errorWas = console.error;
  console.error = () => {};
  const refused = await run(refusing, [{ id: rowId, notes: reread }, { id: rowId, notes: reread }]);
  console.error = errorWas;
  same("a write Foundry rejects is counted as left, once", [refused.tally.replaced, refused.tally.refused], [0, 1]);
  check("outside a rewrite the write needs no tally", (await writeRowBlock(place(onPage), { id: rowId, notes: reread })).writes.length === 1);
}

/* --- an entry under a printed table's namespace --- */

{
  // The table kind owns it and the entry kinds do not, whatever the entry's own kind says.
  served["index.json"] = { books: ["mm", "ax1"], content: ["definitions", "extras"] };
  served["extras.json"] = { entries: { "def.language.tongue": { name: "Tongue", book: "rr" } } };
  const log = console.log;
  console.log = () => {};
  await loadCookbook();
  console.log = log;
  same("an ability-shaped entry in a table's namespace is owned by the table kind alone", ownersOf(IMPORT_KINDS, "def.language.tongue").map((k) => k.key), ["Languages"]);
  check("though the entry source still lists it", IMPORT_KINDS.find((k) => k.key === "Abilities").entries().some(([id]) => id === "def.language.tongue"));
}

/* --- the shipped cookbook --- */

{
  const COOKBOOK = fileURLToPath(new URL("../../cookbook/", import.meta.url));
  const real = await import("../../scripts/importer/importing.mjs?shipped");
  resetCookbookData();
  const fetchWas = globalThis.foundry.utils.fetchJsonWithTimeout;
  globalThis.foundry.utils.fetchJsonWithTimeout = async (url) => JSON.parse(fs.readFileSync(COOKBOOK + String(url).split("/").pop(), "utf8"));
  const index = JSON.parse(fs.readFileSync(`${COOKBOOK}index.json`, "utf8"));
  real.initCookbook({ sessionDocs: new Map(index.books.map((id) => [id, { doc: {} }])) });
  const log = console.log;
  console.log = () => {};
  const loaded = await real.loadCookbook();
  console.log = log;
  globalThis.foundry.utils.fetchJsonWithTimeout = fetchWas;
  check("the shipped cookbook loaded", loaded === true);

  // Every row the cookbook holds: entries, families, and the scene rows.
  const claims = [];
  for (const file of fs.readdirSync(COOKBOOK).filter((n) => n.endsWith(".json") && n !== "registers.json" && n !== "index.json" && !offIds.includes(n.replace(".json", "")))) {
    const cb = JSON.parse(fs.readFileSync(COOKBOOK + file, "utf8"));
    for (const [id, e] of Object.entries(cb.entries ?? {})) claims.push({ id, kind: e.kind ?? "(none)" });
    for (const [id, row] of Object.entries(cb.scenes ?? {})) claims.push({ id, kind: row.kind ?? "(scene)" });
    for (const id of Object.keys(cb.families ?? {})) claims.push({ id, kind: "(family)" });
  }
  check("the shipped cookbook has rows to check", claims.length > 1000);

  const owned = () => claims.map((c) => ({ ...c, owners: ownersOf(real.IMPORT_KINDS, c.id).map((k) => k.key) }));
  check("no shipped row is owned by two kinds", owned().filter((c) => c.owners.length > 1).length === 0);
  check("no shipped row sits under a printed table's namespace", claims.every((c) => !/^def\.(weapon|armor|priced|language|race)\./.test(c.id)));

  // What no kind owns: a constant, a class's metadata and a class's table set own no document.
  const unownedKinds = () => [...new Set(owned().filter((c) => c.owners.length === 0).map((c) => c.kind))].sort();
  same("the shipped rows nothing owns are the three document-less kinds", unownedKinds(), ["kind.classMeta", "kind.classTable", "kind.constant"]);

  // Every row a kind names is owned by that kind alone, and the entry sources' rows are the picker's.
  const strays = [];
  let rows = 0;
  for (const kind of real.IMPORT_KINDS) {
    for (const [id] of kind.entries()) {
      rows++;
      const owners = ownersOf(real.IMPORT_KINDS, id).map((k) => k.key);
      if (owners.length !== 1 || owners[0] !== kind.key) strays.push(`${kind.key}:${id}:${owners.join("+")}`);
    }
  }
  check("the kinds name shipped rows", rows > 1000);
  same("every row a kind names is owned by that kind alone", strays, []);
  const picked = real.ENTRY_SOURCES.flatMap((src) => src.entries().map(([id]) => id));
  same("every row the picker lists is owned by some kind", picked.filter((id) => !kindOf(real.IMPORT_KINDS, id)), []);
}

/* --- every shipped entry a transform is asked for is of a book it lists --- */

{
  /** @typedef {{kind: string, book?: string, fields?: Record<string, unknown>, carousing?: unknown, lodging?: unknown, games?: unknown, unrest?: unknown, reads?: unknown, build?: unknown, pool?: import("../../scripts/importer/transforms/place-pools.mjs").PoolStated, templateGear?: unknown, templateProfs?: unknown}} Entry */
  const loaded = {
    "ability-effects": await import("../../scripts/importer/transforms/ability-effects.mjs"),
    "carousing-records": await import("../../scripts/importer/transforms/carousing-records.mjs"),
    "class-meta-records": await import("../../scripts/importer/transforms/class-meta-records.mjs"),
    "class-records": await import("../../scripts/importer/transforms/class-records.mjs"),
    "equipment-records": await import("../../scripts/importer/transforms/equipment-records.mjs"),
    "faction-records": await import("../../scripts/importer/transforms/faction-records.mjs"),
    "games-records": await import("../../scripts/importer/transforms/games-records.mjs"),
    "journal-records": await import("../../scripts/importer/transforms/journal-records.mjs"),
    "magic-item-records": await import("../../scripts/importer/transforms/magic-item-records.mjs"),
    "merchandise-records": await import("../../scripts/importer/transforms/merchandise-records.mjs"),
    "monster-records": await import("../../scripts/importer/transforms/monster-records.mjs"),
    "place-pools": await import("../../scripts/importer/transforms/place-pools.mjs"),
    "poi-records": await import("../../scripts/importer/transforms/poi-records.mjs"),
    "rolltable-records": await import("../../scripts/importer/transforms/rolltable-records.mjs"),
    "spell-records": await import("../../scripts/importer/transforms/spell-records.mjs"),
    "template-records": await import("../../scripts/importer/transforms/template-records.mjs"),
    "trap-records": await import("../../scripts/importer/transforms/trap-records.mjs"),
    "unrest-records": await import("../../scripts/importer/transforms/unrest-records.mjs"),
    "variation-records": await import("../../scripts/importer/transforms/variation-records.mjs"),
    "vehicle-records": await import("../../scripts/importer/transforms/vehicle-records.mjs"),
  };
  const kinds = (/** @type {string[]} */ ...of) => (/** @type {Entry} */ entry) => of.includes(entry.kind);
  const bookCode = /** @type {Record<string, {classUpdates?: {id: string}, powerIndex?: {id: string}}>} */ (BOOK_CODE);
  const ownReaders = new Set(Object.values(bookCode).flatMap((book) => [book.classUpdates?.id, book.powerIndex?.id]));
  // Each transform that keeps a list, with the entries the importer asks it for.
  /** @type {Record<string, (entry: Entry, id: string, entries: Record<string, Entry>) => boolean>} */
  const ASKED = {
    "ability-effects": kinds("kind.power", "kind.proficiency", "kind.skill", "kind.combatProficiency"),
    "carousing-records": (entry) => Boolean(entry.carousing ?? entry.lodging ?? entry.fields?.["deeds.value"]),
    // The class updates and the index of powers are read by their books' own code (`edition-updates-run.mjs`).
    "class-meta-records": (entry, id) => entry.kind === "kind.classMeta" && !ownReaders.has(id),
    "class-records": kinds("kind.class"),
    "equipment-records": kinds("kind.equipment"),
    "faction-records": (entry) => isOrganisationRow(entry) || isStrengthGridRow(entry),
    "games-records": (entry) => Boolean(entry.games),
    "journal-records": (entry, id, entries) => journalBound(entry, id, keySpacesOf(entries)),
    "magic-item-records": kinds("kind.magicItem"),
    "merchandise-records": kinds("kind.merchandise", "kind.merchandiseDemand"),
    "monster-records": kinds("kind.monster", "kind.monsterLegacy", "kind.npc", "kind.pregen"),
    "place-pools": (_entry, id, entries) => Object.values(entries).some(({ pool }) => pool && loaded["place-pools"].entriesOf(pool).includes(id)),
    "poi-records": isPoiEntry,
    "rolltable-records": kinds("kind.rolltable"),
    "spell-records": kinds("kind.spell"),
    "template-records": kinds("kind.monsterTemplate"),
    "trap-records": kinds("kind.trap"),
    "unrest-records": (entry) => Boolean(entry.unrest),
    "variation-records": kinds("kind.variation"),
    "vehicle-records": kinds("kind.vehicle"),
  };
  const cookbooks = /** @type {Map<string, {entries: Record<string, Entry>, scenes?: object, book?: {id: string}}>} */ (cookbookData.books);
  const contents = /** @type {typeof cookbooks} */ (cookbookData.content);
  // A transform may serve a switched-off book alone, which is not loaded.
  const offRows = /** @type {(typeof cookbooks extends Map<string, infer Book> ? Book : never)[]} */ (offIds.map((id) => JSON.parse(fs.readFileSync(new URL(`../../cookbook/${id}.json`, import.meta.url), "utf8")))).flatMap((cb) => Object.entries(cb.entries).map(([id, entry]) => ({ id, entry, entries: cb.entries })));
  const shipped = [...cookbooks.values(), ...contents.values()]
    .flatMap((cb) => Object.entries(cb.entries).map(([id, entry]) => ({ id, entry, entries: cb.entries, book: entry.book ?? cb.book?.id })));
  const unlisted = (/** @type {typeof shipped} */ rows, /** @type {(row: typeof shipped[number]) => boolean} */ serves) => rows.filter((row) => !serves(row)).map((row) => row.id);
  for (const [name, asks] of Object.entries(ASKED)) {
    const transform = /** @type {Record<string, {serves: (id: string) => boolean}>} */ (/** @type {unknown} */ (loaded))[name];
    const rows = shipped.filter(({ id, entry, entries }) => asks(entry, id, entries));
    check(`the shipped cookbook has entries for ${name}`, rows.length > 0 || offRows.some(({ id, entry, entries }) => asks(entry, id, entries)));
    same(`${name} lists the book of every entry it is asked for`, unlisted(rows, ({ id }) => transform?.serves(id) === true), []);
  }
  const listed = loaded["spell-records"].nodeOf({ records: [{ entry: "def.spell.oysSpell1", field: "stat", value: "", in: { book: "oys", page: 1 } }], reason: null, misses: 0 }, "def.spell.oysSpell1");
  same("a spell whose row states its stat list is read by it", Object.keys(listed?.fields ?? {}), ["spell"]);
  const keyed = await import("../../scripts/importer/transforms/region-places.mjs");
  same("region-places lists the book of every keyed place", unlisted(shipped.filter(({ id, entry, entries }) => isKeyedPlace(entry, id, new Set([...keySpacesOf(entries)].map(String)))), ({ id }) => keyed.servesKeyed(id)), []);
  const maps = await import("../../scripts/importer/transforms/region-scene.mjs");
  const { REGION_ENTRIES } = await import("../../scripts/lib/region-maps.mjs");
  same("region-scene lists the book of every map and zone", [...cookbooks.values()].flatMap((cb) => Object.keys(cb.scenes ?? {})).filter((id) => !maps.servesMap(id) && !REGION_ENTRIES.includes(id)), []);
  // These read a part an entry states, so the part names the entries.
  const facts = await import("../../scripts/importer/transforms/class-facts.mjs");
  same("class-facts lists the book of every class that states its facts and has no recipe of its own", unlisted(shipped.filter(({ entry }) => entry.kind === "kind.class" && entry.reads && !entry.build), ({ entry }) => facts.serves(entry)), []);
  const gear = await import("../../scripts/importer/transforms/template-gear.mjs");
  same("template-gear lists every class that states its gear", unlisted(shipped.filter(({ entry }) => entry.templateGear), ({ id, book }) => Boolean(/** @type {Record<string, string[]>} */ (gear.BOOKS)[String(book)]?.includes(id))), []);
  const { BOOKS: profBooks } = await import("../../scripts/importer/transforms/template-profs.mjs");
  same("template-profs lists the book of every class that states them", unlisted(shipped.filter(({ entry }) => entry.templateProfs), ({ book }) => Object.hasOwn(profBooks, String(book))), []);
  const { BOOKS: blockBooks } = await import("../../scripts/importer/transforms/stat-block-profs.mjs");
  same("stat-block-profs lists the book of every stat block that states them", unlisted(shipped.filter(({ entry }) => entry.fields?.["stats.proficiencies"]), ({ book }) => Object.hasOwn(blockBooks, String(book))), []);
  const tables = await import("../../scripts/importer/transforms/rules-tables.mjs");
  same("rules-tables lists the book of every rules table", Object.values(TABLE_EXTRACTIONS).flatMap((doc) => Object.values(doc.tables)).map((table) => table.book).filter((book) => !Object.hasOwn(tables.BOOKS, book)), []);
  const warnWas = console.warn;
  /** @type {string[]} */
  const warned = [];
  console.warn = (/** @type {string} */ text) => warned.push(text);
  for (const [bookId, cb] of cookbooks) {
    if (Object.values(cb.entries).every((entry) => !ASKED["carousing-records"](entry, "", {}))) await fillCarousing(bookId, () => Promise.resolve(null));
  }
  console.warn = warnWas;
  same("a book with no carousing is passed over in silence", warned, []);
  const cells = (/** @type {string[]} */ ...texts) => texts.map((text, i) => ({ section: `r${i + 1}`, text }));
  same("an offer keeps the person its printed row names, past a row that is no offer",
    loaded["carousing-records"].menuOf({ menu: { cost: cells("5 gp", "none", "9 gp"), name: cells("- Reed", "- Moss", "- Fern"), bonus: cells("+0", "+1", "+2") } }, { r1: "zz.npc1", r3: "zz.npc3" }),
    [{ about: "zz.npc1", name: "Reed", cost: 5, bonus: 0 }, { about: "zz.npc3", name: "Fern", cost: 9, bonus: 2 }]);
  const { deedsLeft, secretsPatch } = await import("../../scripts/importer/importing/place-secrets.mjs");
  const printed = [{ text: "Reed", act: "fire.help", offer: "" }, { text: "Moss", act: "", offer: "week" }];
  same("a list of deeds takes only what none of it says",
    [deedsLeft([], printed), deedsLeft([{ text: "Moss" }, { text: "Own", act: "fire.burn" }], printed), deedsLeft(printed, printed), deedsLeft([{ text: "Own" }], printed)],
    [printed, [{ text: "Moss", offer: "week" }, { text: "Own", act: "fire.burn", offer: "" }], null, null]);
  const at = (/** @type {string} */ entry) => ({ entry, para: 0, from: 0 });
  const stated = { wake: "ruin", returns: ["reed", "gone"], ways: [{ from: at("a"), to: at("b"), toPlace: "ruin", how: at("c") }], cites: { returns: "ZZ p.1", ways: "ZZ p.2" } };
  const reads = { find: (/** @type {string} */ id) => Promise.resolve(id === "gone" ? null : { uuid: `Actor.${id}`, name: id }), say: (/** @type {{entry: string}} */ { entry }) => Promise.resolve(entry) };
  Object.assign(globalThis.foundry.utils, { randomID: () => "id" });
  const filled = /** @type {{returns: object, cites: object, ways: {id: string}[]}} */ (await secretsPatch({}, stated, reads));
  same("a place's secrets fill what is blank, whoever is in the world alone",
    [filled.returns, filled.cites, filled.ways.map(({ id: _id, ...way }) => way)],
    [{ wakeUuid: "Actor.ruin", rows: [{ uuid: "Actor.reed", name: "reed", won: false, diedAt: null }] }, stated.cites, [{ from: "a", fromUuid: "", to: "b", toUuid: "Actor.ruin", how: "c", foundBy: [] }]]);
  same("and nothing a Judge set", await secretsPatch({ returns: { wakeUuid: "x", rows: [{}] }, ways: [{}], cites: { returns: "x", ways: "y" } }, stated, reads), {});
  // A transform with a list of its own joins the ones above.
  const named = fs.readdirSync(new URL("../../scripts/importer/transforms/", import.meta.url)).filter((file) => /^export const serves\b/mu.test(fs.readFileSync(new URL(`../../scripts/importer/transforms/${file}`, import.meta.url), "utf8")));
  same("every transform that answers for an entry is asked here", named.map((file) => file.replace(".mjs", "")).filter((name) => !(name in ASKED) && name !== "class-facts"), []);
}

namespace.importer = importerWas;
delete globalThis.foundry;
delete globalThis.ui;
delete globalThis.game;
console.log(`test-import-kinds: ${pass} checks passed.`);
