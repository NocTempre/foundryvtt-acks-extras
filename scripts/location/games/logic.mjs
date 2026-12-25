// @ts-check
/**
 * The sums of a contest and its bets, over plain data. A contest's two figures
 * are the chances for each side, so 3 to 2 is three chances in five for the
 * first, and a bet on a side pays the stake times the other's figure over its own.
 */

import { tenths } from "../../lib/util.mjs";

/** @typedef {import("./fields.mjs").Bout} Bout */
/** @typedef {import("./fields.mjs").Bet} Bet */
/** @typedef {import("./fields.mjs").GameList} GameList */
/** @typedef {{a: number, b: number}} Odds */

/** The two sides' keys. */
export const SIDES = /** @type {const} */ (["a", "b"]);

/** What becomes of a contest's loser: nothing the games follow, whatever the crowd says, or death. */
export const ENDS = /** @type {const} */ (["", "crowd", "death"]);
/** What moves the crowd's throw, each blank until typed. */
export const CROWD_FIGURES = /** @type {const} */ (["ordinary", "performance", "arms", "win", "loss", "maneuver", "good", "bad", "broke", "cheated"]);
/** What putting games on is worked out from, each blank until typed. */
export const SPONSOR_FIGURES = /** @type {const} */ (["perFamily", "rent", "rentVeteran", "deathTimes", "roundTo", "prisoner", "championAt", "gap", "mostDay"]);
/** What a sponsor's money goes on. */
export const KINDS = /** @type {const} */ (["ordinary", "veteran", "champion", "creature", "prisoner"]);

/**
 * What a contest holds of its ending before it is fought.
 * @param {string} [ends]
 * @returns {Pick<Bout, "ends" | "sponsor" | "cost" | "paid" | "losers">}
 */
export const unfought = (ends = "") => ({ ends, sponsor: "", cost: 0, paid: 0, losers: [] });

/**
 * The actors of one side.
 * @param {import("./fields.mjs").Side} side
 */
export const membersOf = ({ uuid, members = [] }) => (members.length > 0 ? members : [uuid].filter(Boolean));

/**
 * The pictures of one contest's bill: the marks and pairs a place holds, each taken in turn down the day's
 * card. A pair kept for the contest's own list goes before those for any.
 * @param {Pick<import("./fields.mjs").Games, "mark" | "marks" | "left" | "right" | "leftAt" | "rightAt" | "pairs" | "lists">} games
 * @param {{kind: string} | null} bout
 * @param {number} at the contest's place on the card
 */
export function billPictures({ mark, marks, left, right, leftAt, rightAt, pairs, lists }, bout, at) {
  const turn = Math.max(0, at);
  const splashes = [mark, ...marks].filter(Boolean);
  const own = pairs.filter(({ list }) => list && bout && lists.some(({ id, name }) => id === list && name === bout.kind));
  const any = [{ left, right, leftAt, rightAt }, ...pairs.filter(({ list }) => !list)].filter((pair) => pair.left || pair.right);
  const choice = own.length > 0 ? own : any;
  return { mark: splashes[turn % splashes.length] ?? "", ...(choice[turn % choice.length] ?? { left, right, leftAt, rightAt }) };
}

/** @param {string} side */
export const otherSide = (side) => (side === "a" ? "b" : "a");

/** @param {number} gp */
const coppers = (gp) => Math.round(gp * 100) / 100;

/**
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
const divisor = (a, b) => (b ? divisor(b, a % b) : a);

/**
 * Two chances in whole numbers with nothing left in common.
 * @param {number} a
 * @param {number} b
 * @returns {Odds}
 */
function plainOdds(a, b) {
  const [x, y] = Number.isInteger(a) && Number.isInteger(b) ? [a, b] : [Math.round(a * 100), Math.round(b * 100)];
  const by = divisor(x, y) || 1;
  return { a: x / by, b: y / by };
}

/**
 * The odds of a contest made of several: each side's chance is the mean of its chances in them, to the whole percent; none where one of them has none.
 * @param {Odds[]} parts
 * @returns {Odds}
 */
export function meanOdds(parts) {
  if (parts.some(({ a, b }) => a + b <= 0)) return { a: 0, b: 0 };
  const chances = parts.map(({ a, b }) => a / (a + b));
  const mean = Math.round((chances.reduce((sum, one) => sum + one, 0) / (chances.length || 1)) * 100);
  return parts.length === 1 && parts[0] ? parts[0] : plainOdds(mean, 100 - mean);
}

/**
 * What decides a contest by chance: the die it is thrown on, and the highest face the first side wins on.
 * @param {{oddsA: number, oddsB: number}} bout
 */
export function chanceOf({ oddsA, oddsB }) {
  const { a, b } = oddsA + oddsB > 0 ? plainOdds(oddsA, oddsB) : { a: 1, b: 1 };
  return { die: a + b, upTo: a };
}

