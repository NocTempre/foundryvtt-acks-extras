/* global game, Roll, ui */
import { ladderLevel } from "../lib/actor-read.mjs";
import { makeLoc } from "../lib/util.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { MODULE_ID } from "./constants.mjs";
import { itemHasCapability, overrideFor } from "./ability-bridge.mjs";
import { getMemberActor, hasAbility, isDown, isHurried, updateFormation } from "./formation-model.mjs";
import { bashStrPart } from "./doors.mjs";
import { mappersOf } from "./mapping.mjs";
import { isAutoFail, isAutoSucceed } from "../lib/throws.mjs";
import { advanceRounds, advanceTurns } from "./turn-engine.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { rollMath, subjectOf } from "../lib/conditions.mjs";
import { measures, rollsOf, autoText } from "../abilities/ability-rolls.mjs";
import { adventuringThrow, skillThrow } from "../abilities/adventuring-throw.mjs";

export { hasAbility };

/**
 * Party rolls pulled from the character sheets, not generic dice.
 *
 * Each member's target is the abilities' own figure for the throw, before the
 * creature's conditions, which this file applies once as a named part: a
 * matching ability item's throw named by `rollKey` (`skillThrow`), else the
 * character's Adventuring figure (`adventuringThrow`). Candidates, the Judge's
 * Throw bonus, the once-per-turn limit, the time a check costs and the Strength
 * a bash adds are this file's; no figure and no ability's name is.
 *
 * Searching and listening throws are Judge-secret (RR p. 265), so results post
 * as one GM-whispered card rather than public per-member cards.
 */

/**
 * The party checks, keyed by check. Each entry holds what `resolveCheck`, the
 * roll and the skill audit read: the capability token, the flag key a binding
 * names, the name pattern, the Adventuring fallback (`advKey`, null where none
 * is permitted) and the time it costs (`consumesRound` or `consumesTurn`).
 * `judgeOnly` keeps a check off every player seat's controls and refuses a
 * seat's declaration of it; `mappersOnly` rolls it for the mappers who can work
 * (`mappersOf`) and no one else.
 */
