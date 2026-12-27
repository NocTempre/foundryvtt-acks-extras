// @ts-check
/**
 * Which forms of a reversible spell a caster who chooses the repertoire knows: each is a spell of its own there
 * (RR p. 183, JJ p. 378). A spell nobody marked is known in its normal form. FOUNDRY-FREE.
 */
import { FLAG_KNOWN, FLAG_SPELL, MODULE_ID } from "./constants.mjs";

/** What a list's mark on a spell may say. */
export const FORMS = Object.freeze(/** @type {const} */ (["normal", "reversed", "both"]));

/** @typedef {typeof FORMS[number]} Form */
/** @typedef {"normal" | "reversed"} CastForm */
/** @typedef {Record<string, Form | undefined>} FormMarks by the list's key */
/** @typedef {{flags?: Record<string, object | undefined>}} Flagged */
/** @typedef {{reversible?: boolean, reversedName?: string, effects?: Record<string, {reversed?: boolean}> | {reversed?: boolean}[]}} Primitive */

const CAST_FORMS = Object.freeze(/** @type {const} */ (["normal", "reversed"]));

const own = (/** @type {unknown} */ item) => /** @type {Record<string, object | undefined>} */ (/** @type {Flagged | null} */ (item)?.flags?.[MODULE_ID] ?? {});

/**
 * Whether a spell can be cast reversed.
 * @param {unknown} item
 * @returns {boolean}
 */
export function isReversible(item) {
  const { reversible, reversedName, effects } = /** @type {Primitive} */ (own(item)[FLAG_SPELL] ?? {});
  return reversible === true || Boolean(reversedName) || Object.values(effects ?? {}).some((row) => row.reversed === true);
}

/**
 * The marks a spell keeps; none for one that has no reverse.
 * @param {unknown} item
 * @returns {FormMarks}
 */
export const formMarks = (item) => (isReversible(item) ? /** @type {{forms?: FormMarks} | undefined} */ (own(item)[FLAG_KNOWN])?.forms ?? {} : {});

/** @type {(marks: FormMarks | undefined, key: string | undefined) => Form} */
export const formUnder = (marks, key) => FORMS.find((form) => form === marks?.[key ?? ""]) ?? "normal";

/**
 * The places of its level a spell takes in one list's repertoire.
 * @param {FormMarks | undefined} marks
 * @param {string | undefined} key
 * @param {CastForm[]} [repeated]  the forms another spell of the repertoire already counts
 * @returns {number}
 */
export const placesTaken = (marks, key, repeated = []) => castFormsOf(formUnder(marks, key)).filter((form) => !repeated.includes(form)).length;

/**
 * The places a level's spells take, those kept in the spell book apart.
 * @param {{bookOnly: boolean, places: number}[]} spells
 * @returns {number}
 */
export const placesUsed = (spells) => spells.reduce((sum, { bookOnly, places }) => (bookOnly ? sum : sum + places), 0);

/**
 * The forms a mark lets a caster cast.
 * @param {Form} form
 * @returns {CastForm[]}
 */
export const castFormsOf = (form) => CAST_FORMS.filter((one) => form === "both" || form === one);

/**
 * What to write, by the mark's path, on a spell learned for a list in one form, or in the other beside the one it has.
 * @param {unknown} item
 * @param {string} key
 * @param {CastForm} [learned]  none for a held spell that gains its other form
 * @returns {Record<string, Form>}
 */
export const formLearned = (item, key, learned) => (isReversible(item) ? { [formPath(key)]: learned ?? "both" } : {});

/** @type {(key: string) => string} Where a list's mark is kept on a spell. */
export const formPath = (key) => `flags.${MODULE_ID}.${FLAG_KNOWN}.forms.${key}`;
