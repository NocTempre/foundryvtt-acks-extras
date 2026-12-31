/**
 * Importing runtime: the import-kind tables, repair in place, reimport one shelf, the adventure book steps.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { wireEntryPicker } from "./entry-picker.mjs";
import { BUILDER_DOC_ID } from "../../classes/builder-logic.mjs";
import { templatePartOf, partLeavesWithClass } from "../../classes/registry.mjs";
import { LANGUAGES_DOC_ID } from "../language-binding.mjs";
import { claimIds, stampOf, HAZARD_CLAIM } from "../../lib/source-stamp.mjs";
import { sharedPartsLeft } from "../../classes/template-packages.mjs";
import { keepId, partKeyOf } from "../../lib/kept-ids.mjs";
import { ARB_SOURCE } from "../arb/posts.mjs";
import { PD_SOURCE } from "../pd/posts.mjs";
import { postMonsterClaims } from "./post-monsters-run.mjs";
import { isPoiEntry, isRegionSite, isRegionOverview, isMapPlace, regionPlaceId, keySpacesOf, isKeyedPlace, adventurePlaceId } from "../poi-binding.mjs";
import { isOrganisationRow, isStrengthGridRow } from "../faction-binding.mjs";
import { isSceneExtraction, isZoneRow, isLinkRow, isRegionOutput, isRegionInput } from "../scene-binding.mjs";
import { BOOKS, bookIsJudges } from "../books.mjs";
import { tableDocs } from "../table-press.mjs";
import { ABILITY_VOCAB_DOC_ID } from "../ability-vocab-binding.mjs";
import { WEAPON_LISTS_DOC_ID, WEAPON_PROSE_DOC_ID } from "../weapon-binding.mjs";
import { ITEM_TYPE, SELECTION_VOCAB_DOC } from "../../lib/vocab.mjs";
import { MAGIC_ITEM_DOC_ID } from "../../lib/rules/table-ids.mjs";
import { ownerOfClaim, rebuildVerdict } from "../rebuild-guard.mjs";
import { ancestorsOf, groupBookOf } from "../import-kinds.mjs";
import { GM_STEPS, runImportEverything, tablesInHand, runClosingSteps } from "../getting-started.mjs";
import { getLayer, present as tablesPresent, PRIORITY } from "../../lib/tables.mjs";
import { WEAPON_TABLE } from "../weapon-tables.mjs";
import { ARMOR_TABLE } from "../armor-tables.mjs";
import * as services from "../../lib/services.mjs";
import { ADVENTURE_TYPE, ourPacksOfType } from "../../lib/imported-items.mjs";
import { bookAdventureCookbookId } from "../adventure-binding.mjs";
import { escape as esc } from "../../lib/util.mjs";
import { rulesPack } from "../../lib/library.mjs";
import { refreshImportedCalendar } from "../../lib/world-calendar.mjs";
import {
  FOLDER_NAME, lineOf, bookOfCookbookId, data, ctx, cookbookEntry, bookOf, bookLabel, api, claimedId, playersCharacter, actorKindOf, isAbilityEntry,
  classEntries, vehicleEntries, entriesOfKind, merchandiseEntries, variationEntries, trapEntries, spellEntries, abilityEntries, cookbookEquipmentIds,
  statLinePlace,
} from "./state.mjs";
import { bookVerified, verifiedBook, verifyBooks } from "../open-books.mjs";
import {
  folderCache, packCache, packLabel, forgetImportedIndex, importedDocs, deleteImported, forgetLibrary, heldDocs, actorEntriesAcrossBooks, ITEM_SHELF,
  LISTED_SHELF, shelfKeyOf,
} from "./target.mjs";
import { refusedByRun } from "../import-run.mjs";
import { noticingOwed, takingTables } from "./read.mjs";
import { claimMergedFamilies } from "./family-claims.mjs";
import { keepGoods, noteWiped, placeStays, settleWiped } from "./wiped.mjs";
import { postClassClaims } from "./post-classes-run.mjs";
import { journalBound } from "./adventure-places.mjs";
import { bookCensus, takeOutMaps } from "./adventure-maps.mjs";
import { ownMaps, resettingMaps, splitMaps } from "./map-reset.mjs";
import { magicItemEntries } from "./magic-items.mjs";
import { doorEntries } from "./door-types.mjs";
import { BOOK_ART_SOURCE } from "./book-art.mjs";
import { importMany } from "./actor-import.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { notice } from "../notice.mjs";

/* -------------------------------------------- */
/*  Which book prints a table shelf             */
/* -------------------------------------------- */

/** The book a ruledata document's first table is read from. */
const tableDocBook = (docId) => tableDocs().find((t) => t.docId === docId)?.book ?? null;

/**
 * The book that prints each table shelf (`priced` is the Equipment shelf's price
 * list): a table's rows carry no book on their ids, so a book repair finds them here.
 */
export const TABLE_BOOKS = {
  Weapons: () => WEAPON_TABLE.book,
  Armor: () => ARMOR_TABLE.book,
  priced: () => WEAPON_TABLE.book,
  Languages: () => tableDocBook(LANGUAGES_DOC_ID),
  Races: () => tableDocBook(BUILDER_DOC_ID),
  [LISTED_SHELF]: () => tableDocBook(MAGIC_ITEM_DOC_ID),
};

/** The book that prints a table shelf's rows, or null. */
const tableBookOf = (shelf) => TABLE_BOOKS[shelf]?.() ?? null;

/** The items every open or closed book introduces, as `[id, entry]` rows: a source of the entry picker. */
const adventureItemEntries = () => [...entriesOfKind(data.books, "kind.adventureItem")];

/* -------------------------------------------- */
/*  Repair: delete what the import made, and    */
/*  import it again                             */
/* -------------------------------------------- */

/** The document types a repair deletes and the import makes again. A map comes back out of its book's Adventure (`resettingMaps`). */
const REPAIRED_TYPES = ["Actor", "Item", "JournalEntry", "RollTable", ADVENTURE_TYPE];

/** @typedef {{type: string, doc: {id: string, getFlag: (scope: string, key: string) => unknown}}} Row a document of the import's, with its type */

/**
 * What a repair deletes of a scope, by type, and how many documents of the scope it leaves because nothing open on this
 * seat makes them again. Only the import's own documents are looked at (`importedDocs`, `isOwnMap`).
 * A document several books made is taken only where each of them can make its part again, and one a place made for itself
 * only with its place (`placeStays`).
 * @param {(claim: string, doc: object) => boolean} inScope of a document's own claim
 * @returns {Promise<{gone: Map<string, object[]>, left: number}>}
 */
