// @ts-check
/* global Hooks */
/** The wandering monster card's reaction button: the Influence page's roll (RR p. 286) with the level difference filled in (JJ p. 36). */
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { REACTION_ROLL_CONTRACT } from "../lib/patches/reaction-roll.mjs";
import * as services from "../lib/services.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";

const ACTION = "acksExtrasShiftedReaction";
const LANG_PREFIX = "ACKS-FORMATION.scaling";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {{ready?: () => Promise<boolean>, open: (creature: null, options: {event: Event, modifiers: Array<{label: string, value: number}>}) => unknown}} ReactionPage */

/** @returns {ReactionPage | null} */
const page = () => /** @type {ReactionPage | null} */ (/** @type {unknown} */ (services.get(REACTION_ROLL_CONTRACT) ?? null));

/**
 * The button's markup, or "" where the page could name no result.
 * @param {number} shift
 * @returns {Promise<string>}
 */
export async function reactionButton(shift) {
  if (!(await page()?.ready?.())) return "";
  return `<div class="acks-extras-roll-actions"><button type="button" class="acks-btn acks-btn--roll acks-btn--secondary acks-btn--sm" data-action="${ACTION}" data-shift="${shift}" data-tooltip="${esc(loc("reactionTip"))}">${esc(loc("reactionRoll"))}</button></div>`;
}

/** Bind the button: a click rolls, a right click opens the page. Called once. */
export function installShiftedReaction() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    bindCardButtons(html, {
      [`[data-action="${ACTION}"]`]: {
        board: true,
        run: (button, event) => page()?.open(null, { event, modifiers: [{ label: loc("reactionRow"), value: Number(button.dataset["shift"]) || 0 }] }),
      },
    });
  });
}
