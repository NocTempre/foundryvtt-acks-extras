// @ts-check
/**
 * What a built class's picks come to: its powers, thief skills, trades and
 * strongholds. Pure rules; every figure is passed in.
 */
import { abilityModifiers } from "../lib/effect-scan.mjs";

/** @typedef {{count: number, atLevel: number}} Picks */
/** @typedef {{key: string, spend: Picks, gain: Picks[]}} TradeRow a row of the ruledata `powerTrades` */
/** @typedef {{ref?: string, name?: string, cost?: number | null, atLevel?: number, note?: string}} BuilderPower */
/** @typedef {{key: string, label: string, minimum: number | null, followers: string, needs: {of: string, from: number}[]}} Stronghold */
/** @typedef {{atLevel?: number, kind?: string, ref?: string, name?: string, derived?: boolean}} Award */
/** @typedef {{powers?: BuilderPower[], trades?: {key: string, skills?: boolean}[], stronghold?: string, thievery?: {skills?: string[], unlocks?: {ref: string, atLevel: number}[]}}} BuilderPicks the builder's own rows this file reads */
/** @typedef {import("../lib/effect-scan.mjs").AbilityActor} AbilityActor */
/** @typedef {import("../lib/effect-scan.mjs").ScanItem} ScanItem */
/** @typedef {{type: string, value?: number, label?: string, delayed?: boolean}} MagicEntry one of a build's magic values */
/** @typedef {{value: number, sub?: string, cost?: number | null}} ValueRow a rung of a table a build value picks from */
/** @typedef {{label?: string, kind?: string, repertoire?: string, savesAs?: string, progenitor?: string, progenitorTradition?: string, values?: ValueRow[]}} MagicType */
/** @typedef {{value: number, label?: string, xpCost?: number | null, hitDieSteps?: number | null, powers?: string[]}} RaceRung */
/**
 * @typedef {object} RaceSystem the race document's data, as a build reads it
 * @property {string} [key]
 * @property {string} [stacksWith]
 * @property {number | null} [stackXpDiscount]
 * @property {RaceRung[]} [values]
 * @property {number | null} [hitDieSteps]
 * @property {{category: string, max: number}[]} [categoryLimits]
 */
/**
 * @typedef {BuilderPicks & {hdValue?: number, fighting?: {value?: number, sub?: string, damageBonus?: string}, thievery?: {value?: number}, magic?: MagicEntry[], race?: {value?: number}, tradeoffs?: string[], xpAdjustment?: number | null}} Builder the class document's `system.builder`
 */
/**
 * @typedef {object} PartTables the assembled tables this file reads
 * @property {{itemsFrom?: number, keysFrom?: number, strongholdPower?: {stronghold: string, atLevel: number}}} [budget]
 * @property {Record<string, MagicType | undefined>} [magicTypes]
 * @property {{key: string, powersGained?: number | null}[]} [tradeoffs]
 * @property {(ValueRow & {skills?: number | null})[]} [thievery]
 * @property {TradeRow[]} [powerTrades]
 * @property {Stronghold[]} [strongholds]
 */
/** @typedef {{key: string} & Record<string, unknown>} Issue what a plan could not answer, or what it warns of */

/** The four save and attack chassis a class may name. */
export const CHASSIS = new Set(["fighter", "crusader", "mage", "thief"]);

/**
 * A die moved up or down the imported sizes a hit die comes in, held at either end. One that is no such die is
 * answered as it is, and one moved below the ladder's dice is blank while the smallest is not imported.
 * @param {string} die "d8"
 * @param {number | null | undefined} steps
 * @param {{ladder: {die?: string}[], least?: number | null}} sizes the hit dice by value (JJ 290), and the smallest a race's step reaches (JJ 302)
 * @returns {string}
 */
export function steppedDie(die, steps, { ladder, least }) {
  const sizeOf = (/** @type {string | undefined} */ text) => Number((text ?? "").replaceAll(/[()d]/gu, ""));
  const sizes = [...new Set([least ?? 0, ...ladder.map((row) => sizeOf(row.die))])].filter((size) => size > 0).sort((a, b) => a - b);
  const at = sizes.indexOf(sizeOf(die));
  if (!steps || at === -1) return die;
  if (at + steps < 0 && !least) return "";
  return `d${sizes[Math.min(sizes.length - 1, Math.max(0, at + steps))]}`;
}

