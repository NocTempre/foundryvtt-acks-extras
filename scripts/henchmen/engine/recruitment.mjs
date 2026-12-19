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
 *  - SPECIFIC searches (by class or proficiency, JJ 118) are paid and rolled
 *    SEPARATELY, privately, per recruiter — once per month per specification,
 *    capped by the market's base henchman availability.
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
  ARRIVALS_DOC,
  ARRIVALS_TABLE,
  shiftMarketClass,
  searchFeeFormula,
  clampMarketClass,
  postingSegments,
  networkSupplement,
  henchmanLevels,
} from "../rules/availability.mjs";
import { parseAvailability } from "../rules/dice.mjs";
import { rollClassFromDistribution, rollRandomLevel, rollProficiencyLevel } from "../rules/candidates.mjs";
import { generateIdentity, classRacesReady } from "../rules/identity.mjs";
import { henchmanWage, COMPOSITE_TROOP, wageTroopType } from "../rules/wages.mjs";
import { getTable, hasDoc } from "../rules/tables.mjs";
import { henchmenSets, refuseAnswer } from "../rules.mjs";
import { optTable, present, state } from "../../lib/tables.mjs";
import { collectEffectModifiers } from "../effects.mjs";
import { getSetting } from "../settings.mjs";
import * as adapter from "../acks-adapter.mjs";
import { executeAsGM, registerHandler, judgeDeclares, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { now, marketAnchored } from "../time.mjs";
import { monthKey, monthStart as monthStartAt, monthsToDays, secondsPerDay, secondsPerWeek } from "../../lib/world-time.mjs";
import { postSlaveMarketCard } from "./slavery-market.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { actorAt, docOf, judgesAndOwners } from "../../lib/util.mjs";
import { placesReady } from "../../lib/place.mjs";
import { appendMarketLog } from "../../location/data/market-log.mjs";
import { serializeMarketWrite } from "../../markets/engine/market-writes.mjs";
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

/** The market's own word on class rarity, as plain rows, for `rollMonthlyPool`. */
function rarityOverridesOf(location) {
  return (location?.system?.market?.rarityOverrides ?? []).map((r) => r.toObject?.() ?? r);
}

/** The classes the market never offers, for every class draw and `rollMonthlyPool`. */
function blockedClassesOf(location) {
  return [...(location?.system?.market?.blockedClasses ?? [])].filter(Boolean);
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
 * Append to the location's market ledger (rollback record), capped at the
 * ledger's one length. A row about an employer's own dealing carries their
 * `actorUuid`, which is what lets the markets feature count it as a visit.
 */
export function marketLogAppend(list, time, type, note, { actorUuid = "" } = {}) {
  return appendMarketLog(list, actorUuid ? { time, type, note, actorUuid } : { time, type, note });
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
 */
export function applyDirectedReplacement({ location, spec, employerUuid, quantity, rarity, candidates }) {
  if (!(quantity > 0)) return 0;
  const eligible = candidates.filter(
    (c) =>
      String(c.segment ?? "").startsWith("henchman:")
      && (c.level ?? 0) >= 1
      && ["pending", "available"].includes(c.status)
      && !c.highlightFor
      // another employer's network find is outside this recruiter's market
      && (!c.networkFor || c.networkFor === (employerUuid ?? ""))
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
    c.privateToUuid = employerUuid ?? "";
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
    c.highlightFor = employerUuid ?? "";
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
async function buildCandidates({ location, spec, total, marketClass, segment, privateToUuid, monthStart, rarity, notBefore = 0 }) {
  await classRacesReady();
  const split = arrivalSplit(total, arrivalShares());
  if (!split) return [];
  const [w1, w2, w3] = split;
  const weeks = [
    { week: 1, count: w1 },
    { week: 2, count: w2 },
    { week: 3, count: w3 },
  ];
  const candidates = [];
  const mass = isMassSpec(spec);
  const demographics = demographicsOf(location);
  const rand = uniform;

  for (const { week, count } of weeks) {
    if (count <= 0) continue;
    // Late rolls schedule from the roll time, not the month start — see
    // docs/henchmen/DECISIONS.md, "Late market rolls schedule from the roll,
    // not the month start".
    const availableFromTime = Math.max(monthStart + (week - 1) * secondsPerWeek(), notBefore + (week - 1) * secondsPerWeek());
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
      // (RR 164: a settlement has one of the two, not both); troop types
      // without a human wage (e.g. dwarven mounted crossbowmen) fall back
      // to their race's wage.
      let wageType = spec.troopType;
      let labelKey = spec.kind === "mercenary" ? `ACKS-HENCHMEN.troop.${spec.troopType}` : `ACKS-HENCHMEN.specialist.${spec.specialistType}`;
      if (spec.troopType === COMPOSITE_TROOP) {
        wageType = wageTroopType(spec.troopType, location.system.market?.compositeVariant);
        labelKey = `ACKS-HENCHMEN.troop.${wageType}`;
      }
      const row
        = spec.kind === "mercenary"
          ? (optTable("wages", "mercenaryWages")?.rows ?? []).find((r) => r.type === wageType)
          : (optTable("availability", "specialistAvailability")?.rows ?? []).find((r) => r.type === spec.specialistType);
      const mercWage = row?.wages ? (row.wages.man ?? Object.values(row.wages).find((w) => w != null) ?? null) : null;
      candidates.push({
        ...base,
        id: foundry.utils.randomID(),
        name: game.i18n.localize(labelKey),
        quantity: count,
        wageGp: spec.kind === "mercenary" ? mercWage : (row?.wage ?? null),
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
        candidate.wageGp = row?.wage ?? null;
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
 * the availability table lists, every mercenary troop type (camel troops only
 * in desert realms), every specialist type.
 */
export function allSegmentSpecs(location) {
  const specs = [];
  for (const level of henchmanLevels()) specs.push({ kind: "henchman", level });
  for (const row of optTable("availability", "mercenaryAvailability")?.rows ?? []) {
    if (row.desert && !location.system.market?.desertRealm) continue;
    specs.push({ kind: "mercenary", troopType: row.type });
  }
  for (const row of optTable("availability", "specialistAvailability")?.rows ?? []) {
    specs.push({ kind: "specialist", specialistType: row.type });
  }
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
 * caller keeps the market it has.
 * @returns {Promise<{candidates: object[], marketRolls: object[]}|{error: string}>}
 */
export const rollMonth = henchmenSets.recruit.command(async (location, anchorTime, rollTime = anchorTime) => {
  const marketClass = location.system.marketClass; // the town's own stock
  if (marketClass == null) return { error: "no-market-class" };
  if (!arrivalShares()) return { error: "arrivals-missing" };
  const candidates = [];
  const marketRolls = [];
  for (const spec of allSegmentSpecs(location)) {
    const segment = segmentKeyFor(spec);
    const result = await rollMonthlyPool(spec, marketClass, rollDice);
    if (result.error) continue;
    marketRolls.push({ segment, monthStartTime: anchorTime, total: result.quantity, detail: result.detail });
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
      })),
    );
  }
  return { candidates, marketRolls };
}, { refuse: refuseAnswer });

/**
 * What an employer's mercantile network adds to a generic posting's segments
 * this market month (RR ch. 2, Mercantile Network: hiring retainers in a
 * market they have entered before, it reads one class larger). Each segment
 * rolls once per employer per month at that class, wherever the roll is
 * already in `networkRolls` it stands, and the people beyond the town's own
 * roll join the pool as the employer's alone (`networkFor`). Pushes onto
 * `networkRolls`; returns the new candidates.
 */
async function rollNetworkSupplement({ location, posting, employer, anchor, marketRolls, networkRolls, rollTime }) {
  if (!posting.network || !posting.segment || !employer || anchor == null) return [];
  // The general post's segments are the levels the availability grid lists.
  // The class and the availability tables are loaded only for a segment this month's network roll has not covered.
  const unrolled = (segment) => networkRolls.every((r) => !(r.employerUuid === employer.uuid && r.segment === segment && r.monthStartTime === anchor));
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
    networkRolls.push({ employerUuid: employer.uuid, segment, monthStartTime: anchor, marketClass: mc, total: result.quantity, detail: result.detail ?? "" });
    const shared = marketRolls.find((r) => r.segment === segment)?.total ?? 0;
    const extra = networkSupplement(result.quantity, shared);
    if (!extra) continue;
    const built = await buildCandidates({ location, spec, total: extra, marketClass: mc, segment, privateToUuid: "", monthStart: anchor, notBefore: rollTime });
    for (const c of built) c.networkFor = employer.uuid;
    found.push(...built);
  }
  return found;
}

/**
 * A generic posting's pool as its employer reads it this month: the town's
 * roll of each segment it reaches, and what the employer's network roll
 * found beyond it.
 * @returns {{total: number, detail: string}}
 */
function postingPool(posting, marketRolls, networkRolls, anchor) {
  const segments = postingSegments(posting.segment);
  const rows = marketRolls.filter((r) => segments.includes(r.segment));
  const shared = rows.reduce((sum, r) => sum + (r.total ?? 0), 0);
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

/**
 * Roll and charge one week's search fee (RR 162: fee per week per hireling
 * type, rolled), at `marketClass` (the town's own unless the caller says;
 * `feeMarketClass`). Rolled once as a VISIBLE dice roll; the same total is
 * shown (to the Judges and the employer's owners), deducted, and logged.
 *
 * A fee the employer's purse refuses (short, away from this market, a relay
 * refused) is no charge: no card, `gp` 0, `refused` true, and the caller books
 * nothing. With no employer to charge (a Judge's search) the fee is shown and
 * never refused.
 * @param {Actor} location
 * @param {Actor|null} employer
 * @param {number} week - the week number being charged (for the card)
 * @param {object} [opts]
 * @param {boolean} [opts.judge=false] - the Judge declares the post this fee opens (`spendGold`'s `judge`)
 * @param {number} [opts.marketClass] - the class the fee is read at
 * @returns {Promise<{gp: number, paid: boolean, refused: boolean}>}
 */
async function chargeWeeklyFee(location, employer, week = 1, { judge = false, marketClass = location.system.marketClass } = {}) {
  const mc = marketClass;
  const formula = searchFeeFormula(mc);
  const roll = await new Roll(formula).evaluate();
  const gp = roll.total;
  let paid = false;
  if (employer) {
    paid = await adapter.spendGold(employer, gp, game.i18n.format("ACKS-HENCHMEN.fee.reason", { name: location.name }), {
      chat: false, // the roll card below IS the receipt
      to: location,
      at: location,
      // Paid at this market: with coin on hand, or coin the market keeps.
      within: location,
      judge,
    });
    if (!paid) return { gp: 0, paid: false, refused: true };
  }
  // Show the fee as an actual roll so it never reads as a flat charge.
  // The employer's own owners read the receipt for the fee they paid.
  await postToJudges({
    flavor: game.i18n.format("ACKS-HENCHMEN.fee.card", { name: location.name, week, formula }),
    rolls: [roll],
    speaker: ChatMessage.getSpeaker({ actor: employer ?? location }),
    alsoTo: employer ? judgesAndOwners(employer) : [],
  });
  return { gp, paid, refused: false };
}

/**
 * Create a posting (paid search). Generic kinds join the shared segment
 * pool; specific kinds roll a private pool (JJ 118: once per month per
 * specification per recruiter, at the recruiter's effective market class,
 * capped by base henchman availability). `network` is the employer's choice
 * to search with their mercantile network: a directed search reads the
 * shifted class, a generic one adds `rollNetworkSupplement`'s finds, and the
 * fee is the shifted class's (`feeMarketClass`).
 */
export async function createPosting(location, rawSpec, employer, opts = {}) {
  // While another client holds the market's write chain the posting is made there and its
  // notices come back; a call that names another user's id is not this seat's and runs here.
  const own = game.user?.isGM ? null : game.user?.id;
  if (writerElsewhere() && (opts.requestUserId ?? null) === own) {
    const answer = await executeAsGM("createPosting", {
      locationUuid: location.uuid,
      spec: rawSpec,
      employerUuid: employer?.uuid ?? "",
      dedicatedSearcherUuid: opts.dedicatedSearcherUuid ?? "",
      playersSeeDetails: opts.playersSeeDetails ?? true,
      network: Boolean(opts.network),
    });
    return answer ?? { error: "no-writer" };
  }
  return createPostingHere(location, rawSpec, employer, opts);
}

/** `createPosting` on the client that holds the write chain: it never relays. */
const createPostingHere = henchmenSets.recruit.command(async (
  location,
  rawSpec,
  employer,
  { dedicatedSearcherUuid = "", playersSeeDetails = true, requestUserId = null, network = false } = {},
) => {
  const currentTime = now();
  // You cannot post a notice in a place that has no market to post it in.
  if (!location.system.hasMarket) return { error: "no-market" };
  // An unknown market class posts, rolls and charges nothing; a GM placement naming its level needs none.
  if (location.system.marketClass == null && !(PRIVATE_KINDS.includes(rawSpec.kind) && rawSpec.level >= 1 && !requestUserId)) return { error: "no-market-class" };
  // presentedLevel travels on the POSTING (RR 168 lie), not the spec — keep
  // it out of spec comparisons and storage.
  const { presentedLevel = null, ...spec } = rawSpec;
  const isPrivate = PRIVATE_KINDS.includes(spec.kind);
  // A GM's directed submit (no requestUserId) is a placement: it mints the
  // named candidate with no fee and no search, skipping the criteria and the
  // once-per-month-per-spec rule. That act is the Judge's by role, not by
  // ownership: a player reaches a candidate through the paid search.
  const gmAdd = isPrivate && !requestUserId;
  const segment = isPrivate ? "" : segmentKeyFor(spec);

  // A request carries the sender's id, never a GM's (`runRelayed` and the
  // dialog both send a GM as null). The employer is the sender's; a directed
  // search names its target; ownership of the employer is the only seat
  // check, and it holds for every kind. Enforced here so socket relays cannot
  // bypass the dialog.
  if (!senderOwns(requestUserId, employer?.actor ?? employer)) return { error: "not-yours" };
  if (requestUserId) {
    // A directed search must name what it seeks: a missing field, not a seat.
    if ((spec.kind === "henchmanByClass" || spec.kind === "henchmanByClassProficiency") && !spec.classKey) return { error: "criteria-required" };
    if ((spec.kind === "henchmanByProficiency" || spec.kind === "henchmanByClassProficiency") && !String(spec.proficiencyName ?? "").trim()) { return { error: "criteria-required" }; }
  }

  // A generic posting buys access to the shared pool's arrivals; with no
  // arrival shares imported none can be scheduled, so nothing is posted or
  // charged. A directed search replaces pool members and arrives nowhere. The
  // sender's own refusals above answer first, since they hold with or without
  // the import.
  if (!isPrivate && !arrivalShares()) return { error: "arrivals-missing" };

  // The lists are replaced whole, so every read of them runs inside the market's write chain.
  const written = await serializeMarketWrite(location, () =>
    writePosting(location, { spec, presentedLevel, isPrivate, gmAdd, segment, employer, currentTime, dedicatedSearcherUuid, playersSeeDetails, requestUserId, network }),
  );
  if (written.posting) Hooks.callAll(HOOKS.POSTING_CREATED, { location, posting: written.posting, employer });
  return written;
}, { refuse: refuseAnswer });

/** `createPosting`'s read, roll and write, run inside the market's write chain: it never queues another write on this market. */
async function writePosting(location, { spec, presentedLevel, isPrivate, gmAdd, segment, employer, currentTime, dedicatedSearcherUuid, playersSeeDetails, requestUserId, network }) {
  await placesReady(location);
  // Duplicate checks: one active search per employer per segment / spec-month.
  const postings = (location.system.postings ?? []).map((p) => p.toObject?.() ?? foundry.utils.deepClone(p));
  if (!isPrivate) {
    const dup = postings.find((p) => p.status === "active" && p.segment === segment && p.employerUuid === (employer?.uuid ?? ""));
    if (dup) return { error: "duplicate-segment" };
  } else if (!gmAdd) {
    // Once per month per TYPE of directed search per recruiter: a second
    // by-class search this month is blocked even for a different class. GM
    // placements are exempt (they are not searches).
    const month = monthKey(/** @type {number} */ (currentTime));
    const dup = postings.find(
      (/** @type {SearchRow} */ p) =>
        p.status === "active"
        && p.employerUuid === (employer?.uuid ?? "")
        && (p.spec.toObject?.() ?? p.spec).kind === spec.kind
        && (Boolean(p.commissioned) || (month != null && monthKey(p.monthStartTime) === month)),
    );
    if (dup) return { error: "duplicate-spec-this-month" };
  }

  const posting = {
    id: foundry.utils.randomID(),
    createdTime: currentTime,
    monthStartTime: currentTime,
    segment,
    employerUuid: employer?.uuid ?? "",
    dedicatedSearcherUuid,
    presentedLevel,
    spec,
    commissioned: Boolean(spec.commissioned),
    totalAvailable: 0,
    rollDetail: "",
    arrivalPlan: [],
    feesPaid: [],
    lastProcessedTime: currentTime,
    status: "active",
    playersSeeDetails,
    // a GM placement is nobody's search, so nobody's network
    network: Boolean(network) && Boolean(employer) && !gmAdd,
  };

  let newCandidates = [];
  let nextRolls = null;
  let networkRolls = null;
  let anchorUpdate = null;

  let replacedCandidates = null;
  let replacedCount = 0;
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
    const result = await rollMonthlyPool(spec, mc, rollDice, uniform, location.system.market?.classRarityTableId || "default", rarityOverridesOf(location), blockedClassesOf(location));
    if (result.error) return { error: result.error };
    // A commission rolls once a full month's fee is paid (`searchRollDue`); this roll only answered whether it can be made.
    if (!posting.commissioned) {
      posting.totalAvailable = result.quantity;
      posting.rollDetail = result.detail;
      replacedCandidates = (location.system.candidates ?? []).map((c) => c.toObject?.() ?? foundry.utils.deepClone(c));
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
    let rolls = (location.system.marketRolls ?? []).map((r) => r.toObject?.() ?? r);
    if (!marketAnchored(location.system) || !rolls.length) {
      const month = await rollMonth(location, currentTime);
      if (month.error) return { error: month.error };
      newCandidates = month.candidates;
      nextRolls = month.marketRolls;
      rolls = month.marketRolls;
      anchorUpdate = currentTime;
    }
    const anchor = anchorUpdate ?? location.system.monthAnchorTime;
    if (posting.network) {
      networkRolls = (location.system.networkRolls ?? []).map((r) => r.toObject?.() ?? { ...r });
      const before = networkRolls.length;
      const found = await rollNetworkSupplement({ location, posting, employer, anchor, marketRolls: rolls, networkRolls, rollTime: currentTime });
      newCandidates = [...newCandidates, ...found];
      if (networkRolls.length === before) networkRolls = null;
    }
    const pool = postingPool(posting, rolls, networkRolls ?? (location.system.networkRolls ?? []).map((r) => r.toObject?.() ?? r), anchor);
    posting.totalAvailable = pool.total;
    posting.rollDetail = pool.detail;
  }

  // A GM placement is not a paid search — no weekly fee, no ledger line.
  let fee = { gp: 0 };
  if (!gmAdd) {
    fee = await chargeWeeklyFee(location, employer, 1, {
      judge: judgeDeclares(requestUserId),
      marketClass: feeMarketClass(location, employer, posting),
    });
    // Nothing is persisted on a refusal: the month's rolls above are silent,
    // so dropping them shows nobody a market the employer did not pay to see.
    if (fee.refused) return { error: "fee-refused" };
    posting.feesPaid.push({ time: currentTime, gp: fee.gp });
  }

  const update = { "system.market.postings": [...postings, posting] };
  if (!gmAdd) {
    update["system.market.searchLedger"] = [
      ...(location.system.searchLedger ?? []).map((l) => l.toObject?.() ?? l),
      { time: currentTime, gp: fee.gp, postingId: posting.id, paidByUuid: employer?.uuid ?? "" },
    ];
  }
  // The employer's own search is stamped to them; a GM placement is nobody's dealing.
  const priorLog = (location.system.marketLog ?? []).map((l) => l.toObject?.() ?? l);
  const stamp = { actorUuid: employer?.uuid ?? "" };
  if (replacedCandidates) {
    // directed search: the pool itself was rewritten (replacements)
    update["system.market.candidates"] = newCandidates.length ? [...replacedCandidates, ...newCandidates] : replacedCandidates;
    update["system.market.marketLog"] = marketLogAppend(
      priorLog,
      currentTime,
      "replace",
      `${posting.rollDetail || spec.kind}: ${replacedCount} of ${posting.totalAvailable} rolled replaced for ${employer?.name ?? "?"}`,
      stamp,
    );
  } else {
    if (newCandidates.length) {
      update["system.market.candidates"] = [
        ...(location.system.candidates ?? []).map((c) => c.toObject?.() ?? c),
        ...newCandidates,
      ];
    }
    update["system.market.marketLog"] = gmAdd
      ? marketLogAppend(priorLog, currentTime, "gmPlace", `${posting.rollDetail} — ${newCandidates[0]?.name ?? "?"}`)
      : marketLogAppend(priorLog, currentTime, "posting", `${isPrivate ? spec.kind : segment} for ${employer?.name ?? "?"}${posting.network ? " (network)" : ""}`, stamp);
  }
  if (nextRolls) update["system.market.marketRolls"] = nextRolls;
  if (networkRolls) update["system.market.networkRolls"] = networkRolls;
  if (anchorUpdate) update["system.market.monthAnchorTime"] = anchorUpdate;
  await location.update(update);
  return { posting, fee, waits: Boolean(isPrivate && !gmAdd && posting.commissioned), replaced: replacedCount, gmPlaced: gmAdd, placedName: gmAdd ? newCandidates[0]?.name : undefined };
}

/* ------------------------- time processing ------------------------- */

/**
 * Idempotent due-processing for one location: arrivals, weekly fees per
 * active posting, monthly pool refresh (shared segments with an active
 * search; private searches re-roll monthly while active — JJ: "paying the
 * fee and rolling again each month"). `deferred` names why a due month roll
 * did not run on a world whose tables are loaded (`"arrivals-missing"`), else
 * null.
 * The whole pass runs inside the market's write chain; the arrival hooks fire after it.
 */
export async function processLocation(location, currentTime = now()) {
  const { arrivals, ...result } = await serializeMarketWrite(location, () => processLocationNow(location, currentTime));
  for (const [segment, count] of arrivals) {
    Hooks.callAll(HOOKS.CANDIDATES_ARRIVED, { location, segment, count });
  }
  return result;
}

/** @typedef {{status: string, employerUuid: string, spec: {kind: string, toObject?: () => {kind: string}}, commissioned?: boolean, createdTime: number, monthStartTime: number}} SearchRow a stored directed search */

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
  if (posting.commissioned && posting.monthStartTime === posting.createdTime) {
    const days = monthsToDays(1);
    return days != null && currentTime >= posting.createdTime + days * secondsPerDay();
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
 */
function postWorkDue(postings, marketRolls, networkRolls, currentTime, calStart, networkMayRoll) {
  return postings.some((p) => {
    if (p.status !== "active") return false;
    if (Math.floor((currentTime - p.createdTime) / secondsPerWeek()) + 1 > (p.feesPaid?.length ?? 0)) return true;
    if (PRIVATE_KINDS.includes(p.spec?.kind) && searchRollDue(/** @type {SearchRow} */ (p), currentTime, calStart)) return true;
    if (!p.segment) return false;
    const rolls = marketRolls.filter((r) => (p.segment === "henchman:*" ? String(r.segment).startsWith("henchman:") : r.segment === p.segment));
    const anchor = rolls[0]?.monthStartTime;
    if (anchor == null) return false;
    if (p.monthStartTime !== anchor) return true;
    return Boolean(p.network) && networkMayRoll(p) && networkRolls.every((r) => !(r.employerUuid === p.employerUuid && r.monthStartTime === anchor && rolls.some((x) => x.segment === r.segment)));
  });
}

/** `processLocation`'s body, run inside the market's write chain; `arrivals` counts new candidates by segment. */
async function processLocationNow(location, /** @type {number} */ currentTime) {
  await placesReady(location);
  const sys = location.system;
  // Not merely an optimisation: `system.market` is genuinely null on a place
  // without one, and every write below addresses `system.market.*` — there is
  // no subtree to write into.
  if (!sys.hasMarket) return { changed: false, arrived: 0, deferred: null, arrivals: new Map() };
  const postings = (sys.postings ?? []).map((p) => p.toObject?.() ?? foundry.utils.deepClone(p));
  let candidates = (sys.candidates ?? []).map((c) => c.toObject?.() ?? foundry.utils.deepClone(c));
  let marketRolls = (sys.marketRolls ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  let networkRolls = (sys.networkRolls ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  const ledger = (sys.searchLedger ?? []).map((l) => l.toObject?.() ?? foundry.utils.deepClone(l));
  let marketLog = (sys.marketLog ?? []).map((l) => l.toObject?.() ?? l);
  let changed = false;
  let monthAnchorTime = sys.monthAnchorTime || 0;
  // An anchor of 0 is the clock's start, not "never rolled": the market's own
  // rolls and log say whether a month has been rolled (`marketAnchored`).
  const anchored = marketAnchored(sys);
  const arrivals = new Map();

  // 0. Month anchor: the WHOLE market rolls at the start of every month,
  // hiring or no hiring. With a world calendar the market month IS the
  // calendar month (anchor = the month's first second, so week-1 arrivals
  // land in its first week); a calendar with no month never rolls over after
  // its first roll. Initialize on first contact; on rollover, purge all
  // public rows (hired candidates are actors now) and re-roll. Multiple
  // unobserved months: only the current one matters.
  let monthRolled = false;
  const calStart = monthStartAt(currentTime);
  const rolledOver = anchored && calStart != null && monthAnchorTime < calStart;
  // Rolling REPLACES the whole shared market, so never roll while the
  // availability tables are unloaded — that would persist an empty market
  // over a full one. Keep the existing market intact and retry on the next
  // process (the Reload button forces it). See docs/henchmen/DECISIONS.md,
  // "A month roll never fires against an unloaded table registry".
  // The same holds with the tables loaded but the arrival shares not
  // imported: a rolled month with no week to arrive in would persist an
  // empty market just the same.
  const marketDue = !anchored || rolledOver;
  // A market with no class cannot roll, so its month is no work to load a table for.
  const rollDue = marketDue && sys.marketClass != null;
  // A network posting rolls only where its employer reads the market one class larger and the arrival shares are not known to be unread (`rollNetworkSupplement` records no roll otherwise).
  const networkMayRoll = (p) => {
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
        if (p.status === "active" && !p.advertVeteran && (p.createdTime ?? Infinity) < monthAnchorTime) {
          p.advertVeteran = true;
          changed = true;
        }
      }
    }

    if (!anchored) {
      monthAnchorTime = calStart ?? currentTime;
    } else if (calStart != null) {
      monthAnchorTime = calStart;
    }

    const month = await rollMonth(location, monthAnchorTime, currentTime);
    // Replaced directed results (monthLong) belong to the ENDED month and
    // expire with it: the new month's pool is the whole market.
    candidates = [...month.candidates];
    marketRolls = month.marketRolls;
    // a network roll belongs to its month, as the people it found do
    networkRolls = networkRolls.filter((r) => r.monthStartTime === monthAnchorTime);
    changed = monthRolled = true;
    marketLog = marketLogAppend(
      marketLog,
      currentTime,
      "monthRoll",
      `anchor ${monthAnchorTime}: ${month.marketRolls.length} segments, ${month.candidates.length} candidates`,
    );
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
        candidates.push(...(await rollNetworkSupplement({ location, posting, employer, anchor, marketRolls, networkRolls, rollTime: currentTime })));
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
  const specialHires = (sys.specialHires ?? []).map((s) => s.toObject?.() ?? foundry.utils.deepClone(s));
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
  for (const posting of postings) {
    if (!inHand || posting.status !== "active") continue;
    try {
      const employer = await actorAt(posting.employerUuid);
      const weeksElapsed = Math.floor((currentTime - posting.createdTime) / secondsPerWeek()) + 1;
      const feesPaid = posting.feesPaid.length;
      // The fee is read at the market class: a week that is due loads the settlement table where the class comes from it.
      const feeClass = weeksElapsed > feesPaid ? feeMarketClass(location, employer, posting) : null;
      for (let w = feesPaid; w < weeksElapsed && feeClass != null; w++) {
        const fee
          = employer || !posting.employerUuid
            ? await chargeWeeklyFee(location, employer, w + 1, { marketClass: feeMarketClass(location, employer, posting) })
            : { gp: 0, paid: false, refused: true };
        if (fee.refused) {
          posting.status = "closed";
          const name = employer?.name ?? "?";
          marketLog = marketLogAppend(marketLog, currentTime, "feeRefused", `${posting.segment || posting.rollDetail || posting.spec?.kind || ""} for ${name}`, { actorUuid: posting.employerUuid });
          notifyGuidance("warn", game.i18n.format("ACKS-HENCHMEN.posting.feeRefused", { name, location: location.name }));
          changed = true;
          break;
        }
        posting.feesPaid.push({ time: currentTime, gp: fee.gp });
        ledger.push({ time: currentTime, gp: fee.gp, postingId: posting.id, paidByUuid: posting.employerUuid });
        changed = true;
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
      if (posting.employerUuid) candidates = candidates.filter((c) => c.privateToUuid !== posting.employerUuid);
      else candidates = candidates.filter((c) => !(c.monthLong && !c.privateToUuid && c.highlightFor === ""));
      // Detached copy. The stored spec carries no commission, so a
      // commissioned post, and a month-old advert, re-roll as one here.
      const spec = { ...(posting.spec.toObject?.() ?? posting.spec) };
      if (posting.commissioned || posting.advertVeteran) spec.commissioned = true;
      const result = await rollMonthlyPool(spec, mc, rollDice, uniform, sys.market?.classRarityTableId || "default", rarityOverridesOf(location), blockedClassesOf(location));
      if (!result.error) {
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
        marketLog = marketLogAppend(
          marketLog,
          currentTime,
          "replace",
          `${result.detail || spec.kind}: ${n} of ${result.quantity} rolled replaced for ${employer?.name ?? "?"}`,
        );
      }
      changed = true;
    } catch (error) {
      console.warn(`${MODULE_ID} | directed re-roll failed for posting ${posting.id}`, error);
    }
  }

  // (Shared-segment rollover is handled by the month anchor in step 0 —
  // the whole market re-rolls together at each month's start.)

  if (changed) {
    await location.update({
      "system.market.postings": postings,
      "system.market.candidates": candidates,
      "system.market.marketRolls": marketRolls,
      "system.market.networkRolls": networkRolls,
      "system.market.monthAnchorTime": monthAnchorTime,
      "system.market.specialHires": specialHires,
      "system.market.searchLedger": ledger,
      "system.market.marketLog": marketLog,
    });
  }
  return { changed, arrived: [...arrivals.values()].reduce((s, n) => s + n, 0), deferred, arrivals };
}

/**
 * Recover a market that reads empty because the in-memory table registry
 * lost the persisted ruledata (a reload / GM change / module update can leave
 * it without it), not because the market is genuinely empty. Re-mirrors the
 * persisted data back into the registry so a re-render shows the existing
 * market again. Never rolls or regenerates — that stays processLocation's
 * job. Client-local and side-effect-free on the location (no write), so any
 * viewer may run it.
 *
 * @returns {Promise<{reloaded: object|null, tablesPresent: boolean}>}
 */
export async function reloadMarket() {
  const svc = globalThis.acksExtras?.lib?.services?.get?.("ruledata-import");
  let reloaded = null;
  try {
    reloaded = (await svc?.reload?.()) ?? null;
  } catch (error) {
    console.warn(`${MODULE_ID} | ruledata reload failed`, error);
  }
  return { reloaded, tablesPresent: hasDoc("availability") || present("availability") };
}

/**
 * Close a posting (take a notice down). Players own their own posts but
 * cannot write the location actor, so non-GM calls relay through the GM
 * socket ("closePosting") — only an owner of the posting's employer may
 * close it.
 */
export async function closePosting(location, postingId, { requestUserId = null } = {}) {
  return changePosting(location, postingId, requestUserId, (posting) => {
    posting.status = "closed";
  });
}

/**
 * Show or hide a posting's candidate details from players. A posting's details
 * are the employer's to flip, so the sender is held to `closePosting`'s check:
 * an owner of the employer. A Player's seat reaches the write through
 * the "setPostingDetails" relay, which re-reads the attested sender here.
 *
 * @param {Actor} location
 * @param {string} postingId
 * @param {boolean} value  whether players see the details
 * @param {{requestUserId?: string|null}} [options]  null is the GM's own seat, checked by nothing
 * @returns {Promise<{posting: object}|{error: "no-posting"|"not-yours"}>}
 */
export async function setPostingDetails(location, postingId, value, { requestUserId = null } = {}) {
  return changePosting(location, postingId, requestUserId, (posting) => {
    posting.playersSeeDetails = Boolean(value);
  });
}

/**
 * Apply `change` to one posting of a place and write the list, for a sender who owns the place or the
 * posting's employer (`requestUserId` null is the GM's own seat). Foundry counts a GM as the owner of every
 * document, so the ownership test is the whole check and no role is read. The list is replaced
 * whole, so its read and write run inside the market's write chain.
 */
function changePosting(location, postingId, requestUserId, change) {
  return serializeMarketWrite(location, async () => {
    const postings = (location.system.postings ?? []).map((p) => p.toObject?.() ?? foundry.utils.deepClone(p));
    const posting = postings.find((p) => p.id === postingId);
    if (!posting) return { error: "no-posting" };
    if (requestUserId && !senderOwns(requestUserId, location) && !senderOwns(requestUserId, await actorAt(posting.employerUuid))) return { error: "not-yours" };
    change(posting);
    await location.update({ "system.market.postings": postings });
    return { posting };
  });
}

registerHandler("closePosting", async ({ locationUuid, postingId, requestUserId }) => {
  const location = await actorAt(locationUuid);
  if (location) await closePosting(location, postingId, { requestUserId });
});

registerHandler("setPostingDetails", async ({ locationUuid, postingId, value, requestUserId }) => {
  const location = await actorAt(locationUuid);
  if (location) await setPostingDetails(location, postingId, value, { requestUserId });
});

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
  return !(String(segment).startsWith("henchman:") && coversAllHenchmen);
}

/**
 * Does a directed-search spec match this candidate? A directed CLASS search
 * reveals every available candidate of that class (and, for the class+level
 * tier, that level) to the poster — not only the ones the replacement mechanic
 * converted. A proficiency-only search matches the tag the replacement stamps
 * on `notes` (best-effort — a bare walk-in carries no proficiency record).
 * Shared-segment specs (general henchman, mercenary, specialist) are NOT
 * directed and never match here; they are covered by the segment logic.
 */
function directedSpecMatches(spec, c) {
  const kind = spec?.kind ?? "";
  const wantsClass = kind === "henchmanByClass" || kind === "henchmanByClassProficiency";
  const wantsProf = kind === "henchmanByProficiency" || kind === "henchmanByClassProficiency";
  if (!wantsClass && !wantsProf) return false;
  if (wantsClass) {
    if (!spec.classKey) return false;
    if (String(c.classKey ?? "").toLowerCase() !== String(spec.classKey).toLowerCase()) return false;
    // class+level tier: the level was part of what was sought.
    if (spec.level != null && (c.level ?? null) !== spec.level) return false;
    return true;
  }
  // proficiency-only search: only a candidate carrying the proficiency tag matches.
  const name = String(spec.proficiencyName ?? "").toLowerCase();
  return Boolean(name) && String(c.notes ?? "").toLowerCase().includes(name);
}

/**
 * The market rows this seat is shown, and which of them masked: the one test
 * the location sheet's candidate tabs and Hire as Group both list by. A
 * Judge's seat is shown every row, unmasked. A player's is shown a row private
 * to a character it owns, a network find of its own, and, on offer or hired, a
 * row its own directed search found or matches, then by the world's
 * `playerMarketVisibility`: every row, none, or the segments its own active
 * postings cover.
 * @param {object[]} postings  The market's postings, as plain objects.
 * @returns {{shown: (c: object) => boolean, masked: (c: object) => boolean, ownedUuids: string[], matchesDirected: (c: object) => boolean}}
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
    if (p.status !== "active") continue;
    if (!(isGM || ownedUuids.includes(p.employerUuid))) continue;
    if (p.segment === "henchman:*") coversAllHenchmen = true;
    else if (p.segment) coveredSegments.add(p.segment);
  }
  const maskedSegments = new Set(postings.filter((p) => p.segment && p.playersSeeDetails === false).map((p) => p.segment));
  // A viewer's own active DIRECTED (private, no shared segment) searches
  // reveal every matching available candidate to them. This only ADDS
  // visibility; it never hides a candidate.
  const myDirectedSpecs = isGM
    ? []
    : postings
        .filter((p) => p.status === "active" && !p.segment && ownedUuids.includes(p.employerUuid))
        .map((p) => p.spec?.toObject?.() ?? p.spec ?? {});
  const matchesDirected = (c) => myDirectedSpecs.some((s) => directedSpecMatches(s, c));
  const shown = (c) => {
    if (isGM) return true;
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
    if (String(c.segment ?? "").startsWith("henchman:") && coversAllHenchmen) return true;
    return coveredSegments.has(c.segment);
  };
  const masked = (c) => candidateMasked({ isGM, segment: c.segment, maskedSegments, coveredSegments, coversAllHenchmen });
  return { shown, masked, ownedUuids, matchesDirected };
}

/**
 * Posting creation relays through the market's writer (a player's seat cannot write the
 *  location actor, and a second GM's must not); employer ownership + criteria are enforced
 *  in createPosting against requestUserId. The answer goes back to the seat that asked: the
 *  refusal as `error`, or what its notices read (`gmPlaced`, `placedName`, `replaced`, the
 *  posting's `totalAvailable` and the fee's `gp`).
 */
registerHandler("createPosting", async ({ locationUuid, spec, employerUuid, dedicatedSearcherUuid, playersSeeDetails, requestUserId, network }) => {
  const [location, employer] = await Promise.all([actorAt(locationUuid), actorAt(employerUuid)]);
  if (!location) return { error: "no-market" };
  const result = await createPostingHere(location, spec, employer, { dedicatedSearcherUuid, playersSeeDetails, requestUserId, network: Boolean(network) });
  if (result?.error) return { error: result.error };
  return {
    error: null,
    gmPlaced: result.gmPlaced,
    placedName: result.placedName,
    replaced: result.replaced,
    posting: { totalAvailable: result.posting?.totalAvailable },
    fee: { gp: result.fee?.gp },
  };
});

/**
 * Process every location actor in the world (GM-side time hook target).
 *  Each location computes its own effective time (market offsets included).
 */
export async function processAllLocations() {
  const type = `${MODULE_ID}.location`;
  for (const actor of game.actors.filter((a) => a.type === type)) {
    try {
      await processLocation(actor);
    } catch (error) {
      console.error(`${MODULE_ID} | processing ${actor.name} failed`, error);
    }
  }
}
