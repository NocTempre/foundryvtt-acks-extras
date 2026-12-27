// @ts-check
/* global game, console, CONFIG */
/**
 * The imported library, wherever it lives: a read is world sidebar PLUS every
 * shelf, in that order, and it is SYNCHRONOUS because its callers are sheet
 * getters and `_prepareContext` bodies that cannot await. Writing goes through
 * `library-target.mjs`, which opens the shelves this file reads.
 */
import { MODULE_ID } from "./constants.mjs";
import { stampOf } from "./source-stamp.mjs";

/**
 * A world document, a held shelf document or an index row as this file reads
 * it; a bare stand-in may carry only some of it.
 *
 * @typedef {object} LibraryDoc
 * @property {string} [_id]
 * @property {string} [id]
 * @property {string | null | undefined} [uuid]
 * @property {string | undefined} [name]
 * @property {string | undefined} [type]
 * @property {string | null | undefined} [img]
 * @property {string | undefined} [documentName]
 * @property {{"acks-extras"?: Record<string, unknown>} | undefined} [flags]
 * @property {{compendiumSource?: string | null, duplicateSource?: string | null} | undefined} [_stats]
 * @property {((scope: "acks-extras", key: "cookbook" | "extras") => unknown) | undefined} [getFlag]
 */

/**
 * What a `libraryDocsWhere` test is handed: the one shape a world document and an index row share.
 *
 * @typedef {object} MatchRow
 * @property {string} _id
 * @property {string} id
 * @property {string | null | undefined} [uuid]
 * @property {string | undefined} [name]
 * @property {string | undefined} [type]
 * @property {LibraryDoc["flags"]} flags
 */

/**
 * What a held read is handed and answers: a `MatchRow` with the picture and the shelf.
 *
 * @typedef {object} LibraryRow
 * @property {string} _id
 * @property {string} id
 * @property {string | null} uuid
 * @property {string | undefined} [name]
 * @property {string | undefined} [type]
 * @property {string | null | undefined} [img]
 * @property {LibraryDoc["flags"]} flags
 * @property {string | null} pack
 */

/**
 * A compendium collection as this file reads it; a bare stand-in may lack the optional members.
 *
 * @typedef {object} LibraryPack
 * @property {string} [title]  Its label, as the sidebar shows it.
 * @property {string} collection
 * @property {string} documentName
 * @property {{packageType: string, label?: string}} metadata
 * @property {boolean} [visible]
 * @property {boolean} [indexed]
 * @property {(user: unknown) => number} [getUserLevel]
 * @property {number} size
 * @property {{size: number, values?: () => Iterable<LibraryDoc>}} [index]
 * @property {LibraryDoc[]} [contents]
 * @property {(id: string) => LibraryDoc | undefined} get
 * @property {(id: string) => string} [getUuid]
 * @property {() => Promise<Map<string, LibraryDoc>>} getIndex
 * @property {(query?: {_id__in?: string[]}) => Promise<LibraryDoc[]>} getDocuments
 */

/**
 * The packs and the sidebar collections as a bare runtime has them: `game.packs` is absent before setup.
 *
 * @typedef {object} PackShelf
 * @property {(test: (pack: LibraryPack) => boolean) => LibraryPack[]} filter
 * @property {(test: (pack: LibraryPack) => boolean) => LibraryPack | undefined} find
 * @property {(id: string) => LibraryPack | undefined} [get]
 */

/** @typedef {LibraryDoc[] & {failed: string[]}} DocAnswer  A document list with the collection ids of the shelves left out. */

/** @typedef {((row: LibraryRow) => boolean)} RowTest */

/** @typedef {(() => void) | {rendered?: boolean, render?: () => unknown, apps?: Record<string, {rendered?: boolean, render?: () => unknown}>}} RedrawTarget  A function, an application, or a document with rendered applications. */

/**
 * `game.packs` as this file reads it.
 *
 * @returns {(PackShelf & Iterable<LibraryPack>) | undefined}
 */
const packShelf = () => /** @type {(PackShelf & Iterable<LibraryPack>) | undefined} */ (/** @type {unknown} */ (game.packs));

/**
 * The module's flag object on a document, or undefined.
 *
 * @param {LibraryDoc | null | undefined} doc
 * @returns {Record<string, unknown> | undefined}
 */
const moduleFlags = (doc) => doc?.flags?.[MODULE_ID];

/**
 * The id of a document or an index row; a bare stand-in may carry only `id`.
 *
 * @param {LibraryDoc} source
 * @returns {string}
 */
const idOf = (source) => source._id ?? source.id ?? "";

/**
 * The definition id the importer stamped on a document, or the empty string;
 * the ONE read of that stamp. It runs per index row in a library scan, so it
 * reads the stamp in place (`stampOf`): no copy, no book lookup.
 *
 * @param {Parameters<typeof stampOf>[0]} doc
 * @returns {string}
 */
export const cookbookId = (doc) => textOf(stampOf(doc)?.["id"]);

/**
 * A stamp value as text: a string or a number as written, anything else "".
 *
 * @param {unknown} value
 * @returns {string}
 */
const textOf = (value) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/**
 * The page reference the importer stamped on a document (`cookbook.cite`),
 * trimmed, or the empty string; the ONE read of that stamp. A document that
 * exposes only `getFlag` is read through it.
 *
 * @param {LibraryDoc | null | undefined} doc
 * @returns {string}
 */
export const itemCite = (doc) => textOf(stampOf(doc)?.["cite"] ?? flagCite(doc)).trim();

/**
 * The `cite` of the `cookbook` flag a document's own `getFlag` answers, for a stand-in that carries no `flags`.
 *
 * @param {LibraryDoc | null | undefined} doc
 * @returns {unknown}
 */
const flagCite = (doc) => {
  const cookbook = /** @type {Record<string, unknown> | undefined} */ (doc?.getFlag?.(MODULE_ID, "cookbook"));
  return cookbook?.["cite"];
};

/**
 * Is this world document a copy of an imported one, rather than an import? A
 * copy keeps the cookbook flag it was copied with, so the flag alone cannot
 * tell. A scene's copy carries `worldCopy`; a drag out of a world compendium
 * carries Foundry's `compendiumSource` into one; a sidebar duplicate carries
 * `duplicateSource`. A group's base actor (`templateFor`) is a copy too: it
 * keeps the stamp of the document it was made from. So is a creature made from
 * a template (`generated`), which keeps its base's. The importer writes none of
 * these on an import.
 *
 * @param {LibraryDoc | null | undefined} doc
 * @returns {boolean}
 */
