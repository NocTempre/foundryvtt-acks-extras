// @ts-check
/**
 * Stage 2 transform: a creature's Attacks and Damage cells to its routines, by
 * the characters the extraction map states for each part of them. It opens no
 * book and matches no word, and it names no creature.
 *
 * A statement is a list of modes, the alternatives of which a creature takes
 * one: `{throw, strikes}`, `throw` the span of the figure the routine hits on.
 * A strike states its `name` (a span of the Attacks cell, or `named`, a span of
 * the Damage cell where only that says what the attack is), the natural weapon
 * it is (`as`), and its damage one way: `dice` a roll or a flat figure, `weapon`
 * true for whatever is wielded with `mod` the span of the figure added to it, or
 * `words` any other wording, or `none` true where the page says a hit deals none. One
 * that states none of them has a damage the page gives by the case, and its field stays blank.
 * `glyph` is the place of the mark for its damage type.
 *
 * A template prints one routine for a form and a damage cell for each rank, so
 * its strikes state the `slot` of the slashed cell they deal and the place of
 * their damage type in the form's list (`type`).
 */

/** @typedef {[number, number]} Span */
/** @typedef {{name?: Span, named?: Span, as?: string, dice?: Span, weapon?: true, mod?: Span, words?: Span, none?: true, glyph?: number}} Strike */
/** @typedef {{throw?: Span, strikes: Strike[]}} Mode */
/** @typedef {{strikes: {name: Span, as?: string, slot: number, type?: number}[]}} FormMode */
/** @typedef {{name: string|null, naturalWeapon: string|null, damage: string, glyph: string|null, mod?: number}} Segment `mod` the figure a weapon's damage takes, where the strike states one */

/** A roll or a flat figure, a multiplication sign as printed. */
const ROLL = /^(?:\d*d)?\d+(?:[×xX]\d+)?(?:[+-]\d+)?$/u;

/** A signed figure. */
const SIGNED = /^[+-]\d+$/u;

/** @type {(ch: string|undefined) => boolean} Whether a character is part of a word or a figure. */
const isWord = (ch) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

/**
 * The whole words or figures a span covers, else null: a span that runs off the
 * text, opens or ends on a space, or cuts a word in two covers none.
 * @param {string} text
 * @param {Span|undefined} span
 * @returns {string|null}
 */
function partOf(text, span) {
  if (!Array.isArray(span)) return null;
  const [from, to] = span;
  const part = text.slice(from, to);
  if (!part || to > text.length || part !== part.trim()) return null;
  const cut = (isWord(text[from - 1]) && isWord(part[0])) || (isWord(part.at(-1)) && isWord(text[to]));
  return cut ? null : part;
}

/** @type {(part: string|null, shape: RegExp) => string|null} The part where it has the shape, without its spaces. */
const shaped = (part, shape) => {
  const bare = part?.replaceAll(/\s+/gu, "") ?? "";
  return shape.test(bare) ? bare : null;
};

/** @type {(name: string|null) => string|null} A name with its first letter a capital. */
const titled = (name) => (name ? name.charAt(0).toUpperCase() + name.slice(1) : null);

/** What a weapon's damage field holds for a hit that deals none. */
const NO_DAMAGE = "0";

/** @type {(strike: Strike) => boolean} Whether a strike states nothing of its damage. */
const saysNothing = ({ dice, weapon, words }) => dice === undefined && weapon === undefined && words === undefined;

/**
 * The damage a strike states, as the text a weapon's damage field takes: null where its span does not hold it.
 * @param {Strike} strike
 * @param {string} damage
 * @returns {string|null}
 */
function damageOf(strike, damage) {
  if (strike.none) return NO_DAMAGE;
  if (saysNothing(strike)) return "";
  if (strike.dice) return shaped(partOf(damage, strike.dice), ROLL)?.replace(/[×x]/iu, "*") ?? null;
  if (!strike.weapon) return partOf(damage, strike.words);
  if (!strike.mod) return "By weapon";
  const mod = shaped(partOf(damage, strike.mod), SIGNED);
  return mod === null ? null : `By weapon ${mod}`;
}

/** @type {(strike: Strike) => boolean} Whether a strike states its damage more than one way, or a figure to add to no weapon. */
const tangled = ({ dice, weapon, words, none, mod }) => [dice, weapon, words, none].filter((way) => way !== undefined).length > 1 || (mod !== undefined && !weapon);

/**
 * What a strike reads as, and what is wrong with it.
 * @param {Strike} strike
 * @param {{attacks: string, damage: string}} cells
 * @returns {{segment: Segment, problems: string[]}}
 */
function readStrike(strike, { attacks, damage }) {
  /** @type {string[]} */
  const problems = [];
  const name = strike.named ? partOf(damage, strike.named) : partOf(attacks, strike.name);
  if ((strike.name || strike.named) && name === null) problems.push("name is not whole words of its cell");
  if (tangled(strike)) problems.push("states its damage one way: a roll, a weapon, words or none");
  const dealt = damageOf(strike, damage);
  if (dealt === null) problems.push("damage does not read as it is stated");
  const glyph = strike.glyph === undefined ? null : (damage[strike.glyph] ?? null);
  if (strike.glyph !== undefined && (glyph === null || /[\p{L}\p{N}\s]/u.test(glyph))) problems.push("glyph is no mark");
  return { segment: { name: titled(name), naturalWeapon: strike.as ?? null, damage: dealt ?? "", glyph, ...(strike.mod && dealt ? { mod: Number(shaped(partOf(damage, strike.mod), SIGNED)) } : {}) }, problems };
}

