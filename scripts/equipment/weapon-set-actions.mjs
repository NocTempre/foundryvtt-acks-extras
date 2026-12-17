/* global game, ui, ChatMessage, foundry */
/**
 * The weapon-set gestures as a seat presses them: carry the switch out and tell
 * the table. A switch in a started combat posts a public chat card; out of one
 * it is a notification. A refusal is a warning that says nothing was switched,
 * and a Judge's warning is shown beside a switch that went ahead. What each
 * message says is `weapon-set-view.mjs`'s; the model's own refusals decide, and
 * this file only reports them.
 */
import { MODULE_ID } from "./constants.mjs";
import { switchWeaponSet, pickUp } from "./weapon-sets.mjs";
import { outcomeOf, inStartedCombat, say } from "./weapon-set-view.mjs";
import { equipmentSets } from "./rules.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** The template the switch card is drawn from. */
export const SWITCH_CARD_TEMPLATE = `modules/${MODULE_ID}/templates/equipment/weapon-switch-card.hbs`;

/** Post the card for a switch done in a fight, a public message spoken by the character. */
async function postCard(actor, card) {
  const content = await foundry.applications.handlebars.renderTemplate(SWITCH_CARD_TEMPLATE, card);
  await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor }), flags: { [MODULE_ID]: { weaponSwitch: true } } });
}

/**
 * Switch the character to one of its sets and tell the table what happened.
 * @param {Actor.Stored} actor
 * @param {"melee"|"ranged"} key
 * @param {"sheatheDraw"|"dropDraw"} gesture
 * @returns {Promise<{done: boolean}>} the model's result
 */
async function carryOutSwitch(actor, key, gesture) {
  const result = await switchWeaponSet(actor, key, gesture);
  const out = outcomeOf(result, { actor, name: actor.name, inCombat: inStartedCombat(actor, game.combats) });
  if (out.level === "warn") notifyGuidance("warn", out.text);
  else if (out.card) {
    try {
      await postCard(actor, out.card);
    } catch (error) {
      console.error(`${MODULE_ID} | the weapon switch card was not posted`, error);
      ui.notifications.info(out.text);
    }
  } else ui.notifications.info(out.text);
  for (const warning of out.warnings) notifyGuidance("warn", warning);
  return result;
}

/** The entry of the `gear` set for a switch of weapon sets (`carryOutSwitch`). */
export const runSwitch = equipmentSets.gear.command(carryOutSwitch);

/**
 * Pick an away weapon up and say so. A seat that does not own the character, or
 * a weapon that is not away, is told it could not.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @returns {Promise<boolean>}
 */
export async function runPickUp(actor, item) {
  const done = await pickUp(actor, item);
  notifyGuidance(done ? "info" : "warn", say(`weaponSwitch.${done ? "notice.pickedUp" : "pickUpRefused"}`, { name: actor?.name ?? "", item: item?.name ?? "" }));
  return Boolean(done);
}
