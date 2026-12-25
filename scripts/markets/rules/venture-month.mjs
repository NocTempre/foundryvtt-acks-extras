// @ts-check
/**
 * A trading venture's month (RR pp. 423-424): what its members' ledger rows come
 * to by kind, and how the profit is counted between them. Foundry-free; every
 * printed figure is passed in.
 */
import { toCopper, toGp } from "./pricing.mjs";

/**
 * @typedef {{time: number, type: string, gp: number, costGp: number | null, marketName: string}} Row
 * @typedef {{key: string, gp: number, count: number, markets: string[], unknown: number}} Line `unknown` counts sales whose cost nobody kept
 * @typedef {{uuid: string, ownsPct: number, weight: number}} Member `weight` is the operator's share, 0 for one who did not run it
 * @typedef {{ownersPct: number, operatorsPct: number}} Split
 */

/** The ledger rows that are a venture's own business, by the line each falls on. Investments, loans and a trader's shopping are not. */
const LINE_OF = Object.freeze(/** @type {Record<string, string>} */ ({
  ventureTrade: "sold", goodsLost: "cost", carriageTaken: "carriage", carriageDelivered: "carriage",
  ventureEntered: "tolls", ventureStay: "stay", ventureLeft: "stay", warehouse: "stay",
}));

const ORDER = Object.freeze(["sold", "cost", "carriage", "tolls", "stay"]);

/**
 * A month's rows as the lines of its account. Goods count against the month they are sold in, never the one they are bought in.
 * @param {Row[]} rows
 * @returns {Line[]} the lines with anything on them, in reading order
 */
export function monthLines(rows) {
  /** @type {Map<string, {cp: number, count: number, markets: Set<string>, unknown: number}>} */
  const lines = new Map();
  const add = (/** @type {string} */ key, /** @type {number} */ gp, /** @type {string} */ market, unknown = 0) => {
    const line = lines.get(key) ?? { cp: 0, count: 0, markets: new Set(), unknown: 0 };
    line.markets.add(market);
    lines.set(key, { cp: line.cp + toCopper(gp), count: line.count + 1, markets: line.markets, unknown: line.unknown + unknown });
  };
  for (const { type, gp, costGp, marketName } of rows) {
    const key = LINE_OF[type];
    const purchase = key === "sold" && gp <= 0;
    if (!key || gp === 0 || purchase) continue;
    add(key, gp, marketName);
    if (key === "sold") add("cost", -(costGp ?? 0), marketName, costGp === null ? 1 : 0);
  }
  return ORDER.flatMap((key) => {
    const line = lines.get(key);
    return line ? [{ key, gp: toGp(line.cp), count: line.count, markets: [...line.markets], unknown: line.unknown }] : [];
  });
}

/**
 * Each member's part of a profit: the owners' by what each owns, the operators' by their shares.
 * @param {number} profitGp
 * @param {Member[]} members
 * @param {Split | null} split null while the page is not imported
 * @returns {Map<string, number>} gp by member, to the copper; empty where there is no profit or no split
 */
export function profitShares(profitGp, members, split) {
  if (!split || profitGp <= 0) return new Map();
  const owned = members.reduce((sum, { ownsPct }) => sum + ownsPct, 0);
  const ran = members.reduce((sum, { weight }) => sum + weight, 0);
  const part = (/** @type {number} */ pct, /** @type {number} */ mine, /** @type {number} */ whole) => (whole > 0 ? (profitGp * pct * mine) / (100 * whole) : 0);
  return new Map(members.map(({ uuid, ownsPct, weight }) => [uuid, toGp(Math.round(100 * (part(split.ownersPct, ownsPct, owned) + part(split.operatorsPct, weight, ran))))]));
}

/**
 * The experience a share earns: what it has past the month's threshold.
 * @param {number | undefined} shareGp
 * @param {number | null} thresholdGp
 * @returns {number | null} null where either is not known
 */
export const shareExperience = (shareGp, thresholdGp) => (shareGp === undefined || thresholdGp === null ? null : Math.max(0, Math.floor(shareGp - thresholdGp)));