/**
 * A pick with no cost of its own takes one.
 * @param {BuilderPower} power
 * @returns {number}
 */
const powerCost = (power) => (typeof power.cost === "number" ? power.cost : 1);

/**
 * The picks a build has to spend, by the level each opens at, after its trades.
 * @param {number} initial the picks it begins with
 * @param {readonly TradeRow[]} trades the trades paid out of these picks
 * @returns {Map<number, number>}
 */
function openedPicks(initial, trades) {
  const picks = new Map([[1, initial]]);
  const add = (/** @type {number} */ level, /** @type {number} */ count) => picks.set(level, (picks.get(level) ?? 0) + count);
  for (const { spend, gain } of trades) {
    add(spend.atLevel, -spend.count);
    for (const { atLevel, count } of gain) add(atLevel, count);
  }
  return picks;
}

/** @param {Iterable<number>} counts */
const total = (counts) => [...counts].reduce((sum, n) => sum + n, 0);

/**
 * The first level at which more has been taken than had opened, or null.
 * @param {Map<number, number>} opened
 * @param {Map<number, number>} taken
 * @returns {number | null}
 */
function shortAt(opened, taken) {
  let left = 0;
  for (const level of [...new Set([...opened.keys(), ...taken.keys()])].sort((a, b) => a - b)) {
    left += (opened.get(level) ?? 0) - (taken.get(level) ?? 0);
    if (left < 0) return level;
  }
  return null;
}

/**
 * Take each chosen thief skill out of the picks, from the latest that had opened by its level.
 * @param {Map<number, number>} picks changed in place
 * @param {readonly number[]} levels the level each skill opens at
 * @returns {number | null} the lowest level a skill found no pick at, or null
 */
function spendPicks(picks, levels) {
  let short = null;
  for (const level of [...levels].sort((a, b) => a - b)) {
    const from = [...picks.keys()].filter((at) => at <= level && (picks.get(at) ?? 0) > 0).sort((a, b) => b - a)[0];
    if (from === undefined) short ??= level;
    else picks.set(from, (picks.get(from) ?? 0) - 1);
  }
  return short;
}

/**
 * What a build may take and has taken. A traded thief-skill pick no skill has
 * taken counts towards the powers (JJ 306).
 * @param {object} args
 * @param {BuilderPicks} args.builder
 * @param {number} args.gained the power picks its fighting trade-offs yield
 * @param {number | null} args.skills the thief skills its Thievery value gives, null where the table has no row
 * @param {TradeRow[] | undefined} args.trades the ruledata `powerTrades`
 * @param {readonly Picks[]} [args.bonus] picks from elsewhere (a stronghold's)
 * @returns {{gained: number, spent: number, left: number, shortLevel: number | null, skillsExpected: number | null, skillShortLevel: number | null}}
 */
function pickLedger({ builder, gained, skills, trades, bonus = [] }) {
  const paid = (/** @type {boolean} */ inSkills) =>
    (builder.trades ?? []).filter((t) => Boolean(t.skills) === inSkills).flatMap((t) => trades?.find((row) => row.key === t.key) ?? []);
  const powers = openedPicks(gained, paid(false));
  const add = (/** @type {Picks} */ { atLevel, count }) => powers.set(atLevel, (powers.get(atLevel) ?? 0) + count);
  bonus.forEach(add);

  const skillTrades = paid(true);
  const open = openedPicks(skills ?? 0, skillTrades);
  const skillPicks = total(open.values());
  const skillShortLevel = spendPicks(open, (builder.thievery?.skills ?? []).filter(Boolean).map((ref) => skillLevel(builder, ref)));
  let spare = 0;
  for (const atLevel of new Set(skillTrades.flatMap((trade) => trade.gain.map((g) => g.atLevel)))) {
    const count = Math.max(0, open.get(atLevel) ?? 0);
    add({ atLevel, count });
    spare += count;
  }

  /** @type {Map<number, number>} */
  const taken = new Map();
  for (const power of builder.powers ?? []) taken.set(power.atLevel ?? 1, (taken.get(power.atLevel ?? 1) ?? 0) + powerCost(power));
  const have = total(powers.values());
  const spent = total(taken.values());
  return {
    gained: have,
    spent,
    left: have - spent,
    shortLevel: shortAt(powers, taken),
    skillsExpected: skills === null ? null : skillPicks - spare,
    skillShortLevel: skills === null ? null : skillShortLevel,
  };
}

