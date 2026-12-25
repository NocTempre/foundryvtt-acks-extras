// @ts-check
/**
 * What research reads of a character and of a project's subject, live: the
 * caster level, the Intellect bonus, what their own abilities add, and the
 * magic kind of the item to be made.
 */
import { classForActor } from "../classes/registry.mjs";
import { abilityRank, holdsAbility } from "../lib/capabilities.mjs";
import { magicKindOf } from "../lib/item-model.mjs";
import { docOf } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { appliedSum } from "./cast-abilities.mjs";
import { castAbilitiesOf } from "./cast-ability-use.mjs";
import { casterLevel } from "./cast-level.mjs";
import { FLAG_SPELL, MODULE_ID } from "./constants.mjs";
import { automationOn } from "../lib/automations.mjs";
import { HELD_AIDS, RANKED_AIDS, levelStoodFor, researchAids } from "./research-aids.mjs";
import { readResearchFigures } from "./research-figures.mjs";
import { listOfProject } from "./studied-list.mjs";

/**
 * @typedef {{key: string, values: {atLevel: number, value: number}[]}} Ladder
 * @typedef {{system: {casting?: {casterLevel?: string}[], ladders?: Ladder[]}} | null} ClassItem
 * @typedef {{system?: {details?: {level?: unknown}, scores?: {int?: {mod?: unknown}}}} | null} Researcher
 * @typedef {{kind: string, subject?: {uuid?: string}, researcher?: string, casterLevel?: number | null}} Work a project, or a throw made outside one, which names no kind
 * @typedef {{type?: string, flags?: Record<string, Record<string, {type?: string, schools?: string[]} | undefined> | undefined>} | null} SubjectDoc
 */

/**
 * @template T
 * @param {string | null | undefined} uuid
 * @returns {T}
 */
const read = (uuid) => /** @type {T} */ (/** @type {unknown} */ (docOf(uuid)));

/**
 * A character's class level, whole and at least zero; null where the actor or the level is not there.
 * @param {unknown} uuid
 * @returns {number | null}
 */
export function classLevelOf(uuid) {
  const level = Number(/** @type {Researcher} */ (read(String(uuid)))?.system?.details?.level);
  return Number.isFinite(level) && level >= 0 ? Math.trunc(level) : null;
}

/** The scribe's arts that speed a copyist (RR p. 182), by the name a sheet holds them under. */
const SCRIBE_ARTS = Object.freeze(["Art (calligraphy)", "Craft (scribing)"]);

/**
 * How many ranks of a scribe's art a character holds.
 * @param {string} uuid
 * @returns {number}
 */
export function scribeRanksOf(uuid) {
  const actor = /** @type {Parameters<typeof abilityRank>[0] | null} */ (read(uuid));
  return actor ? SCRIBE_ARTS.reduce((ranks, name) => ranks + abilityRank(actor, name), 0) : 0;
}

/**
 * How many ranks of an ability that helps research a character holds.
 * @param {unknown} actor
 * @returns {(id: string) => number}
 */
const ranksOf = (actor) => (id) => {
  const holder = /** @type {Parameters<typeof abilityRank>[0]} */ (actor);
  const [ranked, held] = [RANKED_AIDS[id], HELD_AIDS[id]];
  return ranked ? abilityRank(holder, ranked) : Number(holdsAbility(holder, null, held));
};

/**
 * What a project's subject is to the abilities that help with it.
 * @param {Work} work
 * @returns {import("./research-aids.mjs").Subject}
 */
function subjectOf({ subject }) {
  const about = subject?.uuid ?? "";
  const spell = /** @type {SubjectDoc} */ (read(about))?.flags?.[MODULE_ID]?.[FLAG_SPELL];
  return { types: [spell?.type ?? "", ...(spell?.schools ?? [])], potion: itemKindOf(about) === "potion" };
}

/**
 * The caster level an ability gives a character for a project, null for none or while the switch is off.
 * @param {string} uuid
 * @param {Work | null} work
 */
function stoodFor(uuid, work) {
  /** @type {unknown} */
  const actor = work && automationOn("automateResearchAids") ? read(uuid) : null;
  return work && actor ? levelStoodFor(work.kind, subjectOf(work), ranksOf(actor), readResearchFigures()) : null;
}

/** Whether a character's class is in hand and casts nothing. */
const castsNothing = (/** @type {string} */ uuid) => /** @type {ClassItem} */ (/** @type {unknown} */ (classForActor(read(uuid))))?.system.casting?.length === 0;

/**
 * The level a participant researches at, on a project the one an ability stands for where that is higher.
 * @param {string} uuid
 * @param {Work | null} [work]
 * @returns {number | null}
 */
