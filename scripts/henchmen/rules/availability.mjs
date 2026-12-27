/**
 * Availability rules (RR 162-165, JJ 118-119). Pure module — dice arrive via
 * an injected async roller so Node tests stay deterministic.
 */
import { getTable, bracketRow } from "./tables.mjs";
import { uniform } from "../../lib/dice-random.mjs";
import { ensure, isMissingRow, optTable } from "../../lib/tables.mjs";
import { numOrNull } from "../../lib/util.mjs";
import { rollAvailability, arrivalSplit } from "./dice.mjs";
import { RARITY_TIERS } from "../config.mjs";
import { MODULE_ID } from "../../lib/constants.mjs";
import { FLAG_MARKET_CLASS } from "../../location/constants.mjs";

/** The imported document the arrival shares arrive in. */
export const ARRIVALS_DOC = "availability";
/** The prose table of `ARRIVALS_DOC` holding them (RR 162). */
export const ARRIVALS_TABLE = "arrivalProse";

/** Clamp a market class to the legal 1..6 range (1 is the largest market); an unknown class stays null. */
export function clampMarketClass(mc) {
  if (mc == null || mc === "" || !Number.isFinite(Number(mc))) return null;
  return Math.min(6, Math.max(1, Math.round(Number(mc))));
}

/**
 * Derive market class from urban families (RR 352) by the imported settlement
 * table's bracket; null when the table is not imported or no bracket holds the
 * count. A table no entry loaded refuses (`TableNotInHand`) and is never null.
 */
export function marketClassFromFamilies(urbanFamilies) {
  const rows = optTable("settlement", "marketClassByFamilies")?.rows;
  const row = rows ? bracketRow(rows, Number(urbanFamilies) || 0) : null;
  return Number.isInteger(row?.marketClass) ? row.marketClass : null;
}

/**
 * Loads the settlement table a place's market class is derived from, only for a
 * place with no stored class yet (`location/market-class.mjs`): a market with a
 * class of its own, with no families counted or with its class stored reads no
 * table. An entry that reads `LocationData.marketClass` awaits this first, since
 * the getter answers null for such a place while the table is pending. Never
 * rejects.
 * @param {Actor|null} location
 * @returns {Promise<void>}
 */
export function ensureMarketClass(location) {
  const market = location?.system?.market;
  if (!market || market.marketClassOverride || market.urbanFamilies === null || market.urbanFamilies === undefined) return Promise.resolve();
  if (location.flags?.[MODULE_ID]?.[FLAG_MARKET_CLASS] !== undefined) return Promise.resolve();
  return ensure("settlement");
}

/**
 * Apply an effect shift (Mercantile Network: previously-entered markets count
 * one class larger; Class 1 stays Class 1). An unknown class stays unknown.
 */
export function shiftMarketClass(marketClass, shift) {
  const known = clampMarketClass(marketClass);
  if (known == null || !shift) return known;
  return clampMarketClass(known - shift);
}

/**
 * The weekly market search fee formula for a market class (dice string), or null for an unknown class.
 * @returns {string | null}
 */
export function searchFeeFormula(marketClass) {
  const mc = clampMarketClass(marketClass);
  return mc == null ? null : (getTable("availability", "searchFees").byMarketClass[String(mc)] ?? null);
}

/**
 * The same formula for a window to show: "" where the market class is unknown or the fees are not imported.
 * @param {number | null} marketClass
 * @returns {string}
 */
export const shownSearchFee = (marketClass) => (optTable("availability", "searchFees") ? (searchFeeFormula(marketClass) ?? "") : "");

/** The availability cell of a class-indexed row, or null for an unknown class. */
function classCell(row, marketClass) {
  const mc = clampMarketClass(marketClass);
  return mc == null ? null : (row.byMarketClass[mc - 1] ?? null);
}

/** Availability expression for henchmen of a level in a market class; null where the class is unknown. */
export function henchmanExpr(level, marketClass) {
  const row = getTable("availability", "henchmanAvailability").rows.find((r) => r.level === level);
  const expr = row ? classCell(row, marketClass) : null;
  return expr == null ? null : { expr, wage: row.wage };
}

