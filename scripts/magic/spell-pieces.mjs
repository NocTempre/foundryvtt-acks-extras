// @ts-check
/**
 * What each chosen row of a spell's build does when the spell is cast (JJ pp. 339-363): a build made into
 * the spell's own effect rows and its target, range, duration and save. A row names a piece and carries the
 * numbers its words print, so no figure stands here. Foundry-free.
 */
import { BUILD_PARTS } from "./spell-cost.mjs";
import { splitList } from "./spell-logic.mjs";
import { BUILD_ORIGIN } from "../lib/magic-vocab.mjs";

/** @typedef {import("./spell-cost.mjs").BuildPart} BuildPart */
/** @typedef {import("./spell-cost.mjs").BuildRow} BuildRow */
/** @typedef {Record<string, unknown>} EffectRow one row of the spell's effects (`effectField`) */
/** @typedef {string | number | null} PieceNumber dice as they are written, or a figure */
/** @typedef {{model?: string, count?: object | null, area?: Record<string, unknown> | null, filters?: string[], beholding?: boolean, delivery?: boolean, rare?: boolean, hdPool?: object, hdBelow?: object, near?: PieceNumber}} Aim */
/** @typedef {{field: Record<string, unknown>, own?: {value: PieceNumber, unit: string, perLevel: boolean}, repeats?: boolean, untilSave?: boolean}} Lasting */

/**
 * @typedef {object} Piece
 * @property {BuildPart} part
 * @property {string[]} numbers what each of its numbers is, in the order the chart's words print them
 * @property {"damage" | "condition" | "element" | "creature" | "filter"} [kind] what its kind names
 * @property {{id: string, key: string}} [like] the imported spell whose row its numbers are prefilled from, where the chart's words print none
 * @property {string[]} [filters] the only kinds of creature its effect may land on
 * @property {(numbers: PieceNumber[], kind: string[]) => EffectRow} [row] an effect row of its own
 * @property {(row: EffectRow, numbers: PieceNumber[]) => void} [change] what it changes on each damage row it works on
 * @property {(aim: Aim, numbers: PieceNumber[], kind: string[]) => void} [aim]
 * @property {(numbers: PieceNumber[]) => Lasting} [lasting]
 * @property {boolean} [either] whether dice its words print one after another are each a choice
 * @property {string} [save] the save effect it gives
 * @property {boolean} [exempts] whether its number is the Hit Dice under which no save is thrown
 * @property {boolean} [worsens] whether its number is a penalty to the save, which the caster turns on at the cast
 * @property {"self" | "near" | "far"} [reach]
 * @property {"feet" | "miles"} [unit] what a far reach is counted in, feet unless it says
 * @property {boolean} [eachLevel] whether a far reach is as many again for each caster level
 * @property {(numbers: PieceNumber[]) => Record<string, unknown>} [casting] the time the spell takes to cast
 * @property {boolean} [line] whether the cast cannot carry it out, so its words go on the card
 * @property {boolean} [harms] whether it is one of the effects the chart holds to a saving throw
 * @property {boolean} [asked] whether its words go on the card as what the caster must meet or choose
 */

const flat = (/** @type {PieceNumber} */ n) => ({ kind: "flat", flat: typeof n === "number" ? n : null });
/** As many for each caster level. */
const PER_LEVEL = Object.freeze({ kind: "perLevel", base: 1, per: 1 });
const eachLevel = () => ({ ...PER_LEVEL });
const perLevel = (/** @type {PieceNumber} */ n) => (typeof n === "number" ? { kind: "perLevel", base: n, per: n } : flat(null));
/** The last caster level a stepped count is written out to; a figure past a class's levels, not a rule's. */
const LAST_LEVEL = 36;

/**
 * So many at the first caster level and `more` for every `every` levels past it, as a ladder.
 * @param {PieceNumber[]} numbers
 * @returns {object}
 */
function stepped([first = null, more = null, every = null]) {
  if (typeof first !== "number" || typeof more !== "number" || typeof every !== "number" || every < 1) return flat(null);
  const rungs = Math.floor((LAST_LEVEL - 1) / every) + 1;
  return { kind: "breakpoints", breakpoints: Array.from({ length: rungs }, (_, i) => ({ atLevel: 1 + i * every, value: first + i * more })) };
}

/**
 * An area read off its numbers.
 * @param {string} shape
 * @param {"diameter" | "length" | "radius"} measure
 * @param {("size" | "width" | "height")[]} fields
 * @returns {NonNullable<Piece["aim"]>}
 */
const area = (shape, measure, fields) => (aim, numbers) => {
  aim.model = "area";
  aim.area = { shape, measure, ...Object.fromEntries(fields.map((field, i) => [field, field === "height" ? (numbers[i] ?? null) : flat(numbers[i] ?? null)])) };
};
const creatures = (/** @type {(numbers: PieceNumber[]) => object} */ count) => (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ numbers) => {
  aim.model ??= "creature";
  aim.count = count(numbers);
};
const condition = (/** @type {string} */ lasts) => (/** @type {PieceNumber[]} */ _numbers, /** @type {string[]} */ kind) => ({ type: "conditionGrant", conditions: kind, lasts });
const thrown = (/** @type {Aim} */ aim) => {
  aim.delivery = true;
};
const objects = (/** @type {Aim} */ aim) => {
  aim.filters = ["object"];
};
/** Holds a damage row to so many dice; a blank most deals nothing rather than every die. */
const capped = (/** @type {EffectRow} */ row, /** @type {PieceNumber[]} */ [most = null]) => {
  row["max"] = flat(most);
  if (most === null) row["unread"] = ["max"];
};
/**
 * A lasting of so many of a unit, or of as many for each caster level.
 * @param {string} unit
 * @param {{perLevel?: boolean, repeats?: boolean}} [how]
 * @returns {NonNullable<Piece["lasting"]>}
 */
