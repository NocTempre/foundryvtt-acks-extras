/**
 * Materializing imported rules tables: where the documents land, and how many
 * WRITES it costs.
 *
 * `materializeAll()` runs automatically after every table import, so the count
 * of round trips is the behaviour under test, not an implementation detail —
 * one write per document is what made a six-book world take minutes. These
 * tests drive the real function against a mock world that records every call,
 * and assert the resulting documents, the shelf they sit on, and the number of
 * calls it took.
 *
 * The mock is deliberately thin: it models what this code actually uses —
 * document collections with `find`/`filter`, the library's packs with their
 * `contents` and `folders`, embedded page collections, and flags — and
 * nothing else.
 */
import assert from "node:assert/strict";
import { bandDie } from "../scripts/lib/tables.mjs";

let passed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    passed++;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
};

/* -------------------------------------------- */
/*  A world just real enough                    */
/* -------------------------------------------- */

const MODULE_ID = "acks-extras";

/** Calls recorded per world, so a test can assert the round-trip count. */
let calls;
const record = (what) => calls.push(what);

let nextId = 0;
const mkId = () => `id${++nextId}`;

/**
 * What an HTML field does to plain text on the way in: a bare `&` is not
 * valid markup, so it is normalized to `&amp;` — while real tags are left
 * alone. Live-observed on TableResult#description, and modelled here because
 * it silently defeated the unchanged-results comparison: two tables whose
 * wording contains "&" rebuilt themselves on every single pass.
 */
