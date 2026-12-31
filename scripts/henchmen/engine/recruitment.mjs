/* global game, foundry, Roll, Hooks, ChatMessage, CONST, ui */
/**
 * Recruitment engine — RAW model (RR 162, JJ 118):
 *
 *  - AVAILABILITY IS A PROPERTY OF THE MARKET. Each generic segment
 *    (henchmen of a level, a mercenary troop type, a specialist type) is
 *    rolled ONCE PER GAME MONTH PER LOCATION, using the location's market
 *    class — shared by every recruiter in town. The pool arrives in shares
 *    across the month's first three weeks (`arrivalSplit`); with the shares
 *    not imported no month rolls and no generic posting opens.
 *  - A POSTING is a recruiter's PAID SEARCH: the weekly fee (per hireling
 *    type, RR 162) buys access to that segment's arrived candidates.
 *  - SPECIFIC searches (by class or proficiency, JJ 118) are rolled once per
 *    month per specification, capped by the market's henchmen.
 *  - ONE SEARCH, ONE FEE, ONE THROW: boards that look for the same thing share
 *    it (`rules/searches.mjs`). The first pays, the others wait for free, and
 *    the longest waiting takes over when the payer stops.
 *  - A posting made WITH A MERCANTILE NETWORK reads the market at its
 *    holder's class: the town's pool plus what a roll at that class finds
 *    beyond it, which only the holder sees and hires.
 *  - Every candidate is a UNIQUE INDIVIDUAL: name, gender, age, culture,
 *    appearance, and (0th level) occupation + class trajectory, generated
 *    from the location's demographics. Class and level are FIXED at pool
 *    roll (anti-fishing); attributes roll once at hire. Only troop-scale
 *    entries (mercenaries, mass laborers) stay aggregated.
 *
 * All processing is idempotent (worldTime watermarks) — updateWorldTime
 * re-fires are safe.
 */
import { uniform } from "../../lib/dice-random.mjs";
import { MODULE_ID, HOOKS } from "../constants.mjs";
import {
  rollMonthlyPool,
  arrivalSplit,
  arrivalShares,
  rarityExpr,
  ARRIVALS_DOC,
  ARRIVALS_TABLE,
  shiftMarketClass,
  searchFeeFormula,
  clampMarketClass,
  postingSegments,
  networkSupplement,
  henchmanLevels,
} from "../rules/availability.mjs";
import { parseAvailability, rollAvailability } from "../rules/dice.mjs";
import { classOffer, localOffers, localSegment, offerOf } from "../rules/offers.mjs";
import { alreadyOf, classMoved, headsOf, staysOn, stillToCome } from "../rules/class-change.mjs";
import { awaitsThrow, beganAt, isLive, payerOf, sameSearch, searchKey, takeOver } from "../rules/searches.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { hiddenCard, searchCard } from "./search-card.mjs";
import { rollClassFromDistribution, rollRandomLevel, rollProficiencyLevel } from "../rules/candidates.mjs";
import { generateIdentity, classRacesReady } from "../rules/identity.mjs";
import { troopTitle } from "../spec-label.mjs";
import { keptOff, peopleHere } from "../rules/board-reach.mjs";
import { henchmanWage, peopleWage, wageTroopType } from "../rules/wages.mjs";
import { getTable, hasDoc } from "../rules/tables.mjs";
import { henchmenSets, refuseAnswer } from "../rules.mjs";
import { pressHiring } from "./hiring-press.mjs";
import { listOf as rowsOf } from "./market-lists.mjs";
import { optTable, present, state } from "../../lib/tables.mjs";
import { collectEffectModifiers } from "../effects.mjs";
import { getSetting } from "../settings.mjs";
import * as adapter from "../acks-adapter.mjs";
import { defineActs, logged } from "../../lib/market-acts.mjs";
import { byHandAt } from "../../lib/market-queue.mjs";
import { senderOwns } from "../../lib/sockets.mjs";
import { now, marketAnchored } from "../time.mjs";
import { monthKey, monthStart as monthStartAt, monthsToDays, secondsPerDay, secondsPerWeek } from "../../lib/world-time.mjs";
import { postSlaveMarketCard } from "./slavery-market.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { actorAt, docOf, judgesAndOwners } from "../../lib/util.mjs";
import { placesReady } from "../../lib/place.mjs";
import * as services from "../../lib/services.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

/** Foundry dice bridge for the pure rules functions. */
export async function rollDice(formula) {
  const roll = await new Roll(formula).evaluate();
  return roll.total;
}

/** Directed-search kinds, which draw on private searches rather than the shared location pool. */
export const PRIVATE_KINDS = ["henchmanByClass", "henchmanByClassProficiency", "henchmanByProficiency"];

/**
 * Directed-search specificity: when several directed searches contend for
 * the same month's replacement pool, the more specific resolves first
 * (random on ties). 4 = class+level, 3 = class, 2 = class proficiency, 1 =
 * general proficiency. See docs/henchmen/DECISIONS.md, "Directed searches
 * replace pool members, and contend most-specific-first".
 */
export function specSpecificity(spec) {
  if (spec.kind === "henchmanByClass") return spec.level >= 1 ? 4 : 3;
  if (spec.kind === "henchmanByClassProficiency") return 2;
  if (spec.kind === "henchmanByProficiency") return 1;
  return 0;
}

/**
 * Shared-pool key for a generic spec. A GENERAL henchman post (the option
 *  players buy — "an adventuring henchman") covers every henchman level.
 */
export function segmentKeyFor(spec) {
  if (spec.localId) return localSegment(spec.localId);
  if (spec.kind === "henchman") return spec.general || spec.level == null ? "henchman:*" : `henchman:${spec.level}`;
  if (spec.kind === "mercenary") return `mercenary:${spec.troopType}`;
  if (spec.kind === "specialist") return `specialist:${spec.specialistType}`;
  return "";
}

/**
 * Effective market class for a recruiter's own dealings (directed searches,
 * and a network posting's fee and supplement). The SHARED pool always uses
 * the location's own class — the town's stock doesn't depend on who is
 * asking. `network: false` leaves the mercantile network out: using it on a
 * posting is the employer's choice.
 */
export function effectiveMarketClass(location, employer, { network = true } = {}) {
  const base = location.system.marketClass;
  // No market, or an unknown class, is null; it must not clamp to the largest market.
  if (base == null) return null;
  // A situational shift (a mercantile network: "in a previously entered
  // market") counts only where the markets feature says the employer has
  // been before — asked through the api at call time, like standing below.
  const known = network && Boolean(employer) && Boolean(globalThis.acksExtras?.markets?.marketKnownTo?.(location, employer));
  const shift = employer
    ? collectEffectModifiers(employer, "marketClass")
        .filter((m) => !m.situational || known)
        .reduce((sum, m) => sum + m.value, 0)
    : 0;
  // Standing with the organisations that hold this market moves it too, when
  // the world prices standing at all (the factions feature's knob, off by
  // default). Asked through the api at call time, the way the facts chain
  // asks a sibling module: this engine never imports that feature.
  const standing = Number(globalThis.acksExtras?.factions?.marketClassShift?.(location, employer)) || 0;
  return shiftMarketClass(base, shift + standing);
}

/** @typedef {import("../rules/board-reach.mjs").PeopledMarket} PeopledMarket */
/** @typedef {import("../rules/searches.mjs").Search} Search */
/** @typedef {Search["spec"] & {commissioned?: boolean, rarityOverride?: string, toObject?: () => Spec}} Spec */
/** @typedef {Omit<Search, "spec"> & {spec: Spec, segment: string, network?: boolean, playersSeeDetails?: boolean, fee?: string, number?: string, lastProcessedTime?: number}} Post a stored search */
/** @typedef {{segment: string, status: string, level?: number, quantity?: number, name: string, gender?: string, culture?: string, age?: number, appearance?: string, notes?: string, classKey?: string, classRarity?: string, availableFromTime: number, monthLong?: boolean, privateToUuid: string, highlightFor: string, networkFor?: string, foundBy?: string}} Candidate */
/** @typedef {{segment: string, monthStartTime: number, total: number, detail?: string, marketClass?: number | null, rolledTime?: number | null}} MarketRoll */
/** @typedef {MarketRoll & {employerUuid: string, marketClass: number}} NetworkRoll */
/** @typedef {{key: string, time: number, total: number, detail: string}} DirectedRoll */
/** @typedef {{postings: Post[], candidates: Candidate[], marketRolls: MarketRoll[], networkRolls: NetworkRoll[], directedRolls: DirectedRoll[], searchLedger: {time: number, gp: number, postingId: string, paidByUuid: string}[], marketLog: object[], specialHires: {status: string, expiresTime: number}[], rarityOverrides: {classKey: string, rarity: string}[]}} Lists */

/** One of a market's lists as plain copies. */
const listOf = /** @type {<K extends keyof Lists>(location: {system: Partial<Lists> & {market?: Partial<Lists> | null}}, key: K) => Lists[K]} */ (/** @type {unknown} */ (rowsOf));

/** The classes the market never offers, for every class draw and `rollMonthlyPool`. */
function blockedClassesOf(location) {
  return [...(location?.system?.market?.blockedClasses ?? [])].filter(Boolean);
}

/** The refusals a hidden entry answers with an empty search in place of a word to the player. */
const TOLD_NOBODY = new Set(["class-blocked", "past-legendary", "unknown-rarity"]);
/** The refusals a number typed for the search answers. */
const NUMBER_ANSWERS = new Set([...TOLD_NOBODY, "unknown-class"]);

/**
 * `rollMonthlyPool` as this market offers the kind: one switched off finds nobody, one with its own number rolls that,
 * and a class the Judge hides the truth about finds nobody where the search would be refused (`hidden` says why).
 * A search made `past` a rule is made on the number typed for it wherever the tables have none.
 * @param {Actor} location
 * @param {Spec} spec
 * @param {number} mc
 * @param {string} [number] the dice a hand set for this one search
 * @param {boolean} [past]
 * @returns {Promise<{quantity: number, detail: string, rarity?: string, hidden?: string}|{error: string}>}
 */