export function isWorldCopy(doc) {
  const flags = moduleFlags(doc);
  if (flags?.["worldCopy"] || flags?.["templateFor"] || flags?.["generated"]) return true;
  const stats = doc?._stats ?? {};
  return (stats.compendiumSource ?? "").startsWith("Compendium.world.") || Boolean(stats.duplicateSource);
}

/** How the importer labels its packs — the one place the prefix is spelled. */
const PACK_LABEL_PREFIX = "ACKS Cookbook — ";

/**
 * The label of the shelf holding one document type of one line: the ACKS
 * library's own shelf carries no line. Every writer that mints a pack and
 * every reader that matches one builds the label here, so the two cannot
 * drift.
 *
 * @param {string} type
 * @param {string | null} [line]
 * @returns {string}
 */
export const libraryPackLabel = (type, line = null) =>
  line ? `${PACK_LABEL_PREFIX}${line} — ${type}` : `${PACK_LABEL_PREFIX}${type}`;

/** The last segment of a line whose shelves are the Judge's alone. */
const JUDGE_SHELF = "Judge";

/**
 * The line a JUDGE'S book is shelved under: its own series with the Judge's
 * segment added, or that segment alone for a book of the ACKS library. An
 * adventure's keyed places, people and organisations are the Judge's page, so
 * they go to shelves no player seat is shown, where one pack setting answers
 * for all of them. The marker rides in the LABEL because the label is the one
 * thing every reader of a shelf already has (`importedPacks`).
 *
 * @param {string | null} [line]
 * @returns {string}
 */
export const judgeLine = (line = null) => (line ? `${line} — ${JUDGE_SHELF}` : JUDGE_SHELF);

/**
 * Whether a line is a Judge's own (`judgeLine`).
 *
 * @param {string | null | undefined} line
 * @returns {boolean}
 */
export const isJudgeLine = (line) => line === JUDGE_SHELF || (line ?? "").endsWith(` — ${JUDGE_SHELF}`);

/**
 * The series a line belongs to, its Judge's segment taken off: `judgeLine`
 * read backwards. Null for the ACKS library, Judge's shelf or not.
 *
 * @param {string | null | undefined} line
 * @returns {string | null}
 */
export const seriesOfLine = (line) => {
  if (!line || line === JUDGE_SHELF) return null;
  const suffix = ` — ${JUDGE_SHELF}`;
  return line.endsWith(suffix) ? line.slice(0, -suffix.length) : line;
};

/** The sidebar folder a Judge's shelf sits in, under its series' folder. */
export const JUDGE_FOLDER = JUDGE_SHELF;

/**
 * What a Judge's shelf is created with, and what a library restore puts back:
 * no player seat, trusted or not, is shown the pack or can open a document in
 * it. The server answers a read of it from any seat, so this module's own reads leave it out (`seatOpens`).
 */
export const JUDGE_SHELF_OWNERSHIP = Object.freeze({ GAMEMASTER: "OWNER", ASSISTANT: "OWNER", TRUSTED: "NONE", PLAYER: "NONE" });

/**
 * Whether this seat can open a pack: core's `visible`, the test its sidebar
 * lists a pack by. Never read as whether the seat can READ the pack, which the
 * server answers for every seat.
 *
 * @param {Pick<LibraryPack, "visible"> | null | undefined} pack
 * @returns {boolean}
 */
export const seatOpens = (pack) => pack?.visible !== false;

/**
 * Every pack of a document type this seat can open, in `game.packs` order. A
 * scan of the packs for content goes through here, so a seat is never handed
 * a document from a pack it is not shown.
 *
 * @param {string} type
 * @returns {LibraryPack[]}
 */
export const openPacks = (type) => packShelf()?.filter((p) => p.documentName === type && seatOpens(p)) ?? [];

/**
 * The shelf for one type and line, or null when this world has none yet.
 *
 * @param {string} type
 * @param {string | null} [line]
 * @returns {LibraryPack | null}
 */
export function findLibraryPack(type, line = null) {
  const label = libraryPackLabel(type, line);
  return (
    packShelf()?.find(
      (p) => p.metadata.packageType === "world" && p.documentName === type && p.metadata.label === label,
    ) ?? null
  );
}

/**
 * The name of the world compendium that holds the imported rules tables. Core
 * derives the pack's id from it, `world.<name>`, so the pack is found by id and
 * never by its localized label.
 */
export const RULES_PACK_NAME = "acks-extras-rules";

/** The rules compendium's collection id, `world.<name>`: what a table document's `pack` holds. */
export const RULES_PACK_ID = `world.${RULES_PACK_NAME}`;

/** The lang key of the rules compendium's label; it stands outside the library's label prefix, so no library reader, materializer or label sweep takes the pack for a shelf. */
export const RULES_PACK_LABEL = "ACKS-LOCATION.tables.packLabel";

/**
 * The world's rules compendium, or null where this world has none yet (before
 * its first table import, or after Remove ALL imports). It is a RollTable pack
 * that holds codec tables only (`table-codecs.mjs`), read one table at a time
 * (`location/table-source.mjs`), and is no library shelf.
 *
 * @returns {LibraryPack | null}
 */
export function rulesPack() {
  const found = typeof packShelf()?.get === "function" ? packShelf()?.get?.(RULES_PACK_ID) : null;
  return found?.documentName === "RollTable" ? found : null;
}

/**
 * Is this pack collection id one of the library's own shelves?
 *
 * @param {string | null | undefined} collection
 * @returns {boolean}
 */
export const isLibraryPack = (collection) =>
  Boolean(collection) && importedPacks().some(({ pack }) => pack.collection === collection);

/**
 * The line a library shelf holds, read off its label; null for the ACKS
 * shelf, and null for a collection that is not a library shelf at all — a
 * document in a foreign compendium belongs to no line.
 *
 * @param {string | null | undefined} collection
 * @returns {string | null}
 */
export const lineOfPack = (collection) =>
  importedPacks().find(({ pack }) => pack.collection === collection)?.line ?? null;

/** Document types the importer keeps a pack for. */
export const LIBRARY_TYPES = ["Item", "Actor", "JournalEntry", "RollTable"];

/**
 * The world collection a type's sidebar documents live in.
 *
 * @param {string} type
 * @returns {Iterable<LibraryDoc> | null}
 */
const worldCollection = (type) => {
  /** @type {Record<string, unknown>} */
  const collections = { Item: game.items, Actor: game.actors, JournalEntry: game.journal, RollTable: game.tables };
  return /** @type {Iterable<LibraryDoc> | null} */ (collections[type] ?? null);
};

/**
 * Every shelf the importer has minted for a document type that this seat can
 * open (`seatOpens`) — every LINE of it. Matched on the label PREFIX, never on
 * a whole label, and found by
 * label rather than by collection id, because the id differs between worlds.
 * The unlined shelf sorts FIRST.
 *
 * @param {string} type
 * @returns {LibraryPack[]}
 */