const htmlNormalize = (s) => String(s ?? "").replaceAll(/&(?!(?:amp|lt|gt|quot|#39);)/g, "&amp;");

/** A document: flags read through getFlag, everything else a plain field. */
function doc(data, extra = {}) {
  const d = {
    id: data._id ?? mkId(),
    pack: null,
    ...data,
    flags: data.flags ?? {},
    getFlag(scope, key) {
      return this.flags?.[scope]?.[key];
    },
    async setFlag(scope, key, value) {
      record("setFlag");
      this.flags[scope] = { ...this.flags[scope], [key]: value };
    },
    ...extra,
  };
  d.uuid = `${d.id}`;
  return d;
}

/** A world collection with the two accessors this code uses. */
class Coll extends Array {
  find(fn) {
    return Array.prototype.find.call(this, fn) ?? undefined;
  }

  filter(fn) {
    return Array.prototype.filter.call(this, fn);
  }
}

/** `game.packs`: a Map that iterates its VALUES and answers `find`, as Foundry's Collection does. */
class Packs extends Map {
  find(fn) {
    for (const v of this.values()) if (fn(v)) return v;
    return undefined;
  }

  filter(fn) {
    return [...this.values()].filter(fn);
  }

  some(fn) {
    return [...this.values()].some(fn);
  }

  [Symbol.iterator]() {
    return this.values();
  }
}

/**
 * One of the library's shelves: a world compendium the way `lib/library.mjs`
 * recognises it (label, package type, document name) with the two collections
 * this code reads — `contents` and `folders` — and an index that says the
 * shelf is never cold.
 */
function fakePack(type) {
  const collection = `world.acks-cookbook-${type.toLowerCase()}`;
  return {
    metadata: { packageType: "world", label: `ACKS Cookbook — ${type}`, id: collection },
    documentName: type,
    collection,
    folders: new Coll(),
    contents: new Coll(),
    index: { size: 0 },
    get size() {
      return this.contents.length;
    },
    /** Core evicts an idle shelf: the documents go, the index stays whole, so the shelf reads cold until a load. */
    evict() {
      this.server = [...this.contents];
      this.contents.length = 0;
      this.index.size = this.server.length;
    },
    async getDocuments() {
      this.loads = (this.loads ?? 0) + 1;
      if (this.server) {
        this.contents.push(...this.server);
        this.server = null;
      }
      this.index.size = this.contents.length;
      return [...this.contents];
    },
  };
}

/** The shelf of a type, or null when this world has none. */
const shelf = (type) => game.packs.find((p) => p.documentName === type) ?? null;

/** Where a kind of document lives: the shelf named by `pack`, else the sidebar. */
const collections = {
  RollTable: { world: () => game.tables, set: (c) => (game.tables = c), packKey: "contents" },
  JournalEntry: { world: () => game.journal, set: (c) => (game.journal = c), packKey: "contents" },
  Folder: { world: () => game.folders, set: (c) => (game.folders = c), packKey: "folders" },
};
const collOf = (kind, pack) => (pack ? game.packs.get(pack)[collections[kind].packKey] : collections[kind].world());
const setColl = (kind, pack, coll) => {
  if (pack) game.packs.get(pack)[collections[kind].packKey] = coll;
  else collections[kind].set(coll);
};

/**
 * A RollTable, with an embedded results collection.
 *
 * `folder` resolves to the Folder DOCUMENT, as Foundry does — creation and
 * update data carry the id, the document exposes the folder. The distinction
 * matters: the code compares `table.folder?.id` against the id it would
 * write, and a mock that stored the raw string would let a broken comparison
 * pass.
 */
function table(data, pack = null) {
  const t = doc({ ...data, pack });
  t.folder = data.folder ? ([...collOf("Folder", pack)].find((f) => f.id === data.folder) ?? null) : null;
  const result = (r) => doc({ ...r, description: htmlNormalize(r.description) });
  t.results = new Coll(...(data.results ?? []).map(result));
  t.deleteEmbeddedDocuments = async (type, ids) => {
    record(`table.delete:${ids.length}`);
    t.results = new Coll(...[...t.results].filter((r) => !ids.includes(r.id)));
  };
  t.createEmbeddedDocuments = async (type, rows) => {
    record(`table.create:${rows.length}`);
    // Read back in a DIFFERENT order than it was written: Foundry's embedded
    // collections do not promise to hand back the array they were given, and
    // live testing found tables whose stored order was permanently scrambled
    // after a rebuild. Reversing here is the cheapest faithful stand-in — a
    // comparison that depends on position fails against it, which is exactly
    // what sent three tables into rebuilding themselves forever.
    t.results = new Coll(...[...t.results, ...rows.map(result)].reverse());
  };
  t.update = async (changes) => {
    record("table.update");
    Object.assign(t, changes);
  };
  return t;
}

/** A JournalEntry, with an embedded pages collection. */
function journalDoc(data, pack = null) {
  const j = doc({ ...data, pack });
  j.pages = new Coll(...(data.pages ?? []).map((p) => doc({ ...p })));
  j.createEmbeddedDocuments = async (type, rows) => {
    record(`page.create:${rows.length}`);
    const made = rows.map((r) => doc({ ...r }));
    j.pages = new Coll(...[...j.pages, ...made]);
    return made;
  };
  j.updateEmbeddedDocuments = async (type, rows) => {
    record(`page.update:${rows.length}`);
    for (const row of rows) {
      const page = [...j.pages].find((p) => p.id === row._id);
      if (row["text.content"] !== undefined) page.text = { ...page.text, content: row["text.content"] };
    }
  };
  j.deleteEmbeddedDocuments = async (type, ids) => {
    record(`page.delete:${ids.length}`);
    j.pages = new Coll(...[...j.pages].filter((p) => !ids.includes(p.id)));
  };
  j.delete = async () => {
    record("journal.delete");
    setColl("JournalEntry", j.pack, new Coll(...[...collOf("JournalEntry", j.pack)].filter((x) => x.id !== j.id)));
  };
  return j;
}

/** A Folder, resolving its parent among the folders of the same collection. */
function folderDoc(data, pack = null) {
  const f = doc({ ...data, pack });
  f.folder = data.folder ? ([...collOf("Folder", pack)].find((x) => x.id === data.folder) ?? null) : null;
  return f;
}

/**
 * Install a world. `tables` is the ruledata registry this materialize reads;
 * `expected` is what consumers want but no import provided. The world starts
 * with no shelves: the first pass that needs one creates it, as live.
 */
function world({ registry = {}, expected = [], rawTables = null } = {}) {
  calls = [];
  globalThis.game = {
    tables: new Coll(),
    journal: new Coll(),
    folders: new Coll(),
    packs: new Packs(),
    user: { isGM: true },
    i18n: { localize: (k) => k, format: (k) => k },
  };
  globalThis.CONST = { JOURNAL_ENTRY_PAGE_FORMATS: { HTML: 1 } };
  globalThis.foundry = {
    utils: { deepClone: (v) => structuredClone(v) },
    documents: {
      collections: {
        CompendiumCollection: {
          async createCompendium({ type }) {
            record(`createCompendium:${type}`);
            const pack = fakePack(type);
            game.packs.set(pack.collection, pack);
            return pack;
          },
        },
      },
    },
  };
  globalThis.RollTable = {
    async createDocuments(rows, { pack = null } = {}) {
      record(`RollTable.createDocuments:${rows.length}`);
      const made = rows.map((r) => table(r, pack));
      collOf("RollTable", pack).push(...made);
      return made;
    },
    async updateDocuments(rows, { pack = null } = {}) {
      record(`RollTable.updateDocuments:${rows.length}`);
      for (const row of rows) {
        const t = [...collOf("RollTable", pack)].find((x) => x.id === row._id);
        for (const [k, v] of Object.entries(row)) {
          if (k === "_id") continue;
          if (k.startsWith("flags.")) {
            const [, scope, key] = k.split(".", 3);
            t.flags[scope] = { ...t.flags[scope], [key]: v };
          } else if (k === "folder") {
            t.folder = v ? ([...collOf("Folder", pack)].find((f) => f.id === v) ?? null) : null;
          } else t[k] = v;
        }
      }
    },
    async deleteDocuments(ids, { pack = null } = {}) {
      record(`RollTable.deleteDocuments:${ids.length}`);
      setColl("RollTable", pack, new Coll(...[...collOf("RollTable", pack)].filter((t) => !ids.includes(t.id))));
    },
  };
  globalThis.Folder = {
    async create(data, { pack = null } = {}) {
      record("Folder.create");
      const f = folderDoc(data, pack);
      collOf("Folder", pack).push(f);
      return f;
    },
    async createDocuments(rows, { pack = null } = {}) {
      record(`Folder.createDocuments:${rows.length}`);
      const made = rows.map((r) => folderDoc(r, pack));
      collOf("Folder", pack).push(...made);
      return made;
    },
    async deleteDocuments(ids, { pack = null } = {}) {
      record(`Folder.deleteDocuments:${ids.length}`);
      setColl("Folder", pack, new Coll(...[...collOf("Folder", pack)].filter((f) => !ids.includes(f.id))));
    },
  };
  globalThis.JournalEntry = {
    async create(data, { pack = null } = {}) {
      record("JournalEntry.create");
      const j = journalDoc(data, pack);
      collOf("JournalEntry", pack).push(j);
      return j;
    },
  };
  globalThis.acksExtras = {
    lib: {
      tables: {
        PRIORITY: { WORLD: 20 },
        docInfo: () => Object.keys(registry).map((id) => ({ id, priority: 20 })),
        getDoc: (id) => ({ id, tables: registry[id] }),
        getTable: (docId, tableId) => registry[docId]?.[tableId],
        expectedTables: () => expected,
        bandDie,
      },
    },
    // The importer's answer to "which tables are page reads", where a test asks for one.
    ...(rawTables ? { importer: { rawTablesOf: rawTables } } : {}),
  };
}

/** A shelf that already exists when a pass begins, holding what an earlier pass left on it. */
function installShelf(type, { contents = [], folders = [] } = {}) {
  const pack = fakePack(type);
  game.packs.set(pack.collection, pack);
  pack.contents.push(...contents);
  pack.folders.push(...folders);
  for (const d of [...contents, ...folders]) d.pack = pack.collection;
  return pack;
}

const {
  materializeAll,
  entryLabel,
  parseDrop,
  listEntries,
  listMaterializedDocs,
  countMaterializedDocs,
  removeMaterializedDocs,
  groupEntries,
  focusPlan,
} = await import("../scripts/location/table-docs.mjs");

/** Write calls only — the folder/journal lookups are reads. */
const writeCount = () => calls.length;

/* -------------------------------------------- */
/*  Naming                                      */
/* -------------------------------------------- */

await test("a dotted key becomes a reader-facing label", () => {
  assert.equal(entryLabel("people.classPercentages.level.0"), "Class Percentages — Level 0");
  assert.equal(entryLabel("rarity.classDistribution.bucket.arcane"), "Class Distribution — Bucket Arcane");
  assert.equal(entryLabel("people.quillLedgers"), "Quill Ledgers");
});

/* -------------------------------------------- */
/*  What an earlier pass projected              */
/* -------------------------------------------- */

/** A RollTable an earlier pass projected: flagged by its entry key. */
const projected = (name, folder = null) => table({ name, folder, results: [], flags: { [MODULE_ID]: { tableKey: `magicItemTables.scrollSpellLevels.${name}` } } });
const flaggedFolder = (data) => folderDoc({ type: "RollTable", flags: { [MODULE_ID]: { ruledataDocs: true } }, ...data });

/** The RollTable shelf as an earlier pass left it: the flagged root, one flagged child, and `n` projected tables filed in the child. */
function projectedShelf(n) {
  const root = flaggedFolder({ name: "ACKS Imported Tables" });
  const child = flaggedFolder({ name: "Magic Item Tables", folder: root.id });
  return installShelf("RollTable", { contents: Array.from({ length: n }, (_, i) => projected(`col${i}`, child.id)), folders: [root, child] });
}

/** Both shelves as an earlier pass left them: the projected tree and the flagged journal. */
function leftShelves(n) {
  const tables = projectedShelf(n);
  installShelf("JournalEntry", { contents: [journalDoc({ name: "ACKS Ruledata (Imported)", flags: { [MODULE_ID]: { ruledataDocs: true } } })] });
  return tables;
}

await test("no table is projected as a RollTable: a registry with rollable data writes nothing but its JSON pages", async () => {
  world({ registry: { magicItemTables: { scrollSpellLevels: { col0: [{ min: 1, max: 100, level: "Qq one" }] } } } });
  const report = await materializeAll();
  assert.equal(report.exported, 1, "one page");
  assert.equal(shelf("RollTable"), null, "and no RollTable shelf");
  assert.equal(game.tables.length, 0);
  assert.deepEqual(calls.filter((c) => c.startsWith("RollTable.")), []);
});

await test("what an earlier pass projected as RollTables, and its tree, are deleted in one call each, and then the pass writes nothing", async () => {
  world({ registry: { wages: { labour: { rows: [1] } } } });
  const pack = projectedShelf(3);
  await materializeAll();
  assert.equal(pack.contents.length, 0, "no projected table is left on the shelf");
  assert.equal(pack.folders.length, 0, "nor the tree it was filed in");
  assert.deepEqual(calls.filter((c) => /^(RollTable|Folder)\.deleteDocuments/.test(c)), ["RollTable.deleteDocuments:3", "Folder.deleteDocuments:2"], "tables before folders");
  calls = [];
  await materializeAll();
  assert.deepEqual(calls, [], `the pass after the sweep writes nothing: ${calls.join(", ")}`);
});

await test("a sidebar tree of flagged documents is retired once, and no RollTable shelf takes its place", async () => {
  world({ registry: { wages: { labour: { rows: [1] } } } });
  // What a materializer that wrote to the sidebar leaves behind: the flagged root,
  // one child, two flagged tables filed in it, and the JSON journal.
  const root = flaggedFolder({ name: "ACKS Imported Tables" });
  game.folders.push(root);
  const child = flaggedFolder({ name: "Magic Item Tables", folder: root.id });
  game.folders.push(child);
  for (const level of [0, 1]) game.tables.push(projected(`col${level}`, child.id));
  game.journal.push(journalDoc({ name: "ACKS Ruledata (Imported)", flags: { [MODULE_ID]: { ruledataDocs: true } } }));
  assert.equal(countMaterializedDocs({ sidebar: true }), 5, "the sidebar's five are the flagged documents");

  await materializeAll();
  assert.equal(game.tables.length, 0, "sidebar tables retired");
  assert.equal(game.folders.length, 0, "sidebar tree retired");
  assert.equal(game.journal.length, 0, "sidebar journal retired");
  assert.equal(shelf("RollTable"), null, "no RollTable shelf is made for it");
  assert.equal(shelf("JournalEntry").contents.length, 1, "the journal is rebuilt on the JournalEntry shelf");
  assert.equal(shelf("JournalEntry").contents[0].pages.length, 1);
  const retired = calls.filter((c) => /^(RollTable|Folder)\.deleteDocuments|^journal\.delete/.test(c));
  assert.deepEqual(retired, ["RollTable.deleteDocuments:2", "Folder.deleteDocuments:2", "journal.delete"], "one delete per kind");
  assert.equal(countMaterializedDocs({ sidebar: true }), 0, "nothing of ours is left in the sidebar");
  assert.equal(countMaterializedDocs(), 1, "the shelf holds the journal");

  calls = [];
  await materializeAll();
  assert.deepEqual(calls, [], `the pass after the move writes nothing: ${calls.join(", ")}`);
});

await test("removal lists the shelves' documents and the sidebar's both", async () => {
  world({ registry: {} });
  leftShelves(1);
  const { tables, folders, journals } = listMaterializedDocs();
  assert.equal(tables.length, 1);
  assert.equal(folders.length, 2);
  assert.equal(journals.length, 1);
  assert.ok(tables[0].pack && folders[0].pack && journals[0].pack, "each names the shelf it is deleted through");
});

await test("removal after the shelves were evicted deletes every flagged document, not only those held", async () => {
  world({ registry: {} });
  leftShelves(3);
  const before = listMaterializedDocs();
  const total = before.tables.length + before.folders.length + before.journals.length;
  assert.ok(before.tables.length >= 3, "the fixture holds several flagged tables");
  shelf("RollTable").evict();
  shelf("JournalEntry").evict();
  assert.equal(listMaterializedDocs().tables.length, 0, "an evicted shelf lists no table it does not hold");
  assert.equal(await removeMaterializedDocs(), total, "every flagged document is counted, held or not");
  assert.equal(shelf("RollTable").contents.length, 0, "no flagged table is left on the shelf");
  assert.equal(shelf("RollTable").folders.length, 0);
  assert.equal(shelf("JournalEntry").contents.length, 0);
});

await test("a pass over evicted shelves loads them and deletes what they hold, creating none", async () => {
  world({ registry: {} });
  leftShelves(2);
  shelf("RollTable").evict();
  shelf("JournalEntry").evict();
  calls = [];
  await materializeAll();
  assert.deepEqual(calls.filter((c) => /create/i.test(c)), [], "nothing is created");
  assert.equal(shelf("RollTable").contents.length, 0, "the projected tables were loaded and deleted");
  assert.equal(shelf("RollTable").folders.length, 0);
});

await test("removal loads the shelves that exist and opens no shelf that does not", async () => {
  world({ registry: {} });
  assert.equal(await removeMaterializedDocs(), 0, "a world with no shelf has nothing to remove");
  assert.equal(game.packs.size, 0, "and no shelf was made to look");
  const tables = leftShelves(1);
  const loadsBefore = tables.loads ?? 0;
  tables.evict();
  await removeMaterializedDocs();
  assert.equal(tables.loads, loadsBefore + 1, "one whole load of the cold shelf");
});

/* -------------------------------------------- */
/*  Journal pages                               */
/* -------------------------------------------- */

/** Tables with no codec: these materialize as JSON journal pages. */
function manyPages(n) {
  return Object.fromEntries([["people", Object.fromEntries(Array.from({ length: n }, (_, i) => [`grid${i}`, { rows: [i] }]))]]);
}

await test("every new page is created in ONE call, on the JournalEntry shelf", async () => {
  world({ registry: manyPages(30) });
  const report = await materializeAll();
  assert.equal(report.exported, 30);
  assert.equal(game.journal.length, 0, "nothing in the sidebar");
  assert.equal(shelf("RollTable"), null, "and no RollTable shelf opened for a registry with nothing projected");
  const journal = [...shelf("JournalEntry").contents][0];
  assert.equal(journal.pages.length, 30);
  const creates = calls.filter((c) => c.startsWith("page.create"));
  assert.equal(creates.length, 1);
  assert.equal(creates[0], "page.create:30");
});

await test("re-materializing unchanged pages writes nothing", async () => {
  world({ registry: manyPages(12) });
  await materializeAll();
  calls = [];
  await materializeAll();
  assert.equal(
    calls.filter((c) => c.startsWith("page.")).length,
    0,
    `identical content must not be rewritten: ${calls.join(", ")}`,
  );
});

await test("changed pages update in one call, and only the changed ones", async () => {
  world({ registry: manyPages(12) });
  await materializeAll();
  acksExtras.lib.tables.getTable("people", "grid5").rows = [999];
  calls = [];
  await materializeAll();
  const updates = calls.filter((c) => c.startsWith("page.update"));
  assert.deepEqual(updates, ["page.update:1"], `one call, one page: ${calls.join(", ")}`);
});

await test("expected-but-missing tables get one placeholder each", async () => {
  world({ registry: manyPages(2), expected: [{ docId: "wages", tableIds: ["labour", "skilled"] }] });
  const report = await materializeAll();
  assert.equal(report.placeholders, 2);
  const journal = [...shelf("JournalEntry").contents][0];
  assert.ok([...journal.pages].some((p) => p.name === "wages.labour"));
  // Placeholders ride the same single create call as the real pages.
  assert.deepEqual(calls.filter((c) => c.startsWith("page.create")), ["page.create:4"]);
});

await test("an unsupplied table is listed for authoring, and counted once", async () => {
  // listEntries reports what the engine ASKS for as well as what it has, so a
  // world with no import still has a list to author from. The two must not
  // overlap: counting an unsupplied table as "have" once left it with neither
  // a real page nor a placeholder.
  world({ registry: manyPages(1), expected: [{ docId: "wages", tableIds: ["labour"] }] });
  const listed = listEntries();
  const absent = listed.filter((e) => e.absent);
  assert.equal(absent.length, 1, "the unsupplied table is listed");
  assert.equal(absent[0].key, "wages.labour");
  assert.ok(listed.some((e) => !e.absent), "and the supplied ones are still listed");

  const report = await materializeAll();
  assert.equal(report.placeholders, 1, "it gets a placeholder, not an export");
  assert.equal(report.exported, 1, "and is not counted as exported");
});

await test("a page whose table left the registry is retired after the writes", async () => {
  world({ registry: manyPages(3) });
  await materializeAll();
  const journal = [...shelf("JournalEntry").contents][0];
  assert.equal(journal.pages.length, 3);
  // The registry now holds one other table; the shelf journal is still there from the earlier pass.
  world({ registry: { wages: { labour: { rows: [1] } } } });
  installShelf("JournalEntry", { contents: [journal] });
  await materializeAll();
  assert.equal(journal.pages.length, 1, "the stale JSON pages are swept");
  assert.ok(
    calls.indexOf(calls.find((c) => c.startsWith("page.delete"))) === calls.length - 1,
    "and swept LAST, after the writes landed",
  );
});

await test("a pass begun before the classes registry publishes waits for it, and retires no page the registry is about to name", async () => {
  const { registerRegistryHooks } = await import("../scripts/classes/registry.mjs");
  const full = manyPages(3);
  world({ registry: full });
  await materializeAll();
  const journal = [...shelf("JournalEntry").contents][0];
  assert.equal(journal.pages.length, 3);

  // A later pass at `ready`: the registry has not published, so its docs are absent, not gone.
  const registry = {};
  world({ registry });
  installShelf("JournalEntry", { contents: [journal] });
  let ready = null;
  globalThis.Hooks = { once: (_event, fn) => (ready = fn), on() {} };
  registerRegistryHooks();
  let settled = false;
  const pass = materializeAll().then((report) => {
    settled = true;
    return report;
  });
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.equal(settled, false, "the pass is waiting");
  assert.equal(journal.pages.length, 3, "and has retired nothing");

  // The registry publishes; the pass reads it whole.
  Object.assign(registry, full);
  await ready();
  const report = await pass;
  assert.equal(report.exported, 3, "every page is written from the published registry");
  assert.equal(journal.pages.length, 3, "none is swept");
  assert.ok(calls.every((c) => !c.startsWith("page.delete")), `no delete call: ${calls.join(", ")}`);

  // A publication that fails still releases the pass.
  const emptied = {};
  world({ registry: emptied });
  installShelf("JournalEntry", { contents: [journal] });
  registerRegistryHooks();
  const realPacks = game.packs;
  game.packs = { filter() { throw new Error("shelf unreadable"); }, find() { return undefined; } };
  const waiting = materializeAll().catch((error) => error);
  // The failed publication is reported on the console, and the case expects the report.
  const savedError = console.error;
  const reported = [];
  console.error = (...args) => reported.push(args);
  await ready().catch(() => null);
  console.error = savedError;
  assert.ok(reported.some((args) => String(args[0]).includes("class tables could not be published")), "the failure is reported, not swallowed");
  const released = await Promise.race([waiting, new Promise((resolve) => setTimeout(() => resolve("hung"), 500))]);
  assert.notEqual(released, "hung", "a failed publication does not hold the pass forever");
  assert.equal(journal.pages.length, 3, "and the registry it left names nothing, yet no page is retired from it");
  assert.ok(calls.every((c) => !c.startsWith("page.delete")), `no delete call: ${calls.join(", ")}`);

  // The next good publication sweeps as it always has.
  game.packs = realPacks;
  installShelf("JournalEntry", { contents: [journal] });
  registerRegistryHooks();
  await ready();
  await materializeAll();
  assert.equal(journal.pages.length, 0, "a registry published from a complete read retires the pages it no longer names");
});

await test("a world with no JSON tables gets no empty journal, and no empty shelf for it", async () => {
  world({ registry: {} });
  await materializeAll();
  assert.equal(game.journal.length, 0, "an empty ruledata journal is clutter, not a fixture");
  assert.equal(shelf("JournalEntry"), null, "and so is an empty JournalEntry pack");
  assert.equal(shelf("RollTable"), null, "and no RollTable pack is made to look for tables");
});

/* -------------------------------------------- */
/*  Tables that have a codec                    */
/* -------------------------------------------- */

await import("../scripts/lib/encounter-codecs.mjs");
await import("../scripts/lib/people-codecs.mjs");
await import("../scripts/lib/treasure-codecs.mjs");
await import("../scripts/lib/rules/catalog.mjs");

/**
 * An invented `encounters` doc in the assembled shape: a table with a codec is
 * its own RollTable, so none of it is projected here. Every column name,
 * outcome word and creature is made up.
 */
const encounterRegistry = () => ({
  encounters: {
    "territory": {
      near: [
        { min: 1, max: 8, outcome: "none" },
        { min: 9, max: 12, outcome: "monster" },
      ],
      far: [{ min: 1, max: 20, outcome: "none" }],
    },
    "monsters.hills": { common: [{ min: 1, max: 100, name: "hill common beast" }] },
    "terrainEncounters": { valuable: ["Find A", "Find B"], dangerous: [], unique: [] },
    "distance": { fen: { dice: "1d6", mult: 10, avg: 35 } },
  },
});

await test("a table that has a codec is one entry, however many columns it has", () => {
  world({ registry: encounterRegistry() });
  const entries = listEntries();
  assert.deepEqual(entries.map((e) => e.key), ["encounters.distance", "encounters.monsters.hills", "encounters.terrainEncounters", "encounters.territory"]);
  assert.ok(entries.every((e) => e.rollable === undefined && e.subId === undefined), "no column or list is an entry of its own");
});

await test("a table listed is not also listed as expected-but-absent", () => {
  world({
    registry: encounterRegistry(),
    expected: [{ docId: "encounters", tableIds: ["territory", "monsters.hills", "terrainEncounters", "monsters.bog"] }],
  });
  const absent = listEntries().filter((e) => e.absent);
  assert.deepEqual(absent.map((e) => e.key), ["encounters.monsters.bog"], "only the table nothing supplied");
});

await test("a table that has a codec is materialized nowhere: no projection and no JSON page", async () => {
  world({ registry: encounterRegistry() });
  const report = await materializeAll();
  assert.equal(report.exported, 0);
  assert.equal(writeCount(), 0, `no write: ${calls.join(", ")}`);
});

await test("a dropped journal page is read as its JSON, and a RollTable is refused", async () => {
  world({ registry: {} });
  globalThis.fromUuid = async () => ({ documentName: "JournalEntryPage", uuid: "p", name: "p", text: { content: '<pre><code>{"a": [1]}</code></pre>' } });
  assert.deepEqual((await parseDrop({ key: "k" }, { uuid: "p" })).data, { a: [1] });
  globalThis.fromUuid = async () => ({ documentName: "JournalEntry", uuid: "j", name: "j", pages: [{ name: "k", type: "text", uuid: "jp", text: { content: '<pre><code>{"b": 2}</code></pre>' } }] });
  assert.deepEqual((await parseDrop({ key: "k" }, { uuid: "j" })).data, { b: 2 });
  globalThis.fromUuid = async () => ({ documentName: "RollTable", uuid: "t", name: "t", results: [] });
  await assert.rejects(parseDrop({ key: "k" }, { uuid: "t" }), Error, "a RollTable is not a source of a table's data");
});

/* -------------------------------------------- */
/*  The treasure tables' home: page reads, engine tables, focus  */
/* -------------------------------------------- */

/** A treasure document as an import leaves it: the page reads (`*Raw`) beside the tables the deal reads; every value is this file's own. */
const homeRegistry = () => ({
  treasure: {
    typeClassicRaw: { A: { name: "Zz" } },
    specialCpRaw: { r1: {} },
    specialCpMoreRaw: { r1: {} },
    typeClassic: { A: { category: "Qq", cp: "1" } },
    special: { cp: [{ min: 1, max: 1, result: "Zz" }], sp: [{ min: 1, max: 1, result: "Qq" }] },
  },
});

await test("a page read is listed read-only with the tables the deal reads instead; an engine table is not", async () => {
  const { rawTablesOf } = await import("../scripts/importer/raw-tables.mjs");
  world({ registry: homeRegistry(), rawTables: rawTablesOf });
  const byKey = Object.fromEntries(listEntries().map((e) => [e.key, e]));
  assert.equal(byKey["treasure.typeClassicRaw"].readOnly, true, "the page read is marked read-only");
  assert.deepEqual(byKey["treasure.typeClassicRaw"].readBy, ["typeClassic"]);
  assert.deepEqual(byKey["treasure.specialCpRaw"].readBy, ["special", "specialPer"], "one page read can feed two tables");
  assert.deepEqual(byKey["treasure.specialCpMoreRaw"].readBy, ["special"]);
  assert.equal(byKey["treasure.typeClassic"].readOnly, false, "the table the deal reads stays editable");
  assert.equal(byKey["treasure.special"].readOnly, false, "and so does a table of lists, which is one entry");
});

await test("with no importer answering, no row is read-only", () => {
  world({ registry: homeRegistry() });
  assert.deepEqual([...new Set(listEntries().map((e) => e.readOnly))], [false]);
});

await test("treasure declares the tables its deal reads, so a world with nothing imported lists them as not supplied", async () => {
  const { expectedTables, resetTables } = await import("../scripts/lib/tables.mjs");
  const { declareTreasureTables, EXPECTED_TABLES } = await import("../scripts/treasure/expected.mjs");
  const { PRODUCES, TREASURE_DOC_ID } = await import("../scripts/importer/treasure-binding.mjs");
  resetTables();
  declareTreasureTables();
  assert.deepEqual([...EXPECTED_TABLES].sort(), Object.keys(PRODUCES[TREASURE_DOC_ID]).sort(), "every table the importer assembles is one the deal reads, and the reverse");
  world({ registry: {}, expected: expectedTables() });
  const absent = new Set(listEntries().filter((e) => e.absent).map((e) => e.key));
  for (const id of ["typeClassic", "typeHeroic", "typeGritty", "gemValue", "jewelryValue", "special"]) assert.ok(absent.has(`treasure.${id}`), `${id} is listed, not supplied`);
  resetTables();
});

await test("a group is headed by its readable name with the id as a hint, the engine's tables first and the page reads apart, and counts overrides by table", async () => {
  const { rawTablesOf } = await import("../scripts/importer/raw-tables.mjs");
  world({ registry: homeRegistry(), rawTables: rawTablesOf });
  const rows = listEntries().map((e) => ({ ...e, overridden: e.tableId === "special" }));
  const groups = groupEntries(rows);
  assert.equal(groups.length, 1);
  const [g] = groups;
  assert.deepEqual([g.docId, g.label], ["treasure", "Treasure"], "the id is kept for the hint, the heading is derived from it");
  assert.deepEqual(g.entries.map((e) => e.key), ["treasure.special", "treasure.typeClassic"]);
  assert.deepEqual(g.reads.map((e) => e.key), ["treasure.specialCpMoreRaw", "treasure.specialCpRaw", "treasure.typeClassicRaw"]);
  assert.equal(g.overriddenCount, 1, "an overridden table is one override");
});

await test("a focus opens only the named groups and scrolls to the first; no focus, or none present, leaves every group open", () => {
  const groups = [{ docId: "magicItemTables" }, { docId: "people" }, { docId: "treasure" }];
  assert.deepEqual(focusPlan(groups, ["treasure", "magicItemTables"]), { open: { magicItemTables: true, people: false, treasure: true }, scrollTo: "treasure" });
  assert.deepEqual(focusPlan(groups, ["treasure"]), { open: { magicItemTables: false, people: false, treasure: true }, scrollTo: "treasure" });
  assert.deepEqual(focusPlan(groups, ["gone", "magicItemTables"]), { open: { magicItemTables: true, people: false, treasure: false }, scrollTo: "magicItemTables" }, "a name no group answers to is passed over");
  const all = { open: { magicItemTables: true, people: true, treasure: true }, scrollTo: null };
  assert.deepEqual(focusPlan(groups, []), all);
  assert.deepEqual(focusPlan(groups, undefined), all);
  assert.deepEqual(focusPlan(groups, ["gone"]), all, "a focus that matches nothing collapses nothing");
});

console.log(`test-table-docs: ${passed} tests passed`);
