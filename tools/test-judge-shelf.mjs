/**
 * A Judge's book is shelved where no player seat is shown it, and the library
 * on a seat reads only the shelves that seat opens.
 *
 * Six things this guards. The Judge's line is a LABEL shape, so every reader
 * that takes a shelf's line off its label has to get the same line back, and a
 * shelf of that line has to be recognised by the label alone. A shelf is closed
 * when it is MADE and never afterwards, so a Judge who opens one keeps it open.
 * The library restore is the one pass that overrules that: it closes a Judge's
 * shelf again, and files only a shelf that is not already as it would leave
 * it. The registry is held to the data: a shipped book whose cookbook carries
 * keyed places, people, organisations or a map is a Judge's book, so the next
 * adventure added cannot land on the table's shelf by omission. And the flag
 * reaches exactly the book's own ids: a content row (`def.`) files on its
 * book's OPEN line — the series' shelf for a lined book, the library's own
 * for an unlined one, never a Judge's — and every row of a book's own file
 * carries the book's prefix, so a mixed book's Judge's half closes and its
 * player's half does not. And a seat that cannot open a shelf has none of it
 * loaded or answered by the library, while the shelf stays one of the
 * library's.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let failed = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) {
    console.error(`FAIL ${name}\n  got:  ${g}\n  want: ${w}`);
    failed++;
  }
};
const ok = (name, cond, detail = "") => {
  if (!cond) {
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
};

/* ---------------- a world with packs, configured the way core configures them ---------------- */

const packs = [];
const settings = { compendiumConfiguration: {} };
const calls = [];
const makePack = (label, type) => {
  const collection = `world.${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`;
  const pack = {
    collection,
    documentName: type,
    metadata: { packageType: "world", label },
    folders: [],
    async configure(configuration) {
      calls.push({ collection, configuration });
      settings.compendiumConfiguration[collection] = { ...settings.compendiumConfiguration[collection], ...configuration };
    },
  };
  packs.push(pack);
  return pack;
};
packs.find = Array.prototype.find.bind(packs);
packs.get = (collection) => packs.find((p) => p.collection === collection);
// The manifest's declared tree, absent until the restore below: with no root
// a shelf is made without being filed in the sidebar.
let declared = null;
const folders = [];
folders.get = (id) => folders.find((f) => f.id === id);
globalThis.Folder = {
  create: async ({ name, type, folder, color = null, sorting = "m" }) => {
    const made = {
      id: `folder${folders.length + 1}`, name, type, folder: folders.get(folder) ?? null, color, sorting,
      async update(change) { Object.assign(this, change); return this; },
    };
    folders.push(made);
    return made;
  },
};
// Core hands a pack's entry back with every key of its schema, the ones never
// given undefined.
const ENTRY_KEYS = ["folder", "sort", "locked", "ownership"];
const asRead = (stored) =>
  Object.fromEntries(Object.entries(stored).map(([collection, entry]) => [collection, Object.fromEntries(ENTRY_KEYS.map((k) => [k, entry[k]]))]));
globalThis.game = {
  user: { isGM: true },
  packs,
  modules: { get: () => declared },
  system: null,
  folders,
  settings: {
    get: (_scope, key) => (key === "compendiumConfiguration" ? asRead(settings[key]) : settings[key]),
    set: async (_scope, key, value) => void (settings[key] = value),
  },
};
// Core's comparison counts keys before it reads them, so an entry as read is
// never the same as one holding fewer. Foundry 14 answers to two names for it
// and warns on the older; each is counted, so the suite can say which was asked.
const same = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => same(a[k], b[k]));
};
let asked = 0;
let askedOlder = 0;
globalThis.foundry = {
  documents: { collections: { CompendiumCollection: { createCompendium: async ({ label, type }) => makePack(label, type) } } },
  utils: {
    deepClone: (v) => structuredClone(v),
    equals: (a, b) => (asked++, same(a, b)),
    objectsEqual: (a, b) => (askedOlder++, same(a, b)),
  },
};
globalThis.ui = { compendium: { render() {} } };