export const PARTY_CHECKS = Object.freeze({
  listen: {
    flagKey: "listen",
    capability: "kw:listening",
    consumesRound: true, // 1 round to pause and listen
    label: "ACKS-FORMATION.rolls.listen",
    hint: "ACKS-FORMATION.rolls.listenHint",
    icon: "fa-ear-listen",
    advKey: "listening",
    pattern: /listen|hear\s*noise|eavesdrop/i,
    note: "ACKS-FORMATION.rolls.listenNote",
    oncePerTurn: true,
  },
  searchHasty: {
    flagKey: "search",
    capability: "kw:searching",
    blockedWhenHurried: true, // RR p. 263: no hasty searching at combat speed
    consumesRound: true, // hasty search takes 1 round
    label: "ACKS-FORMATION.rolls.searchHasty",
    hint: "ACKS-FORMATION.rolls.searchHastyHint",
    icon: "fa-magnifying-glass",
    advKey: null, // not permitted via Adventuring
    pattern: /search/i,
    rollKey: "hasty",
    note: "ACKS-FORMATION.rolls.searchHastyNote",
  },
  searchMethodical: {
    flagKey: "search",
    capability: "kw:searching",
    label: "ACKS-FORMATION.rolls.searchMethodical",
    hint: "ACKS-FORMATION.rolls.searchMethodicalHint",
    icon: "fa-magnifying-glass-plus",
    advKey: "searching",
    pattern: /search/i,
    rollKey: "methodical",
    note: "ACKS-FORMATION.rolls.searchMethodicalNote",
    consumesTurn: true,
  },
  dungeonbashing: {
    flagKey: "bash",
    capability: null, // no register node: dungeon bashing is an Adventuring throw
    consumesRound: true, // bashing a door takes 1 round
    label: "ACKS-FORMATION.rolls.bash",
    hint: "ACKS-FORMATION.rolls.bashHint",
    icon: "fa-door-open",
    advKey: "dungeonbashing",
    pattern: /dungeon\s*bash|open\s*doors?\b|force\s*open/i,
    strScaled: true, // the figure takes the thrower's Strength (`bashStrPart`), on a held skill's throw too
    note: "ACKS-FORMATION.rolls.bashNote",
  },
  /*
   * The two Trapbreaking columns are `solo`: configuration for `resolveCheck`
   * and the skill audit, driven by `trap-zone.mjs`, never a whole-party roll.
   */
  trapbreakHasty: {
    flagKey: "trapbreak",
    capability: "kw:trapbreaking",
    solo: true,
    consumesRound: true, // 1 round
    label: "ACKS-FORMATION.rolls.trapbreakHasty",
    hint: "ACKS-FORMATION.rolls.trapbreakHastyHint",
    icon: "fa-screwdriver-wrench",
    advKey: null, // not permitted via Adventuring (RR p. 267)
    pattern: /trap\s*break|trapbreaking|remove\s*traps?|disarm\s*traps?/i,
    rollKey: "hasty",
    note: "ACKS-FORMATION.rolls.trapbreakHastyNote",
  },
  trapbreakMethodical: {
    flagKey: "trapbreak",
    capability: "kw:trapbreaking",
    solo: true,
    label: "ACKS-FORMATION.rolls.trapbreakMethodical",
    hint: "ACKS-FORMATION.rolls.trapbreakMethodicalHint",
    icon: "fa-screwdriver-wrench",
    advKey: "trapbreaking", // a non-thief may try methodically, on the sheet's Adventuring target
    pattern: /trap\s*break|trapbreaking|remove\s*traps?|disarm\s*traps?/i,
    rollKey: "methodical",
    note: "ACKS-FORMATION.rolls.trapbreakMethodicalNote",
    consumesTurn: true,
  },
  tracking: {
    flagKey: "track",
    capability: "kw:tracking",
    label: "ACKS-FORMATION.rolls.tracking",
    hint: "ACKS-FORMATION.rolls.trackingHint",
    icon: "fa-paw",
    advKey: null, // proficients only (Tracking, RR p. 120)
    pattern: /tracking/i,
    note: "ACKS-FORMATION.rolls.trackingNote",
    consumesTurn: true,
  },
  /* The mapper's secret throw: the Judge rolls it, and the card is whispered to the Judges. */
  mapping: {
    flagKey: "mapping",
    capability: "kw:mapping",
    judgeOnly: true,
    mappersOnly: true,
    label: "ACKS-FORMATION.rolls.mapping",
    hint: "ACKS-FORMATION.rolls.mappingHint",
    icon: "fa-map",
    advKey: null, // proficients only (Mapping, RR p.114)
    pattern: /mapping/i,
    note: "ACKS-FORMATION.rolls.mappingNote",
    consumesTurn: true,
  },
});

const loc = makeLoc("ACKS-FORMATION");

/**
 * The eligibility gate party rolls apply BEFORE any route matching, exported so
 * the audit window reports what rollPartyCheck will do. A GM ruling from the
 * audit window outranks the per-item Skill checkbox in both directions; with no
 * ruling, an unchecked "Skill" withdraws the item from party rolls.
 */
export function skillGateAllows(item) {
  const ruling = overrideFor(item);
  if (ruling === false) return false;
  if (ruling !== true && item.getFlag?.(MODULE_ID, "isSkill") === false) return false;
  return true;
}

/**
 * Does an item matched only by name carry a throw to use? A stored sheet target,
 * or a throw that moves with level or rank (a ladder or a borrowed progression
 * resolves to zero or less at high level, so the sheet target alone would shut
 * it out).
 */
const nameMatchHasThrow = (item) =>
  Number(item.system?.rollTarget) > 0 ||
  rollsOf(item).some((roll) => !measures(roll) && roll.target && typeof roll.target === "object" && (roll.target.kind ?? "flat") !== "flat");

/**
 * All rollable ability items on the actor's sheet matching the check, by any of
 * three routes unioned (see docs/formation/DECISIONS.md, "Capability matching
 * is a union, not a fallback"): the check's capability token, an explicit
 * `checkKey` flag, or the name pattern.
 */
function skillCandidates(actor, cfg) {
  return actor.items.filter((i) => {
    if (i.type !== ITEM_TYPE.ability) return false;
    if (!skillGateAllows(i)) return false;

    if (cfg.capability && itemHasCapability(i, cfg.capability)) return true;

    // An explicit binding designates ANY item for this roll.
    const checkKey = i.getFlag?.(MODULE_ID, "checkKey");
    if (checkKey) return checkKey === cfg.flagKey;

    // A check registered by capability alone carries no name pattern, and
    // matches by name nothing.
    return !!cfg.pattern?.test?.(i.name) && nameMatchHasThrow(i);
  });
}