/**
 * What a won bet hands back, the stake with it; null where the side has no chance and so no price.
 * @param {{oddsA: number, oddsB: number}} bout
 * @param {string} side
 * @param {number} stake
 * @param {number | null} [fee] what the bookies keep of the winnings, in percent
 * @returns {number | null}
 */
export function handedBack({ oddsA, oddsB }, side, stake, fee = null) {
  const [own, other] = side === "a" ? [oddsA, oddsB] : [oddsB, oddsA];
  return own > 0 ? coppers(stake + ((stake * other) / own) * (1 - (fee ?? 0) / 100)) : null;
}

/**
 * The bets on a contest that still stand.
 * @param {Bet[]} bets
 * @param {string} boutId
 */
export const openBets = (bets, boutId) => bets.filter((bet) => bet.bout === boutId && !bet.done);

/**
 * What is left for one character to stake on a contest; null where the contest has no value to hold them to.
 * @param {Bout} bout
 * @param {Bet[]} bets
 * @param {string} who
 */
export function roomToBet(bout, bets, who) {
  if (bout.value === null) return null;
  return Math.max(0, coppers(bout.value - openBets(bets, bout.id).filter((bet) => bet.who === who).reduce((sum, bet) => sum + bet.stake, 0)));
}

/**
 * The side the house pays least on, or "" where both cost it the same.
 * @param {Bout} bout
 * @param {Bet[]} bets
 */
export function houseSide(bout, bets) {
  const [a, b] = SIDES.map((side) => openBets(bets, bout.id).filter((bet) => bet.side === side).reduce((sum, bet) => sum + bet.win, 0));
  if (a === b) return "";
  return Number(a) < Number(b) ? "a" : "b";
}

/**
 * The bets on a decided contest, each with what it hands back: the sum named when it was taken.
 * @param {Bout} bout
 * @param {Bet[]} bets
 * @returns {Bet[]}
 */
export const settled = (bout, bets) => openBets(bets, bout.id).map((bet) => ({ ...bet, done: true, back: bet.side === bout.winner ? bet.win : 0 }));

/**
 * The list a throw of one die over every share lands on.
 * @param {GameList[]} lists
 * @param {number} face
 * @returns {GameList | null}
 */
export function listAt(lists, face) {
  let left = face;
  for (const list of lists) {
    left -= list.share;
    if (left <= 0 && list.share > 0) return list;
  }
  return null;
}

const FACES = 20;
/** The least time a fight takes, in rounds. */
export const LEAST = 0.1;
/** The figures a fight is worked out from. */
export const FIGURES = /** @type {const} */ (["hp", "ac", "hit", "damage", "init"]);

/**
 * The rounds one side needs to beat the other: its foe's hit points over what
 * it deals in a round. A natural one misses and a twenty hits, whatever the armor.
 * @param {import("./fields.mjs").Side} side
 * @param {import("./fields.mjs").Side} foe
 */
function roundsFor({ hit, damage }, { hp, ac }) {
  const landing = Math.min(FACES - 1, Math.max(1, FACES + 1 - (Number(hit) + Number(ac)))) / FACES;
  return Number(hp) / (landing * Number(damage));
}

/**
 * The rounds each side is expected to need, to the tenth, or null where a figure is missing (AXIOMS 4, "Gambling on the Games").
 * @param {{a: import("./fields.mjs").Side, b: import("./fields.mjs").Side}} bout
 * @param {number | null} step what one point of initiative is worth, in rounds
 * @returns {Odds | null}
 */
export function roundsToWin({ a, b }, step) {
  if ([a, b].some((side) => FIGURES.some((key) => typeof side[key] !== "number") || !side.hp || !side.damage)) return null;
  const ahead = (Number(a.init) - Number(b.init)) * (step ?? 0);
  const rounded = (/** @type {number} */ n) => Math.max(LEAST, tenths(n));
  return { a: rounded(roundsFor(a, b) - ahead), b: rounded(roundsFor(b, a) + ahead) };
}

/**
 * The odds two expected times come to: their ratio squared, against one, to a tenth.
 * @param {Odds} rounds
 * @returns {Odds}
 */
function oddsFrom({ a, b }) {
  const ratio = (b / a) ** 2;
  return ratio >= 1 ? { a: tenths(ratio), b: 1 } : { a: 1, b: tenths(1 / ratio) };
}

/**
 * The odds of two fighters by their figures, or null where one is missing.
 * @param {{a: import("./fields.mjs").Side, b: import("./fields.mjs").Side}} bout
 * @param {number | null} step
 * @returns {Odds | null}
 */
export function workedOdds(bout, step) {
  const rounds = roundsToWin(bout, step);
  return rounds && oddsFrom(rounds);
}