export function libraryPacks(type) {
  const own = `${PACK_LABEL_PREFIX}${type}`;
  return openPacks(type)
    .filter((p) => p.metadata.packageType === "world" && (p.metadata.label ?? "").startsWith(PACK_LABEL_PREFIX))
    .sort((a, b) => {
      if (a.metadata.label === own) return -1;
      if (b.metadata.label === own) return 1;
      return String(a.metadata.label).localeCompare(String(b.metadata.label));
    });
}

/**
 * Every pack the importer has minted in this world, with the LINE each holds
 * (the segment between the prefix and the document type; the ACKS library has
 * none). Read by the sidebar organizer (`compendium-folders.mjs`), which files
 * each pack under the line it holds.
 *
 * @returns {{pack: LibraryPack, line: string|null, type: string}[]}
 */
export function importedPacks() {
  /** @type {{pack: LibraryPack, line: string|null, type: string}[]} */
  const out = [];
  for (const pack of packShelf() ?? []) {
    if (pack.metadata.packageType !== "world") continue;
    const label = pack.metadata.label ?? "";
    if (!label.startsWith(PACK_LABEL_PREFIX)) continue;
    const rest = label.slice(PACK_LABEL_PREFIX.length);
    const cut = rest.lastIndexOf(" — ");
    out.push({ pack, line: cut === -1 ? null : rest.slice(0, cut), type: pack.documentName });
  }
  return out;
}

/**
 * Per-type load promise, so a pack is instantiated once and not per read.
 *
 * @type {Map<string, Promise<unknown>>}
 */
const loading = new Map();

/**
 * Has this pack rows the collection has not instantiated yet?
 *
 * @param {LibraryPack} pack
 * @returns {boolean}
 */
const isCold = (pack) => (pack.index?.size ?? 0) > pack.size;

/**
 * Start (or join) the whole load of one type's cold shelves.
 *
 * @param {string} type
 * @returns {Promise<unknown>}
 */
function loadPack(type) {
  const cold = libraryPacks(type).filter(isCold);
  if (!cold.length) return loading.get(type) ?? Promise.resolve();
  const started = loading.get(type) ?? Promise.all(cold.map((pack) => pack.getDocuments().catch((/** @type {unknown} */ error) => {
    console.warn(`${MODULE_ID} | could not load the imported ${type} library`, error);
  })))
    // Cleared on settle: a shelf may go cold again when the importer creates
    // it fresh, grow rows a later import added, or arrive whole when a world
    // imports its first book of a line that had no shelf at all.
    .finally(() => loading.delete(type));
  loading.set(type, started);
  return started;
}

/**
 * Instantiate every shelf of the given types whole, so the synchronous reads
 * below are complete for them. It is an action's own whole load (a window's
 * Apply, a template package's materialize) or a caller that wants the whole
 * library; no read starts one, and a pack already loading is awaited rather
 * than loaded twice.
 *
 * A pack that fails to load is reported and skipped — a partial library reads
 * as a smaller one, never as a broken sheet.
 *
 * @param {string[]} [types] document types, every type the importer keeps a shelf for by default
 * @returns {Promise<unknown[]>}
 */
export const loadLibrary = (types = LIBRARY_TYPES) => Promise.all(types.map(loadPack));

/**
 * Resolves once every shelf is loaded whole (`loadLibrary()`), so `libraryItems()`
 * and `libraryDocs(type)` after it are complete. Kept for an outside caller of
 * `lib.library`; nothing in this module awaits it, and a reader that wants a few
 * documents names them with `libraryDocsWhere`.
 *
 * @returns {Promise<unknown[]>}
 */
export const whenReady = () => loadLibrary();

/**
 * Whether any shelf of the given types holds rows not yet instantiated, so that
 * a synchronous read below would answer with less than the library holds.
 *
 * @param {string[]} [types] document types, every type the importer keeps a shelf for by default
 * @returns {boolean}
 */
export const libraryCold = (types = LIBRARY_TYPES) => types.some((type) => libraryPacks(type).some(isCold));

/**
 * Every library document of a type — the sidebar's, then every shelf's.
 * Synchronous by design (see the file header), and it loads nothing: a cold
 * shelf answers with the documents it holds. A caller reads the index
 * (`libraryRows`, `libraryHeld`), awaits a narrow read (`libraryDocsWhere`), or
 * awaits `loadLibrary` (any whole shelf) before it calls this.
 *
 * @param {string} type
 * @returns {LibraryDoc[]}
 */
export function libraryDocs(type) {
  const docs = [...(worldCollection(type) ?? [])];
  for (const pack of libraryPacks(type)) docs.push(...(pack.contents ?? []));
  return docs;
}

/**
 * Every library Item — the read that replaced `game.items` across this module.
 *
 * @returns {LibraryDoc[]}
 */
export const libraryItems = () => libraryDocs("Item");

/**
 * The library Actors held now: the world's, and the documents a shelf has
 * instantiated. It loads nothing and answers short on a cold shelf; a reader that needs the creatures reads the index
 * (`libraryRows`, `cookbookRow`) or awaits a narrow read (`libraryDocsWhere`,
 * `byCookbookIdAsync`).
 *
 * @returns {LibraryDoc[]}
 */
export const libraryActors = () => libraryDocs("Actor");

/**
 * The document of `docs` that carries this importer cookbook id, or null. Skips
 * the class-template parts, which inherit the id of the definition they were made
 * from. With `original`, it also skips a world copy (`isWorldCopy`, a group's
 * base actor included), which carries the stamp of the document it was made
 * from and answers for no import of its own. Several documents
 * may carry one id (a world actor dragged out of its shelf keeps the stamp, and
 * the world's are read first): `prefer(doc)` picks the first of them it answers
 * true for, and the first of all where it answers for none. It is the predicate
 * of every stamp reader below, so the synchronous and the awaited answer cannot
 * disagree.
 * @template {LibraryDoc} Doc
 * @param {Doc[]} docs
 * @param {string} id
 * @param {{original?: boolean, prefer?: ((doc: Doc) => boolean) | null}} [options]
 * @returns {Doc | null}
 */
export function pickCarrier(docs, id, { original = false, prefer = null } = {}) {
  if (!id) return null;
  /** @type {(d: Doc) => boolean} */
  const eligible = (d) => !moduleFlags(d)?.["templatePart"] && !(original && isWorldCopy(d));
  const own = docs.some((d) => cookbookId(d) === id && eligible(d));
  /** @type {(d: Doc) => boolean} */
  const carries = (d) => (own ? cookbookId(d) === id : absorbed(d, id)) && eligible(d);
  if (typeof prefer !== "function") return docs.find(carries) ?? null;
  /** @type {Doc | null} */
  let first = null;
  for (const d of docs) {
    if (!carries(d)) continue;
    if (prefer(d)) return d;
    first ??= d;
  }
  return first;
}