const lastingFor = (unit, { perLevel: each = false, repeats = true } = {}) => ([value = null]) => ({ field: { shape: each ? "perLevel" : "fixed", value, unit }, own: { value, unit, perLevel: each }, ...(repeats ? { repeats } : {}) });
const pool = (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ [each = null, across]) => {
  aim.model = "hdPool";
  aim.hdPool = perLevel(each);
  if (across !== undefined) aim.near = across;
};
/** One creature for each caster level, all within so many feet. */
const gathered = (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ [, across = null]) => {
  creatures(eachLevel)(aim, []);
  aim.near = across;
};
/** What the caster learns is told by the table; the cast says what was asked and keeps its time. */
const learns = () => ({ type: "detect", appliesTo: "area", lasts: "duration" });
/** What lies within range is found by the table, so nothing is targeted. */
const found = (/** @type {Aim} */ aim) => {
  aim.model ??= "special";
};
/** Any number of creatures; a count thrown for is the table's to throw. */
const some = (/** @type {Aim} */ aim) => {
  aim.model ??= "creature";
};
const slain = () => ({ type: "slay", lasts: "instant" });
const onlyKind = (/** @type {Aim} */ aim, /** @type {PieceNumber[]} */ _numbers, /** @type {string[]} */ kind) => {
  aim.filters = [...new Set([...(aim.filters ?? []), ...kind])];
};

/**
 * The ground around one target; around each of several it stays a line on the card, since a cast places one area.
 * @type {NonNullable<Piece["aim"]>}
 */
function ringed(aim, numbers) {
  if (!aim.count || Reflect.get(aim.count, "flat") === 1) area("sphere", "radius", ["size"])(aim, numbers, []);
}

/**
 * Every piece by its name: a chart's row names one, and the sheet offers those of the row's own part.
 * @type {Readonly<Record<string, Piece>>}
 */