export function levelOf(uuid, work = null) {
  const own = ownLevelOf(uuid, work);
  const stood = stoodFor(uuid, work);
  return stood === null ? own : Math.max(stood, castsNothing(uuid) ? 0 : (own ?? 0));
}

/**
 * The caster level that decides whether a project's researcher may do it: the typed one, else their own, zero for a class
 * that casts nothing, with what a school's ability adds.
 * @param {Work} work
 * @returns {number | null}
 */
export function eligibleLevelOf(work) {
  const { researcher = "", casterLevel: typed = null } = work;
  const level = typed ?? (castsNothing(researcher) ? (stoodFor(researcher, work) ?? 0) : levelOf(researcher, work));
  if (level === null) return null;
  const aids = aidsOf(work, researcher);
  const added = aids.reduce((sum, aid) => sum + (aid.level ?? 0), 0);
  return level + (added > 0 ? Math.max(added, bothHeld(work, researcher)) : 0);
}

/**
 * What the abilities of a spell's school add to the caster level of one who holds the proficiency and its class power
 * both, which is a figure of its own on the power's row (JJ pp. 311-324). The cast reads the same rows.
 * @param {Work} work
 * @param {string} uuid
 * @returns {number}
 */
function bothHeld({ subject }, uuid) {
  const spell = subject?.uuid ? /** @type {{type?: string} | null} */ (read(subject.uuid)) : null;
  if (spell?.type !== ITEM_TYPE.spell) return 0;
  const schools = Object.values(HELD_AIDS);
  const parts = /** @type {{label: string, applies: boolean, value: number}[]} */ (castAbilitiesOf(read(uuid), spell).casterLevel);
  return Number(appliedSum(parts.filter(({ label }) => schools.some((name) => name.test(label)))));
}

/**
 * The best caster level of a character's class's traditions, else the class level where
 * the class is not in hand or casts nothing (a project takes a typed one, `casterLevel`). A project about a spell of one
 * of several lists takes that list's.
 * @param {string} uuid
 * @param {Work | null} [work]
 * @returns {number | null}
 */
export function ownLevelOf(uuid, work = null) {
  const classLevel = classLevelOf(uuid);
  if (!classLevel) return classLevel;
  const { casting = [], ladders = [] } = /** @type {ClassItem} */ (/** @type {unknown} */ (classForActor(read(uuid))))?.system ?? {};
  const about = work && listOfProject({ ...work, researcher: uuid });
  const levels = (about ? [about.list] : casting).map((tradition) => {
    const ladder = tradition.casterLevel ? (ladders.find((l) => l.key === tradition.casterLevel) ?? null) : null;
    return casterLevel({ matched: true, classLevel, ladder }).value ?? 0;
  });
  return levels.length > 0 ? Math.max(...levels) : classLevel;
}

/**
 * A participant's Intellect bonus, null where the actor or the figure is not there: an unread bonus is never taken for
 * zero (the throw holds on it); the assistants' capacity reads it as zero (`weighParticipants`).
 * @param {string} uuid
 * @returns {number | null}
 */
export function intBonusOf(uuid) {
  const mod = /** @type {Researcher} */ (read(uuid))?.system?.scores?.int?.mod;
  return mod === null || mod === undefined || mod === "" || !Number.isFinite(Number(mod)) ? null : Number(mod);
}

/**
 * The magic kind of an item a project makes, "" where its document is not in hand.
 * @param {string} uuid
 * @returns {string}
 */
export function itemKindOf(uuid) {
  const item = /** @type {SubjectDoc} */ (read(uuid));
  return item && item.type !== ITEM_TYPE.spell ? magicKindOf(/** @type {never} */ (item)) : "";
}

/**
 * What a participant's own abilities add to a project (`researchAids`), nothing while the switch is off. A level typed on the
 * project is its researcher's.
 * @param {Work} work
 * @param {string} uuid
 * @returns {import("./research-aids.mjs").Aid[]}
 */
export function aidsOf(work, uuid) {
  /** @type {unknown} */
  const actor = automationOn("automateResearchAids") ? read(uuid) : null;
  if (!actor) return [];
  const typed = work.researcher === uuid ? (work.casterLevel ?? null) : null;
  return researchAids(work.kind, subjectOf(work), ranksOf(actor), readResearchFigures(), typed ?? (castsNothing(uuid) ? 0 : ownLevelOf(uuid, work)));
}

/**
 * What a throw made outside a project reads of its caster.
 * @param {unknown} actor
 * @param {string} kind
 */
export function researcherFacts(actor, kind) {
  const { uuid } = /** @type {{uuid: string}} */ (actor);
  return { level: levelOf(uuid), intBonus: intBonusOf(uuid), aids: aidsOf({ kind }, uuid) };
}
