// @ts-check
/* global game */
/**
 * The press of an ability that casts a spell (JJ p. 307): the spell goes
 * through the cast engine as a magic item's does, and one use is spent where
 * its uses are counted. A right click opens the whole cast.
 */
import { pressUse } from "../abilities/ally-power.mjs";
import { countText, takeUse, useCounts } from "../abilities/uses.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { abilityPowers } from "./item-power.mjs";
import { powerReady } from "./item-spell.mjs";
import { castPower } from "./item-power-use.mjs";
import { powerUuid } from "./power-uuid.mjs";
import { spellEffectOf } from "./spell-effect.mjs";
import { automationOn } from "../lib/automations.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { asksBoard, mayEditThrows } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";

const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("../abilities/uses.mjs").AbilityItem & Item.Stored} Ability */

/**
 * Whether a cast of the power was declared and waits for its turn: it was paid for then.
 * @param {Actor.Implementation} actor
 * @param {string} address  the power's (`powerUuid`)
 */
const isDeclared = (actor, address) => [...actor.effects].some((effect) => {
  const mark = /** @type {{pending?: unknown, spellUuid?: string} | null} */ (spellEffectOf(effect));
  return Boolean(mark?.pending) && [mark?.spellUuid, /** @type {{spellUuid?: string} | undefined} */ (mark?.pending)?.spellUuid].includes(address);
});

/**
 * Press an ability's use: cast the spell it gives, or spend the use where it gives none, the spell is not in hand or the switch is off.
 * @param {unknown} holder  the actor
 * @param {string} itemId
 * @param {string} key  the use's
 * @param {Event | null} [event]
 * @returns {Promise<boolean>} whether the press did anything
 */
export async function pressAbility(holder, itemId, key, event = null) {
  const actor = /** @type {Actor.Implementation} */ (holder);
  const item = /** @type {Ability | undefined} */ (/** @type {unknown} */ (actor.items.get(itemId)));
  const power = item?.isOwner && automationOn("automatePowerSpells") ? abilityPowers(item).find((one) => one.key === key) : undefined;
  if (!item || !power) return pressUse(holder, itemId, key, event);
  const count = useCounts(actor, item).find((one) => one.key === key);
  const isOut = count !== undefined && count.allowed !== null && count.spent.length >= count.allowed;
  const isBoard = asksBoard(event) && mayEditThrows(game.user);
  if (count && isOut && !isBoard && !isDeclared(actor, powerUuid(item, key))) {
    notifyGuidance("warn", loc("abilityPower.none", { name: item.name, left: countText({ ...count, used: count.spent.length }) }));
    return false;
  }
  await powerReady(power);
  const spend = async () => {
    if (count) await takeUse(item, count, count.spent.length);
    return true;
  };
  const cast = castPower(item, power, spend, event ? { event } : {});
  if (cast) return /** @type {{ok?: boolean}} */ (await cast).ok === true;
  notifyGuidance("info", loc("abilityPower.byHand", { name: item.name }));
  return count ? pressUse(holder, itemId, key, event) : false;
}