/**
 * The level a chosen thief skill opens at.
 * @param {BuilderPicks} builder
 * @param {unknown} ref a stored pick
 * @returns {number}
 */
export const skillLevel = (builder, ref) => builder.thievery?.unlocks?.find((row) => row.ref === ref)?.atLevel ?? 1;

/**
 * A ladder as it stands for a skill gained at `from`: the rung in force there, restamped, and every later one.
 * @param {readonly {atLevel: number}[]} rungs
 * @param {number} from
 * @returns {{atLevel: number}[]}
 */
export function rungsFrom(rungs, from) {
  const inForce = rungs.filter((rung) => rung.atLevel <= from).sort((a, b) => b.atLevel - a.atLevel)[0];
  return [...(inForce ? [{ ...inForce, atLevel: from }] : []), ...rungs.filter((rung) => rung.atLevel > from)];
}

/**
 * The class's awards with the builder's picks on them: every award Derive did
 * not write is kept as it stands, and each chosen power and thief skill is
 * granted at its level, unless a kept award already grants it.
 * @param {readonly Award[]} awards the awards the class holds
 * @param {BuilderPicks} builder
 * @returns {Award[] | null} null where the builder has nothing to grant and had nothing before
 */
function grantedAwards(awards, builder) {
  const kept = awards.filter((award) => !award.derived);
  const held = new Set(kept.filter((award) => award.kind === "fixed").map((award) => award.ref));
  const powers = (builder.powers ?? []).map(({ ref = "", name = "", atLevel = 1, note = "" }) => ({ ref, name, atLevel, note }));
  const skills = (builder.thievery?.skills ?? []).map((ref) => ({ ref, name: "", atLevel: skillLevel(builder, ref), note: "" }));
  const mine = [...powers, ...skills].filter((row) => (row.ref || row.name) && !held.has(row.ref)).map((row) => ({ ...row, kind: "fixed", derived: true }));
  if (!mine.length && kept.length === awards.length) return null;
  return [...kept, ...mine].sort((a, b) => (a.atLevel ?? 1) - (b.atLevel ?? 1));
}

/**
 * The strongholds a build's values qualify it for.
 * @param {Stronghold[] | undefined} rows the ruledata `strongholds`
 * @param {ReadonlyMap<string, number>} values each category's value, the race's under the race's own key
 * @returns {Stronghold[]}
 */
const openStrongholds = (rows, values) => (rows ?? []).filter((row) => row.needs.every(({ of, from }) => (values.get(of) ?? -1) >= from));

/**
 * The picks a chosen stronghold brings (JJ 298): the one the page names brings
 * them, and so does a race's own stronghold to a class that casts nothing and
 * could have taken the named one.
 * @param {object} args
 * @param {Stronghold | undefined} args.chosen
 * @param {readonly Stronghold[]} args.open what the build qualifies for
 * @param {{stronghold: string, atLevel: number} | undefined} args.rule the budget's `strongholdPower`
 * @param {string} args.race the race's key, "" for none
 * @param {boolean} args.casts
 * @returns {Picks[]}
 */
function strongholdPicks({ chosen, open, rule, race, casts }) {
  if (!chosen || !rule) return [];
  const racial = Boolean(race) && chosen.needs.some(({ of }) => of === race);
  const brings = chosen.key === rule.stronghold || (racial && !casts && open.some((row) => row.key === rule.stronghold));
  return brings ? [{ count: 1, atLevel: rule.atLevel }] : [];
}

/**
 * How far a class's own powers move its maximum level: the standing
 * `maximumLevel` modifiers of each, a power taken twice counting once.
 * @param {ScanItem[]} powers the power documents
 * @returns {number}
 */
export const capRaise = (powers) =>
  total(abilityModifiers(/** @type {AbilityActor} */ ({ items: [...new Map(powers.map((item) => [item.name, item])).values()] }), "maximumLevel").filter((m) => !m.situational).map((m) => m.value));

/**
 * The racial rung a builder state stands on, with the race's magic stacking:
 * an elf's racial points add to the arcane value (JJ 301). A racial value of 0
 * is a rung of its own and has a row; -1 or an absent value is no race and has none.
 * @param {Builder | null | undefined} builder
 * @param {RaceSystem | null | undefined} race
 * @returns {{rung: RaceRung | null, stacksWith: string, stackValue: number}}
 */
