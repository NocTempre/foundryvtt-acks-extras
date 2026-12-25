// @ts-check
/**
 * What a monster's attributes, the Hit Dice it gained and its age do to its
 * figures (MM pp. 349-353). Pure: a creature as its entry prints it goes in
 * beside its age, scores and dice gained, and the changed figures come out,
 * each with what moved it. The three always start from the printed creature,
 * so a press may be repeated and an age taken back. The `creatures` document's
 * tables are passed in.
 */
import { formulaAverage, formulaBounds } from "./dice-bounds.mjs";

/** The registered document the figures arrive in. */
export const CREATURES_DOC = "creatures";
/** The ages that change a creature, in the page's order; a grown one is as its entry prints it. */
export const GROWN_AGES = Object.freeze(["baby", "juvenile", "adolescent", "middleAged", "old", "ancient"]);
/** The sizes the page gives a most Hit Dice for, in its order; a small creature goes by the first. */
export const GROWTH_SIZES = Object.freeze(["man", "large", "huge", "gigantic", "colossal"]);
/** Every size, the smallest first. */
const SIZE_ORDER = Object.freeze(["small", ...GROWTH_SIZES]);
/** The ages past which a creature has learned one thing more. */
const WISE_AGES = Object.freeze(["middleAged", "old", "ancient"]);
/** Types whose Hit Dice have no most. */
const BOUNDLESS = Object.freeze(["enchanted", "undead"]);
/** The scores aging lowers when a creature is aged by its attributes. */
const AGED_SCORES = Object.freeze(["str", "dex", "con"]);

/** @typedef {{id: string, maximum: number|null}} SizeRow */
/** @typedef {{id: string, ac: number|null, speed: number|null, hdPct: number|null, loadPct: number|null, damagePct: number|null, score: number|null, smaller: number, dice: string[]}} AgeRow */
/** @typedef {{id: string, average: number}} AttackRow */
/** @typedef {{loadPart?: number, humanoidLoadPart?: number, tricks?: number, trickLeast?: number, trickMost?: number, speechFrom?: number, speedFeet?: number, speedPer?: number, combatShare?: number, miles?: number, startClass?: number, startGeneral?: number, agelessYears?: number[], xp?: number, xpEach?: number, xpTimes?: number, roundOver?: number, roundTo?: number, sapientBeyond?: number, beyondHp?: number, throwPer?: number, acEvery?: number, acTimes?: number, damage?: number, tricksEach?: number, youngXp?: number, youngXpEach?: number, hpPerDie?: number, hpToDie?: number, ageSpeedPer?: number, perHitPoint?: number, speedStep?: number, leastHd?: number|null, leastHp?: number, leastMorale?: number}} CreatureRules */
/** @typedef {{growthSizes: SizeRow[], growthAges: AgeRow[], ageAttacks: AttackRow[], creatureRules: CreatureRules}} GrowthTables */
/** @typedef {{count: number, bonus: number}} Rating */
/** @typedef {{type: string, combat: number|null, run: number|null, expedition: number|null}} Speed */
/** @typedef {{id: string, name: string, formula: string}} Attack */
/** @typedef {{rating: Rating, hp: number, throw: number|null, ac: number|null, morale: number|null, normal: number|null, capacity: number|null, saveLevel: number|null, size: string, noncombatant: boolean, scores: Record<string, number|null>, speeds: Speed[], attacks: Attack[]}} Figures What a press may change. */
/** @typedef {{types: string[], mindless: boolean, sapient: boolean, humanoid: boolean}} Kind What a creature is, which no press changes. */
/** @typedef {{age: string, byScores: boolean, gained: number[], scores: Record<string, number|null>}} Growth Its age, whether age takes from its scores, the hit points each Hit Die gained brought, and its scores as a grown creature. */
/** @typedef {{modifierOf: (score: number) => number|null, throwAt: (rating: Rating) => number|null, diceDown?: boolean}} Readers `diceDown` rounds an aged creature's Hit Dice down (`errata.mjs`). */
/** @typedef {"scores" | "gained" | "age"} Cause */
/** @typedef {Figures & {conHp: number, beyond: number, causes: Partial<Record<string, Cause[]>>, weak: boolean, grounded: boolean}} Grown `conHp` is what Constitution adds to the roll formula, `beyond` how many of the Hit Dice bring fixed hit points, `weak` a creature too small to fight, `grounded` one that cannot fly yet. */

