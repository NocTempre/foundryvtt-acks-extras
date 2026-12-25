/**
 * A bulk import reads each PDF page once.
 *
 * `importTables` locates every table by scanning pages for its anchor, and
 * `cookbookUpdateAbilities` re-executes each ability definition against its
 * book. Reading a page is the expensive step (`getTextContent`), so both keep a
 * page cache for exactly as long as one call: a page is extracted once however
 * many extractions or definitions print on it, and is read afresh by the next call.
 *
 * A read hold (`holdingReads`) goes further: inside one, an entry is executed once
 * however often it is read, by an import or a repair.
 *
 * The books here are invented: a page is one text run, counted when it is
 * extracted, and a table extraction is any shipped extraction whose anchor the invented
 * pages never print, so a locate scans the whole book. The world is the
 * bookless-import suite's shape.
 */
import { pageItems } from "../../scripts/importer/extract.mjs";
import { importTables } from "../../scripts/importer/tables-binding.mjs";
import { tableExtractionBooks } from "../../scripts/importer/table-press.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { pdfGuess } from "../../scripts/importer/table-extract.mjs";
import * as services from "../../scripts/lib/services.mjs";
import { initCookbook, loadCookbook, cookbookEntry, cookbookCite, cookbookImportAbilities, cookbookUpdateAbilities } from "../../scripts/importer/importing.mjs";
import { holdingReads, noticingOwed, readForImport, repairFromEntry } from "../../scripts/importer/importing/read.mjs";
import { pressEntry } from "../../scripts/importer/entry-press.mjs";
import { listed } from "../../scripts/importer/importing/entry-import.mjs";
import { runLost, runNotes } from "../../scripts/importer/progress.mjs";
import { abilityData } from "../../scripts/importer/importing/actor-import.mjs";
import { laddersForEntry } from "../../scripts/importer/importing/classes.mjs";
import { gameOver, itemClass, itemShelf, MockFolder, noticesTo } from "./world-mock.mjs";
import { holds as ok, passed as pass } from "../suite.mjs";

/* --- an invented book that counts its page reads ------------------------------------------ */

const H = 792;
/** @type {Set<unknown>} The books known by name whose file is not here. */
const withoutFile = new Set();

/**
 * A book of `numPages` one-run pages. `reads` counts `getTextContent` per page
 * since the last `settle()`; `failOnce` makes the next read of that page throw.
 */
function countingBook(numPages) {
  const reads = new Map();
  const doc = {
    numPages,
    reads,
    failOnce: null,
    async getPage(n) {
      return {
        getViewport: () => ({ width: 612, height: H }),
        getTextContent: async () => {
          reads.set(n, (reads.get(n) ?? 0) + 1);
          if (doc.failOnce === n) {
            doc.failOnce = null;
            throw new Error("read failed");
          }
          if (withoutFile.has(doc)) throw Object.assign(new Error("no file to open"), { kind: "nopdf" });
          return { items: [{ str: `page ${n}`, transform: [1, 0, 0, 1, 100, H - 100], width: 40, height: 10, fontName: "F1" }] };
        },
        getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
      };
    },
    /** Warm the document's furniture profile, then zero the counters. */
    async settle() {
      await pageItems(doc, 1);
      reads.clear();
    },
  };
  return doc;
}
const total = (doc) => [...doc.reads.values()].reduce((a, b) => a + b, 0);
const most = (doc) => Math.max(0, ...doc.reads.values());

