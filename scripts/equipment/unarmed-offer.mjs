/* global game, ChatMessage */
/**
 * The offer forwarded to the Judge: when an owner keeps a die on a character
 * from the Unarmed Strike prompt, a whispered card tells the seats that may
 * modify world settings, and one press, on a seat that may write the rules
 * table (`mayKeepUnarmedDie`), writes the same die as the world's. Ignoring
 * the card changes nothing.
 *
 * The card is static: it carries the die the world held when it was posted
 * (`worldDie`, from the character's stored figure), and says from that whether
 * the press is offered, the die was saved or another is held (nothing is
 * changed). The press reads the table once more before it writes, and restamps
 * the card with what the world then holds. A seat that cannot write the world
 * sees that the Judge has been offered the die and no button.
 * The card's shape and wiring are the shared offer card's (`lib/die-offer.mjs`).
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ensure } from "../lib/tables.mjs";
import { bindOffer, drawOffer, judgeSeats, offerMarkup, offerParts, postOffer, registerOfferCard } from "../lib/die-offer.mjs";
import { unarmedStrikeDie, PRINTED_FIGURE_TABLES } from "./attack-mods.mjs";
import { unarmedDieTableFigure } from "./gear-rules-figure.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { keepUnarmedDie, mayKeepUnarmedDie } from "./unarmed-keep.mjs";

const loc = makeLoc(LANG);

/** The flag on the card that holds what was offered: `{die, character, worldDie}`. */
export const OFFER_FLAG = "unarmedOffer";

const PARTS = offerParts("unarmed-offer");

/**
 * What the card says now. `sent` is a seat that cannot write the world, `offered`
 * a seat that can with the world holding no die, and the other two are the
 * world holding this die or another.
 * @param {string} die  the die the card offers
 * @param {{worldDie: string|null, mayKeep: boolean}} world
 * @returns {"sent"|"offered"|"saved"|"already"}
 */
export function offerState(die, { worldDie, mayKeep }) {
  if (worldDie !== null) return worldDie === die ? "saved" : "already";
  return mayKeep ? "offered" : "sent";
}

/** The card's markup: the title, the sentence, the one press and what ignoring it does. */
export function offerContent({ player, character, die }) {
  return offerMarkup({ say: loc, parts: PARTS, fill: { player, character, die } });
}

/**
 * Whisper the offer to every seat that may modify world settings.
 * @param {Actor} actor  the character the die was kept on
 * @param {string} die
 * @returns {Promise<ChatMessage|null>} null where no seat can be told
 */
export async function offerToJudge(actor, die) {
  const to = judgeSeats();
  if (!to.length) return null;
  return postOffer({
    to,
    content: offerContent({ player: game.user.name, character: actor.name, die }),
    speaker: ChatMessage.getSpeaker({ actor }),
    flags: { [OFFER_FLAG]: { die, character: actor.name, worldDie: unarmedStrikeDie(actor) } },
    failed: "the unarmed die offer was not sent",
  });
}

/**
 * Draw the card for the die the world held when it was posted: the press, or the line that replaces it.
 * @param {HTMLElement} root
 * @param {string} die
 * @param {string | null} worldDie
 */
function draw(root, die, worldDie) {
  const state = offerState(die, { worldDie, mayKeep: mayKeepUnarmedDie() });
  drawOffer(root, PARTS, { offered: state === "offered", text: state === "offered" ? "" : loc(`offer.${state}`, { die }) });
}

/**
 * Draw a card and wire its one press. The press reads the table before it writes, so a die the world gained since the card was posted is never overwritten.
 * @param {HTMLElement} root
 * @param {{die: string, character?: string, worldDie?: string | null}} offer the card's flag
 * @param {ChatMessage} message the card, restamped with the die the world holds after the press
 */
function bind(root, offer, message) {
  const { die } = offer;
  let worldDie = offer.worldDie ?? null;
  const refresh = () => draw(root, die, worldDie);
  bindOffer(root, PARTS, {
    first: refresh,
    refresh,
    may: () => mayKeepUnarmedDie() && worldDie === null,
    act: async () => {
      await ensure(RULEDATA_DOC, [PRINTED_FIGURE_TABLES.unarmed]);
      worldDie = unarmedDieTableFigure() ?? ((await keepUnarmedDie(die)) ? die : null);
      if (worldDie !== null) await message.setFlag(MODULE_ID, OFFER_FLAG, { ...offer, worldDie });
      refresh();
    },

    failed: "the unarmed die offer could not be saved",
  });
}

/** Draw every offer card this client renders. */
export function registerUnarmedOffer() {
  registerOfferCard(PARTS, OFFER_FLAG, bind);
}
