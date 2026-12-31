// @ts-check
/* global game */
/**
 * The parts of a wielded weapon's front attack, as the two tooltips the
 * Equipment tab's weapon row wears (the attack button's, and the damage line's
 * parts): read from the attack seam (`previewAttack`), so they are the rows the
 * roll itself would carry for a front attack with this weapon and no target,
 * never a second copy of that arithmetic.
 *
 * The system folds an actor's active effects into one row per field (its
 * attack bonus, its damage bonus); each such row is replaced by one line per
 * effect, which still add up to it (`splitRow`). The parts that apply only in
 * some case, a gate the roll reads (against a target that is, in a round, at a
 * range), are told apart with the case they wait on (`rollGateHeldBack`). The
 * loadout effect's line is named part by part from its ledger, so an ability's
 * bonus reads as the ability. Parts a figure's sources have no namer for stay
 * as the seam labels them. The attack tooltip closes on the page reference of
 * the attack procedure.
 */
import { previewAttack } from "../lib/patches/attack-throw.mjs";
import { rollGateHeldBack } from "../lib/roll-gates.mjs";
import { isNotInHand } from "../lib/tables.mjs";
import { effectLines, kindWords, lineLabel } from "../lib/roll-mods.mjs";
import { ATTACK_TYPE } from "./attack-mods.mjs";
import { findLoadoutEffect, loadoutPart } from "./effects.mjs";
import { storedSystem } from "../lib/stored-system.mjs";
import { attackTipText, damagePartsText, partsOrLine, splitRow } from "./attack-tip-text.mjs";

/**
 * The actor field each system bonus row reads, by the question and the side of
 * the attack the kind falls on (the system gives a thrown attack the missile
 * bonuses): the row's lang key and the field an effect writes.
 */
const TWEAKS = /** @type {*} */ (Object.freeze({
  attack: { melee: ["ACKS.MeleeBonus", "attack", "melee"], missile: ["ACKS.MissileBonus", "attack", "missile"] },
  damage: { melee: ["ACKS.MeleeDamageBonus", "damage", "melee"], missile: ["ACKS.MissileDamageBonus", "damage", "missile"] },
}));

/** The line an effect makes on a field, named by the effect and, where it does more than add, the change's kind. */
const namedLine = (/** @type {*} */ line) => ({ label: line.kinds.length ? `${lineLabel(line)}, ${kindWords(line.kinds)}` : lineLabel(line), value: line.value });

/**
 * The loadout effect's changes to `field`, each named by the part its ledger
 * records (an ability, an item, a rule), as the Stats tab names them. Null when
 * a change has no ledger entry or does more than add or subtract, so the
 * effect's own line stands.
 * @param {*} effect
 * @param {*} field
 */
function ledgerParts(effect, field) {
  const parts = [];
  for (const change of effect.changes ?? []) {
    if (change.key !== field) continue;
    const part = loadoutPart(effect, change);
    const raw = Number(change.value);
    if (!part || !Number.isFinite(raw) || (change.type !== "add" && change.type !== "subtract")) return null;
    if (!raw) continue;
    const label = part.label || game.i18n.localize(part.labelKey || "ACKS-CHARACTER.stats.partLoadout");
    parts.push({ label, value: change.type === "subtract" ? -raw : raw });
  }
  return parts;
}

/**
 * `rows` with the system's bonus row for this question replaced by the effects that make it, the loadout's by its parts.
 * @param {*} actor
 * @param {*} rows
 * @param {*} question
 * @param {*} attackType
 */
function withEffects(actor, rows, question, attackType) {
  const side = attackType === ATTACK_TYPE.melee ? "melee" : "missile";
  const [labelKey, root, hand] = TWEAKS[question][side];
  const label = game.i18n.localize(labelKey);
  const field = `system.${root}.mod.${hand}`;
  const now = Number(actor.system?.[root]?.mod?.[hand]);
  const stored = Number(storedSystem(actor)?.[root]?.mod?.[hand]) || 0;
  const loadout = findLoadoutEffect(actor);
  const lines = () =>
    effectLines(actor, field, { base: stored }).flatMap((line) =>
      loadout && /** @type {*} */ (line.effect)?.id === loadout.id ? partsOrLine(namedLine(line), ledgerParts(loadout, field)) : [namedLine(line)],
    );
  return rows.flatMap((/** @type {*} */ row) => {
    if (row.label !== label || Number(row.value) !== now) return [row];
    return splitRow(row, lines());
  });
}

/**
 * What a weapon's row says of its front attack with the grip and kind its attack
 * button sends. Null when the parts cannot be read, so the row keeps its plain
 * tooltips: a convenience never takes the tab down.
 *
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item  the weapon
 * @param {{attackType: string, damageMode?: string|null}} how  as the button sends them
 * @returns {{attack: string, damage: string}|null} `attack` is the button's whole tooltip;
 *   `damage` is what follows the die's own sentence ("" when the roll carries nothing)
 */
export function weaponTips(actor, item, { attackType, damageMode = null }) {
  try {
    const read = previewAttack(actor, item, { attackType, damageMode });
    if (!read) return null;
    const held = rollGateHeldBack(read.ctx, attackType);
    return {
      attack: attackTipText(withEffects(actor, read.attack, "attack", attackType), held.attack, game.i18n.localize("ACKS-CHARACTER.equipment.tip.attackCite")),
      damage: damagePartsText(withEffects(actor, read.damage, "damage", attackType), held.damage),
    };
  } catch (error) {
    if (isNotInHand(error)) throw error;
    console.error("acks-extras | the parts of a weapon's attack could not be read; its row keeps its plain tooltips", error);
    return null;
  }
}