async function ownDocs(inScope) {
  const claims = (/** @type {Row} */ { doc }) => /** @type {string[]} */ (claimIds(doc.getFlag(MODULE_ID, "cookbook")));
  const all = /** @type {Row[]} */ ([]);
  for (const type of REPAIRED_TYPES) for (const doc of /** @type {Row["doc"][]} */ (await importedDocs(type))) all.push({ type, doc });
  const found = /** @type {Row[]} */ ([...all.filter(({ doc }) => inScope(claimedId(doc), doc)), ...ownMaps(inScope)]);
  const bookOn = ({ doc }) => stampOf(doc)?.book;
  await verifyBooks(found.flatMap((row) => claims(row).map((id) => ownerOf(id, bookOn(row)).book)));
  const posts = found.some((row) => [ARB_SOURCE, PD_SOURCE].includes(bookOn(row))) ? new Set([...(await postClassClaims()), ...(await postMonsterClaims())]) : new Set();
  const made = found.filter((row) => claims(row).every((id) => posts.has(id) || rebuildable(id, bookOn(row))));
  const taken = new Set(made);
  const stay = new Set(all.filter((row) => !taken.has(row)).flatMap(claims));
  const takes = made.filter(({ doc }) => !placeStays(claimedId(doc), stay));
  const gone = Map.groupBy(takes, ({ type }) => type);
  return { gone: new Map([...gone].map(([type, rows]) => [type, rows.map(({ doc }) => doc)])), left: found.length - takes.length };
}

/** @type {(claim: string) => string} The step of a repair that makes a claim again, "" for a claim no kind owns. The rules tables' rows are written by the step that applies them. */
const stepMaking = (claim) => {
  const chain = /** @type {{owns: (claim: string) => boolean, chain: string}[]} */ (/** @type {unknown} */ (IMPORT_KINDS)).find(({ owns }) => owns(claim))?.chain ?? "";
  return chain === "stepTables" ? "stepTablesApply" : chain;
};

/** The bundles in the world's compendia that are not the import's, which may link what the import made. */
const judgesBundles = async () => {
  const ours = new Set(ourPacksOfType("Item"));
  const theirs = game.packs.filter((pack) => pack.documentName === "Item" && pack.metadata.packageType === "world" && !ours.has(pack));
  return (await Promise.all(theirs.map((pack) => pack.getDocuments({ type: ITEM_TYPE.bundle })))).flat();
};

/**
 * Deletes what `ownDocs` found, and the starting templates built for each class among it, with the shared parts nothing that stays links. The ids that do not follow
 * from a claim, a page's, a template's and the number of a place's own item, are kept for what the import makes in their
 * place (`keepId`, `keepGoods`). What goes is noted first, so an import that is cut off still knows it.
 * @param {Map<string, object[]>} gone
 * @param {{saved: boolean}} run whether an import that can be gone on with makes them again
 */
async function wipe(gone, { saved }) {
  keepGoods(gone.get("Item") ?? []);
  for (const journal of gone.get("JournalEntry") ?? []) for (const page of journal.pages) keepId(claimedId(page), page.id);
  const uuids = new Set((gone.get("Item") ?? []).map((doc) => doc.uuid));
  const goes = (/** @type {object} */ doc) => /** @type {boolean} */ (partLeavesWithClass(doc, (uuid) => uuids.has(uuid)));
  const parts = /** @type {Map<string, object[]>} */ (new Map());
  const taken = new Set([...gone.values()].flat().map((doc) => doc.uuid));
  const staying = /** @type {object[]} */ ([...(await judgesBundles())]);
  for (const type of ["Item", "RollTable", "Actor", "JournalEntry"]) {
    const held = (await Promise.all(ourPacksOfType(type).map((pack) => heldDocs(pack)))).flat();
    if (["Item", "RollTable"].includes(type)) parts.set(type, held.filter(goes));
    staying.push(...[...held, ...game.collections.get(type)].filter((doc) => !taken.has(doc.uuid) && !goes(doc)));
  }
  staying.push(...game.scenes);
  const shelved = staying.filter((doc) => doc.pack && doc.documentName === "Item");
  const copies = await sharedPartsLeft(shelved, staying);
  for (const part of [...parts.values()].flat()) keepId(partKeyOf(part), part.id);
  for (const { doc, key } of copies) keepId(key, doc.id);
  parts.get("Item").push(...copies.map(({ doc }) => doc));
  await noteWiped([...gone.values()].flat(), { saved, stepOf: stepMaking });
  for (const [type, docs] of parts) await deleteImported(type, docs);
  for (const [type, docs] of gone) await deleteImported(type, docs);
  forgetLibrary();
}

/**
 * Asks before a repair, saying what is lost.
 * @param {string|null} what the scope, as the window names it; null for the rules tables alone
 * @param {{n?: number, left?: number, tables?: boolean, more?: boolean}} counts `more` where the import that follows reaches past the scope
 * @returns {Promise<boolean>}
 */
function confirmRepair(what, { n = 0, left = 0, tables = false, more = false }) {
  const say = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ words = {}) => game.i18n.format(`${LANG_PREFIX}.ui.${key}`, words);
  const lines = [more && say("repairMore"), n && say("repairLoses"), tables && say("repairTables"), say("repairKeeps"), n && say("repairSave"), left && say("reimportLeft", { n: left })];
  return confirmDelete({
    title: say("repairTitle"), text: what === null ? say("repairTablesOnly") : say("repairWhat", { what, n }), yes: say("repairGo"), always: true,
    html: lines.filter(Boolean).map((line) => `<p>${esc(line)}</p>`).join(""),
  });
}

/**
 * Repairs a scope: asks once, deletes the import's own documents in it, then imports everything the open books make and
 * the world lacks. The delete is the import's first act, so a browser closed on it finds the import to go on with.
 * @param {string} what the scope, as the window names it
 * @param {(claim: string, doc: object) => boolean} inScope
 * @param {{tables?: boolean}} [opts] whether the rules tables go back to the book too
 * @returns {Promise<{replaced: number, left: number}|null>} null where the Judge said No
 */
async function repair(what, inScope, { tables = false } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmOverwrites"));
  if (refusedByRun()) return null;
  await claimMergedFamilies();
  const { gone, left } = await ownDocs(inScope);
  const n = [...gone.values()].flat().length;
  if (!(await confirmRepair(what, { n, left, tables, more: !tables }))) return null;
  const maps = splitMaps(gone);
  const run = () => resettingMaps(maps, { isOpen: bookVerified, takeOut: takeOutMaps }, (reset) => runImportEverything(null, { first: () => wipe(gone, { saved: true }), last: reset, tables }));
  await (tables ? takingTables(run) : run());
  return { replaced: n, left };
}

/**
 * Imports the ticked entries alone, in the chain's order, then what the chain makes of them: a class's price and starting
 * templates, a creature behind an ability.
 * @param {{key: string, id: string}[]} picked
 */
