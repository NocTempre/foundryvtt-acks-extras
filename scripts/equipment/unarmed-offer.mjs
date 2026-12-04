/* global game, ChatMessage */
/**
 * The offer forwarded to the Judge: when an owner keeps a die on a character
 * from the Unarmed Strike prompt, a whispered card tells the seats that may
 * modify world settings, and one press writes the same die as the world's.
 * Ignoring the card changes nothing.
 *
 * The card holds no state of its own. What it says is read from the world when
 * it is drawn: the world holds no die (the press is offered), holds this die
 * (it was saved) or holds another (nothing is changed). A seat that cannot
 * write the world sees that the Judge has been offered the die and no button.
 * The card's shape and wiring are the shared offer card's (`lib/die-offer.mjs`).
 */
import { LANG } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { bindOffer, drawOffer, judgeSeats, offerMarkup, offerParts, postOffer, registerOfferCard } from "../lib/die-offer.mjs";
import { unarmedStrikeDie } from "./attack-mods.mjs";
import { keepUnarmedDie, mayKeepUnarmedDie } from "./unarmed-keep.mjs";

const loc = makeLoc(LANG);

/** The flag on the card that holds what was offered: `{die, character}`. */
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
  if (worldDie !== null && worldDie !== undefined) return worldDie === die ? "saved" : "already";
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
    flags: { [OFFER_FLAG]: { die, character: actor.name } },
    failed: "the unarmed die offer was not sent",
  });
}

/** Draw the card for the world as it is: the press, or the line that replaces it. */
function draw(root, die) {
  const state = offerState(die, { worldDie: unarmedStrikeDie(), mayKeep: mayKeepUnarmedDie() });
  drawOffer(root, PARTS, { offered: state === "offered", text: state === "offered" ? "" : loc(`offer.${state}`, { die }) });
}

/** Draw a card and wire its one press. */
function bind(root, { die }) {
  const refresh = () => draw(root, die);
  bindOffer(root, PARTS, {
    first: refresh,
    refresh,
    may: () => mayKeepUnarmedDie() && unarmedStrikeDie() === null,
    act: async () => {
      await keepUnarmedDie(die);
      refresh();
    },
    failed: "the unarmed die offer could not be saved",
  });
}

/** Draw every offer card this client renders. */
export function registerUnarmedOffer() {
  registerOfferCard(PARTS, OFFER_FLAG, bind);
}
