// @ts-check
/* global game, foundry, Folder, console */
/**
 * Where a library document is WRITTEN — the shelves `library.mjs` reads. The
 * one door every writer (importer, classes, location) opens its shelf
 * through. See docs/lib/DECISIONS.md, "Every writer of the library opens its
 * shelf through one door".
 */
import { MODULE_ID } from "./constants.mjs";
import { libraryPackLabel, findLibraryPack, isJudgeLine, JUDGE_SHELF_OWNERSHIP, RULES_PACK_LABEL, RULES_PACK_NAME, rulesPack } from "./library.mjs";
import { fileImportedPack } from "./compendium-folders.mjs";
import { folderStamp } from "./source-stamp.mjs";

/**
 * The deepest a shelf's folder path goes: the library keeps its shelves two
 * levels deep, the depth the importer's own tree stops at, and a path is cut
 * there. Foundry itself takes three levels in a pack (`CONST.FOLDER_MAX_DEPTH`
 * less one) and refuses a fourth.
 */
const PACK_FOLDER_DEPTH = 2;

/** @typedef {{id: string, type: string, name: string, folder?: {id: string} | null}} ShelfFolder */
/** @typedef {{collection: string, folders?: {find: (test: (folder: ShelfFolder) => boolean) => ShelfFolder | undefined}}} FolderPack */
/** @typedef {import("./library.mjs").LibraryPack | Awaited<ReturnType<typeof makePack>>} ShelfPack */

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * Create one compendium pack through core.
 * @param {{name?: string, label: string, type: string}} data
 */
function makePack(data) {
  return foundry.documents.collections.CompendiumCollection.createCompendium(
    /** @type {Parameters<typeof foundry.documents.collections.CompendiumCollection.createCompendium>[0]} */ (data),
  );
}

/**
 * The shelf for one type and line, created and filed when the world has none.
 * @param {string} type
 * @param {string | null} [line]
 * @returns {Promise<ShelfPack | null>} the CompendiumCollection, or null when a
 *   pack could not be made — the caller decides what the sidebar means then.
 */
export async function ensureLibraryPack(type, line = null) {
  const found = findLibraryPack(type, line);
  if (found) return found;
  if (!seatUser()?.isGM) return null;
  try {
    const made = await makePack({ label: libraryPackLabel(type, line), type });
    // Filed first: core's `configure` writes a null folder for a pack that has none, which reads as one the Judge cleared.
    await fileImportedPack(made.collection, line).catch((/** @type {unknown} */ error) => {
      console.warn(`${MODULE_ID} | could not shelve the ${made.metadata.label} compendium`, error);
    });
    if (isJudgeLine(line)) await made.configure({ ownership: { ...JUDGE_SHELF_OWNERSHIP } });
    return made;
  } catch (error) {
    console.error(`${MODULE_ID} | could not open the ${libraryPackLabel(type, line)} compendium`, error);
    return null;
  }
}

/**
 * The rules compendium's creation in flight: core refuses a second pack of one name, so concurrent callers share the one create.
 * @type {Promise<ShelfPack | null> | null}
 */
let rulesPackMaking = null;

/**
 * The world's rules compendium (`rulesPack`), created and filed in the module's
 * compendium tree (when it has one) where the world has none. GM only: core
 * refuses any other seat the creation. The pack keeps core's default
 * ownership and is left unlocked, so a Judge can edit a table in it and the
 * importer can write to it.
 * @returns {Promise<ShelfPack | null>} the CompendiumCollection, or null when this seat may not make it or the make failed
 */
export function ensureRulesPack() {
  const found = rulesPack();
  if (found) return Promise.resolve(found);
  if (!seatUser()?.isGM) return Promise.resolve(null);
  rulesPackMaking ??= (async () => {
    try {
      const made = await makePack({ name: RULES_PACK_NAME, label: RULES_PACK_LABEL, type: "RollTable" });
      await fileImportedPack(made.collection, null).catch((/** @type {unknown} */ error) => {
        console.warn(`${MODULE_ID} | could not shelve the rules compendium`, error);
      });
      return made;
    } catch (error) {
      console.error(`${MODULE_ID} | could not open the rules compendium`, error);
      return null;
    } finally {
      rulesPackMaking = null;
    }
  })();
  return rulesPackMaking;
}