async function importTicked(picked) {
  const ids = Map.groupBy(picked, ({ key }) => key);
  const at = ({ chain }) => GM_STEPS.findIndex(([key]) => key === chain);
  for (const src of ENTRY_SOURCES.filter(({ key }) => ids.has(key)).sort((a, b) => at(a) - at(b))) {
    const only = ids.get(src.key).map(({ id }) => id);
    if (src.refill) await api()[src.refill]({ only: new Set(only) });
    else if (src.idsRefill) await api()[src.idsRefill](only);
    else await importMany(only, game.i18n.localize(`${LANG_PREFIX}.ui.cookbookWorking`));
  }
  await api().cookbookImportTables(null, { phase: "apply", read: await tablesInHand() });
  await runClosingSteps();
}

/* -------------------------------------------- */
/*  Reimport one shelf                          */
/* -------------------------------------------- */

/**
 * Which importer refills each top-level shelf (`ITEM_SHELF` says which id
 * namespaces land on which shelf). Every importer here is dedup-driven, so it
 * also imports whatever of its domain the world never held. See
 * docs/importer/DECISIONS.md, "Three controls, not twenty-one".
 */
export const SHELF_REFILL = {
  // A book run that needs several runs them in this order: the import chain's,
  // except that merchandise precedes traps.
  Proficiencies: "cookbookImportAbilities",
  "Class Powers": "cookbookImportAbilities",
  Drawbacks: "cookbookImportAbilities",
  Skills: "cookbookImportAbilities",
  Equipment: "importAllEquipment",
  Weapons: "importWeapons",
  Armor: "importArmor",
  Variations: "importVariations",
  Merchandise: "importMerchandise",
  Traps: "importTraps",
  Spells: "importSpells",
  Classes: "importClasses",
  Languages: "cookbookImportTables",
  Races: "cookbookImportTables",
  [LISTED_SHELF]: "importMagicRows",
};

/** id namespaces that file onto a shelf, read off the shelf table itself. */
const shelfPrefixes = (shelf) =>
  Object.entries(ITEM_SHELF)
    .filter(([, name]) => name === shelf)
    .map(([prefix]) => prefix);

/** Every shelf that can be rebuilt on its own, in shelf order. */
export const reimportableShelves = () =>
  [...new Set(Object.values(ITEM_SHELF))].filter((shelf) => SHELF_REFILL[shelf] && shelfPrefixes(shelf).length).sort();

/**
 * GM: repair ONE top-level shelf (`repair`), which holds an animal of the equipment list too, though it is an actor.
 * Without a shelf it asks for one, or for a book or the rules tables.
 * @param {string} [shelf] a name from `reimportableShelves()`
 */
export async function cookbookReimportShelf(shelf = null) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmOverwrites"));
  if (!shelf) {
    const groups = rebuildOptions();
    const optionsOf = (rows) => rows.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
    return foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.localize(`${LANG_PREFIX}.ui.reimportTitle`) },
      classes: ["acks-ui", "acks-extras", "acks-extras-importer-dialog"],
      content: `<p class="notes">${game.i18n.localize(`${LANG_PREFIX}.ui.repairPickHint`)}</p>
        <div class="form-group"><label>${game.i18n.localize(`${LANG_PREFIX}.ui.reimportPick`)}</label>
        <select name="pick">
          ${groups.map((g) => `<optgroup label="${esc(g.label)}">${optionsOf(g.options)}</optgroup>`).join("")}
        </select></div>`,
      ok: {
        label: game.i18n.localize(`${LANG_PREFIX}.ui.reimportGo`),
        callback: (event, button) => runRebuildPick(button.form.elements.pick.value),
      },
    });
  }
  if (!SHELF_REFILL[shelf]) return notifyGuidance("warn", notice("shelfNotAlone", { shelf }));
  const prefixes = shelfPrefixes(shelf);
  return repair(shelf, (claim) => prefixes.some((prefix) => claim.startsWith(`${prefix}.`)));
}

/**
 * What a rebuild control offers, in groups: every shelf that can be rebuilt
 * on its own, every
 * book open on this seat with something to rebuild, and the rules tables,
 * which are no shelf: their options put every table, or one document's alone,
 * back to the book (`repairTables`). An
 * option's `value` is `<kind>:<id>`, which `runRebuildPick` dispatches on. The
 * Reimport One Shelf dialog and the import manager's Rebuild tab both draw
 * from here.
 * @returns {{key: string, label: string, options: {value: string, label: string}[]}[]}
 */
export function rebuildOptions() {
  const t = (key, data) => (data ? game.i18n.format(`${LANG_PREFIX}.ui.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.ui.${key}`));
  const shelves = reimportableShelves().map((n) => ({ value: `shelf:${n}`, label: n }));
  const books = reimportableBooks().map((b) => ({ value: `book:${b.id}`, label: b.label }));
  const tables = [
    { value: "tables:", label: t("reimportTablesAll") },
    ...tableDocs()
      .map(({ docId }) => docId)
      .sort()
      .map((docId) => ({ value: `tables:${docId}`, label: t("reimportTablesOne", { doc: docId }) })),
  ];
  return [
    { key: "shelves", label: t("reimportGroupShelves"), options: shelves },
    ...(books.length ? [{ key: "books", label: t("reimportGroupBooks"), options: books }] : []),
    { key: "tables", label: t("reimportGroupTables"), options: tables },
  ];
}

/**
 * Runs one `rebuildOptions` value: repairs a shelf or a book, or puts the rules tables, all or one document's, back to
 * the book.
 * @param {string} value
 */
export function runRebuildPick(value) {
  const [kind, ...rest] = /** @type {string} */ (value).split(":");
  const picked = rest.join(":");
  if (kind === "tables") return repairTables(picked);
  return kind === "book" ? cookbookReimportBook(picked) : cookbookReimportShelf(picked);
}

/**
 * Reads the rules tables again and writes the book's rows over every change to them.
 * @param {string} docId one document's, or "" for all
 */
async function repairTables(docId) {
  if (!(await confirmRepair(null, { tables: true }))) return null;
  return takingTables(() => api().cookbookImportTables(docId ? [docId] : null));
}

/** GM: repair everything the import made from the books open on this seat, the rules tables included (`repair`). */
export const cookbookReimportEverything = () => repair(game.i18n.localize(`${LANG_PREFIX}.ui.repairAllBooks`), () => true, { tables: true });

/**
 * Every book open on this seat with something in the cookbook to rebuild,
 * labelled, in label order. A book that is not open is not offered: a reimport
 * deletes first, and what nothing can read back would stay deleted.
 */
export const reimportableBooks = () => {
  const withContent = new Set(data.books.keys());
  for (const cb of data.content.values()) for (const e of Object.values(cb.entries ?? {})) if (e.book) withContent.add(e.book);
  return [...withContent]
    .filter((id) => BOOKS[id] && ctx?.sessionDocs?.has(id))
    .map((id) => ({ id, label: BOOKS[id]?.label ?? id }))
    .sort((a, b) => a.label.localeCompare(b.label));
};

