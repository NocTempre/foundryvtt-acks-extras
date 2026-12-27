// @ts-check
/* global game */
/**
 * The daily study or prayer each of a caster's lists asks for (RR p. 181), marked by hand on its
 * tab. Each list keeps the days it was missed. More missed days than the page allows put the
 * condition on the caster that makes casts from that list throw for failure, and the next
 * day marked done lifts it. Both figures are the imported ones, kept on the marks as they are
 * pressed; with none, the marks stand and no condition is set. A day with no mark counts as done.
 * A condition the Judge set for another reason is left alone.
 */
import { automationOn } from "../lib/automations.mjs";
import { CONDITIONS, CONDITIONS_DOC, CONDITIONS_TABLE, conditionValues, ensureConditionTables } from "../lib/conditions.mjs";
import { inHand } from "../lib/tables.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { dayOfWorldTime } from "../lib/world-time.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { classForActor } from "../classes/registry.mjs";
import { choosesRepertoire, failKindOf } from "./cast-capacity.mjs";
import { INHERITED } from "./held-lists.mjs";
import { castMagicKind } from "./spell-logic.mjs";

const STUDY_PREFIX = `${LANG_PREFIX}.study`;
const loc = makeLoc(STUDY_PREFIX);

/** The key under `flags["acks-extras"]` on a caster, by list key. */
export const FLAG_STUDY = "dailyStudy";

/** @typedef {{missed?: number[], done?: number | null, waived?: boolean, imposed?: boolean, allowed?: number | null, within?: number | null}} Study What one list keeps: the days missed, the last day marked done, whether none is asked, whether its condition was set from here, and how many days may be missed in how many. */
/** @typedef {{key: string, label?: string, kind?: string, repertoire?: string}} CastingList */
/** @typedef {{flags?: Record<string, Record<string, unknown> | undefined>, update: (data: object) => Promise<unknown>, statuses: Set<string>, toggleStatusEffect: (id: string, options: {active: boolean}) => Promise<unknown>}} Caster */

/**
 * The days missed within the days that count, up to today; since the last day marked done where their number is not known.
 * @param {Study} study
 * @param {number} today
 * @returns {number[]}
 */
export const missedLately = ({ missed = [], done, within }, today) => missed.filter((day) => day <= today && day > (typeof within === "number" ? today - within : (done ?? -Infinity)));

/**
 * Whether the requirement stands unmet: missed on more days than are allowed, and not met since.
 * @param {Study} study
 * @param {number} today
 * @returns {boolean}
 */
export function studyUnmet(study, today) {
  if (study.waived || typeof study.allowed !== "number" || typeof study.within !== "number") return false;
  const days = missedLately(study, today);
  return days.length > study.allowed && (study.done ?? -Infinity) < Math.max(...days);
}

/**
 * What a list keeps after a press. The same mark pressed again is taken off.
 * @param {Study} study
 * @param {string} mark  `done`, `missed` or `waived`
 * @param {number} today
 * @returns {Study}
 */
export function studyMarked(study, mark, today) {
  const earlier = missedLately(study, today).filter((day) => day !== today);
  if (mark === "waived") return { ...study, waived: !study.waived };
  if (mark === "missed") return { ...study, done: study.done === today ? null : study.done ?? null, missed: study.missed?.includes(today) ? earlier : [...earlier, today] };
  return { ...study, missed: earlier, done: study.done === today ? null : today };
}

/** Today, or null in a world with no clock yet. */
const todayOf = () => {
  const clock = /** @type {{worldTime: number} | undefined} */ (game.time);
  return clock ? dayOfWorldTime(clock.worldTime) : null;
};

/** @type {(actor: Caster, key: string) => Study} */
const studyOf = (actor, key) => /** @type {Record<string, Study> | undefined} */ (actor.flags?.[MODULE_ID]?.[FLAG_STUDY])?.[key] ?? {};

