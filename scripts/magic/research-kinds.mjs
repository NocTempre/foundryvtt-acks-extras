// @ts-check
/**
 * The kinds of research project: what each takes as its subject and which
 * kind of formula it works from and records. Pure.
 */
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { isCreatureKind } from "./research-creature.mjs";
import { STUDY } from "./research-study.mjs";

/** The kinds of project: what the facility check reads, not what any of them costs. */
export const PROJECT_KIND = Object.freeze({ spell: "spell", item: "item", identify: "identify", ritual: "ritual", learn: "learn", design: "design", construct: "construct", crossbreed: "crossbreed", necromancy: "necromancy", ...STUDY });

/** The kinds whose subject must be a document: an item to identify, a ritual to learn or to cast, and what is studied. */
const NAMED_KINDS = new Set(["identify", "ritual", "learn", "copy", "practice", "read"]);

/** The kinds whose subject is a spell. */
const SPELL_KINDS = new Set(["spell", "ritual", "learn", "copy", "practice"]);

/** The kinds whose success writes on the subject itself: an item identified, a treatise read. */
const WRITTEN_KINDS = new Set(["identify", "read"]);

/** What a treatise answers as a subject's type, which reading takes and nothing else tells from an item. */
export const TREATISE_TYPE = "treatise";

/** The kinds of formula: a spell's, an item's and a construct's design. */
const FORMULA_KINDS = new Set(["spell", "item", "design"]);

/** The kind of formula a project works from: a construct is made from its design, a ritual is learned from a spell's, and a design from none. */
const FORMULA_READ = new Map([["learn", "spell"], ["practice", "spell"], ["spell", "spell"], ["item", "item"], ["construct", "design"]]);

/** @type {(kind: unknown) => string | undefined} */
export const formulaRead = (kind) => FORMULA_READ.get(String(kind));

/**
 * The kind a project's success records its formula as: a ritual learned and a formula copied are a spell's.
 * @param {unknown} kind
 */
export const formulaKind = (kind) => (kind === "learn" || kind === "copy" ? "spell" : String(kind));

/** @type {(kind: unknown) => boolean} */
export const isFormulaKind = (kind) => FORMULA_KINDS.has(String(kind));

/** @type {(kind: unknown) => boolean} */
export const needsSubject = (kind) => NAMED_KINDS.has(String(kind));

/** @type {(kind: unknown) => boolean} */
export const writesSubject = (kind) => WRITTEN_KINDS.has(String(kind));

/**
 * Whether a resolved subject's document type suits the kind: a spell or ritual project takes a spell, a creature's a creature, the others an item that is no spell.
 * @param {unknown} kind
 * @param {unknown} type
 */
export function subjectFits(kind, type) {
  if (isCreatureKind(kind)) return type === ACTOR_TYPE.monster || type === ACTOR_TYPE.character;
  if (SPELL_KINDS.has(String(kind))) return type === ITEM_TYPE.spell;
  if (kind === STUDY.read) return type === TREATISE_TYPE;
  return type !== ITEM_TYPE.spell && type !== ITEM_TYPE.ability && type !== ITEM_TYPE.language;
}

/** The facilities a location holds a value for. */
export const FACILITY = Object.freeze({ library: "library", workshop: "workshop", laboratory: "laboratory", mortuary: "mortuary" });

/** Every facility, in the order the panel draws them. */
export const FACILITY_KEYS = Object.freeze(Object.values(FACILITY));

/**
 * Which facility value a kind reads and which imported passage gives its minimum
 * and bonus (`readFacility`'s kinds). A ritual project is a casting, which is worked at a workshop;
 * `learn` is the learning of one, worked at a library. A study (`research-study.mjs`) reads none.
 */
export const KIND_FACILITIES = Object.freeze({
  spell: Object.freeze([{ value: FACILITY.library, table: "library" }]),
  item: Object.freeze([{ value: FACILITY.workshop, table: "workshop" }]),
  identify: Object.freeze([{ value: FACILITY.library, table: "identify" }]),
  ritual: Object.freeze([{ value: FACILITY.workshop, table: "ritualWorkshop" }]),
  learn: Object.freeze([{ value: FACILITY.library, table: "ritualLibrary" }]),
  design: Object.freeze([{ value: FACILITY.library, table: "design" }]),
  construct: Object.freeze([{ value: FACILITY.workshop, table: "construct" }]),
  crossbreed: Object.freeze([{ value: FACILITY.laboratory, table: "crossbreed" }]),
  necromancy: Object.freeze([{ value: FACILITY.mortuary, table: "necromancy" }]),
});

/** An undead construct is made where the dead are worked, not at a workshop (RR p. 395). */
export const UNDEAD_CONSTRUCT = Object.freeze([{ value: FACILITY.mortuary, table: "construct" }]);
