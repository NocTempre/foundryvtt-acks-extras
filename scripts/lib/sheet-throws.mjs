// @ts-check
/* global CONFIG, ChatMessage, Roll, game */
/**
 * The rolls an actor's own sheet makes from a row, each on the click rule of
 * `throw-dialog.mjs`: a click rolls with the row's saved change, a right click
 * opens the board first. A save is thrown here and posted on the module's card;
 * a bare formula (a healing die, surprise, a number appearing) is rolled with
 * the board's change as a term of its own. An adventuring throw and a loyalty
 * roll keep their one owner (`patches/adventuring-roll.mjs`,
 * `patches/loyalty-roll.mjs`), and an attack its own (`attack-board.mjs`).
 */
import { naturalDecidedLine, rollThrow, throwsSet } from "./throws.mjs";
import { traceLine } from "./roll-dialog.mjs";
import { postInChatMode } from "./roll-audience.mjs";
import { renderRollCard } from "./roll-card.mjs";
import { loseToSave } from "./status-effects.mjs";
import { asksBoard, askThrow, askThrows, editedSave, editedThrow, LONE, savedChange, saveRow } from "./throw-dialog.mjs";
import { notifyGuidance } from "./notify.mjs";
import { escape as esc, makeLoc, toNum } from "./util.mjs";
import { ensure, expectTables, optTable } from "./tables.mjs";

const LANG_PREFIX = "ACKS-LIB.throwDialog";
const loc = makeLoc(LANG_PREFIX);

expectTables("fightTables", ["surpriseRoll"]);

/** @typedef {import("./throw-dialog.mjs").Saver & {name: string, statuses: Set<string>}} Saver */

/**
 * The rows with no figure to change: a posted card, a draw from a table, a deed that rolls
 * nothing, a sweep's several throws and a lock's pick, whose methods each have a window of their own.
 */
const BOARDLESS = /^(?:post|treasure)(?::|$)|(?:^|:)(?:man:(?:coupDeGrace|sweep)|lock:pick)$/u;

/**
 * Whether a roll control has a board to right-click for: every one has, but those `BOARDLESS` names.
 * @param {HTMLElement} target
 * @returns {boolean}
 */
export const rollHasBoard = (target) => Boolean(target.dataset["roll"]) && !BOARDLESS.test(target.dataset["roll"] ?? "");

/**
 * Throw one of an actor's saves from its sheet, with every figure on the card.
 * @param {Saver} actor
 * @param {string} save  the system's key for the throw
 * @param {unknown} event  the press
 * @returns {Promise<boolean>} whether it was thrown
 */
export async function pressSave(actor, save, event) {
  await throwsSet.load();
  const title = game.i18n.format("ACKS.roll.save", { save: game.i18n.localize(`ACKS.saves.${save}.long`) });
  const row = saveRow(LONE, actor.name, actor, save);
  const edits = asksBoard(event) && row ? await askThrows({ title, rows: [row], event }) : {};
  if (!edits) return false;
  const { roll, natural, total, target, success, source, changed } = await editedSave(actor, save, {}, edits[LONE] ?? null);
  if (!roll || total === null || target === null) return false;
  /** @type {unknown} */
  const held = actor;
  await postInChatMode({
    speaker: ChatMessage.getSpeaker({ actor: /** @type {Actor.Stored} */ (held) }),
    rolls: [/** @type {Roll} */ (roll)],
    content: renderRollCard({
      title,
      subtitle: actor.name,
      sections: [{
        rows: [{
          name: actor.name, total, target, detail: source, trace: traceLine(roll), decided: naturalDecidedLine({ natural, total, target, success: success === true }) ?? "", changed,
          outcome: game.i18n.localize(success ? "ACKS.Success" : "ACKS.Failure"), emphasis: success ? "success" : "failure",
        }],
      }],
    }),
  });
  if (!success) await loseToSave(/** @type {Actor.Implementation} */ (held));
  return true;
}

/**
 * Roll a formula from a sheet's row and post it with its flavor and what was changed.
 * @param {Actor.Stored} actor
 * @param {{id: string, title: string, formula: string, modifier?: number, target?: number | null, least?: number | null, data?: Record<string, unknown>, flavor?: (target: number | null) => string, event: unknown}} opts
 *   `id` names the saved change on the actor; `least` is the lowest total the roll may give; `flavor` is the title unless given
 * @returns {Promise<number | null>} the total, null where nothing was rolled
 */
