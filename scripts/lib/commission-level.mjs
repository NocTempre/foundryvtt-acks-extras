// @ts-check
/**
 * The caster level a commissioned item asks for.
 */

/** The kinds of magic item the lower of the two printed caster levels may make. */
const SMALL_KINDS = new Set(["potion", "scroll"]);

/**
 * The lowest caster level that makes an item of this kind.
 * @param {string} kind
 * @param {{smallItemLevel: number, itemLevel: number}} levels
 * @returns {number}
 */
export const levelFor = (kind, { smallItemLevel, itemLevel }) => (SMALL_KINDS.has(kind) ? smallItemLevel : itemLevel);
