/**
 * Importing runtime: the cookbook's loaded data and context, entry listers and predicates, small parsers, the debugging `api`.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { rawApi } from "../import-run.mjs";
import { MODULE_ID } from "../constants.mjs";
import { BOOKS, REGISTRY, bookIsJudges, bookLine, offeredBookFiles, registryBookOf } from "../books.mjs";
import { groupBookOf } from "../import-kinds.mjs";
import { isSceneExtraction } from "../scene-binding.mjs";
import { judgeLine } from "../../lib/library.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { playerOwned } from "../character-binding.mjs";
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { slugLabel } from "../table-extract.mjs";
import { acksExtras } from "../../namespace.mjs";
import { isTraced } from "../wall-join.mjs";
import { POST_SOURCE_IDS } from "../post-sources.mjs";
import { withOtherForms } from "../creature-forms.mjs";

/** The prefix every compendium label this module creates starts with. */
export const FOLDER_NAME = "ACKS Cookbook";
/**
 * The shelf name for a series that declares none. The docs site's library page
 * reads it as a string literal (`docs/site/tools/extract-library.mjs`).
 */
export const UNLINED_LINE = "Your Books";
/**
 * The series a cookbook id's imports belong to, or null for the ACKS library.
 * Every write (`packFor`, `ensureFolderPath`) and presence check
 * (`importedActor`, `importedIdsOfType`) derives its destination from this. A
 * Judge's book resolves to its series' Judge line (`judgeLine`), whose packs no
 * player seat is shown. This is the line of a book's own rows; a `def.` content
 * row files by `lineOfClaim`.
 */
export function lineOf(bookId) {
  if (!bookId) return null;
  const id = String(bookId);
  return bookIsJudges(id) ? judgeLine(bookLine(id)) : bookLine(id);
}

/**
 * The book a cookbook id belongs to: what the flag says, else the id's own
 * first segment.
 */
export function bookOfCookbookId(id, book = null) {
  if (book) return String(book);
  const parts = String(id ?? "").split(".");
  if (!parts[0]) return null;
  return parts[0];
}

/**
 * Whether a cookbook id is a content row (a class, power, proficiency, spell
 * or piece of equipment): the `def.` namespace. Such an id names no book of its
 * own; the entry's `book` does.
 */
export const isContentId = (id) => String(id ?? "").startsWith("def.");

/**
 * The line one claim files on: a cookbook id with the book its entry names. A
 * book's own rows (`<book>.*`) take the line `lineOf` gives, the Judge's where
 * the book is the Judge's. A content row takes its book's series line and never
 * the Judge's, so a series' classes and powers stand on its open Item shelf; a
 * book with no series files them on the library's own. Every write and folder
 * derives its shelf from this.
 */
export function lineOfClaim(id, book = null) {
  const bookId = bookOfCookbookId(id, book);
  return isContentId(id) ? bookLine(bookId) : lineOf(bookId);
}

/**
 * The `cookbook` stamp of a document built from a cookbook entry, made by
 * `sourceStamp` (lib/source-stamp.mjs). `extra` holds the keys the writer
 * states (`id` and `cite` first, then any record or relation key); `book` is
 * added after them only where the entry itself names one (`entry.book`, never
 * the book file's, which `lineOfData` reads as a claim of that book and files
 * on its shelf). `run` is the write's, set by `createDoc`. A writer of its
 * book's own documents, which wrote `book` before, states it in `extra`.
 * @param {{entry?: object}|object} found a `cookbookEntry` result, or the entry itself
 * @param {object} extra
 */
export function stampForEntry(found, extra) {
  const entry = found?.entry ?? found;
  const { id, cite, ...rest } = extra;
  const fields = { id, cite };
  if (entry?.book) fields.book = String(entry.book);
  return sourceStamp(Object.assign(fields, rest), { run: false, require: ["id", "cite"] });
}

/** The line a document being created belongs to, read off the flag it carries. */
export const lineOfData = (data) => {
  const flag = data?.flags?.[MODULE_ID]?.cookbook;
  if (!flag) return null;
  return lineOfClaim(flag.id, flag.book);
};