/**
 * Whether the importer merged this id's entry into the document, which then answers for it where no document carries the id.
 *
 * @param {LibraryDoc} doc
 * @param {string} id
 * @returns {boolean}
 */
const absorbed = (doc, id) => {
  const merged = stampOf(doc)?.["merged"];
  return Array.isArray(merged) && merged.includes(id);
};

/** The path of the importer's stamp in an index row's flags. */
const STAMP_PATH = `flags.${MODULE_ID}.cookbook.id`;

/**
 * Whether this type's index rows carry the stamp (`LIBRARY_INDEX_FIELDS`), so a read can test it on a row.
 *
 * @param {string} type
 * @returns {boolean}
 */
const declaresStamp = (type) => indexFieldsOf(type)?.includes(STAMP_PATH) === true;

/**
 * The index fields declared for a type, or undefined for a type with none.
 *
 * @param {string} type
 * @returns {ReadonlyArray<string> | undefined}
 */
const indexFieldsOf = (type) => /** @type {Record<string, ReadonlyArray<string> | undefined>} */ (LIBRARY_INDEX_FIELDS)[type];

/**
 * The test for a stamp's definition on a row: its id or one merged into it, and not a class-template part, which a reader never takes.
 *
 * @param {string} id
 * @returns {(row: LibraryDoc) => boolean}
 */
const stampMatch = (id) => (row) => (cookbookId(row) === id || absorbed(row, id)) && !moduleFlags(row)?.["templatePart"];

/**
 * The library document carrying this importer cookbook id (`pickCarrier`), or
 * null. Synchronous: where the type's index rows carry the stamp
 * (`LIBRARY_INDEX_FIELDS`) it reads through `libraryHeld`, so the answer is the
 * held document, and a twin not yet in memory is loaded by an `_id__in` of its
 * own (never a whole shelf) and answers on the next ask. A type that declares no
 * stamp reads the documents held (`libraryDocs`). A caller that can wait reads
 * `byCookbookIdAsync`, and one that shows only a name reads `cookbookRow`.
 * `redraw` (a target, as `libraryHeld` takes it) re-renders the caller once a
 * load this ask started has landed.
 * @param {string} type
 * @param {string} id
 * @param {{original?: boolean, prefer?: ((doc: LibraryDoc) => boolean) | null, redraw?: RedrawTarget | null}} [options] see `pickCarrier`
 * @returns {LibraryDoc | null}
 */
export function byCookbookId(type, id, options = {}) {
  if (!id) return null;
  const docs = declaresStamp(type) ? libraryHeld(type, stampMatch(id), { redraw: options.redraw ?? null }) : libraryDocs(type);
  return pickCarrier(docs, id, options);
}

/**
 * `byCookbookId` for a caller that can wait: the stamp's matches are read by
 * `libraryDocsWhere` (the index, then one `_id__in` for the documents not held)
 * and `pickCarrier` picks among them. A type whose rows carry no stamp
 * (JournalEntry) has no row to test it on, so only the world's
 * documents answer for it; an action that needs a shelf of those loads it itself
 * (`loadLibrary`).
 * @param {string} type
 * @param {string} id
 * @param {{original?: boolean, prefer?: ((doc: LibraryDoc) => boolean) | null}} [options] see `pickCarrier`
 * @returns {Promise<LibraryDoc | null>}
 */
export async function byCookbookIdAsync(type, id, options = {}) {
  if (!id) return null;
  return pickCarrier(await libraryDocsWhere(type, stampMatch(id)), id, options);
}

/**
 * The index row of the document carrying this cookbook id, for a surface that
 * shows its name, picture or uuid: a `libraryRows` projection, never a document,
 * the class-template parts skipped. Null where no row carries the id, which on
 * an unindexed shelf is also what it answers until the index lands, when
 * `redraw` re-renders the caller (`redrawOnRead`). Of several rows carrying the
 * id, `prefer` picks as it does for `pickCarrier`: the first it answers true
 * for, else the first.
 * @param {string} type
 * @param {string} id
 * @param {object} [options]
 * @param {RedrawTarget | null} [options.redraw] what to re-render when a read this ask started lands
 * @param {((row: LibraryRow) => boolean) | null} [options.prefer] the row to take among several carriers
 * @returns {LibraryRow | null}
 */
export function cookbookRow(type, id, { redraw = null, prefer = null } = {}) {
  if (!id) return null;
  return pickCarrier(libraryRows(type, stampMatch(id), { redraw }), id, { prefer });
}

/**
 * Resolves once the library twin of an imported document is held, for a caller
 * that can wait and then reads it synchronously (`byCookbookId`). A no-op for a
 * document carrying no cookbook stamp.
 * @param {LibraryDoc} doc a document carrying the importer's stamp (a spell, a creature)
 * @returns {Promise<LibraryDoc | null>} the twin, or null where there is none to find
 *   and where the load failed (reported once): a cast whose copy carries its own
 *   rows goes on without it, so a caller never needs a catch of its own
 */
export async function libraryTwinReady(doc) {
  const id = cookbookId(doc);
  if (!id) return null;
  try {
    return await byCookbookIdAsync(doc.documentName ?? "", id);
  } catch (error) {
    warnOnce(error, `could not load the library copy of ${doc.documentName} ${id}`);
    return null;
  }
}

/**
 * The page an imported definition prints on, read through the importer's api
 * (lib never imports the importer): "" with no importer, before its cookbook
 * has loaded, or for an id it does not know.
 * @param {string} id a cookbook id
 * @returns {string}
 */
export function cookbookCite(id) {
  if (!id) return "";
  try {
    const api = /** @type {{importer?: {cookbookCite?: (id: string) => unknown}} | undefined} */ (/** @type {unknown} */ (globalThis.acksExtras));
    return textOf(api?.importer?.cookbookCite?.(id));
  } catch {
    return "";
  }
}

/**
 * The family template and variant option the importer folds an entry into, read
 * through its api; null for an entry of its own or with no importer.
 * @param {string} id a cookbook id
 * @returns {{family: string, variant: string} | null}
 */
export function cookbookFamilyOf(id) {
  const api = /** @type {{importer?: {cookbookFamilyOf?: (id: string) => {family: string, variant: string} | null}} | undefined} */ (/** @type {unknown} */ (globalThis.acksExtras));
  return api?.importer?.cookbookFamilyOf?.(id) ?? null;
}

