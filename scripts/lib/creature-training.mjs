// @ts-check
/**
 * Taming a creature and teaching it (MM pp. 354-357): who may do it, how long
 * each step takes, how much a creature can learn, and what a race's way with
 * its kind changes. Pure: the creature's and the trainer's facts and the
 * `creatures` document's tables are passed in.
 */
import { roleKey } from "./animal-training.mjs";

/** The kinds of creature a trainer learns to handle, the plainest first. */
export const TRAINER_KINDS = Object.freeze(/** @type {const} */ (["domestic", "wild", "dire", "monstrous"]));
/** How a race stands with a creature. */
export const BONDS = Object.freeze(/** @type {const} */ (["plain", "bond", "estranged"]));
/** Types no trainer can teach. */
const UNTEACHABLE = Object.freeze(["construct", "incarnation", "ooze", "undead"]);
/** Types that are tamed before they are taught; the rest come to it of their own will. */
const WILD_TYPES = Object.freeze(["animal", "vermin", "monstrosity"]);
/** The roles' places in the page's list. */
const PLACES = Object.freeze({ guard: 2, mount: 5, warMount: 6 });
const [GUARD, MOUNT, WAR_MOUNT] = [roleKey(PLACES.guard), roleKey(PLACES.mount), roleKey(PLACES.warMount)];
/** The roles that carry a rider. */
export const RIDDEN = Object.freeze([MOUNT, WAR_MOUNT]);
/** The roles whose training heartens a creature and teaches it to wear barding, and which a bond makes light. */
const FIGHTING = Object.freeze([GUARD, WAR_MOUNT]);
const YOUNG = Object.freeze(["baby", "juvenile"]);

/** @typedef {typeof TRAINER_KINDS[number]} TrainerKind */
/** @typedef {typeof BONDS[number]} Bond */
/** @typedef {{id: string, tricks: number|null, able: number|null, unable: number|null}} RoleRow */
/** @typedef {{id: string, race: string, bond: string, estranged: string}} RaceRow */
/** @typedef {{domesticTame?: number, domesticTrick?: number, wildTame?: number, wildTrick?: number, laterShare?: number, trickDice?: string, rankDomestic?: number, rankWild?: number, rankDire?: number, rankMonstrous?: number, atOnce?: number, aloneTricks?: number, handOne?: number, spirit?: number, spiritMost?: number, meetBonus?: number, approachBonus?: number, meetTarget?: number, bondTricks?: number, estrangedTimes?: number, estrangedSpirit?: number}} TrainingRules */
/** @typedef {{types: string[], sapient: boolean, untrainable: boolean, flies: boolean, age: string}} Pupil */
/** @typedef {{rank: number, friend: boolean, others: number, othersAlone: boolean}} Trainer Its ranks, whether it speaks to beasts as a friend, and the creatures it is teaching now, one of them on its own. */
/** @typedef {{tame: boolean, limit: number|null, learned: number}} Progress How much it can learn and has learned, in tricks. */
/** @typedef {{goal: string, tricks: number, alone: boolean, charmed: boolean, bond: Bond, kind: TrainerKind}} Lesson `goal` is `tame`, a role's key or a trick's; `charmed` a creature that learns as a young one does. */

/** A row's figure for a role. */
const roleRow = (/** @type {RoleRow[]} */ rows, /** @type {string} */ role) => rows.find(({ id }) => id === role) ?? null;

/**
 * How many tricks a role counts as: the page's, or its lighter figure where the trainer's race has a bond with the creature.
 * @param {RoleRow[]} rows
 * @param {string} role
 * @param {Bond} bond
 * @param {TrainingRules} rules
 * @returns {number|null}
 */
export const roleTricks = (rows, role, bond, { bondTricks }) => (bond === "bond" && FIGHTING.includes(role) && bondTricks ? bondTricks : roleRow(rows, role)?.tricks ?? null);

/** The rank a trainer needs for a kind of creature. */
export const rankFor = (/** @type {TrainerKind} */ kind, /** @type {TrainingRules} */ { rankDomestic, rankWild, rankDire, rankMonstrous }) => ({ domestic: rankDomestic, wild: rankWild, dire: rankDire, monstrous: rankMonstrous })[kind] ?? null;

/** The kind a trainer meets a creature as, where the Judge has not said. */
export const kindGuess = (/** @type {readonly string[]} */ types) => (types.some((type) => type === "monstrosity" || type === "vermin") ? "monstrous" : "wild");

/** Whether a creature must be tamed before it can be taught. */
export const needsTaming = (/** @type {Pupil} */ { types, sapient }) => !sapient && types.some((type) => WILD_TYPES.includes(type));

/**
 * The months a lesson takes: a taming one period, a first trick one, each
 * later trick the page's share of one; longer for a grown creature, and for a
 * trainer whose race the creature's kind does not suffer.
 * @param {{period: number|null, age: string, learned: number}} pupil
 * @param {Lesson} lesson
 * @param {TrainingRules} rules
 * @returns {number|null} null with no period or a figure not read
 */