/* --- importTables: one cache per call --------------------------------------------------- */
{
  const imported = [];
  services.register("ruledata-import", { async importDoc(doc) { imported.push(doc.id); } });

  // A ruledata document of several plain extractions in one book: each extraction's
  // locate scans every page of that book, and the invented pages print nothing
  // it looks for.
  const plain = (r) => !r.valueBlocks && !r.blocks && !r.subTables;
  const docId = Object.keys(TABLE_EXTRACTIONS).find((id) => {
    const extractions = Object.values(TABLE_EXTRACTIONS[id].tables);
    return extractions.length >= 3 && extractions.every(plain) && new Set(extractions.map((r) => r.book)).size === 1;
  });
  ok("a ruledata document of several plain extractions in one book exists to drive", Boolean(docId));
  const book = Object.values(TABLE_EXTRACTIONS[docId].tables)[0].book;
  // Long enough that every page an extraction's search radius reaches exists.
  const PAGES = Math.max(...Object.values(TABLE_EXTRACTIONS[docId].tables).map((r) => pdfGuess(r) + (r.searchRadius ?? 12))) + 1;

  const bookDocs = new Map();
  const open = async () => {
    const sessions = new Map();
    for (const b of tableExtractionBooks()) {
      const doc = countingBook(PAGES);
      await doc.settle();
      bookDocs.set(b, doc);
      sessions.set(b, { doc });
    }
    return sessions;
  };

  const sessions = await open();
  initCookbook({ sessionDocs: sessions });
  const doc = bookDocs.get(book);
  const first = await importTables({ only: [docId] });
  ok("a locate that finds nothing reports each extraction as not found", first.missingTables.length >= 3, `${first.missingTables.length}`);
  ok("every page of the book was extracted", doc.reads.size === PAGES, `${doc.reads.size}`);
  ok("each page was extracted once for the whole call, not once per extraction", most(doc) === 1 && total(doc) === PAGES, `max ${most(doc)}, total ${total(doc)}`);

  doc.reads.clear();
  await importTables({ only: [docId] });
  ok("the next call reads the pages afresh", most(doc) === 1 && total(doc) === PAGES, `max ${most(doc)}, total ${total(doc)}`);

  // A read that fails is not remembered: the next locate in the same call tries again.
  doc.reads.clear();
  doc.failOnce = 1;
  const failed = await importTables({ only: [docId] });
  ok("a failed read lands in the report", failed.missingTables.some((m) => /read failed/.test(m)), failed.missingTables.join("|"));
  ok("and is retried by the next extraction, then cached", doc.reads.get(1) === 2 && doc.reads.get(2) === 1, `page 1 ${doc.reads.get(1)}, page 2 ${doc.reads.get(2)}`);

  // A book known by name with no file here counts as not open, and the documents after it are still read.
  withoutFile.add(bookDocs.get("bta"));
  const without = /** @type {{optionalBooks: string[], missingTables: string[]}} */ (await importTables({ only: ["people", "monsters"] }));
  ok("a book with no file is left out and the rest of the import goes on", without.optionalBooks.length === 1 && without.missingTables.some((m) => m.startsWith("monsters.")), JSON.stringify(without).slice(0, 400));
  ok("a document nothing was found for is never handed to the store", !imported.length, imported.join());
}

/* --- cookbookUpdateAbilities: one cache per run -------------------------------------------- */

const { packs } = itemShelf();

const notices = [];
globalThis.ui = noticesTo(notices);
globalThis.game = gameOver(packs);
const MockItem = itemClass(packs);
globalThis.Folder = MockFolder;
globalThis.Item = MockItem;
globalThis.foundry = {
  data: { operators: { ForcedDeletion: class ForcedDeletion {} } },
  utils: {
    fetchJsonWithTimeout: async (url) => fetched(url),
    getDocumentClass: () => MockItem,
    escapeHTML: (x) => x,
    deepClone: (x) => structuredClone(x),
    mergeObject: (a, b) => ({ ...structuredClone(a), ...structuredClone(b) }),
  },
};