/**
 * Shipped data, fetched once at ready. Three cookbook shapes:
 *  - `books`   per-book files; the file names its book.
 *  - `content` content-type files (proficiencies, powers, skills), each
 *    spanning every book that prints that content; the entry names its book.
 *  - `posts`   per-source extraction maps of web posts (`cookbook/posts/<source>.json`),
 *    in a subdirectory the compiler's index does not list.
 */
export const data = { registers: null, books: new Map(), content: new Map(), posts: new Map(), unread: [] };
/** The sources whose posts have an extraction map under `cookbook/posts/`. */
const POST_MAP_SOURCES = POST_SOURCE_IDS;
/** Content-type cookbooks, named by what they extract rather than the source book. */
const CONTENT_FILES = ["proficiencies", "powers", "skills", "equipment"];
/** Injected module state (session docs + prose memory) — set by initCookbook. */
export let ctx = null;

/** Stores the module context the cookbook reads its session documents from. */
export function initCookbook(moduleCtx) {
  ctx = moduleCtx;
}

/** The shipped cookbook files the last load could not read. */
export const unreadFiles = () => data.unread;

/** Notes a file that did not arrive, where the index lists it as shipped. */
const missed = (index, name) => index && data.unread.push(name);

/** Fetches the compiled cookbook files into the shared data, and names in `data.unread` those shipped and not read; resolves false when no cookbook shipped. */
export async function loadCookbook() {
  const base = `modules/${MODULE_ID}/cookbook`;
  data.unread = [];
  try {
    data.registers = await foundry.utils.fetchJsonWithTimeout(`${base}/registers.json`);
  } catch {
    console.log(`${MODULE_ID} | no cookbook shipped (registers.json missing) — cookbook features disabled.`);
    data.unread.push("registers");
    return false;
  }
  // The compiler's index names exactly the files it produced, so no book id is
  // probed into a console 404.
  let index = null;
  try {
    index = await foundry.utils.fetchJsonWithTimeout(`${base}/index.json`);
  } catch {
    data.unread.push("index"); // fall back to probing
  }
  // A book the module does not offer is never fetched, listed or not.
  const bookFiles = offeredBookFiles(index?.books, BOOKS);
  const contentFiles = index?.content ?? CONTENT_FILES;
  for (const bookId of bookFiles) {
    try {
      /** @type {{entries?: {[id: string]: import("../creature-forms.mjs").FormEntry}}|null} */
      const cb = await foundry.utils.fetchJsonWithTimeout(`${base}/${bookId}.json`);
      if (cb?.entries) data.books.set(bookId, { ...cb, entries: withOtherForms(cb.entries) });
    } catch {
      missed(index, bookId);
    }
  }
  for (const name of contentFiles) {
    try {
      const cb = await foundry.utils.fetchJsonWithTimeout(`${base}/${name}.json`);
      if (cb?.entries) data.content.set(name, cb);
    } catch {
      missed(index, name);
    }
  }
  for (const source of POST_MAP_SOURCES) {
    try {
      const file = await foundry.utils.fetchJsonWithTimeout(`${base}/posts/${source}.json`);
      if (file?.posts) data.posts.set(source, file);
    } catch {
      /* no map shipped for this source */
    }
  }
  const n = [...data.books.values()].reduce((s, cb) => s + Object.keys(cb.entries).length, 0);
  const c = [...data.content.values()].reduce((s, cb) => s + Object.keys(cb.entries).length, 0);
  console.log(
    `${MODULE_ID} | cookbook loaded: ${n} entr(ies) across ${data.books.size} book(s)`
    + `${c ? `, ${c} definition(s) across ${data.content.size} content type(s)` : ""}.`,
  );
  return n + c > 0;
}

/**
 * Accessors for consumers outside this module: the compiled `constants` file,
 * the shared registers and the book documents this seat has open.
 */
export const cookbookContentFile = (name) => data.content.get(name) ?? null;
/**
 * The map rows of one web post: `[]` for a post with none and before the maps
 * have loaded.
 *
 * @param {string} source the source id (`arb`)
 * @param {string} slug the post's slug
 * @returns {object[]}
 */
export const cookbookPostRows = (source, slug) => data.posts.get(source)?.posts?.[slug] ?? [];
/** The shared registers of the loaded cookbook. */
export const cookbookRegisters = () => data.registers;
/** The loaded cookbook file of a book id, or null. */
export const cookbookBookFile = (bookId) => data.books.get(bookId) ?? null;

