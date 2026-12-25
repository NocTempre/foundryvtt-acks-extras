// @ts-check
/**
 * The printed figures of the `mercantile` document that ride on a trader's own
 * standing: demand's extremes, a steady trade route and carriage. As in
 * `printed.mjs`, a figure not imported is null and never a default.
 */
import { numOrNull } from "../../lib/util.mjs";
import { findRow, optTable } from "../../lib/tables.mjs";

/**
 * The named figures of one prose table, or null where the table or any of them is unread.
 * @template {string} K
 * @param {string} tableId
 * @param {readonly K[]} names
 * @returns {Record<K, number> | null}
 */
function figures(tableId, names) {
  /** @type {unknown} */
  const read = optTable("mercantile", tableId);
  const table = /** @type {Record<string, unknown> | null} */ (read);
  const found = names.map((name) => /** @type {[K, number | null]} */ ([name, numOrNull(table?.[name])]));
  return found.some(([, value]) => value === null) ? null : /** @type {Record<K, number>} */ (Object.fromEntries(found));
}

/**
 * The demand a good must reach where a market offers it only at an extreme (RR
 * p. 374): sold from `sellFrom` up, bought from `buyTo` down. The two stand
 * either side of none, so a page whose minus sign is lost still reads right.
 * @returns {{sellFrom: number, buyTo: number} | null}
 */
export function scarceDemand() {
  const edge = figures("scarceDemandProse", ["sellFrom", "buyTo"]);
  return edge && { sellFrom: Math.abs(edge.sellFrom), buyTo: -Math.abs(edge.buyTo) };
}

/**
 * What a steady trade route adds to impact, as a share of the class level, and what an impact past the maximum gives up (RR p. 41).
 * @returns {{levelShare: number, overCap: number} | null}
 */
export const steadyRouteWorth = () => figures("steadyRouteProse", ["levelShare", "overCap"]);

const ROUTE_LEVELS = /** @type {const} */ (["level1", "level2", "level3"]);

/**
 * The class levels a venturer wins each steady trade route at (RR pp. 41-43), or null while unread.
 * @returns {number[] | null}
 */
export function steadyRouteLevels() {
  const read = figures("steadyRouteLevels", ROUTE_LEVELS);
  return read && ROUTE_LEVELS.map((key) => read[key]);
}

/**
 * The price steps a steady trade route moves in its holder's favour (RR p. 375).
 * @returns {number | null}
 */
export const routePriceSteps = () => figures("routePriceProse", ["priceSteps"])?.priceSteps ?? null;

/**
 * How a venture's profit is counted between who owns its assets and who ran it (RR p. 424), as percentages.
 * @returns {{ownersPct: number, operatorsPct: number} | null}
 */
export const profitSplit = () => figures("ventureProfitProse", ["ownersPct", "operatorsPct"]);

/**
 * The month's income past which a character of this level earns experience (RR p. 423), null where the table states none.
 * @param {number} level
 * @returns {number | null}
 */
export function xpThreshold(level) {
  /** @type {unknown} */
  const read = optTable("mercantile", "monthlyXpThreshold");
  const row = /** @type {{rows?: Array<{level: number, gp: number}>} | null} */ (read)?.rows?.find((held) => held.level === level);
  return numOrNull(row?.gp);
}

/** What a trip's plan does to impact (RR p. 379). */
export const carriageImpact = () => figures("carriageImpactProse", ["largeClass", "largeMarket", "smallClass", "smallMarket", "inRange", "unknown", "easyWays", "hardHex", "riverNotSea", "roadNotRiver", "roadNotSea", "soonDays", "lateDays", "offDay", "recent", "recentDays"]);

/**
 * The least a guildhouse is worth to draw followers, with the dice for how many come and for the weeks they take (RR p. 43).
 * @returns {{leastGp: number, followers: string, weeks: string} | null}
 */
export function guildFollowers() {
  const least = figures("guildhouseProse", ["leastGp"]);
  /** @type {unknown} */
  const read = optTable("mercantile", "guildhouseProse");
  const { followers, weeks } = /** @type {{followers?: string, weeks?: string}} */ (read ?? {});
  return least && followers && weeks ? { ...least, followers, weeks } : null;
}

/** What a monopoly brings in a month for each urban family, in gold pieces (RR p. 43), or null. */
export const monopolyRate = () => figures("monopolyProse", ["familyGp"])?.familyGp ?? null;

/** The dice for how many rumors a day of asking turns up (RR p. 41), or "" where unread. */
export function rumorDice() {
  /** @type {unknown} */
  const read = optTable("mercantile", "rumorProse");
  return /** @type {{dice?: string} | null} */ (read)?.dice ?? "";
}

/** The rates of carriage, the share paid on loading, how long a refusal bars and what a passenger weighs (RR p. 380). */
export const carriageTerms = () => figures("carriageTermsProse", ["upFront", "barMonths", "rateCut", "scepticDrop", "stoneCp", "roadMiles", "riverMiles", "seaMiles", "passengerGp", "passengerStone"]);

/** The monthly wage a bribe to shippers and travellers is priced by (RR p. 379). */
export const contractBribeWage = () => figures("carriageContractProse", ["bribeWage"])?.bribeWage ?? null;