export const PIECES = Object.freeze({
  damageLevel: { part: "effect", numbers: ["dice"], kind: "damage", row: ([dice = ""]) => ({ type: "damage", roll: String(dice ?? ""), value: eachLevel(), lasts: "instant" }) },
  conditionHeld: { part: "effect", numbers: [], kind: "condition", harms: true, row: condition("duration") },
  conditionNow: { part: "effect", numbers: [], kind: "condition", harms: true, row: condition("instant") },
  ignites: { part: "effect", numbers: [], row: () => ({ type: "ignite", lasts: "instant" }) },
  breaksItem: { part: "effect", numbers: [], row: () => ({ type: "destroyItem" }) },
  slows: { part: "effect", numbers: [], line: true, row: () => ({ type: "movement", lasts: "duration" }) },
  conditionEnds: { part: "effect", numbers: [], kind: "condition", row: (_numbers, kind) => ({ type: "conditionRemove", conditions: kind, lasts: "instant", appliesTo: "recipient" }) },
  // The condition is written; what the words say beside it is told.
  conditionHeldAnd: { part: "effect", numbers: [], kind: "condition", harms: true, line: true, row: condition("duration") },
  conditionNowAnd: { part: "effect", numbers: [], kind: "condition", harms: true, line: true, row: condition("instant") },
  slays: { part: "effect", numbers: [], harms: true, row: slain },
  // Every undead is slain, so which of them it is for is told.
  slaysUndead: { part: "effect", numbers: [], line: true, filters: ["undead"], row: slain },
  // A record on each target that fails its save, whose words the table carries out.
  afflicts: { part: "effect", numbers: [], harms: true, line: true, row: () => ({ type: "curse", lasts: "duration" }) },
  // A record on each target that fails its save. No curse, since a dispelling must end it.
  altersMind: { part: "effect", numbers: [], harms: true, line: true, row: () => ({ type: "transform", lasts: "duration" }) },
  animates: { part: "effect", numbers: [], kind: "creature", row: (_numbers, [ref = ""]) => ({ type: "summon", ref, control: "obedient", controlEnd: "gone" }) },
  temporaryHp: { part: "effect", numbers: ["dice", "bonusLevel"], like: { id: "def.spell.necromanticPotence", key: "potence" }, row: ([dice = "", more = null]) => ({ type: "heal", healKind: "temporary", roll: String(dice ?? ""), rollBonus: perLevel(more), lasts: "duration", appliesTo: "recipient" }) },
  structure: { part: "effect", numbers: [], line: true, row: () => ({ type: "structural", lasts: "instant" }) },
  damageMost: { part: "effect", numbers: ["dice"], change: capped },
  damageOpen: { part: "effect", numbers: [] },
  timesUndead: { part: "effect", numbers: ["times"], change: (row, [times = null]) => { row["timesVs"] = { times, kinds: ["undead"] }; } },
  elemental: { part: "effect", numbers: [], kind: "element" },
  discerns: { part: "effect", numbers: [], line: true, row: learns },
  locates: { part: "effect", numbers: [], line: true, row: learns },
  sensesAfar: { part: "effect", numbers: [], line: true, row: learns },
  castTurns: { part: "effect", numbers: ["turns"], casting: ([value = null]) => ({ shape: "timed", value, unit: "turns" }) },
  effectAsked: { part: "effect", numbers: [], asked: true },
  effectByHand: { part: "effect", numbers: [], line: true },

  creatures: { part: "target", numbers: ["count"], aim: creatures(([n = null]) => flat(n)) },
  creaturesLevel: { part: "target", numbers: [], aim: creatures(eachLevel) },
  creaturesNear: { part: "target", numbers: ["each", "diameter"], aim: gathered, asked: true },
  hdLevel: { part: "target", numbers: ["hdLevel"], aim: pool },
  hdLevelNear: { part: "target", numbers: ["hdLevel", "diameter"], aim: pool, asked: true },
  // A pool thrown for is the table's to throw, so its figure stays blank.
  hdTotal: { part: "target", numbers: ["hd"], aim: (aim, [n = null]) => { Object.assign(aim, { model: "hdPool", hdPool: flat(n) }); } },
  creaturesRolled: { part: "target", numbers: ["dice"], either: true, aim: some, asked: true },
  hdRolled: { part: "target", numbers: ["dice"], either: true, aim: (aim) => { aim.model = "hdPool"; }, asked: true },
  creaturesStep: { part: "target", numbers: ["count", "more", "every"], aim: creatures(stepped) },
  sphere: { part: "target", numbers: ["diameter"], aim: area("sphere", "diameter", ["size"]) },
  cube: { part: "target", numbers: ["length", "width", "height"], aim: area("cube", "length", ["size", "width", "height"]) },
  cylinder: { part: "target", numbers: ["diameter", "height"], aim: area("cylinder", "diameter", ["size", "height"]) },
  line: { part: "target", numbers: ["length", "width"], aim: area("line", "length", ["size", "width"]) },
  cone: { part: "target", numbers: ["length", "width"], aim: area("cone", "length", ["size", "width"]) },
  cloud: { part: "target", numbers: ["length", "width", "height"], aim: area("cloud", "length", ["size", "width", "height"]) },
  around: { part: "target", numbers: ["radius"], aim: ringed, asked: true },
  beheld: { part: "target", numbers: [], aim: (aim) => { aim.beholding = true; } },
  hdUnder: { part: "target", numbers: ["hd"], aim: (aim, [n = null]) => { aim.hdBelow = flat(n); } },
  onlyKind: { part: "target", numbers: [], kind: "filter", aim: onlyKind },
  onlyKindAsked: { part: "target", numbers: [], kind: "filter", aim: onlyKind, asked: true },
  onlyTypeAsked: { part: "target", numbers: [], asked: true },
  onlyMoral: { part: "target", numbers: [], asked: true },
  alsoUndead: { part: "target", numbers: [], asked: true },
  fewestFirst: { part: "target", numbers: [], asked: true },
  objects: { part: "target", numbers: [], aim: objects },
  objectsAsked: { part: "target", numbers: [], aim: objects, asked: true },
  attack: { part: "target", numbers: [], aim: thrown },
  attackByHand: { part: "target", numbers: [], aim: thrown, line: true },
  attackRare: { part: "target", numbers: [], aim: (aim) => { aim.rare = true; }, line: true },
  inRange: { part: "target", numbers: [], aim: found },
  inRangeAsked: { part: "target", numbers: [], aim: found, asked: true },
  targetAsked: { part: "target", numbers: [], asked: true },
  targetByHand: { part: "target", numbers: [], line: true },

  instant: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "instantaneous" } }) },
  rounds: { part: "duration", numbers: ["rounds"], lasting: lastingFor("rounds", { repeats: false }) },
  roundsLevel: { part: "duration", numbers: ["rounds"], lasting: lastingFor("rounds", { perLevel: true }) },
  turns: { part: "duration", numbers: ["turns"], lasting: lastingFor("turns") },
  turnsRolled: { part: "duration", numbers: ["dice"], either: true, lasting: ([dice = null]) => ({ field: { shape: "dice", dice: String(dice ?? ""), unit: "turns" }, repeats: true }) },
  turnsLevel: { part: "duration", numbers: ["turns"], lasting: lastingFor("turns", { perLevel: true }) },
  hours: { part: "duration", numbers: ["hours"], lasting: lastingFor("hours") },
  hoursLevel: { part: "duration", numbers: ["hours"], lasting: lastingFor("hours", { perLevel: true }) },
  days: { part: "duration", numbers: ["days"], lasting: lastingFor("days") },
  concentration: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "concentration", concentration: "mobile" }, repeats: true }) },
  concentrationStill: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "concentration", concentration: "stationary" }, repeats: true }) },
  concentrationMost: { part: "duration", numbers: ["rounds"], lasting: ([n = null]) => ({ field: { shape: "concentrationMax", concentration: "mobile", value: n, unit: "rounds", maxPerLevel: true }, own: { value: n, unit: "rounds", perLevel: true }, repeats: true }) },
  concentrationSave: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "concentration", concentration: "mobile" }, repeats: true, untilSave: true }) },
  untilSave: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "indefinite" }, repeats: true, untilSave: true }) },
  // How often the save comes again turns on the creature, so the table keeps it.
  untilSaveAsked: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "indefinite" }, repeats: true }), asked: true },
  perpetual: { part: "duration", numbers: [], lasting: () => ({ field: { shape: "perpetual" }, repeats: true }) },
  durationByHand: { part: "duration", numbers: [], line: true },

  self: { part: "range", numbers: [], reach: "self" },
  near: { part: "range", numbers: ["feet"], reach: "near" },
  feet: { part: "range", numbers: ["feet"], reach: "far" },
  miles: { part: "range", numbers: ["miles"], reach: "far", unit: "miles" },
  milesLevel: { part: "range", numbers: ["miles"], reach: "far", unit: "miles", eachLevel: true },
  rangeByHand: { part: "range", numbers: [], line: true },

  saveNone: { part: "save", numbers: [], save: "none" },
  saveHalf: { part: "save", numbers: [], save: "half" },
  saveNegates: { part: "save", numbers: [], save: "negates" },
  saveNegatesAsked: { part: "save", numbers: [], save: "negates", asked: true },
  saveNegatesFrom: { part: "save", numbers: ["hd"], save: "negates", exempts: true },
  saveWorse: { part: "save", numbers: ["penalty"], worsens: true, asked: true },
  saveWorseAlone: { part: "save", numbers: ["penalty"], worsens: true, asked: true },
  saveByHand: { part: "save", numbers: [], line: true },

  source: { part: "source", numbers: [] },
});

/** The save a type of spell asks of its targets, where the book names one for the type (JJ p. 339). */
const SAVE_OF = Object.freeze({ blast: "blast", death: "death" });
/** The conditions of an enchantment that its targets throw Paralysis against, where any other is thrown against as a spell (RR pp. 199-248). */
const PARALYZING = Object.freeze(["frightened", "mesmerized", "paralyzed", "slumbering"]);