const { judgeLine, isJudgeLine, libraryPackLabel, importedPacks, lineOfPack, JUDGE_SHELF_OWNERSHIP } = await import("../scripts/lib/library.mjs");
const { ensureLibraryPack } = await import("../scripts/lib/library-target.mjs");
const { BOOKS, bookIsJudges, bookLine } = await import("../scripts/importer/books.mjs");

/* ---------------- the line ---------------- */

check("the ACKS library's Judge line is the segment alone", judgeLine(null), "Judge");
check("a series' Judge line keeps the series", judgeLine("Small Delves"), "Small Delves — Judge");
ok("both are Judge lines", isJudgeLine(judgeLine(null)) && isJudgeLine(judgeLine("Small Delves")));
ok("a series is not", !isJudgeLine("Small Delves") && !isJudgeLine(null) && !isJudgeLine(""));
ok("a series that merely mentions a judge is not", !isJudgeLine("Judge Dread Delves") && !isJudgeLine("The Judge — Delves"));
check("the label carries the line", libraryPackLabel("Actor", judgeLine("Small Delves")), "ACKS Cookbook — Small Delves — Judge — Actor");

/* ---------------- a shelf is closed as it is made ---------------- */

const judges = await ensureLibraryPack("Actor", judgeLine(null));
const shared = await ensureLibraryPack("Actor", null);
const lined = await ensureLibraryPack("JournalEntry", judgeLine("Small Delves"));
check("a Judge's shelf is closed to every player seat, once", calls.filter((c) => c.collection === judges.collection).map((c) => c.configuration), [
  { ownership: { GAMEMASTER: "OWNER", ASSISTANT: "OWNER", TRUSTED: "NONE", PLAYER: "NONE" } },
]);
check("the shared shelf is left to core's default", calls.filter((c) => c.collection === shared.collection), []);
check("a series' Judge shelf is closed too", calls.filter((c) => c.collection === lined.collection).length, 1);
ok("the ownership handed out is a copy", calls[0].configuration.ownership !== JUDGE_SHELF_OWNERSHIP && Object.isFrozen(JUDGE_SHELF_OWNERSHIP));

const before = calls.length;
settings.compendiumConfiguration[judges.collection].ownership = { GAMEMASTER: "OWNER", ASSISTANT: "OWNER", TRUSTED: "OBSERVER", PLAYER: "NONE" };
const again = await ensureLibraryPack("Actor", judgeLine(null));
check("a shelf that exists is found, not made again", again.collection, judges.collection);
check("and what its Judge has since set is left alone", calls.length, before);

/* ---------------- every reader gets the same line back ---------------- */

check("a shelf's line is read back off its label", lineOfPack(lined.collection), "Small Delves — Judge");
check("so is the ACKS Judge shelf's", lineOfPack(judges.collection), "Judge");
check("and the shared shelf has none", lineOfPack(shared.collection), null);
check("the Judge's shelves are the ones recognised", importedPacks().filter(({ line }) => isJudgeLine(line)).map(({ pack }) => pack.collection).sort(),
  [judges.collection, lined.collection].sort());

/* ---------------- a restore closes a shelf again ---------------- */

declared = { packFolders: [{ name: "Extras" }] };
const { restoreCompendiumLibrary } = await import("../scripts/lib/compendium-folders.mjs");
const restore = async () => (await restoreCompendiumLibrary({ confirm: false })).packs;
check("a restore files every shelf", await restore(), 3);
check("and closes the one its Judge had opened", settings.compendiumConfiguration[judges.collection].ownership, { ...JUDGE_SHELF_OWNERSHIP });
const stood = settings.compendiumConfiguration;
check("a second finds every shelf as it would leave it, and files none", await restore(), 0);
ok("and writes nothing", settings.compendiumConfiguration === stood);
settings.compendiumConfiguration[lined.collection].ownership = { ...JUDGE_SHELF_OWNERSHIP, TRUSTED: "OBSERVER" };
check("a shelf opened where it stands is the one the next files", await restore(), 1);
check("and closes", settings.compendiumConfiguration[lined.collection].ownership, { ...JUDGE_SHELF_OWNERSHIP });
check("a shelf in place is compared with what a restore would leave, by the name v14 gives", [asked, askedOlder], [6, 0]);
delete globalThis.foundry.utils.equals;
check("and by the older name where a build has no other", [await restore(), asked, askedOlder], [0, 6, 3]);

