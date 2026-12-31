/* global game, Roll */
/**
 * A night's rest, applied: whether each body slept well, and where that leaves
 * its fatigue (RR 277-279).
 *
 * [lib/fatigue.mjs](../lib/fatigue.mjs) holds the ladder and is pure; this is
 * the impure half that reads each member, throws the armoured sleeper's die,
 * writes the body's fatigue state and the Fatigued condition, restores a
 * restful body's castings, heals the bodies of a day of rest (`rest-healing.mjs`),
 * and tells the table on one card, a line of which the feed keeps (`sightings.mjs`). It runs after the day closes, on the day's own
 * sky: `closeDay` captures the weather, the ground and each head's answers BEFORE
 * the end of the day advances them, and passes them in. A body's fatigue is a flag on the
 * actor, like its hunger.
 */
import { MODULE_ID } from "./constants.mjs";
import { getMemberActor, hasEndurance, memberOwnToken, realMembers, restsAwake } from "./formation-model.mjs";
import { holdsCastings, restCastings, sleepNeed } from "../classes/casting.mjs";
import { healRestDay } from "./rest-healing.mjs";
import { careNote, restCare } from "./healers.mjs";
import { nightEdits, sleepInArmour } from "./night-throws.mjs";
import { restDieCite } from "../lib/heal-rate.mjs";
import { sheltered } from "./provision-day.mjs";
import { headOf } from "./camp-head.mjs";
import { addSighting } from "./sighting-store.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects } from "./weather-effects.mjs";
import {
  armourSleepThrow, donRounds, enduranceAllowance, fatigueOf, fatigueStep, restfulNight,
} from "../lib/fatigue.mjs";
import { holdsAbility } from "../lib/capabilities.mjs";
import { conditionStacksOf, setConditionStacks } from "../lib/status-effects.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToTable } from "../lib/roll-audience.mjs";
import { abilityMod } from "../lib/actor-read.mjs";
import { makeLoc, tenths } from "../lib/util.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The actor flag holding a body's fatigue ladder: it travels with the actor, not the party. */
export const FATIGUE_FLAG = "fatigue";

const LABOR = /\blabou?r\b/i;

/** The lang key naming one reason a night was not restful. */
const nightReason = (key) => loc(`rest.reason.${key}`);

/** The lang key naming one reason fatigue moved. */
const fatigueReason = (key) => loc(`rest.fatigue.${key}`);

/**
 * What `healRestDay` answers for one body.
 * @typedef {{status: string, why?: string, source?: string, roll?: number, die?: string, before?: number, after?: number,
 *   care?: {roll: number, die: string, name: string, cite: string}|null,
 *   comfort?: {by: string, name: string, times: number, cite: string, points: number}|null, changed?: string}} RestHealing
 */

/**
 * What a day of rest did for one body's hit points, as the card's words: the
 * die rolled and where it came from: a rate typed on the character, the page the
 * imported die was read from (a Judge's own die names none), or the system's own
 * base healing rate.
 * @param {RestHealing} healing  `healRestDay`'s result
 * @returns {string}
 */
function healingNote(healing) {
  if (healing.status === "barred") return loc("rest.healing.barred", { why: loc(`rest.healing.why.${healing.why}`) });
  if (healing.status !== "healed") return loc(`rest.healing.${healing.status}`);
  const cite = healing.source === "imported" ? restDieCite() : null;
  const key = healing.source === "typed" ? "healedTyped" : healing.source === "system" ? "healedSystem" : cite ? "healed" : "healedSet";
  return loc(`rest.healing.${key}`, {
    roll: healing.roll, die: healing.die, before: healing.before, after: healing.after, cite,
  }) + careNote(healing) + (healing.changed ? `; ${healing.changed}` : "");
}