const sign = (/** @type {number} */ value) => (value < 0 ? -1 : 1);
/** A figure to the nearest whole, a half going up for a loss and down for a gain. */
const nearestLoad = (/** @type {number} */ value) => (Math.abs(value % 1) === 1 / 2 ? sign(value) * Math.floor(Math.abs(value)) : Math.round(value));
/** A figure to the nearest whole, a half going to the even one. */
const nearestEven = (/** @type {number} */ value) => (Math.abs(value % 1) === 1 / 2 ? 2 * Math.round(value / 2) : Math.round(value));
/** A figure to the nearest multiple of a step; one that stands midway is left where it is. */
const nearestStep = (/** @type {number} */ value, /** @type {number} */ step) => (step > 0 && Math.abs(value % step) !== step / 2 ? Math.round(value / step) * step : value);

/** How far short of a whole step a share may fall and still count as it, against the error of binary fractions. */
const HAIR = 1e-6;

/** The parts of a whole a percentage prints short. */
const THIRDS = 3;

/**
 * A printed percentage as the share it stands for: one cut short of a third or two thirds is that fraction.
 * @param {number} percent
 * @returns {number}
 */
function shareOf(percent) {
  const thirds = Math.ceil((percent * THIRDS) / 100);
  return Math.floor((thirds * 100) / THIRDS) === percent ? thirds / THIRDS : percent / 100;
}

/**
 * A rating with each hit point of its bonus counted as a part of a die, and back.
 * @param {number} dice
 * @param {number} part
 * @param {boolean} [down] drop what is left over instead of going to the nearest part
 * @returns {Rating}
 */
function ratingOf(dice, part, down = false) {
  const points = down ? Math.floor(dice / part + HAIR) : Math.round(dice / part);
  const whole = Math.round(1 / part);
  if (points < whole - 1) return { count: points * part, bonus: 0 };
  const count = Math.floor(points / whole);
  const over = points - count * whole;
  return over === whole - 1 ? { count: count + 1, bonus: -1 } : { count, bonus: over };
}

/**
 * The most Hit Dice a creature may reach and where its last dice stop bringing
 * a full die of hit points; both are infinite for a type with no most, and
 * null with no figure for its size.
 * @param {Kind} kind
 * @param {string} size
 * @param {GrowthTables} tables
 * @returns {{full: number, most: number}|null}
 */
export function diceLimits({ types, sapient }, size, { growthSizes, creatureRules }) {
  if (types.some((type) => BOUNDLESS.includes(type))) return { full: Number.POSITIVE_INFINITY, most: Number.POSITIVE_INFINITY };
  const full = growthSizes.find(({ id }) => id === (size === "small" ? GROWTH_SIZES[0] : size))?.maximum ?? null;
  return full === null ? null : { full, most: full + (sapient ? creatureRules.sapientBeyond ?? 0 : 0) };
}

/** Experience as the page rounds it. */
const rounded = (/** @type {number} */ xp, /** @type {CreatureRules} */ { roundOver, roundTo }) => (roundOver && roundTo && xp > roundOver ? Math.round(xp / roundTo) * roundTo : xp);

/**
 * The experience a creature must have earned to gain its next Hit Die, or,
 * for one that does not fight, to become one that does. Null with no figures.
 * @param {{rating: Rating, noncombatant: boolean}} creature
 * @param {number} asterisks
 * @param {CreatureRules} rules
 * @returns {number|null}
 */