const pieceOf = (/** @type {BuildRow} */ row) => (Object.hasOwn(PIECES, row.piece) ? /** @type {Piece} */ (PIECES[row.piece]) : null);

/**
 * The numbers a row carries, as they are typed: one between each two commas, a figure as a number and dice as they stand.
 * @param {string} text
 * @returns {PieceNumber[]}
 */
export const numbersOf = (text) => splitList(text).map((/** @type {string} */ part) => (Number.isFinite(Number(part)) ? Number(part) : part));

/**
 * The choices a chart's row stands for: one for each piece, dice, condition or creature its words offer, else itself.
 * @param {{piece?: string, numbers?: string, kind?: string}} row
 * @returns {{piece: string, numbers: string, kind: string, of: string}[]} `of` is the one it is, blank where the row is a single choice
 */
export function variantsOf({ piece = "", numbers = "", kind = "" }) {
  const pieces = splitList(piece);
  if (pieces.length > 1) {
    const printed = splitList(numbers);
    // Where each piece reads one of the numbers printed, each takes its own.
    const apart = printed.length === pieces.length && pieces.every((/** @type {string} */ of) => PIECES[of]?.numbers.length === 1);
    return pieces.map((/** @type {string} */ of, /** @type {number} */ i) => ({ piece: of, numbers: apart ? (printed[i] ?? "") : numbers, kind, of }));
  }
  const listed = Object.hasOwn(PIECES, piece) ? PIECES[piece] : undefined;
  const many = { damage: numbers, condition: kind, element: "", creature: kind, filter: kind };
  const dice = listed?.either === true;
  const offered = listed?.kind ? splitList(many[listed.kind]) : [];
  const by = dice ? splitList(numbers).filter((/** @type {string} */ part) => Number.isNaN(Number(part))) : offered;
  if (by.length < 2) return [{ piece, numbers, kind, of: "" }];
  return by.map((/** @type {string} */ of) => (dice || listed?.kind === "damage" ? { piece, numbers: of, kind, of } : { piece, numbers, kind: of, of }));
}

/**
 * The rows of one part that work on an effect: those that name it, and those that name none of the effects.
 * @param {BuildRow[]} rows
 * @param {ReadonlySet<string>} effects
 * @param {string} key
 */
const workingOn = (rows, effects, key) => rows.filter(({ to }) => to === key || !effects.has(to));

/** Stands in for a part the build has no row of. */
const NO_ROW = Object.freeze({ key: "", part: "", label: "", figure: null, times: false, to: "", piece: "", numbers: "", kind: "" });

const reachOf = (/** @type {BuildRow[]} */ rows) => rows.find((row) => pieceOf(row)?.reach);

/**
 * What a set of target rows aims at.
 * @param {BuildRow[]} rows
 * @returns {Aim}
 */
function aimOf(rows) {
  /** @type {Aim} */
  const aim = {};
  const aimed = rows.filter((row) => row.part === "target");
  // What stands around a target is read once the targets are counted.
  for (const row of aimed.toSorted((a, b) => Number(a.piece === "around") - Number(b.piece === "around"))) pieceOf(row)?.aim?.(aim, numbersOf(row.numbers), splitList(row.kind));
  if (aim.model === "creature" && aim.filters?.includes("object")) aim.model = "object";
  // What reaches several creatures about the caster, with no throw, is an aura (JJ p. 345).
  if (aim.near !== undefined && aim.model === "creature" && !aim.delivery && pieceOf(reachOf(rows) ?? NO_ROW)?.reach === "near") area("sphere", "diameter", ["size"])(aim, [aim.near], []);
  return aim;
}

/** The kinds an enchantment is held to: the living, unless its build names what does not live (JJ p. 348). */
function livingOnly(/** @type {string[]} */ filters, /** @type {BuildRow[]} */ rows) {
  const unliving = rows.some(({ piece }) => piece === "alsoUndead") || filters.some((kind) => ["dead", "undead", "enchanted", "object", "structure"].includes(kind));
  return unliving ? filters : [...new Set([...filters, "living"])];
}

/** The time the spell takes to cast, where a row says. */
function castingOf(/** @type {BuildRow[]} */ rows) {
  const row = rows.find((one) => pieceOf(one)?.casting);
  return (row && pieceOf(row)?.casting?.(numbersOf(row.numbers))) ?? null;
}

/**
 * The duration row an effect lasts by: of several, the one that is no concentration, which says how long what it made stands.
 * @param {BuildRow[]} rows
 * @returns {BuildRow | undefined}
 */
function lastingRow(rows) {
  const timed = rows.filter((row) => pieceOf(row)?.lasting);
  return timed.find((row) => !String(pieceOf(row)?.lasting?.([]).field["shape"]).startsWith("concentration")) ?? timed[0];
}

/**
 * @param {BuildRow[]} rows
 * @returns {Lasting | null} how long they last
 */
function lastingOf(rows) {
  const row = lastingRow(rows);
  return (row && pieceOf(row)?.lasting?.(numbersOf(row.numbers))) ?? null;
}

const saveOf = (/** @type {BuildRow[]} */ rows) => rows.map((row) => pieceOf(row)?.save).find(Boolean) ?? "";

/**
 * How an effect lasts under a duration: its damage comes again each round of one that runs on, and what ends on a save asks it again.
 * @param {EffectRow} row
 * @param {Lasting | null} lasting the effect's own
 * @param {{own: boolean, area: boolean}} at whether that is another than the spell's, and whether it meets all an area holds
 */