/**
 * GM: repair everything the import made from ONE book (`repair`). A document another book took over is that book's.
 * @param {string} bookId a key of BOOKS, open on this seat.
 */
export async function cookbookReimportBook(bookId) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmOverwrites"));
  const label = BOOKS[bookId]?.label ?? bookId;
  if (!(await verifiedBook(bookId))) {
    return notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.reimportNotConnected`, { book: label })}`);
  }
  return repair(label, (claim, doc) => ownerOf(claim, stampOf(doc)?.book).book === bookId);
}

/**
 * Every adventure book open on this seat with a cookbook, labelled, in label
 * order, each with what the library holds of its Adventure (`bookCensus`).
 * What a control that rebuilds or repairs an adventure book offers.
 * @returns {Promise<{id: string, label: string, census: {adventure: object|null}}[]>}
 */
export async function adventureBooks() {
  const rows = [];
  for (const id of Object.keys(BOOKS)) {
    if (!bookIsJudges(id) || !ctx?.sessionDocs?.has(id) || !data.books.has(id)) continue;
    rows.push({ id, label: bookLabel(id), census: await bookCensus(id) });
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * GM: repair everything the import made from ONE adventure book (`cookbookReimportBook`).
 * @param {string} bookId a Judge's book of BOOKS, open on this seat.
 */
export async function cookbookReimportAdventure(bookId) {
  if (bookIsJudges(bookId) && data.books.has(bookId)) return cookbookReimportBook(bookId);
  return notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.reimportAdventureNotJudges`, { book: bookLabel(bookId) })}`);
}

/* -------------------------------------------- */
/*  (Re)import individual entries               */
/* -------------------------------------------- */

/**
 * The loaded entry a claim names, under the claim itself or a dot-ancestor of
 * it (a row filed beneath its entry), or null.
 */
const entryUnder = (claim) => {
  for (const id of ancestorsOf(claim)) {
    const found = cookbookEntry(id);
    if (found) return found;
  }
  return null;
};

/** Whether a found entry is a row of a book's own cookbook, as opposed to a content row. */
const isOwnRow = (found) => !!found && [...data.books.values()].includes(found.cb);

/** The book the entry a claim names is read from, or undefined where it names none. */
const entryBookOf = (claim) => bookOf(entryUnder(claim)) ?? undefined;

/**
 * `owns` for a kind that is a family of entries: the claim is no row of a
 * printed table, the entry it names is a row of a book's own cookbook (`own`)
 * or of a content cookbook, and `is(entry, found)` accepts it.
 */
const ownsEntry = (own, is) => (claim) => {
  if (tableShelfOfClaim(claim)) return false;
  const found = entryUnder(claim);
  return !!found && isOwnRow(found) === own && is(found.entry, found);
};

/** The `is` of `ownsEntry` for entries of the given kinds. */
const ofKinds = (...kinds) => (entry) => kinds.includes(entry.kind);

/** The `[claim, entry]` rows of the books' own cookbooks that `is(entry, claim, entries)` accepts. */
const bookRows = (is) =>
  [...data.books.values()].flatMap((cb) => Object.entries(cb.entries ?? {}).filter(([id, e]) => is(e, id, cb.entries ?? {})));

/**
 * Every importable entry, grouped by the run that rebuilds one. `refill`
 * names the api function; every importer named here takes `only`, the ids to
 * consider. Monsters name no refill — `importMany` already takes an explicit
 * id list. Weapons, armor and the price list are built from whole printed
 * tables rather than an entry apiece, so they stay with the shelf rebuild
 * instead. Rules tables carry no `type` and an `idsRefill` instead of a
 * `refill`: they live in the ruledata store, merge rather than replace, and
 * there is nothing to delete before re-reading one. See
 * docs/importer/DECISIONS.md, "Rules tables join the entry picker as
 * documents, not as tables".
 *
 * Each source is also a kind in the declaration `IMPORT_KINDS` (`import-kinds.mjs`
 * lists the fields): `owns`, `book` and `make` say which claims it owns, which
 * book each is read from and which run re-creates it, and `make.run` is
 * `refill`, else `idsRefill`, else `importMany`.
 */
export const ENTRY_SOURCES = [
  {
    key: "Monsters",
    type: "Actor",
    refill: null,
    entries: () => actorEntriesAcrossBooks().rows.map((r) => [r.id, r.entry]),
    owns: ownsEntry(true, (e) => actorKindOf(e)),
    book: entryBookOf,
    make: { run: "importMany", takes: ["ids"], whole: "cookbookImportMonsters" },
    own: true,
    chain: "stepMonsters",
  },
  {
    key: "Abilities",
    type: "Item",
    refill: "cookbookImportAbilities",
    entries: () => [...abilityEntries()],
    owns: ownsEntry(false, (e) => isAbilityEntry(e)),
    book: entryBookOf,
    make: { run: "cookbookImportAbilities", takes: ["only"] },
    shelves: ["Proficiencies", "Class Powers", "Drawbacks", "Skills"],
    chain: "stepAbilities",
  },
  {
    key: "Classes",
    type: "Item",
    refill: "importClasses",
    entries: () => [...classEntries()],
    owns: ownsEntry(false, ofKinds("kind.class")),
    book: entryBookOf,
    make: { run: "importClasses", takes: ["only"] },
    shelves: ["Classes"],
    chain: "stepClasses",
  },
  {
    key: "Equipment",
    type: "Item",
    // An animal is an equipment entry filed as a creature, so its document is an Actor.
    asCreature: true,
    refill: "importAllEquipment",
    entries: () => cookbookEquipmentIds().map((id) => [id, cookbookEntry(id)?.entry ?? {}]),
    owns: ownsEntry(false, ofKinds("kind.equipment")),
    book: entryBookOf,
    make: { run: "importAllEquipment", takes: ["only"] },
    shelves: ["Equipment"],
    chain: "stepEquipment",
  },
  {
    key: "Traps",
    type: "Item",
    refill: "importTraps",
    entries: () => [...trapEntries()],
    owns: ownsEntry(false, ofKinds("kind.trap")),
    book: entryBookOf,
    make: { run: "importTraps", takes: ["only"] },
    shelves: ["Traps"],
    chain: "stepTraps",
  },
  // A book's own items stand in its folder, on no cookbook shelf: a source
  // with no `shelves` is one a book repair takes where `refillShelfOf` answers nothing.
  {
    key: "BookItems",
    type: "Item",
    refill: "cookbookImportAdventureItems",
    entries: () => adventureItemEntries(),
    owns: ownsEntry(true, ofKinds("kind.adventureItem")),
    book: entryBookOf,
    make: { run: "cookbookImportAdventureItems", takes: ["only", "books"] },
    own: true,
    chain: "stepAdventureItems",
  },
  // A book's magic items stand in its folder of their category, on no cookbook
  // shelf, as a book's own items do.
  {
    key: "MagicItems",
    type: "Item",
    refill: "cookbookImportMagicItems",
    entries: () => magicItemEntries(),
    owns: ownsEntry(true, ofKinds("kind.magicItem")),
    book: entryBookOf,
    make: { run: "cookbookImportMagicItems", takes: ["only", "books"] },
    own: true,
    chain: "stepMagicItems",
  },
  {
    key: "Doors",
    type: "Item",
    refill: "importBookDoors",
    entries: () => doorEntries(),
    owns: ownsEntry(true, ofKinds("kind.door")),
    book: entryBookOf,
    make: { run: "importBookDoors", takes: ["only", "books"] },
    own: true,
    chain: "stepDoorTypes",
  },
  {
    key: "Spells",
    type: "Item",
    refill: "importSpells",
    entries: () => [...spellEntries()],
    owns: ownsEntry(false, ofKinds("kind.spell")),
    book: entryBookOf,
    make: { run: "importSpells", takes: ["only"] },
    shelves: ["Spells"],
    chain: "stepSpells",
  },
  {
    key: "Variations",
    type: "Item",
    refill: "importVariations",
    entries: () => [...variationEntries()],
    owns: ownsEntry(false, ofKinds("kind.variation")),
    book: entryBookOf,
    make: { run: "importVariations", takes: ["only"] },
    shelves: ["Variations"],
    chain: "stepVariations",
  },
  {
    key: "Vehicles",
    type: "Actor",
    refill: "importVehicles",
    entries: () => [...vehicleEntries()],
    owns: ownsEntry(false, ofKinds("kind.vehicle")),
    book: entryBookOf,
    make: { run: "importVehicles", takes: ["only"] },
    chain: "stepVehicles",
  },
  // The demand entry is no row of its own: it appends onto the goods, and the
  // goods' run reads it, so only the merchandise table is offered; the kind
  // owns the demand entry's claim all the same.
  {
    key: "Merchandise",
    type: "Item",
    refill: "importMerchandise",
    entries: () => [...merchandiseEntries("kind.merchandise")],
    owns: ownsEntry(false, ofKinds("kind.merchandise", "kind.merchandiseDemand")),
    book: entryBookOf,
    make: { run: "importMerchandise", takes: ["only"] },
    shelves: ["Merchandise"],
    chain: "stepMerchandise",
  },
  {
    key: "Tables",
    type: null,
    idsRefill: "cookbookImportTables",
    owns: (claim) => tableDocs().some((t) => t.docId === claim),
    book: (claim) => tableDocBook(claim),
    make: { run: "cookbookImportTables", takes: ["ids"] },
    chain: "stepTables",
    // A ruledata document's row names the document and cites the pages its
    // extractions read; the store's unit is the document, so its tables are not
    // offered separately. Present means the world layer holds it.
    entries: () => tableDocs().map(({ docId, pages }) => [docId, { name: docId, cite: pages }]),
    present: (docId) => !!getLayer(docId, PRIORITY.WORLD),
  },
  // A book's art table, one claim per book with art, in the ruledata store as the rules tables are.
  BOOK_ART_SOURCE,
];

/**
 * A table shelf as a kind: the rows of a printed table (a weapon, an armour
 * row, a price-list row, a language, a race). Its rows carry no entry and no
 * book on their ids, so it owns them by namespace (`tableShelfOfClaim`) and
 * reads the book from the table's extraction (`TABLE_BOOKS`). A book scope does not
 * name them today.
 */
const tableShelfKind = (key, shelf, { shelves, make, chain }) => ({
  key,
  type: "Item",
  entries: () => [],
  owns: (claim) => tableShelfOfClaim(claim) === shelf,
  book: () => tableBookOf(shelf) ?? undefined,
  books: () => [tableBookOf(shelf)].filter(Boolean),
  make,
  shelves,
  chain,
});

/** Whether an entry is a place the places step writes as an Actor: a keyed place, a point of interest, a region row or map place. */
const isPlaceEntry = (e, id, entries) => isPoiEntry(e) || isRegionSite(e) || isRegionOverview(e) || isMapPlace(e) || isKeyedPlace(e, id, keySpacesOf(entries));

/** Whether an entry is a page of a book journal (`journalBound`). */
const isPageEntry = (e, id, entries) => journalBound(e, id, keySpacesOf(entries));

const placeEntryOwned = ownsEntry(true, (e, found) => isPlaceEntry(e, found.id, found.cb.entries ?? {}));
const pageEntryOwned = ownsEntry(true, (e, found) => isPageEntry(e, found.id, found.cb.entries ?? {}));

/** The place a claim of the places step stands under: its own, or a stat-line creature's (`statLinePlace`). */
const placeStemOf = (/** @type {unknown} */ claim) => statLinePlace(String(claim)) || String(claim);

/**
 * Whether a claim is a place the places step writes: a place entry, a
 * quarter's place, a region's place, the place a book's keyed areas nest under
 * (these three of a loaded book only), or the creature made from a place's own
 * stat line. The nesting place of a
 * book read from another game is written by that book's own import, and is
 * owned by no kind.
 */
const isPlaceClaim = (claim) => {
  const stem = placeStemOf(claim);
  const book = bookOfCookbookId(stem);
  if (data.books.has(book)) {
    if (stem.startsWith(`${book}.district.`) || stem === regionPlaceId(book)) return true;
    if (stem === adventurePlaceId(book)) return true;
  }
  return placeEntryOwned(stem);
};

/**
 * Whether a claim is a journal of a loaded book (`journalCookbookId`): a
 * journal holds a group's pages and no row names it.
 */
const isJournalClaim = (claim) => {
  const book = bookOfCookbookId(claim);
  return data.books.has(book) && String(claim).startsWith(`${book}.journal-`);
};

/**
 * Whether a cookbook scene row is one the scenes step reads: a map's extraction,
 * a region's output, a zone laid over one, or a link between maps. A picture of
 * a region's output is an extraction too, but no scene of its own.
 */
const isSceneRow = (row) => (isSceneExtraction(row) && !isRegionInput(row.scene)) || isRegionOutput(row?.scene) || isZoneRow(row) || isLinkRow(row);

/** The `[claim, row]` pairs of every book's scene rows. */
const sceneRows = () => [...data.books.values()].flatMap((cb) => Object.entries(cb.scenes ?? {}).filter(([, row]) => isSceneRow(row)));

/** The book an Adventure's own run reads: a Judge's book with a cookbook. */
const judgesBookIds = () => [...data.books.keys()].filter((id) => bookIsJudges(id));

/**
 * The kinds the table shelves are: each is the rows of one printed table.
 * `importAllEquipment` writes the weapon, armour and price-list tables itself,
 * so the chain runs them as the equipment step.
 */
const TABLE_SHELF_KINDS = [
  tableShelfKind("Weapons", "Weapons", {
    shelves: ["Weapons"],
    make: { run: "importWeapons", takes: [], whole: "importAllEquipment" },
    chain: "stepEquipment",
  }),
  tableShelfKind("Armor", "Armor", {
    shelves: ["Armor"],
    make: { run: "importArmor", takes: [], whole: "importAllEquipment" },
    chain: "stepEquipment",
  }),
  tableShelfKind("PriceList", "priced", {
    shelves: ["Equipment"],
    make: { run: "importAllEquipment", takes: [] },
    chain: "stepEquipment",
  }),
  tableShelfKind("Languages", "Languages", {
    shelves: ["Languages"],
    make: { run: "cookbookImportTables", takes: ["ids"] },
    chain: "stepTables",
  }),
  tableShelfKind("Races", "Races", {
    shelves: ["Races"],
    make: { run: "cookbookImportTables", takes: ["ids"] },
    chain: "stepTables",
  }),
  tableShelfKind("MagicRows", LISTED_SHELF, {
    shelves: [LISTED_SHELF],
    make: { run: "importMagicRows", takes: [] },
    chain: "stepMagicItems",
  }),
];

/**
 * The kinds an adventure book's run reads beyond its creatures and items (the
 * `Monsters` and `BookItems` sources above): its pages, its places, its
 * organisations, its market grids, its domain records, its roll tables, its maps and its Adventure.
 * Each is a book's own rows (`own`).
 */
const BOOK_STEP_KINDS = [
  {
    key: "Journals",
    type: "JournalEntry",
    entries: () => bookRows(isPageEntry),
    owns: (claim) => isJournalClaim(claim) || pageEntryOwned(claim),
    book: (claim) => (isJournalClaim(claim) ? bookOfCookbookId(claim) : entryBookOf(claim)),
    make: { run: "cookbookImportJournals", takes: ["books"] },
    own: true,
    chain: "stepJournals",
  },
  {
    key: "Places",
    type: "Actor",
    entries: () => bookRows(isPlaceEntry),
    owns: isPlaceClaim,
    book: (claim) => entryBookOf(placeStemOf(claim)) ?? bookOfCookbookId(placeStemOf(claim)),
    make: { run: "cookbookImportPoiPlaces", takes: ["books", "ids"] },
    own: true,
    chain: "stepPoi",
  },
  {
    key: "Organisations",
    type: "Actor",
    entries: () => bookRows((e) => isOrganisationRow(e) || isStrengthGridRow(e)),
    owns: ownsEntry(true, (e) => isOrganisationRow(e) || isStrengthGridRow(e)),
    book: entryBookOf,
    make: { run: "cookbookImportFactions", takes: ["books"] },
    own: true,
    chain: "stepFactions",
  },
  // A market grid and its records write onto the places; they own no document.
  {
    key: "Markets",
    type: null,
    entries: () => bookRows(ofKinds("kind.marketGrid", "kind.marketRecord")),
    owns: ownsEntry(true, ofKinds("kind.marketGrid", "kind.marketRecord")),
    book: entryBookOf,
    make: { run: "cookbookImportMarketProfiles", takes: ["books"] },
    own: true,
    chain: "stepMarkets",
  },
  // A domain record is the domain actor made from it.
  {
    key: "Domains",
    type: "Actor",
    entries: () => bookRows(ofKinds("kind.domainRecord")),
    owns: ownsEntry(true, ofKinds("kind.domainRecord")),
    book: entryBookOf,
    make: { run: "cookbookImportDomains", takes: ["books"] },
    own: true,
    chain: "stepDomains",
  },
  {
    key: "RollTables",
    type: "RollTable",
    entries: () => bookRows(ofKinds("kind.rolltable")),
    owns: ownsEntry(true, ofKinds("kind.rolltable")),
    book: entryBookOf,
    make: { run: "cookbookImportRollTables", takes: ["books"] },
    own: true,
    chain: "stepRollTables",
  },
  // A map's rows sit in the book's `scenes`, not its entries; the links step follows the maps.
  {
    key: "Scenes",
    type: "Scene",
    entries: () => sceneRows(),
    // A scene held under a picture's old id is still the scenes step's.
    owns: (claim) => {
      const row = data.books.get(bookOfCookbookId(claim))?.scenes?.[claim];
      return isSceneRow(row) || isRegionInput(row?.scene);
    },
    book: (claim) => bookOfCookbookId(claim),
    make: { run: "cookbookImportScenes", takes: ["books"] },
    own: true,
    chain: "stepScenes",
  },
  // A book's Adventure is one document per Judge's book, and no register row names it.
  {
    key: "Adventures",
    type: ADVENTURE_TYPE,
    entries: () => judgesBookIds().map((id) => [bookAdventureCookbookId(id), { name: bookLabel(id) }]),
    owns: (claim) => {
      const book = bookOfCookbookId(claim);
      return bookIsJudges(book) && data.books.has(book) && claim === bookAdventureCookbookId(book);
    },
    book: (claim) => bookOfCookbookId(claim),
    books: () => judgesBookIds(),
    make: { run: "cookbookImportAdventures", takes: ["books"] },
    own: true,
    chain: "stepAdventures",
  },
];

/**
 * Every kind of document the importer makes, one declaration (`import-kinds.mjs`
 * lists the fields): the entry sources, the table shelves and the adventure
 * book's steps. A cookbook claim is owned by at most one kind, and each kind
 * names the run that re-creates it. A claim owned by no kind is one nothing
 * here can re-create: a constant and a class's metadata.
 */
export const IMPORT_KINDS = Object.freeze([...ENTRY_SOURCES, ...TABLE_SHELF_KINDS, ...BOOK_STEP_KINDS]);

/**
 * The `TABLE_BOOKS` key a claim files under when it is a row of a printed table
 * (a weapon, an armour row, a price-list row, a language, a race), or null for
 * any other claim.
 */
const tableShelfOfClaim = (id) => {
  const shelf = ITEM_SHELF[shelfKeyOf(id)] ?? null;
  if (shelf === "Equipment") return String(id).startsWith("def.priced.") ? "priced" : null;
  return shelf && Object.hasOwn(TABLE_BOOKS, shelf) ? shelf : null;
};

/**
 * The loaded owner of the claim `id` and its book (`ownerOfClaim`): an entry of a loaded cookbook, or the extraction of
 * the table a row is read from. A claim neither holds (a page's, a door's, a row the register has dropped) goes by the
 * book it opens with, else by the one stamped on its document; that book makes it again, or no longer does. A hazard is
 * the module's own.
 * @param {string} id
 * @param {string} [stamped]
 * @returns {{owned: boolean, book: string|null}}
 */
const ownerOf = (id, stamped) => {
  const owner = ownerOfClaim(id, {
    entryBookOf: (claim) => {
      const found = cookbookEntry(claim);
      return found ? bookOf(found) : undefined;
    },
    groupBookOf: (claim) => {
      const book = groupBookOf(claim);
      return book && data.books.has(book) ? book : undefined;
    },
    tableBookOf: (claim) => {
      const shelf = tableShelfOfClaim(claim);
      return shelf ? (tableBookOf(shelf) ?? undefined) : undefined;
    },
  });
  if (owner.owned) return owner;
  if (id.startsWith(HAZARD_CLAIM)) return { owned: true, book: null };
  const book = [bookOfCookbookId(id), stamped].find((named) => named && data.books.has(named));
  return book ? { owned: true, book } : owner;
};

/**
 * Whether a repair may delete the library document claiming `id`: a loaded owner can make it again, and its book is one
 * the module offers, open and verified on this seat (`bookVerified`, settled by `verifyBooks`). See `rebuildVerdict`.
 * @param {string} id
 * @param {string} [stamped] `ownerOf`'s
 * @returns {boolean}
 */
const rebuildable = (id, stamped) => rebuildVerdict({ ...ownerOf(id, stamped), isOpen: bookVerified, books: BOOKS }) === "rebuild";

/**
 * Which entry ids this world already holds something for.
 *
 * Every dot-ancestor of a claim is recorded beside the claim itself, so a
 * vehicle entry whose rows are present reads as present without a scan per
 * entry. An id that is a strict prefix of an unrelated claim reads present
 * wrongly; the mark is informational and the row's checkbox still imports it.
 */
function claimedEntryIds(docs) {
  const have = new Set();
  for (const doc of docs) {
    const claim = claimedId(doc);
    if (!claim) continue;
    const parts = claim.split(".");
    for (let n = parts.length; n > 0; n--) have.add(parts.slice(0, n).join("."));
  }
  return have;
}

/**
 * GM debug tool: list every importable entry with a checkbox and rebuild the
 * ones ticked — the finest of the rebuild controls, next to "import
 * everything" and "rebuild one shelf". A document a class template made is
 * never touched. The id is shown beside every row since it is what an extraction,
 * a register and a console call all name. See docs/importer/DECISIONS.md,
 * "The entry picker runs each importer over the ticked entries only".
 */
export async function cookbookReimportEntries() {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmReimports"));
  const docs = { Actor: await importedDocs("Actor"), Item: await importedDocs("Item") };
  const have = claimedEntryIds([...docs.Actor, ...docs.Item]);

  let total = 0;
  const blocks = ENTRY_SOURCES.map((src) => {
    const entries = src.entries().sort((a, b) => String(a[1]?.name ?? a[0]).localeCompare(String(b[1]?.name ?? b[0])));
    if (!entries.length) return "";
    total += entries.length;
    const group = game.i18n.localize(`${LANG_PREFIX}.ui.reimportKind${src.key}`);
    // A source that is not documents answers for its own presence: the claim
    // index is built from document flags, not the ruledata store. A ruledata
    // document whose tables sit unread in the rules compendium is present too,
    // and one that holds only page reads is asked about as the document it feeds.
    const feeds = /** @type {Record<string, string>} */ ({ [WEAPON_PROSE_DOC_ID]: WEAPON_LISTS_DOC_ID, [ABILITY_VOCAB_DOC_ID]: SELECTION_VOCAB_DOC });
    const held = (/** @type {string} */ id) => {
      const at = feeds[id] ?? id;
      return src.present ? src.present(at) || tablesPresent(at) : have.has(id);
    };
    const rows = entries
      .map(([id, e]) => {
        const name = e?.name ?? id;
        const searchable = `${name} ${id} ${group}`.toLowerCase();
        return `<label class="acks-extras-importer-browse-row" data-name="${esc(searchable)}" data-have="${held(id) ? 1 : 0}">
          <input type="checkbox" name="sel" value="${esc(`${src.key}|${id}`)}">
          <span>${esc(name)}</span>
          <span class="acks-extras-importer-marks">${
            held(id)
              ? `<i class="fa-solid fa-check" data-tooltip="${esc(game.i18n.localize(`${LANG_PREFIX}.ui.cookbookPresent`))}"></i>`
              : ""
          }</span>
          <span class="acks-extras-importer-cite">${esc(e?.cite ? `${id} · ${e.cite}` : id)}</span>
        </label>`;
      })
      .join("");
    return `<div class="acks-extras-importer-book-head">${esc(group)} (${entries.length})</div>${rows}`;
  }).join("");

  if (!total) return notifyGuidance("warn", notice("nothingCompiled"));

  const content = `
    <p class="notes">${game.i18n.format(`${LANG_PREFIX}.ui.repairEntriesHint`, { n: total })}</p>
    <div class="acks-extras-importer-abil-filters">
      <input type="text" name="filter" placeholder="${game.i18n.localize(`${LANG_PREFIX}.ui.cookbookFilter`)}">
      <label><input type="checkbox" name="hideHave"> ${game.i18n.localize(`${LANG_PREFIX}.ui.abilHidePresent`)}</label>
    </div>
    <div class="acks-extras-importer-abil-actions">
      <button type="button" data-act="all">${game.i18n.localize(`${LANG_PREFIX}.ui.cookbookSelectAll`)}</button>
      <button type="button" data-act="shown">${game.i18n.localize(`${LANG_PREFIX}.ui.abilSelectShown`)}</button>
      <button type="button" data-act="none">${game.i18n.localize(`${LANG_PREFIX}.ui.abilClear`)}</button>
      <span class="acks-extras-importer-abil-count"></span>
    </div>
    <div class="acks-extras-importer-browse-list acks-extras-importer-mon-list">${blocks}</div>`;

  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize(`${LANG_PREFIX}.ui.reimportEntriesTitle`), resizable: true },
    classes: ["acks-ui", "acks-extras", "acks-extras-importer-dialog", "acks-extras-win--form", "acks-extras-win--tall"],
    content,
    render: (event, dialog) => {
      const root = dialog.element ?? dialog;
      wireEntryPicker(root, root.querySelector(".acks-extras-importer-mon-list"));
    },
    ok: {
      label: game.i18n.localize(`${LANG_PREFIX}.ui.reimportGo`),
      callback: async (event, button) => {
        const picked = [...button.form.querySelectorAll('input[name="sel"]:checked')].map((el) => {
          const [key, ...rest] = String(el.value).split("|");
          return { key, id: rest.join("|") };
        });
        if (!picked.length) return notifyGuidance("warn", notice("nothingSelected"));
        return runEntryReimport(picked);
      },
    },
  });
}

