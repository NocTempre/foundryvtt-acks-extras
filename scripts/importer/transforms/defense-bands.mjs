// @ts-check
/**
 * Stage 2 transform: the defenses a page's prose states, read by position. An
 * entry states where each word stands in its own description (`defenseCells`),
 * and a creature also where it stands in the paragraph its group's page prints
 * for every member (`groupDefenses` over `fields.group`; MM pp. 211, 341). A
 * word is the one key of the sheet's it begins, and is left out where there is
 * none.
 */
import { noteBlank } from "../blank-reads.mjs";
import { placedValue } from "../../lib/placed-values.mjs";
import { CONDITION_KEYS, DAMAGE_TYPES, EFFECT_KEYS } from "../../monsters/config.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {import("../../lib/placed-values.mjs").Place} Place */
/** @typedef {{damage?: Span[], effects?: Span[], conditions?: Span[], mundane?: Span, extraordinary?: Span, silver?: Span, note?: Span, factor?: Place, save?: Place}} BandStatement */
/** @typedef {{[side: string]: BandStatement}} Statement by `immunities`, `resistances` or `susceptibilities` */
/** @typedef {{damage: string[], effects: string[], conditions: string[], mundane: boolean, extraordinary: boolean, silverFlaw: boolean, note?: string, factor?: number, save?: number}} Band */
/** @typedef {{[side: string]: Partial<Band>}} Bands */
/** @typedef {{defenses?: Bands, group?: {text?: string}[]}} Fields */

/** What each quality mark's word may be: a creature harmed by magic alone is immune to what is mundane. */
const MARKS = Object.freeze({ mundane: { mundane: 1, ordinary: 1, magic: 1 }, extraordinary: { extraordinary: 1, magical: 1 }, silver: { silver: 1 } });

/** @type {(statement: Statement, text: string) => {bands: {[side: string]: Band}, problems: string[]}} */
export function readDefenses(statement, text) {
  /** @type {string[]} */
  const problems = [];
  /** @type {(side: string, spans: Span[]|undefined, words: object) => string[]} */
  const read = (side, spans, words) => (spans ?? []).flatMap(([from, to]) => {
    const word = text.slice(from, to).toLowerCase().replaceAll(/\W/gu, "");
    const named = word ? Object.keys(words).filter((key) => key.toLowerCase().startsWith(word)) : [];
    if (named.length === 1) return named;
    problems.push(`${side} [${from}, ${to}] holds no word of the sheet's`);
    return [];
  });
  /** @type {(side: string, name: string, place: Place|undefined) => object} */
  const figure = (side, name, place) => {
    const value = place && placedValue(place, text);
    if (place && value === undefined) problems.push(`${side} ${name} holds no figure`);
    return value === undefined ? {} : { [name]: value };
  };
  const bands = Object.fromEntries(Object.entries(statement).map(([side, { damage, effects, conditions, mundane, extraordinary, silver, note, factor, save }]) => [side, {
    damage: read(side, damage, DAMAGE_TYPES),
    effects: read(side, effects, EFFECT_KEYS),
    conditions: read(side, conditions, CONDITION_KEYS),
    mundane: read(side, mundane && [mundane], MARKS.mundane).length > 0,
    extraordinary: read(side, extraordinary && [extraordinary], MARKS.extraordinary).length > 0,
    silverFlaw: read(side, silver && [silver], MARKS.silver).length > 0,
    ...(note ? { note: text.slice(...note) } : {}),
    ...figure(side, "factor", factor),
    ...figure(side, "save", save),
  }]));
  return { bands, problems };
}

/** @type {<T>(a: T[]|undefined, b: T[]|undefined) => T[]} The entries of both lists, each once. */
const union = (a = [], b = []) => [...new Set([...a, ...b])];

/** @type {(a: Partial<Band>, b: Partial<Band>) => Band} Both bands' entries, each once; a figure is the first's where it has one. */
const joined = (a, b) => {
  const note = union([a.note], [b.note]).filter(Boolean).join("; ");
  return {
    ...b,
    ...a,
    damage: union(a.damage, b.damage),
    effects: union(a.effects, b.effects),
    conditions: union(a.conditions, b.conditions),
    mundane: Boolean(a.mundane) || Boolean(b.mundane),
    extraordinary: Boolean(a.extraordinary) || Boolean(b.extraordinary),
    silverFlaw: Boolean(a.silverFlaw) || Boolean(b.silverFlaw),
    ...(note ? { note } : {}),
  };
};

/**
 * A creature's own defenses with others added to them, side by side: its type's, or its group's.
 * @param {Bands|undefined} own
 * @param {Bands} added
 * @returns {Bands}
 */
export const mergeDefenses = (own, added) =>
  ({ ...own, ...Object.fromEntries(Object.entries(added).map(([side, band]) => [side, joined(own?.[side] ?? {}, band)])) });

/**
 * The defenses an entry states over its description; undefined where it states none.
 * A word that is not where the entry states it is left out and noted.
 * @param {Statement|undefined} statement the entry's `defenseCells`
 * @param {string} text the description's text (`descriptionText`)
 * @param {string} id
 * @returns {Bands|undefined}
 */
export function statedDefenses(statement, text, id) {
  if (!statement || !text) return undefined;
  const { bands, problems } = readDefenses(statement, text);
  for (const problem of problems) noteBlank(id, problem);
  return bands;
}

/**
 * A creature's executed fields with its group's defenses added to its own.
 * @template {Fields} F
 * @param {F} fields
 * @param {Statement|undefined} statement
 * @returns {F}
 */
export const withGroupDefenses = (fields, statement) =>
  (statement ? { ...fields, defenses: mergeDefenses(fields.defenses, readDefenses(statement, fields.group?.[0]?.text ?? "").bands) } : fields);
