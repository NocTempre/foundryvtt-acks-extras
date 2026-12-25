/* global foundry, ui, Roll */
/**
 * The first attack with a weapon that has no damage formula asks for one; an
 * unarmed strike with no die imported asks through its own window.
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
import { askOne } from "../lib/ask.mjs";
import { addAttackContributor, isSpellCarrier } from "../lib/patches/attack-throw.mjs";
import { isUnarmedStrike } from "./actions.mjs";
import { prepareUnarmedStrike } from "./unarmed-prompt.mjs";
import { registerUnarmedOffer } from "./unarmed-offer.mjs";
import { needsDamageFormula, damageAnswer, DAMAGE_FIELD } from "./damage-blank.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { referredName } from "../lib/item-model.mjs";

const loc = makeLoc(LANG);

/**
 * Ask for the weapon's damage formula until the answer parses or the prompt
 * is closed. Resolves the formula, or null on a close or a Cancel.
 */
async function askFormula(item) {
  for (;;) {
    const typed = await askOne({
      title: loc("damagePrompt.title", { name: referredName(item) }),
      label: loc("damagePrompt.label"),
      name: "formula",
      hint: loc("damagePrompt.hint"),
      okLabel: loc("damagePrompt.save"),
    });
    if (typed === null || typed === undefined) return null;
    const formula = damageAnswer(typed, (f) => Roll.validate(f));
    if (formula) return formula;
    notifyGuidance("warn", loc("damagePrompt.invalid", { formula: String(typed).trim() }));
  }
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
 * the prompt is closed or the weapon cannot be written by this user. The
 * unarmed strike is built for each throw and has no item to save to, so it has
 * a window of its own (`unarmed-prompt.mjs`) that keeps the answer on the
 * world. A spell carrier is built per cast and is asked by the magic feature's
 * own contributor (`magic/spell-die-prompt.mjs`), never here.
 */
export async function prepareDamageFormula(ctx) {
  const item = ctx?.weapon;
  if (isSpellCarrier(item)) return true;
  if (!needsDamageFormula(item)) return true;
  if (isUnarmedStrike(item)) return prepareUnarmedStrike(item);
  const live = item.id ? (item.collection?.get?.(item.id) ?? null) : null;
  if (live && !live.isOwner) {
    notifyGuidance("warn", loc("damagePrompt.notOwner", { name: referredName(item) }));
    return false;
  }
  const formula = await askFormula(item);
  if (!formula) return false;
  await saveFormula(item, formula);
  return true;
}

/** The contributor this file registers. */
const damagePromptContributor = Object.freeze({ prepare: prepareDamageFormula });

/** Take the prompt's seat at the attack throw. */
export function registerDamagePrompt() {
  addAttackContributor(damagePromptContributor, "automateDamagePrompt");
  registerUnarmedOffer();
}
