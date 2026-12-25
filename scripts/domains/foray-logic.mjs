// @ts-check
/**
 * What a vagary of battle does to a foray (JJ 116-117), as data: how it sets
 * the foray up, what falls on the fight and in which round, and what holds
 * while it lasts. Every figure is read off the imported table. Foundry-free.
 */

/** @typedef {import("./vagary-logic.mjs").Figures} Figures */
/** @typedef {"stone" | "arrow" | "fire"} Strike What falls on everybody in the fight. */
/** @typedef {{first: number | null, last: number | null, strike: Strike | null, hd: number | null}} Course The rounds something happens in, counted from the foray's start: a strike, or Hit Dice that arrive. */
/** @typedef {{id: string, does: string, name: string, start: number, course: Course | null, morale: number, attack: number, side: "" | "friends" | "foes"}} Followed A vagary a fight is followed for. */
/** @typedef {{key: string, value: number | null}} Shown A figure the card shows; null is one not imported. */

/** @type {(figures: Figures, key: string) => number | null} */
const numberOf = (figures, key) => (typeof figures[key] === "number" ? figures[key] : null);

/** @type {Readonly<Record<string, {round: string, strike?: Strike, hd?: string}>>} What arrives or falls once, by the figure of its round and what it brings. */
const ONCE = Object.freeze({
  bombardment: { round: "stoneRound", strike: "stone" },
  arrows: { round: "arrowRound", strike: "arrow" },
  deserters: { round: "deserterRound", hd: "deserterHd" },
  marauders: { round: "marauderRound", hd: "marauderHd" },
  monsters: { round: "monsterRound", hd: "monsterHd" },
  foeRelief: { round: "reliefRound", hd: "reliefHd" },
  ownRelief: { round: "reliefRound", hd: "reliefHd" },
});

/** @type {Readonly<Record<string, string>>} The morale figure of each vagary that moves morale. */
const MORALE = Object.freeze({ standards: "standardMorale", piles: "pilesMorale", bodies: "bodyMorale" });

/** @type {Readonly<Record<string, readonly string[]>>} The figures a card shows beside a vagary, by name. */
const SHOWN = Object.freeze({ fire: ["fireSight"], fog: ["fogSight"], debris: [], heavyDebris: ["coverHide"], piles: ["coverHide"] });

/**
 * What the vagaries of a foray change before it is fought. Two of a kind count once.
 * @param {string[]} does
 * @param {Figures} figures
 * @returns {{stake: number, distance: number, surprise: number}} factors of the stake and the distance, and what is added to surprise
 */
export const setupOf = (does, figures) => ({
  stake: does.includes("standards") ? numberOf(figures, "standardStake") ?? 1 : 1,
  distance: does.includes("ambush") ? numberOf(figures, "ambushDistance") ?? 1 : 1,
  surprise: does.includes("ambush") ? numberOf(figures, "ambushSurprise") ?? 0 : 0,
});

/**
 * The rounds a vagary acts in, thrown for where the page throws; null for one that has no rounds.
 * @param {string} does
 * @param {number} stake the rating staked, doubled where the standards double it
 * @param {Figures} figures
 * @param {(formula: string) => Promise<number>} throwOne
 * @returns {Promise<Course | null>}
 */
export async function courseOf(does, stake, figures, throwOne) {
  const hdOf = (/** @type {string} */ key) => {
    const each = numberOf(figures, key);
    return each === null ? null : each * stake;
  };
  if (does === "fire") return { first: 1, last: null, strike: "fire", hd: null };
  if (does === "culmination") return { first: 1, last: numberOf(figures, "culminationRounds"), strike: null, hd: hdOf("culminationHd") };
  const once = ONCE[does];
  if (!once) return null;
  const dice = figures[once.round];
  // "1d4 rounds after the foray begins": the round after that many have passed.
  const first = dice === null || dice === undefined || dice === "" ? null : 1 + (await throwOne(String(dice)));
  return { first, last: first, strike: once.strike ?? null, hd: once.hd ? hdOf(once.hd) : null };
}

/**
 * What a vagary holds over the fight while it lasts.
 * @param {string} does
 * @param {Figures} figures
 * @returns {{morale: number, attack: number}}
 */
export const holdsOf = (does, figures) => ({
  morale: numberOf(figures, MORALE[does] ?? "") ?? 0,
  attack: does === "height" ? numberOf(figures, "heightAttack") ?? 0 : 0,
});

/** @type {(does: string, figures: Figures) => Shown[]} The figures a card shows beside a vagary. */
export const shownOf = (does, figures) => (SHOWN[does] ?? []).map((key) => ({ key, value: numberOf(figures, key) }));

/** @type {(row: Followed, round: number) => boolean} Whether a followed vagary acts in a round of the fight. */
export function actsIn({ start, course }, round) {
  if (!course || course.first === null) return false;
  const at = round - start + 1;
  return at >= course.first && (course.last === null ? course.strike === "fire" : at <= course.last);
}

/** @type {Readonly<Record<Strike, {target: string, damage: string}>>} */
const STRIKES = Object.freeze({ stone: { target: "stoneTarget", damage: "stoneDamage" }, arrow: { target: "arrowTarget", damage: "arrowDamage" }, fire: { target: "", damage: "fireDamage" } });

/** @type {(strike: Strike) => boolean} Whether a strike is dodged by a Blast save. */
export const savesAgainst = (strike) => strike !== "arrow";

/**
 * What a strike throws at one creature: the attack's target against its armor, none for fire, and its damage.
 * @param {Strike} strike
 * @param {Figures} figures
 * @param {number} ac
 * @returns {{throws: boolean, target: number | null, damage: string}}
 */
export function strikeAt(strike, figures, ac) {
  const { target: key, damage } = STRIKES[strike];
  const printed = key ? numberOf(figures, key) : null;
  return { throws: key !== "", target: printed === null ? null : printed + (strike === "arrow" ? ac : 0), damage: String(figures[damage] ?? "") };
}

/** The faces of the attack die. */
const D20 = 20;

/** @type {(natural: number, target: number) => boolean} Whether an attack throw hits: the die's top face always, its lowest never (RR 294). */
export const strikes = (natural, target) => natural !== 1 && (natural === D20 || natural >= target);