/** Availability expression for a mercenary troop type; null where the class is unknown. */
export function mercenaryExpr(type, marketClass) {
  const row = getTable("availability", "mercenaryAvailability").rows.find((r) => r.type === type);
  const expr = row ? classCell(row, marketClass) : null;
  return expr == null ? null : { expr, row };
}

/** Availability expression + wage for a specialist type; null where the class is unknown. */
export function specialistExpr(type, marketClass) {
  const row = getTable("availability", "specialistAvailability").rows.find((r) => r.type === type);
  const expr = row ? classCell(row, marketClass) : null;
  return expr == null ? null : { expr, wage: row.wage, wageUnit: row.wageUnit };
}

/**
 * Rarity tier of a class name within a rarity table variant.
 * @returns {string | null}
 */
export function classRarity(className, variant = "default") {
  const variants = optTable("rarity", "classRarityTables")?.variants;
  const tiers = (variants?.[variant] ?? variants?.default)?.tiers;
  if (!tiers) return null;
  const wanted = String(className).toLowerCase().trim();
  for (const [tier, classes] of Object.entries(tiers)) {
    if (classes.some((c) => c.toLowerCase() === wanted)) return tier;
  }
  return null;
}

/**
 * The Judge's word on a class's rarity in ONE market — the location's
 * `market.rarityOverrides` rows `{classKey, rarity}` — or null when the
 * market says nothing about the class. Consulted before the rarity table on
 * every directed search. See docs/henchmen/DECISIONS.md, "Rarity overrides
 * are rows on the market, not a second table variant".
 * @returns {string | null}
 */
export function overrideRarity(overrides, classKey) {
  const wanted = String(classKey ?? "").toLowerCase().trim();
  if (!wanted) return null;
  const row = (overrides ?? []).find((o) => String(o?.classKey ?? "").toLowerCase().trim() === wanted);
  return row && RARITY_TIERS.includes(row.rarity) ? row.rarity : null;
}

/**
 * Whether ONE market never offers a class: the location's
 * `market.blockedClasses` names it, compared as `overrideRarity` compares
 * (case and edge spaces aside). An empty key is never blocked.
 * @returns {boolean}
 */
export function classBlocked(blocked, classKey) {
  const wanted = String(classKey ?? "").toLowerCase().trim();
  return Boolean(wanted) && (blocked ?? []).some((c) => String(c ?? "").toLowerCase().trim() === wanted);
}

/**
 * Every class a market can offer under a rarity variant: the variant's tier
 * lists and the imported distribution's rows, once each, sorted, without the
 * "special" row (the Judge's pick, not a class). Empty until imported.
 * @returns {string[]}
 */
export function offerableClasses(variant = "default") {
  const variants = optTable("rarity", "classRarityTables")?.variants;
  const tiers = (variants?.[variant] ?? variants?.default)?.tiers ?? {};
  const listed = Object.values(tiers).flat();
  const distribution = optTable("rarity", "classDistribution");
  const buckets = variants?.[variant]?.buckets ?? distribution?.buckets ?? [];
  const drawn = buckets.flatMap((b) => (b?.rows ?? []).map((r) => r?.class));
  return [...new Set([...listed, ...drawn].filter((c) => typeof c === "string" && c.trim() && c !== "special"))].sort((a, b) => a.localeCompare(b));
}

/**
 * Shift a rarity tier N steps toward Legendary, or toward Ubiquitous for a
 * negative N, stopping at Ubiquitous. Returns null when shifted past
 * Legendary (not findable by this method).
 * @returns {string | null}
 */
export function shiftRarity(tier, shift) {
  const idx = RARITY_TIERS.indexOf(tier);
  if (idx === -1) return null;
  const next = idx + shift;
  if (next >= RARITY_TIERS.length) return null;
  return RARITY_TIERS[Math.max(0, next)];
}

/**
 * The rarity steps a directed search takes, read from the imported search
 * modifiers (JJ ch. 3, "Henchmen Rarity by General Proficiency", "Henchmen
 * Rarity by Class Proficiency" and "Commissioning the Hire of a Henchman"):
 * `perLevel` for each level above 1st, `perRank` for each class-proficiency
 * rank, `eased` the commissioned search's step toward Ubiquitous. A step
 * the import does not hold is null.
 */