async function rollOffered(location, spec, mc, number = "", past = false) {
  const market = location.system.market;
  if (!PRIVATE_KINDS.includes(spec.kind)) {
    const offer = offerOf(market, segmentKeyFor(spec));
    if (offer.off || (!offer.number && spec.localId)) return { quantity: 0, detail: "—" };
    return offer.number ? rollAvailability(offer.number, rollDice) : rollMonthlyPool(spec, mc, rollDice);
  }
  const result = await rollMonthlyPool(spec, mc, rollDice, uniform, market?.classRarityTableId || "default", listOf(location, "rarityOverrides"), past ? [] : blockedClassesOf(location));
  if (past && (result.error ? NUMBER_ANSWERS.has(String(result.error)) : !parseAvailability(rarityExpr(String(result.rarity), mc)))) return number ? rollAvailability(number, rollDice) : { error: "number-needed" };
  if (result.error && TOLD_NOBODY.has(result.error) && classOffer(market, spec.classKey).hidden) return { quantity: 0, detail: "", hidden: result.error };
  return result.error || !number ? result : { ...result, ...(await rollAvailability(number, rollDice)) };
}

/**
 * Troop-scale (aggregated) segments: mercenaries always; specialist types
 * whose Class I availability uses a ×multiplier (laborers, rowers, sailors,
 * copyists, street-corner ruffians) — the book counts them by the score.
 */
function isMassSpec(spec) {
  if (spec.kind === "mercenary") return true;
  if (spec.kind !== "specialist") return false;
  const row = (optTable("availability", "specialistAvailability")?.rows ?? []).find((r) => r.type === spec.specialistType);
  const parsed = row ? parseAvailability(row.byMarketClass[0]) : null;
  return Boolean(parsed) && parsed.mult > 1;
}

function demographicsOf(location) {
  return (location.system.demographics ?? []).map((d) => d.toObject?.() ?? d);
}

/**
 * Apply a successful directed search as pool replacement (JJ 118-119): up to
 * `quantity` valid leveled henchmen still left in the month (pending or
 * unhired) are randomly replaced by what the recruiter sought. Only rolled
 * henchmen (level 1+, shared pool) qualify; class+level searches replace only
 * their level. Replaced candidates are highlighted for the posting employer
 * and stay available all month (no weekly churn). Mutates `candidates` in
 * place; returns the replaced count. See docs/henchmen/DECISIONS.md,
 * "Directed searches replace pool members, and contend most-specific-first".
 * @param {{location: Actor, spec: Spec, employerUuid: string, quantity: number, rarity?: string, candidates: Candidate[]}} found
 */
export function applyDirectedReplacement({ location, spec, employerUuid, quantity, rarity, candidates }) {
  const foundBy = searchKey(spec);
  if (!(quantity > 0)) return 0;
  const eligible = candidates.filter(
    (c) =>
      c.segment.startsWith("henchman:")
      && (c.level ?? 0) >= 1
      && ["pending", "available"].includes(c.status)
      && !c.highlightFor
      // another employer's network find is outside this recruiter's market
      && (!c.networkFor || c.networkFor === employerUuid)
      && (spec.kind !== "henchmanByClass" || spec.level == null || c.level === spec.level),
  );
  // random order among the eligible
  for (let i = eligible.length - 1; i > 0; i--) {
    const j = Math.floor(uniform() * (i + 1));
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }
  const picks = eligible.slice(0, Math.min(quantity, eligible.length));
  const demographics = demographicsOf(location);
  for (const c of picks) {
    // Available immediately and for the whole month — see docs/henchmen/
    // DECISIONS.md, "A directed search finds a person, and finds them now".
    c.status = "available";
    // Private to the recruiter (JJ 118); employer-less GM posts stay shared.
    c.privateToUuid = employerUuid;
    const changesClass = spec.kind === "henchmanByClass" || spec.kind === "henchmanByClassProficiency";
    if (changesClass && spec.classKey) {
      c.classKey = spec.classKey;
      c.classRarity = rarity ?? c.classRarity;
      // a new class can mean a new race/culture — the person changes
      // (best-effort: missing people tables must not stall processing)
      try {
        const identity = generateIdentity({ demographics, level: c.level ?? 1, classKey: spec.classKey });
        c.name = identity.name;
        c.gender = identity.gender;
        c.culture = identity.culture;
        c.age = identity.age;
        c.appearance = identity.appearance;
      } catch (error) {
        console.warn("acks-extras | replacement identity regen failed (people tables missing?)", error);
      }
    }
    if (spec.kind === "henchmanByProficiency" || spec.kind === "henchmanByClassProficiency") {
      const tag = `${spec.proficiencyName} ×${spec.proficiencyRanks ?? 1}`;
      c.notes = c.notes ? `${c.notes} · ${tag}` : tag;
    }
    c.highlightFor = employerUuid;
    c.foundBy = foundBy;
    c.monthLong = true;
  }
  return picks.length;
}

/**
 * Build ONE candidate for a GM post: place the NPC the GM named, honouring the
 * fields they specified (class, level, proficiency) and randomising ONLY the
 * ones they left blank (name, culture, age, appearance, and any unspecified
 * class or level). A GM does not search — they stock the pool — so this mints a
 * concrete individual available now, a normal shared henchman for its level.
 * `monthLong` exempts it from the weekly churn (a deliberate placement should
 * not wander off after a week); the month rollover still refreshes the market.
 */
async function buildGmCandidate(location, spec, { marketClass = null } = {}) {
  await classRacesReady();
  const demographics = demographicsOf(location);
  const variant = location.system.market?.classRarityTableId || "default";

  // Level: use the specified one, else roll for the market.
  let level = spec.level != null && spec.level >= 1 ? spec.level : null;
  if (level == null) {
    const rolled = await rollRandomLevel(rollDice, clampMarketClass(marketClass));
    level = rolled.level;
  }

  // Class: use the specified one, else roll from the leveled distribution.
  let classKey = spec.classKey ?? "";
  let doubleD100;
  if (!classKey && level > 0) {
    const rolled = await rollClassFromDistribution(rollDice, variant, level, { blocked: blockedClassesOf(location) });
    classKey = rolled.classKey;
    doubleD100 = rolled.rolls;
  }

  const c = {
    id: foundry.utils.randomID(),
    kind: "henchman", // a concrete individual joins the henchman pool
    quantity: 1,
    segment: `henchman:${level}`, // shared pool member for its level
    privateToUuid: "",
    highlightFor: "",
    monthLong: true,
    status: "available",
    availableFromTime: now(),
    classKey,
    level,
    wageGp: henchmanWage(level),
    wageUnit: "month",
    notes: spec.proficiencyName ? `${spec.proficiencyName} ×${spec.proficiencyRanks ?? 1}` : "",
  };
  if (doubleD100) c.doubleD100 = doubleD100;

  // Identity (name / gender / culture / age / appearance) is always randomised
  // — the dialog does not capture it, so it is "unspecified". Best-effort.
  try {
    const identity = generateIdentity({ demographics, level, classKey, station: "commoner" });
    c.name = identity.name;
    c.gender = identity.gender;
    c.culture = identity.culture;
    c.age = identity.age;
    c.appearance = identity.appearance;
    if (identity.hitDice) c.hitDice = identity.hitDice;
    if (identity.profCount != null) c.profCount = identity.profCount;
  } catch (error) {
    console.warn(`${MODULE_ID} | GM candidate identity generation failed`, error);
  }
  return c;
}

/**
 * Build candidate records for one rolled pool. A pool with no imported arrival
 * shares has no week to arrive in, so it builds nothing.
 * @returns {Promise<object[]>}
 */
