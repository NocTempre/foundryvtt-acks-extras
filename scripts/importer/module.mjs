/**
 * The importer: the bring-your-own-book content streamer.
 *
 * What persists across sessions on a seat is the LOCATION of its own copy of a
 * book (in IndexedDB), never the file. A book's parsed TEXT belongs to the
 * world: a GM seat that connects a book by any route saves its text to the
 * world, with no PDF uploaded, and every seat that may observe the record
 * imports from it. A seat with neither the saved text nor the PDF imports
 * nothing of that book. What an import produces is written into world
 * documents by the GM who owns the book and persists there; reading an
 * imported document needs no book on any seat.
 *
 * A location is a file handle, a fetchable path, or the remembered NAME of the
 * file, which the join-time reconnect dialog offers back with a picker beside
 * it.
 *
 * A PDF staged under the Foundry data directory is the shelf: one JournalEntry
 * per book, its PDF page pointing at the staged file. A book's saved text is
 * kept on its journal too, and a journal with no PDF page holds the text alone.
 * Every seat that may observe such a journal (the world's books) registers the
 * book at join with no gesture and fetches nothing, and a create, update or
 * delete of one registers or drops a book on a running seat. A GM seat that
 * connects a book saves its text to the world in the background, one book at a
 * time (`saveText`); a staged book's text is made from its staged file, by the
 * staging or the first read that needs it. Every seat then reads the saved text,
 * and a file is fetched and opened only for pixels, bytes and a book with no
 * saved text on a seat that may not make one. The per-seat kinds are how a seat
 * reaches its own PDF and how its bytes reach the shelf.
 *
 * api (acksExtras.importer / game.modules.get("acks-extras").api.importer):
 *   bookStatus()     the import manager on its Books tab: every book's state, and its control
 *   connectBook()    the same tab (kept: already-imported macros call it)
 *   reconnectBooks() retry the silent reopen, then the same tab
 *   browseAndLoad()  GM: pick a page, choose headings, load actors/items
 *   applyStats()     fill the monster actors this seat owns from the connected book
 *   forgetBooks()    drop this computer's remembered locations, bridged bytes and open
 *                    documents (the world's books stay readable)
 *   cookbookCite(id) the page reference a cookbook entry prints on, "" when unknown
 */
import { MODULE_ID, LANG_PREFIX, ACTOR_TYPE, DEFAULT_IMG } from "./constants.mjs";
import { bookText, CITE_CLASS, CITE_LINK_CLASS, sumsUpdate } from "./prose.mjs";
import { BOOKS, REGISTRY, bookIsForm, bookIsJudges, fingerprintProblems, identifyBook, parseCite, shelfBooksToOpen } from "./books.mjs";
import { matchFilesToBooks } from "./book-match.mjs";
import { readForm } from "../character-sheet/pdf/form.mjs";
import { EXTRACTIONS } from "./extractions.mjs";
import { BookHandle } from "./book-handle.mjs";
import { releaseDoc } from "./release-doc.mjs";
import { ParsedBooks } from "./parsed-book.mjs";
import { createTextSaver, putRecord } from "./book-save.mjs";
import { ocrPictureExtractions } from "./picture-reads.mjs";
import { stableDocId } from "./adventure-binding.mjs";
import { pressRead, refusalKind, rowActions, tally, textState } from "./book-text.mjs";
import { foldSummaryHtml, shelfRowHtml, shelfRowView } from "./book-rows.mjs";
import { openBook, useTypography, pageItems, runExtraction, extractDisplay, extractRunin, extractSpoils, extractPageArt, extractPageArtRegion, extractPageMap, listHeadings, sceneWallTrace, wirePdfjs } from "./extract.mjs";
import { placedPicture, pictureBlob, cropBox } from "./extract.mjs";
import { sceneFrame, turnMatrix, pictureKey } from "./scene-binding.mjs";
import { extractStatPairs } from "./stats.mjs";
import { mapPairs } from "./stats-map.mjs";
import { naturalWeaponDamageMap, extraordinaryEdges } from "../monsters/natural-weapons.mjs";
import { createDocFor } from "./poc.mjs";
import { importTables, tableExtractionBooks, tableExtractionCount } from "./tables-binding.mjs";
import { progressBar } from "./progress.mjs";
import { assembleReadTables, applyReadTables } from "./tables-phases.mjs";
import { rawTablesOf } from "./raw-tables.mjs";
import {
  initCookbook, loadCookbook, cookbookImport, cookbookImportIds, cookbookImportMonsters, cookbookRemoveImports, cookbookImportAbilities, cookbookImportAbilitiesDialog, cookbookUpdateAbilities,
  cookbookFillCompanions, cookbookPruneAbilities, registerAbilityDirectoryButtons, importAbility, cookbookDebug,
  cookbookCount, cookbookCite, cookbookScenePages, cookbookWalledScenes, cookbookBookFile, refillMonster, resolveAbilities, proficiencyResolver,
  importEquipment, importAllEquipment, cookbookEquipmentIds,
  importWeapons, importArmor,
  importClasses, cookbookUpdateClasses, importTemplatePackages, importTraps, importSpells, importVariations, importVehicles, importMerchandise,
  cookbookImportJournals, cookbookImportPoiPlaces, cookbookImportMarketProfiles, cookbookImportFactions, cookbookImportDomains, cookbookImportRollTables, cookbookImportScenes, cookbookAudit, lastAudit, cookbookReimportShelf, reimportableShelves, cookbookReimportBook, reimportableBooks, cookbookReimportEntries,
  cookbookImportAdventures, bookCensus, adventureShelf, placeMap, takeOutMaps, restoreMissing, clearUnused, cookbookReimportAdventure, adventureBooks, rebuildOptions, runRebuildPick,
  cookbookImportAdventureItems, cookbookImportBookArt, cookbookImportMagicItems, cookbookItemsProvider, cookbookImportLinks, cookbookReimportEverything,
} from "./importing.mjs";
import { registerGettingStartedSettings, runImportEverything, runImportStep, GM_STEPS, gettingStartedDismissed, SETTING_DISMISSED } from "./getting-started.mjs";
import { ImportManagerMenu, installImportManager, openImportManager } from "./apps/import-manager.mjs";
import "./apps/region-picture.mjs";
import { tokenArtSources, applyTokenArt, restoreTokenArt, hasTokenArtFlag, declareTokenArtIndexField } from "./token-art.mjs";
import { acksExtras } from "../namespace.mjs";
import * as services from "../lib/services.mjs";
import { escape as esc } from "../lib/util.mjs";
import { clientPages } from "../lib/client-pins.mjs";
import { registerBookAdventureHooks } from "./book-adventure.mjs";

const SETTING_DYNAMIC = "dynamicRecipes";
const SETTING_REFRESH_CACHE = "refreshCacheSeconds";

/**
 * The books this session can read: bookId -> { doc, title }. `doc` is a
 * `BookHandle`, registered at join and fetched on first use. Memory only.
 */
const sessionDocs = new Map();

/* -------------------------------------------- */
/*  Remembered book locations (IndexedDB)       */
/* -------------------------------------------- */

/**
 * Where each book lives ON THIS SEAT, so the next session can offer to reopen
 * it. The location persists on the seat, never the file. A shelved book's
 * parsed text is the world's, on the server (`parsed-book.mjs`), not the seat's.
 *
 * Three kinds, one per way a seat can reach its own PDF:
 *
 *   handle  a FileSystemFileHandle (Chromium on a secure origin). Reopens after
 *           the one permission click browsers require per page load.
 *   url     a path this seat can fetch (a copy staged on the host). The only
 *           kind that reconnects with no gesture.
 *   file    the identity of a file picked through <input type="file"> (name,
 *           size, mtime). No browser reopens it from storage, so it is a
 *           reminder: on join the exact file is named and a picker offered. It
 *           is the only kind available where the File System Access API is
 *           absent (an insecure origin, Firefox).
 */
const IDB_STORE = "bookHandles"; // every remembered book lives here; renaming it strands them
const IDB_BYTES = "bookBytes"; // refresh bridge only — swept on every join, see below
const IDB_VERSION = 2; // never lowered: opening below a seat's stored version throws
const TOUCH_KEY = "touched";

