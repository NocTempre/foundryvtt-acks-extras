// @ts-check
/* global foundry */
/**
 * The edits behind a place's "Offered here" page: a kind switched off or
 * given its own number, a kind found only there, and a class's rarity. Each
 * works out the place's update from the market's lists as they stand, or null
 * where nothing changes (`market-lists.mjs`). An entry back at what the tables
 * say is dropped.
 */
import { RARITY_TIERS } from "../config.mjs";

/** @typedef {import("../rules/offers.mjs").Offer} Offer */
/** @typedef {{toObject?: () => object} & {classKey: string, rarity: string, uuid?: string}} RarityRow */
/** @typedef {{system: {market: {offers?: (Offer & {toObject?: () => Offer})[], rarityOverrides?: RarityRow[], blockedClasses?: string[], hiddenClasses?: string[]}}}} Market */

/** @returns {Offer} */
const blank = () => ({ id: foundry.utils.randomID(), key: "", kind: "", uuid: "", name: "", off: false, number: "", wage: null, hidden: false });
/** The fields a page may set on an entry. */
const FIELDS = new Set(["off", "number", "wage", "hidden", "uuid", "name"]);

/** @returns {Offer[]} */
const offersOf = (/** @type {Market} */ { system }) => [...(system.market.offers ?? [])].map((row) => row.toObject?.() ?? { ...row });
const offersNow = (/** @type {Offer[]} */ offers) => ({ "system.market.offers": offers });
const same = (/** @type {string} */ a, /** @type {string} */ b) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const OFFER_EDITS = {
  /**
   * Change one entry: a kind of the tables by its `key`, one found only here by its `id`.
   * @param {Market} place
   * @param {{key?: string, id?: string, change: Partial<Offer>}} args
   */
  setOffer(place, { key = "", id = "", change }) {
    const rows = offersOf(place);
    const at = rows.findIndex((row) => (id ? row.id === id : row.key === key));
    if (at === -1 && !key) return null;
    const next = { ...(rows[at] ?? { ...blank(), key }), ...Object.fromEntries(Object.entries(change).filter(([name]) => FIELDS.has(name))) };
    const departs = !next.key || next.off || next.number !== "";
    const rest = rows.filter((_row, index) => index !== at);
    const kept = at === -1 ? [...rows, next] : rows.with(at, next);
    return offersNow(departs ? kept : rest);
  },

  /**
   * Add a kind found only here.
   * @param {Market} place
   * @param {{kind: string, uuid: string, name: string}} args
   */
  addOffer(place, { kind, uuid, name }) {
    const rows = offersOf(place);
    if (rows.some((row) => !row.key && row.uuid === uuid)) return null;
    return offersNow([...rows, { ...blank(), kind, uuid, name }]);
  },

  /**
   * Take a kind found only here off the market.
   * @param {Market} place
   * @param {{id: string}} args
   */
  dropOffer: (place, { id }) => offersNow(offersOf(place).filter((row) => row.key || row.id !== id)),

  /**
   * How rare a class is here: "" for the tables' own, "off" where it is never found.
   * @param {Market} place
   * @param {{classKey: string, rarity?: string, hidden?: boolean, uuid?: string}} args
   */
  setClass(place, { classKey, rarity, hidden, uuid = "" }) {
    const { rarityOverrides = [], blockedClasses = [], hiddenClasses = [] } = place.system.market;
    if (!classKey.trim()) return null;
    /** @type {Record<string, unknown>} */
    const update = {};
    const less = (/** @type {string[]} */ list) => [...list].filter((name) => !same(name, classKey));
    const withIt = (/** @type {string[]} */ list, /** @type {boolean} */ on) => (on ? [...less(list), classKey] : less(list));
    if (rarity !== undefined) {
      const rest = [...rarityOverrides].map((row) => /** @type {RarityRow} */ (row.toObject?.() ?? row)).filter((row) => !same(row.classKey, classKey));
      update["system.market.rarityOverrides"] = RARITY_TIERS.includes(rarity) ? [...rest, { id: foundry.utils.randomID(), classKey, rarity, uuid }] : rest;
      update["system.market.blockedClasses"] = withIt(blockedClasses, rarity === "off");
    }
    if (hidden !== undefined || rarity === "") update["system.market.hiddenClasses"] = withIt(hiddenClasses, hidden === true && rarity !== "");
    return update;
  },
};
