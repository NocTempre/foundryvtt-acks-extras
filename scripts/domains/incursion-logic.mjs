// @ts-check
/**
 * The monsters that enter a domain (JJ 101-105): how likely they are, how they
 * take the domain, what they then do, and what pillaging takes (RR 458-459).
 * Pure module: every printed figure is read from the imported tables handed in,
 * and one they lack is null and changes nothing.
 */

/** How a domain lies open to unsettled land, in the page's order. */
export const BORDERS = Object.freeze(["isolated", "spearhead", "flank", "line"]);
/** How monsters take a domain, worst first, in the page's order. */
export const ATTITUDES = Object.freeze(["hostile", "unfriendly", "neutral", "mercantilist", "friendly"]);
/** Whether monsters pass through, look for a place to settle, or came as a whole lair to do it. */
export const STAYS = Object.freeze(["migrating", "lingering", "lair"]);
/** The territories a table by size has a column for, the safest first. */
export const TERRITORIES = Object.freeze(["civilized", "borderlands", "outlands", "unsettled"]);
/** Whether the Judge throws for each day or for the days until the next. */
export const METHODS = Object.freeze(["daily", "periodic"]);

/** @typedef {{hexes: number | null} & Record<string, string | number | null>} SizeRow  A row of a table by territory size, by the size it opens at. */
/** @typedef {{id: string, name: string, min: number | null, max: number | null}} Band */
/** @typedef {{id: string, name: string, value: number}} Adjustment */
/** @typedef {{id: string, name: string, br: number, groups: number | null, size: number | null, groupBr: number | null, lairGroups: number | null, lairSize: number | null, lairGroupBr: number | null, lair: number | null, notes: string}} Rating */
/** @typedef {{classesWorse?: number | null, lingerTimes?: number | null, assaultTimes?: number | null, adverseTimes?: number | null, unmetPenalty?: number | null, leaveWeeks?: string} & Record<string, string | number | null | undefined>} Figures */
/** @typedef {{key: string, value: number, name?: string}} Part */
/** @typedef {{families: number | null, troops: number | null, days: string}} PillageRow */
/** @typedef {{goldDice?: string, goldUrbanDice?: string, suppliesDice?: string, suppliesGp?: number | null, prisonerDice?: string, prisonerPer?: number | null, lostDice?: string, lostPer?: number | null, strongholdPer?: number | null, ransomGp?: number | null, moralePenalty?: number | null}} Plunder */

/**
 * The row of a table by size that holds this many: the last that opens at it or below.
 * @template {Record<string, unknown>} Row
 * @param {readonly Row[]} rows
 * @param {number} n
 * @param {string} [key]
 * @returns {Row | null}
 */
export const rowAt = (rows, n, key = "hexes") => rows.findLast((row) => typeof row[key] === "number" && n >= row[key]) ?? null;

/**
 * The hexes a domain counts as for encounters: its own, or more where it lies open.
 * @param {readonly SizeRow[]} borders
 * @param {number} hexes
 * @param {string} lie one of `BORDERS`, "" where its borders are safe
 * @returns {number}
 */
export function openHexes(borders, hexes, lie) {
  const counted = lie ? rowAt(borders, hexes)?.[lie] : null;
  return typeof counted === "number" ? Math.max(hexes, counted) : hexes;
}

/**
 * The territory a domain counts as: its own, or a worse one where it is not secured.
 * @param {string} classification
 * @param {boolean} secured
 * @param {Figures} figures
 * @returns {string} "" where the domain is not classified
 */
export function openTerritory(classification, secured, { classesWorse }) {
  const at = TERRITORIES.indexOf(classification);
  if (at === -1) return "";
  return TERRITORIES[Math.min(TERRITORIES.length - 1, at + (secured ? 0 : classesWorse ?? 0))] ?? "";
}

/**
 * The parts of a reaction roll: the domain's morale, and how the two alignments
 * stand; an adverse one weighs more where the monsters outmatch the garrison.
 * @param {{morale: number, alignment: string, theirs: string, outmatched: boolean, adjustments: Adjustment[], figures: Figures}} meeting
 * @returns {Part[]}
 */
export function reactionParts({ morale, alignment, theirs, outmatched, adjustments, figures }) {
  const id = faithOf(alignment, theirs);
  const { value = 0, name = "" } = adjustments.find((row) => row.id === id) ?? {};
  const weighed = value < 0 && outmatched ? value * (figures.adverseTimes ?? 1) : value;
  return [{ key: "morale", value: morale }, { key: "faith", value: weighed, name }].filter((part) => part.value !== 0);
}

/**
 * Which printed adjustment two alignments call for, "" for none.
 * @param {string} domain
 * @param {string} monsters
 */
function faithOf(domain, monsters) {
  if (monsters === "lawful" && domain === "lawful") return "lawful";
  if (monsters === "lawful" && domain === "chaotic") return "lawfulMonsters";
  return monsters === "chaotic" && (domain === "lawful" || domain === "neutral") ? "chaoticMonsters" : "";
}

/**
 * The attitude a total gives, no better than neutral for a creature that acts on instinct.
 * @param {readonly Band[]} bands
 * @param {number} total
 * @param {boolean} instinct
 * @returns {{band: Band | null, held: boolean}} `held` where instinct lowered it
 */