/** `<id>#<section>` -> { id, section } (section null when absent). */
const splitId = (full) => {
  const [id, section] = String(full ?? "").split("#", 2);
  return { id, section: section || null };
};

/** Resolves a full cookbook id to its book file and entry, synthesizing an entry for a family id. */
export const cookbookEntry = (fullId) => {
  const { id } = splitId(fullId);
  for (const cb of data.books.values()) if (cb.entries[id]) return { cb, entry: cb.entries[id], id };
  for (const cb of data.content.values()) if (cb.entries[id]) return { cb, entry: cb.entries[id], id };
  // A family id resolves to a synthesized entry, so every consumer treats it like any other.
  for (const cb of data.books.values()) {
    const fam = cb.families?.[id];
    if (fam) {
      return {
        cb,
        id,
        entry: { kind: "kind.monsterFamily", name: fam.name, cite: fam.cite, pages: fam.pages, family: fam },
      };
    }
  }
  return null;
};

/**
 * The page reference an entry prints on, trimmed: "" for an id no loaded cookbook
 * knows, an entry that carries none, and before the cookbook has loaded. A surface
 * reads it to point at a page for something not imported.
 * @param {string} fullId
 * @returns {string}
 */
export const cookbookCite = (fullId) => {
  const cite = cookbookEntry(fullId)?.entry?.cite;
  return typeof cite === "string" ? cite.trim() : "";
};

/**
 * The family template a loaded cookbook folds an entry into, and the key of the
 * variant option that stands for it; null for an entry of its own and before
 * the cookbook has loaded.
 * @param {string} fullId
 * @returns {{family: string, variant: string}|null}
 */
export const cookbookFamilyOf = (fullId) => {
  const { id } = splitId(fullId);
  const books = /** @type {Iterable<{families?: Record<string, {members?: {id: string, variant: string}[]}>}>} */ (data.books.values());
  for (const cb of books) {
    for (const [family, fam] of Object.entries(cb.families ?? {})) {
      const member = (fam.members ?? []).find((m) => m.id === id);
      if (member) return { family, variant: slugLabel(member.variant) };
    }
  }
  return null;
};

/**
 * Which book an entry is read from: the file's, else the entry's own.
 */
export const bookOf = (found) => found?.cb?.book?.id ?? found?.entry?.book ?? null;
/**
 * The PDF pages a book's scene extractions name, ascending: the pages whose image
 * placements a parse saves with the book's text (`parsed-book.mjs`). Empty
 * until the cookbook has loaded, and for a book with no scene extraction.
 */
export const cookbookScenePages = (bookId) => {
  const pages = Object.values(data.books.get(bookId)?.scenes ?? {})
    .filter((row) => isSceneExtraction(row))
    .map((row) => Number(row.scene.page))
    .filter((n) => Number.isInteger(n) && n >= 1);
  return [...new Set(pages)].sort((a, b) => a - b);
};

/**
 * The scene extractions of a book that carry a `walls` block, by cookbook id,
 * ordered by id, a plan joined of others' walls left out: the traces a parse saves with the book's text
 * (`parsed-book.mjs`). Empty until the cookbook has loaded, and for a book
 * with no walled scene.
 * @returns {{id: string, extraction: object}[]}
 */