async function buildCandidates({ location, spec, total, marketClass, segment, privateToUuid, monthStart, rarity, notBefore = 0, already = [], at = -Infinity }) {
  await classRacesReady();
  const split = arrivalSplit(total, arrivalShares());
  if (!split) return [];
  // Late rolls schedule from the roll time, not the month start — see
  // docs/henchmen/DECISIONS.md, "Late market rolls schedule from the roll,
  // not the month start".
  const starts = split.map((_, week) => Math.max(monthStart, notBefore) + week * secondsPerWeek());
  const weeks = stillToCome(split, starts, already).map((count, week) => ({ count, availableFromTime: starts[week] }));
  const candidates = [];
  const mass = isMassSpec(spec);
  const local = spec.localId ? offerOf(location.system.market, localSegment(spec.localId)) : null;
  const demographics = demographicsOf(location);
  const rand = uniform;

  for (const { count, availableFromTime } of weeks) {
    if (count <= 0) continue;
    if (availableFromTime + secondsPerWeek() <= at) continue;
    const base = {
      segment: segment ?? "",
      privateToUuid: privateToUuid ?? "",
      kind: spec.kind,
      level: spec.level ?? null,
      classKey: spec.classKey ?? "",
      classRarity: rarity ?? "",
      troopType: spec.troopType ?? "",
      specialistType: spec.specialistType ?? "",
      wageGp: null,
      wageUnit: "month",
      availableFromTime,
      status: "pending",
    };

    if (mass) {
      // Troop-scale: one aggregated row per arrival week. The combined
      // composite/longbow entry resolves to the settlement's variant
      // (RR 164: a settlement has one of the two, not both), and the wage is
      // the prevailing people's (RR 427, 429).
      const market = /** @type {PeopledMarket} */ (location.system.market);
      const people = peopleHere(market);
      const wageType = wageTroopType(/** @type {string} */ (spec.troopType), market.compositeVariant, people);
      const row = spec.kind === "mercenary" ? null : (optTable("availability", "specialistAvailability")?.rows ?? []).find((r) => r.type === spec.specialistType);
      candidates.push({
        ...base,
        ...(spec.kind === "mercenary" ? { people } : {}),
        id: foundry.utils.randomID(),
        name: local?.name ?? (spec.kind === "mercenary" ? troopTitle(wageType, people) : game.i18n.localize(`ACKS-HENCHMEN.specialist.${spec.specialistType}`)),
        quantity: count,
        wageGp: local?.wage ?? (spec.kind === "mercenary" ? peopleWage(wageType, people) : (row?.wage ?? null)),
        wageUnit: spec.kind === "mercenary" ? "month" : (row?.wageUnit ?? "month"),
      });
      continue;
    }

    // Individuals: identity + fixed class/level per candidate (anti-fishing).
    // CLASS ROLLS FIRST (bucket distribution, location rarity variant);
    // culture/sex resolve downstream from the class registry.
    const variant = location.system.market?.classRarityTableId || "default";
    const blocked = blockedClassesOf(location);
    for (let i = 0; i < count; i++) {
      const candidate = { ...base, id: foundry.utils.randomID(), quantity: 1 };
      if (spec.kind === "henchman") {
        if ((spec.level ?? 0) > 0) {
          const rolled = await rollClassFromDistribution(rollDice, variant, spec.level, { blocked });
          candidate.classKey = rolled.classKey;
          candidate.doubleD100 = rolled.rolls;
        }
        // 0th-level henchmen have no class; a street occupation is rolled and a class taken at levelling.
        candidate.wageGp = henchmanWage(spec.level ?? 0);
      } else if (spec.kind === "henchmanByClass") {
        if (!candidate.level || candidate.level <= 0) {
          const rolled = await rollRandomLevel(rollDice, clampMarketClass(marketClass));
          candidate.level = rolled.level;
        }
        candidate.wageGp = henchmanWage(candidate.level ?? 0);
      } else if (spec.kind === "henchmanByProficiency") {
        // A leveled proficiency post finds candidates AT that level (the
        // level set the search's rarity); unleveled (GM tool) rolls it.
        if (spec.level >= 1) {
          candidate.level = spec.level;
        } else {
          const lvl = await rollProficiencyLevel(rollDice, clampMarketClass(marketClass));
          candidate.level = lvl.level;
        }
        if (candidate.level > 0) {
          const cls = await rollClassFromDistribution(rollDice, variant, candidate.level, { blocked });
          candidate.classKey = cls.classKey;
          candidate.doubleD100 = cls.rolls;
        }
        // 0th-level proficiency finds stay classless (occupation only).
        candidate.notes = spec.proficiencyName
          ? `${spec.proficiencyName} ×${spec.proficiencyRanks ?? 1}`
          : "";
        candidate.wageGp = henchmanWage(candidate.level ?? 0);
      } else if (spec.kind === "specialist") {
        const row = (optTable("availability", "specialistAvailability")?.rows ?? []).find(
          (r) => r.type === spec.specialistType,
        );
        candidate.wageGp = local?.wage ?? row?.wage ?? null;
        if (local) candidate.notes = local.name;
        candidate.wageUnit = row?.wageUnit ?? "month";
      }

      const identity = generateIdentity({
        rand,
        demographics,
        level: candidate.level ?? 0,
        classKey: spec.kind === "specialist" ? "" : candidate.classKey,
        // JJ 252 station: mercenaries roll the militia/mercenary HD line.
        station: spec.kind === "mercenary" ? "militia" : "commoner",
      });
      candidate.name = identity.name;
      candidate.gender = identity.gender;
      candidate.culture = identity.culture;
      candidate.age = identity.age;
      candidate.appearance = identity.appearance;
      if (identity.hitDice) candidate.hitDice = identity.hitDice;
      if (identity.profCount != null) candidate.profCount = identity.profCount;
      // Occupation belongs ONLY to 0th-level henchman prospects (JJ 254);
      // they carry NO class. A specialist's occupation IS their type;
      // leveled candidates have real classes already.
      const henchKind = ["henchman", "henchmanByClass", "henchmanByProficiency"].includes(spec.kind);
      if (henchKind && (candidate.level ?? 0) === 0 && !candidate.occupation && identity.occupation) candidate.occupation = identity.occupation;
      candidates.push(candidate);
    }
  }
  return candidates;
}

/* ------------------------- shared pools ------------------------- */

/**
 * Every generic spec this location's market carries: henchmen of each level
 * the availability table lists, every mercenary troop type its people fight as
 * (RR 427; camel troops only in desert realms), every specialist type.
 */
export function allSegmentSpecs(location) {
  const specs = [];
  for (const level of henchmanLevels()) specs.push({ kind: "henchman", level });
  const market = /** @type {Parameters<typeof keptOff>[1]} */ (location.system.market);
  for (const row of /** @type {{type: string}[]} */ (optTable("availability", "mercenaryAvailability")?.rows ?? [])) {
    if (keptOff(row.type, market)) continue;
    specs.push({ kind: "mercenary", troopType: row.type });
  }
  for (const row of optTable("availability", "specialistAvailability")?.rows ?? []) {
    specs.push({ kind: "specialist", specialistType: row.type });
  }
  for (const { id, kind } of localOffers(location.system.market)) specs.push({ kind, localId: id });
  return specs;
}

/**
 * Roll the WHOLE market for a new month (RR 162: availability belongs to
 * the town, and the townsfolk exist whether or not anyone is hiring — a
 * party that starts searching in week 2 finds week-1 arrivals already come
 * and gone). Purges every public row of the previous month (hired
 * candidates live on as actors) and rebuilds all segments anchored at
 * `anchorTime`. Without the imported arrival shares nothing could be
 * scheduled, so the month is not rolled: the answer is `{error}` and the
 * caller keeps the market it has. A month rolled again at a new class names
 * who `stayed`, taken off each count in the week they arrived, and the time `at`
 * which a week's arrivals have already gone.
 * @returns {Promise<{candidates: object[], marketRolls: object[]}|{error: string}>}
 */
export const rollMonth = henchmenSets.recruit.command(async (location, anchorTime, rollTime = anchorTime, /** @type {{stayed?: Candidate[], at?: number}} */ { stayed = [], at } = {}) => {
  const marketClass = location.system.marketClass; // the town's own stock
  if (marketClass == null) return { error: "no-market-class" };
  if (!arrivalShares()) return { error: "arrivals-missing" };
  const candidates = [];
  const marketRolls = [];
  for (const spec of allSegmentSpecs(location)) {
    const segment = segmentKeyFor(spec);
    const result = await rollOffered(location, spec, marketClass);
    if (result.error) continue;
    if (spec.kind === "mercenary") result.quantity = Math.floor(result.quantity * (vagaryAt(location, "mercenaryCrop") ?? 1));
    marketRolls.push({ segment, monthStartTime: anchorTime, total: result.quantity, detail: result.detail, marketClass, rolledTime: rollTime });
    if (result.quantity <= 0) continue;
    candidates.push(
      ...(await buildCandidates({
        location,
        spec,
        total: result.quantity,
        marketClass,
        segment,
        privateToUuid: "",
        monthStart: anchorTime,
        notBefore: rollTime,
        already: alreadyOf(stayed, segment),
        at,
      })),
    );
  }
  // A search the Judge made past what the place has goes on finding the number typed for it.
  for (const { spec, segment, number, status } of listOf(location, "postings")) {
    const none = marketRolls.findIndex((r) => r.segment === segment);
    if (!isLive({ status }) || !segment || !number || marketRolls[none]?.total > 0) continue;
    const added = await rollPast(location, spec, segment, number, { anchor: anchorTime, currentTime: rollTime });
    candidates.push(...added.candidates);
    if (none !== -1) marketRolls.splice(none, 1);
    marketRolls.push(added.roll);
  }
  return { candidates, marketRolls };
}, { refuse: refuseAnswer });

/**
 * The people of a kind this town has none of, on the number typed for a search made past that: they arrive as a late roll's do.
 * @returns {Promise<{candidates: Candidate[], roll: MarketRoll, error?: string}>}
 */
async function rollPast(/** @type {Actor} */ location, /** @type {Spec} */ spec, /** @type {string} */ segment, /** @type {string} */ number, /** @type {{anchor: number, currentTime: number}} */ { anchor, currentTime }) {
  const { marketClass } = /** @type {{marketClass: number}} */ (/** @type {unknown} */ (location.system));
  const { quantity, detail } = /** @type {{quantity: number, detail: string}} */ (await rollAvailability(number, rollDice));
  const candidates = /** @type {Candidate[]} */ (await buildCandidates({ location, spec, total: quantity, marketClass, segment, privateToUuid: "", monthStart: anchor, notBefore: currentTime }));
  return { candidates, roll: /** @type {MarketRoll} */ ({ segment, monthStartTime: anchor, total: quantity, detail, marketClass, rolledTime: currentTime }) };
}

/**
 * What an employer's mercantile network adds to a generic posting's segments
 * this market month (RR ch. 2, Mercantile Network: hiring retainers in a
 * market they have entered before, it reads one class larger). Each segment
 * rolls once per employer per month at that class, wherever the roll is
 * already in `networkRolls` it stands, and the people beyond the town's own
 * roll join the pool as the employer's alone (`networkFor`). Pushes onto
 * `networkRolls`; returns the new candidates.
 * @param {{location: Actor, posting: Post, employer: Actor | null, anchor: number, marketRolls: MarketRoll[], networkRolls: NetworkRoll[], rollTime: number, stayed?: Candidate[], at?: number}} asked
 * @returns {Promise<Candidate[]>}
 */