export function nextDieXp({ rating, noncombatant }, asterisks, rules) {
  const { xp, xpEach, xpTimes, youngXp, youngXpEach } = rules;
  const [first, each, abilities] = noncombatant ? [youngXp, youngXpEach, asterisks + Math.max(0, rating.bonus)] : [xp, xpEach, asterisks];
  if (!first || !each || !xpTimes) return null;
  return rounded((first + each * abilities) * xpTimes ** (Math.max(1, Math.ceil(rating.count)) - 1), rules);
}

/**
 * The rating and hit points a creature has once it learns to fight: hit points
 * for each full die, every few of them another die.
 * @param {Pick<Figures, "rating"|"hp">} creature
 * @param {CreatureRules} rules
 * @returns {{rating: Rating, hp: number}|null}
 */
export function asCombatant({ rating, hp }, { hpPerDie, hpToDie }) {
  if (!hpPerDie || !hpToDie) return null;
  const more = Math.floor(rating.count) * hpPerDie;
  const bonus = rating.bonus + more;
  const dice = Math.max(0, Math.floor(bonus / hpToDie));
  return { rating: { count: rating.count + dice, bonus: bonus - dice * hpToDie }, hp: hp + more };
}

/**
 * How many proficiencies a sapient creature knows beside its own kind's, null
 * for any other creature or with no figures.
 * @param {{kind: Kind, age: string, gained: number, intelligence: number}} creature its Intelligence modifier among them
 * @param {(level: number) => {class: number, general: number}} byLevel what a fighter has learned past its first level
 * @param {CreatureRules} rules
 * @returns {{class: number, general: number}|null}
 */
export function proficienciesOf({ kind, age: reached, gained, intelligence }, byLevel, { startClass, startGeneral }) {
  if (!kind.sapient || startClass === undefined || startGeneral === undefined) return null;
  const learned = byLevel(1 + gained);
  return { class: startClass + learned.class, general: startGeneral + learned.general + Math.max(0, intelligence) + WISE_AGES.indexOf(reached) + 1 };
}

/**
 * How many tricks a creature short of sapience can learn, the modifier its
 * entry prints among them; null for a mindless or a sapient one.
 * @param {{kind: Kind, gained: number, intelligence: number, trainability: number}} creature
 * @param {CreatureRules} rules
 * @returns {number|null}
 */
export function tricksOf({ kind, gained, intelligence, trainability }, { tricks, trickLeast = 0, tricksEach = 0 }) {
  if (kind.sapient || kind.mindless || tricks === undefined) return null;
  return Math.max(trickLeast, tricks + intelligence) + trainability + gained * tricksEach;
}

/** What each stage of the work reads and writes: the figures so far, and the names of what moved them. */
class Work {
  /** @param {Figures} base */
  constructor(base) {
    this.now = structuredClone(base);
    /** @type {Partial<Record<string, Cause[]>>} */
    this.causes = {};
  }

  /**
   * Set a figure, naming what moved it where it did move.
   * @template {keyof Figures} K
   * @param {K} key
   * @param {Figures[K]} value
   * @param {Cause} cause
   */
  set(key, value, cause) {
    if (JSON.stringify(this.now[key]) === JSON.stringify(value)) return;
    this.now[key] = value;
    const causes = this.causes[key] ?? [];
    this.causes[key] = causes.includes(cause) ? causes : [...causes, cause];
  }

  /**
   * Move a figure the sheet states; a blank one stays blank.
   * @param {"hp"|"throw"|"ac"|"morale"|"normal"|"capacity"|"saveLevel"} key
   * @param {number} by
   * @param {Cause} cause
   */
  add(key, by, cause) {
    const at = this.now[key];
    if (at !== null && by !== 0) this.set(key, at + by, cause);
  }
}

/** The attack that deals the most, or undefined with none that states its dice. */
const strongest = (/** @type {Attack[]} */ attacks) => attacks.map((attack) => ({ attack, average: formulaAverage(attack.formula) })).filter(({ average }) => average !== null).toSorted((a, b) => Number(b.average) - Number(a.average))[0]?.attack;