/** A part as a card prints it: signed, with a true minus, then its name. */
export const partText = (part) => `${part.value < 0 ? "−" : "+"}${Math.abs(part.value)} ${part.label}`;

/**
 * A check's parts as a tooltip prints them: each `partText`, followed by the
 * page its ability's import names when it has one, joined by commas. `extra`
 * holds parts already formatted, appended after the cited ones.
 *
 * @param {Array<{label: string, value: number, cite?: string}>} [parts] `resolveCheck`'s `parts`
 * @param {string[]} [extra]
 * @returns {string} "" with no parts
 */
export function citedParts(parts, extra = []) {
  return (parts ?? []).map((part) => `${partText(part)}${part.cite ? ` (${part.cite})` : ""}`).concat(extra).join(", ");
}

/**
 * A resolved check's source line with its pages: `check.source` followed by the
 * page of the throw that supplied the figure where it has one, then the
 * `citedParts`; the source alone when neither is there.
 *
 * @param {{source: string, cite?: string, parts?: Array<{label: string, value: number, cite?: string}>}} check `resolveCheck`'s result
 * @param {string[]} [extra] parts already formatted, appended after the cited ones
 */
export function citedSource(check, extra = []) {
  const source = check.cite ? `${check.source} (${check.cite})` : check.source;
  const cited = citedParts(check.parts, extra);
  return cited ? `${source}; ${cited}` : source;
}

/** A resolved check's figure as a control prints it: "14+", or the word for an automatic throw. */
export const checkLabel = (check) => (check.auto ? game.i18n.localize("ACKS-ABILITIES.roll.autoShort") : check.target == null ? "—" : `${check.target}+`);

/** The tooltip a resolved check's target carries: the target and where it came from, with each part's page; the spell, for an automatic one. */
export function checkTip(check, extra = []) {
  if (check.auto) return autoText({ record: check.record });
  // A figure left blank for want of an import carries its page alone.
  if (check.missing) return game.i18n.localize("ACKS-FORMATION.doors.page.bash");
  return game.i18n.format("ACKS-FORMATION.audit.checkTip", { target: `${check.target}+`, source: citedSource(check, extra) });
}

/**
 * The Used-for choices, one per `flagKey` a party check binds on, in
 * `PARTY_CHECKS` order: the first option is the unbound one. A flag is named by
 * its own `audit.flag.<flagKey>` string, never by one check's label, since one
 * binding serves every check that shares the flag (a search binding takes both
 * the hasty and the methodical search). The one list the audit window's selects
 * and an ability sheet's Skill tab both draw.
 *
 * @returns {Array<{value: string, label: string}>}
 */
export function usedForOptions() {
  const flags = [...new Set(Object.values(PARTY_CHECKS).map((cfg) => cfg.flagKey))];
  return [
    { value: "", label: game.i18n.localize("ACKS-FORMATION.audit.flagNone") },
    ...flags.map((value) => ({ value, label: game.i18n.localize(`ACKS-FORMATION.audit.flag.${value}`) })),
  ];
}

/**
 * What the creature's conditions do to a proficiency throw, as a signed bonus
 * (a penalty is negative); 0 with no conditions.
 */
export const conditionBonus = (actor) => rollMath("throw", subjectOf(actor)).total;

/**
 * The member's best skill throw for the check: of the candidates, the lowest
 * target, each read at the check's `rollKey` (the item's default throw where it
 * has none by that key) and lowered by the Judge's Throw bonus on the item. A
 * candidate with no figure, or one that is automatic or not open to the
 * character, is passed over, so it cannot shadow the Adventuring fallback.
 */
function bestSkill(actor, cfg, { auto = false } = {}) {
  let best = null;
  for (const item of skillCandidates(actor, cfg)) {
    const found = skillThrow(actor, item, cfg.rollKey ?? null, { fallback: true, auto });
    if (!found) continue;
    // A throw a spell made automatic needs no figure and beats every one that has one.
    if (found.auto) return { item, found, mod: 0, target: null, auto: found.auto };
    // The GM's flat throw adjustment (Skill tab): +N bonus = target N lower.
    const mod = Number(item.getFlag?.(MODULE_ID, "targetMod")) || 0;
    const target = found.target - mod;
    if (!best || target < best.target) best = { item, found, mod, target };
  }
  return best;
}

