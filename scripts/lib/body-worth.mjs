// @ts-check
/**
 * What a slain creature's body is worth, on plain data: its pelt or armored
 * hide, its meat, horns, feathers and prized natural weapons (MM 366-370), and
 * whether it can hold special components and how many (MM 371-373).
 * Foundry-free. Every figure is the imported `harvest` document's
 * (`lib/harvest.mjs`), passed in; dice are thrown by the caller.
 */
import { SIXTHS_PER_STONE } from "./figure-text.mjs";
import { foldName } from "./name-match.mjs";

/** @typedef {{id: string, name: string}} NamedRow */
/** @typedef {NamedRow & {count: number|null, part: string, stoneGp: number|null, dice: string, silver: boolean}} HornRow */
/** @typedef {NamedRow & {countDice: string, perStone: number|null, dice: string, silver: boolean}} FeatherRow */
/** @typedef {NamedRow & {sixths: number|null, gp: number|null}} HideRow */
/** @typedef {NamedRow & {poundsPerTurn: number|null, stonePerPound: number|null, gpPerStone: number|null}} DressRow */
/** @typedef {NamedRow & {dice: string, weight: number, weightByPelt: boolean, pelts: number, peltsByWeight: boolean}} GoodRow */
/** @typedef {{from: number|null, to: number|null, pct: number}} ScoreBand */
/** @typedef {{hornRounds?: number, hornTurns?: number, hornTrades?: string[], clawScore?: number, clawGp?: number, clawTurns?: number, featherTurns?: number, trades?: string[], untrainedTimes?: number, untrainedShare?: number, damagedGp?: number, baby?: number, juvenile?: number, adolescent?: number, ordinaryModifiers?: number, least?: number, fierceHitDice?: number, fierceAttacks?: number, weakestHitDice?: number|null}} BodyRules */
/** @typedef {{horns: HornRow[], feathers: FeatherRow[], furs: HideRow[], hides: HideRow[], dressing: DressRow[], goods: GoodRow[], peltScores: ScoreBand[], bodyRules: BodyRules}} BodyTables */
/** @typedef {{horn: HornRow|null, feather: FeatherRow|null, fur: HideRow|null, hide: HideRow|null}} Picks The page's row for each kind of part, null where the creature has none. */
/** @typedef {"pelt" | "meat" | "horn" | "feather" | "claw"} PartKind */
/** @typedef {{kind: PartKind, turns: number|null, trades: string[], tools: boolean, untrained: {times: number, share: number}|null, damagedGp: number|null}} BodyPart How a part is taken: the turns it needs, the proficiencies any one of which will do, what a hand without them does, and what is left of its worth when it is not whole (null for nothing). */
/** @typedef {{name: string, gp: number, sixths: number, count: number, how: BodyPart}} WorkedPart */
/** @typedef {{name: string, types: string[], age: string, hitDice: number|null, asterisks: number, pounds: number|null, noncombatant: boolean, scores: Partial<Record<string, number|null>>, modifiers: number, attacks: number, carriesRider: boolean}} Creature */

/** The ages under which a creature has no horns and no special components, each a field of the rules' record. */
const YOUNG = Object.freeze(["baby", "juvenile", "adolescent"]);
/** Types whose body is one substance, whatever its Hit Dice. */
const ONE_SUBSTANCE = new Set(["construct", "ooze"]);
/** Types a hunter skins and butchers unless the Judge says otherwise. */
const GAME = new Set(["animal", "monstrosity", "vermin"]);
/** The words a part of each kind goes by, to tell a special component that is the same part. */
const SAME_PART = Object.freeze({
  horn: ["horn", "antler", "tusk"],
  feather: ["feather", "plum", "pinion"],
  pelt: ["pelt", "hide", "fur", "skin", "fleece", "scale"],
  claw: ["claw", "talon", "fang", "tooth", "teeth", "beak", "stinger", "tail", "mandible"],
  meat: [],
});

const isYoung = (/** @type {string} */ age) => YOUNG.includes(age);
export const isGame = (/** @type {readonly string[]} */ types) => types.some((type) => GAME.has(type));

const wordsOf = (/** @type {string} */ name) => name.toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean);

/** What a shared word counts for beside the marks that only break a tie. */
const WORD_WEIGHT = 4;

/**
 * Whether a row of the form "Family, kind" and a creature are of one family: the words before the comma are
 * the creature's own, which stand before its comma or, in a name with none, last.
 * @param {string} printed
 * @param {string} name
 */