export function racialStacking(builder, race) {
  const value = builder?.race?.value ?? -1;
  const rung = value >= 0 ? (race?.values?.find((row) => row.value === value) ?? null) : null;
  const stacksWith = race?.stacksWith ?? "";
  return { rung, stacksWith, stackValue: stacksWith && rung ? value : 0 };
}

/**
 * How many sizes a build's hit die moves for its race: the race's own steps and those of each rung up to its value.
 * @param {Builder | null | undefined} builder
 * @param {RaceSystem | null | undefined} race
 * @returns {number}
 */
export function racialDieSteps(builder, race) {
  const value = builder?.race?.value ?? -1;
  if (value < 0) return 0;
  return (race?.values ?? []).filter((rung) => rung.value <= value).reduce((sum, rung) => sum + (rung.hitDieSteps ?? 0), race?.hitDieSteps ?? 0);
}

/**
 * A magic entry's effective value once racial stacking is applied.
 * @param {MagicEntry} entry
 * @param {{stacksWith: string, stackValue: number}} stacking
 * @returns {number}
 */
export const effectiveMagicValue = (entry, stacking) => (entry.value ?? 0) + (stacking.stacksWith === entry.type ? stacking.stackValue : 0);

/**
 * The magic a build casts from: its own entries, and one of no value for the
 * type its race stacks on where it bought none, since the racial value is then
 * the whole of it (JJ 301).
 * @param {Builder | null | undefined} builder
 * @param {RaceSystem | null | undefined} race
 * @returns {MagicEntry[]}
 */
export function castingEntries(builder, race) {
  const magic = builder?.magic ?? [];
  const { stacksWith, stackValue } = racialStacking(builder, race);
  return stackValue > 0 && magic.every((m) => m.type !== stacksWith) ? [...magic, { type: stacksWith, label: "", value: 0, delayed: false }] : magic;
}

/**
 * Pick accounting (`pickLedger`): what the trade-offs, trades and `bonus` yield
 * and what the chosen powers and thief skills spend. Choices never block: the
 * summary reports, the Judge decides.
 * @param {Builder | null | undefined} builder
 * @param {PartTables | null | undefined} tables
 * @param {Picks[]} [bonus]
 * @returns {ReturnType<typeof pickLedger>}
 */
export function powerSummary(builder, tables, bonus = []) {
  const yields = new Map((tables?.tradeoffs ?? []).map((row) => [row.key, row.powersGained ?? 0]));
  const skills = tables?.thievery?.find((row) => row.value === (builder?.thievery?.value ?? 0))?.skills ?? null;
  return pickLedger({ builder: builder ?? {}, gained: total((builder?.tradeoffs ?? []).map((key) => yields.get(key) ?? 0)), skills, trades: tables?.powerTrades, bonus });
}

/**
 * The refs of the powers a build's race grants at its value, each once.
 * @param {Builder | null | undefined} builder
 * @param {RaceSystem | null | undefined} race
 * @returns {string[]}
 */
export const racialPowers = (builder, race) =>
  [...new Set((race?.values ?? []).filter((row) => row.value <= (builder?.race?.value ?? -1)).flatMap((row) => row.powers ?? []))].filter(Boolean);

/**
 * The refs of every power a build could be read off: the ones chosen, and each one its race's ladder names.
 * @param {Builder | null | undefined} builder
 * @param {RaceSystem | null | undefined} race
 * @returns {string[]}
 */
export const buildPowerRefs = (builder, race) =>
  [...new Set([...(builder?.powers ?? []).map((power) => power.ref ?? ""), ...(race?.values ?? []).flatMap((row) => row.powers ?? [])])].filter(Boolean);

/**
 * Each category's value in a build: what it bought, and what it stands at with
 * its race's value on it, the racial value under the race's own key.
 * @param {Builder} builder
 * @param {RaceSystem | null} race
 * @returns {{bought: Map<string, number>, values: Map<string, number>, casts: boolean}}
 */
function categoryValues(builder, race) {
  const stacking = racialStacking(builder, race);
  const casting = castingEntries(builder, race);
  /** @type {[string, number][]} */
  const trained = [["fighting", builder.fighting?.value ?? 0], ["thievery", builder.thievery?.value ?? 0]];
  const racialValue = builder.race?.value ?? -1;
  const values = new Map([...trained, ...casting.map((entry) => /** @type {[string, number]} */ ([entry.type, effectiveMagicValue(entry, stacking)]))]);
  if (race?.key && racialValue >= 0) values.set(race.key, racialValue);
  return {
    bought: new Map([...trained, ...casting.map((entry) => /** @type {[string, number]} */ ([entry.type, entry.value ?? 0]))]),
    values,
    casts: casting.some((entry) => effectiveMagicValue(entry, stacking) > 0),
  };
}