function idb() {
  return new Promise((resolve, reject) => {
    const rq = indexedDB.open(MODULE_ID, IDB_VERSION);
    rq.onupgradeneeded = () => {
      const db = rq.result;
      // Additive and guarded per store: an existing bookHandles store survives untouched.
      for (const name of [IDB_STORE, IDB_BYTES]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}

async function idbOp(mode, fn, store = IDB_STORE) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const rq = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(rq?.result);
    tx.onerror = () => reject(tx.error);
  });
}

const locationPut = (bookId, record) => idbOp("readwrite", (s) => s.put(record, bookId));
const locationClear = () => idbOp("readwrite", (s) => s.clear());

/** The record kinds this module writes. Anything else is not ours to read. */
const LOCATION_KINDS = new Set(["handle", "url", "file"]);

/** A stored value as a location record, or null when it is not one of the kinds this module writes. */
function asLocation(value) {
  if (!value) return null;
  return LOCATION_KINDS.has(value.kind) ? value : null;
}

/** Every remembered location on this seat, bookId → record. */
async function locations() {
  let keys = [];
  let values = [];
  try {
    const db = await idb();
    [keys, values] = await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      // One transaction for both, so the two arrays are guaranteed to line up.
      const k = store.getAllKeys();
      const v = store.getAll();
      tx.oncomplete = () => resolve([k.result ?? [], v.result ?? []]);
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn(`${MODULE_ID} | could not read remembered book locations (IndexedDB)`, err);
    return new Map();
  }
  const out = new Map();
  keys.forEach((key, i) => {
    if (key === DIR_KEY) return; // the remembered folder is not a book record
    const record = asLocation(values[i]);
    if (!record) return;
    // A record for a book with no REGISTRY entry is not offered for reconnect, and is left in place.
    if (!REGISTRY[key]) {
      console.log(`${MODULE_ID} | remembered location for "${key}" ignored — no book of that id is read.`);
      return;
    }
    out.set(key, record);
  });
  return out;
}

/** What to call a remembered location in front of a reader. */
const describeLocation = (record) =>
  record?.kind === "url" ? record.url : (record?.name ?? game.i18n.localize(`${LANG_PREFIX}.ui.locationUnnamed`));

/** Remember a file picked through the plain input: name only, and say so. */
const rememberFile = (bookId, file) =>
  locationPut(bookId, { kind: "file", name: file.name, size: file.size, lastModified: file.lastModified }).catch((err) =>
    console.warn(`${MODULE_ID} | could not remember ${file.name}`, err),
  );

/**
 * The remembered PARENT FOLDER, under a reserved key in the same store; it is
 * not a book record and is never surfaced as one. The directory handle re-grants
 * once and every book inside re-reads from it. `locationClear` sweeps it with
 * the rest of the store.
 */
const DIR_KEY = "__folder__";
const dirPut = (handle) =>
  idbOp("readwrite", (s) => s.put({ kind: "dir", handle, name: handle.name ?? null }, DIR_KEY)).catch((err) =>
    console.warn(`${MODULE_ID} | could not remember the folder`, err),
  );
async function dirGet() {
  const record = await idbOp("readonly", (s) => s.get(DIR_KEY)).catch(() => null);
  return record?.kind === "dir" && record.handle ? record : null;
}

/* -------------------------------------------- */
/*  The shelf: books the SERVER holds           */
/* -------------------------------------------- */

/**
 * Books staged under `SHELF_DIR` in the Foundry data directory, each one a
 * JOURNAL in the world, so every GM seat reads it silently on join.
 *
 * The record is a JournalEntry, one per book, filed under the shelf folder and
 * stamped `flags[MODULE_ID].shelf = {book, name, size}`. Its single PDF page
 * points at the staged file; the page's `src` IS the shelf entry, read by
 * `shelf()` and fetched by the join-time restore. Deleting the journal takes
 * the book off the shelf; the file stays where it was put.
 *
 * The record is a PATH, never bytes: `connectBookUrl` fetches it like any other
 * served file, and an entry is written only after the file is connected and
 * fingerprinted, never on its filename.
 *
 * A file under the data directory is fetchable by any signed-in user who learns
 * its path, whatever the journal's ownership says.
 * See docs/importer/DECISIONS.md, "A book the server holds is a journal (2026-09-03)".
 */
const SHELF_FLAG = "shelf";
const SHELF_DIR = "acks-extras-books";

/** Every PDF in the shelf directory. Resolves null when the directory does not exist. */
async function shelfListing(FP) {
  try {
    const listing = await FP.browse("data", SHELF_DIR);
    return [...(listing?.files ?? [])];
  } catch {
    return null;
  }
}

const filePicker = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;

/**
 * The journal that holds one book, or null. A book can have more than one
 * record (a staging and a text-only record written at the same moment); the one
 * with a PDF page is the book's, and a text-only record answers only where no
 * staged one stands.
 */
function shelfJournal(bookId) {
  let found = null;
  for (const journal of game.journal) {
    if (journal.getFlag(MODULE_ID, SHELF_FLAG)?.book !== bookId) continue;
    if (shelfPage(journal)) return journal;
    found ??= journal;
  }
  return found;
}

/** The PDF page of a shelf journal — the one that carries the staged path. */
const shelfPage = (journal) => journal?.pages.find((p) => p.type === "pdf") ?? null;

/**
 * Whether this seat may read a shelved book: its PDF page is open to the user
 * at Observer, the test a citation applies too. A player's client holds every
 * shelf journal, withheld or not, so the journal's presence is no answer.
 */
const shelfReadable = (record) =>
  !!shelfPage(game.journal.get(record.journalId))?.testUserPermission(game.user, "OBSERVER");

/**
 * Whether this seat may read a book's record, which is what makes its path and
 * its saved text this seat's to use: the PDF page's permission where the
 * journal has a page, else the journal's own, at Observer. A record that fails
 * answers no path and no pointer (`parsedBooks`), so a player reads nothing of
 * a journal the Judge has not shared.
 */
const recordReadable = (journal) => !!journal && (shelfPage(journal) ?? journal).testUserPermission(game.user, "OBSERVER");

/**
 * Open the shelved copy of a book at one PDF page — what a citation does when
 * it is pressed.
 *
 * The shelf journal's PDF page is rendered by core's own sheet, whose Load PDF
 * button builds a pdf.js viewer URL from the page's source. This builds the
 * same URL plus the page fragment; a viewer already open is moved by its hash
 * instead of reloaded. A book not on the shelf, or one this user may not
 * observe, is refused with a notice.
 *
 * @param {string} bookId register book id ("rr")
 * @param {number} pdfPage 1-based PDF page — the register's page, not the printed folio
 * @returns {Promise<boolean>} whether a viewer was opened at the page
 */
export async function openBookPage(bookId, pdfPage) {
  const label = REGISTRY[bookId]?.label ?? bookId;
  const journal = shelfJournal(bookId);
  const page = shelfPage(journal);
  if (!page?.src) {
    ui.notifications.warn(noticeText("citeNoBook", { book: label }));
    return false;
  }
  if (!page.testUserPermission(game.user, "OBSERVER")) {
    ui.notifications.warn(noticeText("citeNoAccess", { book: label }));
    return false;
  }
  const n = Math.max(1, Math.trunc(Number(pdfPage) || 1));
  const sheet = journal.sheet;
  // A viewer already open turns to the page; a closed one opens on it.
  if (sheet.rendered && typeof sheet.goToPage === "function") await sheet.goToPage(page.id);
  else await sheet.render({ force: true, pageId: page.id });
  const view = sheet.element?.querySelector?.(`.journal-entry-page[data-page-id="${page.id}"]`);
  const frame = view?.querySelector("iframe");
  if (frame) {
    try {
      frame.contentWindow.location.hash = `page=${n}`;
    } catch {
      frame.src = `${frame.src.replace(/#.*$/, "")}#page=${n}`;
    }
    return true;
  }
  const loader = view?.querySelector(".load-pdf");
  if (!loader) return false;
  const params = new URLSearchParams();
  params.append("file", URL.parse(page.src) ? page.src : foundry.utils.getRoute(page.src));
  const iframe = document.createElement("iframe");
  iframe.src = `scripts/pdfjs/web/viewer.html?${params}#page=${n}`;
  loader.replaceWith(iframe);
  return true;
}

/**
 * The book and PDF page a citation element names: a link carries its own
 * target; a plain reference names the book and folio only, which `parseCite`
 * turns back into a page.
 */
function citeTarget(el) {
  const book = el.dataset?.book;
  const page = Number(el.dataset?.page);
  if (book && Number.isInteger(page) && page > 0) return { book, page };
  return parseCite(el.textContent);
}

/**
 * Opens the cited page for every citation this module wrote. One listener on
 * each page of the client (`listenForCites`), because the references live in sheets, journal pages and chat
 * cards this module does not render; in the capture phase, so core's own
 * `a[href]` listener never sees the click. A reference naming no shelvable
 * book, or one inside an open editor, is left alone.
 * See docs/importer/DECISIONS.md, "A citation click runs before core's hyperlink handler (2026-09-11)".
 */
function onCiteClick(event) {
  const el = event.target?.closest?.(`a.${CITE_LINK_CLASS}, p.${CITE_CLASS}`);
  if (!el || el.closest(".editor-content.ProseMirror")) return;
  const target = citeTarget(el);
  if (!target) return;
  event.preventDefault();
  event.stopPropagation();
  openBookPage(target.book, target.page).catch((err) => console.error(`${MODULE_ID} | could not open the cited page`, err));
}

/** Each page already carrying the citation listener. */
const citeListening = new WeakSet();

/**
 * Puts the citation listener on every page this client draws in. A detached
 * browser window is a document of its own, so a listener on the main page
 * never sees a click inside it; each page is wired once, when it opens.
 */
function listenForCites() {
  for (const page of clientPages()) {
    if (citeListening.has(page)) continue;
    citeListening.add(page);
    page.addEventListener("click", onCiteClick, { capture: true });
  }
}

/**
 * The world's staged books: bookId → { path, name, size, journalId }, read off
 * the shelf journals. A journal whose PDF page is gone stages no book: the page
 * is the record, so nothing else can vouch for a path. A journal holding saved
 * text alone is a world book (`worldBooks`) and has no entry here.
 */
function shelf() {
  const out = {};
  for (const journal of game.journal) {
    const stamp = journal.getFlag(MODULE_ID, SHELF_FLAG);
    if (!stamp?.book || out[stamp.book]) continue;
    const page = shelfPage(journal);
    if (!page?.src) continue;
    out[stamp.book] = {
      path: page.src,
      name: stamp.name ?? page.src.split("/").pop(),
      size: stamp.size ?? 0,
      journalId: journal.id,
    };
  }
  return out;
}

/**
 * The sidebar folder every shelf journal is filed under. Found by its own
 * stamp first, then by name, so a renamed folder is still found and an existing
 * one of that name is adopted. Stamped with the shelf flag, never the cookbook
 * one, so Remove Imports leaves it alone.
 */
async function shelfFolder() {
  const name = game.i18n.localize(`${LANG_PREFIX}.ui.shelfFolder`);
  const journals = (f) => f.type === "JournalEntry";
  const found =
    game.folders.find((f) => journals(f) && f.getFlag(MODULE_ID, SHELF_FLAG) === true) ??
    game.folders.find((f) => journals(f) && !f.folder && f.name === name);
  if (found) return found;
  return game.folders.documentClass.create({
    name,
    type: "JournalEntry",
    sorting: "a",
    flags: { [MODULE_ID]: { [SHELF_FLAG]: true } },
  });
}

/** The PDF page a shelf journal carries: named for the book, pointed at the staged file. */
const shelfPageData = (label, path) => ({ name: label, type: "pdf", src: path });

/**
 * Write one shelf entry, or drop it when `record` is null.
 *
 * Writing means the book's journal: made if absent, otherwise updated in place
 * (the stamp, the title, and the PDF page's `src`, re-pointed so a second
 * staging never leaves two pages; a record that holds the book's text alone
 * takes the PDF page and keeps its pointer). Dropping deletes every record the
 * book has that this seat owns (a Judge owns them all), the text-only one
 * included, and only the journals. Reads
 * `game.journal` at the moment of writing, so two GM seats staging different
 * books never make a twin.
 */
async function shelfPut(bookId, record) {
  const existing = shelfJournal(bookId);
  if (!record) {
    const records = [...game.journal].filter((journal) => journal.isOwner && journal.getFlag(MODULE_ID, SHELF_FLAG)?.book === bookId);
    for (const journal of records) await journal.delete();
    return shelf();
  }
  const label = REGISTRY[bookId]?.label ?? bookId;
  const stamp = { book: bookId, name: record.name ?? record.path.split("/").pop(), size: record.size ?? 0 };
  if (existing) {
    const update = { [`flags.${MODULE_ID}.${SHELF_FLAG}`]: stamp };
    if (existing.name !== label) update.name = label;
    await existing.update(update);
    const page = shelfPage(existing);
    if (!page) await existing.createEmbeddedDocuments("JournalEntryPage", [shelfPageData(label, record.path)]);
    else if (page.src !== record.path || page.name !== label) await page.update({ src: record.path, name: label });
    return shelf();
  }
  const folder = await shelfFolder();
  // Ownership stays at Foundry's default (the creating GM alone); a form is
  // created shared, since every player's export writes into it.
  const { OBSERVER, OWNER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  await game.journal.documentClass.create({
    name: label,
    folder: folder?.id ?? null,
    pages: [shelfPageData(label, record.path)],
    flags: { [MODULE_ID]: { [SHELF_FLAG]: stamp } },
    ...(bookIsForm(bookId) ? { ownership: { default: OBSERVER, [game.user.id]: OWNER } } : {}),
  });
  return shelf();
}

/**
 * Read a staged path into its book and shelve it once it proves to be that
 * book. Returns the shelf record, or null when the file was not what the path
 * claimed; `ingestBook` refuses a file that fingerprints as another book, and a
 * refusal leaves no entry behind.
 */
async function shelvePath(bookId, path, { name = null, size = 0 } = {}) {
  try {
    // Staging makes the text (`parseStaged`), so the connect saves none.
    await connectBookUrl(bookId, path, { remember: false, bridge: false, save: false });
  } catch (err) {
    console.warn(`${MODULE_ID} | ${path} could not be shelved as ${REGISTRY[bookId]?.label ?? bookId}`, err);
    ui.notifications.warn(
      err?.wrongBook ? prefixed(err.message) : noticeText("shelfFailed", { name: name ?? path }),
    );
    return null;
  }
  const record = { path, name: name ?? path.split("/").pop(), size };
  await shelfPut(bookId, record);
  parseStaged(bookId, null, path);
  return record;
}

/**
 * Every PDF already sitting in the shelf directory, matched to the books it
 * holds.
 *
 * `FilePicker.browse` answers with paths and no sizes, so the size pass of
 * `matchFilesToBooks` never fires here and matching rests on the remembered
 * name and the book's own title in the filename; a stray PDF matches nothing
 * and is left alone.
 *
 * One pass belongs only to this directory and runs first: a file whose stem is
 * exactly a book id is that book, the convention `shelveUpload` writes
 * ("<bookId>.pdf"). A match only proposes a book; `shelvePath` lets the
 * fingerprint refuse a PDF named after the wrong book.
 * See docs/importer/DECISIONS.md, "A book the server holds asks nobody for anything (2026-08-21)".
 */
async function scanShelf() {
  const FP = filePicker();
  const listed = await shelfListing(FP);
  if (!listed) return { matched: new Map(), unmatched: [], held: [], missing: true };
  const files = listed
    .filter((path) => /\.pdf$/i.test(path))
    .map((path) => ({ name: decodeURIComponent(path.split("/").pop()), size: 0, path }));
  const already = shelf();
  const candidates = Object.keys(BOOKS).filter((id) => !already[id]);
  const byId = new Map();
  const held = [];
  const rest = [];
  for (const file of files) {
    const stem = file.name.replace(/\.pdf$/i, "").toLowerCase();
    // A file whose stem names a book the shelf already holds is that book's own
    // file, not an unmatched one.
    if (already[stem]) held.push(file);
    else if (candidates.includes(stem) && !byId.has(stem)) byId.set(stem, file);
    else rest.push(file);
  }
  const { matched, unmatched } = matchFilesToBooks(rest, candidates.filter((id) => !byId.has(id)), await locations());
  for (const [bookId, file] of byId) matched.set(bookId, file);
  return { matched, unmatched, held, missing: false };
}

/** The path a name already occupies in the shelf directory, or null. */
async function shelfFile(name) {
  const FP = filePicker();
  const listed = await shelfListing(FP);
  if (!listed) return null; // no directory yet: nothing is taken
  const wanted = name.toLowerCase();
  return (
    listed.find((path) => decodeURIComponent(path.split("/").pop()).toLowerCase() === wanted) ?? null
  );
}

/**
 * Put a book on the shelf from a file this seat holds, through the same
 * `FilePicker.upload` call the art importer uses.
 *
 * The shelf copy is always named `<bookId>.pdf`, which the scan's first pass
 * reads and which makes "is this book already up there?" answerable. Foundry
 * refuses to overwrite a non-media file, so a taken name is answered by reading
 * what is already there, and it is staged only if it fingerprints as this book.
 *
 * `verified` says the caller fingerprinted THESE bytes, so the entry is
 * recorded from the upload; an unverified upload is read back first.
 */
async function shelveUpload(bookId, file, { verified = false } = {}) {
  const FP = filePicker();
  await FP.createDirectory("data", SHELF_DIR).catch((err) =>
    console.debug(`${MODULE_ID} | shelf directory "${SHELF_DIR}" not created (it usually already exists)`, err),
  );
  const name = `${bookId}.pdf`;
  const taken = await shelfFile(name);
  if (taken) {
    // Size stays 0: nothing was uploaded, and the file up there is not necessarily this one.
    const held = await shelvePath(bookId, taken, { name });
    if (!held) throw saidError("shelfTaken", { path: taken });
    return held;
  }
  const named = file.name === name ? file : new File([file], name, { type: "application/pdf" });
  const res = await FP.upload("data", SHELF_DIR, named, {}, { notify: false });
  if (!res?.path) throw saidError("shelfUploadFailed");
  const record = { path: res.path, name, size: named.size ?? 0 };
  if (!verified) return shelvePath(bookId, res.path, { name, size: record.size });
  await shelfPut(bookId, record);
  parseStaged(bookId, named, record.path);
  return record;
}

/** The staged books' parses, one after another (`parseStaged`). */
let stagedTail = Promise.resolve();

/**
 * Make a just-staged book's saved text, so the first read finds it. Started once
 * the file is up and fingerprinted, and not waited for: staging does not take the
 * length of a parse. `file` is the File this seat holds, or null when the staged
 * path is fetched instead. A text the world already holds for the book (a
 * text-only record that now has its PDF page) is carried over, with no parse,
 * when its bytes are as many as the staged file's; a parse already running for
 * the book is waited for first. One staged book at a time: a scan stages many.
 * A failure leaves the book as it was; the first GM read makes the text instead.
 */
function parseStaged(bookId, file, src) {
  if (!parsedBooks.canParse(bookId)) return;
  stagedTail = stagedTail.then(async () => {
    await parsedBooks.settled(bookId);
    const bytes = file ? file.size : await stagedLength(src);
    const followed = bytes ? await parsedBooks.follow(bookId, { src, bytes }) : null;
    if (!followed) await parsedBooks.prepare(bookId, file ? { getBytes: () => file.arrayBuffer(), src } : { src });
    textSaver.pictures(bookId);
  }).catch((err) => console.warn(`${MODULE_ID} | the text of ${bookId} could not be saved after staging`, err));
}

/** The size in bytes a staged file's server reports, or null when it does not say. */
async function stagedLength(src) {
  try {
    const resp = await fetch(src, { method: "HEAD" });
    const length = resp?.ok ? resp.headers?.get?.("content-length") : null;
    return length ? Number(length) : null;
  } catch {
    return null;
  }
}

/**
 * The file of a book open on this seat, as fresh bytes, or null when it is not
 * open or its file cannot be read (a registered handle's `getData` rejects for
 * a gone file and, kind `nopdf`, where no PDF is on this seat, and a caller's
 * no-book path takes null).
 */
const openBookBytes = async (bookId) => {
  try {
    return (await sessionDocs.get(bookId)?.doc?.getData?.()) ?? null;
  } catch {
    return null;
  }
};

/**
 * Put a book that is OPEN on this seat onto the server. The server is asked
 * first, since a copy already up there needs no bytes from this seat; only when
 * the name is free are the bytes uploaded (the bridge's, else the open
 * document's), already fingerprinted.
 */
async function shelveOpen(bookId) {
  const name = `${bookId}.pdf`;
  const taken = await shelfFile(name);
  if (taken) {
    const held = await shelvePath(bookId, taken, { name });
    if (!held) throw saidError("shelfTaken", { path: taken });
    return held;
  }
  // The bridge holds the bytes only inside its window; a book that is open here
  // is read back from the open document, which `ingestBook` fingerprinted.
  const blob = (await bytesGet(bookId).catch(() => null)) ?? (await openBookBytes(bookId).catch(() => null));
  if (!blob) throw saidError("shelfNoBytes");
  return shelveUpload(bookId, new File([blob], name, { type: "application/pdf" }), { verified: true });
}

/**
 * Put a book on the server from a file this seat can read, whether or not that
 * book is open here.
 *
 * The fingerprint is read BEFORE the upload, since Foundry offers no delete:
 * `ingestBook` refuses a file that fingerprints as another book, and only what
 * it accepted is sent. Reading it also opens the book here.
 */
async function stageFile(bookId, file) {
  // Staging makes the text (`parseStaged`), so the open saves none; a staging that fails leaves the book open here, and its text is saved as a connect's is.
  await ingestBook(bookId, await file.arrayBuffer(), { cache: file, save: false });
  try {
    return await shelveUpload(bookId, file, { verified: true });
  } catch (err) {
    saveText(bookId);
    throw err;
  }
}

/**
 * The shelf journal flag that points at a book's saved text, beside `shelf`:
 * `{stamp, file, src, bytes, numPages, title}`. It is current while `stamp` is
 * this build's and the journal either has no PDF page or names `src` in it.
 */
const PARSED_FLAG = "parsed";

/** Where saved text is uploaded: beside the shelved PDFs, in a folder of its own. */
const PARSED_DIR = `${SHELF_DIR}/parsed`;

/**
 * The world's saved text of shelved books (`parsed-book.mjs`), over the shelf
 * journals. Every call reads the journal at that moment: a pointer is current
 * only while the journal has no PDF page or its page still names the file the
 * pointer was parsed from, and only where this seat may read the record.
 */
const parsedBooks = new ParsedBooks({
  isGM: () => !!game.user?.isGM,
  // A form is read by field and never parsed.
  formOf: bookIsForm,
  srcOf: (bookId) => {
    const journal = shelfJournal(bookId);
    return bookIsForm(bookId) || !recordReadable(journal) ? null : (shelfPage(journal)?.src ?? null);
  },
  // Read when a parse starts: the cookbook loads after this store is built.
  placementPagesOf: (bookId) => cookbookScenePages(bookId),
  wallScenesOf: (bookId) => cookbookWalledScenes(bookId),
  pointerOf: (bookId) => {
    const journal = shelfJournal(bookId);
    return recordReadable(journal) ? (journal.getFlag(MODULE_ID, PARSED_FLAG) ?? null) : null;
  },
  // The pages a book's picture extractions name, read when a save starts, like the scenes' above.
  pictureExtractionsOf: (bookId) => ocrPictureExtractions(cookbookBookFile(bookId)),
  // Imported on use, so the OCR engine's loading is as it was.
  readPicture: async (bookId, ...rest) => (await import("./picture-text.mjs")).pictureBoxReads(sessionDocs.get(bookId)?.doc, ...rest),
  writePointer: (bookId, pointer) => recordPut(bookId, pointer),
  upload: async (name, text) => {
    const FP = filePicker();
    for (const dir of [SHELF_DIR, PARSED_DIR]) {
      await FP.createDirectory("data", dir).catch((err) =>
        console.debug(`${MODULE_ID} | directory "${dir}" not created (it usually already exists)`, err),
      );
    }
    const res = await FP.upload("data", PARSED_DIR, new File([text], name, { type: "application/json" }), {}, { notify: false });
    if (!res?.path) throw saidError("savedTextNotUploaded", { name });
    return res.path;
  },
  open: (bookId, buffer) => openChecked(bookId, buffer),
  attempt: () => foundry.utils.randomID(10),
  onChange: (bookId, kind) => shelfWatcher?.(bookId, kind),
});

/**
 * Write a pointer onto a book's record. A book with no record yet gets one made
 * with the pointer in the same create: a text-only journal in the shelf folder,
 * whose id is derived from the book so that two GM seats connecting it at once
 * collide on it, and the seat refused updates its peer's record (`putRecord`).
 * Ownership stays at Foundry's default, the creating GM alone, as a staged
 * book's journal has it; a Judge shares it from the journal.
 */
async function recordPut(bookId, pointer) {
  const id = stableDocId(`shelf.${bookId}`);
  const label = REGISTRY[bookId]?.label ?? bookId;
  const flag = `flags.${MODULE_ID}.${PARSED_FLAG}`;
  const update = (journal) => journal.update({ [flag]: pointer });
  const held = shelfJournal(bookId);
  if (held) return update(held);
  const folder = await shelfFolder();
  await putRecord({
    // The folder's await may have let a peer's record in, so every look is at the world as it is now.
    find: () => shelfJournal(bookId),
    create: () =>
      game.journal.documentClass.create(
        {
          _id: id,
          name: label,
          folder: folder?.id ?? null,
          pages: [],
          flags: { [MODULE_ID]: { [SHELF_FLAG]: { book: bookId, name: label, size: 0 }, [PARSED_FLAG]: pointer } },
        },
        { keepId: true },
      ),
    update,
  });
}

/**
 * The queue that saves a connected book's text to the world and then its picture
 * reads (`book-save.mjs`); `ingestBook` starts it on a GM seat by every route.
 */
const textSaver = createTextSaver({
  parsed: parsedBooks,
  bytesOf: async (bookId) => {
    const doc = sessionDocs.get(bookId)?.doc;
    if (!doc?.getData) throw Object.assign(new Error(`${bookId}: no PDF is on this seat`), { kind: "nopdf" });
    return doc.getData();
  },
  misfit: fingerprintProblems,
  report: ({ saved, kept, failed }) => {
    const labels = (ids) => nameList(ids.map((id) => BOOKS[id]?.label ?? id));
    if (saved.length) ui.notifications.info(noticeText("textSavedWorld", { books: labels(saved) }));
    for (const { bookId, pages, held } of kept) {
      ui.notifications.info(noticeText("textKeptWorld", { book: BOOKS[bookId]?.label ?? bookId, pages, held }));
    }
    if (failed.length) {
      for (const { bookId, error } of failed) console.warn(`${MODULE_ID} | the text of ${bookId} could not be saved to the world`, error);
      ui.notifications.warn(noticeText("textSaveFailed", { books: labels(failed.map((f) => f.bookId)) }));
    }
  },
  pictureFailed: (bookId, error) => {
    console.warn(`${MODULE_ID} | the picture reads of ${bookId} could not be saved to the world`, error);
    ui.notifications.warn(noticeText("picturesNotSaved", { book: BOOKS[bookId]?.label ?? bookId }));
  },
});

/**
 * Queue a connected book's text for saving to the world, on a GM seat; a player
 * seat and a form queue nothing. Never waited for by the connect that starts it.
 */
const saveText = (bookId, connected) => textSaver.save(bookId, connected);

/**
 * The open Books tab's listener for a saved-text run starting, ending or
 * reading a page (`booksPanel`'s `wire` sets it, and the next build replaces
 * it). A listener whose panel has left the page clears itself.
 */
let shelfWatcher = null;

/**
 * What the Books tab says of one shelved book's saved text: its state, whether
 * a read is running, and the controls this seat is offered. Derived from the
 * shelf journal's pointer, the run in flight and the refusal the book's handle
 * remembers; nothing is fetched, so building the tab never touches a file.
 * A handle that nothing has checked holds no refusal, which is why a book is
 * "refused" only once an import, a repair or a read has touched it.
 */
function bookTextStatus(bookId) {
  const doc = sessionDocs.get(bookId)?.doc;
  const status = textState({ parsed: parsedBooks, bookId, refusal: doc?.isBookHandle ? doc.refusal : null });
  return { ...status, ...rowActions({ state: status.state, reading: status.reading, isGM: !!game.user?.isGM, owns: !!shelfJournal(bookId)?.isOwner }) };
}

/**
 * The counts of stale and refused books among the listed ones (staged, or
 * holding saved text alone) that this seat is shown a state for, for a fold's
 * closed summary. A book whose record this seat may not observe is not counted.
 */
function bookTextTally(bookIds) {
  return tally(
    bookIds.map((id) => {
      const journal = shelfJournal(id);
      const status = bookTextStatus(id);
      // A book with no PDF page is drawn from its journal alone (`shelfRowView`), so it is counted so.
      return { ...status, ...(shelfPage(journal) ? {} : { state: status.base }), shared: recordReadable(journal) };
    }),
    { isGM: !!game.user?.isGM },
  );
}

/**
 * The books whose shelf journal holds saved text and no PDF page, that this
 * seat may observe, in shelf order: the text-only rows of "On the server". A
 * staged book is never listed, and a form has no saved text to list.
 *
 * @param {object} [staged] `shelf()`, when the caller holds it
 * @returns {string[]} book ids
 */
function textOnlyBooks(staged = shelf()) {
  const ids = [];
  for (const journal of game.journal) {
    const bookId = journal.getFlag(MODULE_ID, SHELF_FLAG)?.book;
    if (!bookId || !BOOKS[bookId] || staged[bookId] || ids.includes(bookId) || shelfPage(journal)) continue;
    if (parsedBooks.savable(bookId) && recordReadable(journal) && parsedBooks.stored(bookId)) ids.push(bookId);
  }
  return ids;
}

/**
 * The books whose PDF this seat can reach (`pdfHere`), asked once for the whole
 * register since the answer is async: a book registered from the world's saved
 * text alone is readable here and is not in this set.
 *
 * @param {Map<string, object>} [records] the seat's remembered locations, when the caller holds them
 * @returns {Promise<Set<string>>} book ids
 */
async function booksWithPdf(records = null) {
  const held = records ?? (await locations());
  const found = await Promise.all(Object.keys(BOOKS).map(async (id) => ((await pdfHere(id, held)) ? id : null)));
  return new Set(found.filter(Boolean));
}

/** A localized Books-tab string. */
const uiText = (key, data) =>
  data ? game.i18n.format(`${LANG_PREFIX}.ui.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.ui.${key}`);

/** Text led by the module id, the way every importer notice is. Notices take their prefix here, and lang strings carry none. */
const prefixed = (text) => `${MODULE_ID} | ${text}`;

/** A localized notice, led by the module id the way every importer notice is. */
const noticeText = (key, data) => prefixed(uiText(key, data));

/**
 * An error whose message is already a localized sentence of this module's, with
 * no prefix: a catch shows it as it stands (`failureText`) and a notice adds the
 * module id once (`prefixed`).
 */
const saidError = (key, data) => Object.assign(new Error(uiText(key, data)), { said: true });

/**
 * What a user reads for a failure. A module-thrown error (`saidError`, or a
 * wrong-book refusal) is its own sentence; any other exception (pdf.js, fetch,
 * Foundry) is led by the localized sentence `key` with the raw message passed as
 * `{error}`, diagnostic text for a report.
 */
const failureText = (err, key, data = {}) =>
  err?.said || err?.wrongBook ? err.message : uiText(key, { ...data, error: err?.message || String(err) });

/** The notice for a fingerprint that does not fit (`fingerprintProblems`), composed from lang keys. */
function fingerprintNotice(found) {
  if (found.unknown) return noticeText("unknownBookId", { id: found.book });
  const problems = [
    ...(found.expected != null ? [uiText("fingerprintPages", { pages: found.pages, expected: found.expected })] : []),
    ...(found.title != null ? [uiText("fingerprintTitle", { title: found.title })] : []),
  ];
  return noticeText("fingerprintDiffers", { book: found.book, problems: problems.join(", ") });
}

/** Up to five names joined, with the count of the rest. */
const nameList = (names) => `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` (+${names.length - 5})` : ""}`;

/**
 * The notifier of a press: info when the text was saved, an error when the
 * file was refused (gone with no text standing, another size, another book), a
 * warning when the read failed and the book is as it was (a file that is gone
 * where the text stands, a PDF this seat does not hold, a request that failed)
 * and a warning for a seat that may not read.
 */
function readNotifier(bookId) {
  const book = BOOKS[bookId]?.label ?? bookId;
  const again = !!parsedBooks.stored(bookId);
  return {
    info: ({ pointer }) => ui.notifications.info(noticeText("readSaved", { book, pages: pointer.numPages })),
    warn: ({ error, denied }) => {
      if (denied) return ui.notifications.warn(noticeText("readDenied"));
      const kind = refusalKind(error);
      if (kind === "gone") {
        // The text a current pointer names stands on its own, so a missing PDF refuses nothing of it.
        return parsedBooks.pointer(bookId)
          ? ui.notifications.warn(`${noticeText("readGoneKept", { book })}${uiText("readKept")}`)
          : ui.notifications.error(noticeText("readRefusedGone", { book }));
      }
      if (kind === "nopdf") return ui.notifications.warn(noticeText("readNoPdf", { book }));
      if (kind === "wrong" || kind === "size") return ui.notifications.error(noticeText("readRefused", { book }));
      const why = uiText(error?.kind === "fetch" ? "readWhyFetch" : "readWhySave");
      const said = noticeText(again ? "readFailedAgain" : "readFailed", { book, why });
      return ui.notifications.warn(again ? `${said}${uiText("readKept")}` : said);
    },
  };
}

/**
 * "Read now" / "Read again": make a book's text again on this GM seat, from a
 * fresh fetch of its staged file or, for a book with no PDF page, from this
 * seat's own PDF, replacing the text the world holds, and tell the seat the
 * result. A success then saves the book's picture reads again. The handle does
 * it where the book has one, so its refusal and saved text follow the result.
 * `notify` receives `{bookId, pointer}`, `{bookId, error}` or, for a seat that
 * may not read, `{bookId, error, denied: true}`; with none given the result
 * is shown as a Foundry notification.
 */
function readBookText(bookId, notify = readNotifier(bookId)) {
  const doc = sessionDocs.get(bookId)?.doc;
  const remake = doc?.isBookHandle ? () => doc.reread() : () => parsedBooks.prepare(bookId, { force: true });
  return pressRead({
    bookId,
    // The picture reads follow a successful Read again, forced, in the background: the text is the press's result and never waits for them.
    reread: async () => {
      const made = await remake();
      textSaver.pictures(bookId, { force: true });
      return made;
    },
    canRead: parsedBooks.canParse(bookId),
    reading: parsedBooks.reading(bookId),
    notify,
  });
}

/**
 * The bytes of a book's PDF that this seat holds and may read without asking
 * (`BookHandle`'s `local`): the bridge's, a remembered address's, or a file the
 * seat already granted. None where the only location needs a click, so a pixel
 * read with no document and no staged file counts the picture as needing the
 * PDF, and nothing here ever prompts.
 */
async function localBytes(bookId) {
  const found = await rememberedBlob(bookId, (await locations()).get(bookId));
  return found?.blob ?? null;
}

/**
 * A handle for a book: the saved text's page count and label (the registry
 * row's until one is made) until a live open reports the file's own, the book's
 * typography from the first page read, and `openChecked` as the open that
 * fingerprints. `src` is where the file can be fetched again, null for a file
 * only this seat holds and for a book whose record has no PDF page.
 */
function handleFor(bookId, src) {
  const row = REGISTRY[bookId];
  const handle = new BookHandle({
    bookId,
    src,
    numPages: row?.pages ?? 0,
    title: row?.label ?? bookId,
    open: (buffer) => openChecked(bookId, buffer),
    parsed: parsedBooks,
    local: localBytes,
    onChange: (id) => shelfWatcher?.(id, "state"),
  });
  return useTypography(handle, bookId);
}

/**
 * The books whose handle was registered from the world's records and has not
 * adopted a document this seat connected: the only handles a change of those
 * records may drop. Memory only.
 */
const worldOnly = new Set();

/**
 * The books this seat reads from the world's records: the staged ones whose PDF
 * page the user may observe, then each book whose record has no PDF page, which
 * the user may observe and whose saved text is current. Shelf order. A form is
 * only ever a staged book.
 *
 * @returns {string[]} book ids
 */
function worldBooks() {
  const ids = shelfBooksToOpen(shelf(), shelfReadable, () => false);
  for (const journal of game.journal) {
    const bookId = journal.getFlag(MODULE_ID, SHELF_FLAG)?.book;
    if (!bookId || !BOOKS[bookId] || shelfPage(journal) || ids.includes(bookId)) continue;
    if (parsedBooks.pointer(bookId)) ids.push(bookId);
  }
  return ids;
}

/** Put a world book's handle in the session and announce it: no fetch, no worker. `src` is the staged file's path, null for a record with no PDF page. */
function registerWorldBook(bookId, src) {
  const handle = handleFor(bookId, src);
  sessionDocs.set(bookId, { doc: handle, title: handle.title });
  worldOnly.add(bookId);
  Hooks.callAll("acksExtras.bookOpened", bookId);
}

/**
 * Register every world book this seat may read (`worldBooks`): on a GM seat all
 * of them, on a player seat what the Judge shared. Registering is a handle in
 * `sessionDocs` and a `bookOpened`, with no fetch and no worker; the file is
 * fetched when a read first needs a page of it. Runs on join before the
 * per-seat restore, so a world book never waits for a gesture, and again after
 * Forget books.
 */
async function restoreShelf() {
  const staged = shelf();
  const registered = [];
  for (const bookId of worldBooks()) {
    if (sessionDocs.has(bookId)) continue;
    registerWorldBook(bookId, staged[bookId]?.path ?? null);
    registered.push(bookId);
  }
  if (registered.length) {
    console.log(`${MODULE_ID} | registered ${registered.length} book(s) from the world: ${registered.map((id) => REGISTRY[id].label).join(", ")}`);
  }
  return registered;
}

/**
 * Bring one book's registration in line with the world's records after a
 * journal or page of it changed: register it when this seat may now read it,
 * drop a registered handle whose record is gone or no longer observed, and tell
 * the Books tab. A handle this seat connected itself (an adopted document), or
 * one it can still read a PDF for without asking, is never dropped; the world
 * going does not take a seat's own file with it.
 *
 * @param {string} bookId
 */
async function syncShelf(bookId) {
  if (!BOOKS[bookId]) return;
  const held = sessionDocs.get(bookId)?.doc;
  let changed = false;
  if (worldBooks().includes(bookId)) {
    if (!held) {
      registerWorldBook(bookId, shelf()[bookId]?.path ?? null);
      changed = true;
    }
  } else if (held && worldOnly.has(bookId) && !(await localSource(bookId))) {
    // The check waited: only the same handle, still unread by the world and still no seat's own, goes.
    if (sessionDocs.get(bookId)?.doc === held && worldOnly.has(bookId) && !worldBooks().includes(bookId)) {
      sessionDocs.delete(bookId);
      worldOnly.delete(bookId);
      changed = true;
      await releaseDoc(held).catch((err) => console.warn(`${MODULE_ID} | ${bookId} could not be released`, err));
    }
  }
  shelfWatcher?.(bookId, changed ? "world" : "state");
}

/** The shelf book a hooked journal, or the journal of a hooked page, is stamped with; null for any other document. */
const hookedBook = (doc) => (doc?.documentName === "JournalEntryPage" ? doc.parent : doc)?.getFlag?.(MODULE_ID, SHELF_FLAG)?.book ?? null;

/**
 * Follow the world's records on a running seat. Every client hears a journal or
 * page written by any other, so each keeps its own registration current: a book
 * staged or saved by a peer appears, a Remove disappears, and a Judge's
 * sharing or unsharing moves the book for the player, with no reload. Only a
 * journal stamped as a shelf record counts. Each hook runs after the document is
 * in or out of the collection, so `worldBooks` reads the new state.
 */
function watchShelf() {
  const sync = (doc) => {
    const bookId = hookedBook(doc);
    if (bookId) syncShelf(bookId).catch((err) => console.warn(`${MODULE_ID} | ${bookId}: the world's record of it could not be followed`, err));
  };
  for (const name of ["createJournalEntry", "updateJournalEntry", "deleteJournalEntry", "createJournalEntryPage", "updateJournalEntryPage", "deleteJournalEntryPage"]) {
    Hooks.on(name, sync);
  }
}

/* -------------------------------------------- */
/*  Refresh bridge (short-lived byte cache)     */
/* -------------------------------------------- */

/**
 * The refresh bridge: the bytes of an open book are cached across a page
 * reload, and only across the reload. Where no browser hands a picked file back
 * from storage (an insecure origin, Firefox), a reload would otherwise cost a
 * trip through the file picker per book.
 *
 *   • while a page with books open is alive it stamps the clock every 20s, and
 *     once more as it goes away;
 *   • the next page load compares that stamp against the moment IT started.
 *     Inside the window (`SETTING_REFRESH_CACHE`) the cached bytes are reopened
 *     with no gesture;
 *   • outside it, the bytes are deleted before anything else happens and the
 *     seat goes through the normal reconnect gesture.
 *
 * The stamp lives in localStorage, because it is written from `pagehide`, where
 * an async IndexedDB transaction never commits. The comparison is against
 * `performance.timeOrigin` (when this document started), not the time this code
 * runs, so the window measures how long the seat was away and not Foundry's boot.
 * Forget Books empties the cache.
 * See docs/importer/DECISIONS.md, "The refresh bridge: bytes may cross a reload, and nothing longer (2026-07-29)".
 */
const CACHE_HEARTBEAT_MS = 20_000;
const STAMP_KEY = "acks-extras.bridgeTouched";
/** How far ahead of this document a stamp may sit before it means clock drift. */
const CLOCK_TOLERANCE_MS = 5_000;

/** Configured bridge window in ms; 0 (or an unregistered setting) disables it. */
function cacheWindowMs() {
  try {
    return Math.max(0, Number(game.settings.get(MODULE_ID, SETTING_REFRESH_CACHE)) || 0) * 1000;
  } catch {
    return 0; // called before init registered it — treat as off rather than throw
  }
}

const bytesPut = (bookId, blob) => idbOp("readwrite", (s) => s.put(blob, bookId), IDB_BYTES);
const bytesGet = (bookId) => idbOp("readonly", (s) => s.get(bookId), IDB_BYTES);
const bytesClear = () => idbOp("readwrite", (s) => s.clear(), IDB_BYTES);
/**
 * The stamp, read synchronously (see the refresh bridge note). A profile with
 * storage blocked throws on access, and a bridge that cannot stamp never hits.
 */
function stampGet() {
  try {
    return Number(localStorage.getItem(STAMP_KEY)) || 0;
  } catch {
    return 0;
  }
}
function stampPut(at) {
  try {
    localStorage.setItem(STAMP_KEY, String(at));
  } catch {
    /* storage blocked or full: the bridge just misses */
  }
}
function stampClear() {
  try {
    localStorage.removeItem(STAMP_KEY);
  } catch {
    /* nothing to do */
  }
}

/**
 * Stash the bytes this seat just read, so a reload inside the window is free.
 *
 * Takes the File/Blob the caller holds, not the ArrayBuffer given to the
 * reader: pdf.js transfers that buffer to its worker, leaving it detached.
 */
async function cacheBytes(bookId, blob) {
  if (!blob || !cacheWindowMs()) return;
  try {
    await bytesPut(bookId, blob);
    stampPut(Date.now());
  } catch (err) {
    // Over quota, private mode, a locked-down profile: the bridge must never take an opened book down.
    console.warn(`${MODULE_ID} | refresh bridge unavailable for ${bookId} (books still open this session)`, err);
  }
}

/**
 * The bridged bytes of a book, or null. A miss is the ordinary case (a
 * genuinely new session) and says nothing.
 */
async function bridgedBlob(bookId) {
  if (!cacheWindowMs()) return null;
  try {
    return (await bytesGet(bookId)) ?? null;
  } catch (err) {
    console.warn(`${MODULE_ID} | could not read the refresh bridge for ${bookId}`, err);
    return null;
  }
}

/**
 * Drop the bridge unless the last page died inside the window. Runs before
 * anything else on join, so a real session gap can never read stale bytes.
 */
async function sweepCache() {
  const windowMs = cacheWindowMs();
  const stamp = stampGet();
  // How long the seat was away: the old page's last stamp to this document's start.
  const away = performance.timeOrigin - stamp;
  // An ordinary reload yields a gap a few milliseconds negative; only a stamp
  // far ahead of this document means the clock moved.
  const skewed = away < -CLOCK_TOLERANCE_MS;
  if (windowMs && stamp && !skewed && away <= windowMs) {
    console.log(
      `${MODULE_ID} | page was away ${Math.max(0, away / 1000).toFixed(1)}s (window ${windowMs / 1000}s) — books open at the time are restored without a gesture.`,
    );
    return true;
  }
  if (stamp) {
    console.log(
      `${MODULE_ID} | refresh bridge expired — page was away ${(away / 1000).toFixed(1)}s, window is ${windowMs / 1000}s${skewed ? " (stamp is in the future — clock changed?)" : ""}. Books come back through the reconnect dialog.`,
    );
  }
  await bytesClear().catch((err) =>
    console.debug(`${MODULE_ID} | expired refresh-bridge bytes could not be cleared`, err),
  );
  await stampClear();
  return false;
}

let heartbeat = null;

/**
 * Keeps the stamp current while this page is alive and books are open, so the
 * window is measured from the last heartbeat and not from the connect.
 */
function startCacheHeartbeat() {
  if (heartbeat) return;
  const touch = () => {
    if (!sessionDocs.size || !cacheWindowMs()) return;
    stampPut(Date.now());
  };
  heartbeat = setInterval(touch, CACHE_HEARTBEAT_MS);
  // pagehide covers reload, navigation, tab close and the back/forward cache;
  // its write must be synchronous.
  window.addEventListener("pagehide", touch);
  // pagehide is not guaranteed on mobile; hidden is the last moment such a page
  // is certain to get.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") touch();
  });
  touch();
}