const SCHEMA = "acks-cookbook/2";
/** One invented ability that reads one box of page 2; two entries share the page. */
const reading = (name, book) => ({
  kind: "kind.proficiency",
  name,
  cite: `${book.toUpperCase()} 2`,
  pages: [2],
  book,
  meta: { category: "proficiency", general: true },
  fields: { note: { op: "value", page: 2, box: { x0: 0, x1: 400, y0: 50, y1: 150 }, pattern: "raw" } },
});
const CONTENT = {
  proficiencies: {
    schema: SCHEMA,
    entries: { "def.prof.gamma": reading("Gamma", "rr"), "def.prof.delta": reading("Delta", "rr") },
  },
};
function fetched(url) {
  const name = String(url).split("/").pop().replace(/\.json$/, "");
  if (name === "registers") return {};
  if (name === "index") return { books: [], content: Object.keys(CONTENT) };
  if (CONTENT[name]) return structuredClone(CONTENT[name]);
  throw new Error(`404 ${url}`);
}

{
  const sessions = new Map();
  initCookbook({ sessionDocs: sessions });
  ok("the invented cookbook loads", await loadCookbook());
  ok("an entry's page reference is read from the loaded cookbook", cookbookCite("def.prof.gamma") === "RR 2", cookbookCite("def.prof.gamma"));
  ok("an id no cookbook holds, or none at all, has a blank page and nothing throws", cookbookCite("zz.unknown") === "" && cookbookCite(undefined) === "" && cookbookCite("") === "");
  const abilityBook = countingBook(4);
  await abilityBook.settle();
  sessions.set("rr", { doc: abilityBook });

  const made = await cookbookImportAbilities();
  ok("both abilities are on the shelf to update", made.made === 2, JSON.stringify(made));

  abilityBook.reads.clear();
  const result = await cookbookUpdateAbilities();
  ok("both abilities are rewritten", result.updated === 2 && result.unread === 0, JSON.stringify(result));
  ok("the page both print on is extracted once for the run", abilityBook.reads.get(2) === 1, `${abilityBook.reads.get(2)}`);
  ok("and no other page is read", total(abilityBook) === 1, `${total(abilityBook)}`);

  abilityBook.reads.clear();
  await cookbookUpdateAbilities();
  ok("the next run reads the page afresh", abilityBook.reads.get(2) === 1, `${abilityBook.reads.get(2)}`);

  /* --- a run counts and names the entries it could not write ------------------------------ */
  {
    const warnWas = console.warn;
    console.warn = String;
    const unlisted = { label: "test", serves: () => false };
    const told = () => /** @type {string[][]} */ (notices).filter(([, text]) => text.includes("ui.lostEntries"));
    await noticingOwed(() => pressEntry("def.prof.gamma"));
    ok("a run that lost nothing says nothing", told().length === 0 && runLost.size === 0, JSON.stringify(told()));
    await noticingOwed(async () => {
      listed(unlisted, "def.prof.gamma");
      listed(unlisted, "def.prof.gamma");
      // A run inside the run speaks with it.
      await noticingOwed(() => Promise.resolve(listed(unlisted, "def.prof.delta")));
    });
    ok("entries no transform lists are said once, by count and name", told().length === 1 && told()[0][0] === "warn" && told()[0][1].includes('"n":2') && told()[0][1].includes("Gamma, Delta"), JSON.stringify(told()));
    ok("and kept for the line the finished run leaves", [...runLost].join() === "def.prof.gamma,def.prof.delta" && runNotes.length === 1, [...runLost].join());
    notices.length = 0;
    await noticingOwed(() => Promise.resolve(Array.from({ length: 13 }, (_, n) => listed(unlisted, `zz.lost${n}`))));
    ok("a long list names the first dozen and counts the rest", told()[0][1].includes("lostEntriesMore") && told()[0][1].includes('"more":1') && !told()[0][1].includes("zz.lost12"), JSON.stringify(told()));
    notices.length = 0;
    // Its name stands nowhere on the page, as in another printing.
    const { fields } = /** @type {{entry: {fields: {name?: object}}}} */ (cookbookEntry("def.prof.gamma")).entry;
    fields.name = { op: "value", page: 2, box: { x0: 0, x1: 1, y0: 0, y1: 1 }, pattern: "raw" };
    await noticingOwed(() => pressEntry("def.prof.gamma"));
    delete fields.name;
    ok("an entry whose page does not answer is lost", told().length === 1 && told()[0][1].includes("Gamma"), JSON.stringify(told()));
    notices.length = 0;
    listed(unlisted, "def.prof.gamma");
    await noticingOwed(() => Promise.resolve());
    ok("outside a run nothing is counted", told().length === 0, JSON.stringify(told()));
    console.warn = warnWas;
    notices.length = 0;
    runLost.clear();
    runNotes.length = 0;
  }

  /* --- the read hold: one execution per entry while it stands --------------------------- */
  const GAMMA = "def.prof.gamma";
  const DELTA = "def.prof.delta";
  const quiet = console.error;
  console.error = () => {};
  const fails = () => {
    throw new Error("binding failed");
  };

  abilityBook.reads.clear();
  await readForImport(GAMMA);
  await readForImport(GAMMA);
  ok("outside a hold, two reads of an entry execute twice", abilityBook.reads.get(2) === 2, `${abilityBook.reads.get(2)}`);

  abilityBook.reads.clear();
  const firstRead = await holdingReads(async () => {
    const one = await readForImport(GAMMA);
    const two = await readForImport(GAMMA);
    ok("inside a hold, two reads of an entry execute once", abilityBook.reads.get(2) === 1, `${abilityBook.reads.get(2)}`);
    ok("and both answer with the same node", one.node && JSON.stringify(one.node) === JSON.stringify(two.node) && one.reason === null);

    await readForImport(DELTA);
    ok("another entry of the same page executes on its own", abilityBook.reads.get(2) === 2, `${abilityBook.reads.get(2)}`);

    const repaired = await repairFromEntry({}, GAMMA, fails, null);
    ok("a repair read after an import read executes nothing new", abilityBook.reads.get(2) === 2 && repaired === "error", `${abilityBook.reads.get(2)} ${repaired}`);

    const mine = (await readForImport(GAMMA)).node;
    const before = JSON.stringify(mine);
    mine.name = "changed";
    mine.fields.note = "changed";
    const next = (await readForImport(GAMMA)).node;
    ok("a node a caller changed does not change the next read", JSON.stringify(next) === before && next !== mine, JSON.stringify(next));

    let seen = null;
    await repairFromEntry({}, GAMMA, (node) => ((seen = node), fails()), null);
    ok("a repair is handed a copy as well", seen && JSON.stringify(seen) === before);

    await holdingReads(async () => {
      await readForImport(GAMMA);
    });
    ok("a hold opened inside another joins it", abilityBook.reads.get(2) === 2, `${abilityBook.reads.get(2)}`);
    await readForImport(GAMMA);
    ok("and its end leaves the outer hold standing", abilityBook.reads.get(2) === 2, `${abilityBook.reads.get(2)}`);

    abilityBook.reads.clear();
    await readForImport(GAMMA, { skipOps: ["art"] });
    await readForImport(GAMMA, { skipOps: ["art"] });
    ok("a read that changes what the node holds (skipOps) is never shared", abilityBook.reads.get(2) === 2, `${abilityBook.reads.get(2)}`);
    await readForImport(GAMMA, { trackClaims: true });
    await readForImport(GAMMA, { trackClaims: true });
    ok("nor is one that tracks claims", abilityBook.reads.get(2) === 4, `${abilityBook.reads.get(2)}`);

    abilityBook.reads.clear();
    await readForImport(GAMMA, { pageCache: new Map() });
    ok("a read handed only a page cache shares the held node", abilityBook.reads.size === 0, `${abilityBook.reads.size}`);

    const reopened = countingBook(4);
    await reopened.settle();
    sessions.set("rr", { doc: reopened });
    await readForImport(GAMMA);
    ok("a book closed and reopened inside the hold is read again, not served from the old one", reopened.reads.get(2) === 1, `${reopened.reads.get(2)}`);
    sessions.set("rr", { doc: abilityBook });
    abilityBook.reads.clear();
    await readForImport(GAMMA);
    ok("and the first copy of the book still answers from its own reads", abilityBook.reads.size === 0, `${abilityBook.reads.size}`);
    return "done";
  });
  ok("the hold hands back what its run returned", firstRead === "done");

  abilityBook.reads.clear();
  await holdingReads(() => readForImport(GAMMA));
  await holdingReads(() => readForImport(GAMMA));
  ok("a hold that ended is gone: the next one reads again", abilityBook.reads.get(2) === 2, `${abilityBook.reads.get(2)}`);

  // A read that rejects is forgotten, so the next read in the hold tries again.
  abilityBook.reads.clear();
  await holdingReads(async () => {
    const { entry } = cookbookEntry(DELTA);
    const fields = entry.fields;
    Object.defineProperty(entry, "fields", {
      configurable: true,
      get() {
        Object.defineProperty(entry, "fields", { value: fields, writable: true, configurable: true, enumerable: true });
        throw new Error("read rejected");
      },
    });
    const first = await readForImport(DELTA).catch((error) => error);
    ok("a read that rejects rejects its caller", first instanceof Error && first.message.includes("read rejected"), String(first?.message));
    const second = await readForImport(DELTA);
    const third = await readForImport(DELTA);
    ok("the next read executes again, and its node is kept", second.node && third.node && abilityBook.reads.get(2) === 1, `${abilityBook.reads.get(2)}`);
  });
  console.error = quiet;
}