export const cookbookWalledScenes = (bookId) =>
  Object.entries(data.books.get(bookId)?.scenes ?? {})
    .filter(([, row]) => isSceneExtraction(row) && isTraced(row.scene.walls))
    .map(([id, row]) => ({ id, extraction: row.scene }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * How many shipped entries this book unlocks, counting both cookbook shapes.
 * A book id the registry (`BOOKS`) does not know is named on the console and
 * answers null; a known book nothing reads yet answers 0.
 * @param {string} bookId
 * @returns {number|null}
 */
export const cookbookCount = (bookId) => {
  if (!BOOKS[bookId]) {
    console.warn(`${MODULE_ID} | cookbookCount: unknown book id "${bookId}".`);
    return null;
  }
  let n = Object.keys(data.books.get(bookId)?.entries ?? {}).length;
  for (const cb of data.content.values()) {
    for (const e of Object.values(cb.entries)) if (e.book === bookId) n++;
  }
  return n;
};

/* -------------------------------------------- */
/*  Binding: executor output -> acks Actor      */
/* -------------------------------------------- */

/** The first integer in a value, thousands commas read through, or null. */
export const firstInt = (v) => {
  const m = /(-?[\d,]+)/.exec(String(v ?? ""));
  return m ? parseInt(m[1].replaceAll(",", ""), 10) : null;
};
/** The first dice expression, with an optional modifier, in a value, or "". */
export const diceOf = (v) => /\d+d\d+(?:[+-]\d+)?/.exec(String(v ?? ""))?.[0] ?? "";
/**
 * The string with its first character upper-cased.
 * @type {(s: string) => string}
 */
export const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * What a book is called: the folder its imports are filed under and the name
 * any message about it uses. The registry's label, else the name a Judge typed
 * for a registered source, else the id.
 */
export const bookLabel = (bookId) => REGISTRY[bookId]?.label ?? bookId;

/** The module's own api, for `SHELF_REFILL` to name a run without importing it. */
export const api = () => rawApi(acksExtras.importer) ?? {};

/**
 * The cookbook id an imported document claims, or "" when it claims none. Read
 * through `getFlag`, so a value that is no document throws, where `cookbookId`
 * (lib/library.mjs) answers "" for it and reads `flags` alone.
 */
export const claimedId = (doc) => String(doc.getFlag(MODULE_ID, "cookbook")?.id ?? "");

/**
 * The place a creature made from a room's own stat line stands under: such a
 * creature is claimed `<place id>-o<i>`. Any other claim gives "".
 * @param {string} claim a cookbook id
 * @returns {string}
 */
// ratchet-ok: the module's own claim shape, matched on an id and never on page text.
export const statLinePlace = (claim) => /^(?<place>.+)-o\d+$/u.exec(claim)?.groups?.["place"] ?? "";

/** The book an entry's claim is read from, or undefined when its id names none. */
export const claimBook = (id) => bookOf(cookbookEntry(id)) ?? groupBookOf(id);

/**
 * Whether a claim's book is one the module offers (`BOOKS`); a claim naming no
 * book is. A claim no loaded cookbook holds names its book by its id's first
 * segment when the registry knows it, so a switched-off book reads as not
 * offered. A repair passes over the rest.
 */
export const offeredHere = (id) => {
  const found = cookbookEntry(id);
  const book = bookOf(found) ?? groupBookOf(id) ?? (found ? null : registryBookOf(id));
  return !book || Boolean(BOOKS[book]);
};

/**
 * Does this document belong to that entry? An entry can claim per row
 * (`<entry id>.<row key>`), so the match is the id itself or anything filed
 * beneath it.
 */
export const claimsEntry = (doc, id) => {
  const claim = claimedId(doc);
  return claim === id || claim.startsWith(`${id}.`);
};

/**
 * A character a player owns, which neither a rebuild nor Remove Imports
 * deletes: a character handed to a player is that player's.
 */
export const playersCharacter = (doc) =>
  doc?.documentName === "Actor" && doc.type === "character"
  && playerOwned(doc.ownership, { isPlayer: (uid) => game.users.get(uid)?.isGM === false, owner: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });

/** The first integer in a value, sign and thousands commas read through, or null. */
export const intFrom = (v) => {
  const m = /-?\d[\d,]*/.exec(String(v ?? ""));
  return m ? parseInt(m[0].replaceAll(",", ""), 10) : null;
};

/* -------------------------------------------- */
/*  Entry kinds                                 */
/* -------------------------------------------- */

/** The entry kinds that bind to an Actor. */
export const ACTOR_KINDS = new Set(["kind.monster", "kind.monsterLegacy", "kind.npc", "kind.pregen", "kind.monsterTemplate", "kind.monsterFamily"]);
/** Whether an actor-import flow may enumerate the entry; an absent kind reads as a monster. */
export const actorKindOf = (e) => !e.kind || ACTOR_KINDS.has(e.kind);

/** An entry that binds to a core character: a pregen, and a person whose row asks for one. */
export const characterEntry = (e) => e?.kind === "kind.pregen" || e?.meta?.actor === "character";

/**
 * Definition kinds that do not bind to an `ability` item. Every ability path
 * walks the content cookbooks generically, so a new non-ability kind joins the
 * ability import unless it is listed here. See
 * docs/importer/DECISIONS.md, "A namespace with no shelf is a failing test,
 * not a folder nobody notices".
 */
export const NON_ABILITY_KINDS = new Set([
  "kind.equipment",
  "kind.class",
  "kind.classMeta",
  "kind.powerAppend",
  "kind.trap",
  "kind.variation",
  "kind.vehicle",
  "kind.merchandise",
  "kind.merchandiseDemand",
  "kind.spell",
  // A conversion constant is a number handed to a converter, never a document.
  "kind.constant",
]);

/** Does this entry bind to an `ability` item? */
export const isAbilityEntry = (entry) => !NON_ABILITY_KINDS.has(entry?.kind);

/**
 * Every [id, entry] of one kind across a map of cookbooks (`data.content` or
 * `data.books`), in map then entry order.
 *
 * @param {Map<string, {entries?: object}>} cookbooks
 * @param {string} kind
 */
export function* entriesOfKind(cookbooks, kind) {
  for (const cb of cookbooks.values()) {
    for (const [id, e] of Object.entries(cb.entries ?? {})) {
      if (e.kind === kind) yield [id, e];
    }
  }
}

/** The class Item sub-type — the classes feature's own constant. */
export const CLASS_ITEM_TYPE = CLASS_TYPE;

/** Every kind.class [id, entry] across the content cookbooks. */
export const classEntries = () => entriesOfKind(data.content, "kind.class");

/** Every kind.vehicle [id, entry] across the content cookbooks. */
export const vehicleEntries = () => entriesOfKind(data.content, "kind.vehicle");

/** Every [id, entry] of one merchandise kind (`kind.merchandise`, `kind.merchandiseDemand`) across the content cookbooks. */
export const merchandiseEntries = (kind = "kind.merchandise") => entriesOfKind(data.content, kind);

/** Sixths of a stone, the unit the family weighs everything in (written once, in `text-spans.mjs`, which the compiler also reads). */
export { SIXTHS_PER_STONE } from "../text-spans.mjs";

/** Every kind.variation [id, entry] across the content cookbooks. */
export const variationEntries = () => entriesOfKind(data.content, "kind.variation");

/** Every kind.trap [id, entry] across the content cookbooks. */
export const trapEntries = () => entriesOfKind(data.content, "kind.trap");

/** Every `[id, name]` of the single creatures (`kind.monster`) across the book cookbooks. */
export function* creatureNames() {
  for (const cb of data.books.values()) {
    for (const [id, e] of Object.entries(cb.entries ?? {})) {
      if (e.kind === "kind.monster" && e.name) yield [id, e.name];
    }
  }
}

/** Every kind.spell [id, entry] across the content cookbooks. */
export const spellEntries = () => entriesOfKind(data.content, "kind.spell");

/** Every [id, entry] pair across the content cookbooks that IS an ability. */
export function* abilityEntries() {
  for (const cb of data.content.values()) {
    for (const [id, entry] of Object.entries(cb.entries)) {
      if (isAbilityEntry(entry)) yield [id, entry];
    }
  }
}

/** Every definition id the shipped content-type cookbooks carry as an ability. */
export const cookbookAbilityIds = () => [...abilityEntries()].map(([id]) => id);

/** Can this seat file animals as creatures? False before `game.actors` exists. */
const canImportAnimals = () => Boolean(game.actors);

/** Does this entry describe a creature rather than a thing? */
export const isAnimalEntry = (/** @type {unknown} */ entry) => /** @type {{meta?: {group?: string}} | null | undefined} */ (entry)?.meta?.group === "animal";

/** The group of the entries that are artillery. */
export const ENGINE_GROUP = "engine";

/** Does this entry describe a piece of artillery, which is a vehicle (`meta.engine` names its type)? */
export const isEngineEntry = (/** @type {unknown} */ entry) => /** @type {{meta?: {group?: string}} | null | undefined} */ (entry)?.meta?.group === ENGINE_GROUP;

/** Is this equipment entry filed as an actor on this seat: an animal, or a piece of artillery? */
export const isActorEntry = (/** @type {unknown} */ entry) => canImportAnimals() && (isAnimalEntry(entry) || isEngineEntry(entry));

/** All equipment ids in the shipped cookbook (empty when none compiled). */
export const cookbookEquipmentIds = () =>
  [...data.content.values()]
    .flatMap((cb) => Object.entries(cb.entries))
    .filter(([, e]) => e.kind === "kind.equipment")
    .map(([id]) => id);
