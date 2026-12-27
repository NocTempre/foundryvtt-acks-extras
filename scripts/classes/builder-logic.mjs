/**
 * The class-builder derivation engine — pure module (no Foundry imports; Node
 * tooling and tests import it directly). Advanced mode's arithmetic: build
 * values in, a plan of simple-mode class fields out.
 *
 * The engine is STRUCTURE only. Every number the Judges Journal's builder
 * chapter prints — category XP costs, per-value spell grids, trade-off
 * yields, racial ladders, the post-8th increments — reaches it through the
 * `acks.classBuilder` ruledata document (assembled per world by the importer
 * from the GM's own book, or filled in by hand). A missing
 * table degrades to a named issue on the plan, never a throw and never a
 * shipped fallback value.
 *
 * Magic types are an OPEN, string-keyed set: `magicTypes` rows define arcane
 * and divine the same way they define ceremonial, gnostic, alchemy, eldritch,
 * fairie or a homebrew tradition. Nothing in code closes the list.
 */
import { wordOf } from "../lib/words.mjs";
import { buildParts, capRaise, castingEntries, CHASSIS, effectiveMagicValue, powerSummary, racialDieSteps, racialPowers, racialStacking, rungsFrom, skillLevel, steppedDie } from "./builder-powers.mjs";

/** Ruledata document id the builder reads (assembled at WORLD by an import). */
export const BUILDER_DOC_ID = "acks.classBuilder";

/**
 * Assembled tables the builder consumes (declared via lib `expectTables`).
 *
 * - `budget` — { basePoints, savesPrecedence: [magic-or-category keys…],
 *   smoothing: { level, nearest }, postEight: { crusaderThief, fighter,
 *   mage }, xpFlatAfter (the level past which a threshold adds the flat
 *   increment), xpGrowth (what each threshold up to it is times the one
 *   before), leastDie (the smallest hit die's size), racialCaps: [{ points, maxLevel }],
 *   humanMaxLevel, tradeInXp }
 * - `hd` — [{ value, die ("d6"), mortalWounds, cost }]
 * - `fighting` — [{ value, sub (""|"a"|"b"), label, cost, attackAs (chassis
 *   key), attack: { step, every }, damage: { step, every } | null, cleaves
 *   ("none"|"half"|"full"), styles, weapons, armor }]
 * - `thievery` — [{ value, skills, cost }]
 * - `magicTypes` — { <typeKey>: { label, kind (CASTING_KINDS), repertoire,
 *   savesAs (chassis key), progenitor (class key), values: [{ value, cost,
 *   fraction, slots?: [slotRow…], delayedSlots?: […], levelShare?: { of, num,
 *   den, round ("down"|"nearest"|"up"), after? } }] } } where a slotRow is
 *   { atLevel, s1..s6, casterLevel }. A `levelShare` row runs the grid printed
 *   at value `of` at the class level's share `num/den` (`shareLevel`), where
 *   `fraction` scales the slot counts instead
 * - `tradeoffs` — [{ key, label, powersGained, xpDelta, xpDeltaMinFighting }],
 *   where a figure the import did not read is null and charges nothing
 *
 * `powerTrades`, `strongholds` and the budget's `itemsFrom`, `keysFrom` and
 * `strongholdPower` are read where a world has them (`importing/builder-parts.mjs`).
 *
 * An optional `attackThrows` grid ([{ level, values: {column: throw} }])
 * overrides the per-row attack resolution when a world imports one.
 */
export const BUILDER_TABLE_IDS = ["budget", "hd", "fighting", "thievery", "magicTypes", "tradeoffs"];

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** Round to the nearest `step` (the JJ smooths one printed threshold). */
export const roundToStep = (value, step) => (step > 0 ? Math.round(value / step) * step : value);

/**
 * The cumulative XP thresholds of levels 1..maxLevel from the class's base
 * cost (the XP its build values sum to for 2nd level).
 *
 * Structure per JJ ch. 12 (Experience Points per Level, Experience Point
 * Smoothing): 2nd level costs the base; each level through `flatAfter` multiplies
 * the previous threshold by `growth`, with the smoothing level's threshold rounded to the
 * printed nearest before that continues; each level past `flatAfter` adds
 * the flat increment of the class's saving-throw progression (plus any racial
 * increase). `flatAfter` is the imported level the rule changes at
 * (`budget.xpFlatAfter`) and `growth` the imported multiple
 * (`budget.xpGrowth`); without either only the 2nd level's cost is known, so the
 * schedule stops there. A race whose experience keeps multiplying past that level
 * (`doubling`) needs neither the level nor the increment.
 * @param {number} base - the XP its build values sum to for 2nd level
 * @param {number} maxLevel
 * @param {{smoothing?: {level: number, nearest: number}, flatIncrement?: number,
 *   flatAfter?: number, growth?: number | null, doubling?: boolean}} [options]
 */
