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
import { getMemberActor, hasEndurance, memberOwnToken, realMembers } from "./formation-model.mjs";
import { holdsCastings, restCastings } from "../classes/casting.mjs";
import { healRestDay, stashReader } from "./rest-healing.mjs";
import { restDieCite } from "../lib/heal-rate.mjs";
import { sheltered } from "./provision-day.mjs";
import { headOf } from "./camp-head.mjs";
import { addSighting } from "./sightings.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects } from "./weather-effects.mjs";
import {
  armourSleepThrow, donRounds, enduranceAllowance, fatigueOf, fatigueStep, restfulNight,
} from "../lib/fatigue.mjs";
import { borneWeight6 } from "../lib/capacity.mjs";
import { holdsAbility } from "../lib/capabilities.mjs";
import { STONE } from "../lib/item-model.mjs";
import { conditionStacksOf, setConditionStacks } from "../lib/status-effects.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToTable } from "../lib/roll-audience.mjs";
import { abilityMod } from "../lib/actor-read.mjs";
import { makeLoc } from "../lib/util.mjs";
import { autoVerdict, rollThrow } from "../lib/throws.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The actor flag holding a body's fatigue ladder: it travels with the actor, not the party. */
export const FATIGUE_FLAG = "fatigue";

const LABOR = /\blabou?r\b/i;

const oneDecimal = (n) => Math.round((Number(n) || 0) * 10) / 10;

/** The lang key naming one reason a night was not restful. */
const nightReason = (key) => loc(`rest.reason.${key}`);

/** The lang key naming one reason fatigue moved. */
const fatigueReason = (key) => loc(`rest.fatigue.${key}`);

/**
 * What a day of rest did for one body's hit points, as the card's words: the
 * die rolled and where it came from: a rate typed on the character, the page the
 * imported die was read from (a Judge's own die names none), or the system's own
 * base healing rate.
 */
function healingNote(healing) {
  if (healing.status === "barred") return loc("rest.healing.barred", { why: loc(`rest.healing.why.${healing.why}`) });
  if (healing.status !== "healed") return loc(`rest.healing.${healing.status}`);
  const cite = healing.source === "imported" ? restDieCite() : null;
  const key = healing.source === "typed" ? "healedTyped" : healing.source === "system" ? "healedSystem" : cite ? "healed" : "healedSet";
  return loc(`rest.healing.${key}`, {
    roll: healing.roll, die: healing.die, before: healing.before, after: healing.after, cite,
  });
}

/**
 * One card row for one body's night; the detail cell joins the armour throw, why
 * the night was not restful, and why the fatigue stacks moved.
 */
function rowOf(result) {
  const detail = [];
  if (result.armour) {
    detail.push(loc("rest.armourThrow", { roll: result.armour.roll, stone: oneDecimal(result.armour.stone) }));
  }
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
 * @returns {Promise<"restored"|"already"|"kept"|"stash"|null>} the card's note for the row,
 *   null where the body has no castings or was already handled
 */
async function nightCastings(member, actor, restful, seen) {
  const own = memberOwnToken(member);
  const target = own ? (own.actor ?? null) : actor;
  if (!target) return (await holdsCastings(actor)) ? "stash" : null;
  const key = target.uuid ?? target.id;
  if (seen.has(key)) return null;
  seen.add(key);
  if (!restful) return (await holdsCastings(target)) ? "kept" : null;
  const { status } = await restCastings(target, { by: "night" });
  return status === "restored" || status === "already" ? status : null;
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
 * @param {{kind?: string}} today.day  the day's kind
 * @param {number|null} [today.dayNo]  the closing day's number, which the feed files the night under (the record has already left it)
 * @param {Record<string, object>} today.heads  the night's answers by `member.actorId`
 *   (`camp-head.mjs`): each body reads its own fire, armour and going without sleep
 * @returns {Promise<Array<object>|null>} one result per body, or null when nothing ran
 */
export async function runRestNight(formation, { weather = {}, ground = "", day = {}, heads = {}, dayNo = null } = {}) {
  if (!game.user?.isGM) return null;
  const bodies = realMembers(formation ?? {}).map((member) => ({ member, actor: getMemberActor(member) })).filter((b) => b.actor);
  if (!bodies.length) return null;

  const fx = weatherEffects(conditionsOf(weather ?? {}), { terrain: ground });
  const results = [];
  const seen = new Set();
  const healed = new Set();
  const rolls = [];
  const stash = stashReader(formation?.id);
  for (const { member, actor } of bodies) {
    const warm = sheltered(actor);
    const head = headOf(heads?.[member.actorId]);
    let armour = null;
    if (head.armour) {
      const { total: roll, natural } = await rollThrow();
      // No proficiency governs the sleeper's throw, so only the failing edge can speak.
      armour = { stone: borneWeight6(actor) / STONE, roll, auto: autoVerdict(natural, { proficient: false }) };
    }
    const night = restfulNight({
      noSleep: head.noSleep, rest: fx.rest, atHeatSource: head.fire, sheltered: warm, armour,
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
      labor,
      allowance,
      stacks: before,
    });
    await actor.setFlag(MODULE_ID, FATIGUE_FLAG, step.state);
    await setConditionStacks(actor, "fatigued", step.stacks);

    let castings = null;
    try {
      castings = await nightCastings(member, actor, night.restful, seen);
    } catch (err) {
      console.error(`${MODULE_ID} | ${actor.name}'s castings could not be restored; the night goes on`, err);
    }

    // A dedicated day of rest, never the night alone, is what heals the body.
    let healing = null;
    if (day?.kind === "camp") {
      try {
        healing = await healRestDay({ formation, member, actor, seen: healed, stash });
        if (healing?.rolls) rolls.push(...healing.rolls);
      } catch (err) {
        console.error(`${MODULE_ID} | ${actor.name}'s day of rest could not heal; the night goes on`, err);
      }
    }

    results.push({
      castings,
      healing,
      actorId: actor.id,
      name: actor.name,
      restful: night.restful,
      nightReasons: night.reasons,
      armour: armour ? { ...armourSleepThrow(armour), donRounds: donRounds(armour.stone) } : null,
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
