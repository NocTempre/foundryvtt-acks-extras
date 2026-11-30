/**
 * Wage rules (RR 166-171). Pure module.
 */
import { getTable, optTable, optCite } from "./tables.mjs";

/** A level rounded and held between a ladder's own lowest and highest rung. */
function onLadder(rungs, level) {
  const levels = rungs.map(Number).filter(Number.isInteger);
  const at = Math.round(Number(level) || 0);
  return levels.length ? Math.max(Math.min(...levels), Math.min(Math.max(...levels), at)) : at;
}

/** Monthly wage in gp for a henchman of a level (HD for monsters, MM 351). */
export function henchmanWage(level) {
  const byLevel = optTable("wages", "henchmanWageByLevel")?.byLevel;
  if (byLevel) return byLevel[String(onLadder(Object.keys(byLevel), level))] ?? 0;
  // Before the wage ladder is imported: the henchman availability table (RR)
  // carries the same per-level monthly wage, so market hiring still works.
  const rows = optTable("availability", "henchmanAvailability")?.rows ?? [];
  const at = onLadder(rows.map((r) => r.level), level);
  return rows.find((r) => r.level === at)?.wage ?? 0;
}

/** True where a table `henchmanWage` reads is imported, so its 0 is a wage and not an absence. */
export function henchmanWageImported() {
  return !!(optTable("wages", "henchmanWageByLevel")?.byLevel || optTable("availability", "henchmanAvailability")?.rows);
}

/** The page of the table `henchmanWage` reads, in the same order it reads them; null where neither is imported or the layer read records none. */
export function henchmanWageCite() {
  if (optTable("wages", "henchmanWageByLevel")?.byLevel) return optCite("wages", "henchmanWageByLevel");
  if (optTable("availability", "henchmanAvailability")?.rows) return optCite("availability", "henchmanAvailability");
  return null;
}

/** Monthly wage for a mercenary troop type and race ("man" default). */
export function mercenaryWage(troopType, race = "man") {
  const row = (optTable("wages", "mercenaryWages")?.rows ?? []).find((r) => r.type === troopType);
  if (!row) return null;
  return row.wages[race] ?? null;
}

/**
 * A wage read per `unit` (a specialist's availability row states one) as the
 * monthly figure payroll bills in. No unit, or a month, is the figure itself;
 * a day or a week scales by the market month's length in days. Any other unit,
 * a figure that is not a number, and a month length that is not positive give
 * null: a figure the module cannot convert is left for the Judge to state and
 * is never billed as if it were monthly.
 * @param {number|string|null} wage
 * @param {string} [unit] the row's unit, as imported ("day", "week", "month")
 * @param {number} daysPerMonth
 * @returns {number|null}
 */
export function monthlyWage(wage, unit, daysPerMonth) {
  if (wage == null || wage === "" || !Number.isFinite(Number(wage))) return null;
  const figure = Number(wage);
  const kind = String(unit ?? "").trim().toLowerCase();
  if (!kind || kind === "month") return figure;
  const days = Number(daysPerMonth);
  if (!(days > 0)) return null;
  const scaled = kind === "day" ? figure * days : kind === "week" ? (figure * days) / 7 : null;
  return scaled == null ? null : Math.round(scaled * 100) / 100;
}

/** The combined composite/longbow market entry's id; a settlement has one of the two. */
export const COMPOSITE_TROOP = "compositeBowmanLongbowman";

/**
 * Key a mercenary group's stacks to their wage rows, in place: a stack whose
 * label is the combined composite/longbow entry and that stores no `wageType`
 * takes the settlement's variant, as a hire stores it. Returns how many
 * stacks it keyed. Any other stack is keyed by its own label already.
 * @param {object[]} stacks plain stack sources
 * @param {string} compositeVariant the settlement's `market.compositeVariant`
 * @returns {number}
 */
