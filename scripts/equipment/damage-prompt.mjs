/* global foundry, ui */
/**
 * The first attack with a weapon that has no damage formula asks for one; an
 * unarmed strike with no die imported and a creature's strike made with whatever
 * it wields ask through windows of their own.
 *
 * Registered as an attack contributor's `prepare` on the lib's seam
 * (`lib/patches/attack-throw.mjs`), which owns the one wrapper of the system's
 * `makeAttackThrow`; nothing here registers with libWrapper. Every attack
 * button reaches that call, so every one is asked before the system builds
 * the throw and, on a hit, rolls the damage from `getDamageFormula`.
 *
 * The answer is saved to the weapon as its base formula and the attack goes
 * ahead with it. Closing the prompt cancels the
 * attack: nothing is written and nothing is rolled. Answers to no setting,
 * since a blank formula is a blank whether or not rolls are automated.
 */
import { LANG } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { askDie } from "../lib/die-offer.mjs";
import { addAttackContributor, isSpellCarrier } from "../lib/patches/attack-throw.mjs";
import { isUnarmedStrike } from "./actions.mjs";
import { prepareUnarmedStrike } from "./unarmed-prompt.mjs";
import { registerUnarmedOffer } from "./unarmed-offer.mjs";
import { isWieldedStrike, prepareWieldedStrike } from "./wielded-prompt.mjs";
import { needsDamageFormula, damageAnswer, DAMAGE_FIELD } from "./damage-blank.mjs";
import { settleListedDamage } from "./listed-damage.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { referredName } from "../lib/item-model.mjs";

const loc = makeLoc(LANG);

/** The prompt's lang keys. It has no keep box: the answer is always kept on the weapon. */
const WORDS = Object.freeze({
  errorMark: "data-strike-error",
  keys: Object.freeze({
    label: "damagePrompt.label",
    fieldTip: "damagePrompt.weaponFieldTip",
    hint: "damagePrompt.hint",
    hintNone: "damagePrompt.hint",
    invalid: "damagePrompt.invalid",
    attack: "damagePrompt.save",
    save: "damagePrompt.save",
    attackTip: "damagePrompt.weaponSaveTip",
    attackTipNone: "damagePrompt.weaponSaveTip",
  }),
  keep: Object.freeze({}),
});

/**
 * Ask for the weapon's damage formula. An answer that does not parse is refused
 * on the window, which stays open. Resolves the formula, or null on a close.
 * @param {unknown} item
 * @returns {Promise<string|null>}
 */
async function askFormula(item) {
  const answer = await askDie({
    say: loc,
    words: WORDS,
    scope: null,
    title: loc("damagePrompt.title", { name: referredName(item) }),
    validate: (typed) => damageAnswer(typed, throwsAsDamage),
  });
  return answer?.die ?? null;
}

/**
 * Save `formula` onto the weapon. A copy an attack button rolls in place of
 * the stored weapon (a Follower Card override keeps the stored id) takes the
 * formula in memory too, so this attack rolls it; an unsaved weapon takes it
 * in memory only.
 */
async function saveFormula(item, formula) {
  const live = item.id ? (item.collection?.get?.(item.id) ?? null) : null;
  if (live) {
    await live.update({ [DAMAGE_FIELD]: formula });
    if (live === item) return;
  }
  item.updateSource({ [DAMAGE_FIELD]: live ? (live.system?.damage?.base?.formula ?? formula) : formula });
}

/**
 * The contributor's `prepare`: a weapon with no damage formula is asked for
 * one before the attack is built. Resolves false, cancelling the attack, when
 * the prompt is closed or the weapon cannot be written by this user. A strike
 * made with whatever is wielded has its window in `wielded-prompt.mjs`. The
 * unarmed strike is built for each throw and has no item to save to, so it has
 * a window of its own (`unarmed-prompt.mjs`) that keeps the answer on the
 * world. A spell carrier is built per cast and is asked by the magic feature's
 * own contributor (`magic/spell-die-prompt.mjs`), never here.
 */
export async function prepareDamageFormula(/** @type {import("./wielded-prompt.mjs").AttackCtx} */ ctx) {
  const item = ctx.weapon;
  if (isSpellCarrier(item)) return true;
  const wielded = isWieldedStrike(item);
  if (!wielded && !needsDamageFormula(item)) return true;
  if (isUnarmedStrike(/** @type {never} */ (item))) return prepareUnarmedStrike(/** @type {never} */ (item));
  const live = item.id ? (item.collection?.get(item.id) ?? null) : null;
  if (live && !live.isOwner) {
    notifyGuidance("warn", loc("damagePrompt.notOwner", { name: referredName(item) }));
    return false;
  }
  if (wielded) {
    const armed = await prepareWieldedStrike(ctx);
    if (armed) await settleListedDamage(/** @type {never} */ (ctx.weapon));
    return armed;
  }
  const formula = await askFormula(item);
  if (!formula) return false;
  await saveFormula(item, formula);
  await settleListedDamage(/** @type {never} */ (item));
  return true;
}

/** The contributor this file registers. */
const damagePromptContributor = Object.freeze({ prepare: prepareDamageFormula });

/** Take the prompt's seat at the attack throw. */
export function registerDamagePrompt() {
  addAttackContributor(damagePromptContributor, "automateDamagePrompt");
  registerUnarmedOffer();
}
