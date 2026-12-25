/* global game, Hooks, foundry, console */
/**
 * A character's age as an Active Effect (RR p. 19): the running total of the
 * imported age adjustments for the category the character's age falls in,
 * written as one managed effect whose changes add to the stored scores, so a
 * score box keeps what was typed and the score in force carries the age.
 *
 * `agePlan` is the one reading of what the effect should be: the category and
 * race read, each score's change after `lib/aging.mjs` has kept it above its
 * floor (the class's minimum, its key attributes' included, and the
 * imported absolute floor), and which
 * bound held each clamped score. The writer, the tag's dashed state and the
 * Effects row all read it, so they cannot disagree. The figures are the
 * Judge's own import; with the tables not imported there is no plan and
 * nothing is written, and an effect already held is left alone.
 *
 * There is only ever one such effect on a character, rewritten whole on each
 * write (its name, changes and record replaced, never a second effect and
 * never stacked). It is written by the client that made the age or race update
 * (`updateActor`), or by a press on the age tag, and only by a seat that owns
 * the character, which Foundry lets write its own effects. Nothing scans the
 * world: a character older than the module gets its effect on its next age
 * change or press. Where the effect's decisions were made is
 * `docs/character-sheet/DECISIONS.md`.
 */
import { MODULE_ID, LANG } from "./constants.mjs";
import { appliedEffects } from "../lib/effect-scan.mjs";
import { classForActor, classForActorAsync } from "../classes/registry.mjs";
import { classMinimums } from "../classes/attributes.mjs";
import { keyAttributeFloor } from "../classes/xp-bonus.mjs";
import { AGE_CATEGORIES, AGING_DOC, actorAgeCategory, ageCategoryOf, agingFloor, agingRaceOf, agingRow, cumulativeAdjustment, progressiveAdjustments, scoreFloor, clampAdjustments } from "../lib/aging.mjs";
import { managedDelete, registerManagedEffect } from "../lib/managed-effects.mjs";
import { optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { characterSheetSets } from "./rules.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { VITALS_FLAG } from "../lib/vitals.mjs";

const loc = makeLoc(LANG);

/** The flag under `flags["acks-extras"]` that marks the age effect and holds the record of what it was written from. */
export const AGE_EFFECT_FLAG = "ageEffect";

/** The scores an age adjustment names, in the order the effect lists them. */
const SCORES = Object.freeze(["str", "int", "wis", "dex", "con", "cha"]);

/** The path of a stored score the effect adds to. */
const scorePath = (score) => `system.scores.${score}.value`;

/**
 * Every score's change and the bound that held it, from plain figures: the
 * category's running total per score, shrunk by `clampAdjustments` against the
 * stored scores, a score left out when its change is zero. A held entry names
 * the bound that stopped the score and the value it stopped at; the class
 * takes the credit where its requirement is the bound in force.
 * @param {{stored: Record<string, number>, total: Record<string, number>, requirements?: {attr: string, min: number}[]|null, floor?: number|null}} figures
 * @returns {{changes: Record<string, number>, held: {score: string, at: number, by: string}[]}} `by` is "class" or "floor"
 */
export function clampedChanges({ stored, total, requirements = null, floor = null }) {
  const clamped = clampAdjustments(stored, total, { requirements, floor });
  const changes = {};
  const held = [];
  for (const score of SCORES) {
    if (!Number.isFinite(total[score]) || total[score] === 0) continue;
    if (clamped[score] !== 0) changes[score] = clamped[score];
    if (clamped[score] === total[score]) continue;
    const at = scoreFloor(score, requirements, floor);
    held.push({ score, at, by: scoreFloor(score, requirements, null) === at ? "class" : "floor" });
  }
  return { changes, held };
}

/** Whether a character's age is stated: a number above zero, as the age tag counts it. */
const statedAge = (actor) => Number(actor?._source?.system?.details?.age ?? actor?.system?.details?.age) > 0;

/**
 * What a character's age effect should be now, or null where the tables are not
 * imported. `wanted` is false when no age is stated or the category's total is
 * zero on every score, which means no effect; otherwise the effect is wanted
 * even when every score is held (it then carries no changes and says why).
 * Scores are read as stored, never as in force, so a rewrite does not drift.
 * @param {object} actor
 * @param {object|null} [cls] the character's class document, for its minimums
 * @returns {{wanted: boolean, category: string, race: string, name: string, changes: {key: string, type: string, value: number}[], held: {score: string, at: number, by: string, name: string}[]}|null}
 */
export function agePlan(actor, cls = null) {
  const progressive = progressiveAdjustments();
  if (agingRow("human") === null || !progressive) return null;
  const index = actorAgeCategory(actor);
  if (!Number.isInteger(index)) return null;
  const category = AGE_CATEGORIES[index];
  const table = optTable(AGING_DOC, "characterAging");
  const asked = agingRaceOf(actor);
  const race = table?.[asked] && typeof table[asked] === "object" ? asked : "human";
  const total = cumulativeAdjustment(progressive, index);
  const stored = {};
  for (const score of SCORES) stored[score] = Number(actor?._source?.system?.scores?.[score]?.value ?? actor?.system?.scores?.[score]?.value);
  const { changes, held } = clampedChanges({ stored, total, requirements: classMinimums(cls, keyAttributeFloor()), floor: agingFloor() });
  const touched = SCORES.some((score) => Number.isFinite(total[score]) && total[score] !== 0);
  const className = String(cls?.name ?? "");
  return {
    wanted: statedAge(actor) && touched,
    category,
    race,
    name: loc("aging.effect.name", { category: loc(`aging.category.${category}`) }),
    changes: SCORES.filter((score) => changes[score] !== undefined).map((score) => ({ key: scorePath(score), type: "add", value: changes[score] })),
    held: held.map((h) => ({ ...h, name: h.by === "class" ? className : "" })),
  };
}

/** The age effects a character carries: the one, and any stray a hand made by copying it. */
export const ageEffects = (actor) => [...(actor?.effects ?? [])].filter(isAgeEffect);

/** Is this the character's age effect? */
export const isAgeEffect = (effect) => Boolean(effect?.getFlag?.(MODULE_ID, AGE_EFFECT_FLAG));

/** The change an effect makes to one score, 0 where it makes none. */
export function ageChangeOf(effect, score) {
  return (effect?.changes ?? [])
    .filter((c) => c.key === scorePath(score))
    .reduce((n, c) => n + (Number.isFinite(Number(c.value)) ? Number(c.value) : 0), 0);
}

/**
 * How much the character's age effect adds to one score, 0 where it holds none
 * or holds it disabled.
 * @param {object} actor
 * @param {string} score a score key
 * @returns {number}
 */
export function ageChange(actor, score) {
  return ageEffects(actor).filter((e) => !e.disabled).reduce((n, e) => n + ageChangeOf(e, score), 0);
}

/**
 * What the age effect adds to each score once the character holds `age`: the
 * running total for that age's category on the character's race row, before
 * any clamp. `{}` where the tables are imported and `age` is not stated, and
 * null where the tables are not imported or the row places no category (the
 * writer then leaves a held effect alone).
 * @param {object} actor
 * @param {number} age
 * @returns {Record<string, number>|null}
 */
export function ageTotalFor(actor, age) {
  const progressive = progressiveAdjustments();
  if (agingRow("human") === null || !progressive) return null;
  if (!(Number(age) > 0)) return {};
  const index = ageCategoryOf(agingRow(agingRaceOf(actor)), Number(age));
  return Number.isInteger(index) ? cumulativeAdjustment(progressive, index) : null;
}

/**
 * The figure to store so that a score reads `value` in force, which is what a
 * filled official sheet's score box shows. Given the `age` the character holds
 * once the write lands, it is `value` less the running total for that age
 * (`ageTotalFor`), so the effect `writeAgeEffect` then writes brings it back to
 * `value` whatever effect was held before; that is exact for any score at or
 * above its floor, since the clamp then leaves the total whole. Where the
 * tables are not imported it is `value` less the change the held effect makes.
 * `score` says whether the path is a stored score, `other` whether an applied
 * effect besides the age's changes it (the figure stored is then not the age's
 * to settle). A path that is not a stored score reads as it is.
 * @param {object} actor
 * @param {string} path an update path, `system.scores.<score>.value` for a score
 * @param {number} value the figure in force
 * @param {{age?: number}} [options] the age the character holds once the write lands
 * @returns {{value: number, score: boolean, other: boolean}}
 */
export function storedScoreFor(actor, path, value, { age } = {}) {
  const score = /^system\.scores\.(\w+)\.value$/.exec(path)?.[1];
  if (!score || !Number.isFinite(Number(value))) return { value, score: false, other: false };
  const total = age !== undefined ? ageTotalFor(actor, age) : null;
  const change = total ? Number(total[score]) || 0 : ageChange(actor, score);
  const other = appliedEffects(actor).some((e) => !isAgeEffect(e) && !e.disabled && (e.changes ?? []).some((c) => c.key === path));
  return { value: Number(value) - change, score: true, other };
}

/** The record an effect is written with: what was read, so the Effects row can say it without the class. */
const recordOf = (plan) => ({ category: plan.category, race: plan.race, held: plan.held });

/** Does an effect carry exactly the plan: its changes key for key and figure for figure, and its record of the category, race and held scores? */
function carries(effect, plan) {
  const have = (effect.changes ?? []).map((c) => [c.key, Number(c.value)]);
  const want = plan.changes.map((c) => [c.key, c.value]);
  if (have.length !== want.length || have.some(([key, value], i) => key !== want[i][0] || value !== want[i][1])) return false;
  const record = effect.getFlag?.(MODULE_ID, AGE_EFFECT_FLAG);
  return record?.category === plan.category && record?.race === plan.race && JSON.stringify(record?.held ?? []) === JSON.stringify(plan.held);
}

/**
 * What the age tag needs of the effect: null where the tables the plan reads are
 * not imported (the tag offers no press then), else `{stale}`, true when an age
 * is stated, the category's total is not zero, and the character's effect is
 * missing or does not carry the figures the plan gives now.
 * @param {object} actor
 * @returns {{stale: boolean}|null}
 */
export function ageEffectState(actor) {
  const plan = agePlan(actor, classForActor(actor));
  if (!plan) return null;
  if (!plan.wanted) return { stale: false };
  const have = ageEffects(actor);
  return { stale: have.length !== 1 || !carries(have[0], plan) };
}

/** One write at a time per character, so a press racing the hook cannot create two effects. */
const queue = new Map();

/**
 * Write the character's age effect to what `agePlan` gives now (loading the aging tables first; a seat that cannot writes nothing): rewrite the one
 * it holds whole (name, changes, record; never `disabled`), create it where
 * there is none, delete it where none is wanted. Writes nothing where the
 * tables are not imported, for a seat that does not own the character, or for
 * anything but a character.
 * @param {object} actor
 * @returns {Promise<"written"|"deleted"|"none"|null>} what was done: `none` where
 *   the plan wants no effect and none was held; null where nothing could be written
 */
export const writeAgeEffect = characterSheetSets.aging.command((actor) => {
  if (!actor || actor.type !== ACTOR_TYPE.character || !actor.isOwner) return null;
  const run = (queue.get(actor.id) ?? Promise.resolve()).catch(() => {}).then(() => write(actor));
  queue.set(actor.id, run);
  return run.finally(() => {
    if (queue.get(actor.id) === run) queue.delete(actor.id);
  });
}, { refuse: () => null });

/** The body of `writeAgeEffect`, run in its character's turn. */
async function write(actor) {
  const plan = agePlan(actor, await classForActorAsync(actor));
  if (!plan) return null;
  const [mine, ...strays] = ageEffects(actor);
  if (!plan.wanted) {
    if (!mine) return "none";
    await actor.deleteEmbeddedDocuments("ActiveEffect", [mine, ...strays].map((e) => e.id), managedDelete());
    return "deleted";
  }
  if (strays.length) await actor.deleteEmbeddedDocuments("ActiveEffect", strays.map((e) => e.id), managedDelete());
  const flagPath = `flags.${MODULE_ID}.${AGE_EFFECT_FLAG}`;
  if (mine) {
    // A replaced array is stored whole; the record's `held` is an array so no stale score survives the merge.
    if (!carries(mine, plan) || mine.name !== plan.name) await mine.update({ name: plan.name, changes: plan.changes, [flagPath]: recordOf(plan) });
    return "written";
  }
  await actor.createEmbeddedDocuments("ActiveEffect", [
    {
      name: plan.name,
      img: "icons/svg/clockwork.svg",
      changes: plan.changes,
      transfer: false,
      disabled: false,
      flags: { [MODULE_ID]: { [AGE_EFFECT_FLAG]: recordOf(plan) } },
    },
  ]);
  return "written";
}

/** Whether an actor update touches the stated race, by value or by removal. */
function touchesRace(changes) {
  const flags = changes?.flags?.[MODULE_ID];
  if (!flags) return false;
  if (`-=${VITALS_FLAG}` in flags) return true;
  const vitals = flags[VITALS_FLAG];
  return Boolean(vitals) && typeof vitals === "object" && ("race" in vitals || "-=race" in vitals);
}

/** Rewrites the effect on the client that made an update that moved the age or the stated race. */
async function onActorUpdate(actor, changes, _options, userId) {
  if (userId !== game.userId || actor?.type !== ACTOR_TYPE.character) return;
  const age = foundry.utils.getProperty(changes, "system.details.age") !== undefined;
  if (!age && !touchesRace(changes)) return;
  try {
    await writeAgeEffect(actor);
  } catch (error) {
    console.error(`${MODULE_ID} | the age effect could not be written`, error);
  }
}

/**
 * Claims the age effect's marker, so a hand cannot delete it, and watches actor
 * updates for a change of age or of stated race. Called once at init.
 */
export function registerAgeEffect() {
  registerManagedEffect(AGE_EFFECT_FLAG, "ACKS-CHARACTER.aging.effect.owner");
  Hooks.on("updateActor", onActorUpdate);
}
