// @ts-check
/**
 * Who thinks what of a character: the organisations with rows about them, the
 * people they know, the animals they know or teach, and the companies they pay,
 * lead or train. The character sheet's Notes tab and the party sheet's Standing
 * tab draw the same rows from here.
 *
 * Nothing is kept here. An organisation's rows are its own ledger, a person's
 * attitude is the stored relationship, an animal's lessons are its training
 * record and a company's scores are its own card. A seat reads no organisation,
 * creature or company Foundry does not show it, and no hidden row unless it is
 * a Judge's.
 */
import { ANIMAL_TYPE } from "../lib/constants.mjs";
import { answersTo } from "../lib/capabilities.mjs";
import { signed } from "../lib/frame-model.mjs";
import { GROUP_ACTOR_TYPE, inspectionBonus } from "../lib/group-logic.mjs";
import { scaleOf, scoreSteps } from "../lib/scale.mjs";
import { clampScore, loyaltyBounds, moraleBounds } from "../lib/score-bounds.mjs";
import { docOf, locOr, makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE, CAPABILITY_PREFIX, slug } from "../lib/vocab.mjs";
import { dateLabel } from "../lib/world-time.mjs";
import { isConcealedMember, isWanted, rowsFor, sumStanding } from "../factions/standing-logic.mjs";
import { allFactions, isJudge } from "../factions/standing.mjs";
import { loyaltyLogOf } from "../henchmen/engine/unit-loyalty.mjs";
import { hiredUnitsOf } from "../henchmen/engine/service-tree.mjs";
import { reasonKey } from "../henchmen/rules/loyalty.mjs";
import { goalLabels, trainingRecord } from "../monsters/training-facts.mjs";
import { trainingTables } from "../lib/creature-tables.mjs";
import { attitudeScale } from "./attitude-view.mjs";
import { ATTITUDE_TYPE, attitudeLabels } from "./constants.mjs";
import { favorView, knownName } from "./favors.mjs";

const LANG_PREFIX = "ACKS-INFLUENCE.regard";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("./favors.mjs").Relationship & {id: string, uuid: string, img: string, system: import("./attitude-view.mjs").StoredAttitude}} StoredRelationship */
/** @typedef {{uuid: string, name: string, img: string, type: string, visible: boolean, system: Record<string, unknown>}} Known a document as this seat may read it */
/** @typedef {{value: string, about: string, reason: string, day: string, hidden?: boolean}} Reason one line of what a figure is made of */
/** @typedef {{text: string, pct: number|null}} Lesson what someone is learning, and how much of the time is gone */

/** The proficiencies that bear on each kind of regard, by the names the module knows them by. */
const POWERS = Object.freeze({
  people: ["Diplomacy", "Intimidation", "Seduction", "Mystic Aura", "Bribery"],
  animals: ["Beast Friendship", "Friend of Birds and Beasts", "Animal Training", "Animal Husbandry"],
  troops: ["Manual of Arms", "Command", "Leadership"],
});

/**
 * The abilities a character holds that bear on one kind of regard, by the names on their sheet.
 * @param {{items: Iterable<{name: string}>}} actor
 * @param {keyof typeof POWERS} kind
 * @returns {string[]}
 */
export function powersOf(actor, kind) {
  const tests = POWERS[kind].map((name) => /** @type {const} */ ([`${CAPABILITY_PREFIX}${slug(name)}`, new RegExp(`^${name}\\b`, "iu")]));
  const held = [...actor.items].filter((item) => tests.some(([token, name]) => answersTo(/** @type {never} */ (item), token, name)));
  return [...new Set(held.map(({ name }) => name))];
}

/** @param {unknown} doc */
const seen = (doc) => (/** @type {Known|null} */ (doc)?.visible ? /** @type {Known} */ (doc) : null);

/**
 * How far through a span the world's clock is, or null where it has no end.
 * @param {{from?: number|null, until?: number|null}} span
 * @returns {number|null}
 */
function shareGone({ from, until }) {
  if (!Number.isFinite(from) || !Number.isFinite(until)) return null;
  const length = Number(until) - Number(from);
  return length > 0 ? Math.round(100 * Math.min(1, Math.max(0, (game.time.worldTime - Number(from)) / length))) : 100;
}