/**
 * Repairs the ticked entries: deletes what the import made of each and imports it again, or for the first time. An entry
 * nothing open on this seat makes is left. A rules table goes back to the book.
 * @param {{key: string, id: string}[]} all
 */
async function runEntryReimport(all) {
  const isTables = ({ key }) => key === "Tables";
  await verifyBooks(all.filter((row) => !isTables(row)).map(({ id }) => ownerOf(id).book));
  const picked = all.filter((row) => isTables(row) || rebuildable(row.id));
  if (!picked.length) return notifyGuidance("warn", notice("repairNothing"));
  const ticked = new Set(picked.filter((row) => !isTables(row)).map(({ id }) => id));
  const { gone } = await ownDocs((_claim, doc) => claimIds(doc.getFlag(MODULE_ID, "cookbook")).some((id) => ancestorsOf(id).some((under) => ticked.has(under))));
  splitMaps(gone);
  const what = game.i18n.format(`${LANG_PREFIX}.ui.repairTicked`, { picked: picked.length });
  if (!(await confirmRepair(what, { n: [...gone.values()].flat().length, left: all.length - picked.length, tables: picked.some(isTables) }))) return null;
  await wipe(gone, { saved: false });
  const run = () => noticingOwed(async () => {
    await importTicked(picked);
    await settleWiped();
  });
  await (picked.some(isTables) ? takingTables(run) : run());
  return null;
}