export async function pressFormula(actor, { id, title, formula, modifier = 0, target = null, least = null, data = {}, flavor = () => title, event }) {
  const edit = await askThrow({ title, name: actor.name, source: Roll.replaceFormulaData(formula, data), modifier, target, holder: actor, id, event });
  if (!edit) return null;
  const thrown = editedThrow({ modifier, target }, edit, savedChange(actor, id));
  const floored = least === null ? null : `max(${[formula, modifier, thrown.by].filter(Boolean).join(" + ")}, ${least})`;
  const { roll, total } = await rollThrow(floored ? { formula: floored, asked: null, data } : { formula, parts: [modifier], asked: thrown.asked, data });
  await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: [flavor(thrown.target), esc(thrown.changed)].filter(Boolean).join("<br>") });
  return total;
}

/**
 * Roll an actor's initiative: through the tracker where it stands in the fight, whose own row changes the result, else by itself.
 * @param {Actor.Stored} actor
 * @param {string} fallback  the formula where core's config names none
 * @param {unknown} event
 * @returns {Promise<boolean>}
 */
export async function pressInitiative(actor, fallback, event) {
  // A token's synthetic actor answers for its own token's combatant, a linked actor for its own
  // (the world actor's sheet leaves out the combatants of unlinked tokens, as `Actor#rollInitiative` does).
  const combatants = (game.combat?.getCombatantsByActor(actor) ?? []).filter((c) => actor.isToken || c.actor === actor);
  if (combatants.length > 0) {
    if (asksBoard(event)) notifyGuidance("info", loc("trackerInitiative"));
    else await game.combat?.rollInitiative(combatants.map((c) => c.id));
    return true;
  }
  const { initiative } = /** @type {{initiative?: {formula?: string | null}}} */ (CONFIG.Combat);
  await pressFormula(actor, { id: "initiative", title: game.i18n.localize("ACKS.Initiative"), formula: (initiative?.formula ?? "") || fallback, data: actor.getRollData(), event });
  return true;
}

/**
 * Roll an actor's surprise die with its own modifier; no threshold is stated. With no die imported (RR p. 282) nothing is rolled.
 * @param {Actor.Stored} actor
 * @param {string} side  `others`, or `avoid`
 * @param {unknown} event
 * @returns {Promise<boolean>}
 */
export async function pressSurprise(actor, side, event) {
  await ensure("fightTables", ["surpriseRoll"]);
  const { die } = /** @type {{die?: string}} */ (optTable("fightTables", "surpriseRoll") ?? {});
  if (!die) {
    notifyGuidance("info", loc("surpriseMissing"));
    return false;
  }
  const others = side === "others";
  const { surprise } = /** @type {{surprise?: {surpriseothers?: unknown, avoidsurprise?: unknown}}} */ (/** @type {unknown} */ (actor.system));
  const modifier = toNum(others ? surprise?.surpriseothers : surprise?.avoidsurprise);
  await pressFormula(actor, { id: others ? "surprise-others" : "surprise-avoid", title: game.i18n.localize(others ? "ACKS.SurpriseOthers" : "ACKS.AvoidSurprise"), formula: die, modifier, event });
  return true;
}

/**
 * Roll a creature's hit dice, never under one.
 * @param {Actor.Stored} actor
 * @param {{keep: boolean, event: unknown}} opts  `keep` writes the total as its hit points
 * @returns {Promise<boolean>} whether they were rolled
 */
export async function pressHitDice(actor, { keep, event }) {
  const { hp } = /** @type {{hp: {hd?: string}}} */ (/** @type {unknown} */ (actor.system));
  if (!hp.hd) return false;
  const total = await pressFormula(actor, { id: "hit-dice", title: game.i18n.localize("ACKS.roll.hd"), formula: hp.hd, least: 1, event });
  /** @type {Record<string, unknown>} */
  const points = { "system.hp.max": total, "system.hp.value": total };
  if (total !== null && keep) await actor.update(points);
  return total !== null;
}

/**
 * Roll the number of a creature appearing on one ground.
 * @param {Actor.Stored} actor
 * @param {"dungeon" | "wilderness"} ground
 * @param {string} type  the ground's word
 * @param {unknown} event
 * @returns {Promise<boolean>}
 */
export async function pressAppearing(actor, ground, type, event) {
  const { details } = /** @type {{details: {appearing: {d: string, w: string}}}} */ (/** @type {unknown} */ (actor.system));
  await pressFormula(actor, { id: `appearing-${ground}`, title: game.i18n.format("ACKS.roll.appearing", { type }), formula: ground === "wilderness" ? details.appearing.w : details.appearing.d, event });
  return true;
}
