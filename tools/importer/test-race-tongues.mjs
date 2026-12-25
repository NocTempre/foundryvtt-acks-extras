/**
 * A race's tongues follow the classes the world HOLDS, not only the ones a run makes.
 *
 * A race Item can land after the classes that name it (the rules tables
 * build it), and a class import that finds every class already present makes
 * nothing. The sync that fills an empty race list therefore reads every held
 * imported class. A class whose page states no tongues keeps the human default:
 * no class borrows a sibling's list.
 *
 * The world is the bookless suite's shape: a mocked world Item shelf, a GM
 * seat, and an invented cookbook of classes with no fields. Every name and
 * tongue below is invented.
 */
import { MODULE_ID } from "../../scripts/importer/constants.mjs";
import { CLASS_TYPE, RACE_TYPE } from "../../scripts/classes/constants.mjs";
import { initCookbook, loadCookbook, importClasses, syncHeldRaceTongues, forgetImportedIndex } from "../../scripts/importer/importing.mjs";
import { gameOver, itemClass, itemShelf, MockFolder } from "./world-mock.mjs";
import { holds as ok, passed as pass } from "../suite.mjs";

/* --- the world -------------------------------------------------------------------------- */

const { shelf, packs } = itemShelf();

/** Every write a document takes, so "writes nothing" is a count. */
const updates = [];
/** What a document does with a write: `update` takes dotted paths as core does. */
const own = {
  async update(patch) {
    updates.push({ id: this.id, keys: Object.keys(patch) });
    for (const [path, value] of Object.entries(patch)) {
      const parts = path.split(".");
      let at = this;
      for (const p of parts.slice(0, -1)) at = at[p] ??= {};
      at[parts.at(-1)] = structuredClone(value);
    }
    return this;
  },
};

globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
globalThis.game = gameOver(packs);
const MockItem = itemClass(packs, own);
globalThis.CONFIG = { Item: { dataModels: { [CLASS_TYPE]: {} } } };
globalThis.Folder = MockFolder;
globalThis.Item = MockItem;

/* --- the book --------------------------------------------------------------------------- */

const SCHEMA = "acks-cookbook/2";
// Class entries sit in a book the class transform lists (`transforms/class-records.mjs`); the loop imports no other.
const classEntry = (name, race) => ({ kind: "kind.class", name, cite: "RR 1", pages: [1], book: "rr", fields: {}, meta: race ? { race } : {} });
const CONTENT = {
  classes: {
    schema: SCHEMA,
    entries: {
      "def.class.held": classEntry("Held Class", "testfolk"),
      "def.class.heldbare": classEntry("Held Bare Class", "testfolk"),
      "def.class.other": classEntry("Other Class", "otherfolk"),
      "def.class.fresh": classEntry("Fresh Class", "testfolk"),
    },
  },
};
globalThis.foundry = {
  utils: {
    fetchJsonWithTimeout: async (url) => {
      const name = String(url).split("/").pop().replace(/\.json$/, "");
      if (name === "registers") return {};
      if (name === "index") return { books: [], content: Object.keys(CONTENT) };
      if (CONTENT[name]) return structuredClone(CONTENT[name]);
      throw new Error(`404 ${url}`);
    },
    getDocumentClass: () => MockItem,
    escapeHTML: (x) => x,
    deepClone: (x) => structuredClone(x),
    mergeObject: (a, b) => ({ ...structuredClone(a), ...structuredClone(b) }),
  },
};

const sessions = new Map();
initCookbook({ sessionDocs: sessions });
ok("the invented cookbook loads", await loadCookbook());

/* --- fixtures: held documents ------------------------------------------------------------ */

const claim = (id) => ({ [MODULE_ID]: { cookbook: { id } } });
/** A held imported class that names a race and carries (or lacks) its own parsed tongues. */
const heldClass = (id, { race, parsed, granted, count }) => MockItem.create({
  name: id,
  type: CLASS_TYPE,
  system: { languages: { granted, count } },
  flags: { [MODULE_ID]: { ...claim(id)[MODULE_ID], tongues: { race, parsed } } },
}, { pack: shelf.collection });
const heldRace = (name, key, granted) => MockItem.create({ name, type: RACE_TYPE, system: { key, languages: { granted, count: 0 } }, flags: {} }, { pack: shelf.collection });

const TONGUES = ["Tongue A", "Tongue B"];
const JUDGE_OWN = ["Tongue Z"];
const lender = await heldClass("def.class.held", { race: "testfolk", parsed: true, granted: TONGUES, count: 0 });
const bare = await heldClass("def.class.heldbare", { race: "testfolk", parsed: false, granted: [], count: 3 });
const other = await heldClass("def.class.other", { race: "otherfolk", parsed: true, granted: ["Tongue Y"], count: 0 });
// The races arrive after their classes, as the rules-tables step builds them.
const testfolk = await heldRace("Testfolk", "testfolk", []);
const otherfolk = await heldRace("Otherfolk", "otherfolk", JUDGE_OWN);
forgetImportedIndex();

const raceTongues = (race) => (race.system.languages.granted ?? []).join();
const log = console.log;
const run = async () => {
  console.log = () => {}; // the lending pass announces itself
  try {
    return await importClasses({ only: null });
  } finally {
    console.log = log;
  }
};

/* --- a run that makes nothing ------------------------------------------------------------ */
{
  // Every class of the cookbook except the fresh one is held; closing the book keeps the run from making it.
  sessions.delete("rr");
  const made = await run();
  ok("the run makes no class", made.length === 0, `${made.length}`);
  ok("a race with an empty list takes the tongues a held class spreads", raceTongues(testfolk) === TONGUES.join(), raceTongues(testfolk));
  ok("a race that already has a list is left as the Judge had it", raceTongues(otherfolk) === JUDGE_OWN.join(), raceTongues(otherfolk));
  ok("a held class that lent nothing keeps its count", bare.system.languages.count === 3 && !bare.system.languages.granted.length);

  const before = updates.length;
  await run();
  ok("a second run writes nothing", updates.length === before, `${updates.length - before} writes`);
  await syncHeldRaceTongues();
  ok("the exported sync is idempotent too", updates.length === before, `${updates.length - before} writes`);
  void lender;
  void other;
}

/* --- a run that makes a class ------------------------------------------------------------ */
{
  sessions.set("rr", { doc: {} });
  const before = updates.map((u) => u.id);
  const made = await run();
  const fresh = made.find((d) => d.flags?.[MODULE_ID]?.cookbook?.id === "def.class.fresh");
  ok("the run makes the one class the world lacked", made.length === 1 && Boolean(fresh), `${made.length}`);
  ok("a class made now borrows nothing from a held sibling of its race", !(fresh?.system?.languages?.granted ?? []).includes(TONGUES[0]), (fresh?.system?.languages?.granted ?? []).join());
  ok("a held unparsed class outside the run keeps its count and its empty list", bare.system.languages.count === 3 && !bare.system.languages.granted.length);
  ok("the run wrote to no held class", updates.slice(before.length).every((u) => u.id === fresh.id), JSON.stringify(updates.slice(before.length)));
}

delete globalThis.foundry;
delete globalThis.Folder;
delete globalThis.Item;
delete globalThis.CONFIG;
delete globalThis.ui;
delete globalThis.game;
console.log(`test-race-tongues: ${pass} checks passed.`);