function sameFamily(printed, name) {
  const [family = "", kind] = printed.split(",", 2);
  if (kind === undefined) return true;
  const [own = "", rest] = name.replaceAll(/\([^)]*\)/gu, "").split(",", 2);
  const said = wordsOf(own).filter((word) => !/^\d+$/u.test(word));
  const asked = wordsOf(family);
  return (rest === undefined ? said.slice(-asked.length) : said).join(" ") === asked.join(" ");
}

/**
 * How well a printed row names a creature: 0 for not at all, more for each word
 * they share. A word the row shortens with a period matches the whole one; a word that counts
 * Hit Dice must be the creature's; one in brackets is its age, which decides
 * between rows alike.
 * @param {string} printed
 * @param {{name: string, age: string, hitDice: number|null}} creature
 */
function likeness(printed, { name, age, hitDice }) {
  const [plain = "", inside = ""] = printed.split(/[()]/u, 2);
  if (foldName(plain) === foldName(name)) return Number.MAX_SAFE_INTEGER;
  if (!sameFamily(plain, name)) return 0;
  const said = wordsOf(name);
  const asked = wordsOf(plain);
  const short = new Set([...plain.toLowerCase().matchAll(/[a-z0-9]+(?=\.)/gu)].map(([word]) => word));
  const has = (/** @type {string} */ word) => {
    const dice = /^(?<n>\d+)hd$/u.exec(word)?.groups?.["n"];
    if (dice) return Math.floor(hitDice ?? 0) === Number(dice);
    return said.some((one) => one === word || (short.has(word) && one.startsWith(word)));
  };
  const own = wordsOf(plain.split(",").at(-1) ?? "");
  const whole = said.every((one) => asked.includes(one)) && own.every(has);
  if (asked.length === 0 || !(whole || asked.every(has))) return 0;
  const [aged = ""] = wordsOf(inside);
  // Its own word tells a creature from its family's: rows of one word each go to the one that names it.
  const named = wordsOf(name.split(",").at(-1) ?? "").some((one) => asked.includes(one));
  return asked.filter(has).length * WORD_WEIGHT + (named ? 2 : 0) + (aged && (age || "adult").startsWith(aged) ? 1 : 0);
}

/**
 * The row a creature's name is most like, or null.
 * @template {NamedRow} T
 * @param {readonly T[]} rows
 * @param {{name: string, age: string, hitDice: number|null}} creature
 * @returns {T|null}
 */
export function rowFor(rows, creature) {
  /** @type {{row: T|null, best: number}} */
  const start = { row: null, best: 0 };
  return rows.reduce((held, row) => {
    const like = likeness(row.name, creature);
    return like > held.best ? { row, best: like } : held;
  }, start).row;
}

/**
 * The page's rows for a creature.
 * @param {BodyTables} tables
 * @param {Creature} creature
 * @returns {Picks}
 */
export function picksFor(tables, creature) {
  return {
    horn: isYoung(creature.age) ? null : rowFor(tables.horns, creature),
    feather: rowFor(tables.feathers, creature),
    fur: rowFor(tables.furs, creature),
    hide: rowFor(tables.hides, creature),
  };
}

const COPPER = 100;
const SILVER_TO_GOLD = 10;
const toCopper = (/** @type {number} */ gp) => Math.round(gp * COPPER) / COPPER;
/** Thrown coins in gold. */
export const thrownGp = (/** @type {number} */ thrown, /** @type {boolean} */ silver) => (silver ? thrown / SILVER_TO_GOLD : thrown);
const toSixths = (/** @type {number} */ stone) => Math.max(1, Math.round(stone * SIXTHS_PER_STONE));

/**
 * The part of its worth a young creature's pelt, meat or feathers keep, as a percentage.
 * @param {string} age
 * @param {BodyRules} rules
 */
export const ageShare = (age, rules) => (isYoung(age) ? (rules[/** @type {"baby"|"juvenile"|"adolescent"} */ (age)] ?? 100) : 100);

/**
 * What a creature's Strength, Constitution and Charisma add to its pelt's worth, as a percentage; each counts on its own.
 * @param {Creature["scores"]} scores
 * @param {readonly ScoreBand[]} bands
 */
export function scoreShare(scores, bands) {
  return ["str", "con", "cha"].reduce((sum, key) => {
    const score = scores[key];
    const band = typeof score === "number" ? bands.find(({ from, to }) => score >= (from ?? score) && score <= (to ?? score)) : undefined;
    return sum + (band?.pct ?? 0);
  }, 0);
}

/**
 * The pelt, or the armored hide or fur the page lists in its place, whichever is worth more.
 * @param {Creature} creature
 * @param {Picks} picks
 * @param {BodyTables} tables
 * @param {boolean} dressed whether the creature is skinned and butchered
 * @returns {{gp: number, sixths: number, turns: number|null}|null}
 */
