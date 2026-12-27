// @ts-check
/**
 * A fight in the wilds settled by one roll (JJ 281-286): how strong an
 * expedition is, how dangerous what it met is, how likely each result is, what
 * a platoon loses and what is won. Pure: every band, die and step is a row of
 * the imported `forays` tables, handed in; a figure not read moves nothing.
 */
import { LOST, columnOf, difficultyAt, figure } from "./foray-logic.mjs";

/** The results too poor for a platoon's casualties to come back from. */
const HARD = new Set([LOST, "dreadful", "unsatisfactory"]);

/** How well a party readied itself for what it met, and the figure that says what that is worth. */
export const PREPARED = Object.freeze({ well: "wellPrepared", poorly: "poorlyPrepared" });

const PERCENT = 100;

/** @typedef {import("./foray-logic.mjs").Tables} Tables */
/** @typedef {import("./foray-logic.mjs").Figures} Figures */
/** @typedef {import("./foray-logic.mjs").Outcome} Outcome */
/** @typedef {{uuid: string, name: string, level: number, rear: boolean, employer: string | null}} Hero `employer` is null for one who serves nobody. */
/** @typedef {{id: string, name: string, uuid: string, groupUuid: string, stackKey: string, br: number | null, level: number | null, men: number | null, whole: number | null, save: number | null}} Rated `whole` is how many stand in it at full strength. */
/** @typedef {{front: number | null, second: number | null, on: number | null, bonus: number | null, cleaves: number | null, disorder: number | null, morale: number | null}} Struck a hand's figures of its attack */
/** @typedef {Rated & {foeId: string, size: string, formation: string, speed: number | null, lieutenant: string, heroes: string[], standard: string, states: string[], ordered: boolean, strike: Struck}} Platoon `standard` is the token its bodies stand by, `states` the conditions it is in as a whole. */
/** @typedef {{id: string, uuid: string, stackKey: string, name: string, count: number, xp: number | null, shown: boolean}} Foe `xp` is each one's, `stackKey` the body of a group it is. */
/**
 * What a hand put over a worked figure; null where none did.
 * @typedef {{strength: number | null, level: number | null, xpTotal: number | null, base: number | null, challenge: number | null, army: number | null, weary: number | null, later: number | null, split: number | null, roles: number | null, prepared: number | null, modifier: number | null}} Hand
 */
/**
 * @typedef {object} Fight
 * @property {Foe[]} foes
 * @property {Platoon[]} units
 * @property {boolean} lair
 * @property {number} weary days of rest missed
 * @property {number} parts how many the encounter is split into
 * @property {number | null} missing key roles nobody fills, null where that is not counted
 * @property {string} prepared
 * @property {number} reasonSteps
 * @property {number} reasonAdd
 * @property {Hand} hand
 */
/** @typedef {{rear: boolean, several: boolean, situation: boolean, split: boolean, parts: boolean}} Options Which optional rules are on. */
/** @typedef {{key: string, worked: number, value: number, typed: boolean, held?: boolean}} Line `held` marks one the page lets count no further. */

/**
 * The level of creatures worth this much experience each (JJ 281), null where that or the table is not known.
 * @param {Tables["levels"]} levels
 * @param {number | null} xpEach
 */
export const monsterLevel = (levels, xpEach) => (xpEach === null ? null : levels.findLast((line) => line.monsterMin !== null && line.monsterMin <= xpEach)?.level ?? null);

/**
 * What the creatures met are worth together, null while one of them has no figure.
 * @param {readonly Foe[]} foes
 */
export const worthOf = (foes) => (foes.length === 0 || foes.some(({ xp }) => xp === null) ? null : foes.reduce((sum, { count, xp }) => sum + count * (xp ?? 0), 0));

/**
 * The ordinary creature of an encounter: the one most are of, the lesser of two as many.
 * @param {readonly Foe[]} foes
 */
const ordinaryOf = (foes) => foes.toSorted((a, b) => b.count - a.count || (a.xp ?? 0) - (b.xp ?? 0))[0] ?? null;

/**
 * An expedition's strength, null where the page's divisor was not read.
 * @param {readonly Hero[]} heroes
 * @param {Figures} figures
 */