/**
 * One card row for one body's night; the detail cell joins the armour throw, why
 * the night was not restful, and why the fatigue stacks moved.
 * @param {{name: string, restful: boolean, meditated: boolean, nightReasons: string[], reasons: string[], stacks: number,
 *   armour: {roll: number, stone: number|null, changed?: string}|null, castings: string|null, healing: RestHealing|null}} result
 */
function rowOf(result) {
  const detail = [];
  if (result.armour) {
    detail.push(loc("rest.armourThrow", { roll: result.armour.roll, stone: tenths(Number(result.armour.stone) || 0) }));
    if (result.armour.changed) detail.push(result.armour.changed);
  }
  if (result.meditated) detail.push(loc("rest.meditated"));
  if (!result.restful) detail.push(result.nightReasons.map(nightReason).join(", "));
  if (result.reasons.length) detail.push(result.reasons.map(fatigueReason).join(", "));
  if (result.castings) detail.push(loc(`rest.castings.${result.castings}`));
  if (result.healing) detail.push(healingNote(result.healing));
  return {
    name: result.name,
    total: result.stacks,
    detail: detail.join(" - "),
    outcome: loc(result.restful ? "rest.restful" : "rest.restless"),
    emphasis: result.restful ? "success" : "failure",
  };
}

/**
 * What the night does for one body's castings (RR ch. 5): a restful night
 * restores them through `restCastings`, the one owner. An unlinked member's
 * castings are their own token's, so a live token's actor is restored and a
 * stashed one (plain token data) is left as it is. Each actor is handled once,
 * whichever members share it.
 *
 * @returns {Promise<"restored"|"already"|"short"|"kept"|"stash"|null>} the card's note for the row,
 *   null where the body has no castings or was already handled
 */
async function nightCastings(member, actor, restful, seen, /** @type {import("../classes/sleep-logic.mjs").Span[]|null} */ slept) {
  const own = memberOwnToken(member);
  const target = own ? (own.actor ?? null) : actor;
  if (!target) return (await holdsCastings(actor)) ? "stash" : null;
  const key = target.uuid ?? target.id;
  if (seen.has(key)) return null;
  seen.add(key);
  if (!restful) return (await holdsCastings(target)) ? "kept" : null;
  const { status } = await restCastings(target, { by: "night", slept, rule: sleepNeed() });
  return status === "none" ? null : status;
}

/**
 * Walk every member through the night and post the result.
 *
 * Inputs are the closing day's, captured before the end of the day moved the
 * sky on. GM only; nothing happens for a formation with no members.
 *
 * @param {object} formation
 * @param {object} today
 * @param {object} today.weather   the day's weather (`travelOf(...).weather`)
 * @param {string} today.ground    the terrain the camp stood on
 * @param {{kind?: string, strenuous?: boolean}} today.day  the day's kind, and `strenuous` false for one that tires nobody
 * @param {number|null} [today.dayNo]  the closing day's number, which the feed files the night under (the record has already left it)
 * @param {Record<string, object>} today.heads  the night's answers by `member.actorId`
 *   (`camp-head.mjs`): each body reads its own fire, armour and going without sleep
 * @param {string[]} [today.lines]  what the day's meals came to (`toldOf`), printed under the rows
 * @param {import("../lib/throw-dialog.mjs").ThrowEdits} [today.edits]  what a hand changed on the night's board (`askNight`)
 * @param {import("../classes/sleep-logic.mjs").Span[]|null} [today.slept]  the sleep the table counted, which castings return by; null for a night nobody counted
 * @param {boolean} [today.broken]  the rest was interrupted for more than a turn, so nobody heals
 * @param {boolean} [today.awake]  nobody slept, whatever the heads say
 * @returns {Promise<Array<object>|null>} one result per body, or null when nothing ran
 */