function peltOf({ age, pounds, scores }, { fur, hide }, { dressing, peltScores, bodyRules }, dressed) {
  const [skin] = dressing;
  const listed = [fur, hide].filter((row) => row !== null).toSorted((a, b) => (b.gp ?? 0) - (a.gp ?? 0))[0];
  const stone = pounds !== null && skin?.stonePerPound ? pounds * skin.stonePerPound : null;
  const plain = dressed && stone !== null ? { gp: stone * (skin?.gpPerStone ?? 0), sixths: toSixths(stone) } : null;
  const own = listed?.gp && listed.sixths ? { gp: listed.gp, sixths: listed.sixths } : plain;
  if (!own) return null;
  const share = (listed?.name ?? "").includes("(") ? 100 : ageShare(age, bodyRules);
  const gp = toCopper(own.gp * (share / 100) * Math.max(0, 1 + scoreShare(scores, peltScores) / 100));
  return gp > 0 ? { gp, sixths: own.sixths, turns: pounds !== null && skin?.poundsPerTurn ? Math.max(1, Math.ceil(pounds / skin.poundsPerTurn)) : null } : null;
}

/** The meat of a body. */
function meatOf(/** @type {Creature} */ { age, pounds }, /** @type {BodyTables} */ { dressing, bodyRules }) {
  const butcher = dressing[1];
  if (!pounds || !butcher?.stonePerPound || !butcher.gpPerStone || !butcher.poundsPerTurn) return null;
  const stone = pounds * butcher.stonePerPound;
  return { gp: toCopper(stone * butcher.gpPerStone * (ageShare(age, bodyRules) / 100)), sixths: toSixths(stone), turns: Math.max(1, Math.ceil(pounds / butcher.poundsPerTurn)) };
}

/** @typedef {{horns: number[], feathers: {count: number, gp: number}|null, claws: {name: string, damage: number}[], special: {name: string, gp: number}[], names: Record<"pelt" | "hide" | "meat" | "feather", string>, roundsToTurn: number, dressed: boolean}} Given What the caller found or threw: each horn's worth in gp, the feathers' number and worth, the prized weapons and their most damage, the special components already on the sheet, and the words for the parts. */

/** What a part that anyone may take, with no tools and no share lost, asks of the hand. */
const FREE = Object.freeze({ trades: [], tools: false, untrained: null, damagedGp: null });

/**
 * The horns of a body, one part however many there are; none for a creature the pages list without.
 * @param {Picks["horn"]} horn
 * @param {Given} given
 * @param {BodyRules} rules
 * @returns {WorkedPart[]}
 */
function hornsOf(horn, { horns, roundsToTurn }, { hornTurns = 0, hornRounds = 0, hornTrades = [] }) {
  if (!horn || horns.length === 0) return [];
  const gp = horns.reduce((sum, one) => sum + one, 0);
  const stone = horn.stoneGp ? gp / horn.stoneGp : 0;
  const turns = Math.max(1, Math.ceil(stone * hornTurns + (Math.ceil(stone) * hornRounds) / roundsToTurn));
  return [{ name: horn.part, gp: toCopper(gp), sixths: toSixths(stone), count: horns.length, how: { ...FREE, kind: "horn", turns, trades: hornTrades } }];
}

/**
 * The feathers of a body, one part however many there are.
 * @param {Creature} creature
 * @param {Picks["feather"]} feather
 * @param {Given} given
 * @param {BodyRules} rules
 * @returns {WorkedPart[]}
 */
function feathersOf({ age }, feather, { feathers, names }, rules) {
  if (!feather || !feathers) return [];
  const { count, gp } = feathers;
  const stone = count / (feather.perStone ?? count);
  return [{ name: names.feather, gp: toCopper(gp * (ageShare(age, rules) / 100)), sixths: toSixths(stone), count, how: { ...FREE, kind: "feather", turns: Math.max(1, Math.ceil(stone * (rules.featherTurns ?? 1))) } }];
}

/**
 * Every part of a body worth taking. A part that is also a special component
 * is worth what the component leaves of it, and is left out where nothing is left (MM 372).
 * @param {Creature} creature
 * @param {Picks} picks
 * @param {BodyTables} tables
 * @param {Given} given
 * @returns {WorkedPart[]}
 */