function strengthOf(heroes, figures) {
  const by = figure(figures, "expeditionBy");
  const rear = figure(figures, "rearLevels");
  const levels = heroes.reduce((sum, hero) => sum + Math.max(0, hero.level - (hero.rear ? rear : 0)), 0);
  return by > 0 ? Math.floor(levels / by) : null;
}

/**
 * How dangerous an encounter is for its kind.
 * @param {Tables} tables
 * @param {number | null} level
 * @param {number | null} worth
 */
function challengeOf({ levels, quotients, figures }, level, worth) {
  const divisor = levels.find((line) => line.level === level)?.divisor;
  if (worth === null || !divisor) return null;
  const quotient = worth / divisor;
  const held = quotients.find((line) => quotient <= line.max);
  const by = figure(figures, "quotientBy");
  if (held) return held.step;
  return by > 0 ? 0 - Math.floor(quotient / by) * figure(figures, "quotientTimes") : null;
}

/**
 * What a platoon is worth as it stands: one under strength its part of its rating, rounded up to the imported step (JJ 284).
 * @param {Platoon} unit
 * @param {Figures} figures
 */
function ratingOf({ br, men, whole }, figures) {
  const full = men === null || !whole || men >= whole;
  const step = figure(figures, "unitRound");
  const share = full ? br ?? 0 : ((br ?? 0) * men) / whole;
  return !full && step > 0 ? Math.ceil(share / step) * step : share;
}

/**
 * The platoons an expedition's seasoned leaders can bring to bear, strongest first.
 * @param {readonly Platoon[]} units
 * @param {readonly Hero[]} heroes
 * @param {Figures} figures
 */
function unitsLed(units, heroes, figures) {
  const leaders = heroes.filter((hero) => hero.level >= figure(figures, "leaderLevel")).length;
  return units.map((unit) => ({ ...unit, worth: unit.men === 0 ? 0 : ratingOf(unit, figures) })).filter(({ worth }) => worth > 0).toSorted((a, b) => b.worth - a.worth).slice(0, leaders);
}

/**
 * What the platoons take off the danger: each one's worth falls for every level the creatures stand above it.
 * @param {ReturnType<typeof unitsLed>} units
 * @param {number} level the creatures'
 * @param {Figures} figures
 */
function armyAgainst(units, level, figures) {
  const by = figure(figures, "armyBy") || 1;
  return Math.round(units.reduce((sum, unit) => sum + unit.worth / by ** Math.max(0, level - (unit.level ?? figure(figures, "humanLevel"))), 0));
}

/**
 * The most parts an encounter may be split into, 1 where it may not be.
 * @param {number | null} challenge
 * @param {Figures} figures
 */
export function mostParts(challenge, figures) {
  const [from, least] = [figure(figures, "splitFrom"), figure(figures, "splitLeast")];
  return challenge === null || from <= 0 || least <= 0 || challenge > -from ? 1 : Math.floor(-challenge / least);
}

/** @type {(key: string, worked: number, typed: number | null) => Line} */
const line = (key, worked, typed) => ({ key, worked, value: typed ?? worked, typed: typed !== null });

/** @param {readonly Line[]} lines */
const sumOf = (lines) => lines.reduce((sum, { value }) => sum + value, 0);

/**
 * The steps that move the difficulty. A split encounter counts its hardest part, and then a step for each part.
 * @param {Tables} tables
 * @param {Fight} fight
 * @param {{level: number, danger: number, units: ReturnType<typeof unitsLed>, earlier: number, options: Options}} facing
 * @returns {Line[]}
 */
function stepLines({ figures }, { hand, weary, parts, reasonSteps }, { level, danger, units, earlier, options }) {
  const split = options.split ? parts : 1;
  const most = figures["armyMost"];
  const challenge = line("challenge", split > 1 && danger < 0 ? Math.floor(danger / split) : danger, hand.challenge);
  const army = armyAgainst(units, level, figures);
  const counts = typeof most === "number" ? Math.min(army, Math.max(0, most - challenge.value)) : army;
  return [
    challenge,
    { ...line("army", counts, hand.army), held: counts < army },
    line("weary", 0 - weary * figure(figures, "wearyPenalty"), hand.weary),
    ...(options.several ? [line("later", 0 - earlier * figure(figures, "laterPenalty"), hand.later)] : []),
    ...(options.split ? [line("split", split > 1 ? 0 - split * figure(figures, "splitPenalty") : 0, hand.split)] : []),
    ...(options.situation ? [line("reason", reasonSteps, null)] : []),
  ];
}

