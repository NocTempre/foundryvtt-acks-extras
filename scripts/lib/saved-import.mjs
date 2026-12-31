// @ts-check
/* global game, Hooks, console */
/**
 * The import the world holds unfinished: one hidden setting, read at join with
 * no importer loaded. The importer writes it at each step and on a pause, and
 * empties it when the import ends or is stopped.
 */
import { MODULE_ID } from "./constants.mjs";

const SETTING = "importRun";

/** What the unfinished import, a repair, deleted: written once, so the steps' many saves stay small. */
const WIPED = "importWiped";

/** The hook a change of the saved import calls, on every seat. */
export const RUN_CHANGED = "acksExtras.importRunChanged";

/**
 * Something the import could not write for want of a PDF or of another entry.
 * @typedef {{what: "picture"|"entry"|"tables"|"roster", book: string, id: string, step: string, field?: string, creature?: string, n?: number}} OwedRow
 */

/**
 * @typedef {object} SavedImport
 * @property {string} id
 * @property {"running"|"paused"} state
 * @property {string} user  the Judge who runs it
 * @property {string} [seat]  the open window it runs in, new at each load
 * @property {{id: string, pdf: boolean}[]} books  the books open when it started
 * @property {string[]} steps
 * @property {boolean} whole  whether it is the whole chain
 * @property {string} step  the step in hand
 * @property {string[]} done
 * @property {Record<string, string>} failed  each failed step's message
 * @property {string[]} lost  the entries that could not be written
 * @property {OwedRow[]} owed
 * @property {Record<string, string>} answers  what was asked before the start, by document
 * @property {boolean} heldAsked  whether the question about edited rules tables was answered
 * @property {number} ran  how long it ran, in milliseconds
 */

/**
 * What a repair deleted: the claims by the step that makes them again, and the ids that follow from no claim. No name is
 * in it, as every player's client holds the settings.
 * @typedef {{claims: Record<string, string[]>, ids: [string, string][], goods: [string, string, string][]}} Wiped
 */

/** This module's settings, whose names Foundry's types do not hold. */
const settings = () => /** @type {{get: (scope: string, key: string) => unknown, set: (scope: string, key: string, value: unknown) => Promise<unknown>, register: (scope: string, key: string, data: object) => void}} */ (/** @type {unknown} */ (game.settings));

/** @returns {void} */
export function registerSavedImport() {
  settings().register(MODULE_ID, SETTING, {
    scope: "world",
    config: false,
    type: Object,
    default: {},
    onChange: () => {
      /** @type {{callAll: (hook: string) => void}} */ (/** @type {unknown} */ (Hooks)).callAll(RUN_CHANGED);
    },
  });
  settings().register(MODULE_ID, WIPED, { scope: "world", config: false, type: Object, default: {} });
}

/**
 * What the unfinished repair deleted, or null.
 * @returns {Wiped | null}
 */
export function savedWipe() {
  try {
    const wiped = /** @type {Partial<Wiped> | null} */ (settings().get(MODULE_ID, WIPED));
    return wiped?.claims ? /** @type {Wiped} */ (structuredClone(wiped)) : null;
  } catch {
    return null; // read where nothing registered it
  }
}

/**
 * Writes what a repair is about to delete; a write the server refuses throws, before anything is deleted.
 * @param {Wiped} wiped
 * @returns {Promise<void>}
 */
export async function saveWipe(wiped) {
  await settings().set(MODULE_ID, WIPED, wiped);
}

/**
 * The world's unfinished import, or null.
 * @returns {SavedImport | null}
 */
export function savedImport() {
  try {
    const saved = /** @type {Partial<SavedImport> | null} */ (settings().get(MODULE_ID, SETTING));
    return saved?.id && Array.isArray(saved.steps) ? /** @type {SavedImport} */ (structuredClone(saved)) : null;
  } catch {
    return null; // read where nothing registered it
  }
}

/**
 * Writes the unfinished import, or empties it with null. A write the server
 * refuses is logged: the import goes on, and only a reload would lose it.
 * @param {SavedImport | null} run
 * @returns {Promise<void>}
 */
export async function saveImport(run) {
  try {
    await settings().set(MODULE_ID, SETTING, run ? structuredClone(run) : {});
    if (!run && savedWipe()) await settings().set(MODULE_ID, WIPED, {});
  } catch (error) {
    console.warn(`${MODULE_ID} | the unfinished import could not be saved`, error);
  }
}

/**
 * The Judge who holds an unfinished import: this seat's own, another who is connected now, or one who is not.
 * @param {SavedImport} run
 * @returns {{own: boolean, online: boolean, name: string}}
 */
export function importHolder({ user }) {
  const holder = game.users.get(user);
  const own = user === game.user.id;
  return { own, online: own || Boolean(holder?.active), name: holder?.name ?? "" };
}
