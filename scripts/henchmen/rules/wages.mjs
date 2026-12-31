/**
 * Wage rules (RR 166-171). Pure module.
 */
import { getTable, optCite } from "./tables.mjs";
import { optTable } from "../../lib/tables.mjs";
import { roundHalfEven } from "../../lib/hp-logic.mjs";
import { HUMAN, TROOP_ORDER } from "../../lib/peoples.mjs";
import { currentCalendar, ofMonthOf, perMonthOf } from "../../lib/world-time.mjs";

export { henchmanWage } from "../../lib/henchman-wage.mjs";

/** True where a table `henchmanWage` reads is imported, so its 0 is a wage and not an absence. */
export function henchmanWageImported() {
  return Boolean(optTable("wages", "henchmanWageByLevel")?.byLevel || optTable("availability", "henchmanAvailability")?.rows);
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
  return row.wages?.[race] ?? null;
}

/**
 * A wage read per `unit` (a specialist's availability row states one) as the
 * monthly figure payroll bills in. No unit, or a month, is the figure itself;
 * a day or a week is stated monthly by the calendar's average month and its
 * week (`perMonthOf`, a rate, so it is unrounded before the cents). Any other
 * unit, a figure that is not a number, and a calendar with no month give null:
 * a figure the module cannot convert is left for the Judge to state and is
 * never billed as if it were monthly.
 * @param {number|string|null} wage
 * @param {string} [unit] the row's unit, as imported ("day", "week", "month")
 * @param {object|null} [cal] the world's calendar (`CalendarData`); the live one by default
 * @returns {number|null}
 */
export function monthlyWage(wage, unit, cal = currentCalendar()) {
  if (wage == null || wage === "" || !Number.isFinite(Number(wage))) return null;
  const figure = Number(wage);
  const kind = String(unit ?? "").trim().toLowerCase();
  if (!kind || kind === "month") return figure;
  if (kind !== "day" && kind !== "week") return null;
  const scaled = perMonthOf(figure, kind, cal);
  return scaled == null ? null : Math.round(scaled * 100) / 100;
}

/**
 * The monthly wage a hand set on a market row, null where the row states what the tables gave it.
 * @param {unknown} candidate the row
 * @returns {number|null}
 */
export function typedWage(candidate) {
  const row = /** @type {{wageTyped?: boolean, wageGp?: number|null, wageUnit?: string}} */ (candidate);
  return row.wageTyped ? monthlyWage(row.wageGp ?? null, row.wageUnit) : null;
}

/** The combined composite/longbow market entry's id; a settlement has one of the two. */
export const COMPOSITE_TROOP = "compositeBowmanLongbowman";

/** The columns of the mercenary wage grid by people (RR 169); the rest have their figures only in the armies' tables (RR 429). */
const GRID_RACES = Object.freeze({ human: "man", dwarf: "dwarf", elf: "elf", goblin: "goblin", orc: "orc" });

/** One people's cell in an armies' table (RR 429): undefined where the table or its row is not read, null where the page prints a dash. */
function armyCell(/** @type {string} */ tableId, /** @type {string} */ troopType, /** @type {string} */ people) {
  const at = TROOP_ORDER.indexOf(troopType);
  const table = /** @type {Record<string, Record<string, unknown> | undefined> | null} */ (optTable("armyTables", tableId));
  const row = at === -1 ? undefined : table?.[`row${at + 1}`];
  if (!row || typeof row !== "object" || row["__missing"] || !(people in row)) return undefined;
  const cell = row[people];
  return typeof cell === "number" && Number.isFinite(cell) ? cell : null;
}

/**
 * Whether a people fights as a troop type (RR 429): false only where the page
 * prints a dash for it, so a table not imported holds nothing off.
 */
export const fightsAs = (/** @type {string} */ troopType, people = HUMAN) => armyCell("mercenaryWages", troopType, people) !== null;

/** The troop types the armies' table gives a people a wage for (RR 429), in its order; none where it is not read. */
export const armyTypes = (/** @type {string} */ people) => TROOP_ORDER.filter((type) => typeof armyCell("mercenaryWages", type, people) === "number");

/** The monthly wage of a people's mercenary: the wage grid's (RR 169), else the armies' table's (RR 429), or null. */
export const peopleWage = (/** @type {string} */ troopType, people = HUMAN) => /** @type {number | null} */ (mercenaryWage(troopType, /** @type {Record<string, string | undefined>} */ (GRID_RACES)[people] ?? people)) ?? armyCell("mercenaryWages", troopType, people) ?? null;

/**
 * The troop type a market candidate's wage row is keyed by: the combined
 * composite/longbow entry resolves to the settlement's variant
 * (`market.compositeVariant`), or to the bow its people carries where that is
 * the other one. Any other type is its own.
 * @param {string} troopType
 * @param {string | null | undefined} compositeVariant
 * @param {string} [people]
 * @returns {string}
 */
export function wageTroopType(troopType, compositeVariant, people = HUMAN) {
  if (troopType !== COMPOSITE_TROOP) return troopType;
  const [chosen, other] = compositeVariant === "longbow" ? ["longbowman", "compositeBowman"] : ["compositeBowman", "longbowman"];
  return !fightsAs(chosen, people) && fightsAs(other, people) ? other : chosen;
}

