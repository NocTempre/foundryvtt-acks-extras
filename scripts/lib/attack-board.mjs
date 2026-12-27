// @ts-check
/* global game */
/**
 * An attack's override board, and the change kept for it. The board is asked as
 * the attack prepares, where a press names its event (`boardOptions`), and what
 * a hand changed joins the system's own throw as a labelled row. A saved change
 * is a row of every attack of that kind made with that weapon, wherever it is
 * made, so a sheet's figure and its tooltip hold it too.
 */
import { addAttackContributor, attackBonusOf } from "./patches/attack-throw.mjs";
import { situationalLabel, skipDialogFor } from "./roll-dialog.mjs";
import { asksBoard, askThrow, editedThrow, savedChange } from "./throw-dialog.mjs";
import { toNum } from "./util.mjs";
import { slug } from "./vocab.mjs";

/** @typedef {{label: string, value: number | string}} Row */
/** @typedef {{actor: Actor, item: Item | null, type: string | null, maneuver: string | null, damageMode: string | null, terms: Row[], options: {acksLib?: {board?: unknown}}}} AttackCtx */

/**
 * What a right click adds to `makeAttackThrow`'s options: the press, and no window of the system's after the board.
 * @param {unknown} event
 * @param {boolean} [asFilled] a plain press throws with the worked-out values, with no window either
 * @returns {{skipDialog: boolean, acksLib: {board?: unknown}}}
 */
export function boardOptions(event, asFilled = false) {
  const asks = asksBoard(event);
  return { skipDialog: asks || skipDialogFor(event, asFilled), acksLib: asks ? { board: event } : {} };
}

/**
 * A right click on a creature's own weapon row: the attack with its board, and the use it spends. The
 * system's `use` does both on a click, and hands the attack no press.
 * @param {{makeAttackThrow: (options: object) => Promise<unknown>}} actor
 * @param {{system: {counter?: {value?: unknown}}, update: (changes: Record<string, unknown>) => Promise<unknown>}} item
 * @param {unknown} event
 * @returns {Promise<boolean>} whether it was made
 */
export async function pressWeapon(actor, item, event) {
  const made = Boolean(await actor.makeAttackThrow({ item, ...boardOptions(event) }));
  if (made) await item.update({ "system.counter.value": toNum(item.system.counter?.value) - 1 });
  return made;
}

/**
 * Where an attack's saved change is kept: on the weapon, or on the attacker for an attack no stored weapon makes.
 * @param {AttackCtx} ctx
 * @param {string} type
 * @returns {{holder: unknown, id: string}}
 */
function keptOn({ actor, item, maneuver }, type) {
  const what = item && !item.id ? slug(item.name) : "";
  return { holder: item?.id ? item : actor, id: ["attack", what, type, maneuver].filter(Boolean).join("-") };
}

const contributor = Object.freeze({
  /**
   * @param {AttackCtx} ctx
   * @param {string} attackType
   * @param {Row[]} modifiers
   * @returns {Row[]}
   */
  attack(ctx, attackType, modifiers) {
    const { holder, id } = keptOn(ctx, attackType);
    const { asked } = editedThrow({ target: null }, null, savedChange(holder, id));
    return asked ? [...modifiers, asked] : modifiers;
  },
  /**
   * @param {AttackCtx} ctx
   * @returns {Promise<boolean>} false where the board was closed or saved
   */
  async prepare(ctx) {
    const event = ctx.options.acksLib?.board;
    if (!event) return true;
    const { actor, item, maneuver, damageMode } = ctx;
    /** @type {unknown} */
    const model = item?.system;
    const type = ctx.type ?? /** @type {{getAttackTypes?: () => string[]} | undefined} */ (model)?.getAttackTypes?.()[0] ?? "melee";
    const kept = keptOn(ctx, type);
    const saved = savedChange(kept.holder, kept.id);
    const read = attackBonusOf(actor, type, { item, damageMode, maneuver });
    const modifier = (read?.total ?? 0) - (saved?.modifier ?? 0);
    const kind = game.i18n.localize(type === "melee" ? "ACKS.Melee" : "ACKS.Missile");
    const edit = await askThrow({
      title: [item?.name, kind].filter(Boolean).join(", "), name: actor.name, event, modifier, ...kept,
      source: (read?.parts ?? []).map(({ label, value }) => `${label} ${value}`).join(", "),
    });
    if (!edit) return false;
    const by = editedThrow({ modifier, target: null }, edit, saved).by - (saved?.modifier ?? 0);
    if (by !== 0) ctx.terms.push({ label: situationalLabel(), value: by });
    return true;
  },
});

/** Join every attack's rows and its preparation, once. */
export function installAttackBoard() {
  addAttackContributor(contributor);
}
