// @ts-check
/**
 * The sums of the crowd's verdict on a beaten fighter, over plain data
 * (AXIOMS 4, "Reaction of the Crowd"). A figure nobody typed moves nothing.
 */

/** @typedef {import("./fields.mjs").Crowd} Crowd */
/** @typedef {import("./fields.mjs").Loser} Loser */
/** @typedef {{key: string, value: number, n: number}} Part one thing that moves the throw; `n` is how many of it there are */
/** @typedef {{veteran: boolean, cha: number, performance: number, arms: number, reaction: number, repute: string}} Known what the fighter's actor says */

/** What a result of the crowd's table may mean. */
export const VERDICTS = /** @type {const} */ (["shamed", "slain", "open", "spared", "acclaimed"]);
/** The verdict a crowd still undecided on its second throw comes to; no result names it. */
const GRUDGED = "grudged";
/** The verdicts a sponsor may give in an undecided crowd's place. */
export const SAID = /** @type {const} */ (["spared", "slain"]);

/** @param {string} verdict */
export const isDeath = (verdict) => verdict === "shamed" || verdict === "slain";

/**
 * Whether a verdict still waits for somebody.
 * @param {string} verdict
 */
export const isOpen = (verdict) => verdict === "" || verdict === "open";

/**
 * The nickname a verdict brings with it: "good", "bad", or "" for none.
 * @param {string} verdict
 */
export function nicknameFrom(verdict) {
  if (verdict === "acclaimed") return "good";
  return verdict === GRUDGED ? "bad" : "";
}

/**
 * What a throw comes to where the crowd was undecided before.
 * @param {string} verdict
 * @param {boolean} again
 */
export const secondSaid = (verdict, again) => (again && verdict === "open" ? GRUDGED : verdict);

/**
 * What moves the crowd's throw for one beaten fighter. One without a level is moved by one figure of its own.
 * @param {Crowd} terms
 * @param {Loser} loser
 * @param {Known} known
 * @returns {Part[]}
 */
export function crowdParts(terms, loser, { veteran, cha, performance, arms, reaction, repute }) {
  /** @type {[string, number, number | null][]} */
  const ofVeterans = [
    ["cha", 1, cha], ["reaction", 1, reaction],
    ["performance", performance, terms.performance], ["arms", arms, terms.arms],
    ["win", loser.won, terms.win], ["loss", loser.lost, terms.loss], ["maneuver", loser.maneuvers, terms.maneuver],
    ["good", repute === "good" ? 1 : 0, terms.good], ["bad", repute === "bad" ? 1 : 0, terms.bad],
    ["broke", loser.broke ? 1 : 0, terms.broke], ["cheated", loser.cheated ? 1 : 0, terms.cheated],
  ];
  /** @type {[string, number, number | null]} */
  const byHand = ["other", 1, loser.other];
  /** @type {[string, number, number | null]} */
  const plain = ["ordinary", 1, terms.ordinary];
  return [...(veteran ? ofVeterans : [plain]), byHand]
    .map(([key, n, each]) => ({ key, n, value: n * (each ?? 0) }))
    .filter(({ value }) => value !== 0);
}

/** @param {Part[]} parts */
export const sumOf = (parts) => parts.reduce((sum, { value }) => sum + value, 0);

/**
 * The result a total falls on, one past either end of the table read as its nearest.
 * @template {{range: [number, number]}} R
 * @param {R[]} results
 * @param {number} total
 * @returns {R | null}
 */
export function resultAt(results, total) {
  const sorted = results.toSorted((x, y) => x.range[0] - y.range[0]);
  const [first, last] = [sorted.at(0), sorted.at(-1)];
  if (!first || !last) return null;
  if (total < first.range[0]) return first;
  return sorted.find(({ range: [from, to] }) => total >= from && total <= to) ?? last;
}
