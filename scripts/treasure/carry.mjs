// @ts-check
/* global game */
/**
 * What one body carries (the `treasure-finds` contract's `carry`): hoards of a
 * letter, or a share of one, and a number of magic items of each rarity, dealt
 * as a pot deals them and put straight on the body's sheet.
 */
import { POOL } from "./constants.mjs";
import { magicRollerFor } from "./deal.mjs";
import { dealHoard } from "./hoard.mjs";
import { deliverTruth } from "./pot.mjs";

/** @typedef {import("./pot-logic.mjs").Truth} Truth */
/** @typedef {{pool: string, tableRef: string, label: string}} Placeholder */
/** @typedef {{ok: boolean, goods: string[], magic: string[], unrolled: number}} Carried What landed, by name; `ok` false where a hoard's table is missing, `unrolled` the magic items the tables could not give. */

/**
 * The part of a hoard a share of it comes to: every coin lot cut down, and the
 * first of each other pool's things, counts rounded down.
 * @param {Truth[]} truths
 * @param {number} share one or more for the whole hoard
 * @returns {Truth[]}
 */
function shareTruths(truths, share) {
  if (share >= 1) return truths;
  const pools = Map.groupBy(truths.filter(({ coin }) => !coin), ({ pool }) => pool);
  const kept = new Set([...pools.values()].flatMap((same) => same.slice(0, Math.floor(same.length * share))));
  return truths.flatMap((truth) => {
    if (!truth.coin) return kept.has(truth) ? [truth] : [];
    const count = Math.floor(truth.coin.count * share);
    return count > 0 ? [{ ...truth, coin: { ...truth.coin, count } }] : [];
  });
}

/** A lot as a line names it. */
const said = (/** @type {Truth} */ { coin, label }) => (coin ? `${coin.count} ${coin.name}` : label);

/**
 * Put `times` hoards of a letter on an actor, a fraction being that share of
 * one and none with magic of its own, and `magic[rarity]` items. Judge-only.
 * @param {{actorUuid: string, letter: string, times: number, magic: Record<string, number>}} load
 * @returns {Promise<Carried>}
 */
export async function carryTreasure({ actorUuid, letter, times, magic }) {
  if (!game.user.isGM) return { ok: false, goods: [], magic: [], unrolled: 0 };
  /** @type {Truth[]} */
  const goods = [];
  let ok = true;
  for (let owed = letter ? times : 0; owed > 0; owed -= 1) {
    const hoard = await dealHoard({ letter, toggles: { noMagic: true } });
    ok &&= hoard.errors.length === 0;
    goods.push(...shareTruths(/** @type {Truth[]} */ (hoard.truths), owed));
  }
  /** @type {Placeholder[]} */
  const wanted = Object.entries(magic).flatMap(([rarity, count]) => Array.from({ length: count }, () => ({ pool: POOL.magic, tableRef: rarity, label: "" })));
  const { truths } = await magicRollerFor({ pot: null, style: "heroic" })({ letter, truths: wanted });
  const items = /** @type {Truth[]} */ (truths.filter((truth) => !("tableRef" in truth)));
  for (const truth of [...goods, ...items]) await deliverTruth(truth, actorUuid);
  return { ok, goods: goods.map(said), magic: items.map(said), unrolled: truths.length - items.length };
}