/**
 * The charter check's dice and mark, and what feeding a passenger takes (RR p. 381).
 * @returns {{die: string, target: number, distanceDie: string, distanceMiles: number} | null}
 */
export function charterCheck() {
  const marks = figures("carriageCharterProse", ["target", "distanceMiles"]);
  /** @type {unknown} */
  const read = optTable("mercantile", "carriageCharterProse");
  const { die, distanceDie } = /** @type {{die?: string, distanceDie?: string}} */ (read ?? {});
  return marks && die && distanceDie ? { ...marks, die, distanceDie } : null;
}

/** How many times its fee a charter pays that also pays for the way back (RR p. 381), or null. */
export const charterBackTimes = () => figures("carriageCharterProse", ["backTimes"])?.backTimes ?? null;

/** A passenger's food for a day: its coppers and its stone (RR p. 381). */
export const passengerRations = () => figures("carriageCharterProse", ["rationCp", "rationStone"]);

/**
 * How fast a warehouse loads, what its workers charge, what waiting outside multiplies both by (RR p. 377), and the hours of a day's work (RR p. 375).
 * @returns {{stonesPerHour: number, stonesPerGp: number, outsideTimes: number, hoursPerDay: number} | null}
 */
export function cargoHandling() {
  const load = figures("cargoHandlingProse", ["stonesPerHour", "stonesPerGp", "outsideTimes"]);
  const day = figures("priceDriftProse", ["hoursPerDay"]);
  return load && day ? { ...load, ...day } : null;
}

/** The dice for the percent of its value goods lose with nobody watching them handled (RR p. 377), or "" where unread. */
export function unwatchedLoss() {
  /** @type {unknown} */
  const read = optTable("mercantile", "unwatchedLossProse");
  return /** @type {{lossDice?: string} | null} */ (read)?.lossDice ?? "";
}

/** How many passengers board in a turn (RR p. 382), or null. */
export const boardingHeads = () => figures("boardingProse", ["headsPerTurn"])?.headsPerTurn ?? null;

/** A warehouse's rent in coppers a stone each month, and the stone of space a market has for each urban family (RR p. 377). */
export const warehouseTerms = () => figures("warehouseProse", ["rentCp", "perFamily"]);

/** The months rented space is held before it adds to impact (RR p. 371), or null. */
export const warehouseHeldMonths = () => figures("warehouseImpactProse", ["heldMonths"])?.heldMonths ?? null;

/** The percent chances that a good's price turns with each day it is traded, and that every price is rolled again with each week (RR p. 375). */
export const priceDrift = () => figures("priceDriftProse", ["wornPct", "wornSteps", "resetPct"]);

/** The figure each market class prints, and the families it is counted by. */
const CEILINGS = /** @type {const} */ (["class1Gp", "class2Gp", "class3Gp", "class4Gp", "class5Gp", "class6Gp", "perFamilies"]);

/** The monthly interest on a loan, open or pledged, and what a market can lend in a month (RR p. 42). */
export const capitalTerms = () => figures("capitalProse", ["openPct", "pledgedPct", ...CEILINGS]);

/** What a day arranges, how many a character may hold, what each investment past the limit costs its fortunes, and what a market takes in a month (RR p. 383). */
export const investmentTerms = () => figures("investmentProse", ["dayGp", "freeCount", "overPenalty", ...CEILINGS]);

/** The five levels of risk, as the page names them, with the percent each returns in a month (RR p. 383); empty where unread. */
export function riskLevels() {
  const rates = figures("investmentProse", ["rate1Pct", "rate2Pct", "rate3Pct", "rate4Pct", "rate5Pct"]);
  /** @type {unknown} */
  const read = optTable("mercantile", "investmentProse");
  const names = /** @type {Record<string, string | undefined>} */ (read ?? {});
  return rates ? Object.values(rates).map((ratePct, at) => ({ risk: at + 1, ratePct, label: names[`risk${at + 1}`] ?? String(at + 1) })) : [];
}

/**
 * How long an investment of a risk takes to cash in, as a number of months or a die formula, or null where unread (RR p. 384).
 * @param {number} risk
 * @returns {string | null}
 */
export function cashInMonths(risk) {
  if (risk === 1) return "0";
  /** @type {unknown} */
  const read = optTable("mercantile", "liquidationProse");
  const table = /** @type {Record<string, string | number | undefined>} */ (read ?? {});
  const months = table[`months${risk}`];
  const more = table[`months${risk}More`];
  return months === undefined ? null : [months, more].filter((part) => part !== undefined).join(" + ");
}

/**
 * The imported Market Characteristics row for a class, or null.
 * @param {number | string | null | undefined} marketClass
 * @returns {Record<string, string> | null}
 */
export function characteristicsFor(marketClass) {
  /** @type {unknown} */
  const read = optTable("mercantile", "marketCharacteristics");
  const { rows = [] } = /** @type {{rows?: Array<Record<string, string>>}} */ (read ?? {});
  return marketClass === null || marketClass === undefined ? null : /** @type {Record<string, string> | null} */ (/** @type {unknown} */ (findRow(rows, (row) => Number(row["marketClass"]) === Number(marketClass)) ?? null));
}
