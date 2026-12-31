// @ts-check
/**
 * A magic arm's name that leaves the kind of creature its second bonus counts
 * against open, as the letter X its last words end on (JJ 163, TT 51).
 */

/** The open place: a lone X at the end of the name, before any mark or bracket that follows it. */
const OPEN = /(?<=\s)X(?=[*^\s]*(?:\(|$))/u;

/**
 * Whether a name leaves its kind of creature open.
 * @param {string} name
 * @returns {boolean}
 */
export const facesAny = (name) => OPEN.test(name);

/**
 * The name with a kind of creature in the open place; the name as it stands where it has none.
 * @param {string} name
 * @param {string} creature
 * @returns {string}
 */
export const facing = (name, creature) => name.replace(OPEN, () => creature);

/**
 * A name with the open place put back where a kind of creature stands last in it.
 * @param {string} name
 * @param {string} creature
 * @returns {string}
 */
export function openedAt(name, creature) {
  const at = creature ? name.lastIndexOf(creature) : -1;
  return at < 0 ? name : `${name.slice(0, at)}X${name.slice(at + creature.length)}`;
}