/* ---------------- a shelf made under a declared root is filed as it is made ---------------- */

const beside = await ensureLibraryPack("Item", judgeLine("Small Delves"));
const filed = settings.compendiumConfiguration[beside.collection];
check("it joins its line's folder", filed.folder, settings.compendiumConfiguration[lined.collection].folder);
check("and filing it keeps it closed", filed.ownership, { ...JUDGE_SHELF_OWNERSHIP });

/* ---------------- a Judge's shelf sits in a Judge folder inside its series' ---------------- */

const pathOf = (collection) => {
  const names = [];
  for (let f = folders.get(settings.compendiumConfiguration[collection].folder); f; f = f.folder) names.unshift(f.name);
  return names;
};
check("a series' Judge shelf files under the series, then Judge", pathOf(lined.collection), ["Extras", "From your books", "Small Delves", "Judge"]);
check("the library's Judge shelf files under Judge alone", pathOf(judges.collection), ["Extras", "From your books", "Judge"]);
check("the shared shelf files in From your books", pathOf(shared.collection), ["Extras", "From your books"]);

/* ---------------- a restore re-colours this module's own tree ---------------- */

declared = { packFolders: [{ name: "Extras", color: "#8a6d13", sorting: "m" }] };
const books = folders.find((f) => f.name === "From your books");
await books.update({ color: "#123456", sorting: "m" });
await restore();
check("a restore puts back an open folder's colour and sorting", [books.color, books.sorting], ["#8a6d13", "a"]);
check("and gives a Judge folder its own", folders.filter((f) => f.name === "Judge").map((f) => f.color), ["#636466", "#636466"]);

/* ---------------- the registry, held to the data ---------------- */

const JUDGE_KINDS = new Set(["kind.location", "kind.npc", "kind.organisation", "kind.pregen", "kind.domainRecord"]);
const owed = [];
for (const file of fs.readdirSync(path.join(ROOT, "cookbook")).filter((n) => n.endsWith(".json"))) {
  const id = file.replace(/\.json$/, "");
  if (!BOOKS[id]) continue;
  const cb = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", file), "utf8"));
  const keyed = Object.values(cb.entries ?? {}).some((e) => JUDGE_KINDS.has(e?.kind)) || Object.keys(cb.scenes ?? {}).length > 0;
  if (keyed && !bookIsJudges(id)) owed.push(id);
}
check("every shipped book with keyed places, people, organisations or a map is a Judge's book", owed, []);
ok("a rules book is not", !bookIsJudges("rr") && !bookIsJudges("mm") && !bookIsJudges("nothing"));
ok("a Judge's book keeps its series", Object.keys(BOOKS).filter(bookIsJudges).every((id) => judgeLine(bookLine(id)).endsWith("Judge")));

/* ---------------- the flag reaches the book's own ids and no others ---------------- */