export function xpSchedule(base, maxLevel, { smoothing, flatIncrement, flatAfter, growth, doubling = false } = {}) {
  const out = [0];
  if (!isNum(base) || base < 0 || !isNum(maxLevel)) return out;
  const last = isNum(growth) && (doubling || isNum(flatAfter)) ? maxLevel : Math.min(maxLevel, 2);
  let prev = 0;
  for (let level = 2; level <= last; level++) {
    let next;
    if (level === 2) next = base;
    else if (doubling || level <= flatAfter) next = prev * growth;
    else next = prev + (isNum(flatIncrement) ? flatIncrement : 0);
    if (smoothing && level === smoothing.level) next = roundToStep(next, smoothing.nearest ?? 0);
    out.push(next);
    prev = next;
  }
  return out;
}

/** The row of a value-laddered table for `value` (+ fighting's a/b sub). */
export function valueRow(rows, value, sub = "") {
  if (!Array.isArray(rows)) return null;
  return (
    rows.find((r) => r.value === value && String(r.sub ?? "") === String(sub ?? ""))
    ?? rows.find((r) => r.value === value)
    ?? null
  );
}

/**
 * Total build points a builder state spends: HD value + fighting + thievery
 * + every magic value + the racial value. (JJ: a racial class's level cap is
 * read off this total.)
 */
export function pointsSpent(builder) {
  // -1 marks no racial category and is no points.
  return classPoints(builder) + Math.max(0, builder?.race?.value ?? 0);
}

/** The build points on the class categories alone: a racial value is extra, never of the base budget (JJ, "Racial Class Category"). */
function classPoints(builder) {
  const b = builder ?? {};
  const magic = (b.magic ?? []).reduce((sum, m) => sum + (m.value || 0), 0);
  return (b.hdValue || 0) + (b.fighting?.value || 0) + (b.thievery?.value || 0) + magic;
}

/** Whether a build breaks the budget: a class of no race spends it whole, a racial one no more on its categories and no less in all. */
const pointsOff = (own, total, base, racial) => (racial ? own > base || total < base : own !== base);

/** Ladder labels for the narrowed damage-bonus keys derive can emit. */
const DAMAGE_BONUS_LABELS = {
  meleeDamageBonus: "Melee Damage Bonus",
  missileDamageBonus: "Missile Damage Bonus",
  electedDamageBonus: "Damage Bonus (melee or missile)",
};

/**
 * The ladder key a builder state's damage bonus is written under, or null
 * where the trade-offs eliminate it. Bare `damageBonus` applies to both
 * attacks; `damage.eliminateOne` keeps one side — `fighting.damageBonus`
 * names it (`melee`/`missile`), and left blank the class hands the choice to
 * each character (`electedDamageBonus`); `damage.eliminateBoth` keeps none.
 *
 * @returns {"damageBonus"|"meleeDamageBonus"|"missileDamageBonus"|"electedDamageBonus"|null}
 */
export function damageBonusKey(builder) {
  const tradeoffs = builder?.tradeoffs ?? [];
  if (tradeoffs.includes("damage.eliminateBoth")) return null;
  if (!tradeoffs.includes("damage.eliminateOne")) return "damageBonus";
  const side = String(builder?.fighting?.damageBonus ?? "").trim().toLowerCase();
  if (side === "melee" || side === "missile") return `${side}DamageBonus`;
  return "electedDamageBonus";
}

/**
 * The XP a builder state's choices sum to for 2nd level: category costs,
 * magic values, the race document's rung cost, trade-off XP deltas, a
 * stacking race's discount, and the sheet's manual adjustment. Missing table
 * rows surface as issues.
 */
