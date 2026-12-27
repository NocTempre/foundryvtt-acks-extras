// @ts-check
/* global Hooks, foundry, game */
/**
 * Using a magic item: the claimant on `Item#use` that runs one of its powers
 * (`item-power.mjs`) through the cast engine and spends what the use costs.
 *
 * - A weapon's own use stays its attack. Its powers are used from its sheet,
 *   whose press names the power (`options.powerKey`).
 * - A power whose spell has no effect rows is spent all the same and shows the
 *   item's card; what it does is then by hand.
 * - A power that does not answer now stops a Player and warns a Judge.
 * - An item's quantity falls to none and the item stays, since its card's
 *   presses read the power from it.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { castSpellRun } from "./cast-spell.mjs";
import { FLAG_MAGIC_ITEM, POWER_ACTIVATION, POWER_SPEND, powerOf, powerRefusal, powersOf, usesAfter } from "./item-power.mjs";
import { carrierOf, dawnSeconds, itemSpell, powerReady, powerSpellOn } from "./item-spell.mjs";
import { powerUuid, splitPowerUuid } from "./power-uuid.mjs";
import { rowsOf } from "./cast-rows.mjs";
import { spellEffectOf } from "./spell-effect.mjs";
import { isSummonSpell } from "./summon-spell.mjs";
import { registerSpellReader } from "../lib/actor-spells.mjs";
import { pickOne } from "../lib/ask.mjs";
import { FLAG_ITEM_RUN } from "../lib/constants.mjs";
import { isMagical, magicKnowledge, referredName } from "../lib/item-model.mjs";
import { byCookbookId } from "../lib/library.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { addItemUseClaimant } from "../lib/patches/item-use.mjs";
import { fillOf, spendFrom } from "../lib/stack-fill.mjs";
import { quantityOf, takeFromCount } from "../lib/storage-logic.mjs";
import { isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** @typedef {import("./item-power.mjs").ItemPower} ItemPower */
/** @typedef {{powerKey?: string, event?: Event, skipDialog?: boolean}} UseOptions */

const loc = makeLoc(LANG_PREFIX);

/**
 * Whether this seat is told of a power: the Judge always, and a holder once the
 * item is identified in full, which is what tells its command words (JJ 130). A
 * dose is taken whether it is known or not.
 * @param {Item.Stored} item
 * @param {ItemPower} power
 * @returns {boolean}
 */
export const powerKnown = (item, power) => game.user.isGM || !isMagical(item) || power.spend === POWER_SPEND.item || magicKnowledge(item).identified === "full";

/**
 * The powers a use of the item offers this seat: those it knows of, less those that work while the item is worn.
 * @param {Item.Stored} item
 * @returns {ItemPower[]}
 */
export const usablePowers = (item) => powersOf(item).filter((power) => power.activation !== POWER_ACTIVATION.worn && powerKnown(item, power));

/**
 * The words a power goes by: its own, else its spell's, else its item's.
 * @param {Item.Stored} item
 * @param {ItemPower} power
 * @returns {string}
 */
export const powerLabel = (item, power) => power.name || itemSpell(carrierOf(item), power).name;

/**
 * The effects a power has left on its item's bearer. Told by the item's id, which
 * a copied actor's items keep where the actor's own is new.
 * @param {Item.Stored} item
 * @param {ItemPower} power
 * @returns {string[]} their ids
 */
export const leftBy = (item, power) => [...(item.parent?.effects ?? [])].filter((effect) => spellEffectOf(effect)?.spellUuid.endsWith(`Item.${powerUuid({ uuid: item.id }, power.key)}`)).map(({ id }) => id);

/**
 * Is this a dose with nobody targeted, whose every row of its form is for a willing creature? Its bearer takes it.
 * @param {ItemPower} power
 * @param {{reversed?: boolean, appliesTo?: string}[]} rows
 * @returns {boolean}
 */
const takenByBearer = (power, rows) => {
  const mine = rows.filter((row) => Boolean(row.reversed) === (power.mode === "reversed"));
  return power.spend === POWER_SPEND.item && game.user.targets.size === 0 && mine.some((row) => row.appliesTo === "recipient") && mine.every((row) => ["recipient", "self"].includes(row.appliesTo ?? ""));
};

/**
 * Cast a power on the item's bearer or the seat's targets.
 * @param {Item.Stored} item
 * @param {ItemPower} power
 * @param {() => Promise<boolean>} spend
 * @param {UseOptions} options
 * @returns {Promise<unknown>|null}  null where its spell has no rows to cast
 */
