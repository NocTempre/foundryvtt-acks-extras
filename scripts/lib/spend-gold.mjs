// @ts-check
/**
 * Coin a character spends, with its line to the Judge.
 */
import { postToJudges } from "./roll-audience.mjs";
import { gpText } from "./figure-text.mjs";
import { acksExtras } from "../namespace.mjs";
import { notifyGuidance } from "./notify.mjs";

/**
 * Spend gp from an actor's coin. With `to` (an actor or a location) the coins
 * move there through the lib's location-gated transfer; without one the payee
 * is off-stage and the coin leaves the world through the lib's sink. Both
 * plan the spend the same way. Returns false (and warns) when funds are
 * insufficient or the transfer is refused.
 * @param {Actor} actor
 * @param {number} gp
 * @param {string} reason - for the chat receipt and any refusal warning
 * @param {object} [opts]
 * @param {boolean} [opts.chat=true] - post a receipt to chat
 * @param {Actor}  [opts.to]   - the payee (actor or location); coin lands there
 * @param {Actor}  [opts.at]   - the place whose exchange terms govern change
 * @param {boolean} [opts.gate=true] - apply the reach gate
 * @param {"all"|"hand"|Actor|Scene|null} [opts.within] - how far the payment
 *   reaches into coin kept away from the actor (the lib's `transferCoin`)
 * @param {boolean} [opts.judge=false] - the Judge declares the payment (the
 *   lib's `judgeDeclares`): a reach refusal does not stop it
 */
export async function spendGold(actor, gp, reason, { chat = true, to = /** @type {*} */ (null), at = /** @type {*} */ (null), gate = true, within = null, judge = false } = {}) {
  const money = /** @type {*} */ (acksExtras).lib.money;
  if (to) {
    const r = await money.transferCoin({ from: actor, to, at, gp, reason, gate, within, judge });
    if (!r.ok) return false;
  } else {
    // The sink reports a short purse and leaves the telling to its caller.
    const r = await money.sinkCoin(actor, gp, { within });
    if (!r.ok) {
      notifyGuidance("warn",
        game.i18n.format("ACKS-HENCHMEN.gold.insufficient", { name: actor.name, gp: gpText(gp), reason }),
      );
      return false;
    }
  }
  if (chat) {
    void postToJudges({
      content: game.i18n.format("ACKS-HENCHMEN.gold.spent", { name: actor.name, gp: gpText(gp), reason }),
      speaker: ChatMessage.getSpeaker({ actor: /** @type {*} */ (actor) }),
    });
  }
  return true;
}