/**
 * Resolve one member's throw: `{target, source, cite?, bonus, parts, skilled, itemId?, rollKey?}` or null;
 * `cite` is the page of the throw that supplied the figure, absent for a stored one;
 * `itemId` and `rollKey` name the held ability and the throw of it that supplied the
 * figure, absent where an Adventuring figure did.
 *
 * A throw a spell record made automatic answers `auto` (the spell, its page)
 * with a null `target`, no parts and no bonus: nothing is rolled and the
 * creature's conditions do not apply. Only a caller that passes `auto` can act on
 * that; any other reads the character's own throw there. A figure that needs an
 * unimported one answers `missing` (its keys) with a null `target`: nothing is
 * rolled.
 *
 * The target is the abilities' own figure (`skillThrow`, else
 * `adventuringThrow`), bonuses included, with the thrower's Strength on a
 * `strScaled` check unless `strength` is false (a caller that itemizes it
 * itself), so the die is a bare d20 and `bonus`
 * is 0; the creature's conditions are applied once, here. `parts` itemizes what
 * moved the target, each `{label, value, cite?}` with a positive value lowering
 * it. With several matching skill items the lowest target is used.
 */
export function resolveCheck(actor, cfg, { auto = false, strength = true } = {}) {
  const loc = (key) => game.i18n.localize(`ACKS-FORMATION.${key}`);
  const abilityParts = (list) =>
    (list ?? []).filter((p) => p.kind !== "conditions").map(({ label, value, cite }) => ({ label, value, ...(cite ? { cite } : {}) }));
  let found = null;

  const best = bestSkill(actor, cfg, { auto });
  if (best?.auto) {
    return { target: null, auto: best.auto, source: best.item.name, parts: [], skilled: true, bonus: 0, record: best.found.record };
  }
  if (best) {
    const parts = abilityParts(best.found.parts);
    if (best.mod) parts.push({ label: loc("rolls.partThrowBonus"), value: best.mod });
    const level = ladderLevel(actor);
    const modTag = best.mod ? ` [${best.mod > 0 ? "+" : ""}${best.mod}]` : "";
    found = {
      target: best.target,
      itemId: best.item.id,
      rollKey: best.found.rollKey,
      source: (best.found.scaled ? `${best.item.name} (${game.i18n.format("ACKS-FORMATION.audit.levelTag", { level })})` : best.item.name) + modTag,
      ...(best.found.cite ? { cite: best.found.cite } : {}),
      parts,
      skilled: true,
    };
    // The thrower's Strength, as the Adventuring figure takes it (`bashStrPart`).
    if (cfg.strScaled && strength) {
      const str = bashStrPart(actor);
      if (str?.missing) return { target: null, missing: [str.missing], source: found.source, parts: [], skilled: true, bonus: 0 };
      if (str) {
        found.parts.push({ label: str.label, value: str.value, cite: str.cite });
        found.target -= str.value;
      }
    }
  } else if (cfg.advKey) {
    const adv = adventuringThrow(actor, cfg.advKey, { allow: skillGateAllows, auto, strength });
    const via = loc("rolls.viaAdventuring");
    const by = adv.source === "standIn" ? adv.standIn.name : adv.source === "skill" ? adv.skillName : "";
    // A figure a held skill supplied is a skill's throw whoever resolved it; a stored or stand-in figure is not.
    const heldSkill = adv.source === "skill";
    if (adv.auto) return { target: null, auto: adv.auto, source: by ? `${via} (${by})` : via, parts: [], skilled: heldSkill, bonus: 0, record: adv.record };
    if (adv.missing) return { target: null, missing: adv.missing, source: by ? `${via} (${by})` : via, parts: [], skilled: heldSkill, bonus: 0 };
    if (adv.target == null) return null;
    // The page is the throw's that supplied the figure; a stored figure is read off the sheet and names none.
    const cite = adv.source === "standIn" ? adv.standIn?.cite : heldSkill ? adv.cite : undefined;
    found = { target: adv.target, source: by ? `${via} (${by})` : via, ...(cite ? { cite } : {}), parts: abilityParts(adv.parts), skilled: heldSkill };
  }
  if (!found) return null;

  const conditions = conditionBonus(actor);
  if (conditions) found.parts.push({ label: loc("audit.part.conditions"), value: conditions });
  return { ...found, target: found.target - conditions, bonus: 0 };
}