export function baseXpCost(builder, tables, race, issues = []) {
  let total = 0;
  const add = (cost, issueKey, data = {}) => {
    if (isNum(cost)) total += cost;
    else issues.push({ key: issueKey, ...data });
  };

  add(valueRow(tables?.hd, builder?.hdValue ?? 0)?.cost, "missingHdRow");
  add(valueRow(tables?.fighting, builder?.fighting?.value ?? 0, builder?.fighting?.sub)?.cost, "missingFightingRow");
  add(valueRow(tables?.thievery, builder?.thievery?.value ?? 0)?.cost, "missingThieveryRow");

  const stacking = racialStacking(builder, race);
  for (const m of builder?.magic ?? []) {
    if (!(m.value > 0)) continue;
    const type = tables?.magicTypes?.[m.type];
    if (!type) {
      issues.push({ key: "unknownMagicType", type: m.type });
      continue;
    }
    const row = valueRow(type.values, m.value ?? 0);
    if (row) add(row.cost, "missingMagicRow");
    else issues.push({ key: "missingMagicRow", type: m.type, value: m.value });
    // A stacking race discounts the magic category it stacks with (the elf's
    // printed reduction on the Arcane cost).
    if (stacking.stacksWith === m.type && isNum(race?.stackXpDiscount)) total -= race.stackXpDiscount;
  }

  if ((builder?.race?.value ?? -1) >= 0) {
    if (stacking.rung) add(stacking.rung.xpCost, "missingRaceRow");
    else issues.push({ key: "missingRaceRow", value: builder.race.value });
  }

  const tradeoffRows = tables?.tradeoffs ?? [];
  for (const key of builder?.tradeoffs ?? []) {
    const row = tradeoffRows.find((r) => r.key === key);
    // A priced trade-off (weapon narrowing) charges only from the imported
    // fighting value; a row missing its price or that value charges nothing.
    if (row && isNum(row.xpDelta) && isNum(row.xpDeltaMinFighting) && (builder?.fighting?.value ?? 0) >= row.xpDeltaMinFighting) total += row.xpDelta;
  }

  if (isNum(builder?.xpAdjustment)) total += builder.xpAdjustment;
  return total;
}

/**
 * Compress a per-level series into [min,max] bands (the shape the class
 * document's attack table stores).
 */
export function bandify(series) {
  const bands = [];
  for (const { level, value } of series) {
    if (value == null) continue;
    const last = bands.at(-1);
    if (last && last.throw === value && last.maxLevel === level - 1) last.maxLevel = level;
    else bands.push({ minLevel: level, maxLevel: level, throw: value });
  }
  return bands;
}

/**
 * Attack bands for a fighting row, in resolution order: an imported
 * attack-throw grid; the chassis class the row names (its printed table is
 * already in the world); the row's own progression parameters, based off the
 * fighter chassis's first printed throw.
 *
 * A null `maxLevel` (the class has no cap) invents no bound: the grid and the
 * chassis bands are taken as imported, the chassis's open-ended band stays
 * open, and the progression parameters, which can only be unrolled to some
 * level, produce no bands.
 *
 * @param {Map<string, Array>} chassisAttack - chassis key → printed attack
 *   bands ({minLevel,maxLevel,throw}), resolved by the caller
 */
export function attackBands(fightRow, tables, maxLevel, chassisAttack = new Map(), issues = []) {
  const capped = isNum(maxLevel);
  const cap = capped ? maxLevel : Infinity;
  const grid = tables?.attackThrows;
  if (Array.isArray(grid) && grid.length) {
    const column = fightRow?.attackColumn ?? String(fightRow?.value ?? 0);
    const series = grid
      .filter((r) => r.level >= 1 && r.level <= cap)
      .map((r) => ({ level: r.level, value: r.values?.[column] ?? null }));
    if (series.some((r) => !(r.value == null))) return bandify(series);
  }
  if (fightRow?.attackAs && chassisAttack.get(fightRow.attackAs)?.length) {
    return chassisAttack
      .get(fightRow.attackAs)
      .filter((b) => b.minLevel <= cap)
      .map((b) => ({ minLevel: b.minLevel, maxLevel: b.maxLevel == null ? (capped ? cap : null) : Math.min(b.maxLevel, cap), throw: b.throw }));
  }
  const params = fightRow?.attack;
  if (!capped && params) return [];
  if (params && isNum(params.step) && isNum(params.every) && params.every > 0) {
    const base = chassisAttack.get("fighter")?.[0]?.throw;
    if (!isNum(base)) {
      issues.push({ key: "missingAttackBase" });
      return [];
    }
    const series = [];
    for (let level = 1; level <= cap; level++) series.push({ level, value: base - params.step * Math.floor((level - 1) / params.every) });
    issues.push({ key: "attackFromParams" });
    return bandify(series);
  }
  if (fightRow) issues.push({ key: "missingAttackResolution" });
  return [];
}