export function keyWageStacks(stacks, compositeVariant) {
  let keyed = 0;
  for (const stack of stacks ?? []) {
    if (stack?.template?.label !== COMPOSITE_TROOP || stack.template.wageType) continue;
    stack.template.wageType = wageTroopType(COMPOSITE_TROOP, compositeVariant);
    keyed++;
  }
  return keyed;
}

/**
 * The troop type a market candidate's wage row is keyed by: the combined
 * composite/longbow entry resolves to the settlement's variant
 * (`market.compositeVariant`), any other type is its own.
 */
export function wageTroopType(troopType, compositeVariant) {
  if (troopType !== COMPOSITE_TROOP) return troopType;
  return compositeVariant === "longbow" ? "longbowman" : "compositeBowman";
}

/**
 * Base morale for a mercenary troop type (RR 166), read from its imported
 * `wages.mercenaryWages` row, or null where the table or the type's row is not
 * imported or the row's figure is blank or not a whole number. Null is
 * unknown, never zero.
 */
export function mercenaryMorale(troopType) {
  const row = (optTable("wages", "mercenaryWages")?.rows ?? []).find((r) => r.type === troopType);
  return Number.isInteger(row?.morale) ? row.morale : null;
}

/**
 * The base morale a specialist starts with (RR 166), by the group the page
 * prints a figure for: an officer role (a marshal, a master mariner or a
 * mercenary officer) takes the imported `wages.officerMorale` figure, a rower
 * or sailor and a navigator, ship captain or scout each take their own key of
 * `wages.specialistMorale`, and every other specialist takes its `standard`
 * one. Null where the figure it would read is not imported or is not a whole
 * number, and for a missing type. Null is unknown, never zero.
 * @param {string} specialistType
 * @returns {number|null}
 */
export function specialistMorale(specialistType) {
  const type = String(specialistType ?? "");
  if (!type) return null;
  const known = (v) => (Number.isInteger(v) ? v : null);
  if (officerTitle(type) || /^(marshal|marinerMaster)/i.test(type)) return known(optTable("wages", "officerMorale")?.modifier);
  const table = optTable("wages", "specialistMorale");
  if (/^mariner(Rower|Sailor)$/i.test(type)) return known(table?.crew);
  if (/^(marinerNavigator|marinerCaptain|scout)$/i.test(type)) return known(table?.navigators);
  return known(table?.standard);
}

/**
 * The base morale a market hire's record starts with: a mercenary troop's
 * imported figure (`mercenaryMorale`, read by the wage row's type) or a
 * specialist's (`specialistMorale`), and null for a henchman, whose morale the
 * record leaves to the sheet's own field. Null is unknown, never zero.
 */
export function hiredMorale(category, troopType, compositeVariant, specialistType) {
  if (category === "mercenary") return mercenaryMorale(wageTroopType(troopType, compositeVariant));
  return category === "specialist" ? specialistMorale(specialistType) : null;
}

/**
 * The henchman limit's imported base, before the Charisma modifier and the
 * powers (RR 168), or null until the Rules tables are imported. A blank or
 * non-integer figure is unread, never zero.
 */
export function henchmanLimitBase() {
  const base = optTable("wages", "henchmanLimit")?.base;
  return Number.isInteger(base) && base >= 0 ? base : null;
}

/** The mercenary-officer title from a specialist type ("mercOfficerCaptain" → "captain"), "" for any other type. */
export const officerTitle = (specialistType) => (String(specialistType ?? "").match(/^mercOfficer(.+)$/i)?.[1] ?? "").toLowerCase();

/**
 * The morale modifier an officer adds to a hired unit (RR 166, RR 171), or
 * null where the figure it would read is not imported: a mercOfficer* row
 * reads its own `wages.mercenaryOfficers` row, a marshal or master mariner
 * reads the imported `wages.officerMorale` figure, and any other specialist
 * type adds none. A blank or non-integer figure is unread, never zero.
 * @param {string} specialistType
 * @returns {number|null}
 */
