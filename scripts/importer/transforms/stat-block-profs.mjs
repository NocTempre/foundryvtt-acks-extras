/**
 * Stage 2 transform: the ability item a stat block's proficiency line stands
 * for, from what the import loop gathers for it (`importing/monster.mjs`
 * `bindMonster`): the line, the item the library already holds for its
 * definition, and the definition's entry with the records `ability-press.mjs`
 * `unreadAbility` gives it. It reads no source: it opens no book, matches no
 * word and reads no world document.
 *
 * A line resolves through its authored `ref` alone, in three tiers: the held
 * item, else the definition built as `transforms/ability-effects.mjs` builds
 * it, else the unclassified namesake. The first two carry the definition's own
 * extras, category included; the namesake carries a blank category, which every
 * reader answers as unknown.
 */
import { MODULE_ID } from "../constants.mjs";
import { namesakeAbility } from "../../lib/namesake-ability.mjs";
import { abilityDocument } from "./ability-effects.mjs";

/**
 * The books whose stat blocks this transform stands for, by book id. `pd` is
 * the community post source (`pd/posts.mjs`): its lines carry no `ref`, so each
 * resolves to the namesake.
 */
export const BOOKS = Object.freeze({ mm: true, cat: true, pd: true });

/** The books already warned about as unlisted, so a run says each once. */
const warnedBooks = new Set();

/**
 * The ability item for one stat-block proficiency. A monster of a book
 * `BOOKS` does not list gets the namesake for every line, and one console
 * warning for the book.
 *
 * @param {{text: string, ref?: string, target?: number, note?: string, convertedFrom?: string}} prof
 *   `ref` is an authored definition id; `target` is the creature's own throw,
 *   split off the name; `note` the qualifier printed beside it;
 *   `convertedFrom` the older name
 * @param {string|null|undefined} book the creature's book id
 * @param {{held?: object|null, entry?: object|null, records?: object[]|null}} [gathered]
 *   `held` the world item's data for `prof.ref`, a copy this function may not
 *   keep; `entry` the cookbook entry of `prof.ref`; `records` that entry's
 *   `unreadAbility` records, null where the ability transform does not list it
 * @returns {object} the ability item's creation data
 */
export function statBlockProf(prof, book, { held = null, entry = null, records = null } = {}) {
  // The creature's own throw target (split off by stripRoll) outranks the
  // definition's generic ladder, which the definition resolves only at 1st level.
  // A qualifier the line prints beside the name (which weapon, which of the kind) rides in the name.
  /** @type {(built: {name: string, system?: {roll?: string, rollType?: string}}) => object} */
  const withTarget = (built) => {
    const item = prof.note ? { ...built, name: `${built.name} (${prof.note})` } : built;
    return prof.target == null
      ? item
      : {
          ...item,
          system: {
            ...item.system,
            roll: item.system?.roll || "1d20",
            rollType: item.system?.rollType || "above",
            rollTarget: prof.target,
          },
        };
  };

  if (BOOKS[book] !== true) {
    const key = String(book);
    if (!warnedBooks.has(key)) {
      warnedBooks.add(key);
      console.warn(`${MODULE_ID} | ${key}: a stat block of a book its transform does not list; its proficiencies are namesakes.`);
    }
    return withTarget(namesakeAbility(prof.text));
  }

  // The embedded copy records a rename, never the shared world item.
  const renamed = prof.convertedFrom ? { conversionStatus: "renamed", conversionFrom: prof.convertedFrom } : {};

  // 1. Already held: copy the world item, which carries its throws, effects and the GM's tuning.
  if (held) {
    // Identity and filing belong to the world item.
    const src = { ...held };
    delete src._id;
    delete src.folder;
    delete src.sort;
    if (!prof.convertedFrom) return withTarget(src);
    const mine = src.flags?.[MODULE_ID] ?? {};
    src.flags = { ...src.flags, [MODULE_ID]: { ...mine, extras: { ...mine.extras, ...renamed } } };
    return withTarget(src);
  }

  // 2. The cookbook carries the definition: embed that ability, not a bare namesake.
  if (entry && records) return withTarget(abilityDocument(entry, records, prof.ref, renamed));

  // 3. Nothing to point at: a named ability of unknown category.
  return withTarget(namesakeAbility(prof.text));
}