/**
 * Which chassis the derived class saves as (JJ Saving Throw Progression):
 * the largest category value wins; ties resolve by the budget's printed
 * precedence order. The racial value NEVER counts here — the book is
 * explicit that saves ignore it even when it stacks with a category.
 */
export function savesChassis(builder, tables, race, issues = []) {
  const winner = savesCategory(builder, tables);
  if (!CHASSIS.has(winner.chassis)) {
    if (winner.value > 0) issues.push({ key: "unknownSavesChassis", chassis: winner.chassis });
    return "mage";
  }
  return winner.chassis;
}

/** The category a class saves by, with the chassis it names. */
function savesCategory(builder, tables) {
  const entries = [
    { key: "fighting", chassis: "fighter", value: builder?.fighting?.value || 0 },
    { key: "thievery", chassis: "thief", value: builder?.thievery?.value || 0 },
  ];
  for (const m of builder?.magic ?? []) {
    const type = tables?.magicTypes?.[m.type];
    entries.push({ key: m.type, chassis: type?.savesAs ?? "mage", value: m.value || 0 });
  }
  const precedence = tables?.budget?.savesPrecedence ?? [];
  const rank = (key) => {
    const at = precedence.indexOf(key);
    return at === -1 ? precedence.length : at;
  };
  entries.sort((a, b) => b.value - a.value || rank(a.key) - rank(b.key));
  return entries[0];
}

/** Scale one vancian slot row by `fraction`, halves rounding up (JJ note). */
export const scaleSlots = (row, fraction) => {
  const out = { atLevel: row.atLevel };
  for (const key of ["s1", "s2", "s3", "s4", "s5", "s6"]) {
    const v = row[key];
    out[key] = isNum(v) ? Math.round(v * fraction + 1e-9) : v == null ? null : v;
  }
  return out;
};

const slotRowsToTradition = (rows, cap) =>
  rows
    .filter((r) => r.atLevel >= 1 && r.atLevel <= cap)
    .map((r) => ({ atLevel: r.atLevel, s1: r.s1 ?? null, s2: r.s2 ?? null, s3: r.s3 ?? null, s4: r.s4 ?? null, s5: r.s5 ?? null, s6: r.s6 ?? null }));

/**
 * The grid level a share of a class level runs at: `level` times `num/den` in
 * integers, rounded `down`, `up` or to the `nearest` (a half rounds up). A rule
 * that says its rounding begins `after` a level rounds down at that level and
 * below. A share that does not read, or a level below 1, answers 0.
 * @param {number} level the class level
 * @param {{num: number, den: number, round?: string, after?: number}} share
 */
export function shareLevel(level, { num, den, round, after } = {}) {
  if (!(Number.isInteger(num) && Number.isInteger(den) && num > 0 && den > 0 && level >= 1)) return 0;
  const exact = level * num;
  const mode = isNum(after) && level <= after ? "down" : round;
  if (mode === "up") return Math.ceil(exact / den);
  if (mode === "nearest") return Math.floor((2 * exact + den) / (2 * den));
  return Math.floor(exact / den);
}

/**
 * The rows a `levelShare` rung runs on: for each class level up to `cap`, the
 * printed grid row at the level `shareLevel` gives, restamped at the class
 * level and carrying that grid level as its caster level. A level whose share
 * is below the grid's first level has no row; the walk stops once the share
 * passes the grid's last level, so a class with no cap takes no row the grid
 * lacks.
 * @param {Array} grid the slot rows printed at the base value
 * @param {object} share the rung's `levelShare`
 * @param {number} cap the class's maximum level, or Infinity
 */
export function sharedRows(grid, share, cap) {
  const byLevel = new Map(grid.map((r) => [r.atLevel, r]));
  const top = Math.max(...grid.map((r) => r.atLevel));
  const rows = [];
  for (let level = 1; level <= cap; level++) {
    const at = shareLevel(level, share);
    if (at > top) break;
    const row = byLevel.get(at);
    if (row) rows.push({ ...row, atLevel: level, casterLevel: at });
  }
  return rows;
}

/** The caster-level ladder a printed grid carries, when it lags class level. */
const casterLadder = (rows, cap) => {
  const rungs = rows
    .filter((r) => r.atLevel >= 1 && r.atLevel <= cap && isNum(r.casterLevel))
    .map((r) => ({ atLevel: r.atLevel, value: r.casterLevel, text: "" }));
  const lags = rungs.some((r) => r.value !== r.atLevel);
  return lags ? rungs : null;
};