/**
 * Which party checks take this ability item, and by which route, in the order
 * `PARTY_CHECKS` lists them: `capability` (the check's token), `binding` (the
 * item's `checkKey` flag) or `name` (the check's name pattern, for an item the
 * register has not tagged that carries a target or a progression). The one
 * reading of a binding, shared by the audit's roster and its roll. It reads the
 * item alone; whether the item is switched off is `skillGateAllows`.
 *
 * @returns {Array<{checkKey: string, cfg: object, route: "capability"|"binding"|"name"}>}
 */
export function boundChecks(item) {
  const out = [];
  for (const [checkKey, cfg] of Object.entries(PARTY_CHECKS)) {
    let route = null;
    if (cfg.capability && itemHasCapability(item, cfg.capability)) route = "capability";
    else if (item.getFlag(MODULE_ID, "checkKey") === cfg.flagKey) route = "binding";
    else if (!item.getFlag(MODULE_ID, "checkKey") && cfg.pattern.test(item.name) && nameMatchHasThrow(item)) {
      route = "name";
    }
    if (route) out.push({ checkKey, cfg, route });
  }
  return out;
}

/**
 * Roll one member's party check without posting: the throw `resolveCheck`
 * resolves, the die, and the row a card prints for it.
 * The one place a member's party-check throw is made, so the party card and the
 * audit's roll cannot disagree about a target.
 *
 * The natural die is read before the total: a proficient member's automatic
 * success and an automatic failure (`lib/throws.mjs`, each absent until
 * imported) decide the throw, and otherwise the total against the target does.
 *
 * @param {Actor} actor
 * @param {object} cfg a `PARTY_CHECKS` entry, or a caller's own config of the same shape
 * @param {object} [opts]
 * @param {number} [opts.extra] a bonus the caller adds to the die, beyond the check's own
 * @returns {Promise<{roll: Roll, check: object, row: {name: string, total: number, target: number, source: string, sourceTip: string, success: boolean}}|{roll: null, check: object, row: null, missing: string[]}|null>}
 *   null when the member cannot attempt the check; `missing` names the imported
 *   figure a bash needs and does not have, and nothing is rolled; `source` is the
 *   card's detail line and `sourceTip` the same with the page each part cites
 */
export async function rollCheckFor(actor, cfg, { extra = 0 } = {}) {
  const check = resolveCheck(actor, cfg, { auto: true });
  if (!check) return null;
  if (check.auto) {
    const told = game.i18n.localize("ACKS-ABILITIES.roll.autoShort");
    return {
      roll: null,
      check,
      row: { name: actor.name, total: told, target: null, source: check.source, sourceTip: autoText({ record: check.record }), success: true, auto: true },
    };
  }
  // A figure the throw needs is not imported: nothing is rolled.
  if (check.missing) return { roll: null, check, row: null, missing: check.missing };
  const bonus = check.bonus + (Number(extra) || 0);
  const formula = bonus > 0 ? `1d20 + ${bonus}` : bonus < 0 ? `1d20 - ${-bonus}` : "1d20";
  const roll = await new Roll(formula).evaluate();
  const breakdown = (check.parts ?? []).map(partText).join(", ");
  const natural = roll.dice?.[0]?.results?.[0]?.result;
  const success = isAutoSucceed(natural, { proficient: check.skilled }) === true
    ? true
    : isAutoFail(natural) === true ? false : roll.total >= check.target;
  return {
    roll,
    check,
    row: {
      name: actor.name,
      total: roll.total,
      target: check.target,
      source: breakdown ? `${check.source}; ${breakdown}` : check.source,
      sourceTip: citedSource(check),
      success,
    },
  };
}

/**
 * A party card's row for a member whose throw is automatic: no total and no
 * figure, the spell that made it so in the target's tooltip, and a success.
 *
 * @param {{name: string, source: string, sourceTip: string}} row `rollCheckFor`'s row, where `auto` is set
 */
export function autoCardRow(row) {
  const told = game.i18n.localize("ACKS-ABILITIES.roll.autoShort");
  return {
    name: row.name,
    detail: row.source,
    total: told,
    targetText: told,
    targetTooltip: row.sourceTip,
    outcome: game.i18n.localize("ACKS-FORMATION.rolls.success"),
    emphasis: "success",
  };
}

