// @ts-check
/* global game, Hooks */
/**
 * What a fleeing character drops for its pursuers (RR p. 308): goods set down
 * in a fight are read as the dropper's turn ends, or as they land where that
 * turn has passed, and where the dropper ran or retreated a card asks a save for each enemy the drop may stop. Treasure asks
 * the ones it is worth the experience of, rations ask every one, and the card
 * says which, since only the Judge knows who wants treasure and who is hungry.
 *
 * A failed save writes nothing: the row says the creature stops. With the
 * save's figure not imported the card names no save, and the Judge calls it.
 */
import { automated } from "../lib/automations.mjs";
import { LANG, MODULE_ID } from "./constants.mjs";
import { attackerToken } from "./attack-row.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { RATION_PATTERN } from "../formation/constants.mjs";
import { areEnemies } from "../lib/actor-read.mjs";
import { STATUS_RUNNING, TURN_ENDED_HOOK } from "../lib/constants.mjs";
import { nameSeen } from "../lib/engagement.mjs";
import { outOfFight } from "../lib/hp-logic.mjs";
import { isCurrency, stackCountOf } from "../lib/item-model.mjs";
import { itemWorthTrue } from "../lib/item-worth.mjs";
import { coinTotalGC } from "../lib/money-logic.mjs";
import { isScattered } from "../lib/place.mjs";
import { GROUND_FLAG, isGroundPile } from "../lib/place-kind.mjs";
import { xpValueOf } from "../lib/monster-xp.mjs";
import { citeOf, ensure, optTable } from "../lib/tables.mjs";
import { isPrimaryGM, makeLoc, numOrNull, tenths } from "../lib/util.mjs";

/** @typedef {{building?: boolean, ownerUuid?: string}} GroundMark */

/** The `equipment` table of the save's modifier. */
const BAIT_TABLE = "droppedBait";
/** The card kind this feature registers its outcome for. */
const BAIT_KIND = "droppedBait";
const BAIT_SAVE = "paralysis";
const FLEEING = Object.freeze([STATUS_RUNNING, "retreating"]);
const BAIT_PREFIX = `${LANG}.bait`;
const loc = makeLoc(BAIT_PREFIX);

/**
 * The piles set down since their droppers' last turn ended, by the dropper's
 * uuid. Held on the primary Judge's client alone: a reload forgets a drop made
 * earlier in the same turn.
 * @type {Map<string, Actor.Implementation[]>}
 */
const dropped = new Map();

/**
 * What a pile is worth in gp, and whether there are rations in it.
 * @param {Actor.Implementation} pile
 * @returns {{worth: number, food: boolean}}
 */
function readPile(pile) {
  const items = /** @type {Item.Implementation[]} */ (/** @type {unknown} */ (pile.items.contents));
  const goods = items.filter((item) => !isCurrency(item));
  const worth = goods.reduce((sum, item) => sum + (itemWorthTrue(item) ?? 0) * Number(stackCountOf(item)), coinTotalGC(items.filter((item) => isCurrency(item))));
  return { worth, food: goods.some((item) => RATION_PATTERN.test(item.name)) };
}

/**
 * The enemies still up that a drop may stop.
 * @param {Combat.Implementation} combat
 * @param {TokenDocument.Implementation} from
 * @param {{worth: number, food: boolean}} drop
 * @returns {{key: string, name: string}[]}
 */
function tempted(combat, from, { worth, food }) {
  const fighters = /** @type {{contents: Combatant.Implementation[]}} */ (/** @type {unknown} */ (combat.combatants)).contents;
  return fighters.flatMap((fighter) => {
    const { token, actor } = fighter;
    const down = outOfFight(/** @type {Parameters<typeof outOfFight>[0]} */ (/** @type {unknown} */ (fighter)));
    if (!token?.uuid || !actor || fighter.hidden || down || areEnemies(from, token) !== true) return [];
    const xp = xpValueOf(actor);
    const wants = food || (xp !== null && worth > 0 && worth >= xp);
    return wants ? [{ key: token.uuid, name: nameSeen(token) ?? token.name }] : [];
  });
}

/**
 * A dropper's turn ended: post the card where they fled and an enemy may stop.
 * @param {Combat.Implementation} combat
 * @param {Actor.Implementation} dropper
 * @param {Actor.Implementation[]} piles
 */