export function lessonMonths({ period, age, learned }, { goal, tricks, charmed, bond, kind }, rules) {
  if (period === null) return null;
  const young = charmed || YOUNG.includes(age);
  const [tame, trick] = kind === "domestic" ? [rules.domesticTame, rules.domesticTrick] : [rules.wildTame, rules.wildTrick];
  const later = rules.laterShare ?? Number.NaN;
  const lessons = learned > 0 ? tricks * later : 1 + (tricks - 1) * later;
  const [periods, grown] = goal === "tame" ? [1, tame] : [lessons, trick];
  const slower = young ? 1 : grown ?? Number.NaN;
  const months = period * periods * slower * (bond === "estranged" ? rules.estrangedTimes ?? Number.NaN : 1);
  return Number.isFinite(months) ? months : null;
}

/** What a trainer's own state bars: no trainer, too few ranks, or too many pupils. */
function trainerBars(/** @type {Trainer|null} */ trainer, /** @type {Lesson} */ { alone, kind }, /** @type {TrainingRules} */ rules) {
  if (trainer === null) return ["noTrainer"];
  const { rank, friend, others, othersAlone } = trainer;
  const busy = othersAlone || (alone && others > 0) || others >= (rules.atOnce ?? Number.POSITIVE_INFINITY);
  return [...(!friend && rank < (rankFor(kind, rules) ?? 0) ? ["rank"] : []), ...(busy ? ["busy"] : [])];
}

/**
 * What stands in the way of a lesson, by name, the gravest first; none where nothing does.
 * @param {Pupil} pupil
 * @param {Trainer|null} trainer
 * @param {Progress} progress
 * @param {Lesson} lesson
 * @param {TrainingRules} rules
 * @returns {string[]}
 */
export function lessonBars(pupil, trainer, { tame, limit, learned }, lesson, rules) {
  const { goal, tricks, alone } = lesson;
  const taming = goal === "tame";
  const young = YOUNG.includes(pupil.age);
  const rides = RIDDEN.includes(goal);
  const willing = !needsTaming(pupil);
  const most = limit === null ? null : limit + (alone ? rules.aloneTricks ?? 0 : 0);
  /** @type {[string, boolean][]} */
  const bars = [
    ["never", pupil.untrainable || pupil.types.some((type) => UNTEACHABLE.includes(type))],
    ["willing", willing && (taming || !rides)],
    ["alreadyTame", taming && tame],
    ["wild", !taming && !willing && !tame],
    ["unfledged", rides && pupil.flies && young],
    ["full", !taming && most !== null && learned + tricks > most],
    ["flierAlone", pupil.flies && !young && !alone],
  ];
  return [...bars.filter(([, stands]) => stands).map(([name]) => name), ...trainerBars(trainer, lesson, rules)];
}

/**
 * A creature's morale once a role has heartened it.
 * @param {number} morale
 * @param {string} role
 * @param {boolean} sapient
 * @param {TrainingRules} rules
 */
export function heartened(morale, role, sapient, { spirit = 0, spiritMost = 0 }) {
  const gains = FIGHTING.includes(role) && !(sapient && role === WAR_MOUNT);
  return gains ? Math.max(morale, Math.min(spiritMost, morale + spirit)) : morale;
}

/** Whether a role teaches a creature to wear barding. */
export const wearsBarding = (/** @type {string} */ role) => FIGHTING.includes(role);

/**
 * How many creatures of a role a handler controls at once, null for no most stated.
 * @param {RoleRow[]} rows
 * @param {string} role
 * @param {boolean} able
 * @param {TrainingRules} rules
 * @returns {number|null}
 */
export function controlled(rows, role, able, { handOne }) {
  const row = roleRow(rows, role === WAR_MOUNT ? MOUNT : role);
  if (able) return row?.able ?? null;
  return row?.unable ?? handOne ?? null;
}

const wordsOf = (/** @type {string} */ text) => text.toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean);
/** The most letters a plural or an adjective adds to a word. */
const ENDING = 3;
/** Whether two words name one thing, one of them in the plural or as a kind's adjective. */
const alike = (/** @type {string} */ a, /** @type {string} */ b) => {
  const [short = "", long = ""] = [a, b].toSorted((x, y) => x.length - y.length);
  const stem = short.replace(/f$/u, "");
  return a === b || (stem.length > 2 && long.startsWith(stem) && long.length - stem.length <= ENDING);
};
const names = (/** @type {string} */ asked, /** @type {string} */ said) => {
  const words = wordsOf(asked);
  return words.length > 0 && words.every((word) => wordsOf(said).some((one) => alike(word, one)));
};

/** The page's row for a trainer's race, or null. */
export const raceRow = (/** @type {RaceRow[]} */ rows, /** @type {string} */ race) => rows.find((row) => names(row.race, race)) ?? null;

/**
 * How a race stands with a creature, by the names the page lists for it.
 * @param {RaceRow|null} row
 * @param {string} creature
 * @returns {Bond}
 */
export function bondWith(row, creature) {
  const lists = (/** @type {string} */ listed) => listed.split(/,(?![^(]*\))/u).some((one) => names(one.split("(", 1)[0] ?? "", creature));
  if (row === null) return "plain";
  if (lists(row.bond)) return "bond";
  return lists(row.estranged) ? "estranged" : "plain";
}