/* -------------------------------------------- */
/*  Extraction resolution (static + dynamic)        */
/* -------------------------------------------- */

const dynamicExtractions = () => game.settings.get(MODULE_ID, SETTING_DYNAMIC) ?? {};
const allExtractions = () => [...EXTRACTIONS, ...Object.values(dynamicExtractions())];

/* -------------------------------------------- */
/*  Connect / restore books                     */
/* -------------------------------------------- */

/**
 * Programmatic connect: read a PDF from a URL this seat can fetch (a file the
 * GM staged under the Foundry data dir, or any served path). The interactive
 * connectBook() is the normal path; this one serves hosted copies and
 * automated live tests.
 *
 * The file itself is never kept; what persists is the PATH, so the seat
 * reconnects itself on every future join. `{ remember: false }` leaves nothing
 * behind.
 *
 * `bridge` says whether the bytes are kept across a page reload; a shelved book
 * is fetched again from the server, so the shelf passes false.
 * See docs/importer/DECISIONS.md, "A book the server holds is never bridged (2026-08-24)".
 *
 * `silent` opens the book without a progress bar or an "entries available"
 * notice (see `ingestBook`); a failure still warns. `save` says whether a GM
 * seat then saves the book's text to the world (`saveText`); staging passes
 * false, since it makes the text itself.
 */