function lastUnder(row, lasting, { own, area: wide }) {
  if (!lasting) return;
  if (row["type"] === "damage" && lasting.repeats) {
    // One creature is chosen anew each round; an area's are met on their own turns.
    const met = wide ? { recurAt: "bearerStart" } : { recurAt: "casterTurn", recurTarget: "pick" };
    Object.assign(row, { lasts: "duration", recur: "eachRound", ...(lasting.untilSave ? { recurAt: "casterTurn", recurSave: "row" } : met) });
  }
  if (row["type"] !== "conditionGrant" || row["lasts"] !== "duration") return;
  if (lasting.untilSave) Object.assign(row, { recur: "laterRounds", recurAt: "bearerEnd", recurSave: "row" });
  else if (own && lasting.own) Object.assign(row, { lasts: "own", lastsFor: lasting.own });
}

/**
 * An attack throw rolls each of its hits whole, so the count of dice moves off the count of throws, which is the targets'.
 * @param {EffectRow} row
 * @param {Aim} aim
 */
function throwDamage(row, aim) {
  const { value, max } = row;
  row["throwDice"] = value;
  if (max) row["throwDiceMax"] = max;
  delete row["max"];
  row["value"] = aim.count ?? flat(null);
}

/**
 * A damage row's types, and what each modifier that works on it changes.
 * @param {EffectRow} row
 * @param {BuildRow} chosen
 * @param {BuildRow[]} works
 */
function dealt(row, chosen, works) {
  row["damage"] = splitList(chosen.kind);
  for (const work of works) pieceOf(work)?.change?.(row, numbersOf(work.numbers));
}

/**
 * How a hit is thrown for: by touch or from afar.
 * @param {BuildRow[]} works
 */
const throwOf = (works) => (works.some((row) => pieceOf(row)?.reach === "near") ? "melee" : "missile");

/**
 * @typedef {object} ComposedSpell
 * @property {EffectRow[]} effects the effect rows, each keyed by its build row
 * @property {Record<string, unknown> | null} target null where no row of the part says
 * @property {Record<string, unknown> | null} range
 * @property {Record<string, unknown> | null} duration
 * @property {{effect: string, kind: string, perTarget: boolean, category: string, exemptBelowHd: object, modifier?: object} | null} save
 * @property {Record<string, unknown> | null} castingTime
 * @property {string[]} elements
 * @property {string[]} byHand the words of each row the cast leaves to the table
 * @property {string[]} blank the words of each row that lacks a number or a kind
 */

const animates = (/** @type {BuildRow} */ row) => pieceOf(row)?.kind === "creature";
/** The kinds an effect may land on: its own, and those its targeting names. */
const kindsOf = (/** @type {BuildRow} */ chosen, /** @type {Aim} */ aim) => [...new Set([...(pieceOf(chosen)?.filters ?? []), ...(aim.filters ?? [])])];

/**
 * How many creatures an animating effect brings: its targets are the dead, so their count is the ceiling. A Hit Dice pool brings at most as many.
 * @param {Aim} aim
 * @returns {EffectRow}
 */
function calledBy({ count, hdPool }) {
  const one = Number(Reflect.get(count ?? {}, "flat") ?? 0);
  return { max: count ?? hdPool ?? null, ...(one > 0 ? { amount: one } : {}) };
}

/**
 * Whether the cast would land an effect on every target where the build does not: one of those an area finds, a kind of creature the spell cannot be held to, or a rare throw alone.
 * @param {BuildRow} chosen
 * @param {Aim} aim
 * @param {{wide: boolean, filters: string[]}} spell
 */
const landsOnAll = (chosen, aim, { wide, filters }) => aim.rare === true || (wide && aim.model !== undefined && aim.model !== "area") || kindsOf(chosen, aim).some((kind) => !filters.includes(kind));

/**
 * The effect row one effect of the build comes to.
 * @param {BuildRow} chosen
 * @param {BuildRow[]} works the rows that work on it
 * @param {{lasting: Lasting | null, wide: boolean, filters: string[]}} spell the spell's own duration, whether it fills an area, and the kinds it is held to
 * @returns {EffectRow | null}
 */
function effectOf(chosen, works, spell) {
  const made = pieceOf(chosen);
  if (!made?.row) return null;
  const aim = aimOf(works);
  if (animates(chosen)) return { ...made.row([], splitList(chosen.kind)), key: keyOf(chosen), ...calledBy(aim) };
  const wide = aim.model === "area";
  // Its words are told instead.
  if (landsOnAll(chosen, aim, spell)) return { type: "limitation", key: keyOf(chosen), appliesTo: "target", saveEffect: "none", note: chosen.label };
  /** @type {EffectRow} */
  const effect = { appliesTo: "target", ...made.row(numbersOf(chosen.numbers), made.kind === "condition" ? splitList(chosen.kind) : []), key: keyOf(chosen), ...(wide ? { appliesTo: "area" } : {}) };
  if (made.kind === "damage") dealt(effect, chosen, works);
  const save = saveOf(works);
  Object.assign(effect, made.line ? { note: chosen.label } : {}, aim.hdBelow ? { hdBelow: aim.hdBelow } : {}, save ? { saveEffect: save } : {});
  if (aim.delivery && !wide && aim.model !== "hdPool") {
    effect["delivery"] = throwOf(works);
    if (made.kind === "damage") throwDamage(effect, aim);
  }
  const lasting = lastingOf(works);
  lastUnder(effect, lasting, { own: !sameLasting(lasting, spell.lasting), area: wide && !aim.count });
  return effect;
}

const sameLasting = (/** @type {Lasting | null} */ one, /** @type {Lasting | null} */ other) => JSON.stringify(one?.field) === JSON.stringify(other?.field);

/** The key of the effect row a build row writes; a register's key never opens so (`REGISTER_KEY`). */
const keyOf = (/** @type {BuildRow} */ row) => `_${row.key}`;

/**
 * @param {BuildRow} row
 * @returns {boolean} whether a row its piece reads a number or a kind from has none
 */
function lacks(row) {
  const piece = pieceOf(row);
  if (!piece) return false;
  return numbersOf(row.numbers).length < piece.numbers.length || (Boolean(piece.kind) && splitList(row.kind).length === 0);
}

