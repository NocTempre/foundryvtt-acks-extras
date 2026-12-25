// @ts-check
/**
 * The formulas a character has, live: those recorded on them, and each spell
 * their spell book keeps, which is its own. With them, a document's type as a
 * project's subject.
 */
import { treatiseFor } from "../equipment/treatise.mjs";
import { docOf } from "../lib/util.mjs";
import { FLAG_MAGIC, MODULE_ID } from "./constants.mjs";
import { bookFormulas } from "./research-books.mjs";
import { TREATISE_TYPE } from "./research-kinds.mjs";
import { cleanFormulas, FORMULAS_KEY } from "./research-project.mjs";

/**
 * @typedef {{kind: string, uuid: string, key: string, name: string, cookbookId?: string, day?: number | null, project?: string}} Formula
 * @typedef {{flags?: Record<string, Record<string, Record<string, unknown> | undefined> | undefined>, documentName?: string, type?: string}} Doc
 */

/** @type {(uuid: unknown) => Doc | null} */
const read = (uuid) => /** @type {Doc | null} */ (/** @type {unknown} */ (docOf(/** @type {string} */ (uuid))));

/**
 * A researcher's recorded formulas, cleaned.
 * @param {unknown} uuid
 * @returns {Formula[]}
 */
export const recordedFormulas = (uuid) => cleanFormulas(read(uuid)?.flags?.[MODULE_ID]?.[FLAG_MAGIC]?.[FORMULAS_KEY]);

/**
 * Every formula a researcher has: the recorded, then each spell kept in the spell book.
 * @param {unknown} uuid
 * @returns {Formula[]}
 */
export const formulasOf = (uuid) => cleanFormulas([...recordedFormulas(uuid), ...bookFormulas(String(uuid))]);

/**
 * A character's formulas written whole.
 * @param {unknown} actor
 * @param {unknown} formulas
 * @returns {Promise<unknown>}
 */
export const writeFormulas = (actor, formulas) => /** @type {{update: (changes: object) => Promise<unknown>}} */ (actor).update({ [`flags.${MODULE_ID}.${FLAG_MAGIC}.${FORMULAS_KEY}`]: cleanFormulas(formulas) });

/**
 * A document's type as a project's subject; a treatise answers its own (`TREATISE_TYPE`).
 * @param {unknown} held
 * @returns {string | null}
 */
export function typeAsSubject(held) {
  const doc = /** @type {Doc | null} */ (held);
  return doc?.documentName === "Item" && treatiseFor(doc, null) ? TREATISE_TYPE : (doc?.type ?? null);
}

/**
 * The type of a subject's document (`typeAsSubject`), null where it names none that resolves.
 * @param {unknown} uuid
 */
export const subjectTypeOf = (uuid) => typeAsSubject(read(uuid));
