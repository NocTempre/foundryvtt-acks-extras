/* global ChatMessage */
/**
 * The whispered card every market act ends in: a trade, an import, a venture.
 * It goes to the Judges and to the other owners of the actor the act was done
 * for, spoken as that actor.
 */
import { judgesAndOwners } from "../../lib/util.mjs";

/**
 * Whisper `html` as a market receipt to the GM and the owners of `actor` (a
 * location, where the act has no actor, reaches the Judges and its owners).
 * @param {Document} actor the document the act was done for and speaks it
 * @param {string} html the card's body
 */
export async function postCard(actor, html) {
  await ChatMessage.create({
    content: `<div class="acks-extras-markets-receipt">${html}</div>`,
    whisper: judgesAndOwners(actor),
    speaker: ChatMessage.getSpeaker({ actor }),
  });
}
