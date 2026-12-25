// @ts-check
/* global fromUuidSync, game */
/**
 * What taming and training ask of the world (`lib/creature-training.mjs`): the
 * record a creature keeps (`flags["acks-extras"].training`, each field a
 * control on its Training tab), who may teach it, and what the tab draws.
 */
import { MODULE_ID } from "./constants.mjs";
import { entryOf, kindOf } from "./growth-facts.mjs";
import { inService, raceOfCharacter } from "../lib/actor-read.mjs";
import { trainingView } from "../lib/animal-training.mjs";
import { abilityRank } from "../lib/capabilities.mjs";
import { trainingCite, trainingTables } from "../lib/creature-tables.mjs";
import { BONDS, TRAINER_KINDS, bondWith, kindGuess, raceRow, roleTricks } from "../lib/creature-training.mjs";
import { ANIMAL_TYPE } from "../lib/constants.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { makeLoc } from "../lib/util.mjs";
import { dateLabel } from "../lib/world-time.mjs";

/** @typedef {import("./growth-facts.mjs").Creature} Creature */
/** @typedef {import("../lib/creature-training.mjs").Bond} Bond */
/** @typedef {import("../lib/creature-training.mjs").TrainerKind} TrainerKind */
/** @typedef {{goal: string, tricks: number, alone: boolean, bond: Bond, from: number, until: number|null}} Course The lesson a creature is at. */
/** @typedef {{trainer?: string, handler?: string, goal?: string, kind?: string, bond?: string, alone?: boolean, charmed?: boolean, tame?: boolean, limit?: number|null, tricks?: string, role?: string, roleTricks?: number|null, wholly?: boolean, course?: Course|null}} TrainingRecord `wholly` is whether every lesson so far was one trainer's alone. */
/** @typedef {NonNullable<ReturnType<typeof trainingTables>>} Tables */

/** The key of the record under the module's scope. */
export const TRAINING_FLAG = "training";
/** The goal that tames. */
export const TAME = "tame";

const TRAINING_PREFIX = "ACKS-MONSTERS.taming";
export const trainingLoc = makeLoc(TRAINING_PREFIX);