/**
 * The chassis a class shares by its categories worth `least` or more.
 * @param {Map<string, number>} values
 * @param {PartTables} tables
 * @param {number | undefined} least
 * @returns {string[]}
 */
function sharedChassis(values, tables, least) {
  if (least === undefined) return [];
  /** @type {Record<string, string | undefined>} */
  const trained = { fighting: "fighter", thievery: "thief" };
  return [...values].filter(([, value]) => value >= least).map(([key]) => trained[key] ?? tables.magicTypes?.[key]?.savesAs ?? "").filter((key) => CHASSIS.has(key));
}

/**
 * What a pick ledger warns of: powers and skills taken past what is open.
 * @param {ReturnType<typeof pickLedger>} ledger
 * @param {number} chosen the thief skills chosen
 * @returns {Issue[]}
 */
function ledgerIssues({ shortLevel, skillsExpected, skillShortLevel }, chosen) {
  const issues = shortLevel === null ? [] : [{ key: "powersShort", level: shortLevel }];
  if (skillsExpected !== null && chosen !== skillsExpected) return [...issues, { key: "skillCountOff", chosen, expected: skillsExpected }];
  return skillShortLevel === null ? issues : [...issues, { key: "skillsShort", level: skillShortLevel }];
}

/**
 * The categories a build buys past its race's limits, and a stronghold chosen that is not open.
 * @param {RaceSystem | null} racial
 * @param {Map<string, number>} bought
 * @param {Stronghold | undefined} chosen
 * @param {Stronghold[]} open
 * @returns {Issue[]}
 */
function limitIssues(racial, bought, chosen, open) {
  const over = (racial?.categoryLimits ?? []).filter(({ category, max }) => (bought.get(category) ?? 0) > max).map(({ category, max }) => ({ key: "categoryOver", category, max }));
  return chosen && !open.includes(chosen) ? [...over, { key: "strongholdClosed", name: chosen.label }] : over;
}

/**
 * What a build's category values open beyond its tables, with each limit gone
 * past named.
 * @param {object} args
 * @param {Builder} args.builder
 * @param {PartTables} args.tables
 * @param {RaceSystem | null} args.race
 * @param {string} args.saves the chassis the class saves as
 * @param {Map<string, string[]>} args.chassisKeys chassis key → its key attributes
 * @param {{awards?: Award[], hasKeys?: boolean} | null} args.held the class's own awards, and whether it states key attributes; null writes neither
 * @returns {{update: {stronghold?: object, magicItemsAs?: string[], keyAttributes?: string[], awards?: Award[]}, issues: Issue[], powers: ReturnType<typeof pickLedger>, strongholds: string[]}}
 */
export function buildParts({ builder, tables, race, saves, chassisKeys, held }) {
  const racial = (builder.race?.value ?? -1) >= 0 ? race : null;
  const { bought, values, casts } = categoryValues(builder, racial);
  const { itemsFrom, keysFrom, strongholdPower } = tables.budget ?? {};
  const open = openStrongholds(tables.strongholds, values);
  const chosen = tables.strongholds?.find((row) => row.key === builder.stronghold);
  const powers = powerSummary(builder, tables, strongholdPicks({ chosen, open, rule: strongholdPower, race: racial?.key ?? "", casts }));
  const keys = held && !held.hasKeys ? [...new Set(sharedChassis(values, tables, keysFrom).flatMap((key) => chassisKeys.get(key) ?? []))] : [];
  const awards = held ? grantedAwards(held.awards ?? [], builder) : null;
  return {
    update: {
      ...(itemsFrom === undefined ? {} : { magicItemsAs: [...new Set([saves, ...sharedChassis(values, tables, itemsFrom)])] }),
      ...(keys.length ? { keyAttributes: keys } : {}),
      ...(chosen ? { stronghold: { name: chosen.label, minimum: chosen.minimum, followers: chosen.followers } } : {}),
      ...(awards ? { awards } : {}),
    },
    issues: [
      ...limitIssues(racial, bought, chosen, open),
      ...ledgerIssues(powers, (builder.thievery?.skills ?? []).filter(Boolean).length),
    ],
    powers,
    strongholds: open.map((row) => row.key),
  };
}