async function connectBookUrl(bookId, url, { remember = true, bridge = true, silent = false, save = true } = {}) {
  // Throws as well as warning: the shelf records a path only when this resolves.
  if (!BOOKS[bookId]) {
    const err = saidError("unknownBookId", { id: bookId });
    ui.notifications.warn(prefixed(err.message));
    throw err;
  }
  const resp = await fetch(url);
  if (!resp.ok) {
    const err = saidError("urlUnreadable", { url, status: resp.status });
    ui.notifications.warn(prefixed(err.message));
    throw err;
  }
  // Blob first, buffer from it: pdf.js detaches the array it is handed.
  const blob = await resp.blob();
  const hits = await ingestBook(bookId, await blob.arrayBuffer(), { silent, cache: bridge ? blob : null, src: url, save });
  // A path is the one location kind that reopens with no gesture.
  if (remember) {
    await locationPut(bookId, { kind: "url", url, name: url.split("/").pop() || url }).catch((err) =>
      console.warn(`${MODULE_ID} | could not remember ${url}`, err),
    );
  }
  return hits;
}

/**
 * Open a PDF's bytes as `bookId` and fingerprint them: the one open every path
 * to a book shares (a connect, a staging, the handle's first read).
 *
 * A file that fingerprints as another book in the registry is never read into
 * this one; edition drift stays a warning (see identifyBook). A printed copy
 * of a form has the same pages and no fields, and is refused too. A refused
 * file's document is released before the error is thrown.
 * See docs/importer/DECISIONS.md, "Position is not evidence, and a file that is another book is refused (2026-08-11)".
 *
 * @returns {Promise<{doc: object, numPages: number, title: string}>} a document tagged with the book's typography
 */
async function openChecked(bookId, buffer) {
  const { doc, numPages, title } = await openBook(buffer);
  const actualId = identifyBook(numPages, title);
  if (actualId && actualId !== bookId) {
    await releaseDoc(doc);
    const err = saidError("connectWrongBook", {
      book: REGISTRY[bookId]?.label ?? bookId,
      actual: REGISTRY[actualId].label,
    });
    err.wrongBook = actualId;
    throw err;
  }
  if (bookIsForm(bookId)) {
    const { isForm, share } = await readForm(doc);
    if (!isForm) {
      await releaseDoc(doc);
      throw saidError("connectNotForm", { book: BOOKS[bookId].label, share: Math.round(share * 100) });
    }
  }
  // Tagged before anything reads a page: an untagged read uses the wrong size
  // ladder and leaves the book's ligatures encoded.
  useTypography(doc, bookId);
  return { doc, numPages, title };
}

/**
 * Read a book into this session.
 *
 * Opening is an open and a fingerprint: nothing is extracted here; text is read
 * from the page an import names, at import time. The book's handle takes the
 * open document and is verified from then on; a book already registered keeps
 * its handle.
 *
 * `cache` is the File/Blob the caller read `buffer` from, when it still holds
 * one; it is bridged across page reloads (see the refresh bridge above). `src`
 * is the path the bytes were fetched from, null for a file only this seat holds.
 *
 * A GM seat then queues the book's text for saving to the world (`saveText`),
 * whichever route connected it, and does not wait for it; `save` false is the
 * staging routes', which make the text themselves.
 */
async function ingestBook(bookId, buffer, { silent = false, cache = null, src = null, save = true } = {}) {
  const entries = cookbookCount(bookId);
  // A silent open raises no bar and no notice; the caller reports the batch once.
  const bar = silent
    ? { note() {}, step() {}, finish() {} }
    : progressBar(game.i18n.format(`${LANG_PREFIX}.ui.progressReading`, { book: BOOKS[bookId]?.label ?? bookId }), 1);
  try {
    bar.note(game.i18n.localize(`${LANG_PREFIX}.ui.progressOpening`));
    const { doc, numPages, title } = await openChecked(bookId, buffer);
    const mismatch = fingerprintProblems(bookId, numPages, title);
    if (mismatch && !silent) ui.notifications.warn(fingerprintNotice(mismatch));
    const held = sessionDocs.get(bookId)?.doc;
    const handle = (held?.isBookHandle ? held : handleFor(bookId, src)).adopt({ doc, numPages, title, src });
    sessionDocs.set(bookId, { doc: handle, title });
    // A document this seat opened is its own, whatever the world's records do next.
    worldOnly.delete(bookId);
    Hooks.callAll("acksExtras.bookOpened", bookId);
    // Bridged only once the book actually opened.
    await cacheBytes(bookId, cache);
    // A book nothing in this build reads yet says so, rather than counting 0.
    const book = BOOKS[bookId]?.label ?? bookId;
    const read = entries || allExtractions().some((r) => r.book === bookId) || tableExtractionBooks().has(bookId);
    const message = bookIsForm(bookId)
      ? noticeText("bookOpenForm", { book })
      : !read
        ? noticeText("bookOpenNothing", { book })
        : noticeText(entries === 1 ? "bookOpenOne" : "bookOpenMany", { book, n: entries ?? 0 });
    if (silent) console.debug(message);
    else ui.notifications.info(message);
    if (save) saveText(bookId, { numPages, title });
    return true;
  } finally {
    bar.finish();
  }
}

/**
 * Imports the rules TABLES from the connected books into the world, via the lib
 * subsystem's ruledata-import contract; other features read the result from
 * the lib's tables registry.
 *
 * The run has two phases. `read` reads the pages and assembles the engine
 * tables into the store; it writes no importer document, so it asks the
 * permission Foundry asks of a world-setting write. `apply` writes the
 * documents the read tables build (races, class builds, armour limits,
 * languages) onto the library's shelves, which core tests by role, and reads no
 * page, so it and `both` are a GM's. The import chain runs the read first and
 * the apply after the classes (getting-started.mjs).
 *
 * @param {string[]} [only] ruledata document ids to read; omitted, every one.
 * @param {object} [opts]
 * @param {object|null} [opts.repair] a tally (`repairTally`) counting the
 *        language and race items this run writes over in place.
 * @param {"both"|"read"|"apply"} [opts.phase] `both` reads, then applies what
 *        it read.
 * @param {object|null} [opts.read] the report a `read` call returned, which
 *        `apply` applies; with none, `apply` writes nothing.
 * @returns {Promise<object|null>} the read report; `apply` returns the one it
 *        was handed. Null when the permission or provider guard refused or the read threw.
 */
async function cookbookImportTables(only = null, { repair = null, phase = "both", read = null } = {}) {
  if (phase === "read" ? !game.user.can("SETTINGS_MODIFY") : !game.user.isGM) {
    ui.notifications.warn(prefixed(game.i18n.localize(phase === "read" ? `${LANG_PREFIX}.tables.noSettings` : `${LANG_PREFIX}.tables.gmOnly`)));
    return null;
  }
  if (phase === "apply") {
    if (read?.imported?.length) await applyReadTables(read.imported.map((d) => d.docId), { repair });
    return read;
  }
  if (!services.get("ruledata-import")) {
    ui.notifications.error(prefixed(game.i18n.localize(`${LANG_PREFIX}.tables.noProvider`)));
    return null;
  }
  let report;
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressTables`), tableExtractionCount(only));
  try {
    report = await importTables(sessionDocs, { onProgress: (name) => bar.step(name), only });
  } catch (err) {
    console.error(`${MODULE_ID} | table import`, err);
    ui.notifications.error(noticeText("tablesFailed", { error: err?.message || String(err) }));
    return null;
  } finally {
    bar.finish();
  }
  const nTables = report.imported.reduce((s, d) => s + d.tables.length, 0);
  if (nTables) {
    ui.notifications.info(
      prefixed(
        game.i18n.format(`${LANG_PREFIX}.tables.imported`, {
          tables: nTables,
          docs: report.imported.map((d) => d.docId).join(", "),
        }),
      ),
    );
  }
  if (report.missingBooks.length) {
    ui.notifications.warn(
      prefixed(game.i18n.format(`${LANG_PREFIX}.tables.missingBooks`, { books: report.missingBooks.join(", ") })),
    );
  }
  // A supplement this seat does not hold is information, not a fault.
  if (report.optionalBooks?.length) {
    ui.notifications.info(
      prefixed(game.i18n.format(`${LANG_PREFIX}.tables.optionalBooks`, { books: report.optionalBooks.join(", ") })),
    );
  }
  // A table whose book is open and still would not read is the fault worth a
  // toast; the reason for each stays in the console report below.
  if (report.missingTables.length) {
    const ids = report.missingTables.map((t) => String(t).split(" (")[0]);
    ui.notifications.warn(
      prefixed(
        game.i18n.format(`${LANG_PREFIX}.tables.unread`, {
          n: ids.length,
          tables: ids.length > 5 ? `${ids.slice(0, 5).join(", ")}, …` : ids.join(", "),
        }),
      ),
    );
  }
  // A table that read but lacks rows stores a placeholder no lookup matches; name the tables and how many rows.
  if (report.incomplete?.length) {
    ui.notifications.warn(
      prefixed(
        game.i18n.format(`${LANG_PREFIX}.tables.incomplete`, {
          tables: report.incomplete.map((t) => `${t.docId}.${t.tableId} (${t.rows.length})`).join(", "),
        }),
      ),
    );
  }
  const docIds = report.imported.map((d) => d.docId);
  await assembleReadTables(docIds);
  console.log(`${MODULE_ID} | table import`, report);
  if (phase === "both") await applyReadTables(docIds, { repair });
  return report;
}

const fsaAvailable = () => typeof window.showOpenFilePicker === "function";

/* -------------------------------------------- */
/*  Dialog markup                               */
/* -------------------------------------------- */

/**
 * Wraps `html` in an attribute-less `<div>`, the one form DialogV2 uses
 * verbatim. A STRING `content` goes through `foundry.utils.cleanHTML`, which
 * copies only allowlisted attributes (`accept` is on no list, `multiple` is not
 * allowed on `<input>`), so a multi-file picker would arrive as a single-file
 * one. Every DialogV2 in this module is built through here. A function
 * declaration, so a sibling can import it across the module cycle.
 */
export function dialogContent(html) {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

/**
 * Alias kept for macros that call it by this name; opens the import manager on
 * its Books tab.
 */
const connectBook = () => openBooksDialog();

/**
 * Read each paired file into its book and remember where it came from.
 *
 * Each book is remembered in the strongest form this seat supports: the FSA
 * handle when the pick came through `showOpenFilePicker`, name-only otherwise.
 *
 * Reads are sequential, to bound the PDFs in memory. One file that fails to
 * open is reported against its own book and costs the others nothing; a file
 * refused for being another book says so.
 *
 * @param {Map<string, File>} matched  bookId → the file that answers it
 * @param {Map<File, {file: File, handle?: FileSystemFileHandle}>} byFile  each file's pick, for its handle
 * @param {object} [options]
 * @param {boolean} [options.announce]  say where each book was remembered, one message per book
 * @returns {Promise<string[]>} labels of the books now open
 */
async function ingestPairs(matched, byFile, { announce = true } = {}) {
  const done = [];
  for (const [bookId, file] of matched) {
    const handle = byFile.get(file)?.handle ?? null;
    try {
      await ingestBook(bookId, await file.arrayBuffer(), { cache: file });
    } catch (err) {
      console.error(`${MODULE_ID} | connect ${bookId} from ${file.name}`, err);
      ui.notifications.error(
        err.wrongBook
          ? prefixed(err.message)
          : prefixed(`${REGISTRY[bookId].label}: ${uiText("reconnectFailed")}`),
      );
      continue;
    }
    done.push(REGISTRY[bookId].label);
    // Remembering is reported as its own outcome: the book is open either way.
    try {
      if (handle) {
        await locationPut(bookId, { kind: "handle", handle, name: handle.name ?? null, size: file.size });
        if (announce) ui.notifications.info(noticeText("locationSaved", { book: BOOKS[bookId].label }));
      } else {
        await rememberFile(bookId, file);
        if (announce) {
          ui.notifications.info(noticeText("locationNameOnly", { book: BOOKS[bookId].label, name: file.name }));
        }
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | ${bookId} opened but its location could not be remembered`, err);
      ui.notifications.warn(noticeText("locationNotSaved", { book: BOOKS[bookId].label }));
    }
  }
  return done;
}

/**
 * Reopen ONE remembered book into the session, adopting the file into the
 * handle a world record registered where there is one. Returns whether this
 * seat holds a file of it now; each kind's failure is logged as itself.
 *
 * `interactive` is the caller promising it holds a fresh user gesture, the only
 * state in which a browser re-grants file permission.
 */
async function openRemembered(bookId, record, { interactive = false } = {}) {
  // A book held as a file here is open; a handle registered from the world's text alone is not, and a remembered location opens into it.
  if (holdsFile(bookId)) return true;
  const label = REGISTRY[bookId]?.label ?? bookId;
  for (const bridge of [true, false]) {
    const found = await rememberedBlob(bookId, record, { interactive, bridge });
    if (!found) return false;
    try {
      // The bridge's bytes are re-stashed through `cache`, so a second reload in a row is bridged too.
      await ingestBook(bookId, await found.blob.arrayBuffer(), { silent: found.bridged || !interactive, cache: found.blob, src: found.src });
      if (found.bridged) console.log(`${MODULE_ID} | ${label} restored across a page reload — no gesture needed.`);
      return true;
    } catch (err) {
      if (!found.bridged) {
        console.warn(`${MODULE_ID} | remembered ${label} could not be opened (moved/deleted?)`, err);
        return false;
      }
      // The file moved out from under a stored reference, or the blob is gone.
      console.warn(`${MODULE_ID} | refresh bridge for ${bookId} could not be read — falling back to the remembered location`, err);
    }
  }
  return false;
}

/**
 * The bytes of a book's PDF that this seat can reach from where it remembers
 * them, or null: the bridge's, else the remembered location's own kind. It
 * never prompts. A served path needs no permission; a stored file handle is
 * read only while the browser already grants it (`interactive` is the caller
 * promising a fresh user gesture, the only state in which a request for it is
 * made); a picked file is a name and nothing more.
 *
 * @param {string} bookId
 * @param {object|undefined} record the seat's remembered location of the book
 * @param {object} [o]
 * @param {boolean} [o.interactive] whether the caller holds a user gesture
 * @param {boolean} [o.bridge] whether the bridge is looked in first
 * @returns {Promise<{blob: Blob, src: string|null, bridged: boolean}|null>} the bytes, the served path they came from (null for a bridge or a file), and whether the bridge held them
 */