async function rollNetworkSupplement({ location, posting, employer, anchor, marketRolls, networkRolls, rollTime, stayed = [], at }) {
  if (!posting.network || !posting.segment || !employer) return [];
  // The general post's segments are the levels the availability grid lists.
  // The class and the availability tables are loaded only for a segment this month's network roll has not covered.
  const own = (/** @type {string} */ segment) => {
    const { off, number } = offerOf(location.system.market, segment);
    return off || Boolean(number) || segment.startsWith("local:");
  };
  // A kind switched off, or with its own number here, is no larger for a wider reach.
  const unrolled = (/** @type {string} */ segment) => !own(segment) && networkRolls.every((r) => !(r.employerUuid === employer.uuid && r.segment === segment && r.monthStartTime === anchor));
  if (!postingSegments(posting.segment).some(unrolled)) return [];
  // A roll recorded without a week to arrive in would never be rolled again this month.
  if (!arrivalShares()) return [];
  const town = location.system.marketClass;
  const mc = effectiveMarketClass(location, employer);
  if (town == null || mc == null || mc >= clampMarketClass(town)) return [];
  const specs = allSegmentSpecs(location);
  const found = [];
  for (const segment of postingSegments(posting.segment)) {
    if (!unrolled(segment)) continue;
    const spec = specs.find((s) => segmentKeyFor(s) === segment);
    if (!spec) continue;
    const result = await rollMonthlyPool(spec, mc, rollDice);
    if (result.error) continue;
    networkRolls.push({ employerUuid: employer.uuid, segment, monthStartTime: anchor, marketClass: mc, total: result.quantity, detail: result.detail ?? "", rolledTime: rollTime });
    // Whoever was hired past a smaller town's count is of the wider count too.
    const shared = Math.max(marketRolls.find((r) => r.segment === segment)?.total ?? 0, headsOf(alreadyOf(stayed, segment)));
    const extra = networkSupplement(result.quantity, shared);
    if (!extra) continue;
    const built = await buildCandidates({ location, spec, total: extra, marketClass: mc, segment, privateToUuid: "", monthStart: anchor, notBefore: rollTime, already: alreadyOf(stayed, segment, employer.uuid), at });
    for (const c of built) c.networkFor = employer.uuid;
    found.push(...built);
  }
  return found;
}

/**
 * A generic posting's pool as its employer reads it this month: the town's
 * roll of each segment it reaches, and what the employer's network roll
 * found beyond it.
 * @param {Post} posting
 * @param {MarketRoll[]} marketRolls
 * @param {NetworkRoll[]} networkRolls
 * @param {number} anchor
 * @returns {{total: number, detail: string}}
 */
function postingPool(posting, marketRolls, networkRolls, anchor) {
  const segments = postingSegments(posting.segment);
  const rows = marketRolls.filter((r) => segments.includes(r.segment));
  const shared = rows.reduce((sum, r) => sum + r.total, 0);
  const detail
    = posting.segment === "henchman:*" ? rows.map((r) => `${r.segment.split(":", 2)[1]}: ${r.total}`).join(", ") : (rows[0]?.detail ?? "");
  if (!posting.network) return { total: shared, detail };
  const own = networkRolls.filter((r) => r.employerUuid === posting.employerUuid && r.monthStartTime === anchor && segments.includes(r.segment));
  if (!own.length) return { total: shared, detail };
  const extra = own.reduce((sum, r) => sum + networkSupplement(r.total, marketRolls.find((m) => m.segment === r.segment)?.total ?? 0), 0);
  const networkDetail = own.map((r) => (posting.segment === "henchman:*" ? `${r.segment.split(":", 2)[1]}: ${r.total}` : r.detail)).join(", ");
  return { total: shared + extra, detail: `${detail} · network: ${networkDetail}` };
}

/* ------------------------- postings (paid searches) ------------------------- */

/**
 * The class a posting's search fee is charged at: the town's own, unless the
 * employer searches with their mercantile network — then the class the
 * market reads as for them, since the network makes it that market for every
 * part of hiring there.
 */
function feeMarketClass(location, employer, posting) {
  const town = location.system.marketClass;
  return posting?.network ? (effectiveMarketClass(location, employer) ?? town) : town;
}

/** @type {(location: Actor, key: string) => number | undefined} what a vagary of the realm a market stands in makes of one figure; undefined with no domains to ask */
const vagaryAt = (location, key) => /** @type {{at: (place: unknown, key: string) => number} | null} */ (/** @type {unknown} */ (services.get("troop-effects")))?.at(location, key);

/**
 * One week's search fee (RR 162: fee per week per hireling type), rolled at the
 * class it is read at. A bidding war makes finding mercenaries dearer (JJ 112).
 * @param {Actor} location
 * @param {{marketClass: number | null, kind: string, fee?: string}} asked `fee` is the week's fee as dice, where a hand set it for the search
 * @param {<R>(slot: string, roll: () => Promise<R>) => Promise<R>} [once] keeps the throw of a press that is refused
 * @returns {Promise<{gp: number, roll: Roll, formula: string}>}
 */
async function rollWeeklyFee(location, { marketClass, kind, fee = "" }, once = (_slot, roll) => roll()) {
  const dearer = kind === "mercenary" ? vagaryAt(location, "hiringPct") ?? 0 : 0;
  const plain = fee || searchFeeFormula(marketClass);
  const formula = dearer === 0 ? plain : `ceil((${plain}) * ${(100 + dearer) / 100})`;
  const roll = await once(`fee ${formula}`, () => new Roll(formula).evaluate());
  return { gp: roll.total, roll, formula };
}

/**
 * Take a week's fee from the employer's purse, as a step of the act under way. A
 * purse that refuses (short, or away from this market) pays nothing.
 * @param {import("../../lib/market-acts.mjs").Turn} turn
 * @param {Actor} employer
 * @param {number} gp
 * @param {boolean} [judge] the Judge declares the post this fee opens (`spendGold`'s `judge`)
 * @returns {Promise<boolean>}
 */
const payWeeklyFee = ({ location, step }, employer, gp, judge = false) =>
  step("coin", () => adapter.spendGold(employer, gp, game.i18n.format("ACKS-HENCHMEN.fee.reason", { name: location.name }), {
    chat: false, // the fee's own card is the receipt
    to: location,
    at: location,
    // Paid at this market: with coin on hand, or coin the market keeps.
    within: location,
    judge,
  }), `${employer.name}, ${gp}gp`);

/** The receipt of a week's fee, to the Judges and the employer's owners: the roll itself, so it never reads as a flat charge. */
const feeCard = (location, employer, week, { roll, formula }) =>
  postToJudges({
    flavor: game.i18n.format("ACKS-HENCHMEN.fee.card", { name: location.name, week, formula }),
    rolls: [roll],
    speaker: ChatMessage.getSpeaker({ actor: employer ?? location }),
    alsoTo: employer ? judgesAndOwners(employer) : [],
  });

/**
 * Create a posting (paid search). Generic kinds join the shared segment
 * pool; specific kinds roll a private pool (JJ 118: once per month per
 * specification per recruiter, at the recruiter's effective market class,
 * capped by base henchman availability). `network` is the employer's choice
 * to search with their mercantile network: a directed search reads the
 * shifted class, a generic one adds `rollNetworkSupplement`'s finds, and the
 * fee is the shifted class's (`feeMarketClass`).
 */
export const createPosting = (location, spec, employer, { dedicatedSearcherUuid = "", playersSeeDetails = true, network = false } = {}) =>
  pressHiring("post", location, { spec, employerUuid: employer?.uuid ?? "", dedicatedSearcherUuid, playersSeeDetails, network });

/** What a paid search may ask of the acts that make one: the employer is paid from, so a seat with no Judge must own them. */
const SEARCH_ACT = Object.freeze({ rules: henchmenSets.recruit, steps: ["coin", "market"] });

defineActs({
  "hiring.post": {
    ...SEARCH_ACT,
    writes: async (_location, { employerUuid }) => [await actorAt(employerUuid)],
    run: async (turn) => {
      const { spec, employerUuid, dedicatedSearcherUuid, playersSeeDetails, network } = turn.request;
      return makePosting(turn, spec, await actorAt(employerUuid), { dedicatedSearcherUuid, playersSeeDetails, network });
    },
  },
});

/**
 * Make a posting inside an act's turn, for the user the act's request names. The
 * answer is what a notice may read, never the throw it stands on.
 * @param {import("../../lib/market-acts.mjs").Turn} turn
 * @param {Spec} rawSpec
 * @param {Actor | null} employer
 * @param {{dedicatedSearcherUuid?: string, playersSeeDetails?: boolean, network?: boolean, boardId?: string, closing?: string, values?: object}} [opts] `closing` names a search that ends as this one begins
 * @returns {Promise<{error: string} | {ok: true, gmPlaced: boolean, placedName?: string, replaced: number, waiting: boolean, posting: {id: string, segment: string, totalAvailable: number}, fee: {gp: number}}>}
 */
export async function makePosting(turn, rawSpec, employer, { dedicatedSearcherUuid = "", playersSeeDetails = true, network = false, boardId = "", closing = "", values = {} } = {}) {
  const location = /** @type {Actor} */ (/** @type {unknown} */ (turn.location));
  const requestUserId = turn.request.requestUserId ?? null;
  const currentTime = now();
  // You cannot post a notice in a place that has no market to post it in.
  if (!location.system.hasMarket) return { error: "no-market" };
  // An unknown market class posts, rolls and charges nothing; a GM placement naming its level needs none.
  if (location.system.marketClass == null && !(PRIVATE_KINDS.includes(rawSpec.kind) && rawSpec.level >= 1 && !requestUserId && !boardId)) return { error: "no-market-class" };
  // presentedLevel travels on the POSTING (RR 168 lie), not the spec — keep
  // it out of spec comparisons and storage.
  const { presentedLevel = null, ...spec } = rawSpec;
  const isPrivate = PRIVATE_KINDS.includes(spec.kind);
  // A GM's directed submit (no requestUserId) is a placement: it mints the
  // named candidate with no fee and no search, skipping the criteria and the
  // once-per-month-per-spec rule. That act is the Judge's by role, not by
  // ownership: a player reaches a candidate through the paid search.
  const gmAdd = isPrivate && !requestUserId && !boardId;
  const segment = isPrivate ? "" : segmentKeyFor(spec);

  // A request carries the sender's id, and none is a Judge's. The employer is the sender's; a directed
  // search names its target; ownership of the employer is the only seat
  // check, and it holds for every kind.
  if (!senderOwns(requestUserId, employer)) return { error: "not-yours" };
  if (requestUserId) {
    // A directed search must name what it seeks: a missing field, not a seat.
    if ((spec.kind === "henchmanByClass" || spec.kind === "henchmanByClassProficiency") && !spec.classKey) return { error: "criteria-required" };
    if ((spec.kind === "henchmanByProficiency" || spec.kind === "henchmanByClassProficiency") && !spec.proficiencyName?.trim()) { return { error: "criteria-required" }; }
  }

  // A generic posting buys access to the shared pool's arrivals; with no
  // arrival shares imported none can be scheduled, so nothing is posted or
  // charged. A directed search replaces pool members and arrives nowhere. The
  // sender's own refusals above answer first, since they hold with or without
  // the import.
  if (!isPrivate && !arrivalShares()) return { error: "arrivals-missing" };

  const written = await writePosting(turn, { spec, presentedLevel, isPrivate, gmAdd, segment, employer, currentTime, dedicatedSearcherUuid, playersSeeDetails, requestUserId, network, boardId, closing, values });
  if (written.error) return written;
  const { posting, fee = { gp: 0 }, hidden = "", waiting = false, gmPlaced = false, placedName, replaced = 0 } = written;
  if (fee.roll) await (boardId ? searchCard({ location, employer, ...written }) : feeCard(location, employer, 1, fee));
  if (hidden) await hiddenCard({ location, posting });
  Hooks.callAll(HOOKS.POSTING_CREATED, { location, posting, employer });
  return { ok: true, gmPlaced, placedName, replaced, waiting, posting: { id: posting.id, segment, totalAvailable: posting.totalAvailable }, fee: { gp: fee.gp } };
}