/**
 * What the situation adds to the roll itself.
 * @param {Tables} tables
 * @param {Fight} fight
 * @returns {Line[]}
 */
function addLines({ figures }, { hand, missing, prepared, reasonAdd }) {
  const ready = figure(figures, /** @type {Record<string, string>} */ (PREPARED)[prepared] ?? "");
  const roles = missing === 0 ? figure(figures, "rolesAll") : 0 - (missing ?? 0) * figure(figures, "roleMissing");
  return [line("roles", roles, hand.roles), line("prepared", prepared === "poorly" ? 0 - ready : ready, hand.prepared), line("reasonAdd", reasonAdd, null)];
}

/**
 * What a hand typed for a figure, or else the worked one.
 * @template T
 * @param {T | null} typed
 * @param {T} own
 * @returns {T}
 */
const typedOr = (typed, own) => typed ?? own;

/**
 * What a fight would be rolled on, every part named; `modifier` is null while a figure it needs is not known.
 * @param {Tables} tables
 * @param {Fight} fight
 * @param {{heroes: Hero[], earlier: number, options: Options}} going `earlier` is how many fights the expedition has had today
 */
export function workFight(tables, fight, { heroes: all, earlier, options }) {
  const { figures, steps, strengths, levels } = tables;
  const { hand } = fight;
  const heroes = all.map((hero) => ({ ...hero, rear: options.rear && hero.rear }));
  const strength = line("strength", strengthOf(heroes, figures) ?? 0, hand.strength);
  const unread = hand.strength === null && strengthOf(heroes, figures) === null;
  const workedLevel = monsterLevel(levels, ordinaryOf(fight.foes)?.xp ?? null);
  const level = typedOr(hand.level, workedLevel);
  const worth = typedOr(hand.xpTotal, worthOf(fight.foes));
  const danger = challengeOf(tables, level, worth);
  const units = unitsLed(fight.units, heroes, figures);
  const found = level === null || unread || heroes.length === 0 ? null : columnOf(strengths, level, strength.value);
  const column = hand.base ?? found;
  const moved = level === null ? [] : stepLines(tables, fight, { level, danger: danger ?? 0, units, earlier, options });
  const difficulty = column === null ? null : difficultyAt(steps, figures, column + sumOf(moved));
  const adds = options.situation ? addLines(tables, fight) : [];
  const worked = difficulty ? difficulty.modifier + sumOf(adds) : null;
  const known = danger !== null || hand.challenge !== null;
  return {
    strength, level, workedLevel, worth, danger, units, moved, adds, column, found, difficulty, worked,
    base: column === null ? null : difficultyAt(steps, figures, column),
    modifier: typedOr(hand.modifier, known ? worked : null),
    participants: heroes.length + units.length,
    most: options.split ? mostParts(danger, figures) : 1,
  };
}

/** A term of a throw: a number of dice of a size, or a plain number. */
const TERM = /(?<dieSign>[+-]?)(?<times>\d*)d(?<sides>\d+)|(?<plainSign>[+-]?)(?<plain>\d+)/gu;

/**
 * In how many of the ways a sum of dice can fall each total comes up, null for a formula that is no such sum.
 * @param {string} formula
 * @returns {{ways: number, totals: Map<number, number>} | null}
 */
export function chancesOf(formula) {
  const text = formula.replaceAll(/\s+/gu, "").toLowerCase();
  const terms = [...text.matchAll(TERM)];
  if (terms.length === 0 || terms.map(([said]) => said).join("") !== text) return null;
  let ways = 1;
  let totals = new Map([[0, 1]]);
  const add = (/** @type {number[]} */ faces) => {
    /** @type {Map<number, number>} */
    const next = new Map();
    for (const [total, count] of totals) for (const face of faces) next.set(total + face, (next.get(total + face) ?? 0) + count);
    totals = next;
    ways *= faces.length;
  };
  for (const { groups = {} } of terms) {
    const { dieSign, times, sides, plainSign, plain } = groups;
    if (sides === undefined) add([Number(plain) * (plainSign === "-" ? -1 : 1)]);
    else for (let die = 0; die < (times ? Number(times) : 1); die += 1) add(Array.from({ length: Number(sides) }, (_, at) => (at + 1) * (dieSign === "-" ? -1 : 1)));
  }
  return { ways, totals };
}