export function bodyParts(creature, picks, tables, given) {
  const rules = tables.bodyRules;
  const trades = rules.trades ?? [];
  const untrained = rules.untrainedTimes && rules.untrainedShare ? { times: rules.untrainedTimes, share: rules.untrainedShare } : null;
  const dressed = { trades, tools: true, untrained };
  /** @type {WorkedPart[]} */
  const parts = [];
  const pelt = peltOf(creature, picks, tables, given.dressed);
  const listed = Boolean(picks.fur ?? picks.hide);
  if (pelt) parts.push({ name: picks.hide && !picks.fur ? given.names.hide : given.names.pelt, gp: pelt.gp, sixths: pelt.sixths, count: 1, how: { kind: "pelt", turns: pelt.turns, ...dressed, damagedGp: listed ? toCopper((rules.damagedGp ?? 0) * (pelt.sixths / SIXTHS_PER_STONE)) : pelt.gp } });
  const meat = given.dressed ? meatOf(creature, tables) : null;
  if (meat) parts.push({ name: given.names.meat, gp: meat.gp, sixths: meat.sixths, count: 1, how: { kind: "meat", turns: meat.turns, ...dressed, damagedGp: meat.gp } });
  parts.push(...hornsOf(picks.horn, given, rules), ...feathersOf(creature, picks.feather, given, rules));
  for (const { name, damage } of given.claws) {
    if (damage > 0) parts.push({ name, gp: damage, sixths: Math.max(1, Math.round(damage / (rules.clawGp ?? damage))), count: 1, how: { ...FREE, kind: "claw", turns: rules.clawTurns ?? 1 } });
  }
  return parts.map((part) => leftOf(part, given.special)).filter((part) => part.gp > 0);
}

/** What the special components that are the same part leave of its worth and weight. */
function leftOf(/** @type {WorkedPart} */ part, /** @type {Given["special"]} */ special) {
  const taken = special.filter(({ name }) => wordsOf(name).some((word) => SAME_PART[part.how.kind].some((one) => word.startsWith(one)))).reduce((sum, { gp }) => sum + gp, 0);
  if (taken <= 0) return part;
  const share = Math.max(0, 1 - taken / part.gp);
  return { ...part, gp: toCopper(part.gp * share), sixths: Math.max(1, Math.round(part.sixths * share)) };
}

/**
 * Why a creature holds no special component (MM 372), or "".
 * @param {Pick<Creature, "types"|"age"|"hitDice"|"noncombatant"|"modifiers">} creature
 * @param {BodyRules} rules
 * @param {boolean} listed whether the sheet lists components of its own: an animal whose does is no ordinary one
 * @returns {"" | "young" | "noncombatant" | "weak" | "ordinary"}
 */
export function componentBar({ types, age, hitDice, noncombatant, modifiers }, rules, listed) {
  if (isYoung(age)) return "young";
  if (noncombatant) return "noncombatant";
  if (hitDice !== null && typeof rules.weakestHitDice === "number" && hitDice < rules.weakestHitDice) return "weak";
  if (!listed && types.length === 1 && types[0] === "animal" && modifiers < (rules.ordinaryModifiers ?? Number.POSITIVE_INFINITY)) return "ordinary";
  return "";
}

/**
 * How many special components a creature should have (MM 373), or null with no figures.
 * @param {Creature} creature
 * @param {BodyRules} rules
 * @returns {number|null}
 */
export function componentCount({ types, hitDice, asterisks, attacks, carriesRider }, rules) {
  if (!rules.least) return null;
  if (types.some((type) => ONE_SUBSTANCE.has(type))) return rules.least;
  const fierce = (hitDice ?? 0) >= (rules.fierceHitDice ?? Number.POSITIVE_INFINITY) && attacks >= (rules.fierceAttacks ?? Number.POSITIVE_INFINITY);
  return rules.least + (carriesRider ? 1 : 0) + (fierce ? 1 : 0) + asterisks;
}

/**
 * Whether a hand holds any of the trades a part asks for. A trade of two words is one name, or a name and what it is narrowed to.
 * @param {readonly string[]} trades
 * @param {(name: string, narrow: string) => number} ranksOf
 */
export const holdsTrade = (trades, ranksOf) => trades.length === 0 || trades.some((trade) => {
  const [first = "", ...rest] = trade.split(" ");
  return ranksOf(trade, "") > 0 || (rest.length > 0 && ranksOf(first, rest.join(" ")) > 0);
});

/**
 * One good a pelt is made into: the pelts it takes and what it weighs.
 * @param {GoodRow} good
 * @param {number} sixths what one pelt weighs
 */
export function goodFrom(good, sixths) {
  const stone = sixths / SIXTHS_PER_STONE;
  const pelts = Math.max(1, good.peltsByWeight ? Math.ceil(good.pelts / stone) : good.pelts);
  const weight = good.weightByPelt ? stone * good.weight * (good.peltsByWeight ? pelts : 1) : good.weight;
  return { pelts, sixths: toSixths(weight) };
}