/**
 * A roll a refused press keeps for the next one (`Turn.dice`). One that answers an error is no throw and is made again.
 * @template {{error?: string}} R
 * @param {import("../../lib/market-acts.mjs").Turn} turn
 * @param {unknown[]} slot everything the roll reads
 * @param {() => Promise<R>} roll
 * @returns {Promise<R>}
 */
async function keptRoll(turn, slot, roll) {
  /** @type {R[]} */
  const failed = [];
  try {
    return await turn.dice(JSON.stringify(slot), async () => {
      const result = await roll();
      if (!result.error) return result;
      failed.push(result);
      throw new Error(result.error);
    });
  } catch (error) {
    if (failed[0]) return failed[0];
    throw error;
  }
}

/** The throw a directed search has had this month, by any board; a stopped search made again gets no second. */
const thrownThisMonth = (/** @type {Actor} */ location, /** @type {string} */ key, /** @type {number} */ currentTime) => listOf(location, "directedRolls").find((r) => r.key === key && monthKey(r.time) === monthKey(currentTime)) ?? null;

/**
 * `makePosting`'s read, roll and write.
 * @param {import("../../lib/market-acts.mjs").Turn} turn
 * @param {{spec: Spec, presentedLevel: number | null, isPrivate: boolean, gmAdd: boolean, segment: string, employer: Actor | null, currentTime: number, dedicatedSearcherUuid: string, playersSeeDetails: boolean, requestUserId: string | null, network: boolean, boardId: string, closing: string, values: {domainRuler?: boolean, once?: boolean, fee?: string, number?: string}}} asked
 */
async function writePosting(turn, { spec, presentedLevel, isPrivate, gmAdd, segment, employer, currentTime, dedicatedSearcherUuid, playersSeeDetails, requestUserId, network, boardId, closing, values }) {
  const location = /** @type {Actor} */ (/** @type {unknown} */ (turn.location));
  await placesReady(location);
  const postings = listOf(location, "postings").map((p) => (p.id === closing ? { ...p, status: "closed" } : p));
  const key = searchKey(spec);
  const employerUuid = employer?.uuid ?? "";
  const same = gmAdd ? [] : postings.filter((p) => isLive(p) && searchKey(p.spec) === key);
  // One search of a kind to a board; an employer with no board named is held to one of their own.
  if (same.some((p) => (boardId && p.boardId ? p.boardId === boardId : p.employerUuid === employerUuid))) return { error: isPrivate ? "duplicate-spec-this-month" : "duplicate-segment" };
  const commissioned = isPrivate && Boolean(spec.commissioned);
  const past = byHandAt(location.uuid);
  const payer = employer ? payerOf(same, { spec, commissioned }) : null;

  const posting = {
    id: foundry.utils.randomID(),
    createdTime: currentTime,
    monthStartTime: currentTime,
    segment,
    boardId,
    employerUuid,
    dedicatedSearcherUuid,
    presentedLevel,
    spec,
    commissioned,
    totalAvailable: 0,
    rollDetail: "",
    arrivalPlan: [],
    feesPaid: [],
    lastProcessedTime: currentTime,
    status: "active",
    playersSeeDetails,
    // a GM placement is nobody's search, so nobody's network
    network: network && Boolean(employer) && !gmAdd,
    domainRuler: Boolean(values.domainRuler),
    ending: Boolean(values.once),
    fee: requestUserId ? "" : (values.fee ?? ""),
    number: requestUserId ? "" : (values.number ?? ""),
  };

  // Another board pays for this very search: this one stands beside it, free, and takes over when it stops.
  if (payer) {
    Object.assign(posting, { status: "waiting", ending: false });
    await turn.save({ "system.market.postings": [...postings, posting] });
    return { posting, waiting: true };
  }

  /** @type {Candidate[]} */
  let newCandidates = [];
  /** @type {MarketRoll[] | null} */
  let nextRolls = null;
  /** @type {NetworkRoll[] | null} */
  let networkRolls = null;
  /** @type {number | null} */
  let anchorUpdate = null;

  /** @type {Candidate[] | null} */
  let replacedCandidates = null;
  let replacedCount = 0;
  /** @type {DirectedRoll[] | null} */
  let directedRolls = null;
  let hidden = "";
  // A GM does not SEARCH — they place the NPC they named (gmAdd, computed
  // above): ADD that candidate to the pool, random only on the fields left
  // blank. Players still pay to search, which finds people by replacement.
  if (gmAdd) {
    const mc = effectiveMarketClass(location, employer);
    const placed = await buildGmCandidate(location, spec, { marketClass: mc });
    newCandidates = [placed];
    posting.totalAvailable = 1;
    posting.rollDetail = `GM-placed: ${placed.classKey || "henchman"}${placed.level ? ` L${placed.level}` : ""}`;
  } else if (isPrivate) {
    // Directed search → pool replacement (applyDirectedReplacement): the
    // roll (final rarity vs. Henchman Availability by Market Class and
    // Rarity) does not mint new people.
    const mc = effectiveMarketClass(location, employer, { network: posting.network });
    const read = [past, key, spec.rarityOverride ?? "", mc, posting.number, monthKey(currentTime), listOf(location, "rarityOverrides"), blockedClassesOf(location)];
    const result = await keptRoll(turn, ["search", employerUuid, ...read], () => rollOffered(location, spec, mc, posting.number, past));
    if (result.error) return { error: result.error };
    // It is thrown again each month, when no press is there to pass the rule.
    if (past && !posting.number) posting.number = rarityExpr(String(result.rarity), mc) ?? "";
    hidden = result.hidden ?? "";
    const thrown = thrownThisMonth(location, key, currentTime);
    if (thrown && !posting.commissioned) {
      // The month's throw for this search is made, by whichever board made it.
      Object.assign(posting, { monthStartTime: thrown.time, totalAvailable: thrown.total, rollDetail: thrown.detail });
    } else if (!posting.commissioned) {
      // A commission rolls once a full month's fee is paid (`searchRollDue`); the roll above only answered whether it can be made.
      directedRolls = [...listOf(location, "directedRolls").filter((r) => r.key !== key), { key, time: currentTime, total: result.quantity, detail: result.detail }];
      posting.totalAvailable = result.quantity;
      posting.rollDetail = result.detail;
      replacedCandidates = listOf(location, "candidates");
      await classRacesReady();
      replacedCount = applyDirectedReplacement({
        location,
        spec,
        employerUuid: employer?.uuid ?? "",
        quantity: result.quantity,
        rarity: result.rarity,
        candidates: replacedCandidates,
      });
    }
  } else {
    // The town's market is rolled at month start regardless of searches —
    // a posting just buys access. Initialize the market on first contact.
    if (!marketAnchored(location.system) || !listOf(location, "marketRolls").length) {
      const month = await keptRoll(turn, ["month", location.system.marketClass, currentTime], () => rollMonth(location, currentTime));
      if (month.error) return { error: month.error };
      newCandidates = month.candidates;
      nextRolls = month.marketRolls;
      anchorUpdate = currentTime;
    }
    let rolls = nextRolls ?? listOf(location, "marketRolls");
    const anchor = /** @type {number} */ (anchorUpdate ?? location.system.monthAnchorTime);
    if (past && !spec.general && rolls.every((r) => r.segment !== segment || !r.total)) {
      if (!posting.number) return { error: "number-needed" };
      const added = await keptRoll(turn, ["past", segment, posting.number, anchor], () => rollPast(location, spec, segment, posting.number, { anchor, currentTime }));
      newCandidates = [...newCandidates, ...added.candidates];
      rolls = [...rolls.filter((r) => r.segment !== segment), added.roll];
      nextRolls = rolls;
    }
    if (posting.network) {
      const before = listOf(location, "networkRolls");
      const wider = await keptRoll(turn, ["network", employerUuid, segment, location.system.marketClass, anchor, currentTime, before.length], async () => {
        const drawn = [...before];
        const found = await rollNetworkSupplement({ location, posting, employer, anchor, marketRolls: rolls, networkRolls: drawn, rollTime: currentTime, stayed: listOf(location, "candidates").filter(staysOn) });
        return { found, drawn };
      });
      newCandidates = [...newCandidates, ...wider.found];
      if (wider.drawn.length > before.length) networkRolls = wider.drawn;
    }
    const pool = postingPool(posting, rolls, networkRolls ?? listOf(location, "networkRolls"), anchor);
    posting.totalAvailable = pool.total;
    posting.rollDetail = pool.detail;
  }

  // A GM placement is not a paid search — no weekly fee, no ledger line.
  let fee = { gp: 0 };
  if (!gmAdd) {
    fee = await rollWeeklyFee(location, { marketClass: feeMarketClass(location, employer, posting), kind: spec.kind, fee: posting.fee }, (slot, roll) => turn.dice(`${slot} ${employerUuid}`, roll));
    // Nothing is persisted on a refusal: the month's rolls above are silent,
    // so dropping them shows nobody a market the employer did not pay to see.
    if (employer && !(await payWeeklyFee(turn, employer, fee.gp, turn.judge))) return { error: "fee-refused" };
    posting.feesPaid.push({ time: currentTime, gp: fee.gp });
  }

  const update = { "system.market.postings": [...postings, posting] };
  if (!gmAdd) {
    update["system.market.searchLedger"] = [
      ...listOf(location, "searchLedger"),
      { time: currentTime, gp: fee.gp, postingId: posting.id, paidByUuid: employer?.uuid ?? "" },
    ];
  }
  // The employer's own search is stamped to them; a GM placement is nobody's dealing.
  const stamp = { actorUuid: employer?.uuid ?? "" };
  let row = { type: "posting", note: `${isPrivate ? spec.kind : segment} for ${employer?.name ?? "?"}${posting.network ? " (network)" : ""}`, ...stamp };
  if (gmAdd) row = { type: "gmPlace", note: `${posting.rollDetail} — ${newCandidates[0]?.name ?? "?"}` };
  if (replacedCandidates) {
    // directed search: the pool itself was rewritten (replacements)
    update["system.market.candidates"] = newCandidates.length ? [...replacedCandidates, ...newCandidates] : replacedCandidates;
    row = { type: "replace", note: `${posting.rollDetail || spec.kind}: ${replacedCount} of ${posting.totalAvailable} rolled replaced for ${employer?.name ?? "?"}`, ...stamp };
  } else if (newCandidates.length) {
    update["system.market.candidates"] = [...listOf(location, "candidates"), ...newCandidates];
  }
  if (nextRolls) update["system.market.marketRolls"] = nextRolls;
  if (networkRolls) update["system.market.networkRolls"] = networkRolls;
  if (directedRolls) update["system.market.directedRolls"] = directedRolls;
  if (anchorUpdate) update["system.market.monthAnchorTime"] = anchorUpdate;
  await turn.save(update, [row]);
  return { posting, fee, hidden, waits: isPrivate && !gmAdd && posting.commissioned, replaced: replacedCount, gmPlaced: gmAdd, placedName: gmAdd ? newCandidates[0]?.name : undefined };
}