export function castPower(item, power, spend, options) {
  const spell = /** @type {Parameters<typeof castSpellRun>[0]} */ (/** @type {unknown} */ (itemSpell(carrierOf(item), power)));
  const lookups = { byCookbookId, fromUuidSync: (/** @type {string} */ uuid) => fromUuidSync(uuid) };
  const { rows } = rowsOf(spell, lookups);
  if (!rows.length && !isSummonSpell(spell)) return null;
  return castSpellRun(spell, spend, undefined, { ...options, onCaster: power.activation === POWER_ACTIVATION.worn || takenByBearer(power, rows) });
}

/**
 * Why a power does not answer now (`powerRefusal`), read off the live world: never to a bearer who is not the maker it answers to.
 * @param {Item.Stored} item
 * @param {ItemPower} power
 */
const refusalNow = (item, power) =>
  power.maker && power.maker !== item.parent?.uuid ? "maker" : powerRefusal(item, power, { now: game.time.worldTime, dawn: dawnSeconds(), running: leftBy(item, power).length > 0, charges: fillOf(item)?.left ?? null, quantity: quantityOf(item)?.value ?? null });

/**
 * Take what a use costs off the item and note its time.
 * @param {Item.Stored} item
 * @param {ItemPower} power
 * @returns {Promise<boolean>}
 */
async function spendPower(item, power) {
  const used = usesAfter(item, power, game.time.worldTime);
  if (used) await item.update({ [`flags.${MODULE_ID}.${FLAG_MAGIC_ITEM}.used.${power.key}`]: used });
  if (power.spend === POWER_SPEND.charges) await spendFrom(item, power.cost);
  if (power.spend === POWER_SPEND.item) await takeFromCount(item, 1);
  return true;
}

/**
 * The power a use is for: the one the press names, the only one the seat knows
 * of, or the one picked from a list. Null where the pick was closed.
 * @param {Item.Stored} item
 * @param {string|undefined} key
 * @returns {Promise<ItemPower|null>}
 */
async function powerFor(item, key) {
  if (key) return powerOf(item, key);
  const known = usablePowers(item);
  if (known.length < 2) return known[0] ?? null;
  await Promise.all(known.map(powerReady));
  const picked = await pickOne({ title: referredName(item), label: loc("itemPower.pick"), options: known.map((power) => ({ value: power.key, label: powerLabel(item, power) })) });
  return picked ? powerOf(item, picked) : null;
}

/**
 * Use a magic item's power.
 * @param {Item.Stored} item
 * @param {UseOptions} options
 * @param {() => Promise<boolean>} system  shows the item's own card
 * @returns {Promise<unknown>}
 */
async function useItemPower(item, options, system) {
  const power = await powerFor(item, options.powerKey);
  if (!power) return false;
  const refusal = refusalNow(item, power);
  if (refusal) {
    notifyGuidance("warn", loc(`itemPower.refused.${refusal}`, { name: referredName(item) }));
    if (!game.user.isGM) return false;
  }
  await powerReady(power);
  const spend = () => spendPower(item, power);
  const cast = castPower(item, power, spend, options);
  if (cast) return cast;
  await spend();
  notifyGuidance("info", loc("itemPower.byHand", { name: itemSpell(carrierOf(item), power).name }));
  return system();
}

/**
 * Note when an item's effect ends, which a cooldown runs from (TT 56).
 * @param {ActiveEffect.Implementation} effect
 */
async function noteEnded(effect) {
  const mark = spellEffectOf(effect);
  const { uuid, key } = splitPowerUuid(mark?.spellUuid ?? "");
  if (!key || !isPrimaryGM()) return;
  const item = /** @type {Item.Stored|null} */ (await fromUuid(uuid).catch(() => null));
  if (item && powerOf(item, key)?.limit.cooldown.count) await item.update({ [`flags.${MODULE_ID}.${FLAG_MAGIC_ITEM}.ended.${key}`]: game.time.worldTime });
}

/** Register the use of magic items, at `init`. */
export function registerItemPowers() {
  registerSpellReader(powerSpellOn);
  addItemUseClaimant({
    key: "itemPower",
    claims: (/** @type {Item.Stored} */ item, /** @type {UseOptions} */ options) =>
      item.parent?.isOwner === true
      && (options.powerKey ? powerOf(item, options.powerKey) !== null : item.type === ITEM_TYPE.item && !foundry.utils.getProperty(item, `flags.${MODULE_ID}.${FLAG_ITEM_RUN}.activation`) && usablePowers(item).length > 0),
    run: useItemPower,
  });
  Hooks.on("deleteActiveEffect", (effect) => {
    noteEnded(effect).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | an item's cooldown was not started`, error);
    });
  });
}
