// @ts-check
/**
 * Stage 2 transform: what a keyed place holds, as its row's `things` state it by `[from, to)` spans over the place's
 * executed text. Each thing names its `kind`, the span of its `name`, `hidden` where a search must find it, `copies` (a
 * span over a count), `trap` (`save` a save's key, `half` where a save halves the harm, `underfoot` where a step springs it, `like` the trap of
 * another entry, `of` its id and `thing` the place in that list, whose harm this one's page points at; the rest spans), `use` the span of what
 * working a fixture does (`like` where the page says it works as another entry's fixture does, `once` where it works one time, `table` the roll table's id
 * it rolls, `shows` the places in this list of the hidden things it brings to light), `lock` a container that stands locked (`key` the cookbook id of the item that opens it, or a list of them), and what it
 * `holds`: a coin and the span `at` its count (`unit` the span of the coin's words where the page spells it out), or a good with its count, price (`{gp|sp: span}`) and weight (`per` the
 * count it is stated for), `lot` where those are the whole count's (or the one of them it names, `cost` or `weight`),
 * `item` the library's id for it, `gear` for common gear, with `magic` a copy under the printed name, `magic`, and `layer` where a hasty search does not find it.
 *
 * `keys` are the keys the place's text puts in somebody's hands: `at` the span of the words that name one, `held` the
 * cookbook ids of who carries it.
 *
 * The compiler proves every span; at import a part that does not prove is left out and noted.
 */
import { noteBlank } from "../blank-reads.mjs";
import { LAYER_NAMES, THING_KINDS } from "../../lib/place-things-logic.mjs";
import { SAVE_KINDS } from "../../lib/conditions.mjs";
import { printKey } from "../printed-name.mjs";
import { WEIGHT_UNITS, amountOf, byPrintKey, diceExpression, unitAmount } from "../text-spans.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {{coin?: string, at?: Span, unit?: Span, good?: Span, cost?: Record<string, Span>, weight?: {at: Span, unit: Span, per?: Span}, lot?: boolean|"cost"|"weight", item?: string, gear?: boolean, magic?: boolean, layer?: string}} HoldRow */
/** @typedef {{text: Span, save?: string, damage?: Span, rider?: Span, trigger?: Span, half?: boolean, underfoot?: boolean, next?: Span, like?: {of: string, thing: number}}} TrapRow `next` is the next round's harm, of a trap that holds whom it catches */
/** @typedef {{at: Span, held: string[]}} KeyRow */
/** @typedef {{kind: string, name?: Span, hidden?: boolean, copies?: Span, trap?: TrapRow, use?: Span, like?: {of: string, thing: number}, once?: boolean, table?: string, shows?: number[], lock?: {key?: string|string[]}, holds?: HoldRow[]}} ThingRow */
/** @typedef {{name: string, cost: number, weight6: number, item: string|null, gear: boolean, magic: boolean}} Good */
/** @typedef {{layer: string, count: number, coin: string|null, good: Good|null}} HoldRead */
/** @typedef {{text: string, save: string, damage: string, rider: string, trigger: string, half: boolean, underfoot: boolean, holds: boolean, growth: string, like: {of: string, thing: number}|null}} TrapRead */
/** @typedef {{kind: string, name: string, hidden: boolean, trap: TrapRead|null, use: string, like: {of: string, thing: number}|null, once: boolean, table: string, shows: number[], lock: {key?: string|string[]}|null, holds: HoldRead[]}} ThingRead  One thing of a place, ready to write. */

/** The coins a row may name, and the copper each is worth where a price is stated in it. */
const COINS = Object.freeze({ cp: 1, sp: 10, ep: null, gp: 100, pp: null });

/** The coins a page spells out, by the `printKey` of the words. */
const COIN_WORDS = byPrintKey({ "copper": "cp", "silver": "sp", "electrum": "ep", "gold": "gp", "platinum": "pp", "copper pieces": "cp", "silver pieces": "sp", "electrum pieces": "ep", "gold pieces": "gp", "platinum pieces": "pp" });

/** The copper to one gold: a price is kept to the coin. */
const CP_PER_GP = 100;

/** @type {Set<string>} */
const KINDS = new Set(Object.values(THING_KINDS));