/**
 * The spell's target among its effects': an area where one has it, since an area's creatures are found and one target is only picked.
 * @param {Aim[]} aims
 */
const widest = (aims) => aims.find(({ model }) => model === "area") ?? aims.find(({ model }) => model) ?? {};

/** The save an enchantment asks, by the first of its effects that holds a condition. */
const enchantingSave = (/** @type {EffectRow[]} */ made) => (PARALYZING.includes(String([made.find(({ conditions }) => Array.isArray(conditions))?.["conditions"]].flat()[0])) ? "paralysis" : "spell");

/**
 * The spell's own save: what its effects ask, or none.
 * @param {string | undefined} asks
 * @param {{school: string, rows: BuildRow[], written: MadeEffect[]}} of
 */
function savedBy(asks, { school, rows, written }) {
  const exempt = asks ? rows.find((row) => pieceOf(row)?.exempts && forAll(row, written)) : undefined;
  const exemptBelowHd = flat(exempt ? (numbersOf(exempt.numbers)[0] ?? null) : null);
  if (!asks) return { effect: "none", kind: "save", perTarget: false, category: "none", exemptBelowHd };
  const worse = rows.filter((row) => pieceOf(row)?.worsens);
  const [penalty = null] = worse.length === 1 ? numbersOf(worse[0]?.numbers ?? "") : [];
  const category = school === "enchantment" ? enchantingSave(written.flatMap(({ effect }) => (effect ? [effect] : []))) : (/** @type {Record<string, string>} */ (SAVE_OF)[school] ?? "");
  return { effect: asks, kind: "save", perTarget: true, category, exemptBelowHd, ...(typeof penalty === "number" ? { modifier: flat(-Math.abs(penalty)) } : {}) };
}

/** Whether a row works on every effect of the build. */
const forAll = (/** @type {BuildRow} */ row, /** @type {MadeEffect[]} */ written) => written.every(({ works }) => works.includes(row));

/**
 * What the card tells of a row: its words, after the effect it works on where that is one of several.
 * @param {BuildRow} row
 * @param {BuildRow[]} effects
 */
function wordsOf(row, effects) {
  const on = effects.length > 1 ? effects.find(({ key }) => key === row.to) : undefined;
  return on ? `${on.label}: ${row.label}` : row.label;
}

/**
 * A build as what the spell does. A part the build has no row for is null, and is left as the spell has it.
 * @param {import("./spell-cost.mjs").SpellBuild} build
 * @returns {ComposedSpell}
 */
export function composeSpell({ school, rows }) {
  const effects = rows.filter((row) => row.part === "effect" && !row.times);
  const keys = new Set(effects.map(({ key }) => key));
  const works = effects.map(({ key }) => workingOn(rows.filter((row) => row.part !== "effect" || row.times), keys, key));
  const each = works.length > 0 ? works : [rows];
  // The dead an effect animates are found by the table, so what they must be aims the spell at nothing.
  const landing = effects.flatMap((row, i) => (animates(row) ? [] : [{ row, aim: aimOf(works[i] ?? []) }]));
  const aim = effects.length > 0 && landing.length === 0 ? { model: "object" } : widest(landing.length > 0 ? landing.map((one) => one.aim) : each.map(aimOf));
  const lasting = lastingOf(each[clockOf(effects, each)] ?? []);
  const reach = each.map(reachOf).find(Boolean);
  const saves = each.map(saveOf).filter(Boolean);
  const asks = saves.find((effect) => effect !== "none");
  const wide = aim.model === "area";
  const [first = [], ...others] = landing.length > 0 ? landing.map((one) => kindsOf(one.row, one.aim)) : [aim.filters ?? []];
  const filters = first.filter((kind) => others.every((kinds) => kinds.includes(kind)));
  const written = effects.map((row, i) => ({ row, works: works[i] ?? [], effect: effectOf(row, works[i] ?? [], { lasting, wide, filters }) }));
  oneSave(written);
  const made = written.flatMap(({ effect }) => (effect ? [effect] : []));
  // What the cast cannot do stands on its card in the row's own words, and so does a row with no piece.
  const words = new Set(written.filter(({ effect }) => effect?.["type"] === "limitation").map(({ row }) => row));
  const loose = (/** @type {BuildRow} */ row) => words.has(row) || !pieceOf(row) || pieceOf(row)?.line === true || unmet(row, written, { filters, lasting, aim });
  const said = rows.filter((row) => (loose(row) || pieceOf(row)?.asked) && !pieceOf(row)?.row && row.label);
  // A reminder chosen once for each effect is told once.
  const told = [...new Map(said.toReversed().map((row) => [wordsOf(row, effects), row])).values()].toReversed();
  return {
    effects: [...made, ...told.map((row) => ({ type: "limitation", key: keyOf(row), appliesTo: wide ? "area" : "target", saveEffect: "none", note: wordsOf(row, effects) }))],
    target: aim.model ? { model: aim.model, count: wide && aim.near === undefined ? flat(null) : (aim.count ?? flat(null)), countStep: { per: flat(null), every: null }, hdPool: aim.hdPool ?? flat(null), area: aim.area ?? {}, filters: school === "enchantment" ? livingOnly(filters, rows) : filters, beholding: aim.beholding === true } : null,
    range: reach ? rangeOf(reach, each.filter((of) => of.includes(reach)).map(aimOf)) : null,
    duration: lasting?.field ?? null,
    save: saves.length === 0 ? null : savedBy(asks, { school, rows, written }),
    castingTime: castingOf(rows),
    elements: rows.filter((row) => pieceOf(row)?.kind === "element").flatMap((row) => splitList(row.kind)),
    byHand: [...new Set(rows.filter((row) => loose(row) && row.label).map(({ label }) => label))],
    blank: rows.filter(lacks).map(({ label }) => label),
  };
}

/**
 * One throw each round ends all an effect left on a target: damage that waits on the same save as a condition beside it runs while the condition does.
 * @param {MadeEffect[]} written
 */