export function attitudeOf(bands, total, instinct) {
  const band = bands.find(({ min, max }) => total >= (min ?? -Infinity) && total <= (max ?? Infinity)) ?? null;
  const neutral = bands.find((row) => row.id === "neutral") ?? null;
  const held = instinct && band !== null && neutral !== null && ATTITUDES.indexOf(band.id) > ATTITUDES.indexOf("neutral");
  return { band: held ? neutral : band, held };
}

/**
 * What a group is worth in battle, to a decimal: as the page organises it where it does, else body by body.
 * @param {Rating | null} rating
 * @param {number | null} count
 * @param {boolean} lair
 * @returns {number | null}
 */
export function ratingOf(rating, count, lair) {
  if (!rating || count === null) return null;
  const size = lair ? rating.lairSize : rating.size;
  const each = lair ? rating.lairGroupBr : rating.groupBr;
  return Math.round((size !== null && each !== null && size > 0 ? (each * count) / size : rating.br * count) * 100) / 100;
}

/** @typedef {{attitude: string, stay: string, deployed: boolean, br: number | null, garrisonBr: number | null, dungeon: boolean, instinct: boolean}} Group */

/**
 * How the two sides' worth compares: how many times the garrison the group is, null where either is not known.
 * @param {Group} group
 */
const outweighs = ({ br, garrisonBr }) => (br === null || garrisonBr === null ? null : (/** @type {number} */ times) => br - garrisonBr * times);

/**
 * What the attacking and the confronted do: storm the stronghold, loot, fight, test the garrison or be driven off.
 * @param {Group} group
 * @param {Figures} figures
 */
function violence(group, { assaultTimes }) {
  const over = outweighs(group);
  if (group.attitude === "hostile" && !group.deployed) return !group.instinct && over && typeof assaultTimes === "number" && over(assaultTimes) > 0 ? "assault" : "loot";
  if (group.attitude === "hostile") return "fight";
  if (!group.deployed) return "loot";
  if (!over) return "test";
  return over(1) >= 0 ? "fight" : "driven";
}

/**
 * What monsters of an attitude do now (JJ 103-105): `act`, and `then` once they
 * are done. Any but the hostile turn unfriendly before a garrison deployed at them.
 * @param {Group} group
 * @param {Figures} figures
 * @returns {{act: string, then: string}} blanks where no attitude is known
 */
export function followsFrom(group, figures) {
  const { attitude, stay, deployed, dungeon } = group;
  if (!attitude) return { act: "", then: "" };
  const passing = stay === "migrating";
  const settle = dungeon ? "lair" : "remain";
  if (deployed || attitude === "hostile" || attitude === "unfriendly") {
    const act = violence(group, figures);
    if (act === "driven") return { act, then: !passing && dungeon ? "lair" : "gone" };
    return { act, then: passing ? "depart" : settle };
  }
  if (attitude === "neutral") return passing ? { act: "wander", then: "leave" } : { act: "settle", then: settle };
  return { act: attitude === "friendly" ? "help" : "trade", then: "" };
}

/**
 * The troops a group counts as for pillaging, by the size of its bodies.
 * @param {number} count
 * @param {string} size
 * @param {Figures} figures
 * @returns {number}
 */
export function troopsOf(count, size, figures) {
  const each = figures[`${size}Troops`];
  return count * (typeof each === "number" ? each : 1);
}

/**
 * What pillaging comes to once its dice are thrown (RR 458-459). A force short
 * of the troops or the days takes its share of the spoils; the families are lost either way.
 * @param {{families: number, urban: number, share: number, dice: Record<string, number>, plunder: Plunder}} raid
 * @returns {{gold: number, supplies: number, prisoners: number, ransom: number, lost: number, lostUrban: number, stronghold: number}}
 */
export function spoilsOf({ families, urban, share, dice, plunder }) {
  const { gold = 0, goldUrban = 0, supplies = 0, prisoners = 0, lost = 0 } = dice;
  const per = (/** @type {number} */ each, /** @type {number} */ people, /** @type {number | null | undefined} */ by) => (by ? Math.floor((each * people) / by) : 0);
  const taken = Math.floor(per(prisoners, families + urban, plunder.prisonerPer) * share);
  const coin = Math.round((gold * families + goldUrban * urban) * share);
  return {
    gold: coin,
    supplies: Math.round(supplies * (plunder.suppliesGp ?? 0) * families * share),
    prisoners: taken,
    ransom: taken * (plunder.ransomGp ?? 0),
    lost: Math.min(families, per(lost, families, plunder.lostPer)),
    lostUrban: Math.min(urban, per(lost, urban, plunder.lostPer)),
    stronghold: Math.round(coin * (plunder.strongholdPer ?? 0)),
  };
}

/**
 * Structures after so much of their value is gone, the first listed losing it first.
 * @template {{costGp: number | null}} Row
 * @param {readonly Row[]} structures
 * @param {number} gp
 * @returns {Row[]}
 */
export function reducedBy(structures, gp) {
  let left = gp;
  return structures.map((row) => {
    const loss = Math.min(left, row.costGp ?? 0);
    left -= loss;
    return loss > 0 ? { ...row, costGp: (row.costGp ?? 0) - loss } : row;
  });
}