/* ------------------------- time processing ------------------------- */

/**
 * Idempotent due-processing for one location: arrivals, weekly fees per
 * active posting, monthly pool refresh (shared segments with an active
 * search; private searches re-roll monthly while active — JJ: "paying the
 * fee and rolling again each month"). `deferred` names why a due month roll
 * did not run on a world whose tables are loaded (`"arrivals-missing"`), else
 * null.
 * A press (`byHand`) rolls for a new market class also where the world switched that off.
 * The whole pass is one act, asked for from any seat; the arrival hooks fire on the seat that ran it.
 * @param {{name?: string, system: {hasMarket?: boolean}}} location
 * @param {number} [time] the time to settle to; a player's press is settled to the clock
 * @param {{byHand?: boolean}} [o]
 * @returns {Promise<{changed: boolean, arrived: number, deferred: string | null} | {error: string}>}
 */
export async function processLocation(location, time = now(), { byHand = false } = {}) {
  if (!location.system.hasMarket) return { changed: false, arrived: 0, deferred: null };
  // Each pass is one of its own: a class that moved while another ran is read by the next.
  const answer = await pressHiring("month", location, { time, byHand, pass: foundry.utils.randomID() });
  // Told on the seat that asked, whichever computer settled it.
  for (const name of answer.unpaid ?? []) notifyGuidance("warn", game.i18n.format("ACKS-HENCHMEN.posting.feeRefused", { name, location: location.name }));
  return answer;
}

defineActs({
  "hiring.month": {
    steps: SEARCH_ACT.steps,
    // One that waits may take over and pay during the pass.
    writes: (location) => Promise.all(listOf(location, "postings").filter(isLive).map((p) => actorAt(p.employerUuid))),
    yours: (location) => Promise.resolve([location]),
    run: async (turn) => {
      const { time, byHand, requestUserId } = turn.request;
      const { arrivals, ...result } = await settleMonth(turn, requestUserId ? now() : time, Boolean(byHand));
      for (const [segment, count] of arrivals) Hooks.callAll(HOOKS.CANDIDATES_ARRIVED, { location: turn.location, segment, count });
      return { ok: true, ...result };
    },
  },
});

/**
 * Roll a market's month again once its class is no longer the one it was rolled at (the Judge's word, its families, a class shift).
 * @param {Actor} location
 * @returns {Promise<void>}
 */
export async function followMarketClass(location) {
  if (location.system.hasMarket && classMoved(listOf(location, "marketRolls"), location.system.marketClass)) await processLocation(location);
}

/** @typedef {{status: string, employerUuid: string, spec: {kind: string, toObject?: () => {kind: string}}, commissioned?: boolean, createdTime: number, since?: number|null, monthStartTime: number}} SearchRow a stored directed search */

/**
 * Whether a directed search rolls now: when the calendar's month has turned
 * since its last roll, and for a commission that has not rolled yet, when a
 * full month has passed since it was posted (JJ 119).
 * @param {SearchRow} posting
 * @param {number} currentTime
 * @param {number|null} calStart  the current month's first second
 * @returns {boolean}
 */
function searchRollDue(posting, currentTime, calStart) {
  if (calStart == null) return false;
  const began = beganAt(posting);
  if (awaitsThrow(posting)) {
    const days = monthsToDays(1);
    return days != null && currentTime >= began + days * secondsPerDay();
  }
  return posting.monthStartTime < calStart;
}

/**
 * Whether a pass has table work beyond the month roll, from the rows and the
 * clock alone, so an advance with nothing due reads no table: an active
 * posting whose weekly fee has come due, a directed search whose month has
 * turned, a posting not yet on its segment's roll month, or a network posting
 * whose employer has no roll for it this month and whose roll can be made
 * (`networkMayRoll`: the employer's class is the larger one and the arrival
 * shares are not known unread), since a roll that is never recorded would
 * stay due on every pass. A general post's segments are
 * every rolled `henchman:` segment.
 * @param {Post[]} postings
 * @param {MarketRoll[]} marketRolls
 * @param {NetworkRoll[]} networkRolls
 * @param {number} currentTime
 * @param {number | null} calStart
 * @param {(posting: Post) => boolean} networkMayRoll
 */
function postWorkDue(postings, marketRolls, networkRolls, currentTime, calStart, networkMayRoll) {
  return postings.some((p) => {
    if (p.status === "waiting") return automationOn("automateSearchTakeover") && !payerOf(postings, p);
    if (p.status !== "active") return false;
    if (Math.floor((currentTime - p.createdTime) / secondsPerWeek()) + 1 > p.feesPaid.length) return true;
    if (PRIVATE_KINDS.includes(p.spec.kind) && searchRollDue(/** @type {SearchRow} */ (p), currentTime, calStart)) return true;
    if (!p.segment) return false;
    const rolls = marketRolls.filter((r) => (p.segment === "henchman:*" ? r.segment.startsWith("henchman:") : r.segment === p.segment));
    const anchor = rolls[0]?.monthStartTime;
    if (anchor == null) return false;
    if (p.monthStartTime !== anchor) return true;
    return Boolean(p.network) && networkMayRoll(p) && networkRolls.every((r) => !(r.employerUuid === p.employerUuid && r.monthStartTime === anchor && rolls.some((x) => x.segment === r.segment)));
  });
}

/**
 * What a waiting search with no payer goes on from: the search that last paid for it while the week paid for still
 * runs, else itself, begun now, on the month's throw where one was made and on a new one where none was.
 * @param {Post[]} postings
 * @param {Post} waiting
 * @param {DirectedRoll[]} directedRolls
 * @param {number} currentTime
 * @returns {Post}
 */
function lastPayer(postings, waiting, directedRolls, currentTime) {
  const key = searchKey(waiting.spec);
  const last = postings.findLast((p) => p.status === "closed" && sameSearch(p, waiting) && currentTime < p.createdTime + Math.max(1, p.feesPaid.length) * secondsPerWeek());
  if (last) return last;
  const thrown = directedRolls.find((r) => r.key === key && monthKey(r.time) === monthKey(currentTime));
  // Before the month's start, a search that throws at once is due its throw (`searchRollDue`).
  const monthStartTime = waiting.commissioned ? currentTime : (thrown?.time ?? -1);
  return { ...waiting, since: currentTime, monthStartTime, totalAvailable: thrown?.total ?? 0, rollDetail: thrown?.detail ?? "" };
}