/** What the Hit Dice gained bring. */
function gain(/** @type {Work} */ work, /** @type {number[]} */ gained, /** @type {CreatureRules} */ { throwPer = 0, acEvery, acTimes = 1, damage = 0 }) {
  const dice = gained.length;
  if (dice === 0) return;
  const { rating, ac, attacks } = work.now;
  work.set("rating", { ...rating, count: rating.count + dice }, "gained");
  work.add("hp", gained.reduce((sum, hp) => sum + hp, 0), "gained");
  work.add("throw", -dice * throwPer, "gained");
  work.add("saveLevel", dice, "gained");
  if (ac !== null && acEvery) work.set("ac", Math.max(ac, Math.min(ac + Math.floor(dice / acEvery), Math.max(Math.floor(rating.count), Math.floor(ac * acTimes)))), "gained");
  const best = strongest(attacks);
  if (best) work.set("attacks", attacks.map((attack) => (attack === best ? { ...attack, formula: `${attack.formula} + ${dice * damage}` } : attack)), "gained");
}

/** A speed moved by so many feet to the hour's measure, its combat figure by the page's share of that. */
function movedSpeed(/** @type {Speed} */ speed, /** @type {number} */ feet, /** @type {number} */ share, step = 0) {
  if (speed.run === null) return speed;
  const run = Math.max(0, nearestStep(speed.run + feet, step));
  return { ...speed, run, combat: speed.combat === null ? null : Math.max(0, Math.round(speed.combat + (run - speed.run) * share)) };
}

/**
 * What a creature's scores bring, as the page counts each modifier.
 * @param {Work} work
 * @param {Kind} kind
 * @param {{scores: Record<string, number|null>, modifierOf: Readers["modifierOf"], beyond: number}} read
 * @param {CreatureRules} rules
 * @returns {number} the hit points Constitution brings
 */
function score(work, kind, { scores, modifierOf, beyond }, rules) {
  const mod = (/** @type {string} */ key) => (scores[key] ? modifierOf(scores[key]) ?? 0 : 0);
  const [str, dex, con, cha] = [mod("str"), mod("dex"), mod("con"), kind.mindless ? 0 : mod("cha")];
  const { normal, speeds, rating, hp } = work.now;
  work.add("ac", dex, "scores");
  work.add("morale", cha, "scores");
  const part = kind.humanoid ? rules.humanoidLoadPart : rules.loadPart;
  if (normal !== null && part) work.add("capacity", nearestLoad((str * normal) / part), "scores");
  const { speedFeet = 0, speedPer, combatShare = 0, miles = 0 } = rules;
  if (!kind.humanoid && speedPer) {
    const far = Math.min(dex, con);
    work.set("speeds", speeds.map((speed) => {
      const pace = (speed.run ?? 0) / speedPer;
      return { ...movedSpeed(speed, speedFeet * dex * pace, combatShare), expedition: speed.expedition === null ? null : Math.max(0, speed.expedition + far * miles * pace) };
    }), "scores");
  }
  const dice = Math.max(1, Math.floor(rating.count) - beyond);
  const conHp = con * dice;
  work.set("hp", Math.max(1, Math.floor(rating.count), hp + conHp), "scores");
  return conHp;
}

/** What an attack deals at an age: the dice of the column its average stands nearest, none for one too weak. */
function agedFormula(/** @type {string} */ formula, /** @type {string[]} */ dice, /** @type {AttackRow[]} */ attacks) {
  const average = formulaAverage(formula);
  if (average === null || attacks.length === 0 || formulaBounds(formula)?.max === 0) return formula;
  const nearest = attacks.map((column, i) => ({ i, off: Math.abs(column.average - average) })).toSorted((a, b) => a.off - b.off || a.i - b.i)[0]?.i ?? 0;
  const aged = dice[nearest] ?? "";
  return aged === "" ? "0" : aged;
}

/**
 * What an age takes, but for what it takes through the scores.
 * @param {Work} work
 * @param {{row: AgeRow, byScores: boolean, throwAt: Readers["throwAt"], diceDown: boolean}} read
 * @param {Kind} kind
 * @param {GrowthTables} tables
 */