async function rememberedBlob(bookId, record, { interactive = false, bridge = true } = {}) {
  const label = REGISTRY[bookId]?.label ?? bookId;
  // A page just reloaded still has its bridged bytes, for every kind including `file`.
  const bridged = bridge ? await bridgedBlob(bookId) : null;
  if (bridged) return { blob: bridged, src: null, bridged: true };

  // A served path needs no permission and no gesture.
  if (record?.kind === "url") {
    try {
      const resp = await fetch(record.url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return { blob: await resp.blob(), src: record.url, bridged: false };
    } catch (err) {
      console.warn(`${MODULE_ID} | remembered ${label}: ${record.url} could not be read`, err);
      return null;
    }
  }

  // Identity only: the reconnect dialog names the file and offers the picker.
  if (record?.kind === "file") {
    console.log(`${MODULE_ID} | remembered ${label}: "${record.name}" must be re-picked (this browser cannot reopen it by itself).`);
    return null;
  }
  if (!record) return null;

  if (!fsaAvailable() || !record.handle?.queryPermission) {
    console.warn(
      `${MODULE_ID} | remembered ${label}: this browser cannot reopen a stored file location (insecure origin, or no File System Access API) — re-pick the file.`,
    );
    return null;
  }
  try {
    let perm = await record.handle.queryPermission({ mode: "read" });
    // Expected on every reload: browsers drop file permission with the page, so
    // a remembered book is "prompt" until the reconnect dialog's gesture re-grants it.
    if (perm === "prompt" && interactive) perm = await record.handle.requestPermission({ mode: "read" });
    if (perm !== "granted") {
      console.log(`${MODULE_ID} | remembered ${label}: permission "${perm}" — needs the unlock gesture this session.`);
      return null;
    }
    return { blob: await record.handle.getFile(), src: null, bridged: false };
  } catch (err) {
    console.warn(`${MODULE_ID} | remembered ${label} could not be opened (moved/deleted?)`, err);
    return null;
  }
}

/**
 * Whether this seat can reach a PDF of the book without asking, apart from the
 * world's own copy: bridged bytes, a remembered served path, or a stored file
 * handle the browser already grants. Reads only what the seat holds, and
 * fetches nothing.
 *
 * @param {string} bookId
 * @param {Map<string, object>} [records] the seat's remembered locations, when the caller holds them
 */
async function localSource(bookId, records = null) {
  if (cacheWindowMs() && (await idbOp("readonly", (s) => s.getKey(bookId), IDB_BYTES).catch(() => null)) != null) return true;
  const record = (records ?? (await locations())).get(bookId);
  if (record?.kind === "url") return true;
  if (record?.kind !== "handle" || !fsaAvailable() || !record.handle?.queryPermission) return false;
  return (await record.handle.queryPermission({ mode: "read" }).catch(() => null)) === "granted";
}

/** Whether a book's registered document holds a file this seat can read from: a document it was handed, or a path to fetch one from. A handle registered from a record with no PDF page holds neither. */
function holdsFile(bookId) {
  const doc = sessionDocs.get(bookId)?.doc;
  return !!doc && (!doc.isBookHandle || doc.hasFile);
}

/**
 * Whether a PDF of the book is within this seat's reach: one it holds, the
 * staged file its handle can fetch, or a remembered one it can read without
 * asking (`localSource`).
 */
async function pdfHere(bookId, records = null) {
  return holdsFile(bookId) || (await localSource(bookId, records));
}

/**
 * Reopen everything this seat remembers, silently. Runs on join: whatever can
 * be opened without asking is opened, and the rest comes back as `pending` for
 * the reconnect dialog. A book the world already lets this seat read waits for
 * nobody, so it is never pending, whether or not its remembered file opened.
 */
async function restoreBooks() {
  const records = await locations();
  if (!records.size) {
    console.log(`${MODULE_ID} | no book locations remembered on this seat yet — connect one to have it offered next session.`);
    return [];
  }
  const pending = [];
  for (const [bookId, record] of records) {
    // A served path is reached when a read needs its pixels, so a book whose text the world holds fetches nothing now.
    if (record.kind === "url" && sessionDocs.has(bookId)) continue;
    if (!(await openRemembered(bookId, record)) && !sessionDocs.has(bookId)) pending.push(bookId);
  }
  return pending;
}

/**
 * Every PDF file handle under a directory handle, one level of subfolders deep
 * and capped at 200, so pointing at a whole drive is not a filesystem crawl.
 */
async function pdfHandlesIn(dirHandle, depth = 1) {
  const out = [];
  for await (const entry of dirHandle.values()) {
    if (out.length >= 200) break;
    if (entry.kind === "file" && /\.pdf$/i.test(entry.name)) out.push(entry);
    else if (entry.kind === "directory" && depth > 0) out.push(...(await pdfHandlesIn(entry, depth - 1)));
  }
  return out;
}

/**
 * Connect every recognised book among a folder's PDFs.
 *
 * A folder is a GROUP, so only evidence places a file (remembered name, byte
 * size, or the book's title in the filename); no positional fallback runs.
 * Unrecognised PDFs are normal in a folder, so they are counted in the toast
 * and named only on the console.
 *
 * @param {{file: File, handle?: FileSystemFileHandle}[]} picks  the folder's PDFs
 * @param {object} [options]
 * @param {FileSystemDirectoryHandle} [options.remember]  the folder itself, for one-gesture group reconnects
 */
async function connectFolderPicks(picks, { remember = null } = {}) {
  // A book readable from the world's saved text alone has no PDF here: a folder's file connects it.
  const withPdf = await booksWithPdf();
  const candidates = Object.keys(BOOKS).filter((id) => !(sessionDocs.has(id) && withPdf.has(id)));
  if (!candidates.length) {
    return ui.notifications.info(
      noticeText("reconnectAllOpen", {
        books: [...sessionDocs.keys()].map((id) => REGISTRY[id]?.label ?? id).join(", "),
      }),
    );
  }
  const byFile = new Map(picks.map((pick) => [pick.file, pick]));
  const { matched, unmatched } = matchFilesToBooks([...byFile.keys()], candidates, await locations());
  // Remembered even when nothing matched yet: the group reconnect re-scans on every use.
  if (remember) await dirPut(remember);
  if (unmatched.length) {
    console.log(`${MODULE_ID} | folder scan: ${unmatched.length} PDF(s) matched no book — ${unmatched.map((f) => f.name).join(", ")}`);
  }
  if (!matched.size) {
    return ui.notifications.warn(noticeText("folderNone"));
  }
  const done = await ingestPairs(matched, byFile, { announce: false });
  if (done.length) {
    ui.notifications.info(
      noticeText("folderDone", { count: done.length, books: done.join(", ") }) +
        (unmatched.length ? ` ${uiText("folderSkipped", { skipped: unmatched.length })}` : ""),
    );
  }
  return done;
}

/**
 * "Your ACKS Books": the Books tab of the import manager. Every entry point
 * (the macros, the join-time offer, the sheet's book link) opens the manager on
 * this tab; the panel is built here, where the seat's books, shelf and file
 * handles are, and handed to the manager as `{html, wire}`.
 *
 * A ROW names one book, carries one control and acts the moment it is used; no
 * positional pairing of files to books exists, so evidence places a file or
 * nothing does.
 *
 * Four bands, in the order a seat needs them:
 *
 *   1. the first-run walkthrough, open on a seat with nothing connected and
 *      collapsed once there is;
 *   2. the shelf, the books the SERVER holds: staged ones, and books whose
 *      journal holds saved text and no PDF page;
 *   3. this computer, the controls that answer for SEVERAL books at once;
 *   4. the books themselves, grouped by what each one needs. A book open from
 *      the world's saved text with no PDF on this seat is in the readable group
 *      and keeps the control that connects its PDF.
 *
 * Re-granting file permission consumes the user activation that authorized it,
 * so one click unlocks one handle: each waiting book keeps its own Unlock, and
 * "Reconnect all" spends its single gesture on the remembered FOLDER when there
 * is one. A plain file picker grants no persistent permission and consumes
 * nothing, so "Pick PDFs…" answers for the whole shelf at once.
 *
 * @param {object} [options]
 * @param {boolean} [options.firstRun] open the walkthrough whatever the seat holds
 * @param {string} [options.notice] the report of what just happened, shown in the shelf band
 * @returns {Promise<{html: string, wire: function(Element, {rerender: function(string=): void}): void}>}
 *   the panel's markup, and the listeners that make it work once it is in the
 *   page; `rerender(report)` asks the host to build the panel again
 */
async function booksPanel({ firstRun = false, notice = "" } = {}) {
  const records = await locations();
  const staged = shelf();
  const dir = fsaAvailable() ? await dirGet() : null;
  const isGM = game.user.isGM;
  const fsa = fsaAvailable();
  const L = (key, data) =>
    data ? game.i18n.format(`${LANG_PREFIX}.ui.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.ui.${key}`);
  const G = (key, data) =>
    data ? game.i18n.format(`${LANG_PREFIX}.gs.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.gs.${key}`);

  // `pdfHere` is async, so the build asks it once. A book is READY when it is open and its PDF is
  // within reach; one open from the world's saved text alone is readable but not ready, and
  // keeps the control that connects its PDF. A book with text registered is never waiting.
  const withPdf = await booksWithPdf(records);
  const ready = (id) => sessionDocs.has(id) && withPdf.has(id);
  const textOnly = textOnlyBooks(staged);
  const pending = Object.keys(BOOKS).filter((id) => records.has(id) && !sessionDocs.has(id));
  const closed = Object.keys(BOOKS).filter((id) => !ready(id));

  // What a connection unlocks: the scope figures of a book, on its row.
  const scopeOf = (id) => {
    const entries = cookbookCount(id);
    const extractions = allExtractions().filter((r) => r.book === id).length;
    return [entries ? `${entries} cookbook entr${entries === 1 ? "y" : "ies"}` : "", extractions ? `${extractions} extraction(s)` : ""]
      .filter(Boolean)
      .join(" + ");
  };

  /* ---- band 1: the first-run walkthrough ---------------------------- */

  // Open when this seat has nothing at all and has not dismissed it.
  const nothingYet = !sessionDocs.size && !records.size && !Object.keys(staged).length && !textOnly.length;
  const startOpen = (firstRun || nothingYet) && !gettingStartedDismissed();
  const gmBand = isGM ? `<h4>${G("gmHead")}</h4><p>${G("gmBody")}</p>` : "";
  const intro = `<details class="acks-extras-importer-gs"${startOpen ? " open" : ""}>
    <summary>${G("title")}</summary>
    <p>${G("intro")}</p>
    ${gmBand}
    <label class="acks-extras-importer-gs-dismiss">
      <input type="checkbox" name="dismiss"${gettingStartedDismissed() ? " checked" : ""}> ${G("dismiss")}
    </label>
  </details>`;

  /* ---- band 2: the shelf -------------------------------------------- */

  // Staging is GM-only (it uploads to the data directory). A player still sees
  // the shelf rows, each saying whether this seat reads the book or the Judge
  // has not shared it; a row's journal button shows only where the journal is visible.
  const openable = (record) => !!game.journal.get(record.journalId)?.visible;
  // A row is drawn from the saved-text status of its book, read from the
  // journal and the store and never from the server, so opening the tab fetches nothing.
  // A book whose journal holds saved text and no PDF page has no staged record; its row
  // (`record` null) is listed only where this seat may observe the journal. Remove is drawn
  // to the seat that owns the row's journal, the test Foundry applies to deleting it.
  const shelfRowFor = (id, record) =>
    shelfRowHtml(
      shelfRowView({
        bookId: id,
        label: BOOKS[id].label,
        fileName: record ? (record.name ?? record.path) : "",
        shared: record ? shelfReadable(record) : true,
        journalId: record && openable(record) ? record.journalId : null,
        textOnly: !record,
        status: bookTextStatus(id),
        isGM,
        owns: !!(record ? game.journal.get(record.journalId) : shelfJournal(id))?.isOwner,
        L,
      }),
      { esc, L },
    );
  const stagedIds = Object.keys(staged).filter((id) => BOOKS[id]);
  const shelfRows = [...stagedIds.map((id) => shelfRowFor(id, staged[id])), ...textOnly.map((id) => shelfRowFor(id, null))].join("");
  // Two ways in, neither needing a seat-local connect first: pick the files to
  // be read, checked and uploaded, or copy them onto the host and scan.
  const shelfControls = isGM
    ? `<div class="acks-extras-importer-reconnect-head acks-extras-importer-band-actions">
         <input type="file" name="shelf-bulk" data-shelf-bulk accept="application/pdf" multiple>
         <span class="notes" data-shelf-bulk-status></span>
       </div>
       <p class="notes">${L("shelfBulkNote")}</p>
       ${notice ? `<p class="notes acks-extras-importer-shelf-notice">${esc(notice)}</p>` : ""}
       <div class="acks-extras-importer-reconnect-head acks-extras-importer-band-actions">
         <button type="button" data-shelf-scan>${L("shelfScanGo")}</button>
         <span class="notes" data-shelf-scan-status></span>
       </div>
       <p class="notes">${L("shelfScanNote", { dir: esc(SHELF_DIR) })}</p>`
    : "";
  // Past a handful the shelf list collapses behind its count, as the book groups do.
  const shelfList = !shelfRows
    ? `<p class="notes">${L(isGM ? "shelfEmpty" : "shelfEmptyPlayer")}</p>`
    : stagedIds.length + textOnly.length > 4
      ? `<details class="acks-extras-importer-book-group"><summary data-shelf-count>${foldSummaryHtml({ count: stagedIds.length, textOnly: textOnly.length, tally: bookTextTally([...stagedIds, ...textOnly]), esc, L })}</summary>${shelfRows}</details>`
      : shelfRows;
  const shelfBand = `<section class="acks-extras-importer-band">
    <h4>${L("shelfHead")}</h4>
    ${shelfList}
    ${shelfRows ? `<p class="notes">${L("shelfJournalNote", { folder: esc(L("shelfFolder")) })}</p>` : ""}
    ${shelfControls}
  </section>`;

  /* ---- band 3: controls that answer for several books --------------- */

  // One control for both jobs: re-granting the remembered folder, or choosing one.
  const folderControl = dir
    ? `<button type="button" data-folder="reopen">${L("reconnectFolderGo")}</button>`
    : fsa
      ? `<button type="button" data-folder="pick">${L("connectFolderGo")}</button>`
      : `<input type="file" name="pdfdir" webkitdirectory>`;
  const localBand = closed.length
    ? `<section class="acks-extras-importer-band">
        <h4>${L("localHead")}</h4>
        <div class="acks-extras-importer-reconnect-head acks-extras-importer-band-actions">
          <button type="button" data-reconnect-all>${L("reconnectAllGo")}</button>
          <input type="file" name="pdf-all" data-bulk accept="application/pdf" multiple>
          ${folderControl}
        </div>
        <p class="notes" data-status-bulk>${L(dir ? "localNoteFolder" : "localNote", { name: esc(dir?.name ?? "") })}</p>
      </section>`
    : "";

  /* ---- band 4: one row per book ------------------------------------- */

  const control = (id, record) => {
    if (staged[id]) return ""; // the server answers for it; nothing to ask this seat
    if (!record) {
      // Never connected here; the row names the book the picker reads.
      return fsa
        ? `<button type="button" data-pick="${esc(id)}">${L("booksConnectGo")}</button>`
        : `<input type="file" name="pdf-${esc(id)}" data-book="${esc(id)}" accept="application/pdf">`;
    }
    if (record.kind === "file") {
      return `<input type="file" name="pdf-${esc(id)}" data-book="${esc(id)}" accept="application/pdf">`;
    }
    return `<button type="button" data-book="${esc(id)}">${L(record.kind === "url" ? "reconnectRetry" : "reconnectGo")}</button>`;
  };
  // "Add to server" on a book that is not open here; nothing is uploaded before
  // the file has been read and identified.
  const stage = (id) => {
    if (!isGM || staged[id]) return "";
    return fsa
      ? `<button type="button" data-shelve-pick="${esc(id)}">${L("shelfAdd")}</button>`
      : `<label class="acks-extras-importer-shelf-pick">${L("shelfAdd")}
           <input type="file" name="shelf-${esc(id)}" data-shelve-file="${esc(id)}" accept="application/pdf">
         </label>`;
  };
  const why = (record) => {
    if (record?.kind === "file") return L("reconnectFile", { name: esc(record.name ?? "") });
    if (record?.kind === "url") return L("reconnectUrlFailed", { where: esc(record.url) });
    return L("reconnectHandle", { where: esc(describeLocation(record)) });
  };
  // What the library holds of each open adventure book's Adventure; only a GM row says.
  const census = new Map();
  if (isGM) {
    for (const id of Object.keys(BOOKS)) {
      if (sessionDocs.has(id) && bookIsJudges(id)) census.set(id, await bookCensus(id).catch(() => null));
    }
  }
  const adventureLine = (id) => {
    const held = census.get(id);
    if (!held) return "";
    const said = held.adventure?.contents ? L("booksAdventure", { domains: 0, ...held.adventure.contents }) : L(held.adventure ? "booksAdventureHeld" : "booksAdventureNone");
    return `<p class="notes" data-adventure="${esc(id)}">${said}</p>`;
  };
  const row = (id, book) => {
    const record = records.get(id);
    const scope = scopeOf(id) || L("booksNoScope");
    if (ready(id)) {
      const where = staged[id] ? L("shelfSource") : record ? ` [${esc(describeLocation(record))}]` : "";
      // Shelving is offered on an open book, whose file has already been identified.
      const stage =
        isGM && !staged[id] ? `<button type="button" data-shelve="${esc(id)}">${L("shelfAdd")}</button>` : "";
      return `<div class="acks-extras-importer-reconnect-row acks-extras-importer-reconnect-done" data-row="${esc(id)}">
        <div class="acks-extras-importer-reconnect-head"><strong>${esc(book.label)}</strong>${stage}</div>
        <p class="notes" data-status="${esc(id)}">${bookIsForm(id) ? L("booksOpenForm") : L("booksOpen", { scope })}${where}</p>
        ${adventureLine(id)}
      </div>`;
    }
    // Readable from the world's saved text with no PDF here: the row is open, and its control and
    // "Add to server" (both asked by the PDF this seat holds, not by being registered) stay.
    const textRead = sessionDocs.has(id);
    const status = textRead
      ? `${L("booksTextOnly", { scope })}${record ? ` ${why(record)}` : ""}`
      : record
        ? why(record)
        : bookIsForm(id)
          ? L("booksAbsentForm")
          : L("booksAbsent", { scope });
    return `<div class="acks-extras-importer-reconnect-row" data-row="${esc(id)}">
      <div class="acks-extras-importer-reconnect-head">
        <strong>${esc(book.label)}</strong>
        ${control(id, record)}
        ${stage(id)}
      </div>
      <p class="notes" data-status="${esc(id)}">${status}</p>
      ${textRead ? adventureLine(id) : ""}
    </div>`;
  };

  const groups = [
    ["booksWaiting", Object.entries(BOOKS).filter(([id]) => pending.includes(id)), true, "booksWaitingTip"],
    ["booksOpenHead", Object.entries(BOOKS).filter(([id]) => sessionDocs.has(id)), false, "booksOpenHeadTip"],
    ["booksAbsentHead", Object.entries(BOOKS).filter(([id]) => !sessionDocs.has(id) && !records.has(id)), false, "booksAbsentHeadTip"],
  ];
  // Waiting books stay expanded; the other two collapse behind their count.
  const bookBands = groups
    .filter(([, list]) => list.length)
    .map(
      ([key, list, open, tip]) => `<details class="acks-extras-importer-book-group"${open ? " open" : ""}>
        <summary><span data-tooltip-text="${esc(L(tip))}">${L(key, { count: list.length })}</span></summary>
        ${list.map(([id, book]) => row(id, book)).join("")}
      </details>`,
    )
    .join("");

  /* ---- the bridge line, and the console's fuller copy ---------------- */

  const windowMs = cacheWindowMs();
  const stamp = stampGet();
  const cached = await idbOp("readonly", (s) => s.getAllKeys(), IDB_BYTES).catch(() => []);
  const bridge = !windowMs
    ? "refresh bridge: off — every page reload re-picks"
    : `refresh bridge: ${windowMs / 1000}s window, ${cached?.length ?? 0} book(s) bridged` +
      // The away figure belongs to the join-time sweep (sweepCache); measured here it is meaningless.
      (stamp ? `, stamped ${Math.round((Date.now() - stamp) / 1000)}s ago` : ", not stamped yet");
  const stateOf = (id) =>
    sessionDocs.has(id)
      ? `OPEN this session${staged[id] ? " (from the shelf)" : ""}${withPdf.has(id) ? "" : " (saved text only, no PDF here)"}`
      : staged[id]
        ? `shelved [${staged[id].path}]`
        : records.has(id)
          ? `remembered [${describeLocation(records.get(id))}]`
          : "not connected";
  console.log(
    `${MODULE_ID} | book status (this seat):\n${Object.entries(BOOKS)
      .map(([id, b]) => `${b.label}: ${stateOf(id)}${scopeOf(id) ? ` — ${scopeOf(id)}` : ""}`)
      .join("\n")}\n${bridge}`,
  );

  const html = `<div class="acks-extras-importer-books" data-books-panel>
      ${intro}${shelfBand}${localBand}
      <section class="acks-extras-importer-band">${bookBands}</section>
      <p class="notes acks-extras-importer-bridge">${esc(bridge)} · ${L("statusNote")}</p>
      <div class="acks-extras-importer-reconnect-head acks-extras-importer-band-actions">
        <button type="button" data-forget class="acks-extras-importer-danger">${L("forgetGo")}</button>
        <span class="notes" data-forget-status></span>
      </div>
    </div>`;

  return {
    html,
    wire: (host, { rerender }) => {
      // Scoped to the panel: the manager's other tabs carry a `data-book` button too.
      const root = host.querySelector("[data-books-panel]") ?? host;
      // Waiting for a click: the remembered books not open, and the books open from the world's
      // saved text whose PDF this seat remembers but does not hold yet.
      const waiting = [...pending, ...Object.keys(BOOKS).filter((id) => records.has(id) && sessionDocs.has(id) && !withPdf.has(id))];
      const left = new Set(waiting);
      const settle = (bookId, ok, message) => {
        const status = root.querySelector(`[data-status="${bookId}"]`);
        if (status) status.textContent = message;
        if (!ok) return;
        left.delete(bookId);
        root.querySelector(`[data-row="${bookId}"]`)?.classList.add("acks-extras-importer-reconnect-done");
      };
      const say = (selector, text) => {
        const el = root.querySelector(selector);
        if (el) el.textContent = text;
      };
      /**
       * Builds the panel again, carrying the report of what just happened. Every
       * band is a snapshot taken at build time, so a change to the shelf needs a
       * rebuild of all of them.
       */
      const rebuild = async (report = "") => rerender(report);

      /* -- band 1 ---------------------------------------------------- */

      // Persists on toggle: a dialog closed by Escape or the X never reads its form.
      root.querySelector("input[name=dismiss]")?.addEventListener("change", (ev) => {
        game.settings.set(MODULE_ID, SETTING_DISMISSED, ev.currentTarget.checked);
      });

      /* -- band 2: the shelf ----------------------------------------- */

      /**
       * The listeners of one shelf row: open its journal, read its text again,
       * remove it. A row drawn again while a run starts, reads a page or ends is
       * wired again here, since replacing it drops its listeners.
       */
      const wireShelfRow = (row) => {
        for (const button of row.querySelectorAll("button[data-shelf-open]")) {
          button.addEventListener("click", () => game.journal.get(button.dataset.shelfOpen)?.sheet.render(true));
        }
        for (const button of row.querySelectorAll("button[data-shelf-read]")) {
          // No confirm: nothing is deleted, since each read writes a file of its own. The row
          // draws "Reading…" from the store's run, which starts inside this call.
          button.addEventListener("click", () => {
            button.disabled = true;
            readBookText(button.dataset.shelfRead).catch((err) => console.error(`${MODULE_ID} | read ${button.dataset.shelfRead}`, err));
          });
        }
        for (const button of row.querySelectorAll("button[data-unshelve]")) {
          button.addEventListener("click", async () => {
            const bookId = button.dataset.unshelve;
            if (parsedBooks.reading(bookId)) return; // a read in flight holds the row's journal
            button.disabled = true;
            const record = shelf()[bookId];
            await shelfPut(bookId, null);
            // The journal goes with the entry; a staged file stays, and the report names its path.
            await rebuild(record ? L("shelfRemoved", { path: record.path }) : L("shelfTextRemoved"));
          });
        }
      };
      for (const row of root.querySelectorAll("[data-shelf-row]")) wireShelfRow(row);

      // The tab follows the store: a run starting or ending redraws that book's row and the
      // fold's counts, and each page a run reads moves the row's line and bar in place.
      const shelfBooks = () => Object.keys(shelf()).filter((id) => BOOKS[id]);
      const redrawShelfRow = (row, bookId, record) => {
        row.insertAdjacentHTML("afterend", shelfRowFor(bookId, record));
        const fresh = row.nextElementSibling;
        row.remove();
        if (fresh) wireShelfRow(fresh);
      };
      // A change in which books the world lets this seat read (`syncShelf`), or a row whose
      // record is gone, redraws the whole tab once the burst of writes behind it has landed.
      let rebuildTimer = null;
      const rebuildSoon = () => {
        clearTimeout(rebuildTimer);
        rebuildTimer = setTimeout(() => {
          if (root.isConnected) rebuild();
        }, 200);
      };
      shelfWatcher = (bookId, kind) => {
        if (!root.isConnected) {
          shelfWatcher = null;
          clearTimeout(rebuildTimer);
          return;
        }
        const row = root.querySelector(`[data-shelf-row="${bookId}"]`);
        const now = shelf();
        const record = now[bookId] ?? null;
        // A row of a book that holds saved text and no PDF page is drawn with no record.
        const textRow = !record && textOnlyBooks(now).includes(bookId);
        if (kind === "world" || (row && !record && !textRow)) return rebuildSoon();
        if (!row || (!record && !textRow)) return;
        if (kind === "progress") {
          const p = parsedBooks.progress(bookId);
          if (!p) return;
          const bar = row.querySelector("[data-text-bar]");
          if (!bar) return redrawShelfRow(row, bookId, record);
          say(`[data-text-line="${bookId}"]`, L("textLineReading", { page: p.page.toLocaleString("en-US"), total: p.total.toLocaleString("en-US") }));
          bar.setAttribute("aria-valuenow", String(p.page));
          bar.setAttribute("aria-valuemax", String(p.total));
          bar.firstElementChild?.setAttribute("style", `width:${Math.round((100 * p.page) / Math.max(1, p.total))}%`);
          return;
        }
        redrawShelfRow(row, bookId, record);
        const summary = root.querySelector("[data-shelf-count]");
        if (summary) {
          const textBooks = textOnlyBooks();
          summary.innerHTML = foldSummaryHtml({ count: shelfBooks().length, textOnly: textBooks.length, tally: bookTextTally([...shelfBooks(), ...textBooks]), esc, L });
        }
      };

      for (const button of root.querySelectorAll("button[data-shelve]")) {
        button.addEventListener("click", async () => {
          const bookId = button.dataset.shelve;
          button.disabled = true;
          say(`[data-status="${bookId}"]`, L("shelfUploading"));
          try {
            const record = await shelveOpen(bookId);
            if (!record) throw saidError("shelfUploadFailed");
            button.remove();
            await rebuild(L("shelfHeld", { name: record.name }));
          } catch (err) {
            console.error(`${MODULE_ID} | shelve ${bookId}`, err);
            say(`[data-status="${bookId}"]`, failureText(err, "shelfUploadFailedWhy"));
            button.disabled = false;
          }
        });
      }

      // Staging a book this seat does not have open, from its own row or several
      // at once from the shelf band; both land in `stageFile`.
      const stageInto = async (bookId, file, control) => {
        if (control) control.disabled = true;
        say(`[data-status="${bookId}"]`, L("shelfUploading"));
        try {
          const record = await stageFile(bookId, file);
          settle(bookId, true, L("shelfHeld", { name: record.name }));
          root.querySelector(`[data-row="${bookId}"] button[data-shelve-pick]`)?.remove();
          root.querySelector(`[data-row="${bookId}"] .acks-extras-importer-shelf-pick`)?.remove();
          return true;

        } catch (err) {
          console.error(`${MODULE_ID} | add ${bookId} to the server`, err);
          say(`[data-status="${bookId}"]`, failureText(err, "shelfUploadFailedWhy"));
          if (control) control.disabled = false;
          return false;
        }
      };

      for (const button of root.querySelectorAll("button[data-shelve-pick]")) {
        button.addEventListener("click", async () => {
          const bookId = button.dataset.shelvePick;
          try {
            const [handle] = await window.showOpenFilePicker({
              multiple: false,
              types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }],
            });
            if (await stageInto(bookId, await handle.getFile(), button)) await rebuild(L("shelfScanDone", { count: 1 }));
          } catch (err) {
            if (err?.name === "AbortError") return; // the reader closed the picker
            console.error(`${MODULE_ID} | add ${bookId} to the server`, err);
            say(`[data-status="${bookId}"]`, L("shelfUploadFailed"));
          }
        });
      }

      for (const input of root.querySelectorAll("input[type=file][data-shelve-file]")) {
        input.addEventListener("change", async () => {
          const file = input.files?.[0];
          if (file && (await stageInto(input.dataset.shelveFile, file, input))) {
            await rebuild(L("shelfScanDone", { count: 1 }));
          }
        });
      }

      const shelfBulk = root.querySelector("input[type=file][data-shelf-bulk]");
      shelfBulk?.addEventListener("change", async () => {
        const files = [...(shelfBulk.files ?? [])];
        if (!files.length) return;
        shelfBulk.disabled = true;
        say("[data-shelf-bulk-status]", L("shelfUploading"));
        // The files' own evidence decides (remembered name, seen size, or the
        // book's title in the filename); a file that names no book is reported by name.
        const candidates = Object.keys(BOOKS).filter((id) => !shelf()[id]);
        const { matched, unmatched } = matchFilesToBooks(files, candidates, records);
        let added = 0;
        // Sequential, to bound the PDFs in memory.
        for (const [bookId, file] of matched) if (await stageInto(bookId, file)) added++;
        shelfBulk.disabled = false;
        shelfBulk.value = "";
        const report = unmatched.length
          ? L("shelfBulkUnmatched", { count: added, files: unmatched.map((f) => f.name).join(", ") })
          : L("shelfScanDone", { count: added });
        if (added) await rebuild(report);
        else say("[data-shelf-bulk-status]", report);
      });

      const scanBtn = root.querySelector("[data-shelf-scan]");
      scanBtn?.addEventListener("click", async () => {
        scanBtn.disabled = true;
        say("[data-shelf-scan-status]", L("shelfScanning"));
        try {
          const { matched, unmatched, held, missing } = await scanShelf();
          if (missing) {
            say("[data-shelf-scan-status]", L("shelfNoDir", { dir: SHELF_DIR }));
            return;
          }
          let added = 0;
          // Sequential, to bound the PDFs in memory.
          for (const [bookId, file] of matched) {
            if (await shelvePath(bookId, file.path, { name: file.name })) added++;
          }
          const report = added
            ? L("shelfScanDone", { count: added })
            : unmatched.length
              ? L("shelfScanNone", { skipped: unmatched.length })
              : L("shelfScanHeld", { count: held.length });
          if (added) await rebuild(report);
          else say("[data-shelf-scan-status]", report);
        } catch (err) {
          console.error(`${MODULE_ID} | shelf scan`, err);
          say("[data-shelf-scan-status]", failureText(err, "shelfScanFailed"));
        } finally {
          scanBtn.disabled = false;
        }
      });

      /* -- band 3: several books at once ----------------------------- */

      const reconnectBtn = root.querySelector("[data-reconnect-all]");
      reconnectBtn?.addEventListener("click", async () => {
        reconnectBtn.disabled = true;
        // The gesture goes first: transient activation lasts seconds, less than
        // a book read takes.
        let folderOpened = [];
        if (dir && left.size) {
          try {
            let perm = await dir.handle.queryPermission({ mode: "read" });
            if (perm === "prompt") perm = await dir.handle.requestPermission({ mode: "read" });
            if (perm === "granted") folderOpened = await reopenFromFolder(dir, records, settle);
          } catch (err) {
            console.warn(`${MODULE_ID} | reconnect all: folder`, err);
          }
        }
        // Then everything that needs no gesture: the shelf, served paths, bridged
        // bytes, and any handle whose permission still stands.
        await restoreShelf();
        const stillWaiting = await restoreBooks();
        const gained = [];
        for (const id of waiting) if (sessionDocs.has(id) && (await pdfHere(id))) gained.push(id);
        for (const id of gained) if (left.has(id)) settle(id, true, L("reconnectOpened"));
        const blocked = stillWaiting.filter((id) => !sessionDocs.has(id));
        // A book the folder opened is also one of `waiting` that is now open: counted once.
        const opened = new Set([...folderOpened, ...gained]).size;
        // A seat with nothing waiting (its books are on the server) gets its own "nothing" message.
        say(
          "[data-status-bulk]",
          blocked.length
            ? L("reconnectAllPartial", { books: blocked.map((id) => REGISTRY[id]?.label ?? id).join(", ") })
            : opened
              ? L("reconnectAllDone", { count: opened })
              : L("reconnectAllNothing"),
        );
        reconnectBtn.disabled = false;
      });

      const bulkInput = root.querySelector("input[type=file][data-bulk]");
      bulkInput?.addEventListener("change", async () => {
        const files = [...(bulkInput.files ?? [])];
        if (!files.length) return;
        bulkInput.disabled = true;
        // Matched against every book not open, not only the remembered ones: this
        // is also how a seat connects for the first time.
        // A book open from the world's saved text alone still takes its PDF.
        const nowWithPdf = await booksWithPdf(records);
        const candidates = Object.keys(BOOKS).filter((id) => !(sessionDocs.has(id) && nowWithPdf.has(id)));
        const { matched, unmatched } = matchFilesToBooks(files, candidates, records);
        let opened = 0;
        for (const [bookId, file] of matched) {
          try {
            await ingestBook(bookId, await file.arrayBuffer(), { cache: file });
            const record = records.get(bookId);
            if (record?.kind === "handle") {
              // Never downgrade a handle to a name-only record; refresh the size so
              // a renamed copy still matches next time.
              await locationPut(bookId, { ...record, size: file.size }).catch((err) =>
                console.warn(`${MODULE_ID} | could not update remembered location for ${bookId}`, err),
              );
            } else {
              await rememberFile(bookId, file);
            }
            opened++;
            settle(bookId, true, L("reconnectOpened"));
          } catch (err) {
            console.error(`${MODULE_ID} | connect ${bookId} from ${file.name}`, err);
            settle(bookId, false, err.wrongBook ? err.message : L("reconnectFailed"));
          }
        }
        bulkInput.disabled = false;
        bulkInput.value = "";
        // Names the files that went unused.
        say(
          "[data-status-bulk]",
          unmatched.length
            ? L("reconnectAllUnmatched", { files: unmatched.map((f) => f.name).join(", ") })
            : L("reconnectAllDone", { count: opened }),
        );
      });

      const folderBtn = root.querySelector("button[data-folder]");
      folderBtn?.addEventListener("click", async () => {
        folderBtn.disabled = true;
        try {
          if (folderBtn.dataset.folder === "reopen") {
            let perm = await dir.handle.queryPermission({ mode: "read" });
            if (perm === "prompt") perm = await dir.handle.requestPermission({ mode: "read" });
            if (perm !== "granted") {
              say("[data-status-bulk]", L("reconnectFolderDenied"));
              return;
            }
            const opened = await reopenFromFolder(dir, records, settle);
            say("[data-status-bulk]", L("reconnectAllDone", { count: opened.length }));
            return;
          }
          // First await after the click: the picker spends the gesture.
          const picked = await window.showDirectoryPicker();
          const handles = await pdfHandlesIn(picked);
          if (!handles.length) {
            say("[data-status-bulk]", L("folderNoPdfs"));
            return;
          }
          const picks = [];
          for (const handle of handles) picks.push({ handle, file: await handle.getFile() });
          const done = await connectFolderPicks(picks, { remember: picked });
          say("[data-status-bulk]", L("reconnectAllDone", { count: done?.length ?? 0 }));
          for (const id of left) {
            if (sessionDocs.has(id) && (await pdfHere(id))) settle(id, true, L("reconnectOpened"));
          }
        } catch (err) {
          if (err?.name === "AbortError") return; // dismissing the OS picker is an answer
          console.error(`${MODULE_ID} | folder connect`, err);
          say("[data-status-bulk]", L("reconnectFailed"));
        } finally {
          folderBtn.disabled = false;
        }
      });

      root.querySelector("input[name=pdfdir]")?.addEventListener("change", async (ev) => {
        const files = [...(ev.currentTarget.files ?? [])].filter((f) => /\.pdf$/i.test(f.name));
        if (!files.length) return void say("[data-status-bulk]", L("folderNoPdfs"));
        const done = await connectFolderPicks(files.map((file) => ({ file })));
        say("[data-status-bulk]", L("reconnectAllDone", { count: done?.length ?? 0 }));
      });

      /* -- band 4: one book at a time -------------------------------- */

      for (const button of root.querySelectorAll("button[data-book]")) {
        button.addEventListener("click", async () => {
          const bookId = button.dataset.book;
          button.disabled = true;
          // This click is the fresh gesture the browser was holding out for.
          const ok = await openRemembered(bookId, records.get(bookId), { interactive: true }).catch((err) => {
            console.error(`${MODULE_ID} | reconnect ${bookId}`, err);
            return false;
          });
          button.disabled = ok;
          settle(bookId, ok, ok ? L("reconnectOpened") : L("reconnectFailed"));
        });
      }

      // A book this seat has never opened, on a browser that can remember a
      // handle: the picker is used so the location persists.
      for (const button of root.querySelectorAll("button[data-pick]")) {
        button.addEventListener("click", async () => {
          const bookId = button.dataset.pick;
          button.disabled = true;
          try {
            const handles = await window.showOpenFilePicker({
              multiple: false,
              types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }],
            });
            const handle = handles[0];
            const file = await handle.getFile();
            const done = await ingestPairs(new Map([[bookId, file]]), new Map([[file, { file, handle }]]));
            settle(bookId, !!done.length, done.length ? L("reconnectOpened") : L("reconnectFailed"));
          } catch (err) {
            if (err?.name !== "AbortError") {
              console.error(`${MODULE_ID} | connect ${bookId}`, err);
              settle(bookId, false, L("reconnectFailed"));
            }
          } finally {
            button.disabled = await pdfHere(bookId);
          }
        });
      }

      for (const input of root.querySelectorAll("input[type=file][data-book]")) {
        input.addEventListener("change", async () => {
          const bookId = input.dataset.book;
          const file = input.files?.[0];
          if (!file) return;
          input.disabled = true;
          try {
            // Bridged like every other read: this row serves the seat the refresh bridge is for.
            await ingestBook(bookId, await file.arrayBuffer(), { cache: file });
            await rememberFile(bookId, file); // may be a different copy than last time
            settle(bookId, true, L("reconnectOpened"));
          } catch (err) {
            console.error(`${MODULE_ID} | connect ${bookId}`, err);
            input.disabled = false;
            settle(bookId, false, err.wrongBook ? err.message : L("reconnectFailed"));
          }
        });
      }

      /* -- the footer ------------------------------------------------ */

      const forgetBtn = root.querySelector("[data-forget]");
      forgetBtn?.addEventListener("click", async () => {
        const confirmed = await foundry.applications.api.DialogV2.confirm({
          classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
          window: { title: L("forgetGo") },
          content: dialogContent(`<p>${L("forgetConfirm")}</p>`),
          rejectClose: false,
        });
        if (!confirmed) return;
        await forgetBooks();
        say("[data-forget-status]", L("forgetDone"));
      });
    },
  };
}

