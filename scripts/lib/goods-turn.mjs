/**
 * The one queue every write of goods and coin on this client waits in.
 *
 * Coin and stack writes are absolute quantities planned from the rows as they
 * stand, so two that overlap on one document each plan from the same rows and
 * the second overwrites the first: coin is lost or made twice. The documents a
 * payment writes are known only after it plans (the pay order, a vault, a
 * place's stores, the change from the payee's stores, a till's mint), so the
 * queue is one per client and not one per actor, and a payment that writes two
 * documents needs no ordering between them. Each entry reads the documents
 * when its turn comes, so a plan made inside a turn sees every write before it.
 *
 * A turn never awaits a socket, a dialog or another queue, and never enters
 * the queue again: the entry points name where it is taken (`landGoods`, a
 * transfer, `consolidateMoney`, `creditCoin`, a payment's write), and
 * everything they call inside is the unqueued half (`landInTurn`). Another
 * client's write is not covered, so a payment is relayed to the one active
 * GM's seat (`money.mjs`). Module-internal: not on the lib api.
 */
import { planStackMerge } from "./storage-logic.mjs";

/** The tail of the queue on this client. */
let tail = Promise.resolve();

/**
 * Run `run` after every write this client already has in flight. A read that
 * decides a write belongs inside `run`. A write that throws leaves the queue
 * running for the next.
 * @param {() => Promise<*>} run
 * @returns {Promise<*>} what `run` answered
 */
export function inGoodsTurn(run) {
  const turn = tail.then(run);
  tail = turn.then(() => {}, () => {});
  return turn;
}

/**
 * Land goods on an actor from inside a turn: each stackable folds into the
 * identical stack already there and the rest are created (`planStackMerge`).
 * Creates go before updates; either order lands the same rows. Only a caller
 * that already holds a turn calls this; every other caller goes through
 * `storage.landGoods`.
 *
 * @param {Actor} actor
 * @param {object[]} arrivals plain item data
 * @param {{byOwner?: boolean, coinInto?: string|null, keepId?: boolean}} [opts]
 *   `byOwner` where the actor keeps goods for owners; `coinInto` the container
 *   arriving coin is put inside; `keepId` where the arrivals carry ids that
 *   other arrivals point at
 * @returns {Promise<{created: Item[], updated: Item[]}>}
 */
export async function landInTurn(actor, arrivals, { byOwner = false, coinInto = null, keepId = false } = {}) {
  const plan = planStackMerge(arrivals, actor.items.map((i) => i.toObject()), { byOwner, coinInto });
  const created = plan.creates.length ? ((await actor.createEmbeddedDocuments("Item", plan.creates, keepId ? { keepId: true } : {})) ?? []) : [];
  const updated = plan.targetUpdates.length ? ((await actor.updateEmbeddedDocuments("Item", plan.targetUpdates)) ?? []) : [];
  return { created, updated };
}