/**
 * The library's document an importer id names: its own, else the family template that holds it as a variant.
 * @param {string} id
 * @param {{prefer?: ((doc: LibraryDoc) => boolean) | null}} [options] see `pickCarrier`
 * @returns {Promise<LibraryDoc | null>}
 */
export const creatureByCookbookId = async (id, options = {}) =>
  (await byCookbookIdAsync("Actor", id, options)) ?? byCookbookIdAsync("Actor", cookbookFamilyOf(id)?.family ?? "", options);

/**
 * The index fields the library's readers rely on, by document type, beyond the
 * core ones. An index row carries a flag only once its path is declared in
 * `CONFIG.<Type>.compendiumIndexFields` and a client `getIndex()` has been
 * built with it, so a reader that matches on a stamp declares it here.
 */
export const LIBRARY_INDEX_FIELDS = Object.freeze({
  Item: Object.freeze([`flags.${MODULE_ID}.cookbook.id`, `flags.${MODULE_ID}.cookbook.merged`, `flags.${MODULE_ID}.templatePart`, `flags.${MODULE_ID}.extras.aliasOf`, `flags.${MODULE_ID}.extras.category`, `flags.${MODULE_ID}.extras.powerValue`, `flags.${MODULE_ID}.kit`, `flags.${MODULE_ID}.spell.type`, `flags.${MODULE_ID}.spell.lists`, "system.forceMod", "system.helpers", "system.helpersAdd", "system.batter", "system.openChance"]),
  Actor: Object.freeze([`flags.${MODULE_ID}.cookbook.id`, `flags.${MODULE_ID}.templatePart`, `flags.${MODULE_ID}.extras.types`]),
  RollTable: Object.freeze([`flags.${MODULE_ID}.cookbook.id`]),
  Adventure: Object.freeze([`flags.${MODULE_ID}.cookbook`]),
});

/**
 * Add `LIBRARY_INDEX_FIELDS` to Foundry's per-type index fields, once each. Run
 * at `init`: a pack's `getIndex()` reads the list when it is called, and every
 * index row written after it (a create, an update, a re-import) carries the
 * declared fields too. The field is declared and never passed to `getIndex`,
 * since a field passed by one caller is dropped from the entries another
 * caller's `getIndex` builds. Core keeps the declared field on an index row only
 * after that pack instance's first `getIndex()` has run (its indexed-field set
 * starts at the core fields), so a reader that needs the field awaits one.
 */
export function declareLibraryIndexFields() {
  /** @type {unknown} */
  const raw = typeof CONFIG === "undefined" ? undefined : CONFIG;
  const config = /** @type {Record<string, {compendiumIndexFields?: unknown} | undefined> | undefined} */ (raw);
  for (const [type, fields] of Object.entries(LIBRARY_INDEX_FIELDS)) {
    const declared = config?.[type]?.compendiumIndexFields;
    if (!Array.isArray(declared)) continue;
    for (const field of fields) if (!declared.includes(field)) declared.push(field);
  }
}

/**
 * What a `libraryDocsWhere` test is handed: the one shape a world document and an index row share.
 *
 * @param {LibraryDoc} source
 * @returns {MatchRow}
 */
const rowOf = (source) => ({
  _id: idOf(source),
  id: idOf(source),
  uuid: source.uuid,
  name: source.name,
  type: source.type,
  flags: source.flags,
});

/**
 * Every library document of a type that passes `match`, read WITHOUT loading a
 * whole shelf: the sidebar's documents first, then each shelf's, unlined shelf
 * first (`libraryPacks`). Per shelf it awaits one `pack.getIndex()`, tests each
 * index row, answers the documents the shelf already holds as they are, and
 * loads the rest in one `getDocuments({_id__in})`; the matches of a shelf come
 * back in its index order. It never loads a whole shelf.
 *
 * `match` is handed `{_id, id, uuid, name, type, flags}` and nothing else, for a
 * world document and an index row alike: an index row is stored source the
 * system has not migrated, so a test never reads `system`. A flag is read only
 * where its path is declared (`LIBRARY_INDEX_FIELDS`); an undeclared one is
 * absent from a shelf's rows and matches nothing.
 *
 * A shelf that cannot be read, its index or its load, is reported and left out
 * whole; the others answer. The answer is an array that also carries `failed`,
 * the collection ids of the shelves left out (a non-enumerable property, so the
 * list is a plain array to a caller that never looks): an empty `failed` means
 * the list is what the library holds, and a non-empty one means it may be short,
 * which a caller that republishes from the answer must not publish as whole. A
 * document is left out when its id is in `except`, which a caller uses for a
 * delete whose hook fires before the collection drops the document.
 *
 * The shelves' half is `packDocsWhere` over `libraryPacks(type)`.
 *
 * @param {string} type a document type the importer keeps a shelf for
 * @param {(row: MatchRow) => boolean} match
 * @param {{except?: Iterable<string>}} [options] `except`: document ids to leave out
 * @returns {Promise<DocAnswer>}
 */
export async function libraryDocsWhere(type, match, options = {}) {
  const except = options.except instanceof Set ? options.except : new Set(options.except);
  const docs = [...(worldCollection(type) ?? [])].filter(wantedOf(match, { except }));
  const shelves = await packDocsWhere(libraryPacks(type), match, { except });
  docs.push(...shelves);
  return answerOf(docs, shelves.failed);
}

/**
 * The shelves' half of `libraryDocsWhere`, over a pack list the caller gives (a
 * caller reading for this seat hands over `openPacks(type)` or `libraryPacks`,
 * so no shelf the seat is not shown is read here). Per pack it awaits
 * `shelfIndex(pack)`, tests each index row with the same `{_id, id, uuid, name,
 * type, flags}` projection `libraryDocsWhere` hands its test, and loads the
 * documents it does not hold through `loadIds`; a pack's matches come back in
 * its index order and the packs in the order given. The answer carries the same
 * non-enumerable `failed` (the collection ids of the packs that could not be
 * read), and `except` drops document ids as it does there.
 *
 * @param {LibraryPack[]} packs compendium collections
 * @param {(row: MatchRow) => boolean} match
 * @param {{except?: Iterable<string> | null}} [options] `except`: document ids to leave out
 * @returns {Promise<DocAnswer>}
 */
export function packDocsWhere(packs, match, options = {}) {
  return readPacks(packs, match, options);
}

/**
 * The index reads in flight, by pack: one server pass is shared by every reader that arrives while it runs.
 *
 * @type {Map<LibraryPack, Promise<Map<string, LibraryDoc>>>}
 */
const indexReads = new Map();

