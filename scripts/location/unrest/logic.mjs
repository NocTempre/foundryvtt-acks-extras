// @ts-check
/**
 * What a place's unrest works out: who a noise may wake and on what, where a
 * woken group goes on the encounter table, what speaks for the party, and the
 * chance at dawn. Pure: figures come in, nothing is looked up or thrown.
 */
import { LAIR } from "./fields.mjs";

/** @typedef {import("./fields.mjs").Level} Level */
/** @typedef {import("./fields.mjs").Lair} Lair */
/** @typedef {import("./fields.mjs").Noise} Noise */
/** @typedef {import("./fields.mjs").Waking} Waking */
/** @typedef {import("./fields.mjs").Sleeper} Sleeper */
/** @typedef {{id: string, text: string, from: string, lair: string, minds: number, since: number | null, was?: number | null}} Group some who walk together: who, where from, the lair they left, how many of them can think, when they rose, and how many they were when first fought */
/** @typedef {{from: number, to: number, groups: Group[]}} Row one row of the encounter table */
/** @typedef {{lair: Lair, feet: number | null, needs: number | null, worked: {feet: number | null, needs: number | null}, far: boolean}} Heard a lair and what a noise does there; `far` past all hearing */

/** @param {Level | undefined} level */
const stepsOf = (level) => (level?.steps ?? []).flatMap(({ feet, needs }) => (feet === null || needs === null ? [] : [{ feet, needs }])).toSorted((a, b) => a.feet - b.feet);

/**
 * The farthest a loudness wakes anyone, in feet; 0 where it states no step.
 * @param {Level | undefined} level
 */
export const reachOf = (level) => stepsOf(level).at(-1)?.feet ?? 0;

/**
 * What a sleeper so far away wakes on, null past the last step.
 * @param {Level | undefined} level
 * @param {number | null} feet
 */
export const needsAt = (level, feet) => (feet === null ? null : stepsOf(level).find((step) => feet <= step.feet)?.needs ?? null);

/**
 * What the noise picked does at each lair, the nearest first and those with no distance last.
 * @param {Noise} noise
 * @param {Map<string, number>} measured the feet each lair stands off, Infinity past hearing, none where nothing measures it
 * @returns {Heard[]}
 */
export function heardAt({ levels, level: picked, lairs }, measured) {
  const level = levels.find(({ id }) => id === picked);
  const heard = lairs.map((lair) => {
    const off = measured.get(lair.id);
    const worked = off === undefined || off === Infinity ? null : off;
    const feet = lair.feet ?? worked;
    const known = needsAt(level, feet);
    const needs = lair.needs !== null && lair.needsFor === picked ? lair.needs : known;
    return { lair, feet, needs, worked: { feet: worked, needs: known }, far: needs === null && (feet === null ? off === Infinity : level !== undefined && reachOf(level) > 0) };
  });
  return heard.toSorted((a, b) => (a.feet ?? (a.far ? Infinity : Number.MAX_SAFE_INTEGER)) - (b.feet ?? (b.far ? Infinity : Number.MAX_SAFE_INTEGER)) || 0);
}

/**
 * The lairs a throw is made for: those asleep with a number to need, or the nearest of them alone.
 * @param {Heard[]} heard
 * @param {boolean} nearest
 */
export function thrownFor(heard, nearest) {
  const asleep = heard.filter(({ lair, needs }) => lair.state === LAIR.asleep && needs !== null);
  return nearest ? asleep.slice(0, 1) : asleep;
}

/**
 * How many a text names: the counts it prints in brackets, or one for each name.
 * @param {string} text
 */
function bodiesIn(text) {
  const counts = [...text.matchAll(/\((?<n>\d+)\)/gu)].map(({ groups }) => Number(groups?.["n"]));
  return counts.length ? counts.reduce((sum, n) => sum + n, 0) : text.split(",").filter((one) => one.trim()).length;
}

/** @param {Row} row */
const bodiesOf = ({ groups }) => groups.reduce((sum, { text }) => sum + bodiesIn(text), 0);

/**
 * The row a newcomer takes: the first empty one, else the one that holds the fewest.
 * @param {Row[]} rows
 * @returns {Row | null}
 */
export function rowForNew(rows) {
  const empty = rows.find(({ groups }) => !groups.length);
  return empty ?? rows.reduce((/** @type {Row | null} */ least, row) => (least && bodiesOf(least) <= bodiesOf(row) ? least : row), null);
}

/**
 * How many on the table can think.
 * @param {Row[]} rows
 */
export const mindsAwake = (rows) => rows.reduce((sum, { groups }) => sum + groups.reduce((n, { minds }) => n + minds, 0), 0);

/** @typedef {{n: number, unit: string, timed: boolean, after: boolean}} Stir one on a list of who stirs: the time thrown, and whether the time of the one above is added */
/** @typedef {{at: number, unit: string, later: boolean}} Stirred `later` for a time in another unit than the one above, told as what it adds */

/**
 * When each on a list stirs.
 * @param {Stir[]} list
 * @returns {Stirred[]}
 */
export function stirTimes(list) {
  let above = { at: 0, unit: "", later: false };
  return list.map(({ n, unit, timed, after }, i) => {
    const follows = after && i > 0;
    const parts = follows && timed && above.at > 0 && unit !== above.unit;
    above = { at: n + (follows && !parts ? above.at : 0), unit: follows && !timed ? above.unit : unit, later: parts || (follows && above.later) };
    return above;
  });
}

/**
 * The groups that lie down again when a dawn passes: the ones picked, else whichever of those who can think rose first.
 * @param {Row[]} rows
 * @param {Pick<Sleeper, "picked" | "rests">} sleeper
 * @returns {Group[]}
 */
export function restsNext(rows, { picked, rests }) {
  const groups = rows.flatMap((row) => row.groups);
  if (picked) return groups.filter(({ id }) => rests.includes(id));
  const thinking = groups.filter(({ minds, lair }) => minds > 0 && lair);
  const [first] = thinking.toSorted((a, b) => (a.since ?? 0) - (b.since ?? 0));
  return first ? [first] : [];
}

/**
 * The chance at dawn, in a hundred; null with no figure for each.
 * @param {Pick<Sleeper, "perMind" | "awake" | "chance">} sleeper
 * @param {number} counted how many the table says can think
 */
export function chanceAtDawn({ perMind, awake, chance }, counted) {
  if (chance !== null) return Math.min(100, chance);
  return perMind === null ? null : Math.min(100, perMind * (awake ?? counted));
}

/**
 * What the party's reasons come to. Bonuses stop at the cap, a penalty does not.
 * @param {Pick<Waking, "reasons" | "cap">} waking
 * @param {{picked: Set<string>, other: number, thinks: boolean}} said
 */
export function reasonsWorth({ reasons, cap }, { picked, other, thinks }) {
  const worth = reasons.filter(({ id, talk }) => picked.has(id) && (thinks || !talk)).reduce((sum, { bonus }) => sum + bonus, 0);
  const good = worth + Math.max(0, other);
  return Math.min(cap ?? good, good) + Math.min(0, other);
}

/**
 * What a total on a table does, null where nothing is stated for it.
 * @template {{at: number}} T
 * @param {T[]} results
 * @param {number} total
 */
export const outcomeOf = (results, total) => results.filter(({ at }) => at <= total).toSorted((a, b) => b.at - a.at)[0] ?? null;
