// @ts-check
/**
 * What a study and a learned spell write on a character (RR 146, 181-182, 390,
 * 397): the formula in a spell book, the spell in the book or in the
 * repertoire, and the mark on a treatise. With them, what the tab reads of the
 * same: the repertoire's places and the treatise's rank.
 */
import { isSpellbook, pagesCapacity, pagesUsed, setSpellbookSpells, spellbookSpells, spellRowOf } from "../equipment/spellbook.mjs";
import { classForActor } from "../classes/registry.mjs";
import { automationOn } from "../lib/automations.mjs";
import { abilityMod, actorAlignment } from "../lib/actor-read.mjs";
import { foldName } from "../lib/spell-sources.mjs";
import { docOf, makeLoc, unset } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { bookOnlyToggled, choosesRepertoire, isBookOnly, learnedMarks, listsHeldUnder, spellRead } from "./cast-capacity.mjs";
import { INHERITED } from "./held-lists.mjs";
import { formLearned } from "./spell-forms.mjs";
import { formsKnown } from "./spell-forms-live.mjs";
import { FLAG_BOOK_ONLY, FLAG_HELD_FOR, LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { inRepertoireOf, listOfProject, ritualScoreOf } from "./studied-list.mjs";
import { spellPayload } from "./repertoire.mjs";
import { readResearchFigures } from "./research-figures.mjs";
import { readResearchTables } from "./research-tables.mjs";
import { eligibleLevelOf, itemKindOf, levelOf, ownLevelOf } from "./research-people.mjs";
import { fillsRepertoire, ritualPlaces, STUDY } from "./research-study.mjs";

/**
 * @typedef {Item.Implementation & {system: {lvl?: number}}} Spell
 * @typedef {{kind: string, researcher: string, level: number | null, subject: {uuid: string}, replaces?: string}} Project
 * @typedef {{used: number, max: number}} Places
 * @typedef {{flags?: Record<string, Record<string, unknown>>}} Payload
 * @typedef {{level: number, slot?: {max: number} | null, max?: number, repertoire?: Places | null}} LevelRow
 * @typedef {{key: string, chooses: boolean, levels: LevelRow[]}} Group a list of the Magic tab
 * @typedef {{name: string, actor: string, held?: boolean, learned?: boolean, book?: string | null, replaced?: string, both?: boolean}} Written `learned` is whether it is in the repertoire, `book` is the spell book the formula went into, "" where none had room, null where none was looked for
 */

const CARD_PREFIX = `${LANG_PREFIX}.research.card`;
const loc = makeLoc(CARD_PREFIX);

const BOOK_FLAG = `flags.${MODULE_ID}.${FLAG_BOOK_ONLY}`;
const HELD_FLAG = `flags.${MODULE_ID}.${FLAG_HELD_FOR}`;

/** The attributes a caster's class may be keyed on. */
const CASTING_SCORES = Object.freeze(["int", "wil", "cha"]);

/**
 * @template T
 * @param {string} uuid
 * @returns {T | null}
 */
const read = (uuid) => /** @type {T | null} */ (/** @type {unknown} */ (docOf(uuid)));

/**
 * The spells an actor holds.
 * @param {Actor.Implementation | null} actor
 * @returns {Spell[]}
 */
const spellsOf = (actor) => /** @type {Spell[]} */ (/** @type {unknown} */ ([...(actor?.items ?? [])].filter((item) => item.type === ITEM_TYPE.spell)));

/** @type {(spell: Spell) => number} */
const levelIn = (spell) => Math.max(0, Number(spell.system.lvl) || 0);

const rowsOf = /** @type {(book: unknown) => {name: string, lvl?: number}[]} */ (spellbookSpells);

const payloadOf = /** @type {(spell: Spell) => Payload} */ (/** @type {unknown} */ (spellPayload));

/**
 * Write a spell's formula into the first spell book its bearer holds with room for it.
 * @param {Actor.Implementation} actor
 * @param {Spell} spell
 * @returns {Promise<string | null>} the book's name, "" where none has room, null while the switch is off
 */
async function writeFormula(actor, spell) {
  if (!automationOn("automateResearchBooks")) return null;
  const books = /** @type {{name: string}[]} */ ([...actor.items].filter((item) => isSpellbook(item)));
  const holds = books.find((book) => rowsOf(book).some((row) => foldName(row.name) === foldName(spell.name)));
  if (holds) return holds.name;
  const room = pagesCapacity();
  const book = books.find((one) => room === null || levelIn(spell) + Number(pagesUsed(one)) <= room);
  if (!book) return "";
  await setSpellbookSpells(book, [...rowsOf(book), spellRowOf(/** @type {never} */ (spell), levelIn(spell))]);
  return book.name;
}

/** A class's casting rows. */
const castingOf = (/** @type {Actor.Implementation | null} */ actor) => /** @type {{system?: {casting?: import("./studied-list.mjs").List[]}} | null} */ (/** @type {unknown} */ (classForActor(actor)))?.system?.casting ?? [];

/** The list a project teaches for, where a spell is in its repertoire already; null where it is not. */
function listKnowing(/** @type {Project} */ project, /** @type {Spell | null} */ held) {
  if (!held) return null;
  const casting = castingOf(read(project.researcher));
  const list = listOfProject(project)?.list ?? casting.find(choosesRepertoire);
  const isHeld = /** @type {(string | undefined)[]} */ (listsHeldUnder(casting, spellRead(held)).map(({ key }) => key)).includes(list?.key);
  return list?.key && isHeld && choosesRepertoire(list) && !isBookOnly(held, list.key) ? { ...list, key: list.key, label: list.label ?? "" } : null;
}

/** Whether a spell is known in one of its forms and practice still gives the other, whichever way that one is held (RR p. 183). */
function isHalfKnown(/** @type {Spell | null} */ held, /** @type {{key: string, label: string}} */ list) {
  return formsKnown(held, list)?.length === 1;
}

/** Write a project's spell on its researcher, or the lists and the repertoire it now stands in where one is held. */
async function placeSpell(/** @type {Actor.Implementation} */ actor, /** @type {{spell: Spell, held: Spell | null, about: ReturnType<typeof listOfProject>, learned: boolean}} */ { spell, held, about, learned }) {
  const marks = about && learnedMarks(held ?? spell, about.lists, about.list.key, learned, held === null);
  if (held === null) {
    const made = payloadOf(spell);
    const own = marks ? { [FLAG_HELD_FOR]: marks.heldFor, [FLAG_BOOK_ONLY]: marks.bookOnly ?? false } : { [FLAG_BOOK_ONLY]: !learned };
    made.flags = { ...made.flags, [MODULE_ID]: { ...made.flags?.[MODULE_ID], ...own } };
    await actor.createEmbeddedDocuments("Item", [/** @type {never} */ (made)]);
  } else if (marks) await held.update(/** @type {never} */ ({ [HELD_FLAG]: marks.heldFor, [BOOK_FLAG]: marks.bookOnly ?? unset() }));
  else if (learned && isBookOnly(held)) await held.update(/** @type {never} */ ({ [BOOK_FLAG]: unset() }));
}

/**
 * Put a project's spell on its researcher: in the repertoire where it was learned or practised, else in the spell book
 * only, for the week of practice to come. One already held is not doubled; practised again, it is known in its other form too.
 * @param {unknown} work the project
 * @param {unknown} doc
 * @returns {Promise<Written>}
 */
export async function keepSpell(work, doc) {
  const project = /** @type {Project} */ (work);
  const spell = /** @type {Spell} */ (doc);
  const actor = /** @type {Actor.Implementation} */ (read(project.researcher));
  const learned = fillsRepertoire(project.kind);
  const held = spellsOf(actor).find((one) => foldName(one.name) === foldName(spell.name)) ?? null;
  const about = listOfProject(project);
  const knowing = listKnowing(project, held);
  const other = project.kind === STUDY.practice && knowing && isHalfKnown(held, knowing) ? knowing.key : null;
  await placeSpell(actor, { spell, held, about, learned });
  if (held && other) await held.update(/** @type {never} */ (formLearned(held, other)));
  const { replaces = "" } = project;
  const gone = learned ? spellsOf(actor).find((one) => String(one.uuid) === replaces) : undefined;
  if (gone) await gone.update(/** @type {never} */ ({ [BOOK_FLAG]: about ? bookOnlyToggled(gone, about.lists, about.list.key) : true }));
  return {
    name: spell.name, actor: actor.name,
    held: held !== null, learned: learned && (knowing === null || other !== null), both: other !== null,
    book: project.kind === STUDY.practice ? null : await writeFormula(actor, spell),
    ...(gone ? { replaced: gone.name } : {}),
  };
}

/**
 * The card's lines for a spell written on its researcher: where it stands now, what it replaced and which spell book holds its formula.
 * @param {unknown} written
 */
export function spellLines(written) {
  const { name, actor, held = false, learned = false, book = null, replaced = "", both = false } = /** @type {Written} */ (written);
  const kept = held ? "spellHeld" : "spellInBook";
  const added = both ? "spellBoth" : "spellAdded";
  const lines = [loc(learned ? added : kept, { name, actor })];
  if (replaced !== "") lines.push(loc("spellReplaced", { name: replaced }));
  if (book !== null) lines.push(loc(book === "" ? "bookNone" : "bookWritten", { book, actor }));
  return lines;
}

/**
 * Write what a study came to.
 * @param {unknown} work the project
 * @param {unknown} subject the spell or the treatise
 * @returns {Promise<Written>}
 */
export async function finishStudy(work, subject) {
  const project = /** @type {Project} */ (work);
  if (project.kind !== STUDY.read) return keepSpell(project, subject);
  const doc = /** @type {Item.Implementation} */ (subject);
  const { markRead } = await import("../equipment/treatise.mjs");
  const actor = /** @type {Actor.Implementation} */ (read(project.researcher));
  await markRead(doc, actor);
  return { name: doc.name, actor: actor.name };
}

/**
 * The spells a researcher holds in the book only: each is its own formula (RR 181).
 * @param {string} uuid
 * @returns {{kind: string, uuid: string, name: string, key: string}[]}
 */
export const bookFormulas = (uuid) => spellsOf(read(uuid)).filter((spell) => isBookOnly(spell)).map(({ uuid: id, name }) => ({ kind: "spell", uuid: String(id), name, key: foldName(name) }));

/**
 * The spells in a project's researcher's repertoire at its level, which its own may take the place of: that of its list alone, where they have several.
 * @param {Project} project
 * @returns {Spell[]}
 */
export function replaceable(project) {
  const about = listOfProject(project);
  const inIt = (/** @type {Spell} */ spell) => (about ? inRepertoireOf(about, /** @type {never} */ (spell)) : !isBookOnly(spell));
  return spellsOf(read(project.researcher)).filter((spell) => levelIn(spell) === project.level && inIt(spell) && spell.uuid !== project.subject.uuid);
}

/**
 * The bonus of a caster's key attribute.
 * @param {Actor.Implementation} actor
 */
function keyBonus(actor) {
  const { keyAttributes } = /** @type {{system?: {keyAttributes?: Iterable<string>}} | null} */ (/** @type {unknown} */ (classForActor(actor)))?.system ?? {};
  const keys = [...(keyAttributes ?? [])].map((key) => key.toLowerCase()).filter((key) => CASTING_SCORES.includes(key));
  return Math.max(...(keys.length > 0 ? keys : ["int"]).map((key) => abilityMod(actor, key)));
}

/**
 * How many rituals of a project's level its researcher knows, and may.
 * @param {Project} project
 * @returns {Places | null} null where the table is not read
 */
function ritualRoom(project) {
  const actor = /** @type {Actor.Implementation | null} */ (read(project.researcher));
  const about = listOfProject(project);
  const level = about ? ownLevelOf(project.researcher, project) : levelOf(project.researcher);
  const max = actor && ritualPlaces(readResearchFigures().ritualPlaces, level, about ? abilityMod(actor, ritualScoreOf(about.list)) : keyBonus(actor));
  return max === null ? null : { used: replaceable(project).length, max };
}

/**
 * Whether a level is one the page lists the learning of a ritual at.
 * @param {number} level
 */
const isRitualLevel = (level) => /** @type {{level: number}[] | null} */ (readResearchTables().ritualCosts.learn.material)?.some((row) => row.level === level) === true;

/**
 * What the tab reads of a project's researcher: with what `research-people.mjs` reads, a repertoire's places at the
 * project's level and the highest level of spell cast, off their Magic tab, and how a treatise stands to them.
 * @param {(actor: never) => unknown} standing the Magic tab's `magicStanding`, handed in since that tab draws the formulas this file reads
 */
export async function researcherReads(standing) {
  const { treatiseFor } = await import("../equipment/treatise.mjs");
  /** @type {Map<string, {levels: LevelRow[], groups: Group[]} | null>} */
  const seen = new Map();
  const standsOf = (/** @type {string} */ uuid) => {
    if (!seen.has(uuid)) {
      const actor = /** @type {Actor.Implementation | null} */ (read(uuid));
      seen.set(uuid, actor ? /** @type {{stands: {levels: LevelRow[], groups: Group[]}}} */ (/** @type {unknown} */ (standing(/** @type {never} */ (actor)))).stands : null);
    }
    return seen.get(uuid) ?? null;
  };
  /** @type {(project: Project) => Group[]} the lists a project is about: its spell's own, or every one where they are not told apart */
  const groupsOf = (project) => {
    const key = listOfProject(project)?.list.key;
    return (standsOf(project.researcher)?.groups ?? []).filter((group) => key === undefined || group.key === key);
  };
  return {
    eligibleLevelOf, itemKindOf, replaceable,
    treatiseOf: (/** @type {Project} */ { kind, researcher, subject }) => (kind === STUDY.read ? treatiseFor(read(subject.uuid), read(researcher)) : null),
    /** @type {(project: Project) => Places | null} */
    placesOf: (project) => {
      if (project.level === null) return null;
      if (isRitualLevel(project.level)) return ritualRoom(project);
      const rows = groupsOf(project).filter((group) => group.chooses).flatMap((group) => group.levels);
      const row = rows.find(({ level, repertoire }) => level === project.level && repertoire);
      return row?.repertoire ?? null;
    },
    /** @type {(project: Project) => boolean} */
    prays: (project) => {
      const groups = groupsOf(project);
      return groups.length > 0 && groups.every((group) => !group.chooses);
    },
    /** @type {(project: Project) => boolean} */
    born: (project) => {
      const groups = groupsOf(project);
      const casting = castingOf(read(project.researcher));
      return groups.length > 0 && groups.every(({ key }) => casting.find((list) => list.key === key)?.repertoire === INHERITED);
    },
    alignmentOf: (/** @type {string} */ uuid) => actorAlignment(read(uuid)),
    /** @type {(project: Project) => number | null} */
    castsTo: (project) => {
      const cast = [...(standsOf(project.researcher)?.levels ?? []), ...groupsOf(project).flatMap((group) => group.levels)].filter((row) => (row.slot?.max ?? row.max ?? 0) > 0).map((row) => row.level);
      return cast.length > 0 ? Math.max(...cast) : null;
    },
  };
}