/**
 * The routines a stat block's cells hold by the entry's statement, and what is
 * wrong with it: a message names the mode and the strike, never a word.
 * @param {Mode[]|undefined} statement
 * @param {{attacks: string, damage: string}} cells the cells as read, their marks kept
 * @returns {{modes: {throw: number|null, segments: Segment[]}[], problems: string[]}}
 */
export function readAttacks(statement, cells) {
  /** @type {string[]} */
  const problems = [];
  const modes = (statement ?? []).map((mode, m) => {
    const hit = mode.throw ? shaped(partOf(cells.attacks, mode.throw), /^-?\d+$/u) : null;
    if (mode.throw && hit === null) problems.push(`mode ${m} throw is no figure`);
    if (!mode.strikes.length) problems.push(`mode ${m} states no strike`);
    const segments = mode.strikes.map((strike, s) => {
      const read = readStrike(strike, cells);
      problems.push(...read.problems.map((problem) => `mode ${m} strike ${s} ${problem}`));
      return read.segment;
    });
    return { throw: hit === null ? null : Number(hit), segments };
  });
  return { modes, problems };
}

/** @typedef {{attackCells?: Mode[]}} Stated an entry that may state its attacks */

/**
 * The routines a label column's two values hold by the entry's statement, or null where it states none or they do not hold.
 * @param {Mode[]|undefined} statement
 * @param {{fields: {stats?: {attacks?: string, damage?: string}}}} node the executed entry
 * @returns {ReturnType<typeof readAttacks>["modes"]|null}
 */
export function statedModes(statement, { fields: { stats: { attacks = "", damage = "" } = {} } }) {
  const { modes, problems } = readAttacks(statement, { attacks, damage });
  return statement && !problems.length ? modes : null;
}

/**
 * An entry's statement of its attacks, proven: throws what is wrong with it, where anything is.
 * @param {unknown} statement
 * @param {{attacks: string, damage: string}} cells
 * @returns {Mode[]}
 */
export function proveAttacks(statement, cells) {
  const modes = /** @type {Mode[]} */ (statement);
  const { problems } = readAttacks(modes, cells);
  if (problems.length) throw new Error(`attackCells: ${problems.join("; ")}`);
  return modes;
}

/** @type {(statement: Mode[]) => (number|undefined)[]} The place of each strike's damage-type mark, in statement order. */
const marksAt = (statement) => statement.flatMap((mode) => mode.strikes.map((strike) => strike.glyph));

/** @type {(statement: Mode[]) => boolean} Whether any strike states a damage-type mark. */
export const hasMarks = (statement) => marksAt(statement).some((at) => at !== undefined);

/** @type {(text: string, marks: Set<string>) => string[]} The damage-type marks a text holds, in order. */
export const marksOf = (text, marks) => Array.from(text).filter((ch) => marks.has(ch));

/**
 * The colour each run of a page that holds a mark prints in. `items` are the
 * page's marked runs in the order the page tells its text, `inked` the same runs
 * as the drawing sets them; null where the two do not pair one to one.
 * @template {{str: string}} T
 * @param {T[]} items
 * @param {{text: string, fill: string|null}[]} inked
 * @param {Set<string>} marks
 * @returns {Map<T, string|null>|null}
 */
export function inksOf(items, inked, marks) {
  const paired = items.length === inked.length && items.every((it, i) => inked[i]?.text.includes(marksOf(it.str, marks)[0] ?? "\0"));
  return paired ? new Map(items.map((it, i) => [it, inked[i]?.fill ?? null])) : null;
}

/**
 * The colour each strike's mark prints in: `inks` are the colours of the damage
 * cell's marks in print order. `colors` is null where no strike has one, and
 * `short` says a strike with a mark found none.
 * @param {Mode[]} statement
 * @param {string} damage the damage cell, its marks kept
 * @param {Set<string>} marks
 * @param {(string|null)[]} inks
 * @returns {{colors: (string|null)[]|null, short: boolean}}
 */
export function strikeColors(statement, damage, marks, inks) {
  const printed = [...damage.matchAll(/./gsu)].filter(([ch]) => marks.has(ch)).map(({ index }) => index);
  const places = marksAt(statement);
  const colors = places.map((at) => (at === undefined ? null : (inks[printed.indexOf(at)] ?? null)));
  return { colors: colors.some(Boolean) ? colors : null, short: colors.some((color, i) => places[i] !== undefined && !color) };
}

/**
 * A form's routines with the damage one rank's cell deals: each strike takes its
 * slot of the slashed cell. A strike whose slot holds no roll is left out.
 * @param {FormMode[]|undefined} statement
 * @param {string} routine the form's routine cell
 * @param {string} damage the rank's damage cell
 * @param {{key?: string}[]} types the form's damage types, in print order
 * @returns {{throw: null, segments: {name: string|null, naturalWeapon: string|null, damage: string, damageType: {key?: string}|null}[]}[]}
 */
export function readFormAttacks(statement, routine, damage, types) {
  const slots = damage.split("/").map((slot) => shaped(slot.trim(), ROLL));
  return (statement ?? []).map(({ strikes }) => ({
    throw: null,
    segments: strikes.flatMap((strike) => {
      const dealt = slots[strike.slot] ?? null;
      const damageType = strike.type === undefined ? null : (types[strike.type] ?? null);
      return dealt === null ? [] : [{ name: titled(partOf(routine, strike.name)), naturalWeapon: strike.as ?? null, damage: dealt, damageType }];
    }),
  }));
}
