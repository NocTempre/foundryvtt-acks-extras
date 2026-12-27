// @ts-check
/**
 * The experience a party earns for the treasure in its pot (RR ch. 6,
 * Experience from Treasure): the imported rate over every lot's worth, leaving
 * out what is worth too little for its weight. The pot stays open after its
 * experience is dealt, so the party's record keeps the worth already paid for
 * and only what was found since counts. Foundry-free.
 */
import { roundHalfEven } from "../lib/hp-logic.mjs";
import { STONE } from "../lib/item-model.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { chosenPot, gpToCp, lotCp } from "./rewards-view.mjs";

/** @typedef {{name: string, cp: number, stones: number}} Recovered one lot: its worth in copper and its weight, both for the whole lot */
/** @typedef {{rate: number | null, leastSpPerStone: number | null}} TreasureRates */
/** @typedef {{potId: string, cp: number, paidCp: number, waiting: number, light: string[], xp: number}} TreasureXp `cp` the worth that counts, `waiting` how many further pots are not dealt, `light` the lots left out */

/** @typedef {{cardId: string, name: string, coin: {count: number, cpEach: number} | null, worth?: {cp: number | null}, weight6?: number, claimedBy: object | null, holderId?: string | null}} FoundLot */
/** @typedef {{potId: string, partyId: string, lots: FoundLot[]}} FoundPot */

/** Copper in a gold piece, and in a silver one. */
const CP = Object.freeze({ gp: 100, sp: 10 });

/** The page the rate and the least worth are printed on. */
export const TREASURE_XP_CITE = "RR p. 310";

/**
 * The imported `treasureXp` record as the figures here read it.
 * @param {unknown} table
 * @returns {TreasureRates}
 */
export function treasureRates(table) {
  const { rate, leastSpPerStone } = isRecord(table) ? table : {};
  return { rate: typeof rate === "number" ? rate : null, leastSpPerStone: typeof leastSpPerStone === "number" ? leastSpPerStone : null };
}

/**
 * The lots of the pot the window has open, at the worths typed over them: every
 * lot with a worth, whoever took it, but one held by somebody outside the party.
 * @param {unknown} finds the pots the `treasure-finds` service answers
 * @param {string} formationId
 * @param {{potId?: string, worths?: Record<string, string>}} draft
 * @returns {{potId: string, lots: Recovered[], others: string[]} | null} `others` are the party's further pots
 */
export function recoveredFrom(finds, formationId, draft) {
  const pots = /** @type {FoundPot[]} */ (finds ?? []).filter((held) => held.partyId === formationId);
  const pot = chosenPot(pots, draft);
  if (!pot) return null;
  const lots = pot.lots.filter((lot) => !lot.claimedBy || typeof lot.holderId === "string").map(({ cardId, name, coin, worth, weight6 = 0 }) => {
    const own = /** @type {number | null} */ (gpToCp(draft.worths?.[cardId])) ?? worth?.cp;
    return { name, cp: /** @type {number} */ (lotCp({ worthCp: coin ? null : own, coin })), stones: weight6 / STONE };
  });
  return { potId: pot.potId, lots: lots.filter((lot) => lot.cp > 0), others: pots.filter((one) => one !== pot && one.lots.length > 0).map(({ potId }) => potId) };
}

/**
 * What a pot's lots come to, or null where there is no pot or no imported rate.
 * @param {{potId: string, lots: Recovered[], others?: string[]} | null | undefined} found
 * @param {Record<string, number> | undefined} paid the worth already paid for, by pot
 * @param {TreasureRates} rates
 * @returns {TreasureXp | null}
 */
export function treasureXp(found, paid, { rate, leastSpPerStone }) {
  if (!found || rate === null) return null;
  const tooLight = (/** @type {Recovered} */ { cp, stones }) => leastSpPerStone !== null && stones > 0 && cp / stones < leastSpPerStone * CP.sp;
  const cp = found.lots.filter((lot) => !tooLight(lot)).reduce((sum, lot) => sum + lot.cp, 0);
  const paidCp = paid?.[found.potId] ?? 0;
  return { potId: found.potId, cp, paidCp, waiting: (found.others ?? []).filter((id) => !paid?.[id]).length, light: found.lots.filter(tooLight).map(({ name }) => name), xp: roundHalfEven((Math.max(0, cp - paidCp) / CP.gp) * rate) };
}