export async function runRestNight(formation, { weather = {}, ground = "", day = {}, heads = {}, dayNo = null, edits = {}, lines = [], slept = null, broken = false, awake = false } = {}) {
  if (!game.user?.isGM) return null;
  const bodies = realMembers(formation ?? {}).map((member) => ({ member, actor: getMemberActor(member) })).filter((b) => b.actor);
  if (!bodies.length) return null;

  const fx = weatherEffects(conditionsOf(weather ?? {}), { terrain: ground });
  const results = [];
  const seen = new Set();
  const healed = new Set();
  const rolls = [];
  // Read before the first body heals, so a patient healed on the way frees no healer.
  const careFor = restCare(formation, heads, day);
  for (const { member, actor } of /** @type {{member: {actorId: string}, actor: Actor}[]} */ (bodies)) {
    const warm = sheltered(actor, formation);
    const head = headOf(heads?.[member.actorId]);
    const edit = nightEdits(edits, member.actorId);
    const armour = head.armour ? await sleepInArmour(actor, edit.sleep) : null;
    const meditated = !awake && head.noSleep && restsAwake(actor);
    const night = restfulNight({
      noSleep: awake || (head.noSleep && !meditated), rest: fx.rest, atHeatSource: head.fire, sheltered: warm, armour,
    });

    const labor = holdsAbility(actor, "kw:labor", LABOR);
    const endurance = hasEndurance(actor);
    const allowance = enduranceAllowance({
      endurance, labor, conBonus: abilityMod(actor, "con"),
    }) ?? 0;

    const before = conditionStacksOf(actor, "fatigued");
    const step = fatigueStep(fatigueOf(actor.getFlag(MODULE_ID, FATIGUE_FLAG)), {
      dayKind: day?.kind ?? "march",
      restful: night.restful,
      forcedMarch: day?.kind === "forced",
      strenuous: day.strenuous !== false,
      labor,
      allowance,
      stacks: before,
    });
    await actor.setFlag(MODULE_ID, FATIGUE_FLAG, step.state);
    await setConditionStacks(actor, "fatigued", step.stacks);

    let castings = null;
    try {
      castings = await nightCastings(member, actor, night.restful, seen, slept);
    } catch (error) {
      console.error(`${MODULE_ID} | ${actor.name}'s castings could not be restored; the night goes on`, error);
    }

    // A dedicated day of rest, never the night alone, is what heals the body.
    let healing = null;
    if (day?.kind === "camp") {
      try {
        healing = await healRestDay({ formation, member, actor, seen: healed, broken, edit: edit.heal, ...careFor(member) });
        if (healing?.rolls) rolls.push(...healing.rolls);
      } catch (error) {
        console.error(`${MODULE_ID} | ${actor.name}'s day of rest could not heal; the night goes on`, error);
      }
    }

    results.push({
      castings,
      healing,
      actorId: actor.id,
      name: actor.name,
      restful: night.restful,
      meditated,
      nightReasons: night.reasons,
      armour: armour ? { ...armourSleepThrow(armour), changed: armour.changed, donRounds: donRounds(armour.worn) } : null,
      sheltered: warm,
      before,
      stacks: step.stacks,
      reasons: step.reasons,
      unpriced: step.unpriced,
    });
  }

  const armoured = results.filter((r) => r.armour);
  const footnote = armoured
    .filter((r) => r.armour.donRounds != null)
    .map((r) => loc("rest.donRounds", { name: r.name, rounds: r.armour.donRounds }))
    .join("; ");
  const message = await postToTable({
    rolls,
    speaker: { alias: loc("rest.speaker") },
    content: renderRollCard({
      title: loc("rest.title"),
      subtitle: formation?.name ?? "",
      sections: [{ rows: results.map(rowOf) }],
      ...(lines.length > 0 ? { lines } : {}),
      footnote: footnote || undefined,
      labels: { total: loc("rest.colFatigue"), result: loc("rest.colNight") },
    }),
  });
  await addSighting(formation, {
    kind: "weather",
    summary: "rest",
    data: { rows: results.map((r) => ({ name: r.name, restful: r.restful })) },
    messageId: message?.id ?? null,
    day: dayNo,
  });
  return results;
}