/**
 * GM: delete EVERY document this module imported — the packs it created, the
 * world documents it or its materializers made from them, the folders they
 * were filed in, and the copies of rules tables an earlier release made. The counterpart to "import all".
 *
 * Three identities: this module's own cookbook flag; `flags[MODULE_ID]
 * .templatePart` on the class-template bundles, their gear descriptions and the
 * per-class 3d6 tables (world documents); and `ruledataDocs` / `tableKey` on
 * the copies of rules tables an earlier release made in the sidebar. A map stood up from a
 * extraction is a world Scene carrying the first, and so are the places and
 * organisations brought into the world for it to stand on. A rules table that
 * has a codec lives in the rules compendium (`rulesPack`), which goes with
 * the packs: it is that table's only copy, so removing it removes the table's
 * data and the next import writes it again.
 *
 * A template part goes only with the class it was built for
 * (`partLeavesWithClass`): a class that lives in one of the packs removed
 * here, or an imported class in the Items sidebar. The bundles and table of a
 * class the Judge made stay, and so do the parts shared by every class that
 * prints them (gear descriptions, specialized proficiencies, copied spells), which
 * name no class; a copy's source stamp does not make it an import. A part
 * whose class cannot be found stays.
 *
 * Hand-made documents carry none of the three and are never touched. Art
 * files stay on disk (Foundry exposes no delete API) and are reused by a
 * re-import.
 */