/**
 * Derive one casting tradition from a magic value. Resolution order for the
 * grid: the value row's own printed slots (delayed variant when elected);
 * the grid printed at another value, read at a share of the class level
 * (`levelShare`); the type's 100% grid (or the progenitor class's), scaled by the value's
 * fraction, halves up.
 *
 * @returns {{tradition, ladder}|null} the tradition plus an optional
 *   casterLevel ladder to publish on the class
 */
export function deriveTradition(magicEntry, typeDef, progenitorCasting, maxLevel, issues = [], effectiveValue = null) {
  const value = effectiveValue ?? magicEntry?.value ?? 0;
  if (!(value > 0)) return null;
  const row = valueRow(typeDef?.values, value);
  // A class with no cap keeps every level the grid holds: nothing here
  // supplies a bound the book's grid does not.
  const cap = isNum(maxLevel) ? maxLevel : Infinity;
  const tradition = {
    key: magicEntry.type,
    label: magicEntry.label || typeDef?.label || magicEntry.type,
    kind: typeDef?.kind || "vancian",
    look: typeDef?.look || "",
    repertoire: typeDef?.repertoire || progenitorCasting?.repertoire || "",
    spellList: [...(typeDef?.spellList ?? [])],
    spellLevels: [...(typeDef?.spellLevels ?? [])],
    slots: [],
    pool: [],
    casterLevel: "",
  };
  let ladder = null;

  const printed = magicEntry.delayed ? (row?.delayedSlots ?? null) : (row?.slots ?? null);
  if (magicEntry.delayed && !row?.delayedSlots) issues.push({ key: "missingDelayedGrid", type: magicEntry.type, value });
  if (Array.isArray(printed) && printed.length) {
    tradition.slots = slotRowsToTradition(printed, cap);
    const rungs = casterLadder(printed, cap);
    if (rungs) {
      tradition.casterLevel = `${magicEntry.type}CasterLevel`;
      ladder = { key: tradition.casterLevel, label: `${tradition.label} Caster Level`, values: rungs };
    }
    return { tradition, ladder };
  }

  if (row?.levelShare) {
    const grid = valueRow(typeDef?.values, row.levelShare.of)?.slots;
    const rows = Array.isArray(grid) && grid.length ? sharedRows(grid, row.levelShare, cap) : [];
    if (!rows.length) {
      issues.push({ key: "missingShareGrid", type: magicEntry.type, value, of: row.levelShare.of });
      return null;
    }
    tradition.slots = slotRowsToTradition(rows, cap);
    const rungs = casterLadder(rows, cap);
    if (rungs) {
      tradition.casterLevel = `${magicEntry.type}CasterLevel`;
      ladder = { key: tradition.casterLevel, label: `${tradition.label} Caster Level`, values: rungs };
    }
    return { tradition, ladder };
  }

  const fraction = row?.fraction;
  if (!isNum(fraction) || fraction <= 0) {
    issues.push({ key: "missingMagicFraction", type: magicEntry.type, value });
    return null;
  }
  const baseline
    = typeDef?.values?.find((r) => r.fraction === 1 && Array.isArray(r.slots) && r.slots.length)?.slots
      ?? (progenitorCasting?.slots?.length ? progenitorCasting.slots : null);
  const basePool = progenitorCasting?.pool ?? [];
  if (baseline) {
    tradition.slots = baseline.filter((r) => r.atLevel <= cap).map((r) => scaleSlots(r, fraction));
  } else if (basePool.length) {
    tradition.pool = basePool
      .filter((r) => r.atLevel <= cap)
      .map((r) => ({ atLevel: r.atLevel, value: isNum(r.value) ? Math.round(r.value * fraction + 1e-9) : r.value }));
  } else {
    issues.push({ key: "missingProgenitorGrid", type: magicEntry.type, progenitor: typeDef?.progenitor ?? "" });
  }
  return { tradition, ladder };
}

/** The cleave rate a fighting row names, as the document's LevelValue. */
export function cleavesValue(fightRow) {
  switch (fightRow?.cleaves) {
    case "full":
      return { kind: "perLevel", base: 0, per: 1, round: "down" };
    case "half":
      return { kind: "perLevel", base: 0, per: 0.5, round: "down" };
    case "none":
      return { kind: "flat", flat: 0 };
    default:
      return null;
  }
}

/** A racial class's level cap: the budget's printed points→cap table. */
export function racialMaxLevel(totalPoints, budget) {
  const caps = budget?.racialCaps;
  if (!Array.isArray(caps)) return null;
  const row = caps.find((r) => r.points === totalPoints);
  return row?.maxLevel ?? null;
}