/**
 * Base morale for a people's mercenary troop type (RR 166, 429), read from the imported
 * `wages.mercenaryWages` row for humans and from the armies' table for any
 * other people, or null where it is not imported or the figure is blank or
 * not a whole number. Null is unknown, never zero.
 */
export function mercenaryMorale(/** @type {string} */ troopType, people = HUMAN) {
  if (people !== HUMAN) return armyCell("mercenaryMorale", troopType, people) ?? null;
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
 * The base morale a market hire's sheet is created with: a mercenary troop's
 * imported figure (`mercenaryMorale`, read by the wage row's type) or a
 * specialist's (`specialistMorale`), and null for a henchman, whose sheet
 * keeps its own morale field. Null is unknown, never zero.
 * @param {string} category
 * @param {string} troopType
 * @param {string | null | undefined} compositeVariant
 * @param {string} specialistType
 * @param {string} [people]
 * @returns {number | null}
 */
export function hiredMorale(category, troopType, compositeVariant, specialistType, people = HUMAN) {
  if (category === "mercenary") return mercenaryMorale(wageTroopType(troopType, compositeVariant, people), people);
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
export const officerTitle = (specialistType) => ((/^mercOfficer(.+)$/i.exec(String(specialistType ?? "")))?.[1] ?? "").toLowerCase();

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
    (r) => Number.isInteger(r?.min) && Number.isInteger(r?.cap) && employerLevel >= r.min && (r.max === null || employerLevel <= r.max),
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
 * @param {object|null} [cal] the world's calendar; the live one by default
 * @returns {{gp: number, wages: string}|null}
 */
export function signingBonusCost(tier, monthlyWage, briberyProficient, cal = currentCalendar()) {
  const table = optTable("wages", "signingBonus");
  if (!table) return null; // dialog omits signing-bonus tiers until imported
  const side = briberyProficient ? table.proficient : table.nonProficient;
  // Each side is a tier→period map ({"1":"day"…}).
  const period = side?.[String(tier)];
  if (!period) return null;
  return payPeriodCost(period, monthlyWage, cal);
}

/**
 * What a named span of pay comes to, to the nearest whole gp (RR p. 10) and
 * never less than 1 gp of a wage that is paid at all, so no tier is free. RAW names the
 * periods, not the math: a day's, week's or year's pay is that share of the
 * monthly wage on the world's calendar (`ofMonthOf`: the calendar's average
 * month, its week, its months a year). The influence feature prices a bribe's
 * tiers through this too (docs/influence/DECISIONS.md).
 * @param {string} period `day`, `week`, `month` or `year`
 * @param {number} monthlyWage the candidate's monthly wage in gp
 * @param {object|null} [cal] the world's calendar (`CalendarData`); the live one by default
 * @returns {{gp: number, wages: string}|null} null for a period it does not know, and for a day, week or year where the calendar has no month
 */
export function payPeriodCost(period, monthlyWage, cal = currentCalendar()) {
  const gp = ofMonthOf(monthlyWage, period, cal);
  if (!Number.isFinite(gp)) return null;
  return { gp: gp > 0 ? Math.max(1, roundHalfEven(gp)) : 0, wages: period };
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
 * What the system's own experience-share field holds for one full share: it
 * stores a percentage, where the import and the record's treasure term are
 * fractions of one full share.
 */
export const SYSTEM_FULL_SHARE = 100;

/** A share the system's `details.xp.share` field holds (a percentage), as a fraction of one full share; null where the field is not a figure. */
export function shareFromField(field) {
  const blank = field == null || (typeof field === "string" && field.trim() === "");
  const n = blank ? NaN : Number(field);
  return Number.isFinite(n) && n >= 0 ? n / SYSTEM_FULL_SHARE : null;
}

/** A fraction of one full share, as the system's `details.xp.share` field stores it. */
export function shareToField(fraction) {
  return Math.round(fraction * SYSTEM_FULL_SHARE * 1e6) / 1e6;
}

/**
 * A henchman's experience share and where it came from. A character's is the
 * system's own `details.xp.share` field (`sheet`: the import writes it at hire
 * and a hand changes it there); a monster has no such field, so its share is
 * the imported one (`imported`). A share nothing holds is null with no source.
 * @param {Actor} actor
 * @returns {{value: number|null, from: "sheet"|"imported"|null}}
 */
export function xpShareOf(actor) {
  if (actor?.type === "character") {
    const value = shareFromField(actor.system?.details?.xp?.share);
    return value == null ? { value: null, from: null } : { value, from: "sheet" };
  }
  const value = importedShare("xp");
  return value == null ? { value: null, from: null } : { value, from: "imported" };
}

/**
 * The share in force: the record's own figure when it holds one (a number the
 * Judge set), else the imported one, else none. `from` names which answered —
 * `record`, `imported` or null — and the value is null with it: nothing
 * stands in for a figure that was never read. An experience share is not read
 * here for a character: it is the system's own field (`shareFromField`).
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
  if (bonuses.some((n) => !(Number.isInteger(n) && n > 0)) || new Set(bonuses).size !== 3) return null;
  return { 1: bonuses[0], 2: bonuses[1], 3: bonuses[2] };
}

/** The page the signing bonus ladder was read from, or null where none is recorded. */
export function signingBonusCite() {
  return optCite("wages", "signingBonus");
}