export async function cookbookRemoveImports() {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmDeletes"));
  // The packs themselves, found by label rather than through `packFor`, so a
  // pack this session never opened is reached too.
  const ourPacks = game.packs.filter(
    (p) => p.metadata.packageType === "world" && String(p.metadata.label ?? "").startsWith(`${FOLDER_NAME} — `),
  );
  // A class is gone when this removal deletes it: it lies in one of those
  // packs, or it is a stamped import in the sidebar. A class the Judge made
  // carries neither.
  const classGone = (uuid) => {
    if (ourPacks.some((p) => uuid.startsWith(`Compendium.${p.collection}.`))) return true;
    const found = fromUuidSync(uuid);
    return !!found?.getFlag?.(MODULE_ID, "cookbook") && !templatePartOf(found);
  };
  const mine = (d) => (templatePartOf(d) ? partLeavesWithClass(d, classGone) : ["cookbook", "ruledataDocs", "tableKey"].some((flag) => d.getFlag(MODULE_ID, flag)));
  const groups = [
    ["Actor", game.actors.filter((d) => mine(d) && !playersCharacter(d))],
    ["Item", game.items.filter(mine)],
    ["JournalEntry", game.journal.filter(mine)],
    ["RollTable", game.tables.filter(mine)],
    ["Scene", game.scenes.filter(mine)],
    // Folders LAST: deleting a folder while it still holds documents
    // re-parents them instead of taking them with it.
    ["Folder", game.folders.filter(mine)],
  ];
  // The rules compendium holds every codec table: its only copy, so the next
  // import writes it again. It is deleted with the packs and counted with them.
  const rules = rulesPack();
  const gone = [...ourPacks, ...(rules ? [rules] : [])];
  const packed = gone.reduce((n, p) => n + p.index.size, 0);
  const total = groups.reduce((n, [, docs]) => n + docs.length, 0) + packed;
  if (!total) return ui.notifications.info(notice("nothingToRemove"));
  const lines = [
    ...groups.filter(([, d]) => d.length).map(([type, d]) => `${d.length} ${type}(s)`),
    ...(packed ? [`${packed} in ${gone.length} compendium(s)`] : []),
  ].join(", ");
  const kept = game.actors.filter((d) => mine(d) && playersCharacter(d)).length;
  const say = (part, words = {}) => game.i18n.format(`${LANG_PREFIX}.ui.removeImports${part}`, words);
  const ok = await confirmDelete({
    title: say("Title"),
    text: say("Text", { n: total, lines }),
    html: `<p class="notes">${say("Note")}</p>${kept ? `<p class="notes">${say("Kept", { n: kept })}</p>` : ""}`,
    always: true,
  });
  if (!ok) return null;
  for (const [type, docs] of groups) {
    if (!docs.length) continue;
    await foundry.utils.getDocumentClass(type).deleteDocuments(docs.map((d) => d.id)).catch((err) => {
      console.warn(`${MODULE_ID} | remove ${type}`, err);
    });
  }
  // The packs go too; a re-import recreates them.
  for (const p of gone) {
    await p.deleteCompendium().catch((err) => console.warn(`${MODULE_ID} | remove pack ${p.collection}`, err));
  }
  // What this seat decoded from the rules compendium goes with it, and the
  // world calendar cached from its table (a deleted pack raises no signal).
  if (rules) {
    services.get("ruledata-import")?.reload?.();
    await refreshImportedCalendar().catch((err) => console.warn(`${MODULE_ID} | the imported calendar was not cleared`, err));
  }
  packCache.clear();
  folderCache.clear();
  forgetImportedIndex(); // every id it remembers has just been deleted
  ui.notifications.info(notice("removed", { n: total }));
  return total;
}

/**
 * The pack labels a batch of ids writes to, as one quoted list: a run walks
 * every open book, and books from different lines go to different compendia.
 */
export const packLabelsFor = (type, ids) =>
  [...new Set(ids.map((id) => packLabel(type, lineOf(bookOfCookbookId(id)))))].sort().join('", "');

/** Report an import run, naming what was skipped as already present. */
export function reportImport(done, picked, skipped, ids = []) {
  ui.notifications.info(
    `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.cookbookDone`, {
      done,
      picked,
      pack: packLabelsFor("Actor", ids) || packLabel("Actor"),
    })}` + (skipped ? ` ${game.i18n.format(`${LANG_PREFIX}.ui.cookbookSkipped`, { skipped })}` : ""),
  );
}