/**
 * The whole derivation: builder state + assembled ruledata tables + the race
 * document's data + caller-resolved chassis grids → a PLAN.
 *
 * The plan is `{ update, summary, issues }`: `update` holds the simple-mode
 * field values derivation stands behind (paths relative to `system.`),
 * `summary` the accounting a sheet displays, and `issues` everything the
 * tables could not answer. Fields a missing table leaves unknown are ABSENT
 * from `update` — the write must skip them, never zero them.
 *
 * @param {object} args
 * @param {import("./builder-powers.mjs").Builder | null | undefined} args.builder - the class document's `system.builder`
 * @param {object|null} args.tables - `getDoc(BUILDER_DOC_ID).tables`, or null
 * @param {object|null} args.race - the bound race document's system data
 * @param {Map<string,object>} [args.progenitors] - magic type key → the
 *   progenitor class's casting tradition object
 * @param {Map<string,Array>} [args.chassisAttack] - chassis key → printed
 *   attack bands
 * @param {object|null} [args.fighterLadders] - the fighter chassis's ladders
 *   (`damageBonus` is borrowed when the fighting row grants the bonus)
 * @param {Map<string,object>} [args.skillLadders] - thief-skill ref → the
 *   progenitor's ladder for it ({key,label,values})
 * @param {Array} [args.titles] - existing level rows whose titles survive
 * @param {Map<string,object>} [args.powerDocs] - power ref → its document, for
 *   what a power changes in the build itself
 * @param {Map<string,string[]>} [args.chassisKeys] - chassis key → its key attributes
 * @param {object|null} [args.held] - the class's own `awards`, and `hasKeys`
 *   where it states key attributes; null writes neither
 */
