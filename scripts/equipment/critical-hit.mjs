// @ts-check
/* global Hooks, Roll, fromUuidSync */
/**
 * What a critical hit asks after its doubled dice (JJ 391-392). The ACKS system's
 * own Critical Hits setting finds the hit and doubles the dice; this posts the
 * target's save, read with the two creatures' sizes, and a failed one throws for
 * the critical effect on the imported table and says what it is. The effect is
 * put on the target by hand: a player may swap it for another, and the table's
 * rows are the book's words.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { OPTIONAL_DOC } from "./large-attacker.mjs";
import { addSizePart } from "./maneuver-leaves.mjs";
import { isMonsterChassis } from "../lib/actor-read.mjs";
import { POST_ATTACK_HOOK } from "../lib/patches/attack-throw.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { signed } from "../lib/frame-model.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {{min: number, max: number, text: string}} EffectRow */
/** @typedef {{records: object[], names: string[], life: string}} Outcome */

/** The card kind this feature writes the outcome of. */
export const CRITICAL_KIND = "criticalHit";
const EFFECT_TABLE = "criticalHits";
const CRITICAL_PREFIX = `${LANG}.critical`;
const loc = makeLoc(CRITICAL_PREFIX);

/**
 * The effects of one column, each a stretch of the die.
 * @param {string} column  `character`, or `monster`
 * @returns {EffectRow[]}
 */
function effectRows(column) {
  const rows = /** @type {Record<string, unknown> | null} */ (optTable(OPTIONAL_DOC, EFFECT_TABLE) ?? null)?.[column];
  return (Array.isArray(rows) ? /** @type {Record<string, unknown>[]} */ (rows) : []).flatMap(({ min, max, text }) => {
    const from = numOrNull(min);
    const to = numOrNull(max);
    return from !== null && to !== null && typeof text === "string" ? [{ min: from, max: to, text }] : [];
  });
}

/**
 * The column a target is read in: a combatant fighting with natural weapons and hide, or one with arms and armor.
 * @param {Actor.Implementation} target
 * @returns {string}
 */
const columnOf = (target) => (isMonsterChassis(target) ? "monster" : "character");

/**
 * Throw for the critical effect and post it, with the whole column to pick another from.
 * @param {Actor.Implementation} target
 * @param {string} attacker  the attacker's name
 */
async function throwEffect(target, attacker) {
  await ensure(OPTIONAL_DOC, [EFFECT_TABLE]);
  const rows = effectRows(columnOf(target));
  const { renderRollCard } = await import("../lib/roll-card.mjs");
  const { postInChatMode } = await import("../lib/roll-audience.mjs");
  const most = Math.max(0, ...rows.map((r) => r.max));
  const roll = most ? await new Roll(`1d${most}`).evaluate() : null;
  const drawn = rows.find((r) => roll && r.min <= roll.total && roll.total <= r.max);
  const content = renderRollCard({
    title: loc("effectTitle", { target: target.name }),
    subtitle: loc("cite"),
    sections: roll && drawn ? [{ rows: [{ name: target.name, total: roll.total, outcome: drawn.text, emphasis: "neutral" }] }] : [],
    lines: drawn ? [esc(loc("byHand")), esc(loc("others", { list: rows.map((r) => r.text).join(", ") }))] : [esc(loc("import"))],
  });
  await postInChatMode(/** @type {ChatMessage.CreateData} */ (/** @type {unknown} */ ({ content, speaker: { alias: attacker }, rolls: roll ? [roll] : [] })));
}

/**
 * The writer of the save card's outcome: a failed save throws for the effect and writes nothing itself.
 * @param {{phase?: string, saved?: boolean, card?: {attackerUuid?: string}, actor?: Actor.Implementation}} [press]
 * @returns {Promise<Outcome>}
 */
async function criticalOutcome({ phase, saved, card, actor } = {}) {
  if (phase === "verdict" && saved === false && actor) {
    const attacker = /** @type {{name?: string | null} | null} */ (fromUuidSync(card?.attackerUuid ?? ""));
    await throwEffect(actor, attacker?.name ?? "");
  }
  return { records: [], names: [], life: "raised" };
}

/**
 * The save a critical hit asks of its target, or null where the hit was none or struck no token.
 * @param {Actor.Implementation} attacker
 * @param {{target?: TokenDocument.Implementation | null, item?: Item.Implementation | null}} ctx
 * @param {{resolution?: {isCritical?: boolean}}} outcome
 * @returns {object | null}
 */
export function criticalCard(attacker, { target, item }, outcome) {
  if (outcome.resolution?.isCritical !== true || !target?.uuid || !target.actor) return null;
  /** @type {import("./maneuver-leaves.mjs").SaveMods} */
  const mods = { targetSaveMod: 0, saveParts: [] };
  const read = addSizePart(mods, { actor: attacker, target: target.actor, maneuver: {} });
  const mod = read && mods.targetSaveMod ? mods.targetSaveMod : null;
  return {
    kind: CRITICAL_KIND,
    itemUuid: item?.uuid ?? "",
    title: loc("title", { attacker: attacker.name, target: target.name }),
    subtitle: loc("cite"),
    subjects: [{ key: target.uuid, name: target.name }],
    saveName: read ? "paralysis" : "",
    saveMod: mod,
    facts: { attackerUuid: attacker.uuid, saveMagical: false, ...(mod === null ? {} : { saveLabel: loc("saveLabel", { size: signed(mod) }) }) },
    speakerActorUuid: attacker.uuid,
  };
}

/** Listen for critical hits and take the save card's outcome. */
export async function installCriticalHit() {
  Hooks.on(/** @type {Hooks.HookName} */ (POST_ATTACK_HOOK), /** @type {(...args: never[]) => void} */ ((/** @type {Actor.Implementation} */ actor, /** @type {Parameters<typeof criticalCard>[1]} */ ctx, /** @type {Parameters<typeof criticalCard>[2]} */ outcome) => {
    const card = actor.isOwner ? criticalCard(actor, ctx, outcome) : null;
    if (!card) return;
    import("../lib/item-run.mjs").then(({ postOutcomeCard }) => postOutcomeCard(/** @type {Parameters<typeof postOutcomeCard>[0]} */ (card))).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a critical hit's save could not be posted`, error);
    });
  }));
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  registerPressOutcome(CRITICAL_KIND, criticalOutcome, { tables: (target) => [`${OPTIONAL_DOC}.${EFFECT_TABLE}.${columnOf(/** @type {Actor.Implementation} */ (target))}`] });
}