function oneSave(written) {
  const asks = written.filter(({ effect }) => effect?.["recurSave"] === "row").map((one) => ({ ...one, on: JSON.stringify(aimOf(one.works)) }));
  const held = new Set(asks.filter(({ effect }) => effect?.["type"] === "conditionGrant").map(({ on }) => on));
  for (const { effect, on } of asks) if (effect?.["type"] === "damage" && held.has(on)) Object.assign(effect, { recurAt: "bearerStart", recurSave: "" });
}

/** @typedef {{chosen: BuildRow, works: BuildRow[], aim: Aim, save: string}} Chosen an effect, the rows that work on it, what they aim at and the save they give */

/** An effect its page holds to a saving throw, which the build gives none. */
const unsaved = (/** @type {Chosen} */ { chosen, save }) => pieceOf(chosen)?.harms === true && save === "none";
const named = (/** @type {BuildRow[]} */ rows, /** @type {string[]} */ ...pieces) => rows.filter(({ piece }) => pieces.includes(piece));

/** @type {(of: Chosen) => BuildRow[]} */
function deathLimits(of) {
  const { chosen, works, aim: { model, hdBelow }, save } = of;
  return [
    ...(unsaved(of) && model !== "hdPool" && !hdBelow ? [chosen] : []),
    ...(model === "area" ? named(works, "hdUnder") : []),
    ...(save && save !== "negates" ? named(works, "concentrationSave") : []),
  ];
}

/** @type {(of: Chosen) => BuildRow[]} */
function enchantmentLimits(of) {
  const { chosen, works, aim: { model, count, hdBelow, filters = [] } } = of;
  const most = Number(Reflect.get(hdBelow ?? {}, "flat") ?? Infinity);
  const alone = model === "creature" && Reflect.get(count ?? {}, "flat") === 1;
  const typed = named(works, "onlyTypeAsked").length > 0 || filters.some((kind) => kind !== "living");
  return [
    ...(unsaved(of) && model !== "hdPool" ? [chosen] : []),
    ...(model === "hdPool" || (model === "area" && typed) ? named(works, "hdUnder") : []),
    ...(named(works, "onlyMoral").length > 0 ? [] : named(works, "alsoUndead")),
    ...(alone || named(works, "hdUnder").length > 0 ? named(works, "fewestFirst") : []),
    ...(alone || model === "area" ? named(works, "saveWorseAlone") : []),
    // A save that none of those it reaches may throw is none.
    ...named(works, "saveNegatesFrom").filter(({ numbers }) => model !== "hdPool" && Number(numbersOf(numbers)[0] ?? 0) >= most),
  ];
}

/** What a type's page does not let stand together, and the page. */
const LIMITS = Object.freeze({ death: { page: "JJ 344", of: deathLimits }, enchantment: { page: "JJ 348-349", of: enchantmentLimits } });

/** The page that limits what a type of spell may be built of, blank where none is read. */
export const limitsPage = (/** @type {string} */ school) => (Object.hasOwn(LIMITS, school) ? /** @type {Record<string, {page: string}>} */ (LIMITS)[school]?.page ?? "" : "");

/**
 * The rows a spell's page does not let stand as they are (JJ pp. 344, 348-349): the Judge is told, and nothing is refused.
 * @param {import("./spell-cost.mjs").SpellBuild} build
 * @returns {string[]} the words of each
 */
export function offLimits({ school, rows }) {
  if (school !== "death" && school !== "enchantment") return [];
  const effects = rows.filter((row) => row.part === "effect" && !row.times);
  const keys = new Set(effects.map(({ key }) => key));
  return [...new Set(effects.flatMap((chosen) => {
    const works = workingOn(rows, keys, chosen.key);
    return LIMITS[school].of({ chosen, works, aim: aimOf(works), save: saveOf(works) }).map(({ label }) => label);
  }))];
}

/** The effects that stand by the spell's own clock; any other lasts by its own or is over at once. */
const CLOCKED = Object.freeze(["summon", "heal", "curse", "detect", "transform"]);
const needsClock = (/** @type {BuildRow} */ row) => CLOCKED.includes(String(pieceOf(row)?.row?.([], [])["type"]));

/**
 * Which effect's duration is the spell's: the one that stands by its clock, else one whose time neither a row's own nor its save can keep.
 * @param {BuildRow[]} effects
 * @param {BuildRow[][]} works the rows that work on each
 */
function clockOf(effects, works) {
  const clocked = effects.findIndex(needsClock);
  if (clocked !== -1) return clocked;
  return Math.max(0, works.map(lastingOf).findIndex((lasting) => lasting && !lasting.own && !lasting.untilSave && lasting.field["shape"] !== "instantaneous"));
}

/** @typedef {{row: BuildRow, works: BuildRow[], effect: EffectRow | null}} MadeEffect an effect of the build, the rows that work on it, and what it came to */

/** The aims that hold a creature to what it is; none can test the dead an effect animates. */
const HOLDS = new Set([PIECES["hdLevel"], PIECES["hdTotal"], PIECES["hdUnder"], PIECES["onlyKind"], PIECES["objects"]]);

/**
 * Whether a row says what the cast leaves undone for one of the effects it works on.
 * @param {BuildRow} row
 * @param {MadeEffect[]} written
 * @param {{filters: string[], lasting: Lasting | null, aim: Aim}} spell the kinds the spell is held to, how long it lasts, and what it aims at
 */