/**
 * A lesson's line and bar.
 * @param {string} key the line's lang key
 * @param {Record<string, unknown>} data
 * @param {{from?: number|null, until?: number|null}} span
 * @returns {Lesson}
 */
function lessonOf(key, data, span) {
  const words = loc(key, data);
  return { text: Number.isFinite(span.until) ? loc("until", { words, date: dateLabel(span.until) }) : words, pct: shareGone(span) };
}

/* -------------------------------------------- */
/*  Organisations                                */
/* -------------------------------------------- */

/** @typedef {{partyUuid: string, characterUuids: string[], factionUuids: string[]}} Subjects */

/**
 * A subject set without the organisations this seat may not be told it belongs
 * to: a row about one of those would give the membership away.
 * @param {Subjects} subjects
 * @returns {Subjects}
 */
function toldSubjects(subjects) {
  if (isJudge()) return subjects;
  const people = [subjects.partyUuid, ...subjects.characterUuids].filter(Boolean);
  const told = subjects.factionUuids.filter((uuid) => people.includes(uuid) || people.some((one) => knownMember(docOf(uuid), one)));
  return { ...subjects, factionUuids: told };
}

/**
 * What one organisation holds about a subject set, for this seat: the total of
 * the rows a player may read, a Judge's hidden total apart from it, and the rows.
 * @param {unknown} faction
 * @param {Subjects} about
 * @param {{apart?: boolean}} [how] `apart` leaves out the rows about everyone
 */
export function standingOf(faction, about, { apart = false } = {}) {
  const subjects = toldSubjects(about);
  const { standing = [] } = /** @type {{system: {standing?: unknown[]}}} */ (faction).system;
  const judge = isJudge();
  const rows = /** @type {{value: number, reason: string, source: string, time: number, hidden: boolean, subject: {scope: string, uuid: string, name: string}}[]} */ (rowsFor(standing, subjects)).filter((row) => (judge || !row.hidden) && !(apart && row.subject.scope === "all"));
  const shown = rows.filter((row) => !row.hidden);
  return {
    any: rows.length > 0,
    value: signed(sumStanding(shown, subjects)),
    hidden: rows.length > shown.length ? signed(sumStanding(rows, subjects, { hidden: true })) : "",
    wanted: Boolean(isWanted(rows, subjects)),
    reasons: rows.map((row) => ({
      value: signed(row.value),
      about: row.subject.scope === "all" ? loc("everyone") : (docOf(row.subject.uuid)?.name ?? row.subject.name),
      reason: row.reason || locOr(`ACKS-FACTIONS.source.${row.source}`, row.source),
      day: dateLabel(row.time),
      hidden: row.hidden,
    })),
  };
}

/** Whether this seat may be told that an organisation rosters an actor. */
export function knownMember(/** @type {unknown} */ faction, /** @type {string} */ uuid) {
  const { system } = /** @type {{system: {members?: object[], hasMember: (uuid: string) => boolean}}} */ (faction);
  return system.hasMember(uuid) && (isJudge() || !isConcealedMember(system.members ?? [], uuid));
}

/** The organisations this seat may see, by name. */
export const seenFactions = () => /** @type {Known[]} */ (allFactions()).filter(({ visible }) => visible).toSorted((a, b) => a.name.localeCompare(b.name));

/**
 * The organisations with anything to do with a character.
 * @param {{uuid: string}} actor
 * @param {Subjects} subjects the character's own subject set (`subjectsOfActor`)
 */
export function factionRows(actor, subjects) {
  return seenFactions().flatMap((faction) => {
    const { any, ...held } = standingOf(faction, subjects);
    const member = knownMember(faction, actor.uuid);
    return any || member ? [{ key: faction.uuid, uuid: faction.uuid, name: faction.name, img: faction.img, member, ...held }] : [];
  });
}

/* -------------------------------------------- */
/*  People and animals                           */
/* -------------------------------------------- */

/**
 * One stored relationship as its rows draw it.
 * @param {StoredRelationship} item
 * @param {{small?: boolean}} [how]
 */