export function officerMoraleModifier(specialistType) {
  const known = (v) => (Number.isInteger(v) ? v : null);
  const title = officerTitle(specialistType);
  if (title) return known((optTable("wages", "mercenaryOfficers")?.rows ?? []).find((r) => r.title === title)?.moraleModifier);
  if (/^(marshal|marinerMaster)/i.test(specialistType ?? "")) return known(optTable("wages", "officerMorale")?.modifier);
  return 0;
}

/**
 * The permanent morale bonuses a level gain earns (RR 166), as rungs
 * `{level, bonus}` keyed by the level whose reaching earns each. The imported
 * `levelMorale` table names one rung by the level a hireling leaves and one by
 * the level reached. A rung with a blank or non-integer figure is unread and
 * left out, so nothing imported is no rung.
 * @returns {{level: number, bonus: number}[]}
 */
export function levelMoraleRungs() {
  const t = optTable("wages", "levelMorale");
  const level = (v) => Number.isInteger(v) && v >= 0;
  const rungs = [];
  if (level(t?.fromLevel) && Number.isInteger(t?.fromBonus)) rungs.push({ level: t.fromLevel + 1, bonus: t.fromBonus });
  if (level(t?.reachLevel) && Number.isInteger(t?.reachBonus)) rungs.push({ level: t.reachLevel, bonus: t.reachBonus });
  return rungs;
}

/**
 * The personally-led command ladder (RR 169) as rungs `{level, infantry,
 * cavalry}`, one per unit size the imported `commandCapacity` table names, in
 * ascending order of minimum leader level. The table is read whole or not at
 * all: a rung with a blank or non-integer figure leaves the ladder unread, since
 * a ladder with a rung missing would rank a leader below every rung it still
 * holds. Nothing imported is `[]`, which the group's `commandStatus` answers
 * with null.
 * @returns {{level: number, infantry: number, cavalry: number}[]}
 */
export function commandRungs() {
  const t = optTable("wages", "commandCapacity");
  const rungs = COMMAND_UNITS.map((unit) => ({ level: t?.[`${unit}Level`], infantry: t?.[`${unit}Infantry`], cavalry: t?.[`${unit}Cavalry`] }));
  const whole = (r) => Number.isInteger(r.level) && r.level >= 0 && Number.isInteger(r.infantry) && r.infantry > 0 && Number.isInteger(r.cavalry) && r.cavalry > 0;
  return rungs.every(whole) ? rungs.sort((a, b) => a.level - b.level) : [];
}

/** The unit sizes whose keys the `commandCapacity` table carries (`<unit>Level`, `<unit>Infantry`, `<unit>Cavalry`). */
const COMMAND_UNITS = ["platoon", "half", "squad"];

/**
 * The rungs a level gain from `known` to `level` crosses, or null while no
 * rung is imported, which a caller tells apart from a gain that crosses none.
 * @returns {{level: number, bonus: number}[]|null}
 */
export function levelMoraleBumps(known, level) {
  const rungs = levelMoraleRungs();
  return rungs.length ? rungs.filter((r) => known < r.level && level >= r.level) : null;
}

/**
 * Max hireable henchman level for an employer level (RR 168), or null where
 * the imported ladder holds no rung for it. A domain ruler may hire any level
 * below their own. Everyone else reads the ladder's rung for their level; the
 * open top rung rises by its `perLevel` for each level past its floor, and
 * without one it answers only at the floor.
 */
export function maxHenchmanLevel(employerLevel, isDomainRuler = false) {
  if (isDomainRuler) return Math.max(0, employerLevel - 1);
  const rungs = optTable("wages", "employerLevelCap")?.rungs;
  const rung = (Array.isArray(rungs) ? rungs : []).find(
    (r) => Number.isInteger(r?.min) && Number.isInteger(r?.cap) && employerLevel >= r.min && (r.max === null || employerLevel <= r.max)
  );
  if (!rung) return null;
  if (rung.max !== null) return rung.cap;
  if (Number.isInteger(rung.perLevel)) return rung.cap + (employerLevel - rung.min) * rung.perLevel;
  return employerLevel === rung.min ? rung.cap : null;
}