/**
 * Roll a party check for every capable member and whisper one summary card to
 * the GMs. Returns the number of members who rolled.
 * @param {object} formation
 * @param {string} checkKey A `PARTY_CHECKS` key.
 * @param {object} [opts]
 * @param {string[]|null} [opts.only] Roll for these members alone (the turn
 *   plan's searchers or listeners); null rolls for the whole party.
 * @param {boolean} [opts.spend] Spend the check's time on the clock. The turn
 *   plan passes false: its turn is spent once, before anything resolves.
 * @returns {Promise<number>}
 */
export async function rollPartyCheck(formation, checkKey, { only = null, spend = true } = {}) {
  const cfg = PARTY_CHECKS[checkKey];
  if (!cfg) return 0;
  // A solo check belongs to one character; refused here, not at each caller.
  if (cfg.solo) return 0;

  if (cfg.blockedWhenHurried && isHurried(formation)) {
    ui.notifications.warn(game.i18n.localize("ACKS-FORMATION.rolls.noHastyHurried"));
    return 0;
  }

  const preNotes = [];

  if (cfg.oncePerTurn) {
    // While the party is moving it listens once per turn (RR p. 265).
    // Enforced; a stationary party may listen repeatedly.
    if (formation.clock.movedThisTurn && formation.clock.lastListenTurn === formation.clock.turnsTotal) {
      ui.notifications.warn(game.i18n.localize("ACKS-FORMATION.rolls.alreadyListened"));
      return 0;
    }
    formation.clock.lastListenTurn = formation.clock.turnsTotal;
    await updateFormation(formation);
  }

  // A mappers-only check is the working mappers' alone, whoever else the caller names.
  const workers = cfg.mappersOnly ? mappersOf(formation).filter((m) => m.working).map((m) => m.actorId) : null;

  const rows = [];
  const rolls = [];
  const incapable = [];
  const unthrown = [];
  for (const member of formation.members) {
    if (only && !only.includes(member?.actorId)) continue;
    if (workers && !workers.includes(member?.actorId)) continue;
    const actor = getMemberActor(member);
    if (!actor || isDown(actor, member)) continue;
    const rolled = await rollCheckFor(actor, cfg);
    if (!rolled) {
      incapable.push(actor.name);
      continue;
    }
    // A figure the check needs is not imported: the member is not one who cannot attempt it.
    if (rolled.missing) {
      unthrown.push(actor.name);
      continue;
    }
    if (rolled.roll) rolls.push(rolled.roll);
    rows.push(rolled.row);
  }

  if (!rows.length) {
    ui.notifications.warn(unthrown.length
      ? loc("rolls.notThrown", { names: unthrown.join(", ") })
      : loc("rolls.nobodyCapable", { check: game.i18n.localize(cfg.label) }));
    return 0;
  }

  const html = renderRollCard({
    title: game.i18n.localize(cfg.label),
    subtitle: formation.name,
    note: [cfg.note ? game.i18n.localize(cfg.note) : null, ...preNotes].filter(Boolean).join(" "),
    sections: [
      {
        rows: rows.map((row) => row.auto ? autoCardRow(row) : ({
          name: row.name,
          detail: row.source,
          total: row.total,
          target: row.target,
          targetTooltip: game.i18n.format("ACKS-FORMATION.audit.checkTip", { target: `${row.target}+`, source: row.sourceTip }),
          outcome: game.i18n.localize(`ACKS-FORMATION.rolls.${row.success ? "success" : "failure"}`),
          emphasis: row.success ? "success" : "failure",
        })),
      },
    ],
    footnote: [
      incapable.length ? loc("rolls.notCapable", { names: incapable.join(", ") }) : null,
      unthrown.length ? loc("rolls.notThrown", { names: unthrown.join(", ") }) : null,
    ].filter(Boolean).join(" ") || undefined,
  });

  await postToJudges({ content: html, rolls, speaker: { alias: formation.name } });

  // Time cost: methodical actions occupy a full turn, hasty ones a round.
  if (!spend) return rows.length;
  if (cfg.consumesTurn) await advanceTurns(formation, 1, { reason: "search" });
  else if (cfg.consumesRound) await advanceRounds(formation, 1, { reason: "action" });
  return rows.length;
}