/**
 * The characters a span holds, trimmed at neither end, else null.
 * @type {(text: string, span: unknown) => string|null}
 */
export function wordsAt(text, span) {
  if (!Array.isArray(span) || span.length !== 2 || !span.every(Number.isInteger)) return null;
  const from = Number(span[0]);
  const to = Number(span[1]);
  if (from < 0 || from >= to || to > text.length) return null;
  const part = text.slice(from, to);
  // A name starts and ends on a whole word.
  return part === part.trim() && !/[\p{L}\p{N}]{2}/u.test(`${text[from - 1] ?? " "}${part[0]}`) && !/[\p{L}\p{N}]{2}/u.test(`${part.at(-1)}${text[to] ?? " "}`) ? part : null;
}

/**
 * Whether a unit's letters stand after a position, a space between them allowed, with no letter after.
 * @type {(text: string, at: number, unit: string) => boolean}
 */
function unitAfter(text, at, unit) {
  const from = text[at] === " " ? at + 1 : at;
  return text.slice(from, from + unit.length) === unit && !/\p{L}/u.test(text[from + unit.length] ?? "");
}

/**
 * Whether a coin row's coin stands on the page: its words at `unit`, else its letters after the count.
 * @type {(text: string, at: Span, row: HoldRow) => boolean}
 */
const coinStands = (text, at, { coin = "", unit }) =>
  unit ? COIN_WORDS.get(printKey(wordsAt(text, unit) ?? "")) === coin : unitAfter(text, at[1], coin);

/**
 * A whole count: a figure, or a word for one.
 * @type {(text: string, span: Span) => number|null}
 */
function countAt(text, span) {
  const n = /** @type {number|null} */ (amountOf(text, span));
  return Number.isInteger(n) ? n : null;
}

/**
 * A price in gold, or null where no figure stands before its coin.
 * @type {(text: string, record: Record<string, Span>) => number|null}
 */
function priceAt(text, record) {
  const [priced, ...rest] = Object.entries(record);
  if (!priced) return null;
  const [unit, span] = priced;
  const worth = /** @type {Record<string, number|null>} */ (COINS)[unit];
  const n = worth && !rest.length ? /** @type {number|null} */ (amountOf(text, span)) : null;
  return n === null || !worth || !unitAfter(text, span[1], unit) ? null : (n * worth) / CP_PER_GP;
}

/**
 * One good's weight in sixths of a stone, 0 where the row states none; null where it does not prove.
 * @type {(weight: HoldRow["weight"], text: string) => number|null}
 */
function weightAt(weight, text) {
  if (!weight) return 0;
  const amount = /** @type {{n: number, unit: number}|null} */ (unitAmount(text, weight, WEIGHT_UNITS));
  const per = weight.per ? countAt(text, weight.per) : 1;
  return amount === null || per === null ? null : (amount.n * amount.unit) / per;
}

/**
 * One figure to two places.
 * @type {(n: number) => number}
 */
const toCoin = (n) => Math.round(n * CP_PER_GP) / CP_PER_GP;

/**
 * A name as an item carries it: the printed words, the first in capitals.
 * @type {(words: string) => string}
 */