/**
 * In how many of the ways the dice can fall each result comes up; no ways where they cannot be counted.
 * @param {readonly Outcome[]} outcomes
 * @param {string} formula
 * @param {number | null} modifier
 * @returns {{ways: number, counts: Map<string, number>}}
 */
export function oddsOf(outcomes, formula, modifier) {
  const chances = modifier === null ? null : chancesOf(formula);
  if (!chances) return { ways: 0, counts: new Map() };
  const within = (/** @type {Outcome} */ { min, max }, /** @type {number} */ total) => total >= (min ?? -Infinity) && total <= (max ?? Infinity);
  return { ways: chances.ways, counts: new Map(outcomes.map((outcome) => [outcome.id, [...chances.totals].reduce((sum, [total, count]) => sum + (within(outcome, total + (modifier ?? 0)) ? count : 0), 0)])) };
}

/**
 * How many are wounded for what the die said: a large expedition loses more (JJ 284).
 * @param {number} thrown
 * @param {number} participants
 * @param {Figures} figures
 */
export function hurtFor(thrown, participants, figures) {
  const by = figure(figures, "scalingBy");
  return Math.min(participants, Math.max(0, Math.round(thrown * (by > 0 ? participants / by : 1))));
}

/**
 * Whether a platoon's casualties come back at all.
 * @param {string} outcome
 */
export const recovers = (outcome) => !HARD.has(outcome);

/**
 * What a platoon loses: those who fell, and how many of them stand again after a rest. Null while nobody said how many it holds.
 * @param {Platoon} unit
 * @param {string} outcome
 * @param {boolean} wounded a mortal wound, or else the wear of the fight
 * @param {Figures} figures
 * @param {number} [felled] how many fell in a fight that was played out
 */
export function lossOf({ men }, outcome, wounded, figures, felled) {
  if (men === null) return { fell: null, back: null };
  const worked = outcome === LOST ? men : Math.ceil((men * figure(figures, wounded ? "unitLoss" : "attrition")) / PERCENT);
  const fell = Math.min(men, felled ?? worked);
  return { fell, back: recovers(outcome) ? Math.floor((fell * figure(figures, "unitRecovers")) / PERCENT) : 0 };
}

/**
 * What a result wins: the creatures' experience, and a lair's treasure by the result's share with its throws for magic.
 * @param {Tables} tables
 * @param {{outcome: Outcome, worth: number, level: number | null, lair: boolean, coin?: number | null}} won `coin` is a hand's
 */
export function spoilsOf({ levels, figures }, { outcome, worth, level, lair, coin = null }) {
  const row = levels.find((entry) => entry.level === level);
  const lost = outcome.id === LOST;
  const share = lost ? 0 : outcome.share ?? 0;
  const gp = coin ?? (lair ? Math.round((worth * figure(figures, "lairTimes") * share) / PERCENT) : 0);
  return { xp: lost ? 0 : worth, gp, letter: row?.letter ?? "", rolls: row?.magicGp ? Math.floor(gp / row.magicGp) : 0, magicGp: row?.magicGp ?? null };
}

/**
 * What each trooper of a platoon learns, a part of a point dropped; null where it cannot be told.
 * @param {number | null} level the creatures'
 * @param {number} strength the expedition's
 * @param {Figures} figures
 */
export const trooperXp = (level, strength, figures) => (level === null || strength <= 0 || figure(figures, "troopXp") <= 0 ? null : Math.floor((figure(figures, "troopXp") * level) / strength));

/**
 * The shares of an expedition of hirelings alone: each takes a full share, and so does each employer who stayed away (JJ 285). Null where anyone else went.
 * @param {readonly Hero[]} heroes
 */
export function fullShares(heroes) {
  if (heroes.length === 0 || heroes.some(({ employer }) => employer === null)) return null;
  const employers = [...new Set(heroes.map(({ employer }) => employer ?? ""))];
  return { employers, shares: heroes.length + employers.length };
}