export function searchSteps() {
  const sqm = optTable("rarity", "specificQualificationMods");
  const step = (key) => (Number.isInteger(sqm?.[key]) ? sqm[key] : null);
  return { perLevel: step("levelPerAbove1"), perRank: step("cpPerRank"), eased: step("commissionedShift") };
}

/**
 * Availability expression for a rarity tier in a market class (JJ 118).
 * @returns {string | null}
 */
export function rarityExpr(tier, marketClass) {
  const row = (optTable("rarity", "rarityAvailability")?.rows ?? []).find((r) => r.rarity === tier);
  return row ? classCell(row, marketClass) : null;
}

/**
 * Roll the month's candidate pool for a posting specification.
 * @param {object} spec - { kind, level?, classKey?, rarityOverride?, troopType?,
 *                          specialistType?, proficiencyRanks?, commissioned? }
 * @param {number} marketClass - effective market class (already shifted)
 * @param {(f: string) => Promise<number>} rollDice
 * @param {() => number} [rand]
 * @param {string} [rarityVariant="default"]
 * @param {Array<{classKey: string, rarity: string}>} [rarityOverrides] the
 *   market's own word on a class's rarity, consulted before the table
 * @param {string[]} [blockedClasses] classes this market never offers; a
 *   search directed at one is refused `class-blocked` before any roll
 * @returns {Promise<{quantity:number, detail:string, capExpr?:string, rarity?:string}|{error:string}>}
 */
export async function rollMonthlyPool(spec, marketClass, rollDice, rand = uniform, rarityVariant = "default", rarityOverrides = [], blockedClasses = []) {
  const mc = clampMarketClass(marketClass);
  if (mc == null) return { error: "no-market-class" };
  if ((spec.kind === "henchmanByClass" || spec.kind === "henchmanByClassProficiency") && classBlocked(blockedClasses, spec.classKey)) {
    return { error: "class-blocked" };
  }
  const rarityOf = (classKey) => overrideRarity(rarityOverrides, classKey) ?? classRarity(classKey, rarityVariant);
  switch (spec.kind) {
    case "henchman": {
      const found = henchmanExpr(spec.level ?? 0, mc);
      if (!found) return { error: "unknown-level" };
      const rolled = await rollAvailability(found.expr, rollDice, rand);
      return { ...rolled, wage: found.wage };
    }
    case "mercenary": {
      const found = mercenaryExpr(spec.troopType, mc);
      if (!found) return { error: "unknown-troop-type" };
      return rollAvailability(found.expr, rollDice, rand);
    }
    case "specialist": {
      const found = specialistExpr(spec.specialistType, mc);
      if (!found) return { error: "unknown-specialist" };
      const rolled = await rollAvailability(found.expr, rollDice, rand);
      return { ...rolled, wage: found.wage, wageUnit: found.wageUnit };
    }
    case "henchmanByClass": {
      // A stored spec carries the string field's blank, which names no tier.
      let tier = spec.rarityOverride || rarityOf(spec.classKey);
      if (!tier) return { error: "unknown-class" };
      const steps = searchSteps();
      // A named level above 1st is rarer by the imported step for each level.
      const above = Math.max(0, (spec.level ?? 0) - 1);
      if ((above && steps.perLevel == null) || (spec.commissioned && steps.eased == null)) return { error: "tables-missing" };
      if (above) tier = shiftRarity(tier, above * steps.perLevel);
      if (spec.commissioned && tier) tier = shiftRarity(tier, -steps.eased) ?? tier;
      if (!tier) return { error: "past-legendary" };
      const expr = rarityExpr(tier, mc);
      if (!expr) return { error: "unknown-rarity" };
      const rolled = await rollAvailability(expr, rollDice, rand);
      // JJ: capped by the total henchmen available in the market (all levels).
      return { ...rolled, rarity: tier };
    }
    case "henchmanByProficiency": {
      // GENERAL proficiency search: rarity from the ranks ladder (JJ 119); more ranks than it has are past it.
      const ranks = Math.max(1, spec.proficiencyRanks ?? 1);
      const sqm = optTable("rarity", "specificQualificationMods");
      const map = sqm ? { 1: sqm.gpRank1, 2: sqm.gpRank2, 3: sqm.gpRank3 } : null;
      if (!map) return { error: "tables-missing" };
      let tier = map[ranks];
      if (!tier) return { error: "past-legendary" };
      if (spec.commissioned) {
        const { eased } = searchSteps();
        if (eased == null) return { error: "tables-missing" };
        tier = shiftRarity(tier, -eased) ?? tier;
      }
      const expr = rarityExpr(tier, mc);
      if (!expr) return { error: "unknown-rarity" };
      const rolled = await rollAvailability(expr, rollDice, rand);
      return { ...rolled, rarity: tier };
    }
    case "henchmanByClassProficiency": {
      // CLASS proficiency search: base rarity of the qualifying class the
      // recruiter names, shifted per additional rank (JJ 119).
      let tier = rarityOf(spec.classKey);
      if (!tier) return { error: "unknown-class" };
      const steps = searchSteps();
      if (steps.perRank == null || (spec.commissioned && steps.eased == null)) return { error: "tables-missing" };
      // Every rank shifts by the imported step, the first included.
      const ranks = Math.max(1, spec.proficiencyRanks ?? 1);
      tier = shiftRarity(tier, ranks * steps.perRank);
      if (spec.commissioned && tier) tier = shiftRarity(tier, -steps.eased) ?? tier;
      if (!tier) return { error: "past-legendary" };
      const expr = rarityExpr(tier, mc);
      if (!expr) return { error: "unknown-rarity" };
      const rolled = await rollAvailability(expr, rollDice, rand);
      return { ...rolled, rarity: tier };
    }
    default:
      return { error: "unknown-kind" };
  }
}