/** `processLocation`'s body, inside its act's turn; `arrivals` counts new candidates by segment. */
async function settleMonth(turn, /** @type {number} */ currentTime, /** @type {boolean} */ byHand) {
  const { location } = turn;
  await placesReady(location);
  const sys = location.system;
  const postings = listOf(location, "postings");
  let candidates = listOf(location, "candidates");
  let marketRolls = listOf(location, "marketRolls");
  let networkRolls = listOf(location, "networkRolls");
  let directedRolls = listOf(location, "directedRolls");
  const ledger = listOf(location, "searchLedger");
  /** @type {import("../../lib/market-acts.mjs").LogRow[]} */
  const rows = [];
  /** @type {string[]} whose searches ended for an unpaid week */
  const unpaid = [];
  let changed = false;
  let monthAnchorTime = sys.monthAnchorTime ?? 0;
  // An anchor of 0 is the clock's start, not "never rolled": the market's own
  // rolls and log say whether a month has been rolled (`marketAnchored`).
  const anchored = marketAnchored(sys);
  /** @type {Map<string, number>} */
  const arrivals = new Map();

  // 0. Month anchor: the WHOLE market rolls at the start of every month,
  // hiring or no hiring. With a world calendar the market month IS the
  // calendar month (anchor = the month's first second, so week-1 arrivals
  // land in its first week); a calendar with no month never rolls over after
  // its first roll. Initialize on first contact; on rollover, purge all
  // public rows (hired candidates are actors now) and re-roll. Multiple
  // unobserved months: only the current one matters.
  let monthRolled = false;
  /** @type {NetworkRoll[]} the network rolls a new class did away with, for the time each was made */
  let networkRollsBefore = [];
  const calStart = monthStartAt(currentTime);
  const rolledOver = anchored && calStart != null && monthAnchorTime < calStart;
  // Rolling REPLACES the whole shared market, so never roll while the
  // availability tables are unloaded — that would persist an empty market
  // over a full one. Keep the existing market intact and retry on the next
  // process. See docs/henchmen/DECISIONS.md,
  // "A month roll never fires against an unloaded table registry".
  // The same holds with the tables loaded but the arrival shares not
  // imported: a rolled month with no week to arrive in would persist an
  // empty market just the same.
  const marketDue = !anchored || rolledOver;
  // A market with no class cannot roll, so its month is no work to load a table for.
  const moved = !marketDue && (byHand || automationOn("marketsFollowClass")) && classMoved(marketRolls, sys.marketClass);
  const rollDue = (marketDue || moved) && sys.marketClass != null;
  // A network posting rolls only where its employer reads the market one class larger and the arrival shares are not known to be unread (`rollNetworkSupplement` records no roll otherwise).
  const networkMayRoll = (/** @type {Post} */ p) => {
    const employer = docOf(p.employerUuid);
    const town = sys.marketClass;
    const mc = employer ? effectiveMarketClass(location, employer) : null;
    if (town == null || mc == null || mc >= clampMarketClass(town)) return false;
    const shares = state(ARRIVALS_DOC, ARRIVALS_TABLE);
    return shares === "pending" || (shares === "held" && Boolean(arrivalShares()));
  };
  // What is due is read from the rows and the clock alone: a pass with nothing due loads no table, and a pass whose set did not load leaves its table steps for the next.
  const due = rollDue || postWorkDue(postings, marketRolls, networkRolls, currentTime, calStart, networkMayRoll);
  if (due) await henchmenSets.recruit.load();
  const inHand = !due || henchmenSets.recruit.inHand();
  const tablesLoaded = rollDue && (hasDoc("availability") || present("availability")) && inHand;
  const sharesImported = rollDue && Boolean(arrivalShares());
  let deferred = null;
  if (rollDue && !tablesLoaded) {
    console.warn(`${MODULE_ID} | market roll deferred for "${location.name}": availability tables not loaded (book not re-imported?)`);
  } else if (rollDue && !sharesImported) {
    deferred = "arrivals-missing";
    console.warn(`${MODULE_ID} | market roll deferred for "${location.name}": arrival shares not imported (Rules tables)`);
  }
  if (rollDue && tablesLoaded && sharesImported) {
    // A posting that advertised the same thing for a whole month upgrades to
    // a COMMISSION (the JJ mechanic): `advertVeteran` marks postings that
    // already existed when the ending month began, so their next directed
    // re-roll (below) shifts one rarity toward common.
    if (rolledOver) {
      for (const p of postings) {
        if (p.status === "active" && !p.advertVeteran && beganAt(p) < monthAnchorTime) {
          p.advertVeteran = true;
          changed = true;
        }
      }
    }

    if (!anchored) {
      monthAnchorTime = calStart ?? currentTime;
    } else if (calStart != null && !moved) {
      monthAnchorTime = calStart;
    }

    // Inside a month a new class rolls the same weeks again, around the people already dealt with.
    const stayed = moved ? candidates.filter(staysOn) : [];
    const rollTime = moved ? (marketRolls.find((r) => r.rolledTime != null)?.rolledTime ?? currentTime) : currentTime;
    const month = await rollMonth(location, monthAnchorTime, rollTime, { stayed, at: currentTime });
    // Replaced directed results (monthLong) belong to the ENDED month and
    // expire with it: the new month's pool is the whole market.
    candidates = [...stayed, ...month.candidates];
    marketRolls = month.marketRolls;
    // a network roll belongs to its month, as the people it found do
    networkRollsBefore = moved ? networkRolls : [];
    networkRolls = moved ? [] : networkRolls.filter((r) => r.monthStartTime === monthAnchorTime);
    directedRolls = directedRolls.filter((r) => monthKey(r.time) === monthKey(currentTime));
    changed = true;
    monthRolled = !moved;
    rows.push({ time: currentTime, type: "monthRoll", note: `anchor ${monthAnchorTime}: ${month.marketRolls.length} segments, ${month.candidates.length} candidates` });
  }
  // Optional RAW slavery (JJ 409): each fresh market month, remind the GM
  // what the slave market offers. Gated by setting + imported tables.
  // Best-effort: a card failure must never stall market processing.
  if (monthRolled) await postSlaveMarketCard(location).catch((error) => console.warn(`${MODULE_ID} | slave-market card failed`, error));
  // Keep active generic postings' info in sync with the current month; a
  // network posting rolls its supplement once the month has a market. The
  // general post's segments are the levels the availability grid lists.
  for (const posting of postings) {
    if (!due || !inHand || posting.status !== "active" || !posting.segment) continue;
    const segments = postingSegments(posting.segment);
    const anchor = marketRolls.find((r) => segments.includes(r.segment))?.monthStartTime;
    if (anchor == null) continue;
    if (posting.monthStartTime !== anchor) {
      posting.monthStartTime = anchor;
      changed = true;
    }
    if (posting.network) {
      try {
        const employer = await actorAt(posting.employerUuid);
        const before = networkRolls.length;
        const rollTime = networkRollsBefore.find((r) => r.employerUuid === posting.employerUuid && segments.includes(r.segment))?.rolledTime ?? currentTime;
        candidates.push(...(await rollNetworkSupplement({ location, posting, employer, anchor, marketRolls, networkRolls, rollTime, stayed: candidates.filter(staysOn), at: currentTime })));
        if (networkRolls.length !== before) changed = true;
      } catch (error) {
        console.warn(`${MODULE_ID} | network roll failed for posting ${posting.id}`, error);
      }
    }
    const pool = postingPool(posting, marketRolls, networkRolls, anchor);
    if (posting.totalAvailable !== pool.total || posting.rollDetail !== pool.detail) {
      posting.totalAvailable = pool.total;
      posting.rollDetail = pool.detail;
      changed = true;
    }
  }

  // 1. Arrivals: pending candidates whose week has come. (Pending rows are
  // GM-only information everywhere — players never see who hasn't arrived.)
  for (const c of candidates) {
    if (c.status === "pending" && c.availableFromTime <= currentTime) {
      c.status = "available";
      changed = true;
      const key = c.segment || c.privateToUuid || "private";
      arrivals.set(key, (arrivals.get(key) ?? 0) + (c.quantity ?? 1));
    }
  }

  // 1b. Weekly churn: a SHARED-pool candidate stays on the market for ONE
  // WEEK after arriving — unhired, they take other work and DISAPPEAR.
  // Exempt: REPLACED candidates (monthLong): the person a recruiter's search
  // found stays available the whole month instead of the weekly rotation.
  const before = candidates.length;
  candidates = candidates.filter(
    (c) => !(c.status === "available" && !c.monthLong && currentTime - c.availableFromTime >= secondsPerWeek()),
  );
  if (candidates.length !== before) changed = true;

  // 1c. Special hires: expire entries past their time limit (GM entries
  // default to none; found recruits default to the market month's end).
  const specialHires = listOf(location, "specialHires");
  for (const entry of specialHires) {
    if (entry.status === "available" && entry.expiresTime > 0 && currentTime >= entry.expiresTime) {
      entry.status = "expired";
      changed = true;
    }
  }

  // 2. Weekly fees per active posting (fee per week per type searched —
  // each posting pays its own ROLLED fee every week it runs). Per-posting
  // try/catch: one unpayable employer (a permission on a player-run pass)
  // must never stall the whole board. A week the employer does not pay —
  // refused, or an employer that no longer exists — ends the search there:
  // the posting closes and stops granting its candidates.
  // A search whose payer stops goes to the board that has waited longest, which
  // pays from that week on; the queue grows by each that takes over.
  const paying = postings.filter((p) => p.status === "active");
  const handOn = (/** @type {Post} */ stopped, /** @type {number} */ at) => {
    const next = automationOn("automateSearchTakeover") ? takeOver(postings, stopped, at) : null;
    if (next) paying.push(next);
  };
  if (inHand) {
    for (const p of postings.filter((one) => one.status === "waiting")) handOn(lastPayer(postings, p, directedRolls, currentTime), currentTime);
  }
  for (const posting of paying) {
    if (!inHand || posting.status !== "active") continue;
    try {
      const employer = await actorAt(posting.employerUuid);
      const weeksElapsed = Math.floor((currentTime - posting.createdTime) / secondsPerWeek()) + 1;
      const feesPaid = posting.feesPaid.length;
      // The fee is read at the market class: a week that is due loads the settlement table where the class comes from it.
      const feeClass = weeksElapsed > feesPaid ? feeMarketClass(location, employer, posting) : null;
      for (let w = feesPaid; w < weeksElapsed && feeClass != null; w++) {
        const weekAt = posting.createdTime + w * secondsPerWeek();
        if (posting.ending) {
          posting.status = "closed";
          changed = true;
          handOn(posting, weekAt);
          break;
        }
        const payer = payerOf(postings, posting);
        if (payer && payer !== posting && posting.employerUuid) {
          posting.status = "waiting";
          changed = true;
          break;
        }
        // An employer that no longer exists pays nothing; a search with none named is the Judge's own.
        const fee = employer || !posting.employerUuid ? await rollWeeklyFee(location, { marketClass: feeMarketClass(location, employer, posting), kind: posting.spec.kind, fee: posting.fee }) : null;
        if (!fee || (employer && !(await payWeeklyFee(turn, employer, fee.gp)))) {
          posting.status = "closed";
          const name = employer?.name ?? "?";
          rows.push({ time: currentTime, type: "feeRefused", note: `${posting.segment || posting.rollDetail || posting.spec.kind} for ${name}`, actorUuid: posting.employerUuid });
          unpaid.push(name);
          changed = true;
          handOn(posting, weekAt);
          break;
        }
        posting.feesPaid.push({ time: currentTime, gp: fee.gp });
        ledger.push({ time: currentTime, gp: fee.gp, postingId: posting.id, paidByUuid: posting.employerUuid });
        changed = true;
        await feeCard(location, employer, w + 1, fee);
      }
    } catch (error) {
      console.warn(`${MODULE_ID} | weekly fee failed for posting ${posting.id}`, error);
    }
    posting.lastProcessedTime = currentTime;
  }

  // 3a. Directed searches re-roll monthly while active (JJ ch. 3,
  // "Commissioning the Hire of a Henchman") and apply as POOL REPLACEMENT
  // against the fresh month. Contending searches resolve MORE SPECIFIC FIRST (class+
  // level > class > class proficiency > general proficiency), random order
  // on ties; each consumes replacement targets before the next.
  const duePrivates = postings.filter((/** @type {SearchRow} */ p) => {
    if (!inHand || p.status !== "active" || !PRIVATE_KINDS.includes(p.spec.kind)) return false;
    return searchRollDue(p, currentTime, calStart);
  });
  duePrivates.sort(
    (a, b) =>
      specSpecificity(b.spec.toObject?.() ?? b.spec) - specSpecificity(a.spec.toObject?.() ?? a.spec) || uniform() - 0.5,
  );
  for (const posting of duePrivates) {
    try {
      const employer = await actorAt(posting.employerUuid);
      // With no class known the posting keeps its results.
      const mc = effectiveMarketClass(location, employer, { network: Boolean(posting.network) });
      if (mc == null) continue;
      // This recruiter's previous directed results purge on re-roll. The
      // empty-uuid branch is load-bearing, not an optimisation — see
      // docs/henchmen/DECISIONS.md, "The empty-uuid guard on directed purge
      // is load-bearing".
      const key = searchKey(posting.spec);
      const theirs = (/** @type {Candidate} */ c) => (posting.employerUuid ? c.privateToUuid === posting.employerUuid : c.monthLong && !c.privateToUuid && c.highlightFor === "");
      candidates = candidates.filter((c) => (c.foundBy ? c.foundBy !== key : !theirs(c)));
      // Detached copy. The stored spec carries no commission, so a
      // commissioned post, and a month-old advert, re-roll as one here.
      const spec = { ...(posting.spec.toObject?.() ?? posting.spec) };
      if (posting.commissioned || posting.advertVeteran) spec.commissioned = true;
      const result = await rollOffered(location, spec, mc, posting.number, Boolean(posting.number));
      if (!result.error) {
        directedRolls = [...directedRolls.filter((r) => r.key !== key), { key, time: currentTime, total: result.quantity, detail: result.detail }];
        posting.totalAvailable = result.quantity;
        posting.rollDetail = result.detail;
        posting.monthStartTime = currentTime;
        await classRacesReady();
        const n = applyDirectedReplacement({
          location,
          spec,
          employerUuid: posting.employerUuid,
          quantity: result.quantity,
          rarity: result.rarity,
          candidates,
        });
        rows.push({ time: currentTime, type: "replace", note: `${result.detail || spec.kind}: ${n} of ${result.quantity} rolled replaced for ${employer?.name ?? "?"}` });
      }
      changed = true;
    } catch (error) {
      console.warn(`${MODULE_ID} | directed re-roll failed for posting ${posting.id}`, error);
    }
  }

  // (Shared-segment rollover is handled by the month anchor in step 0 —
  // the whole market re-rolls together at each month's start.)

  if (changed) {
    await turn.save({
      "system.market.postings": postings,
      "system.market.candidates": candidates,
      "system.market.marketRolls": marketRolls,
      "system.market.networkRolls": networkRolls,
      "system.market.directedRolls": directedRolls,
      "system.market.monthAnchorTime": monthAnchorTime,
      "system.market.specialHires": specialHires,
      "system.market.searchLedger": ledger,
      ...logged(location, rows),
    });
  }
  return { changed, arrived: [...arrivals.values()].reduce((s, n) => s + n, 0), deferred, arrivals, unpaid };
}