/**
 * One shelf's index, from one `getIndex()` shared by every caller that asks
 * while it is pending. Core answers each concurrent call with a server query of
 * its own, so two readers of a shelf at startup would scan it twice. The shared
 * read is dropped when it settles, a rejection included, and the next caller
 * asks again. The call carries no argument: the declared index fields are the
 * ones a row carries (`declareLibraryIndexFields`). A read that rejects is
 * stamped with the clock (`libraryRows` and `libraryHeld` leave that shelf
 * alone for `HELD_RETRY_MS`).
 *
 * @param {LibraryPack} pack a compendium collection
 * @returns {Promise<Map<string, LibraryDoc>>}
 */
export function shelfIndex(pack) {
  let read = indexReads.get(pack);
  if (!read) {
    read = (async () => pack.getIndex())();
    indexReads.set(pack, read);
    void read.then(
      () => {
        indexReads.delete(pack);
        indexFailedAt.delete(pack);
      },
      () => {
        indexReads.delete(pack);
        indexFailedAt.set(pack, Date.now());
      },
    );
  }
  return read;
}

/**
 * The test a source (a world document or an index row) must pass: not excluded, and `match` over its projection.
 *
 * @param {(row: MatchRow) => boolean} match
 * @param {{except?: Iterable<string> | null}} [options]
 * @returns {(source: LibraryDoc) => boolean}
 */
function wantedOf(match, { except = null } = {}) {
  const skip = except instanceof Set ? except : new Set(except);
  return (source) => !skip.has(idOf(source)) && match(rowOf(source));
}

/**
 * A document list with the non-enumerable `failed` array that `libraryDocsWhere` and `packDocsWhere` answer with.
 *
 * @param {LibraryDoc[]} docs
 * @param {string[]} failed
 * @returns {DocAnswer}
 */
function answerOf(docs, failed) {
  Object.defineProperty(docs, "failed", { value: failed, enumerable: false });
  return /** @type {DocAnswer} */ (docs);
}

/**
 * `packDocsWhere`'s read: every pack's matching documents, a pack that cannot be read left out and named.
 *
 * @param {LibraryPack[]} packs
 * @param {(row: MatchRow) => boolean} match
 * @param {{except?: Iterable<string> | null}} [options]
 * @returns {Promise<DocAnswer>}
 */
async function readPacks(packs, match, options = {}) {
  const wanted = wantedOf(match, options);
  const perShelf = await Promise.all(
    packs.map(async (pack) => {
      try {
        const index = await shelfIndex(pack);
        const hits = [...index.values()].filter(wanted).map((row) => idOf(row));
        return await loadIds(pack, hits);
      } catch (error) {
        console.warn(`${MODULE_ID} | could not read the imported ${pack.documentName} library from ${pack.collection}`, error);
        return null;
      }
    }),
  );
  const docs = perShelf.flatMap((list) => list ?? []);
  return answerOf(
    docs,
    packs.filter((_, n) => !perShelf[n]).map((pack) => pack.collection),
  );
}

/**
 * The loads in flight, by pack and then by document id: each id maps to the one load that is fetching it.
 *
 * @type {WeakMap<LibraryPack, Map<string, Promise<LibraryDoc[]>>>}
 */
const idLoads = new WeakMap();

/**
 * Documents of one pack by id, each id fetched once however many callers ask.
 * An id the pack already holds asks for nothing; an id another caller's load is
 * fetching waits on that load; the rest go out now in ONE `getDocuments({_id__in})`
 * of this call's own. There is no pause to gather callers and no merging across
 * calls, so a caller's query leaves the moment it asks. A load that rejects
 * releases its ids, so the next call asks again, and the rejection reaches every
 * caller that waited on it.
 *
 * @param {LibraryPack} pack a compendium collection
 * @param {Iterable<string>} ids document ids
 * @returns {Promise<LibraryDoc[]>} the documents of `ids` the pack holds once the loads settle, in the order of `ids`, a repeated id once and an id the pack does not hold left out
 */
export async function loadIds(pack, ids) {
  const wanted = [...new Set(ids)];
  /** @type {Map<string, Promise<LibraryDoc[]>>} */
  const inFlight = idLoads.get(pack) ?? new Map();
  idLoads.set(pack, inFlight);
  const absent = wanted.filter((id) => !pack.get(id));
  const fresh = absent.filter((id) => !inFlight.has(id));
  /** @type {Set<Promise<LibraryDoc[]>>} */
  const waits = new Set(absent.flatMap((id) => inFlight.get(id) ?? []));
  if (fresh.length) {
    const load = (async () => pack.getDocuments({ _id__in: fresh }))();
    for (const id of fresh) inFlight.set(id, load);
    const release = () => {
      for (const id of fresh) if (inFlight.get(id) === load) inFlight.delete(id);
    };
    void load.then(release, release);
    waits.add(load);
  }
  await Promise.all(waits);
  return wanted.map((id) => pack.get(id)).filter(/** @returns {doc is LibraryDoc} */ (doc) => Boolean(doc));
}

/**
 * Load the compendium documents some uuids name, so that `wholeDoc` answers for them. Never rejects: one that cannot be loaded stays a list entry.
 * @param {Iterable<string | null | undefined>} uuids
 */
export async function loadNamed(uuids) {
  /** @type {Map<LibraryPack, string[]>} */
  const byPack = new Map();
  for (const uuid of uuids) {
    if (!uuid?.startsWith("Compendium.")) continue;
    const { collection, id } = /** @type {{collection?: LibraryPack, id?: string}} */ (/** @type {unknown} */ (foundry.utils.parseUuid(uuid)));
    if (id && typeof collection?.getIndex === "function") byPack.set(collection, [...(byPack.get(collection) ?? []), id]);
  }
  await Promise.all([...byPack].map(([pack, ids]) => loadIds(pack, ids).catch(() => [])));
}

/**
 * How long a shelf whose index read failed, and a document whose load failed or
 * came back empty, is left alone before `libraryRows` and `libraryHeld` ask for
 * it again: a timing choice of this module, no page value. A redraw re-reads, so
 * without the pause a read that cannot succeed would redraw its caller forever.
 */
export const HELD_RETRY_MS = 30_000;

/**
 * Whether a failure stamped at `at` is still inside the pause.
 *
 * @param {number | undefined} at
 * @returns {boolean}
 */
const recently = (at) => at !== undefined && Date.now() - at < HELD_RETRY_MS;

/**
 * When each pack's index read last failed (`shelfIndex` writes it).
 *
 * @type {WeakMap<LibraryPack, number>}
 */
const indexFailedAt = new WeakMap();