/**
 * Open the import manager on its Books tab. `opts` is `booksPanel`'s: the
 * first-run walkthrough, or a notice to carry into the panel. Every seat may
 * open it; a seat that is not a GM sees this tab alone. Resolves to the window.
 */
const openBooksDialog = (opts = {}) => openImportManager({ tab: "books", ...opts });

/**
 * Re-read every book a granted directory holds, settling each row as it lands.
 * Shared by the folder button and Reconnect all. Matches run against every book
 * not open, so a folder can also connect a book this seat never named.
 */
async function reopenFromFolder(dir, records, settle) {
  const handles = await pdfHandlesIn(dir.handle);
  const byFile = new Map();
  for (const handle of handles) byFile.set(await handle.getFile(), handle);
  const withPdf = await booksWithPdf(records);
  const candidates = Object.keys(BOOKS).filter((id) => !(sessionDocs.has(id) && withPdf.has(id)));
  const { matched } = matchFilesToBooks([...byFile.keys()], candidates, records);
  const opened = [];
  // Sequential, to bound the PDFs in memory.
  for (const [bookId, file] of matched) {
    try {
      await ingestBook(bookId, await file.arrayBuffer(), { cache: file });
      const handle = byFile.get(file);
      // The per-file handle is remembered too, for the per-row Unlock.
      await locationPut(bookId, { kind: "handle", handle, name: handle.name ?? null, size: file.size }).catch((err) =>
        console.warn(`${MODULE_ID} | could not remember ${bookId} from the folder`, err),
      );
      opened.push(bookId);
      settle?.(bookId, true, game.i18n.localize(`${LANG_PREFIX}.ui.reconnectOpened`));
    } catch (err) {
      console.error(`${MODULE_ID} | folder reconnect ${bookId} from ${file.name}`, err);
      settle?.(bookId, false, game.i18n.localize(`${LANG_PREFIX}.ui.reconnectFailed`));
    }
  }
  return opened;
}