/**
 * The henchman levels the imported availability table lists, lowest first:
 * the levels a market stocks and a search can name. A row the import could
 * not read lists nothing, and the list is empty until the table is imported.
 * @returns {number[]}
 */
export function henchmanLevels() {
  const rows = optTable("availability", "henchmanAvailability")?.rows ?? [];
  const levels = rows.filter((r) => !isMissingRow(r) && Number.isInteger(r?.level) && r.level >= 0).map((r) => r.level);
  return [...new Set(levels)].sort((a, b) => a - b);
}

/**
 * The shared-pool segments one posting reaches: the general henchman post
 * covers every level `henchmanLevels` lists, any other post its own segment.
 */
export function postingSegments(segment) {
  if (segment === "henchman:*") return henchmanLevels().map((level) => `henchman:${level}`);
  return segment ? [segment] : [];
}

/**
 * The shares of a month's pool that arrive in its first and second weeks, and
 * the second week's floor, read from the imported `arrivalProse` table
 * (`arrivalSplit` takes them). Null unless every figure is read and sane: a
 * share above zero, both together within the whole, a whole-number floor.
 * Nothing is scheduled to arrive without them.
 * @returns {{first: number, second: number, secondMin: number}|null}
 */
export function arrivalShares() {
  const table = optTable(ARRIVALS_DOC, ARRIVALS_TABLE);
  const first = numOrNull(table?.firstShare);
  const second = numOrNull(table?.secondShare);
  const secondMin = numOrNull(table?.secondMin);
  if (first === null || second === null || secondMin === null) return null;
  if (!(first > 0 && second > 0 && first + second <= 1 + 1e-9)) return null;
  if (!Number.isInteger(secondMin) || secondMin < 0) return null;
  return { first, second, secondMin };
}

/**
 * How many people a mercantile network adds to one segment for its holder:
 * the holder's market is the town's read one class larger, and everyone the
 * town's own roll found is in it already. Never negative — a smaller roll at
 * the larger class leaves the holder the town's pool.
 */
export function networkSupplement(networkTotal, sharedTotal) {
  return Math.max(0, (Number(networkTotal) || 0) - (Number(sharedTotal) || 0));
}

export { arrivalSplit };