/**
 * Signing bonus gp for a reaction bonus tier (RR 162 + GM screen refinement).
 * @param {number} tier - +1..+3
 * @param {number} monthlyWage - the candidate's monthly wage in gp
 * @param {boolean} briberyProficient
 * @returns {{gp: number, wages: string}|null}
 */
export function signingBonusCost(tier, monthlyWage, briberyProficient) {
  const table = optTable("wages", "signingBonus");
  if (!table) return null; // dialog omits signing-bonus tiers until imported
  const side = briberyProficient ? table.proficient : table.nonProficient;
  // Each side is a tier→period map ({"1":"day"…}).
  const period = side?.[String(tier)];
  if (!period) return null;
  return payPeriodCost(period, monthlyWage);
}

/**
 * What a named span of pay comes to, rounded up to a whole gp. RAW names the
 * periods, not the math: a week's pay = monthly / 4, a day's = monthly / 30.
 * The influence feature prices a bribe's tiers through this too
 * (docs/influence/DECISIONS.md).
 * @param {string} period `day`, `week`, `month` or `year`
 * @param {number} monthlyWage the candidate's monthly wage in gp
 * @returns {{gp: number, wages: string}|null} null for a period it does not know
 */
export function payPeriodCost(period, monthlyWage) {
  const gp = { day: monthlyWage / 30, week: monthlyWage / 4, month: monthlyWage, year: monthlyWage * 12 }[period];
  return Number.isFinite(gp) ? { gp: Math.ceil(gp), wages: period } : null;
}

/** A share as a fraction of a full one: a finite number from zero up. Anything else is no figure, never zero. */
const isShare = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * The imported share a henchman takes of `kind`, found treasure (`"treasure"`,
 * RR 162) or an adventure's experience (`"xp"`, RR ch. 6), each a table of the
 * `wages` document; null where its table is unread, blank or holds anything but
 * a number.
 */
export function importedShare(kind) {
  const share = optTable("wages", `${kind}Share`)?.share;
  return isShare(share) ? share : null;
}

/** The page an imported share was read from; null where none is imported or the layer read records none. */
export function importedShareCite(kind) {
  return optTable("wages", `${kind}Share`) ? optCite("wages", `${kind}Share`) : null;
}

/**
 * The share in force: the record's own figure when it holds one (a number the
 * Judge set), else the imported one, else none. `from` names which answered —
 * `record`, `imported` or null — and the value is null with it: nothing
 * stands in for a figure that was never read.
 * @param {unknown} own the record's `terms.<kind>Share`
 * @param {number|null} imported `importedShare(kind)`
 * @returns {{value: number|null, from: "record"|"imported"|null}}
 */
export function resolveShare(own, imported) {
  if (isShare(own)) return { value: own, from: "record" };
  if (isShare(imported)) return { value: imported, from: "imported" };
  return { value: null, from: null };
}

/**
 * The reaction bonus each signing-bonus tier buys, `{1: n, 2: n, 3: n}`, read
 * from the three bonuses of the Judge's imported bribe ladder
 * (`influence.bribeTiers`, RR 287), the same three tiers a signing bonus is
 * offered at. Null unless all three are read as distinct positive whole
 * numbers: the roll's consumers find a tier by its bonus, so a tier left out
 * or two sharing a figure would price the wrong one.
 * @returns {{1: number, 2: number, 3: number}|null}
 */
export function signingBonusBonuses() {
  const table = optTable("influence", "bribeTiers");
  const bonuses = [1, 2, 3].map((tier) => table?.[`tier${tier}`]);
  if (!bonuses.every((n) => Number.isInteger(n) && n > 0) || new Set(bonuses).size !== 3) return null;
  return { 1: bonuses[0], 2: bonuses[1], 3: bonuses[2] };
}

/** The page the signing bonus ladder was read from, or null where none is recorded. */
export function signingBonusCite() {
  return optCite("wages", "signingBonus");
}