/**
 * Reconnect on demand: retries the silent pass that runs on join, then opens
 * the Books tab whatever the outcome.
 *
 * Three api names reach this one tab and are kept for macros that call them:
 * connectBook, reconnectBooks, bookStatus.
 */
async function reconnectBooks() {
  await restoreShelf();
  await restoreBooks();
  return openBooksDialog();
}

/** Which books this seat can read, and how much of each — the same tab. */
async function bookStatus() {
  return openBooksDialog();
}

/**
 * Drops this computer's remembered book locations, the bridged bytes and the
 * open books, and notifies what was cleared. The world's records and saved text
 * are world data and are untouched: the books they let this seat read are
 * registered again at once.
 * See docs/importer/DECISIONS.md, "A book the server holds asks nobody for anything (2026-08-21)".
 */
async function forgetBooks() {
  // The success toast reflects each clear's outcome.
  let allCleared = true;
  const attempt = async (label, clear) => {
    try {
      await clear();
    } catch (err) {
      allCleared = false;
      console.warn(`${MODULE_ID} | forget books: ${label} could not be cleared`, err);
    }
  };
  await attempt("remembered locations", locationClear);
  // The bridge goes with the locations, or the next reload would reopen the dropped books.
  await attempt("bridged book bytes", bytesClear);
  await stampClear();
  // Cleared first, so nothing reads a document while it is being torn down;
  // each one's worker is released, and one that refuses does not hold the rest.
  const dropped = [...sessionDocs];
  sessionDocs.clear();
  worldOnly.clear();
  // Before any release waits, so a read never finds the world's books gone.
  restoreShelf();
  for (const [bookId, { doc }] of dropped) {
    try {
      await releaseDoc(doc);
    } catch (err) {
      console.warn(`${MODULE_ID} | forget books: ${bookId} could not be released`, err);
    }
  }
  if (allCleared) {
    ui.notifications.info(noticeText("forgetAllCleared"));
  } else {
    ui.notifications.warn(noticeText("forgetPartlyCleared"));
  }
}

/* -------------------------------------------- */
/*  Browse & load: pick a page, choose headings */
/* -------------------------------------------- */

const slug = (text) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40);

function guessKind(bookId, mode) {
  if (mode === "runin") return "item";
  return bookId === "mm" ? "monster" : "ability";
}

/**
 * GM only: prompts for a book and a PDF page, lets the GM choose headings on it,
 * and loads each as an actor or item (see `pickHeadings`, `loadHeadings`).
 */
async function browseAndLoad() {
  if (!game.user.isGM) return ui.notifications.warn(noticeText("browseGmOnly"));

  const options = Object.entries(BOOKS)
    .map(([id, b]) => `<option value="${id}">${b.label}${sessionDocs.has(id) ? " ✓ open" : ""}</option>`)
    .join("");
  const step1 = `
    <div class="form-group"><label>${game.i18n.localize(`${LANG_PREFIX}.ui.connectBook`)}</label>
      <select name="book">${options}</select></div>
    <div class="form-group"><label>${game.i18n.localize(`${LANG_PREFIX}.ui.browsePage`)}</label>
      <input type="number" name="page" min="1" step="1" placeholder="PDF page #"></div>
    <p class="notes">${game.i18n.localize(`${LANG_PREFIX}.ui.browseNote`)}</p>`;

  await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize(`${LANG_PREFIX}.ui.browseTitle`) },
    classes: ["acks-ui", "acks-extras-importer-dialog"],
    content: dialogContent(step1),
    ok: {
      label: game.i18n.localize(`${LANG_PREFIX}.ui.browseGo`),
      callback: async (event, button) => {
        const form = button.form;
        const bookId = form.elements.book.value;
        const page = parseInt(form.elements.page.value, 10);
        if (!Number.isFinite(page) || page < 1) return ui.notifications.warn(noticeText("browsePageNeeded"));
        if (!sessionDocs.has(bookId)) {
          return ui.notifications.warn(noticeText("browseBookClosed", { book: BOOKS[bookId].label }));
        }
        return pickHeadings(bookId, page);
      },
    },
  });
}

async function pickHeadings(bookId, page) {
  const { doc, title } = sessionDocs.get(bookId);
  if (page > doc.numPages) return ui.notifications.warn(noticeText("browsePastEnd", { page, pages: doc.numPages }));
  const pageData = await pageItems(doc, page);
  const heads = listHeadings(pageData);
  if (!heads.length) return ui.notifications.warn(noticeText("browseNoAnchors", { page }));

  const rows = heads
    .map(
      (h, i) => `<label class="acks-extras-importer-browse-row">
        <input type="checkbox" name="sel" value="${i}">
        <span>${esc(h.text)}</span>
        <span class="acks-extras-importer-cite">${h.mode === "display" ? game.i18n.localize(`${LANG_PREFIX}.ui.modeDisplay`) : game.i18n.localize(`${LANG_PREFIX}.ui.modeRunin`)}</span>
      </label>`,
    )
    .join("");
  const kinds = ["auto", "monster", "ability", "item"]
    .map((k) => `<option value="${k}">${game.i18n.localize(`${LANG_PREFIX}.ui.kind.${k}`)}</option>`)
    .join("");
  const content = `
    <p class="notes">${game.i18n.format(`${LANG_PREFIX}.ui.browseFound`, { n: heads.length, book: BOOKS[bookId].label, page })}</p>
    <div class="acks-extras-importer-browse-list">${rows}</div>
    <div class="form-group"><label>${game.i18n.localize(`${LANG_PREFIX}.ui.kindLabel`)}</label>
      <select name="kind">${kinds}</select></div>`;

  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.format(`${LANG_PREFIX}.ui.browsePick`, { book: BOOKS[bookId].label, page }), resizable: true },
    classes: ["acks-ui", "acks-extras-importer-dialog"],
    position: { width: 480 },
    content: dialogContent(content),
    ok: {
      label: game.i18n.localize(`${LANG_PREFIX}.ui.browseLoad`),
      callback: async (event, button) => {
        const form = button.form;
        const kindChoice = form.elements.kind.value;
        const picked = [...form.querySelectorAll('input[name="sel"]:checked')].map((el) => heads[+el.value]);
        if (!picked.length) return ui.notifications.warn(noticeText("browseNothingSelected"));
        return loadHeadings(bookId, page, pageData, picked, kindChoice, title);
      },
    },
  });
}

async function loadHeadings(bookId, page, pageData, picked, kindChoice) {
  const dyn = foundry.utils.deepClone(dynamicExtractions());
  let created = 0;
  for (const head of picked) {
    const prose = head.mode === "runin" ? extractRunin(pageData, head.text) : extractDisplay(pageData, head.text);
    if (!prose) {
      ui.notifications.warn(noticeText("browseHeadingEmpty", { heading: head.text }));
      continue;
    }
    const name = head.text.replace(/:$/, "");
    const extraction = {
      id: `dyn.${bookId}.${page}.${slug(name)}`,
      book: bookId,
      page,
      mode: head.mode,
      heading: head.text,
      cite: `${bookId.toUpperCase()} PDF p. ${page}`,
      kind: kindChoice === "auto" ? guessKind(bookId, head.mode) : kindChoice,
      name,
      dynamic: true,
    };
    dyn[extraction.id] = extraction;
    const created0 = await createDocFor(extraction, prose);
    if (extraction.kind === "monster") await applyStatsToActor(created0, sessionDocs.get(bookId).doc, pageData, extraction);
    created++;
  }
  if (!created) return;
  await game.settings.set(MODULE_ID, SETTING_DYNAMIC, dyn);
  ui.notifications.info(noticeText("browseDone", { n: created, book: BOOKS[bookId].label, page }));
}

/* -------------------------------------------- */
/*  Stat setup (numbers → world actor data)     */
/* -------------------------------------------- */

/** The world data directory page and scene art uploads into; art must render on every client's canvas. */
const ART_DIR = "acks-extras-art";

/**
 * Filename → full path for everything already in the art directory, listed once
 * per session. The listing changes only when this seat uploads, and every
 * upload updates the map.
 */
let artListing = null;
function artIndex(FP) {
  // The promise is cached, so concurrent import workers share one listing.
  artListing ??= (async () => {
    const map = new ArtIndex();
    try {
      const listing = await FP.browse("data", ART_DIR);
      for (const f of listing?.files ?? []) map.set(f.split("/").pop(), f);
    } catch {
      /* directory does not exist yet — an empty map, not a failure */
    }
    return map;
  })();
  return artListing;
}

/** Directory creations already asked for this session, by directory. */
const ensuredDirs = new Map();

/**
 * Create a data directory once per session. Core rejects the create when the
 * directory exists, which is the usual case, so the answer is remembered rather
 * than asked again on every upload.
 */
function ensureDirectory(FP, dir) {
  if (!ensuredDirs.has(dir)) {
    ensuredDirs.set(
      dir,
      FP.createDirectory("data", dir).catch((err) =>
        console.debug(`${MODULE_ID} | art directory "${dir}" not created (it usually already exists)`, err),
      ),
    );
  }
  return ensuredDirs.get(dir);
}

/**
 * The usable art file already on disk for an extraction id, or null. Shared with the
 * importers so a re-import can skip the `art` OP entirely, not merely the
 * upload. A tiny file (a corrupt or aborted upload) or one deleted since the
 * listing was taken counts as absent.
 */
const cachedArt = (id) => cachedFile(`${String(id).replaceAll(".", "-")}.png`);

/** The image extensions Foundry serves, lower-case; an upload converter may turn a png into any of them. */
const imageExtensions = () =>
  new Set(Object.keys(globalThis.CONST?.IMAGE_FILE_EXTENSIONS ?? {}).concat(["png", "webp", "jpg", "jpeg", "avif", "gif", "svg", "bmp"]));

/** A listing name split at its last dot: `{stem, ext}`, the extension lower-case. */
function splitArtName(name) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? { stem: name, ext: "" } : { stem: name.slice(0, dot), ext: name.slice(dot + 1).toLowerCase() };
}

/**
 * The art listing: filename → path. `set` keys an entry by the name's stem and
 * the extension of the path it is given, so an upload that a converter renamed
 * (png to webp) is recorded as the file that is there. An entry set again moves
 * to the end, which is the most recent.
 */
class ArtIndex extends Map {
  set(name, path) {
    const ext = splitArtName(String(path).split("?")[0].split("/").pop()).ext || splitArtName(name).ext;
    const key = `${splitArtName(name).stem}.${ext}`;
    this.delete(key);
    return super.set(key, path);
  }
}

/**
 * The usable file already in the art directory with this filename's stem and any
 * image extension, or null — the check `cachedArt` describes. When several
 * extensions are held (a converter left the png beside its webp), the file with
 * the latest Last-Modified wins; a tie, or a server that sends none, takes the
 * one listed or uploaded last. The path returned is the file that is there.
 */
async function cachedFile(filename) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  const index = await artIndex(FP);
  const exts = imageExtensions();
  const stem = splitArtName(filename).stem;
  const held = [...index].filter(([name]) => {
    const parts = splitArtName(name);
    return parts.stem === stem && exts.has(parts.ext);
  });
  let best = null;
  for (const [name, path] of held.reverse()) {
    const head = await fetch(path, { method: "HEAD" }).catch(() => null);
    const size = parseInt(head?.headers?.get("content-length") ?? "0", 10);
    if (!head?.ok || size < 1024) {
      index.delete(name);
      continue;
    }
    const time = Date.parse(head.headers.get("last-modified") ?? "") || 0;
    if (!best || time > best.time) best = { path, time };
  }
  return best?.path ?? null;
}

/**
 * Extracts and uploads a page illustration without touching an actor, returning
 * `{path, width, height}` or null (`cached: true` when a file was reused). The
 * placed image itself is extracted first; the placement-box page-render crop is
 * the fallback for a seat whose decoders fail.
 */
async function uploadPageArt(doc, extraction) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  const dir = ART_DIR;
  const filename = `${extraction.id.replaceAll(".", "-")}.png`;
  const existing = await cachedArt(extraction.id);
  if (existing) return { path: existing, width: 0, height: 0, cached: true };
  // A file already on the server is reused by any seat; making one is the permission to upload files.
  if (!game.user.can("FILES_UPLOAD")) return null;
  const index = await artIndex(FP);
  const art =
    (await extractPageArt(doc, extraction.page, extraction.name ?? null)) ??
    (extraction.box ? await extractPageArtRegion(doc, extraction.page, extraction.box) : null);
  if (!art) return null;
  await ensureDirectory(FP, dir);
  const file = new File([art.blob], filename, { type: "image/png" });
  const res = await FP.upload("data", dir, file, {}, { notify: false });
  if (!res?.path) return null;
  index.set(filename, res.path); // the listing stays true without re-browsing
  return { path: res.path, width: art.width, height: art.height };
}

/**
 * Renders and uploads a scene extraction's picture, returning `{path, width,
 * height}` or null. The file is named by the extraction's id AND its picture key,
 * so a held picture is reused only while the extraction draws the same one.
 *
 * `pixelsPerPoint` is a grid extraction's scale as the map step measured it
 * (`gridScenePlan`); without one the picture is cut at the extraction's
 * feet-per-point scale.
 */
async function uploadSceneMap(doc, id, extraction, { pixelsPerPoint } = {}) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  const frame = sceneFrame(extraction, { pixelsPerPoint });
  const stem = `${String(id).replaceAll(".", "-")}-${pictureKey(extraction)}`;
  for (const ext of ["webp", "png"]) {
    const existing = await cachedFile(`${stem}.${ext}`);
    if (existing) return { path: existing, width: frame.width, height: frame.height, cached: true };
  }
  const art = await extractPageMap(doc, extraction.page, extraction.crop, frame, turnMatrix(frame));
  if (!art) return null;
  await ensureDirectory(FP, ART_DIR);
  const filename = `${stem}.${art.ext}`;
  const res = await FP.upload("data", ART_DIR, new File([art.blob], filename, { type: art.blob.type }), {}, { notify: false });
  if (!res?.path) return null;
  (await artIndex(FP)).set(filename, res.path);
  return { path: res.path, width: art.width, height: art.height };
}

/**
 * Cuts and uploads one picture of a book's art extraction, a sibling of
 * `uploadSceneMap`: `{path, cached}`, or `{reason}` when it cannot be made.
 * The file is `<stem>.<image extension>` in the art directory, and one
 * already there (`cachedFile`) answers with no PDF read. A picture
 * (`box` and `size`) is selected by its box and verified by its size
 * (`placedPicture`), then encoded (`pictureBlob`); a picture that does not
 * decode on this seat is cut from the rendered page at its box instead, but a
 * box or size miss (another printing) is refused. A crop (`crop`, as
 * `{x0, y0, x1, y1}`) is rendered through the scene crop machinery at 2 pixels
 * to the point, unturned.
 */