export const trainingRecord = (/** @type {Creature} */ actor) => /** @type {TrainingRecord} */ (/** @type {{getFlag: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (actor)).getFlag(MODULE_ID, TRAINING_FLAG) ?? {});

/** The actor a stored uuid names, or null. */
export const personOf = (/** @type {string|undefined} */ uuid) => /** @type {Actor.Stored|null} */ (uuid ? fromUuidSync(uuid) : null);

/** A creature's role: an animal's own field, any other creature's record. */
export const roleOf = (/** @type {Creature} */ actor) => (/** @type {string} */ (actor.type) === ANIMAL_TYPE ? /** @type {{animal?: {training?: string}}} */ (/** @type {unknown} */ (actor.system)).animal?.training ?? "" : trainingRecord(actor).role ?? "");

/** Every trick a creature knows by name. */
export const tricksKnown = (/** @type {TrainingRecord} */ { tricks = "" }) => tricks.split(",").map((trick) => trick.trim()).filter(Boolean);

/** The kind of creature a trainer meets it as. */
export function kindAs(/** @type {Creature} */ actor, /** @type {TrainingRecord} */ { kind }) {
  return TRAINER_KINDS.find((one) => one === kind) ?? /** @type {TrainerKind} */ (kindGuess(kindOf(actor).types));
}

/** The race a trainer or handler counts as: a character's, or the creature it is. */
const raceNameOf = (/** @type {Actor.Stored} */ person) => (person.type === ACTOR_TYPE.character ? raceOfCharacter(person) ?? "" : person.name);

/** How a person's race stands with the creature: what the Judge said, else the page's lists. */
export function bondOf(/** @type {Creature} */ actor, /** @type {Actor.Stored|null} */ person, /** @type {TrainingRecord} */ { bond }, /** @type {Tables} */ { races }) {
  const row = person ? raceRow(races, raceNameOf(person)) : null;
  return { row, bond: BONDS.find((one) => one === bond) ?? bondWith(row, actor.name) };
}

/** Whether a person is a friend to beasts, who needs no training to teach one that serves it. */
export const beastFriend = (/** @type {Actor.Stored} */ person) => abilityRank(person, "Beast Friendship") + abilityRank(person, "Friend of Birds and Beasts") > 0;
const servesAs = (/** @type {Creature} */ actor, /** @type {Actor.Stored} */ person) => inService(actor) && /** @type {{retainer?: {managerid?: string}}} */ (/** @type {unknown} */ (actor.system)).retainer?.managerid === person.id;

/** What a trainer brings: its ranks, and what it teaches now. */
export function trainerOf(/** @type {Creature} */ actor, /** @type {Actor.Stored|null} */ person) {
  if (!person) return null;
  const pupils = game.actors.filter((/** @type {Actor.Stored} */ one) => one.id !== actor.id && trainingRecord(/** @type {Creature} */ (/** @type {unknown} */ (one))).course !== undefined)
    .map((/** @type {Actor.Stored} */ one) => trainingRecord(/** @type {Creature} */ (/** @type {unknown} */ (one)))).filter(({ trainer, course }) => trainer === person.uuid && Boolean(course));
  return { rank: abilityRank(person, "Animal Training"), friend: beastFriend(person) && servesAs(actor, person), others: pupils.length, othersAlone: pupils.some(({ course }) => course?.alone) };
}

/** What a creature is to a trainer. */
export function pupilOf(/** @type {Creature} */ actor) {
  const { age = "", secondary, speeds = [] } = entryOf(actor);
  const { types, sapient } = kindOf(actor);
  return { types, sapient, untrainable: secondary?.untrainable === true, flies: speeds.some(({ type, run }) => type === "fly" && Number(run) > 0), age };
}

/** How much a creature has learned, in tricks. */
export function progressOf(/** @type {Creature} */ actor, /** @type {TrainingRecord} */ record, /** @type {Tables} */ { roles, rules }) {
  const role = roleOf(actor);
  const spent = role ? record.roleTricks ?? roleTricks(roles, role, "plain", rules) ?? 0 : 0;
  return { tame: record.tame === true, limit: record.limit ?? null, learned: tricksKnown(record).length + spent };
}

/** The lesson picked, else the taming a creature still needs; blank where the Judge has to pick. */
export function nextGoal(/** @type {TrainingRecord} */ { goal = "", tame }, /** @type {boolean} */ taming) {
  if (goal !== "") return goal;
  return taming && !tame ? TAME : "";
}

/** The labels a goal goes by: taming, each role, each trick. */
export function goalLabels(/** @type {Tables} */ { tricks }) {
  const roles = trainingView("", trainingLoc, "").options;
  return { [TAME]: trainingLoc("goal.tame"), ...Object.fromEntries(Object.entries(roles).map(([id, label]) => [id, trainingLoc("goal.role", { role: label })])), ...Object.fromEntries(tricks.map(({ id, label }) => [id, trainingLoc("goal.trick", { trick: label })])) };
}

/** Whoever may teach or handle a creature: the characters and the trained of this world that the seat may see. */
function people(/** @type {(string|undefined)[]} */ held) {
  const may = game.actors.filter((/** @type {Actor.Stored} */ one) => held.includes(one.uuid) || (one.isOwner && (one.type === ACTOR_TYPE.character || abilityRank(one, "Animal Training") > 0)));
  const named = may.map((/** @type {Actor.Stored} */ one) => /** @type {const} */ ([one.uuid, one.name])).toSorted(([, a], [, b]) => a.localeCompare(b));
  return /** @type {Record<string, string>} */ (Object.fromEntries(named));
}

/**
 * What the Training tab draws of a creature's training.
 * @param {unknown} creature
 */
export function trainingPanel(creature) {
  const actor = /** @type {Creature} */ (creature);
  const record = trainingRecord(actor);
  const tables = trainingTables();
  const course = record.course ?? null;
  const goals = tables ? goalLabels(tables) : {};
  const isAnimal = /** @type {string} */ (actor.type) === ANIMAL_TYPE;
  return {
    path: `flags.${MODULE_ID}.${TRAINING_FLAG}`,
    record,
    imported: tables !== null,
    people: people([record.trainer, record.handler]),
    goals,
    kinds: Object.fromEntries(TRAINER_KINDS.map((kind) => [kind, trainingLoc(`kind.${kind}`)])),
    bonds: Object.fromEntries(BONDS.map((bond) => [bond, trainingLoc(`bond.${bond}`)])),
    roles: isAnimal ? null : trainingView("", trainingLoc, "").options,
    standing: course ? trainingLoc("standing", { goal: /** @type {Record<string, string>} */ (goals)[course.goal] ?? course.goal, date: course.until === null ? trainingLoc("noDate") : dateLabel(course.until) }) : "",
    cite: trainingCite(),
  };
}