const titled = (words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/**
 * One row of what a thing holds, or the word for what does not prove.
 * @param {HoldRow} row
 * @param {string} text
 * @returns {HoldRead|string}
 */
function holdAt(row, text) {
  const layer = row.layer ?? LAYER_NAMES[0];
  if (!layer || !LAYER_NAMES.includes(layer)) return "layer is no search";
  if (row.coin !== undefined) {
    const count = row.at ? countAt(text, row.at) : null;
    if (!(row.coin in COINS) || count === null || !row.at || !coinStands(text, row.at, row)) return "coin holds no count, or neither its letters nor its words";
    return { layer, count, coin: row.coin, good: null };
  }
  const name = wordsAt(text, row.good);
  if (name === null) return "good is no whole words";
  const count = row.at === undefined ? 1 : countAt(text, row.at);
  if (count === null) return "at holds no count";
  const cost = row.cost === undefined ? 0 : priceAt(text, row.cost);
  if (cost === null) return "cost holds no figure before its coin";
  const weight = weightAt(row.weight, text);
  if (weight === null) return "weight holds no amount before its unit, or no count it is for";
  const share = (/** @type {"cost"|"weight"} */ figure) => (row.lot === true || row.lot === figure ? count : 1);
  const good = { name: titled(name), cost: toCoin(cost / share("cost")), weight6: toCoin(weight / share("weight")), item: row.item ?? null, gear: row.gear === true, magic: row.magic === true };
  return { layer, count, coin: null, good };
}

/**
 * The dice a held trap's harm grows by each round; null where the two rounds throw different dice.
 * @param {string} first
 * @param {string} next "" for a trap that holds nobody
 */
function growthOf(first, next) {
  if (!next) return "";
  const [[a = "", die = ""] = [], [b = "", same = ""] = []] = [first, next].map((dice) => dice.split("d"));
  const more = Number(b) - Number(a);
  return die && die === same && more > 0 ? `${more}d${die}` : null;
}

/**
 * The dice a span prints, or its plain number of points; "" for no span, null where it holds neither.
 * @type {(text: string, span: Span | undefined) => string|null}
 */
const harmAt = (text, span) =>
  span === undefined ? "" : /** @type {string|null} */ (diceExpression(text.slice(...span).toLowerCase(), 0, span[1] - span[0])) ?? countAt(text, span)?.toString() ?? null;

/**
 * What a trap's row states, or the word for what does not prove.
 * @param {TrapRow} row
 * @param {string} text
 * @returns {TrapRead|string}
 */
function trapAt(row, text) {
  const printed = wordsAt(text, row.text);
  if (printed === null) return "text is no whole words";
  if (row.save !== undefined && !SAVE_KINDS.includes(row.save)) return "save is no save";
  const damage = harmAt(text, row.damage);
  const next = harmAt(text, row.next);
  const rider = row.rider === undefined ? "" : wordsAt(text, row.rider);
  const trigger = row.trigger === undefined ? "" : wordsAt(text, row.trigger);
  const growth = damage === null || next === null ? null : growthOf(damage, next);
  if (damage === null || growth === null || rider === null || trigger === null) return "damage, rider or trigger does not hold";
  return { text: printed, save: row.save ?? "", damage, rider, trigger, half: row.half === true, underfoot: row.underfoot === true, holds: Boolean(next), growth, like: row.like ?? null };
}

/**
 * A trap whose page says it works as another entry's does, with that one's harm: its own words, and what springs it where it says.
 * @param {TrapRead} own
 * @param {TrapRead|null|undefined} other
 * @returns {TrapRead}
 */
export const trapLike = (own, other) => (other ? { ...other, text: own.text, trigger: own.trigger || other.trigger, underfoot: own.underfoot, like: null } : own);

/**
 * What a row states of its fixture's use, blank where it states none; null where its words do not hold, or where it is no fixture or none that is used.
 * @param {ThingRow} row
 * @param {string} text
 * @returns {Pick<ThingRead, "use"|"like"|"once"|"table"|"shows">|null}
 */
function useAt({ kind, use: span, like, once = false, table = "", shows = [] }, text) {
  const use = span === undefined ? "" : wordsAt(text, span);
  const isUsed = Boolean(use) || like !== undefined;
  const states = isUsed || once || table !== "" || shows.length > 0;
  return use === null || (states && !(isUsed && kind === THING_KINDS.FIXTURE)) ? null : { use, like: like ?? null, once, table, shows };
}

/**
 * One row read over the text: the things it stands for (none where the thing itself does not prove) and what does not prove.
 * @param {ThingRow} row
 * @param {string} text
 * @returns {{things: ThingRead[], problems: string[]}}
 */
function thingAt(row, text) {
  const name = row.name === undefined ? "" : wordsAt(text, row.name);
  const copies = row.copies === undefined ? 1 : countAt(text, row.copies);
  const trap = row.trap === undefined ? null : trapAt(row.trap, text);
  if (!KINDS.has(row.kind) || (row.kind === THING_KINDS.TRAP) !== (trap !== null)) return { things: [], problems: ["kind is no thing's, or a trap states no trap"] };
  if (name === null || copies === null) return { things: [], problems: ["name or copies does not hold"] };
  const used = useAt(row, text);
  if (used === null) return { things: [], problems: ["use does not hold, or stands on no fixture"] };
  if (typeof trap === "string") return { things: [], problems: [`trap ${trap}`] };
  if (row.lock && row.kind !== THING_KINDS.CONTAINER) return { things: [], problems: ["lock stands on no container"] };
  const read = (row.holds ?? []).map((hold) => holdAt(hold, text));
  const problems = read.flatMap((hold, i) => (typeof hold === "string" ? [`hold ${i} ${hold}`] : []));
  const holds = read.filter((hold) => typeof hold !== "string");
  const thing = { kind: row.kind, name: titled(name), hidden: row.hidden === true, trap, ...used, lock: row.lock ?? null, holds };
  return { things: Array.from({ length: copies }, () => thing), problems };
}

/**
 * What is wrong with an entry's `things` against its text, naming the row and never a word; empty for a sound list.
 * @param {ThingRow[]} things
 * @param {string} text `descriptionText` of the executed description
 * @returns {string[]}
 */
export function thingsProblems(things, text) {
  if (!Array.isArray(things) || !things.length) return ["things is no list"];
  return things.flatMap((row, i) => thingAt(row, text).problems.map((problem) => `thing ${i}: ${problem}`));
}

/**
 * The things a keyed place's row states, read over its text; a part that does not prove is left out and noted.
 * @param {{things?: ThingRow[]}|undefined} entry the cookbook entry
 * @param {string} text `descriptionText` of the executed description
 * @param {string} id the entry's cookbook id, for its blank note
 * @returns {ThingRead[]}
 */
export function statedThings(entry, text, id) {
  return (entry?.things ?? []).flatMap((row, i) => {
    const { things, problems } = thingAt(row, text);
    for (const problem of problems) noteBlank(id, `thing ${i}: ${problem} at its stated position, left out`);
    return things;
  });
}

/** @type {(row: KeyRow, text: string) => {name: string, held: string[]}|null} */
const keyAt = ({ at, held }, text) => {
  const name = wordsAt(text, at);
  return name && Array.isArray(held) && held.length && held.every((id) => typeof id === "string" && id) ? { name: titled(name), held } : null;
};

/**
 * What is wrong with an entry's `keys` against its text, naming the row and never a word; empty for a sound list.
 * @param {KeyRow[]} keys
 * @param {string} text `descriptionText` of the executed description
 * @returns {string[]}
 */
export const keysProblems = (keys, text) =>
  (Array.isArray(keys) && keys.length ? keys.flatMap((row, i) => (keyAt(row, text) ? [] : [`key ${i}: at does not hold, or held names nobody`])) : ["keys is no list"]);

/**
 * The keys a keyed place's row puts in somebody's hands, read over its text; one that does not prove is left out and noted.
 * @param {{keys?: KeyRow[]}|undefined} entry the cookbook entry
 * @param {string} text `descriptionText` of the executed description
 * @param {string} id the entry's cookbook id, for its blank note
 * @returns {{name: string, held: string[]}[]}
 */
export const statedKeys = (entry, text, id) => (entry?.keys ?? []).flatMap((row, i) => {
  const key = keyAt(row, text);
  if (!key) noteBlank(id, `key ${i} does not hold at its stated position, left out`);
  return key ?? [];
});

/**
 * What a thing states of itself: its name and what using it does, or for a trap, which its item names, whether it waits
 * for a hand (`handled`) or goes off under a step. A locked container's keys are the caller's to find.
 * @type {(thing: Pick<ThingRead, "name"|"trap"|"use"> & Partial<Pick<ThingRead, "lock"|"once">>, keys?: object[]) => {name?: string, use?: {on: boolean, text: string, once?: boolean}, lock?: {locked: boolean, keys: object[]}, handled?: boolean}}
 */
export const thingParams = ({ name, trap, use, once, lock }, keys = []) => (trap ? { handled: !trap.underfoot } : { ...(name && { name }), ...(use && { use: { on: true, text: use, ...(once && { once }) } }), ...(lock && { lock: { locked: true, keys } }) });