/**
 * When each document's load last failed or came back empty, by pack and then id.
 *
 * @type {WeakMap<LibraryPack, Map<string, number>>}
 */
const loadFailedAt = new WeakMap();

/**
 * Errors already warned of: concurrent readers share a failed read, and it is reported once.
 *
 * @type {WeakSet<object>}
 */
const warnedErrors = new WeakSet();

/**
 * Report a failed read once however many readers shared it.
 *
 * @param {unknown} err
 * @param {string} message
 */
function warnOnce(err, message) {
  if (err !== null && typeof err === "object") {
    if (warnedErrors.has(err)) return;
    warnedErrors.add(err);
  }
  console.warn(`${MODULE_ID} | ${message}`, err);
}

/**
 * The one shape a reader here is handed for a world document, an index row or a
 * held shelf document: core fields and module flags, never `system`. A row's
 * `uuid` is its own where the index gives one, else the pack's.
 *
 * @param {LibraryDoc} source
 * @param {LibraryPack | null} [pack]
 * @returns {LibraryRow}
 */
function projectionOf(source, pack = null) {
  const id = idOf(source);
  return {
    _id: id,
    id,
    uuid: source.uuid ?? pack?.getUuid?.(id) ?? (pack ? `Compendium.${pack.collection}.${pack.documentName}.${id}` : null),
    name: source.name,
    type: source.type,
    img: source.img,
    flags: source.flags,
    pack: pack?.collection ?? null,
  };
}

/**
 * Start one shelf's index read for a reader that cannot wait, as a promise that
 * never rejects. A shelf whose read failed within `HELD_RETRY_MS` starts nothing
 * and answers null, which the caller names on `failed`.
 *
 * @param {LibraryPack} pack
 * @returns {Promise<void> | null}
 */
function startIndex(pack) {
  if (recently(indexFailedAt.get(pack))) return null;
  return shelfIndex(pack).then(
    () => undefined,
    (/** @type {unknown} */ error) => {
      warnOnce(error, `could not read the index of the imported ${pack.documentName} library from ${pack.collection}`);
    },
  );
}

/**
 * Whether a pack's rows carry every declared index field. A pack with no flag to say is read as indexed.
 *
 * @param {LibraryPack} pack
 * @returns {boolean}
 */
const isIndexed = (pack) => pack.indexed !== false;

/**
 * What one shelf gives a held read: the documents it holds that pass `match` and
 * the ids of the passing rows it does not hold, in index order. Where the shelf
 * is not indexed its rows cannot test a flag, so a document it holds is tested
 * itself, and only a row it does not hold is tested as it stands.
 *
 * @param {LibraryPack} pack
 * @param {RowTest} match
 * @returns {{held: LibraryDoc[], missing: string[]}}
 */
function scanShelf(pack, match) {
  /** @type {Map<string | undefined, boolean>} */
  const heldPasses = new Map();
  if (!isIndexed(pack)) for (const doc of pack.contents ?? []) heldPasses.set(doc.id, match(projectionOf(doc, pack)));
  /** @type {LibraryDoc[]} */
  const held = [];
  /** @type {string[]} */
  const missing = [];
  for (const entry of pack.index?.values?.() ?? []) {
    const id = idOf(entry);
    if (!(heldPasses.get(id) ?? match(projectionOf(entry, pack)))) continue;
    const doc = pack.get(id);
    if (doc) held.push(doc);
    else missing.push(id);
  }
  return { held, missing };
}

/**
 * The ids of `ids` not inside the pause of a failed or empty load.
 *
 * @param {LibraryPack} pack
 * @param {string[]} ids
 * @returns {string[]}
 */
const askable = (pack, ids) => {
  const failedAt = loadFailedAt.get(pack);
  return ids.filter((id) => !recently(failedAt?.get(id)));
};

/**
 * Load `ids` of one pack (`loadIds`) as a promise that never rejects. A load
 * that fails, and an id the pack still does not hold once the load lands (a
 * document that cannot be instantiated), is left alone for `HELD_RETRY_MS`.
 *
 * @param {LibraryPack} pack
 * @param {string[]} ids
 * @returns {Promise<void>}
 */
function loadHeld(pack, ids) {
  /** @type {Map<string, number>} */
  const failedAt = loadFailedAt.get(pack) ?? new Map();
  loadFailedAt.set(pack, failedAt);
  return loadIds(pack, ids).then(
    () => {
      for (const id of ids) {
        if (pack.get(id)) failedAt.delete(id);
        else failedAt.set(id, Date.now());
      }
    },
    (/** @type {unknown} */ error) => {
      for (const id of ids) failedAt.set(id, Date.now());
      warnOnce(error, `could not load the imported ${pack.documentName} documents from ${pack.collection}`);
    },
  );
}

/**
 * Give a read's answer its non-enumerable `failed` and `pending`, and wire `redraw`.
 *
 * @template {object[]} List
 * @param {List} list
 * @param {Promise<void>[]} reads
 * @param {string[]} failed
 * @param {RedrawTarget | null} redraw
 * @returns {List & {pending: Promise<void> | null, failed: string[]}}
 */
function heldAnswer(list, reads, failed, redraw) {
  const pending = reads.length ? Promise.all(reads).then(() => undefined) : null;
  Object.defineProperties(list, {
    failed: { value: failed, enumerable: false },
    pending: { value: pending, enumerable: false },
  });
  const answer = /** @type {List & {pending: Promise<void> | null, failed: string[]}} */ (list);
  if (redraw) redrawOnRead(answer, redraw);
  return answer;
}

/**
 * Every library document of a type that passes `match`, read from what is in
 * hand and loading no document: the world's documents first, then each shelf this
 * seat can open (`libraryPacks`), unlined shelf first, as index rows in index
 * order. It answers projections `{_id, id, uuid, name, type, img, flags, pack}`,
 * never a document, so no caller can read `system` off one; `match` is handed the
 * same projection, and reads a flag only where its path is declared
 * (`LIBRARY_INDEX_FIELDS`). It is synchronous because its callers are sheet
 * getters and render bodies. It makes no server call but one: a shelf that is not
 * indexed is answered as it stands, with its startup rows, and its index read is
 * started (`shelfIndex`, shared by every reader).
 *
 * The answer is a plain array that also carries two non-enumerable properties:
 * `pending`, a promise that never rejects and resolves once every read this ask
 * started has settled (null when it started none), and `failed`, the collection
 * ids of the shelves whose index read failed within `HELD_RETRY_MS`, which are
 * left as they stand and start no read. `redraw` is handed to `redrawOnRead`.
 *
 * @param {string} type a document type the importer keeps a shelf for
 * @param {RowTest} match
 * @param {{redraw?: RedrawTarget | null}} [options] `redraw`: what to re-render when a read this ask started lands
 * @returns {LibraryRow[] & {pending: Promise<void>|null, failed: string[]}}
 */