export function derivePlan({
  builder,
  tables,
  race,
  progenitors = new Map(),
  chassisAttack = new Map(),
  fighterLadders = null,
  skillLadders = new Map(),
  titles = [],
  powerDocs = new Map(),
  chassisKeys = new Map(),
  held = null,
}) {
  const issues = [];
  const update = {};
  if (!tables) {
    return {
      update,
      issues: [{ key: "missingTables" }],
      summary: { points: { spent: classPoints(builder), base: null }, powers: powerSummary(builder, null), baseXp: null, maxLevel: null },
    };
  }

  const budget = tables.budget ?? {};
  const spent = pointsSpent(builder);
  // The racial value is -1 for a class with no racial category and 0 or more
  // for a racial class, which may spend none of its points on the race and is
  // still racial. It is the only thing that tells the two apart: never a
  // species, a race's name or whether a race document resolved.
  const racialValue = builder?.race?.value ?? -1;
  const racial = racialValue >= 0;
  const basePoints = isNum(budget.basePoints) ? budget.basePoints : null;
  const classSpend = classPoints(builder);
  const points = { spent: classSpend, base: basePoints, ...(racial ? { race: racialValue } : {}) };
  // Overspend and underspend are reported, never blocked.
  if (basePoints != null && pointsOff(classSpend, spent, basePoints, racial)) issues.push({ key: "pointsOff", spent: classSpend > basePoints ? classSpend : spent, base: basePoints });

  // --- max level: a racial class's by the cap table on its TOTAL points, a
  // class with no racial category by the one figure the book implies for it
  // (`humanMaxLevel`; the key names the default, not a species). A cap the world
  // lacks stays null and is named; nothing stands in for it, and a null cap
  // writes no `maximumLevel` and no level rows.
  let maxLevel = null;
  if (racial) {
    const cap = racialMaxLevel(spent, budget);
    if (cap) maxLevel = cap;
    else if (!race) issues.push({ key: "missingRaceDoc" });
    else issues.push({ key: "missingRacialCap", points: spent });
  } else if (Number.isInteger(budget.humanMaxLevel) && budget.humanMaxLevel >= 1) {
    maxLevel = budget.humanMaxLevel;
  } else {
    issues.push({ key: "missingHumanMaxLevel" });
  }
  const raceRefs = racialPowers(builder, race);
  const powerRefs = [...raceRefs, ...(builder?.powers ?? []).map((p) => p.ref)];
  if (maxLevel != null) maxLevel += capRaise(powerRefs.flatMap((ref) => powerDocs.get(ref) ?? []));
  if (maxLevel != null) update.maximumLevel = maxLevel;
  const withinCap = (rung) => maxLevel == null || rung.atLevel <= maxLevel;

  // --- hit die + mortal wounds ladder ---
  const hdRow = valueRow(tables.hd, builder?.hdValue ?? 0);
  const die = hdRow?.die ? steppedDie(String(hdRow.die).replaceAll(/[()]/g, ""), racialDieSteps(builder, race), { ladder: tables.hd, least: budget.leastDie }) : "";
  if (die) update.hitDie = `1${die}`;
  const ladders = [];
  if (isNum(hdRow?.mortalWounds) && hdRow.mortalWounds !== 0) {
    ladders.push({ key: "mortalWounds", label: wordOf("ACKS-CLASSES.builder.mortalWounds"), values: [{ atLevel: 1, value: hdRow.mortalWounds, text: "" }] });
  }

  // --- saves chassis first: the flat XP increment keys on it ---
  const chassis = savesChassis(builder, tables, race, issues);
  update.saveChassis = chassis;
  update.saves = [];

  // --- XP schedule ---
  const baseXp = baseXpCost(builder, tables, race, issues);
  let increment = null;
  const post = budget.postEight ?? {};
  if (chassis === "crusader" || chassis === "thief") increment = post.crusaderThief ?? null;
  else increment = post[chassis] ?? null;
  // A magic type of one's own that the class saves by prints its own increase (JJ p. 385).
  const own = tables.magicTypes?.[savesCategory(builder, tables).key]?.postEight;
  if (isNum(own)) increment = own;
  // The level the doubling stops at is a printed figure of its own; without it
  // no threshold past the 2nd is known, which is the same gap in the same
  // sentence of the book and is named by the same issue.
  const flatAfter = isNum(budget.xpFlatAfter) ? budget.xpFlatAfter : null;
  // A race whose experience keeps doubling past the 8th level needs neither
  // figure: its increase is a rule of the race (the Item's `postEightDoubles`).
  const doubles = racial && race?.postEightDoubles === true;
  const growth = isNum(budget.xpGrowth) ? budget.xpGrowth : null;
  if (growth == null || (!doubles && (increment == null || flatAfter == null))) issues.push({ key: "missingPostEight", chassis });
  // A race may increase the flat climb (by chassis or flat),
  // for every class of the race, one that spends no racial value included
  // (JJ pp. 299-302).
  if (racial) {
    for (const extra of race?.postEight ?? []) {
      const applies
        = !extra.chassis
          || extra.chassis === chassis
          || (extra.chassis === "crusaderThief" && (chassis === "crusader" || chassis === "thief"));
      if (applies && isNum(extra.delta) && increment != null) increment += extra.delta;
    }
  }
  // --- hit points per level past the last die level ---
  // Past it the table stops adding dice and prints a flat instead, and the
  // rate keys on the SAVES chassis — paired differently from the post-8 XP
  // increment above (crusader+mage and fighter+thief, not crusader+thief /
  // fighter / mage), which is why the two read different keys of the budget.
  // A race may add to it, on the same gate as its siblings: the class is of
  // the race. A rate the world has not imported is an
  // issue code (no line is shown for it) and a flat-less cell, never an
  // invented number; a last die level it has not imported is an issue code and
  // no hit-dice cell at all, since without it no level's dice count is known.
  const HP_GROUP = { crusader: "crusaderMage", mage: "crusaderMage", fighter: "fighterThief", thief: "fighterThief" };
  const hpRates = budget.hpPastLastDie ?? {};
  const lastDie = isNum(hpRates.afterLevel) ? hpRates.afterLevel : null;
  let hpPerLevel = isNum(hpRates[HP_GROUP[chassis]]) ? hpRates[HP_GROUP[chassis]] : null;
  if (lastDie == null) issues.push({ key: "missingLastDieLevel" });
  if (maxLevel != null && hpPerLevel == null && (lastDie == null || maxLevel > lastDie)) issues.push({ key: "missingHpPastLastDie", chassis });
  if (hpPerLevel != null && racial && isNum(race?.hpPastLastDie)) hpPerLevel += race.hpPastLastDie;

  // Rows run to the cap, so a class with none gets none: no number of rows is
  // known, and a short table written as if it were whole would read as one.
  const thresholds
    = maxLevel != null && growth != null && (doubles || flatAfter != null)
      ? xpSchedule(baseXp, maxLevel, { smoothing: budget.smoothing, flatIncrement: increment ?? 0, flatAfter, growth, doubling: doubles })
      : null;
  if (thresholds) {
    update.levels = thresholds.map((xp, i) => {
      const level = i + 1;
      // The printed cell carries the CUMULATIVE flat, not the per-level rate:
      // parseHd reads "Nd6+F" as N dice and F points, so each row past the last
      // die level states the whole bonus earned up to it.
      const flat = hpPerLevel != null && lastDie != null && level > lastDie ? (level - lastDie) * hpPerLevel : 0;
      return {
        level,
        xp,
        title: titles.find((r) => r.level === level)?.title ?? "",
        hd: die && lastDie != null ? `${Math.min(level, lastDie)}${die}${flat > 0 ? `+${flat}` : ""}` : "",
      };
    });
  }

  // --- attack + cleaves + damage bonus ---
  const fightRow = valueRow(tables.fighting, builder?.fighting?.value ?? 0, builder?.fighting?.sub);
  if (!fightRow) issues.push({ key: "missingFightingRow" });
  const attack = attackBands(fightRow, tables, maxLevel, chassisAttack, issues);
  if (attack.length) {
    update.attack = attack;
    update.attackChassis = "";
  }
  const cleaves = cleavesValue(fightRow);
  if (cleaves) update.cleaves = cleaves;
  // The trade-off ticks say who the borrowed bonus applies to: none narrows
  // it (bare key, both attacks); eliminating one side leaves the other, named
  // by the builder's election where the Judge fixed it and ELECTED by each
  // character where the class leaves the choice to the player; eliminating
  // both removes the ladder outright.
  const dmgKey = damageBonusKey(builder);
  if (fightRow?.damage && dmgKey && fighterLadders?.damageBonus?.values?.length) {
    ladders.push({
      key: dmgKey,
      label: dmgKey === "damageBonus" ? fighterLadders.damageBonus.label || "Damage Bonus" : DAMAGE_BONUS_LABELS[dmgKey],
      values: fighterLadders.damageBonus.values.filter(withinCap),
    });
  } else if (fightRow?.damage && dmgKey) {
    issues.push({ key: "missingDamageLadder" });
  }

  // --- casting: one tradition per magic value above zero (after stacking) ---
  // A tradition the tables cannot answer for leaves `casting` out of the update
  // altogether: writing the traditions that did derive would drop the one that
  // did not, so the class keeps what it has. Only a class with no magic is
  // written an empty list.
  const stacking = racialStacking(builder, race);
  const casting = [];
  let castingSkipped = false;
  for (const m of castingEntries(builder, race)) {
    const effective = effectiveMagicValue(m, stacking);
    if (!(effective > 0)) continue;
    const typeDef = tables.magicTypes?.[m.type];
    if (!typeDef) {
      issues.push({ key: "unknownMagicType", type: m.type });
      castingSkipped = true;
      continue;
    }
    const derived = deriveTradition(m, typeDef, progenitors.get(m.type) ?? null, maxLevel, issues, effective);
    if (!derived || (!derived.tradition.slots.length && !derived.tradition.pool.length)) {
      castingSkipped = true;
      continue;
    }
    casting.push(derived.tradition);
    if (derived.ladder) ladders.push(derived.ladder);
  }
  if (!castingSkipped) update.casting = casting;

  // --- what the category values open and the picks grant ---
  const parts = buildParts({ builder: builder ?? {}, tables, race, saves: chassis, chassisKeys, held });
  issues.push(...parts.issues);
  Object.assign(update, parts.update);

  // --- thievery skills into the inventory, with the progenitor's ladders ---
  // A blank row on the sheet is a placeholder, not a skill: it is neither counted nor bound.
  const skillRefs = (builder?.thievery?.skills ?? []).filter(Boolean);
  if (skillRefs.length) {
    update["inventory.skills"] = skillRefs.map((ref) => {
      const ladder = skillLadders.get(ref);
      if (ladder?.values?.length) {
        ladders.push({ key: ladder.key, label: ladder.label ?? "", values: rungsFrom(ladder.values, skillLevel(builder, ref)).filter(withinCap) });
        return { ref, ladderKey: ladder.key };
      }
      return { ref, ladderKey: "" };
    });
  }

  if (ladders.length) update.ladders = ladders;

  // --- racial traits: every power the ladder grants up to the chosen value ---
  if (raceRefs.length) update.racialTraits = raceRefs.map((ref) => ({ name: "", ref, html: "" }));

  // --- attribute floors the race imposes ---
  if (racial && race?.minimumAttributes?.length) {
    update.requirements = race.minimumAttributes.map((r) => ({ attr: r.attr, min: r.min }));
  }

  return {
    update,
    issues,
    summary: {
      points,
      powers: parts.powers,
      strongholds: parts.strongholds,
      baseXp,
      maxLevel,
    },
  };
}