async function offerBait(combat, dropper, piles) {
  const from = attackerToken(dropper);
  if (!from || FLEEING.every((id) => !dropper.statuses.has(id))) return;
  const read = piles.map(readPile);
  const drop = { worth: read.reduce((sum, { worth }) => sum + worth, 0), food: read.some(({ food }) => food) };
  const subjects = tempted(combat, from, drop);
  if (subjects.length === 0) return;
  await ensure(RULEDATA_DOC, [BAIT_TABLE]);
  const saveMod = numOrNull(/** @type {{save?: unknown} | null} */ (optTable(RULEDATA_DOC, BAIT_TABLE) ?? null)?.save);
  const { postOutcomeCard } = await import("../lib/item-run.mjs");
  await postOutcomeCard({
    kind: BAIT_KIND,
    title: loc("title"),
    subtitle: loc("subtitle", { name: dropper.name, worth: tenths(drop.worth) }),
    subjects,
    saveName: saveMod === null ? "" : BAIT_SAVE,
    saveMod,
    facts: { saveMagical: false, food: drop.food, unread: saveMod === null, cite: citeOf(RULEDATA_DOC, BAIT_TABLE) ?? loc("cite") },
    speakerActorUuid: dropper.uuid ?? "",
  });
}

/** @type {(...args: Parameters<typeof offerBait>) => void} `offerBait`, a failure written to the console */
const offerOrReport = (...args) => {
  offerBait(...args).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | what a fleeing character dropped could not be offered`, error);
  });
};

/** What the card draws beyond the common save card. */
const VIEW = Object.freeze({
  lines: (/** @type {{food?: boolean, unread?: boolean, cite?: string}} */ card) => [loc(card.food ? "whoFood" : "whoTreasure", { cite: card.cite ?? "" }), ...(card.unread ? [loc("blank")] : [])],
  result: (/** @type {{cite?: string}} */ card, /** @type {{state?: string, saved?: boolean}} */ entry) =>
    (entry.state === "applied" ? { text: loc(entry.saved === true ? "ignores" : "stops"), tip: card.cite ?? "" } : null),
});

/** Register the bait card's outcome, which writes nothing, and what its card draws. */
export async function installBaitCard() {
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  const { registerOutcomeView } = await import("../lib/item-run-presenter.mjs");
  registerPressOutcome(BAIT_KIND, () => ({ records: [], names: [], life: "raised" }));
  registerOutcomeView(BAIT_KIND, VIEW);
}

/**
 * A pile landed: it waits for the end of its dropper's turn, or is read at once outside it.
 * @param {string} ownerUuid
 * @param {Actor.Implementation} pile
 */
function pileLanded(ownerUuid, pile) {
  const fights = /** @type {Combat.Implementation[]} */ (/** @type {unknown} */ (game.combats.contents)).filter((combat) => combat.started && combat.combatants.some(({ actor }) => actor?.uuid === ownerUuid));
  const [fight] = fights;
  const fighter = fight?.combatants.find(({ actor }) => actor?.uuid === ownerUuid);
  if (!fight || !fighter?.actor) return;
  if (fights.some(({ combatant }) => combatant?.actor?.uuid === ownerUuid)) {
    dropped.set(ownerUuid, [...(dropped.get(ownerUuid) ?? []), pile]);
    return;
  }
  offerOrReport(fight, fighter.actor, [pile]);
}

/** Listen for goods set down, and for the end of their dropper's turn. */
export function registerBait() {
  Hooks.on("updateActor", automated("automateBait", (pile, changed) => {
    const flags = /** @type {Record<string, Record<string, GroundMark | undefined> | undefined> | undefined} */ (/** @type {unknown} */ (changed.flags));
    if (flags?.[MODULE_ID]?.[GROUND_FLAG]?.building !== false || !isPrimaryGM() || !isGroundPile(pile) || isScattered(pile)) return;
    const { ownerUuid } = /** @type {GroundMark} */ (/** @type {unknown} */ (pile.getFlag(MODULE_ID, GROUND_FLAG)));
    if (ownerUuid) pileLanded(ownerUuid, pile);
  }));
  Hooks.on(TURN_ENDED_HOOK, (/** @type {Combat.Implementation} */ combat, /** @type {string} */ combatantId) => {
    const actor = combat.combatants.get(combatantId)?.actor;
    const piles = dropped.get(actor?.uuid ?? "");
    if (!actor || !piles) return;
    dropped.delete(actor.uuid ?? "");
    offerOrReport(combat, actor, piles);
  });
}
