// @ts-check
/* global ChatMessage, game, Hooks */
/**
 * A coup de grace (RR p. 305): no throw and no damage roll. The press posts a
 * card that says what it stands on, with the Apply of a weapon's hit stamped
 * to slay (`lib/attack-apply.mjs`), so a target immune to the weapon is not
 * slain and Undo takes it back. The card is no attack's: it offers no cleave
 * and ends no state an attack ends.
 *
 * It is offered in a weapon's Rolls tab and in the attack window at a helpless
 * target. A target or an attacker the page rules out refuses a player and
 * warns a Judge.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { ATTACK_DIALOG, attackerToken, placeAbove } from "./attack-row.mjs";
import { overlayEnabled } from "./overlays/maneuvers.mjs";
import { sizeRank } from "../lib/actor-read.mjs";
import { conditionLabel, conditionSet } from "../lib/conditions.mjs";
import { engages, nameSeen, standingOn } from "../lib/engagement.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ATTACK_APPLY_FLAG, attackInFlight, firstTargetDoc } from "../lib/patches/attack-throw.mjs";
import { el, makeLoc } from "../lib/util.mjs";

/** @typedef {TokenDocument.Implementation} Token */

const HELPLESS = "helpless";
const ROW_CLASS = "acks-extras-coup";
const COUP_PREFIX = `${LANG}.coupDeGrace`;
const loc = makeLoc(COUP_PREFIX);

/**
 * Any damage at all, which the target's defenses let through or do not.
 */
const SOME_DAMAGE = 100;

/**
 * Whether a creature is helpless, by a condition of its own or one that brings it.
 * @param {Actor.Implementation | null} actor
 * @returns {boolean}
 */
const isHelpless = (actor) => conditionSet(actor?.statuses).has(HELPLESS);

/**
 * What the page rules out, as the lines a seat is told.
 * @param {Actor.Implementation} actor
 * @param {Token} target
 * @returns {string[]}
 */
function barsOf(actor, target) {
  const token = attackerToken(actor);
  const name = nameSeen(target) ?? loc("target");
  const [mine, theirs] = [sizeRank(actor), sizeRank(target.actor)];
  const engager = token?.parent ? standingOn(token.parent).find((each) => engages(each, token)) : null;
  return [
    ...(isHelpless(target.actor) ? [] : [loc("notHelpless", { target: name })]),
    ...(mine !== null && theirs !== null && theirs > mine ? [loc("larger", { target: name })] : []),
    ...(engager ? [loc("engaged", { attacker: actor.name, by: nameSeen(engager) ?? loc("target") })] : []),
  ];
}

/**
 * Make the coup de grace on the seat's target with a weapon.
 * @param {Actor.Implementation} actor
 * @param {Item.Implementation} item
 * @returns {Promise<boolean>} whether its card was posted
 */
export async function coupDeGrace(actor, item) {
  const target = firstTargetDoc();
  if (!target?.actor) {
    notifyGuidance("warn", loc("noTarget"));
    return false;
  }
  const bars = barsOf(actor, target);
  if (bars.length > 0) notifyGuidance("warn", bars.join(" "));
  if (bars.length > 0 && !game.user.isGM) return false;
  const { damage } = /** @type {{damage?: {base?: {types?: Iterable<string>, extraordinary?: boolean}}}} */ (item.system);
  const { silverOf } = await import("../lib/damage-type.mjs");
  const why = [...conditionSet(target.actor.statuses)].filter((id) => id === HELPLESS || target.actor?.statuses.has(id)).map((id) => conditionLabel(id));
  const lines = [
    loc("line", { attacker: actor.name, target: nameSeen(target) ?? loc("target"), weapon: item.name }),
    ...(isHelpless(target.actor) ? [loc("state", { conditions: why.join(", ") })] : []),
    ...bars,
  ];
  const flags = { [MODULE_ID]: { [ATTACK_APPLY_FLAG]: {
    targetUuid: target.uuid, rolled: SOME_DAMAGE, types: [...(damage?.base?.types ?? [])],
    extraordinary: damage?.base?.extraordinary === true, silver: silverOf(item), slay: true,
  } } };
  const { renderRollCard } = await import("../lib/roll-card.mjs");
  const { postInChatMode } = await import("../lib/roll-audience.mjs");
  const content = renderRollCard({ title: loc("label"), subtitle: loc("cite"), lines, bare: true });
  await postInChatMode(/** @type {ChatMessage.CreateData} */ (/** @type {unknown} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: /** @type {Actor.Stored} */ (actor) }), flags })));
  return true;
}

/**
 * Offer it in the attack window at a helpless target: the press closes the window and nothing is rolled.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
  /** @type {unknown} */
  const flight = attackInFlight(context.actor);
  const ctx = /** @type {{actor: Actor.Implementation, item: Item.Implementation | null, targetActor: Actor.Implementation | null, type: string | null, maneuver: string | null} | null} */ (flight);
  const direction = placeAbove(element, ROW_CLASS);
  if (!direction || !ctx?.item || ctx.type !== "melee" || ctx.maneuver || !overlayEnabled() || !isHelpless(ctx.targetActor)) return;
  const { actor, item } = ctx;
  const row = el("div", `form-group ${ROW_CLASS}`);
  const press = /** @type {HTMLButtonElement} */ (el("button", "acks-btn acks-btn--secondary acks-btn--sm", loc("label")));
  press.type = "button";
  press.dataset["tooltipText"] = loc("tip");
  press.addEventListener("click", () => {
    void app.close().then(() => coupDeGrace(actor, item));
  });
  row.append(press);
  direction.before(row);
}

/** Take the coup de grace's place in the attack window. */
export function installCoupDeGrace() {
  Hooks.on("renderApplicationV2", onRenderDialog);
}
