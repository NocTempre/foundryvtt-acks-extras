// @ts-check
/* global game, Hooks, fromUuid */
/**
 * A friendly creature with fewer Hit Dice than the speaker may be offered
 * service (RR p. 286). The reaction card carries the offer; the feature behind
 * the `monster-recruit` contract makes it.
 */
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import * as services from "../lib/services.mjs";

const MONSTER_RECRUIT_CONTRACT = "monster-recruit";

const ACTION = "acksExtrasFriendlyHire";

/** @typedef {{offers: (creature: unknown, employer: unknown) => boolean, recruit: (creature: unknown, employer: unknown) => unknown}} MonsterRecruit */

/** @returns {MonsterRecruit | null} */
const provider = () => /** @type {MonsterRecruit | null} */ (/** @type {unknown} */ (services.get(MONSTER_RECRUIT_CONTRACT) ?? null));

/**
 * What the card's button names, or null where no offer can follow.
 * @param {{uuid: string} | null} speaker
 * @param {{uuid: string} | null} creature
 * @returns {{action: string, actorUuid: string, employerUuid: string} | null}
 */
export function hireOffer(speaker, creature) {
  if (!speaker || !creature || !provider()?.offers(creature, speaker)) return null;
  return { action: ACTION, actorUuid: creature.uuid, employerUuid: speaker.uuid };
}

/** Bind the button, which only a Judge's seat keeps: the hire writes the creature. */
export function installFriendlyHire() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    if (!game.user.isGM) for (const button of html.querySelectorAll(`[data-action="${ACTION}"]`)) button.remove();
    bindCardButtons(html, {
      [`[data-action="${ACTION}"]`]: async (button) => {
        const { actorUuid = "", employerUuid = "" } = button.dataset;
        const [creature, employer] = [await fromUuid(/** @type {`Actor.${string}`} */ (actorUuid)), await fromUuid(/** @type {`Actor.${string}`} */ (employerUuid))];
        if (!creature || !employer) return;
        if (provider()?.offers(creature, employer)) await provider()?.recruit(creature, employer);
        else notifyGuidance("info", game.i18n.localize("ACKS-INFLUENCE.chat.hireOfferGone"));
      },
    });
  });
}