function relationRow(item, { small = false } = {}) {
  const { system } = item;
  const words = attitudeLabels(system);
  const word = (/** @type {number|null|undefined} */ at) => (at === null || at === undefined ? "" : game.i18n.localize(words[at] ?? ""));
  const near = system.near === system.attitude ? null : (system.near ?? null);
  return {
    id: item.id,
    itemUuid: item.uuid,
    key: item.id,
    uuid: system.targetUuid ?? "",
    name: knownName(item),
    img: item.img,
    scale: attitudeScale({ ...system, near }, { small }),
    word: word(system.attitude),
    near: near === null ? "" : loc("near", { word: word(near), why: system.nearWhy ?? "" }),
    cowed: Boolean(system.cowed),
    favors: favorView(item),
    canWrite: item.isOwner,
  };
}

/**
 * Every stored relationship of a character.
 * @param {{items: Iterable<unknown>}} actor
 * @returns {StoredRelationship[]}
 */
const relationships = (actor) => [.../** @type {Iterable<StoredRelationship>} */ (actor.items)].filter((item) => item.type === ATTITUDE_TYPE);

/** Whether a creature is one of the animals: its own sub-type, or any creature someone has begun to tame or teach. */
const isAnimal = (/** @type {Known|null} */ doc) => doc !== null && (doc.type === ANIMAL_TYPE || (doc.type === ACTOR_TYPE.monster && Object.keys(trainingRecord(/** @type {never} */ (doc))).length > 0));

/**
 * What an animal is to a character and what it is learning.
 * @param {Known} animal
 * @param {string} uuid the character's
 */
function lessonsOf(animal, uuid) {
  const record = trainingRecord(/** @type {never} */ (animal));
  const tables = trainingTables();
  const goals = /** @type {Record<string, string>} */ (tables ? goalLabels(tables) : {});
  const { course } = record;
  return {
    ties: [record.handler === uuid ? loc("handler") : "", record.trainer === uuid ? loc("trainer") : ""].filter(Boolean),
    lesson: course ? lessonOf("learning", { goal: goals[course.goal] ?? course.goal }, course) : null,
  };
}

/**
 * The people a character has a stored relationship with, animals apart.
 * @param {{items: Iterable<unknown>}} actor
 * @param {{small?: boolean}} [how]
 */
export const peopleRows = (actor, how) => relationships(actor).filter((item) => !isAnimal(/** @type {Known|null} */ (docOf(item.system.targetUuid)))).map((item) => relationRow(item, how));

/**
 * The animals a character knows, handles or teaches. One with no stored relationship has no scale.
 * @param {{uuid: string, items: Iterable<unknown>}} actor
 * @param {{small?: boolean}} [how]
 */
export function animalRows(actor, how) {
  const known = new Map(relationships(actor).map((item) => [item.system.targetUuid ?? "", item]));
  const taught = /** @type {Known[]} */ (/** @type {unknown} */ (game.actors.filter((/** @type {unknown} */ one) => {
    const { trainer, handler } = trainingRecord(/** @type {never} */ (one));
    return trainer === actor.uuid || handler === actor.uuid;
  })));
  const met = [...known.keys()].map((uuid) => /** @type {Known|null} */ (docOf(uuid))).filter((doc) => doc !== null && isAnimal(doc));
  const all = new Map([...taught.filter(({ visible }) => visible), .../** @type {Known[]} */ (met)].map((doc) => [doc.uuid, doc]));
  return [...all.values()].map((animal) => {
    const item = known.get(animal.uuid);
    const row = item ? relationRow(item, how) : { key: animal.uuid, uuid: animal.uuid, name: animal.name, scale: null };
    return { ...row, img: animal.img, ...lessonsOf(animal, actor.uuid) };
  });
}

/* -------------------------------------------- */
/*  Companies                                    */
/* -------------------------------------------- */

/** @typedef {{template: {label: string}, size: {current: number}, baseMorale: number|null, inspected: {until: number|null, bonus: number|null}, service?: {training?: {type: string, count: number, trainerUuid: string, from: number, until: number}}}} Stack */
/** @typedef {Known & {system: {stacks: Stack[], totalCurrent: number, commandMorale: number, unitMoraleOf: (stack: Stack) => number, unit: {employerUuid: string, officerUuid: string, loyalty: number|null}}}} Company */

/**
 * The companies a character pays, leads or trains, that this seat may see.
 * @param {{uuid: string}} actor
 * @returns {Company[]}
 */