export function libraryRows(type, match, { redraw = null } = {}) {
  /** @type {LibraryRow[]} */
  const rows = [];
  for (const doc of worldCollection(type) ?? []) {
    const row = projectionOf(doc);
    if (match(row)) rows.push(row);
  }
  /** @type {Promise<void>[]} */
  const reads = [];
  /** @type {string[]} */
  const failed = [];
  for (const pack of libraryPacks(type)) {
    if (!isIndexed(pack)) {
      const read = startIndex(pack);
      if (read) reads.push(read);
      else failed.push(pack.collection);
    }
    for (const entry of pack.index?.values?.() ?? []) {
      const row = projectionOf(entry, pack);
      if (match(row)) rows.push(row);
    }
  }
  return heldAnswer(rows, reads, failed, redraw);
}

/**
 * Every library document of a type that passes `match`, answered from what is
 * held and synchronous: the world's documents first, then per shelf the
 * documents it holds among the passing index rows (read through `pack.get`, which
 * re-arms Foundry's cache lifetime for them). The passing rows it does not hold
 * go to `loadIds`, one `_id__in` per shelf, and `pending` resolves when they
 * have landed, so the same ask then answers them. It never loads a whole shelf.
 *
 * A shelf that is not indexed cannot test a flag on its rows, so the documents it
 * holds are tested themselves (a held page answers what `libraryDocs` answers),
 * and its index read is chained with the load of the rows that pass once it
 * lands: one `pending`, one redraw, and the redraw finds them held. A load that
 * fails, or a document the shelf will not hold, is left alone for
 * `HELD_RETRY_MS`, so a redraw cannot loop; its shelf is named on `failed`, as a
 * shelf whose index read failed is. `match` and the answer's extra properties
 * are `libraryRows`'.
 *
 * @param {string} type a document type the importer keeps a shelf for
 * @param {RowTest} match
 * @param {{redraw?: RedrawTarget | null}} [options] `redraw`: what to re-render when a read this ask started lands
 * @returns {LibraryDoc[] & {pending: Promise<void>|null, failed: string[]}}
 */
export function libraryHeld(type, match, { redraw = null } = {}) {
  /** @type {LibraryDoc[]} */
  const docs = [];
  for (const doc of worldCollection(type) ?? []) if (match(projectionOf(doc))) docs.push(doc);
  /** @type {Promise<void>[]} */
  const reads = [];
  /** @type {string[]} */
  const failed = [];
  for (const pack of libraryPacks(type)) {
    if (!isIndexed(pack)) {
      const index = startIndex(pack);
      if (index) {
        reads.push(
          index
            .then(() => {
              if (!isIndexed(pack)) return undefined;
              const ids = askable(pack, scanShelf(pack, match).missing);
              return ids.length ? loadHeld(pack, ids) : undefined;
            })
            .catch((/** @type {unknown} */ error) => {
              warnOnce(error, `could not read the imported ${type} library from ${pack.collection}`);
            }),
        );
      } else {
        failed.push(pack.collection);
      }
    }
    const { held, missing } = scanShelf(pack, match);
    docs.push(...held);
    const ids = askable(pack, missing);
    if (ids.length < missing.length && !failed.includes(pack.collection)) failed.push(pack.collection);
    if (ids.length) reads.push(loadHeld(pack, ids));
  }
  return heldAnswer(docs, reads, failed, redraw);
}

/**
 * The redraws waiting, by target: the reads each is waiting on.
 *
 * @type {WeakMap<object, Set<Promise<void>>>}
 */
const redrawQueue = new WeakMap();

/**
 * Re-render one target: a function, an application, or a document's rendered applications.
 *
 * @param {RedrawTarget} target
 */
function redrawTarget(target) {
  /** @param {{rendered?: boolean, render?: () => unknown} | undefined} app */
  const render = (app) => {
    if (!app?.rendered || typeof app.render !== "function") return;
    Promise.resolve(app.render()).catch((/** @type {unknown} */ error) => {
      warnOnce(error, "could not redraw a window after a library read");
    });
  };
  try {
    if (typeof target === "function") target();
    else if (typeof target.render === "function") render(target);
    else for (const app of Object.values(target.apps ?? {})) render(app);
  } catch (error) {
    warnOnce(error, "could not redraw after a library read");
  }
}

/**
 * Re-render `target` once a read an answer started has landed, so a surface that
 * drew short fills in. `target` is a function, an application, or a document
 * (each of its rendered applications); an application no longer rendered is
 * skipped. The redraw is once per target however many reads are outstanding for
 * it: an ask made while one is queued joins it, and it waits for every read
 * joined, so two asks in one render pass redraw once. A target must be the same
 * object across asks for that to hold. An answer with nothing pending redraws
 * nothing.
 *
 * @param {{pending?: Promise<void>|null} | null | undefined} answer a `libraryRows` or `libraryHeld` answer
 * @param {RedrawTarget | null | undefined} target
 */
export function redrawOnRead(answer, target) {
  const pending = answer?.pending;
  if (!pending || !target) return;
  const waiting = redrawQueue.get(target);
  if (waiting) {
    waiting.add(pending);
    return;
  }
  const reads = new Set([pending]);
  redrawQueue.set(target, reads);
  void (async () => {
    /** @type {number} */
    let seen;
    do {
      seen = reads.size;
      await Promise.allSettled([...reads]);
    } while (reads.size !== seen);
    redrawQueue.delete(target);
    redrawTarget(target);
  })();
}

/**
 * A redraw target that re-renders every rendered `ApplicationV2` whose document
 * passes `predicate` (an open actor sheet, say). Hold it and hand the same one
 * to each ask, since `redrawOnRead` merges asks by target.
 * @param {(document: object) => boolean} predicate
 * @returns {() => void}
 */
export const redrawOpen = (predicate) => () => {
  for (const app of openApps()?.values?.() ?? []) {
    if (app.rendered && app.document && predicate(app.document)) void app.render();
  }
};

/**
 * Core's open applications as a bare runtime has them: the registry may be absent.
 *
 * @returns {{values?: () => Iterable<{rendered?: boolean, document?: object, render: () => unknown}>} | undefined}
 */
const openApps = () => coreView()?.applications?.instances;

/**
 * The `foundry` namespace as a bare runtime has it: absent, or without its application registry.
 *
 * @returns {{applications?: {instances?: {values?: () => Iterable<{rendered?: boolean, document?: object, render: () => unknown}>}}} | undefined}
 */
const coreView = () => globalThis.foundry;