async function uploadBookPicture(doc, { stem, page, box, size, crop } = {}) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  for (const ext of ["webp", "png"]) {
    const existing = await cachedFile(`${stem}.${ext}`);
    if (existing) return { path: existing, cached: true };
  }
  let art = null;
  if (crop) {
    const frame = sceneFrame({ crop: cropBox(crop) }, { pixelsPerPoint: 2 });
    art = await extractPageMap(doc, page, cropBox(crop), frame, turnMatrix(frame));
    if (!art) return { reason: "render" };
  } else {
    const found = await placedPicture(doc, page, { box, size });
    if (found.reason && found.reason !== "decode") return { reason: found.reason };
    art = found.img ? await pictureBlob(found.img) : null;
    if (!art) {
      const region = await extractPageArtRegion(doc, page, box);
      art = region ? { ...region, ext: "png" } : null;
    }
    if (!art) return { reason: "decode" };
  }
  await ensureDirectory(FP, ART_DIR);
  const filename = `${stem}.${art.ext}`;
  const res = await FP.upload("data", ART_DIR, new File([art.blob], filename, { type: art.blob.type }), {}, { notify: false });
  if (!res?.path) return { reason: "upload" };
  (await artIndex(FP)).set(filename, res.path);
  return { path: res.path, cached: false };
}

/**
 * A scene extraction's walls, traced off the Judge's own page or read from the
 * walls saved with the book's text (`sceneWallTrace`). Returns `{walls,
 * digest}` with the walls in page points, or null when a render failed, the
 * trace threw or it found no wall at all (an extraction that asks for walls is on a
 * plan that has them, so an empty trace is a failed one); the map is then made
 * without walls. Rendered apart from the picture, whose scale and cache differ.
 */
async function traceSceneWalls(doc, id, extraction) {
  try {
    const { traced, saved } = await sceneWallTrace(doc, id, extraction);
    if (!traced) {
      console.warn(`${MODULE_ID} | map ${id}: its walls could not be rendered; the map is made without them.`);
      return null;
    }
    if (!traced.walls?.length) {
      console.warn(`${MODULE_ID} | map ${id}: its walls ${saved ? "read from the saved text" : "traced"} hold no wall; the map takes none from this trace.`, traced.digest);
      return null;
    }
    console.log(`${MODULE_ID} | map ${id}: walls ${saved ? "read from the saved text" : "traced"}`, traced.digest);
    return traced;
  } catch (err) {
    console.warn(`${MODULE_ID} | map ${id}: its walls could not be traced; the map is made without them.`, err);
    return null;
  }
}

async function importArt(actor, doc, extraction) {
  try {
    const up = await uploadPageArt(doc, extraction);
    if (!up) {
      console.log(`${MODULE_ID} | ${actor.name}: no suitable illustration found on PDF p. ${extraction.page}.`);
      return false;
    }
    await actor.update({ img: up.path, "prototypeToken.texture.src": up.path });
    console.debug(`${MODULE_ID} | ${actor.name}: art ${up.cached ? "reused" : `imported (${up.width}x${up.height})`} -> ${up.path}`);
    return true;
  } catch (err) {
    console.warn(`${MODULE_ID} | ${actor.name}: art import failed`, err);
    return false;
  }
}

async function applyStatsToActor(actor, doc, pageData, extraction) {
  const pairs = extractStatPairs(pageData);
  if (!pairs.length) return ui.notifications.warn(noticeText("applyStatsNoRows", { name: extraction.name, page: extraction.page }));
  // A named proficiency resolves against the library's definitions before it is minted bare.
  const { system, extras, items, applied, unmapped } = mapPairs(pairs, {
    proficiency: await proficiencyResolver(),
    naturalDamage: naturalWeaponDamageMap(),
    extraordinaryEdges: extraordinaryEdges(),
  });

  // The entry's text goes to `extras.description.appearance`, and nowhere else.
  // Each target is written as one object or path, never a parent plus a dotted
  // leaf of it in the same update().
  const update = { [`flags.${MODULE_ID}.statPairs`]: pairs };
  const prose = await runExtraction(doc, extraction).catch(() => null);
  extras.description = {
    ...(extras.description ?? {}),
    appearance: bookText(prose ? [prose] : [], extraction.cite, { id: extraction.id, book: extraction.book, page: extraction.page }),
  };
  update[`flags.${MODULE_ID}.extras`] = extras;
  // The appearance written is the one whose digest the stamp records (a repair reads an edit against it).
  Object.assign(update, sumsUpdate(extras.description.appearance, "flags.extras.description.appearance"));
  update.system = system;
  await actor.update(update);
  // Verifies the description landed.
  const back = actor.getFlag(MODULE_ID, "extras")?.description?.appearance;
  console.log(`${MODULE_ID} | ${actor.name}: description ${back ? "VERIFIED on actor" : "MISSING after write (!)"}`);

  // Spoils subsection -> spoil-flagged items (Full Monster Sheet Spoils tab).
  // Book weights are authoritative as printed (stored in 1/6-stone units).
  const spoils = extractSpoils(pageData).map((s) => ({
    name: s.name.charAt(0).toUpperCase() + s.name.slice(1),
    type: "item",
    img: DEFAULT_IMG.ITEM,
    system: { description: "", subtype: "item", quantity: 1, cost: s.cost, weight: 0, weight6: s.weight6 },
    flags: { [MODULE_ID]: { spoil: true, component: true, researchEffects: s.effects } },
  }));

  // Embedded attacks/abilities/spoils: replace previously minted ones (idempotent re-apply).
  const stale = actor.items.filter((i) => i.getFlag(MODULE_ID, "minted")).map((i) => i.id);
  if (stale.length) await actor.deleteEmbeddedDocuments("Item", stale);
  const embed = [...items, ...spoils];
  if (embed.length) {
    await actor.createEmbeddedDocuments(
      "Item",
      embed.map((i) => ({ ...i, flags: { ...(i.flags ?? {}), [MODULE_ID]: { ...(i.flags?.[MODULE_ID] ?? {}), minted: true } } })),
    );
  }

  const gotArt = await importArt(actor, doc, extraction);
  if (!gotArt && !game.user.can("FILES_UPLOAD")) ui.notifications.warn(noticeText("applyStatsNoUpload", { name: actor.name }));

  console.log(
    `${MODULE_ID} | ${actor.name}: stats [${applied.join(", ")}]; ${spoils.length} spoils${unmapped.length ? `; unmapped: ${unmapped.join(", ")}` : ""}`,
  );
  ui.notifications.info(
    noticeText(gotArt ? "applyStatsDoneArt" : "applyStatsDone", {
      name: actor.name,
      stats: applied.length,
      items: items.length,
      spoils: spoils.length,
      raw: unmapped.length,
    }),
  );
}

/** The monster extraction whose name matches an actor's, or `<name> (PoC)`. */
function monsterExtractionForActor(actor) {
  return (
    allExtractions().find(
      (r) =>
        r.kind === "monster" &&
        (actor.name === r.name || actor.name === `${r.name} (PoC)`),
    ) ?? null
  );
}

/** Fill one monster actor from its extraction's book (must be open this session). */
async function fillMonster(actor, extraction) {
  const session = sessionDocs.get(extraction.book);
  if (!session) {
    ui.notifications.warn(noticeText("applyStatsBookClosed", { book: REGISTRY[extraction.book]?.label ?? extraction.book, name: actor.name }));
    return false;
  }
  const pageData = await pageItems(session.doc, extraction.page);
  await applyStatsToActor(actor, session.doc, pageData, extraction);
  return true;
}

/**
 * The monsters Apply Stats acts on: selected tokens plus any monster whose
 * SHEET is open (a monster never placed on a scene has no token), deduped.
 */
function applyStatsTargets() {
  const fromTokens = (canvas.tokens?.controlled ?? []).map((t) => t.actor);
  const open = [...(foundry.applications?.instances?.values?.() ?? []), ...Object.values(ui.windows ?? {})];
  const fromSheets = open.map((app) => app?.document ?? app?.object).filter((d) => d instanceof Actor);
  return [...new Set([...fromTokens, ...fromSheets].filter((a) => a?.type === ACTOR_TYPE.MONSTER))];
}

/**
 * Re-reads stats from the connected book for the selected or open monsters.
 * Never every monster in the world: this rewrites system data. A seat writes
 * the actors it owns (a Judge owns every one) and one notice names the rest.
 */
async function applyStats() {
  const targets = applyStatsTargets();
  if (!targets.length) return ui.notifications.warn(noticeText("applyStatsNoTarget"));
  const selected = targets.filter((actor) => actor.isOwner);
  const notOwned = targets.filter((actor) => !actor.isOwner).map((actor) => actor.name);
  if (notOwned.length) ui.notifications.warn(noticeText("applyStatsNotOwned", { names: nameList(notOwned) }));
  if (!selected.length) return;
  let touched = 0;
  const closed = new Set();
  const unknown = [];
  const noStats = [];
  const noMatch = [];
  for (const actor of selected) {
    // A cookbook-imported monster knows which entry it came from; ask it before
    // resolving by name against `allExtractions()`.
    const refilled = await refillMonster(actor).catch((err) => {
      console.error(`${MODULE_ID} | refill ${actor.name}`, err);
      return { ok: false, reason: "error" };
    });
    if (refilled?.ok) {
      touched++;
      continue;
    }
    if (refilled?.reason === "book-closed") {
      closed.add(REGISTRY[refilled.book]?.label ?? refilled.book);
      continue;
    }
    // Ours, but its entry carries no stat block to re-read; nothing was written, so it is named.
    if (refilled?.reason === "no-stats") {
      noStats.push(actor.name);
      continue;
    }
    // Ours, but this printing did not match; nothing was written, so it is named.
    if (refilled?.reason === "no-match") {
      noMatch.push(actor.name);
      continue;
    }
    if (refilled) continue; // ours; a throw was logged where it happened
    const extraction = monsterExtractionForActor(actor);
    if (!extraction) {
      unknown.push(actor.name);
      continue;
    }
    if (await fillMonster(actor, extraction)) touched++;
  }
  if (closed.size) ui.notifications.warn(noticeText("applyStatsClosed", { books: [...closed].join(", ") }));
  if (noStats.length) ui.notifications.warn(noticeText("applyStatsNoStats", { names: nameList(noStats) }));
  if (noMatch.length) ui.notifications.warn(noticeText("applyStatsNoMatch", { names: nameList(noMatch) }));
  if (unknown.length) ui.notifications.warn(noticeText("applyStatsUnknown", { names: nameList(unknown) }));
  if (touched) ui.notifications.info(noticeText(touched === 1 ? "applyStatsRefilledOne" : "applyStatsRefilledMany", { n: touched }));
}

/* -------------------------------------------- */
/*  Boot                                        */
/* -------------------------------------------- */

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, SETTING_DYNAMIC, { scope: "world", config: false, type: Object, default: {} });
  // The refresh bridge window; client scope, since it is per seat.
  game.settings.register(MODULE_ID, SETTING_REFRESH_CACHE, {
    name: `${LANG_PREFIX}.cache.settingName`,
    hint: `${LANG_PREFIX}.cache.settingHint`,
    scope: "client",
    config: true,
    type: Number,
    range: { min: 0, max: 300, step: 10 },
    default: 60,
    onChange: (value) => {
      // Turning it off clears the cached bytes now, not at the next join.
      if (!Number(value)) {
        bytesClear().catch((err) =>
          console.warn(`${MODULE_ID} | bridged book bytes could not be cleared after disabling the refresh bridge`, err),
        );
        stampClear();
      }
    },
  });
  registerGettingStartedSettings();
  // The token-art mark joins the Actor index fields, so Restore is found without loading a monster.
  declareTokenArtIndexField();
  // The GM's way in from settings to every import control.
  game.settings.registerMenu(MODULE_ID, "importManager", {
    name: `${LANG_PREFIX}.manager.menuName`,
    label: `${LANG_PREFIX}.manager.menuLabel`,
    hint: `${LANG_PREFIX}.manager.menuHint`,
    icon: "fa-solid fa-hanging-sign",
    type: ImportManagerMenu,
    restricted: true,
  });
  // An Adventure the importer wrote imports as a fill, never an overwrite.
  registerBookAdventureHooks();
  wirePdfjs();
});

Hooks.once("ready", async () => {
  initCookbook({ sessionDocs, importArtForPage: importArt, uploadPageArt, cachedArt, uploadSceneMap, uploadBookPicture, traceSceneWalls });
  registerAbilityDirectoryButtons();
  await loadCookbook();
  const api = {
    connectBook, connectBookUrl, reconnectBooks, browseAndLoad, applyStats, bookStatus, forgetBooks,
    /** Put a book on the server from a File this seat holds: read here, checked here, uploaded only then. */
    stageBook: stageFile,
    /** Open a shelved book at a PDF page — what pressing a citation does. */
    openBookPage,
    /** Whether a book is open on this seat. */
    bookOpen: (bookId) => sessionDocs.has(bookId),
    /** The file of a book open on this seat, as fresh bytes, or null when it is not open. */
    bookBytes: openBookBytes,
    cookbookImport, cookbookImportIds, cookbookImportMonsters, cookbookRemoveImports, cookbookImportAbilities, cookbookImportAbilitiesDialog, cookbookUpdateAbilities, cookbookFillCompanions, cookbookPruneAbilities,
    importAbility, cookbookDebug, cookbookCount,
    /** The page reference a cookbook entry prints on, "" where the id is unknown: lib reads it through the api, never by import. */
    cookbookCite,
    cookbookImportTables,
    cookbookImportJournals, cookbookImportPoiPlaces, cookbookImportMarketProfiles, cookbookImportFactions, cookbookImportDomains, cookbookImportRollTables, cookbookImportScenes, cookbookAudit, lastAudit,
    cookbookReimportShelf, reimportableShelves, cookbookReimportBook, reimportableBooks, cookbookReimportEntries,
    /** What the rebuild control offers (shelves, books, tables), and the run of one of its values. */
    rebuildOptions, runRebuildPick,
    cookbookImportAdventures, bookCensus,
    /** Maps taken out of a book's Adventure into the world, and what a hand deletion took mended (GM seat). */
    takeOutMaps, restoreMissing,
    /** The importer documents nothing uses and a stored Adventure can bring back: listed (`dryRun`, the default) or removed from the active Judge's seat. */
    clearUnused,
    /** The Adventures tab's books with their maps (`adventureShelf`), and the map a place of the world is (`placeMap`). */
    adventureShelf, placeMap,
    /** An adventure book repaired in place as one unit, and the books it offers. */
    cookbookReimportAdventure, adventureBooks,
    cookbookImportAdventureItems, cookbookImportBookArt, cookbookImportMagicItems, cookbookImportLinks,
    /** The whole import chain, in dependency order — the "Import Everything" control. */
    importEverything: () => runImportEverything(),
    /** Every open book and adventure book repaired in place, asked once; `mode` is ignored. */
    reimportEverything: (mode, opts) => cookbookReimportEverything(mode, opts),
    /** One step of the chain by its `GM_STEPS` key. */
    importStep: runImportStep,
    /** The import manager window, on `tab` when given. */
    openImportManager,
    importEquipment, importAllEquipment, cookbookEquipmentIds,
    importWeapons, importArmor,
    importClasses, cookbookUpdateClasses, importTemplatePackages, importTraps, importSpells, importVariations, importVehicles, importMerchandise,
    /** One shelved book's saved-text state and the controls this seat is offered; `bookTextTally` counts a list's stale and refused. */
    bookText: bookTextStatus, bookTextTally,
    /** Make a shelved book's text again on a GM seat; resolves `{ok, pointer|error}` and reports through `notify`. */
    readBookText,
    /** Opens the Books tab with the first-run walkthrough open. */
    gettingStarted: () => openBooksDialog({ firstRun: true }),
    /** The importer's page reads of one imported document, `{rawTable: [engineTable, …]}`: what the Ruledata Browser sets apart and will not edit. */
    rawTablesOf,
    RECIPES: EXTRACTIONS, BOOKS,
  };
  acksExtras.importer = api;
  installImportManager({
    api,
    booksPanel,
    steps: GM_STEPS,
    runStep: runImportStep,
    // "import" is the chain; any other mode is the repair over every open book.
    runEverything: (mode = "import") => (mode === "import" ? runImportEverything() : api.reimportEverything()),
    merchandise: () => acksExtras.markets?.buildMerchandiseFromTables?.(),
    lib: () => acksExtras.lib,
    tokenArt: { sources: tokenArtSources, apply: applyTokenArt, restore: restoreTokenArt, hasFlag: hasTokenArtFlag },
  });
  listenForCites();
  Hooks.on("openDetachedWindow", listenForCites);

  // The ability-resolution contract (docs/lib/API.md), through which other
  // features embed proficiency packages without naming this feature.
  services.register("ability-provider", { resolve: resolveAbilities });
  // The cookbook-items contract: the Item made of a cookbook entry, for a roll that links its row.
  services.register("cookbook-items", cookbookItemsProvider);
  console.log(
    `${MODULE_ID} | ready. Macros in the "ACKS Extras Macros" compendium (folders "Your Books" and "Import from your books"), or: acksExtras.importer.bookStatus() · acksExtras.importer.cookbookImport() · acksExtras.importer.cookbookImportAbilitiesDialog() · acksExtras.importer.cookbookUpdateAbilities() · acksExtras.importer.importClasses() · acksExtras.importer.cookbookUpdateClasses() · acksExtras.importer.browseAndLoad().`,
  );

  // Before anything reads bytes: empty the bridge unless this load is a reload inside its window.
  await sweepCache();
  startCacheHeartbeat();

  // The world's books first, so none waits for a gesture, and followed from here
  // on; then what this browser remembers. The same window opens for whatever is
  // left, or with its walkthrough open on a seat with nothing anywhere.
  watchShelf();
  await restoreShelf();
  const pending = await restoreBooks();
  if (pending.length) await openBooksDialog();
  else if (!sessionDocs.size && !(await locations()).size && !Object.keys(shelf()).length && !gettingStartedDismissed()) {
    await openBooksDialog({ firstRun: true });
  }
});