const { lineOf, lineOfClaim, bookOfCookbookId, isContentId } = await import("../scripts/importer/importing.mjs");
const index = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", "index.json"), "utf8"));
const strayedContent = [];
const closedContent = [];
const unlinedOfSeries = [];
let fromJudges = 0;
let fromLined = 0;
for (const file of index.content) {
  const cb = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", `${file}.json`), "utf8"));
  for (const [id, e] of Object.entries(cb.entries ?? {})) {
    if (!isContentId(id)) strayedContent.push(id);
    if (bookIsJudges(e?.book)) fromJudges++;
    const line = lineOfClaim(id, e?.book);
    if (isJudgeLine(line)) closedContent.push(id);
    if (bookLine(e?.book)) {
      fromLined++;
      if (line !== bookLine(e.book)) unlinedOfSeries.push(id);
    } else if (line !== null) unlinedOfSeries.push(id);
  }
}
check("every content row carries the content prefix, so the claim rule reaches it", strayedContent, []);
check("no content row files on a Judge's shelf whichever book printed it", closedContent, []);
check("a content row files on its book's series' open shelf, or the library's own where the book has no series", unlinedOfSeries, []);
ok("and at least one content row comes from a Judge's book, so that is tested", fromJudges > 0);
ok("and at least one from a lined book, so the series' shelf is tested", fromLined > 0);
check("a content row with no book named files on the library's own shelf", lineOfClaim("def.class.nobody"), null);
check("a book's own row keeps the book's line as lineOf gives it", lineOfClaim("rr.nothing"), lineOf("rr"));
const strayed = [];
for (const book of index.books) {
  const cb = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", `${book}.json`), "utf8"));
  for (const id of Object.keys(cb.entries ?? {})) if (!id.startsWith(`${book}.`)) strayed.push(id);
}
check("every row of a book's own file carries the book's prefix, so the flag reaches it", strayed, []);
const mixed = index.books.find((b) => bookIsJudges(b) && bookLine(b));
ok("a lined Judge's book's own ids take its series' Judge line", Boolean(mixed) && lineOf(mixed) === judgeLine(bookLine(mixed)), mixed ?? "no lined Judge's book shipped");
/* ---------------- a seat's library is the shelves it opens ---------------- */

const { libraryPacks, libraryDocs, loadLibrary, openPacks, seatOpens, isLibraryPack } = await import("../scripts/lib/library.mjs");
// A shelf as a seat holds it at connect: its index, no document loaded, and
// every read asked of the server recorded.
const reads = [];
const stock = (pack, ids) => {
  let loaded = [];
  pack.index = { size: ids.length };
  Object.defineProperty(pack, "size", { get: () => loaded.length, configurable: true });
  Object.defineProperty(pack, "contents", { get: () => loaded, configurable: true });
  pack.getDocuments = async () => {
    reads.push(pack.collection);
    loaded = ids.map((id) => ({ id, pack: pack.collection }));
    return loaded;
  };
};
for (const pack of packs) stock(pack, pack === judges ? ["j1", "j2"] : pack === shared ? ["s1"] : []);
const isJudges = (pack) => isJudgeLine(lineOfPack(pack.collection));
const seat = (opens) => packs.forEach((pack) => (pack.visible = opens(pack)));
const collections = (list) => list.map((pack) => pack.collection);

seat((pack) => !isJudges(pack));
ok("a seat that cannot open a Judge's shelf does not count it in its library", collections(libraryPacks("Actor")).includes(shared.collection) && !libraryPacks("Actor").some(isJudges));
await loadLibrary(["Actor"]);
ok("a whole load asks the server for no shelf the seat cannot open", reads.includes(shared.collection) && reads.every((c) => !isJudges(packs.get(c))), reads.join(", "));
check("a library read on that seat answers with none of its documents", libraryDocs("Actor").map((d) => d.id), ["s1"]);
ok("a scan of the packs passes it over", !openPacks("Actor").some(isJudges) && openPacks("Actor").includes(shared));
ok("it is still one of the library's shelves", isLibraryPack(judges.collection) && importedPacks().some(({ pack }) => pack === judges));

seat(() => true);
check("a seat that opens every shelf reads the library's own first", libraryPacks("Actor")[0].collection, shared.collection);
ok("and counts the Judge's", collections(libraryPacks("Actor")).includes(judges.collection));
await loadLibrary(["Actor"]);
ok("a whole load takes the Judge's shelf there", reads.includes(judges.collection), reads.join(", "));
check("and a library read answers with both shelves' documents", libraryDocs("Actor").map((d) => d.id).sort(), ["j1", "j2", "s1"]);
ok("a pack that gives no answer counts as open, and only a refusal closes one", seatOpens({}) && seatOpens({ visible: true }) && !seatOpens({ visible: false }));

ok("and the same book's content rows take the series' open line", Boolean(mixed) && lineOfClaim(`${mixed}.room1`, null) === judgeLine(bookLine(mixed)) && lineOfClaim("def.class.anyone", mixed) === bookLine(mixed), mixed ?? "no lined Judge's book shipped");

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("test-judge-shelf: all checks passed");