function age(work, { row, byScores, throwAt, diceDown }, kind, { ageAttacks, creatureRules: rules }) {
  const { normal, capacity, size, speeds, attacks, rating, hp, throw: thrown } = work.now;
  work.set("size", SIZE_ORDER[Math.max(0, SIZE_ORDER.indexOf(size) - row.smaller)] ?? size, "age");
  const share = (row.loadPct ?? 100) / 100;
  if (normal !== null) work.set("normal", nearestEven(normal * share), "age");
  if (capacity !== null) work.set("capacity", nearestEven(capacity * share), "age");
  const grounded = row.smaller > 0 && speeds.some(({ type, run }) => type === "fly" && run);
  if (grounded) work.set("speeds", speeds.map((speed) => (speed.type === "fly" ? { ...speed, combat: 0, run: 0, expedition: 0 } : speed)), "age");
  if (byScores) return { grounded };
  work.add("ac", row.ac ?? 0, "age");
  const { ageSpeedPer, combatShare = 0, speedStep = 0, perHitPoint } = rules;
  if (!kind.humanoid && ageSpeedPer) work.set("speeds", work.now.speeds.map((speed) => movedSpeed(speed, ((row.speed ?? 0) * (speed.run ?? 0)) / ageSpeedPer, combatShare, speedStep)), "age");
  work.set("attacks", attacks.map((attack) => ({ ...attack, formula: agedFormula(attack.formula, row.dice, ageAttacks) })), "age");
  if (!perHitPoint) return { grounded };
  const dice = rating.count + rating.bonus * perHitPoint;
  const percent = row.hdPct ?? 100;
  const left = dice * (diceDown ? shareOf(percent) : percent / 100);
  work.set("rating", ratingOf(left, perHitPoint, diceDown), "age");
  work.set("hp", Math.max(1, Math.round((hp * left) / dice)), "age");
  const [before, after] = [throwAt(rating), throwAt(work.now.rating)];
  if (thrown !== null && before !== null && after !== null) work.set("throw", thrown + after - before, "age");
  return { grounded };
}

/**
 * A creature's figures at its age, with its scores and the Hit Dice it gained.
 * @param {Figures} base the creature as its entry prints it
 * @param {Kind} kind
 * @param {Growth} growth
 * @param {GrowthTables} tables
 * @param {Readers} readers
 * @returns {Grown}
 */
export function grow(base, kind, growth, tables, { modifierOf, throwAt, diceDown = false }) {
  const rules = tables.creatureRules;
  const row = tables.growthAges.find(({ id }) => id === growth.age) ?? null;
  const work = new Work(base);
  gain(work, growth.gained, rules);
  const byScores = growth.byScores && row !== null;
  const scores = { ...growth.scores };
  if (byScores) for (const key of AGED_SCORES) if (scores[key]) scores[key] = Math.max(1, scores[key] + (row.score ?? 0));
  work.set("scores", scores, byScores ? "age" : "scores");
  const limit = diceLimits(kind, base.size, tables);
  const beyond = Math.min(growth.gained.length, Math.max(0, work.now.rating.count - (limit?.full ?? Number.POSITIVE_INFINITY)));
  const conHp = score(work, kind, { scores, modifierOf, beyond }, rules);
  const grownDice = work.now.rating.count;
  const { grounded } = row ? age(work, { row, byScores, throwAt, diceDown }, kind, tables) : { grounded: false };
  const { rating } = work.now;
  const weak = rules.leastHd ? rating.count + rating.bonus * (rules.perHitPoint ?? 0) < rules.leastHd : false;
  if (weak) {
    work.set("hp", rules.leastHp ?? 1, "age");
    work.set("morale", rules.leastMorale ?? null, "age");
    work.set("noncombatant", true, "age");
  }
  return { ...work.now, conHp: Math.trunc((conHp * rating.count) / grownDice), beyond: rating.count === grownDice ? beyond : 0, causes: work.causes, weak, grounded };
}