/** The condition whose failure throw reaches a list's casts; "" where none does. */
function conditionOf(/** @type {CastingList} */ list) {
  const kind = failKindOf(list, castMagicKind({ tradition: list }));
  return Object.keys(CONDITIONS).find((id) => kind && CONDITIONS[id]?.castFail?.kind === kind) ?? "";
}

/**
 * Whether another of the caster's lists brought this list's condition by its own missed days.
 * @param {Caster} actor
 * @param {CastingList} list
 * @returns {boolean}
 */
function broughtByAnother(actor, list) {
  const { casting = [] } = /** @type {{system?: {casting?: CastingList[]}} | null} */ (/** @type {unknown} */ (classForActor(/** @type {never} */ (actor))))?.system ?? {};
  return casting.some((other) => other.key !== list.key && studyOf(actor, other.key).imposed === true && conditionOf(other) === conditionOf(list));
}

/**
 * The failure throw that reaches a cast through a list; none where only another list's study was missed.
 * @param {unknown} holder  the caster
 * @param {CastingList | null} list
 * @param {string | null} kind  the cast's magic kind
 * @returns {string | null}
 */
export function failKindFor(holder, list, kind) {
  const actor = /** @type {Caster} */ (holder);
  const spared = list !== null && studyOf(actor, list.key).imposed !== true && broughtByAnother(actor, list);
  return spared ? null : failKindOf(list, kind);
}

/**
 * How many days may be missed, and in how many, before a condition comes; blank until imported.
 * @param {string} condition
 * @returns {Promise<Pick<Study, "allowed" | "within">>}
 */
async function figuresOf(condition) {
  await ensureConditionTables();
  const row = inHand(CONDITIONS_DOC, [CONDITIONS_TABLE]) ? conditionValues()[condition] : undefined;
  const spec = CONDITIONS[condition]?.castFail;
  const figure = (/** @type {string | undefined} */ slot) => numOrNull(slot === undefined ? null : row?.[slot]);
  return { allowed: figure(spec?.missed), within: figure(spec?.within) };
}

/**
 * The marks as a list's tab draws them; none for a list its caster was born with, which asks for no study (JJ p. 378).
 * @param {unknown} holder  the caster
 * @param {CastingList} list
 */
export function studyView(holder, list) {
  const today = todayOf();
  if (today === null || !list.repertoire || list.repertoire === INHERITED) return null;
  const study = studyOf(/** @type {Caster} */ (holder), list.key);
  const kind = choosesRepertoire(list) ? "study" : "prayer";
  const missed = missedLately(study, today);
  return {
    key: list.key,
    label: loc(kind),
    waived: study.waived === true,
    done: study.done === today,
    missed: missed.includes(today),
    count: missed.length ? loc(typeof study.within === "number" ? "countWithin" : "count", { n: String(missed.length), days: String(study.within) }) : "",
    days: loc("days", { days: missed.map((day) => today - day).sort((a, b) => a - b).join(", ") }),
    unmet: studyUnmet(study, today),
  };
}

/**
 * Take a press on a list's marks, and set or lift its condition where the automation is on.
 * @param {unknown} holder  the caster
 * @param {CastingList} list
 * @param {string} mark  `done`, `missed` or `waived`
 */
export async function markStudy(holder, list, mark) {
  const actor = /** @type {Caster} */ (holder);
  const today = todayOf();
  if (today === null) return;
  const condition = conditionOf(list);
  const next = studyMarked({ ...studyOf(actor, list.key), ...(await figuresOf(condition)) }, mark, today);
  const unmet = studyUnmet(next, today);
  const shared = broughtByAnother(actor, list);
  const turns = condition !== "" && automationOn("automateDailyStudy") && (unmet ? shared || !actor.statuses.has(condition) : next.imposed === true);
  if (turns) next.imposed = unmet;
  await actor.update({ [`flags.${MODULE_ID}.${FLAG_STUDY}.${list.key}`]: next });
  // The condition stands while another list still owes its study.
  if (turns && (unmet || !shared)) await actor.toggleStatusEffect(condition, { active: unmet });
}