/* --- a ladder is read from its class's own book -------------------------------------------- */
{
  // An ability printed in one book whose rolls name a class printed in another.
  CONTENT.ladders = {
    schema: SCHEMA,
    entries: {
      "def.power.ladderer": {
        kind: "kind.power",
        name: "Ladderer",
        cite: "RR 2",
        pages: [2],
        book: "rr",
        meta: { category: "power" },
        fields: {
          note: { op: "value", page: 2, box: { x0: 0, x1: 400, y0: 50, y1: 150 }, pattern: "raw" },
          rolls: { op: "rolls", specs: [{ key: "t", fromLadders: { as: "ladderclass", grid: "rebuking", prefix: "r" } }] },
        },
      },
      "def.class.ladderclass": {
        kind: "kind.class",
        name: "Ladderclass",
        cite: "YY 3",
        pages: [3],
        book: "yy",
        meta: {},
        fields: { rebuking: { op: "value", page: 3, box: { x0: 0, x1: 400, y0: 50, y1: 150 }, pattern: "raw" } },
      },
    },
  };
  const sessions = new Map();
  initCookbook({ sessionDocs: sessions });
  await loadCookbook();
  const abilityBook = countingBook(4);
  const classBook = countingBook(4);
  await abilityBook.settle();
  await classBook.settle();
  sessions.set("rr", { doc: abilityBook });
  sessions.set("yy", { doc: classBook });

  const maps = new Map();
  const asked = [];
  const pageCache = (bookId) => {
    asked.push(bookId);
    if (!maps.has(bookId)) maps.set(bookId, new Map());
    return maps.get(bookId);
  };
  const { data: built, reason } = await abilityData("def.power.ladderer", { folderId: "none", pageCache });
  ok("the ability is read", Boolean(built) && reason === null, String(reason));
  ok("the run's cache is asked for the ability's book and for the class's", asked.includes("rr") && asked.includes("yy"), asked.join());
  ok("the class's page is cached under the class's book", maps.get("yy")?.has(3) === true, [...(maps.get("yy")?.keys() ?? [])].join());
  ok("and not under the ability's", !maps.get("rr")?.has(3), [...(maps.get("rr")?.keys() ?? [])].join());

  const direct = await laddersForEntry(cookbookEntry("def.power.ladderer").entry);
  ok("with no cache function a ladder is still read, from the class's own book", direct && Array.isArray(direct.t), JSON.stringify(direct));
}

delete globalThis.foundry;
delete globalThis.Folder;
delete globalThis.Item;
delete globalThis.ui;
delete globalThis.game;
console.log(`test-import-page-cache: ${pass} checks passed.`);