/**
 * Whether a candidate's identity is hidden from a viewer: a non-GM sees a
 * masked segment's candidates unnamed, unless one of the viewer's own active
 * postings covers that segment (`coveredSegments`, or `coversAllHenchmen` for a
 * henchman segment), which is how an employer keeps seeing what they posted for.
 *
 * @param {{isGM: boolean, segment: string, maskedSegments: Set<string>, coveredSegments: Set<string>, coversAllHenchmen: boolean}} facts
 * @returns {boolean}
 */
export function candidateMasked({ isGM, segment, maskedSegments, coveredSegments, coversAllHenchmen }) {
  if (isGM || !segment || !maskedSegments.has(segment)) return false;
  if (coveredSegments.has(segment)) return false;
  return !(segment.startsWith("henchman:") && coversAllHenchmen);
}

/**
 * Does a directed-search spec match this candidate? A directed CLASS search
 * reveals every available candidate of that class (and, for the class+level
 * tier, that level) to the poster — not only the ones the replacement mechanic
 * converted. A proficiency-only search matches the tag the replacement stamps
 * on `notes` (best-effort — a bare walk-in carries no proficiency record).
 * Shared-segment specs (general henchman, mercenary, specialist) are NOT
 * directed and never match here; they are covered by the segment logic.
 * @param {Partial<Spec>} spec
 * @param {Candidate} c
 */
function directedSpecMatches(spec, c) {
  const { kind = "" } = spec;
  const wantsClass = kind === "henchmanByClass" || kind === "henchmanByClassProficiency";
  const wantsProf = kind === "henchmanByProficiency" || kind === "henchmanByClassProficiency";
  if (!wantsClass && !wantsProf) return false;
  if (wantsClass) {
    if (!spec.classKey) return false;
    if ((c.classKey ?? "").toLowerCase() !== spec.classKey.toLowerCase()) return false;
    // class+level tier: the level was part of what was sought.
    if (spec.level != null && (c.level ?? null) !== spec.level) return false;
    return true;
  }
  // proficiency-only search: only a candidate carrying the proficiency tag matches.
  const name = (spec.proficiencyName ?? "").toLowerCase();
  return Boolean(name) && (c.notes ?? "").toLowerCase().includes(name);
}

/**
 * The market rows this seat is shown, and which of them masked: the one test
 * the location sheet's candidate tabs and Hire as Group both list by. A
 * Judge's seat is shown every row, unmasked. A player's is shown a row private
 * to a character it owns, a network find of its own, and, on offer or hired, a
 * row its own directed search found or matches, then by the world's
 * `playerMarketVisibility`: every row, none, or the segments its own active
 * postings cover.
 * @param {Post[]} postings  The market's postings, as plain objects.
 * @returns {{shown: (c: Candidate) => boolean, masked: (c: Candidate) => boolean, ownedUuids: string[], matchesDirected: (c: Candidate) => boolean}}
 */
export function marketView(postings) {
  const isGM = game.user.isGM;
  const visibility = getSetting("playerMarketVisibility");
  const ownedUuids = isGM ? [] : game.actors.filter((a) => a.isOwner).map((a) => a.uuid);
  // A posting covers its shared segment; the GENERAL henchman post
  // ("henchman:*", the option players buy) covers every henchman level.
  const coveredSegments = new Set();
  let coversAllHenchmen = false;
  for (const p of postings) {
    if (!isLive(p)) continue;
    if (!(isGM || ownedUuids.includes(p.employerUuid))) continue;
    if (p.segment === "henchman:*") coversAllHenchmen = true;
    else if (p.segment) coveredSegments.add(p.segment);
  }
  const maskedSegments = new Set(postings.filter((p) => p.segment && p.playersSeeDetails === false).map((p) => p.segment));
  // A viewer's own active DIRECTED (private, no shared segment) searches
  // reveal every matching available candidate to them. This only ADDS
  // visibility; it never hides a candidate.
  const myDirected = isGM ? [] : postings.filter((p) => isLive(p) && !p.segment && ownedUuids.includes(p.employerUuid));
  const myDirectedSpecs = myDirected.map((p) => p.spec.toObject?.() ?? p.spec);
  // Whoever a search found is found for every board that makes it, once its own throw is made.
  const myKeys = new Set(myDirected.filter((p) => !awaitsThrow(p)).map((p) => searchKey(p.spec)));
  const matchesDirected = (/** @type {Candidate} */ c) => myDirectedSpecs.some((s) => directedSpecMatches(s, c));
  const shown = (/** @type {Candidate} */ c) => {
    if (isGM) return true;
    if (c.foundBy && myKeys.has(c.foundBy)) return ["available", "hired"].includes(c.status);
    if (c.privateToUuid) return ownedUuids.includes(c.privateToUuid) && ["available", "hired"].includes(c.status);
    // a network find exists only in its holder's market
    if (c.networkFor && !ownedUuids.includes(c.networkFor)) return false;
    if (!["available", "hired"].includes(c.status)) return false;
    // A replaced candidate is always visible to the recruiter whose
    // directed search found them (highlighted, month-long).
    if (c.highlightFor && ownedUuids.includes(c.highlightFor)) return true;
    if (matchesDirected(c)) return true;
    if (visibility === "none") return false;
    if (visibility === "all") return true;
    if (c.segment.startsWith("henchman:") && coversAllHenchmen) return true;
    return coveredSegments.has(c.segment);
  };
  const masked = (/** @type {Candidate} */ c) => candidateMasked({ isGM, segment: c.segment, maskedSegments, coveredSegments, coversAllHenchmen });
  return { shown, masked, ownedUuids, matchesDirected };
}

/**
 * Process every location actor in the world (GM-side time hook target).
 *  Each location computes its own effective time (market offsets included).
 */
export async function processAllLocations() {
  const type = `${MODULE_ID}.location`;
  for (const actor of game.actors.filter((a) => a.type === type)) await processLocation(actor);
}