export function companiesOf(actor) {
  const mine = (/** @type {Company} */ { system }) => system.unit.officerUuid === actor.uuid || system.stacks.some(({ service }) => service?.training?.trainerUuid === actor.uuid);
  const hired = /** @type {Company[]} */ (hiredUnitsOf(actor));
  const others = /** @type {Company[]} */ (/** @type {unknown} */ (game.actors.filter((/** @type {unknown} */ one) => /** @type {Company} */ (one).type === GROUP_ACTOR_TYPE && mine(/** @type {Company} */ (one)))));
  return [...new Set([...hired, ...others])].filter((company) => seen(company));
}

/**
 * A company's morale: what stands when every inspection has lapsed, what is in
 * force, and what each part of it is.
 * @param {Company} company
 */
function moraleOf({ system }) {
  const now = game.time.worldTime;
  const lone = system.stacks.length === 1 ? system.stacks[0] : null;
  const settled = clampScore((lone?.baseMorale ?? 0) + system.commandMorale, moraleBounds(ACTOR_TYPE.character));
  const force = lone ? system.unitMoraleOf(lone) : settled;
  const about = loc("morale");
  const inspected = system.stacks.filter((stack) => inspectionBonus(stack.inspected, now) !== 0);
  /** @type {Reason[]} */
  const reasons = [
    ...system.stacks.filter(({ baseMorale }) => baseMorale !== null).map((stack) => ({ value: signed(Number(stack.baseMorale)), about, reason: stack.template.label, day: loc("whenHired") })),
    ...(system.commandMorale ? [{ value: signed(system.commandMorale), about, reason: loc("leaders"), day: loc("whileLed") }] : []),
    ...inspected.map((stack) => ({ value: signed(Number(stack.inspected.bonus)), about, reason: loc("inspected", { name: stack.template.label }), day: loc("untilDate", { date: dateLabel(stack.inspected.until) }) })),
  ];
  return { settled, force, reasons, inspected: inspected.length > 0 };
}

/**
 * A company's loyalty and what moved it; the rest is what it began at, or a figure set by hand.
 * @param {Company} company
 * @returns {{score: number|null, reasons: Reason[]}}
 */
function loyaltyOf(company) {
  const { loyalty: score } = company.system.unit;
  if (score === null) return { score, reasons: [] };
  const log = loyaltyLogOf(company);
  const began = log.reduce((sum, { delta }) => sum - delta, score);
  const about = loc("loyalty");
  return {
    score,
    reasons: [
      { value: signed(began), about, reason: loc("began"), day: "" },
      ...log.map(({ delta, reason, note, time }) => ({ value: signed(delta), about, reason: [locOr(reasonKey("loyalty", reason), reason), note].filter(Boolean).join(": "), day: dateLabel(time) })),
    ],
  };
}

/**
 * One company as its rows draw it.
 * @param {Company} company
 * @param {{small?: boolean}} [how]
 */
export function companyRow(company, { small = false } = {}) {
  const { system, uuid, name, img } = company;
  const morale = moraleOf(company);
  const loyalty = loyaltyOf(company);
  const bodies = loc("bodies", { n: system.totalCurrent, kinds: [...new Set(system.stacks.map(({ template }) => template.label))].join(", ") });
  return {
    key: uuid,
    uuid,
    name,
    img,
    bodies,
    employer: docOf(system.unit.employerUuid)?.name ?? "",
    employerUuid: system.unit.employerUuid,
    officerUuid: system.unit.officerUuid,
    trainers: system.stacks.flatMap(({ service }) => service?.training?.trainerUuid ?? []),
    inspected: morale.inspected,
    loyalty: loyalty.score === null ? null : { word: signed(loyalty.score), scale: scaleOf({ label: loc("loyalty"), steps: scoreSteps(loyaltyBounds(ACTOR_TYPE.character)), on: loyalty.score, small }) },
    morale: { word: signed(morale.force), scale: scaleOf({ label: loc("morale"), steps: scoreSteps(moraleBounds(ACTOR_TYPE.character)), on: morale.settled, now: morale.force, nowWhy: loc("forNow"), small }) },
    reasons: [...morale.reasons, ...loyalty.reasons],
    lessons: system.stacks.flatMap(({ service }) => {
      const batch = service?.training;
      return batch ? [lessonOf("becoming", { n: batch.count, type: locOr(`ACKS-HENCHMEN.troop.${batch.type}`, batch.type) }, batch)] : [];
    }),
  };
}