function unmet(row, written, { filters, lasting, aim }) {
  const piece = pieceOf(row);
  const on = written.filter(({ works }) => works.includes(row));
  if (piece?.lasting) {
    const own = piece.lasting([]);
    return on.some(({ row: chosen, works, effect }) => lastingRow(works) !== row || leftOver(chosen, effect, own) || (effect?.["lasts"] === "duration" && untimely(effect, own, sameLasting(lastingOf(works), lasting) ? null : lasting)));
  }
  if (!piece || on.length === 0) return false;
  // A creature is brought, and a thing found, whatever a target throws.
  if (piece.save) return (piece.exempts === true && !forAll(row, written)) || (piece.save !== "none" && on.some(({ row: chosen, effect }) => animates(chosen) || effect?.["type"] === "detect"));
  if (on.some((one) => aimsApart(row, one, aim))) return true;
  // A throw is made for a damage row's one target; any other is the table's.
  if (piece.aim === thrown) return on.every(({ effect }) => effect?.["type"] !== "damage" || !effect["delivery"]);
  if (!HOLDS.has(piece)) return false;
  const kinds = piece.aim === objects ? ["object"] : splitList(piece.kind ? row.kind : "");
  return on.some(({ row: chosen, effect }) => animates(chosen) || effect?.["type"] === "limitation") || kinds.some((/** @type {string} */ kind) => !filters.includes(kind));
}

/** The durations no clock ends. */
const UNENDING = Object.freeze(["instantaneous", "indefinite", "perpetual"]);

/**
 * Whether an effect that lasts as the spell does would end at another time than its own.
 * @param {EffectRow} effect
 * @param {Lasting} own
 * @param {Lasting | null} spell the spell's duration where it is another
 */
function untimely(effect, own, spell) {
  if (effect["type"] === "conditionGrant" && own.field["shape"] === "instantaneous") return true;
  return spell !== null && !(own.untilSave && UNENDING.includes(String(spell.field["shape"])));
}

/** Whom an aim reaches, apart from what they must be. */
const reached = (/** @type {Aim} */ { model, count, area: ground, hdPool }) => JSON.stringify([model, count ?? null, ground ?? null, hdPool ?? null]);

/**
 * Whether a row says whom one effect reaches where the cast, which aims once, reaches another number or ground.
 * @param {BuildRow} row
 * @param {MadeEffect} made
 * @param {Aim} aim the spell's
 */
function aimsApart(row, { row: chosen, works, effect }, aim) {
  if (animates(chosen) || !effect || effect["delivery"] || effect["type"] === "limitation") return false;
  return Boolean(aimOf([row]).model) && reached(aimOf(works)) !== reached(aim);
}

/**
 * Whether an effect that is over at once comes again under a duration that runs (JJ p. 344), which the cast does for damage alone.
 * @param {BuildRow} chosen
 * @param {EffectRow | null} effect
 * @param {Lasting | undefined} lasting
 */
const leftOver = (chosen, effect, lasting) => Boolean(lasting?.repeats) && effect?.["lasts"] === "instant" && !["damage", "limitation"].includes(String(effect["type"])) && pieceOf(chosen)?.line !== true;

/**
 * @param {BuildRow} row
 * @param {Aim[]} aims of the effects it works on: a throw to hit makes a near spell one of touch (JJ p. 341), and an area about the caster one of the caster's own
 */
function rangeOf(row, aims) {
  const [away = null] = numbersOf(row.numbers);
  const near = pieceOf(row)?.reach === "near";
  if (near && aims.some(({ delivery }) => delivery)) return { shape: "touch", value: null, unit: "feet" };
  if (near && aims.some(({ model, near: across }) => model === "area" && across !== undefined)) return { shape: "self", value: null, unit: "feet" };
  const { reach, unit = "feet", eachLevel: grows } = pieceOf(row) ?? {};
  if (reach === "self") return { shape: "self", value: null, unit };
  return { shape: grows ? "distancePerLevel" : "distance", value: away, unit };
}

/** The pieces of one part, by name, for the sheet's own choice. */
export const piecesOf = (/** @type {string} */ part) => (Object.hasOwn(BUILD_PARTS, part) ? Object.keys(PIECES).filter((name) => PIECES[name]?.part === part) : []);

/** What a build writes on a spell, each of which the board may leave as it stands. */
export const WRITTEN = Object.freeze(/** @type {const} */ (["effects", "target", "duration", "range", "save", "castingTime"]));

/** @typedef {(typeof WRITTEN)[number]} Written */
/** @typedef {Record<string, unknown> & {type?: string | null, elements?: string[], effects?: EffectRow[], target?: object, save?: {category?: string}}} SpellFlag */

/**
 * The spell's rows that no press of its build wrote, or that a hand has edited since.
 * @param {SpellFlag} spell
 * @returns {EffectRow[]}
 */
export const ownRows = (spell) => (spell.effects ?? []).filter((row) => row["origin"] !== BUILD_ORIGIN);

/**
 * What a composed build changes on a spell. A row edited by hand stands in place of the one the build would write,
 * and the spell's other rows are kept unless `clear` takes them off; a part the build does not say is left alone.
 * @param {SpellFlag} spell
 * @param {ComposedSpell} composed
 * @param {{parts: ReadonlyArray<Written>, clear?: boolean, school?: string}} said
 * @returns {{change: SpellFlag, wrote: EffectRow[], kept: EffectRow[]}}
 */
export function applyBuild(spell, composed, { parts, clear = false, school = "" }) {
  const kept = clear ? [] : ownRows(spell);
  const held = new Set(kept.map((row) => row["key"]));
  const wrote = parts.includes("effects") ? composed.effects.filter((row) => !held.has(row["key"])).map((row) => ({ ...row, origin: BUILD_ORIGIN })) : [];
  /** @type {SpellFlag} */
  const change = school ? { type: school } : {};
  if (parts.includes("effects")) {
    change.effects = [...kept, ...wrote];
    change.elements = [...new Set([...(spell.elements ?? []), ...composed.elements])];
  }
  if (parts.includes("target") && composed.target) change.target = { ...spell.target, ...composed.target };
  for (const part of /** @type {const} */ (["duration", "range", "castingTime"])) if (parts.includes(part) && composed[part]) change[part] = composed[part];
  if (parts.includes("save") && composed.save) change.save = { ...spell.save, ...composed.save, category: composed.save.category === "" ? (spell.save?.category ?? "") : composed.save.category };
  return { change, wrote, kept };
}