/**
 * A folder path inside ONE shelf, made where missing: the one find-or-create
 * walk of the library's folders, the importer's tree and the feature writers'
 * shelves alike. A path deeper than a pack allows is cut, with a console
 * warning naming it, so the document lands one level up rather than nowhere.
 * Folders made in a pack carry the importer's cookbook stamp (`folderStamp`: a
 * hashed id and `kind.folder`), so Remove Imports recognises them; an older
 * folder keeps the stamp it was made with. With no pack the path is made in
 * the sidebar instead, unstamped unless `stampSidebar` asks: a sidebar folder
 * is the Judge's own, and a seat that may not create one gets the rejection.
 *
 * @param {FolderPack | null} pack the CompendiumCollection to file inside, or null for the sidebar
 * @param {string} type the document type the folders file
 * @param {(string | number | null | undefined)[] | null | undefined} names the path, root first
 * @param {object} [options]
 * @param {Map<string, Promise<ShelfFolder>>|null} [options.claims] a caller-owned map holding each level's
 *   find-or-create promise under `type|pack|parent|name`, so concurrent callers share one create. A claim
 *   answers only while its folder stands: one deleted since, or one whose create was refused, is made
 *   again. With none, every call walks the folders as they stand.
 * @param {boolean} [options.stampSidebar] make a sidebar folder with the data a pack's folder gets
 *   (`sorting: "a"` and the cookbook stamp)
 * @param {number} [options.maxDepth] the deepest path made, two by default; a caller whose tree is
 *   deeper in the sidebar (Foundry allows `CONST.FOLDER_MAX_DEPTH`) passes its own
 * @returns {Promise<ShelfFolder|null>} the deepest folder made or found
 */
export async function ensureFolderIn(pack, type, names, { claims = null, stampSidebar = false, maxDepth = PACK_FOLDER_DEPTH } = {}) {
  const path = (names ?? [])
    .filter(Boolean)
    .map((n) => String(n).trim())
    .filter(Boolean);
  if (path.length > maxDepth) {
    console.warn(`${MODULE_ID} | folder path "${path.join(" / ")}" is deeper than ${maxDepth} — truncated.`);
    path.length = maxDepth;
  }
  /**
   * @param {string} name
   * @param {string | null} parentId
   * @returns {Promise<ShelfFolder>}
   */
  const make = async (name, parentId) => {
    if (!pack && !stampSidebar) return /** @type {ShelfFolder} */ (await Folder.implementation.create(/** @type {never} */ ({ name, type, folder: parentId })));
    // Marked so removal can find it; an adopted folder stays unmarked.
    const data = { name, type, folder: parentId, sorting: "a", flags: { [MODULE_ID]: { cookbook: folderStamp(type, name) } } };
    return /** @type {ShelfFolder} */ (await Folder.create(/** @type {never} */ (data), pack ? { pack: pack.collection } : {}));
  };
  /** @returns {{find: (test: (folder: ShelfFolder) => boolean) => ShelfFolder | undefined}} */
  const folders = () => pack?.folders ?? game.folders;
  /**
   * The promise is claimed, so a concurrent caller awaits the first one's folder.
   * @param {string} key
   * @param {string} name
   * @param {string | null} parentId
   * @returns {Promise<ShelfFolder>}
   */
  const claim = (key, name, parentId) => {
    const pending = (async () =>
      folders().find((f) => f.type === type && f.name === name && (f.folder?.id ?? null) === parentId)
      ?? (await make(name, parentId)))();
    claims?.set(key, pending);
    // A refused create is not remembered, so the next caller asks again; this caller still gets the refusal.
    pending.catch(() => {
      if (claims?.get(key) === pending) claims.delete(key);
    });
    return pending;
  };
  let parent = /** @type {ShelfFolder | null} */ (null);
  for (const name of path) {
    /** @type {string | null} */
    const parentId = parent?.id ?? null;
    /** @type {string} */
    const key = `${type}|${pack?.collection ?? "world"}|${parentId ?? "root"}|${name}`;
    const held = claims?.get(key);
    /** @type {ShelfFolder | null} */
    const stood = held ? await held : null;
    const alive = stood != null && folders().find((f) => f.id === stood.id) != null;
    // A concurrent caller that met the same deleted folder may have claimed its successor already.
    const now = claims?.get(key);
    parent = alive ? stood : await (now && now !== held ? now : claim(key, name, parentId));
  }
  return parent;
}
