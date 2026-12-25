// @ts-check
/**
 * What one market offers where it departs from the tables: a henchman level, a
 * troop or a specialist switched off or given its own number (`market.offers`),
 * a kind found only there, and a class's own rarity or absence. An entry the
 * Judge hides reads to the players as the tables have it. Pure module.
 */
import { classBlocked, classRarity, overrideRarity } from "./availability.mjs";

/** @typedef {{id: string, key: string, kind: string, uuid: string, name: string, off: boolean, number: string, wage: number | null, hidden: boolean}} Offer */
/** @typedef {{offers?: Offer[], rarityOverrides?: {classKey: string, rarity: string}[], blockedClasses?: string[], hiddenClasses?: string[], classRarityTableId?: string, desertRealm?: boolean}} OfferMarket */

/** The segment of a kind found only in one market. */
export const localSegment = (/** @type {string} */ id) => `local:${id}`;

/** @type {Offer} */
const PLAIN = Object.freeze({ id: "", key: "", kind: "", uuid: "", name: "", off: false, number: "", wage: null, hidden: false });

/**
 * A market's word on one segment; the tables' own where it has none.
 * @param {OfferMarket | null | undefined} market
 * @param {string} segment
 * @returns {Offer}
 */
export const offerOf = (market, segment) => (market?.offers ?? []).find((row) => (row.key || localSegment(row.id)) === segment) ?? PLAIN;

/**
 * The kinds found only in this market, of one sort.
 * @param {OfferMarket | null | undefined} market
 * @param {string} [kind] "mercenary" or "specialist"; every one without
 */
export const localOffers = (market, kind = "") => (market?.offers ?? []).filter((row) => !row.key && (!kind || row.kind === kind));

/**
 * A class in one market: the tables' rarity (`book`), the one its search uses (`rarity`) and the one a viewer is shown (`seen`).
 * `off` says no search finds it, `seenOff` whether a viewer is told so.
 * @param {OfferMarket | null | undefined} market
 * @param {string} classKey
 * @param {boolean} [judge]
 * @returns {{book: string | null, rarity: string | null, off: boolean, hidden: boolean, changed: boolean, seen: string | null, seenOff: boolean}}
 */
export function classOffer(market, classKey, judge = false) {
  const { classRarityTableId = "", rarityOverrides, blockedClasses, hiddenClasses } = market ?? {};
  const book = classRarity(classKey, classRarityTableId === "" ? "default" : classRarityTableId);
  const own = overrideRarity(rarityOverrides, classKey);
  const off = classBlocked(blockedClasses, classKey);
  const hidden = classBlocked(hiddenClasses, classKey);
  const open = judge || !hidden;
  return { book, rarity: own ?? book, off, hidden, changed: off || (own !== null && own !== book), seen: open ? (own ?? book) : book, seenOff: open && off };
}
