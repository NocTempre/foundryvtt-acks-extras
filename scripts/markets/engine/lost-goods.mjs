// @ts-check
/**
 * What goods handled with nobody watching them lose (RR p. 377): the Judge's
 * word on each such lot, taken out of the hold or out of the seller's price.
 */
import { LANG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { now } from "../../henchmen/time.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { inGoodsTurn } from "../../lib/goods-turn.mjs";
import { stackCountOf } from "../../lib/item-model.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { pressMoves } from "../../lib/market-queue.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { actorAt, makeLoc } from "../../lib/util.mjs";
import { planLoadDraw } from "../rules/arbitrage.mjs";
import { shareLost } from "../rules/handled-goods.mjs";
import { err, pressOf, TRADE } from "./caster-market.mjs";
import { visitsOf } from "./handled-goods.mjs";
import { keepCost, meanCostCp } from "./load-cost.mjs";
import { merchandiseFor } from "./merchandise.mjs";
import { postCard } from "./receipt.mjs";
import { loadDrawUpdates, loadStacks } from "./manifest.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

/**
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./caster-market.mjs").Person} Person
 * @typedef {import("./caster-market.mjs").Answer} Answer
 * @typedef {import("./caster-market.mjs").Request} Request
 * @typedef {import("../rules/handled-goods.mjs").Batch} Batch
 * @typedef {{uuid: string, updateEmbeddedDocuments: (kind: string, rows: object[]) => Promise<unknown>, deleteEmbeddedDocuments: (kind: string, ids: string[]) => Promise<unknown>}} Holder
 * @typedef {{id: string}} Load
 */

const LOSS_PREFIX = `${LANG}.loss`;
const loc = makeLoc(LOSS_PREFIX);
const CP_PER_GP = 100;
const esc = (/** @type {string} */ text) => foundry.utils.escapeHTML(text);

/** @type {(holder: Holder, category: string, ownerUuid: string) => Load[]} A trader's loads of one good, as the hold has them now. */
const loadsIn = (holder, category, ownerUuid) => {
  /** @type {unknown} */
  const found = loadStacks(holder, category, ownerUuid);
  return /** @type {Load[]} */ (found);
};

/** @type {(load: Load) => number} */
const stonesOf = (load) => stackCountOf(/** @type {never} */ (load)) ?? 0;

/**
 * Take stones of a load out of the hold it went into, no more than it still has. What is left bears the whole cost.
 * @param {Pick<Batch, "holdUuid" | "category" | "actorUuid">} lot
 * @param {number} stones
 * @returns {Promise<number>} what was taken
 */
export async function drawLost({ holdUuid, category, actorUuid }, stones) {
  const hold = /** @type {Holder | null} */ (/** @type {unknown} */ (await actorAt(holdUuid)));
  if (!hold) return 0;
  let taken = 0;
  await inGoodsTurn(async () => {
    const held = loadsIn(hold, category, actorUuid);
    const total = held.reduce((sum, load) => sum + stonesOf(load), 0);
    taken = Math.min(stones, total);
    const { updates, deletes } = /** @type {{updates: object[], deletes: string[]}} */ (planLoadDraw(held.map((load) => ({ id: load.id, qty: stonesOf(load) })), taken));
    const good = /** @type {unknown} */ (merchandiseFor(category));
    const costCp = good ? meanCostCp(held, good) * total : 0;
    /** @type {unknown} */
    const changes = loadDrawUpdates(held, updates);
    if (updates.length) await hold.updateEmbeddedDocuments("Item", /** @type {object[]} */ (changes));
    if (deletes.length) await hold.deleteEmbeddedDocuments("Item", deletes);
    if (good && total > taken) await keepCost(hold, loadsIn(hold, category, actorUuid), costCp / (total - taken));
  });
  return taken;
}

/**
 * Take a lot's loss: coin out of a sale's price, or stones out of a purchase's hold.
 * @param {Market} location
 * @param {Batch} lot
 * @param {{owner: Person | null, lost: {stones: number, cp: number}}} loss
 * @returns {Promise<number | null>} the stones gone, or null where the seller could not pay
 */
async function takeLoss(location, lot, { owner, lost }) {
  if (lot.kind === "sell" && lost.cp > 0) {
    const paid = owner && (await adapter.spendGold(/** @type {never} */ (owner), lost.cp / CP_PER_GP, loc("reason"), /** @type {never} */ ({ to: location, at: location, within: location, judge: true })));
    return paid ? 0 : null;
  }
  return lot.kind === "buy" && lost.stones > 0 ? drawLost(lot, lost.stones) : lost.stones;
}

/**
 * Settle what a lot nobody watched lost: stones out of the hold, or coin out of the seller's price. The Judge's word.
 * @param {MarketTurn<Request & {id: string, pct: number, rolled?: string}>} turn `rolled` the line that says what was rolled
 * @returns {Promise<Answer>}
 */
async function writeLoss({ location, request: { id, pct: asked, rolled = "", requestUserId = null }, save }) {
  const pct = Math.min(100, Math.max(0, asked));
  if (!judgeDeclares(requestUserId)) return err("notYours");
  const ventures = visitsOf(location);
  const visit = ventures.find(({ handled = [] }) => handled.some((lot) => lot.id === id));
  const lot = visit?.handled?.find((held) => held.id === id);
  if (!visit || !lot) return err("notPending");
  const owner = /** @type {Person | null} */ (await actorAt(lot.actorUuid));
  const lost = shareLost(lot, pct);
  if (pct > 0 && lot.kind === "buy") await pressMoves(location, "goods", lot.label);
  const stones = await takeLoss(location, lot, { owner, lost });
  if (stones === null) return err("insufficientGold");
  visit.handled = visit.handled?.filter((held) => held !== lot) ?? [];
  const row = { time: now(), type: "goodsLost", note: `${owner?.name ?? "?"}: ${pct}% of ${lot.label} lost while nobody watched it`, actorUuid: lot.actorUuid, gp: lot.kind === "sell" ? -lost.cp / CP_PER_GP : 0 };
  await save({ "system.market.goods.ventures": ventures }, pct > 0 ? [row] : []);
  if (pct <= 0) return { ok: true };
  const what = loc(`took.${lot.kind}`, { stones, gp: gpText(lost.cp / CP_PER_GP) });
  const gone = lost.stones - stones;
  await postCard(location, owner ?? location, [`<strong>${loc("lost", { label: esc(lot.label), pct })}</strong>`, rolled, what, gone > 0 ? loc("gone", { stones: gone, gp: gpText((lost.cp * gone) / lost.stones / CP_PER_GP) }) : ""].filter(Boolean).join("<br>"));
  return { ok: true };
}

defineActs({
  "marketsLoss.loss": { rules: TRADE, thrown: ["pct", "rolled"], run: writeLoss },
});

/** Ask for the Judge's word on a lot (`loss`) from any seat. */
export const performLoss = pressOf("marketsLoss");
