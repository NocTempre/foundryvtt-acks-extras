// @ts-check
/**
 * What a place's altars and pools work out: what an act makes of an altar, how
 * many still stand, and what speaks for those who give a pool blood. Pure.
 */
import { ALTAR } from "./fields.mjs";

/** @typedef {import("./fields.mjs").Altar} Altar */
/** @typedef {import("./fields.mjs").Pleaser} Pleaser */

const WHOLE = [ALTAR.dark, ALTAR.weakened];

/** What may be done to an altar: from which states, and what it leaves. */
export const DEEDS = Object.freeze(/** @type {const} */ ({
  bless: { from: [ALTAR.dark], to: ALTAR.weakened },
  dispel: { from: WHOLE, to: ALTAR.gone },
  smash: { from: WHOLE, to: ALTAR.smashed },
  cleanse: { from: [ALTAR.smashed], to: ALTAR.gone },
}));
/** @typedef {keyof typeof DEEDS} Deed */

/**
 * Whether an act can be done to an altar as it stands.
 * @param {string} state
 * @param {Deed} deed
 */
export const mayDo = (state, deed) => /** @type {readonly string[]} */ (DEEDS[deed].from).includes(state);

/** @param {Altar[]} list */
export const altarsIn = (list) => list.filter(({ pool }) => !pool);
/** How many altars nobody has broken yet; a weakened one is still whole. */
export const standing = (/** @type {Altar[]} */ list) => altarsIn(list).filter(({ state }) => /** @type {string[]} */ (WHOLE).includes(state)).length;

/**
 * What pleases a pool, summed.
 * @param {Pleaser[]} pleasers
 * @param {Set<string>} picked
 */
export const pleasure = (pleasers, picked) => pleasers.filter(({ id }) => picked.has(id)).reduce((sum, { bonus }) => sum + bonus, 0);

/**
 * Whether a pool is quiet at a time.
 * @param {Pick<Altar, "until">} pool
 * @param {number} now
 */
export const isQuiet = ({ until }, now) => until !== null && until > now;
