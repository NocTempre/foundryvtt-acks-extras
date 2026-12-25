// @ts-check
/**
 * Carrying passengers and cargo between markets (RR pp. 378-382), the pure
 * half: what a trip's plan does to impact, what the class then offers, and
 * the carrier's fee. Every printed figure is passed in.
 */

import { MARKET_CLASS_COUNT } from "../merchandise-keys.mjs";

/**
 * @typedef {import("./steady-route.mjs").Standing} Standing
 * @typedef {{destClass: number | null, inRange: boolean, unknown: boolean, easyWays: boolean, hardHexes: number, riverNotSea: boolean, roadNotRiver: boolean, roadNotSea: boolean, daysAway: number, recent: boolean, adjust: number}} Plan
 * @typedef {{largeClass: number, largeMarket: number, smallClass: number, smallMarket: number, inRange: number, unknown: number, easyWays: number, hardHex: number, riverNotSea: number, roadNotRiver: number, roadNotSea: number, soonDays: number, lateDays: number, offDay: number, recent: number, recentDays: number}} ImpactFigures
 * @typedef {{road: number, river: number, sea: number}} Miles
 * @typedef {{stoneCp: number, roadMiles: number, riverMiles: number, seaMiles: number, passengerGp: number}} Rates
 */

/** What a contract of carriage comes to, worst first, as its table's bands are read. */
export const CONTRACT_RESULTS = Object.freeze(["jeering", "sceptical", "assurances", "cautious", "enthusiastic"]);

/**
 * Each thing in the plan that moves the carrier's impact, and by how much.
 * @param {Plan} plan
 * @param {ImpactFigures} figures
 * @returns {{key: string, value: number}[]}
 */
export function planParts(plan, figures) {
  const { destClass, daysAway } = plan;
  const early = Math.max(0, figures.soonDays - daysAway);
  const late = Math.max(0, daysAway - figures.lateDays);
  const flags = /** @type {const} */ (["inRange", "unknown", "easyWays", "riverNotSea", "roadNotRiver", "roadNotSea", "recent"]);
  const parts = [
    { key: "largeMarket", value: destClass !== null && destClass <= figures.largeClass ? figures.largeMarket : 0 },
    { key: "smallMarket", value: destClass !== null && destClass >= figures.smallClass ? figures.smallMarket : 0 },
    ...flags.map((key) => ({ key, value: plan[key] ? figures[key] : 0 })),
    { key: "hardHex", value: figures.hardHex * plan.hardHexes },
    { key: "offDay", value: figures.offDay * (early + late) },
    { key: "adjust", value: plan.adjust },
  ];
  return parts.filter(({ value }) => value !== 0);
}

/**
 * The class and impact a trip is solicited at: never past the maximum, and
 * under 1 read again a class smaller (RR p. 379). The smallest market always counts as 1.
 * @param {Standing} at the venture's own standing
 * @param {{shift: number, cap: number, impactAt: (cls: number) => number}} o `impactAt` is the impact the cargo earns in a class
 * @returns {Standing}
 */
export function tripStanding({ cls, imp }, { shift, cap, impactAt }) {
  if (imp + shift >= 1) return { cls, imp: Math.min(cap, imp + shift) };
  return cls >= MARKET_CLASS_COUNT ? { cls: MARKET_CLASS_COUNT, imp: 1 } : tripStanding({ cls: cls + 1, imp: impactAt(cls + 1) }, { shift, cap, impactAt });
}

/**
 * The standing a reluctant market deals at: both figures worse by the printed step.
 * @param {Standing} at
 * @param {number} drop
 * @returns {Standing}
 */
export const scepticStanding = ({ cls, imp }, drop) => ({ cls: Math.min(MARKET_CLASS_COUNT, cls + drop), imp: Math.max(1, imp - drop) });

/**
 * The carrier's fee, in coppers, for a trip's miles by each way.
 * @param {{kind: string, amount: number, miles: Miles, cutPct?: number}} load stones for shippers, heads for travellers
 * @param {Rates} rates
 * @returns {number}
 */
export function fareCp({ kind, amount, miles, cutPct = 0 }, rates) {
  const legs = miles.road / rates.roadMiles + miles.river / rates.riverMiles + miles.sea / rates.seaMiles;
  const each = kind === "travellers" ? rates.passengerGp * 100 : rates.stoneCp;
  return Math.round(legs * each * amount * (1 - cutPct / 100));
}

/**
 * Where an answer leaves an offer. Reluctant shippers and travellers still come, fewer and cheaper.
 * @param {string} result a `CONTRACT_RESULTS` key
 * @returns {"refused" | "agreed" | "asked" | "proof"}
 */
export function offerStateOf(result) {
  if (result === "jeering") return "refused";
  if (result === "assurances") return "asked";
  return result === "cautious" ? "proof" : "agreed";
}
