// @ts-check
/**
 * The sums of putting games on, over plain data (AXIOMS 4, "Sponsoring a
 * Gladiatorial Game"). A term left blank answers null or warns of nothing.
 */
import { feeOf } from "../school/logic.mjs";

/** @typedef {import("./fields.mjs").Entrant} Entrant */
/** @typedef {import("./fields.mjs").Match} Match */
/** @typedef {import("./fields.mjs").Plan} Plan */
/** @typedef {import("./fields.mjs").Sponsoring} Sponsoring */
/** @typedef {{id: string, kind: string, worth: number | null, fee: number | null, fought: number}} Offer a school's fighter who may be sent */
/** @typedef {{school: string, heads: number, offers: Offer[]}} Stable one school's share of the town's fighters, and who of them may be sent */
/** @typedef {Offer & {school: string}} Pick */

const WHOLE = 100;
/** The kinds a school's fighter may be. */
const FIGHTERS = /** @type {const} */ (["ordinary", "veteran", "champion"]);

/**
 * What a fighter of a level is to a sponsor.
 * @param {number} level
 * @param {number | null} championAt the least level of a champion, or null where nobody typed one
 */
export function kindOfLevel(level, championAt) {
  if (level <= 0) return "ordinary";
  return championAt !== null && level >= championAt ? "champion" : "veteran";
}

/**
 * What an entrant is worth, all its number together, or null where nothing says.
 * @param {Entrant} entrant
 * @param {Sponsoring} terms
 */
export function valueOf({ kind, count, worth }, { prisoner }) {
  const each = worth ?? (kind === "prisoner" ? prisoner : null);
  return each === null ? null : each * count;
}

/**
 * What an entrant costs its sponsor, or null where nothing says: a Judge's own
 * price, the fee its school asks, a creature's or a prisoner's whole worth, or
 * the rent of a fighter who belongs to nobody.
 * @param {Entrant} entrant
 * @param {Sponsoring} terms
 * @param {{death: boolean, fee: number | null}} how `fee` is what its school asks
 */
export function priceOf(entrant, terms, { death, fee }) {
  if (entrant.rent !== null) return entrant.rent;
  if (entrant.school) return fee;
  if (entrant.kind === "creature" || entrant.kind === "prisoner") return valueOf(entrant, terms);
  const plain = feeOf({ worth: entrant.worth, rent: null }, /** @type {never} */ ({ rent: terms.rent, rentVeteran: terms.rentVeteran, deathTimes: terms.deathTimes, worth: null, roundTo: terms.roundTo }), { veteran: entrant.kind !== "ordinary", death });
  return plain === null ? null : plain * entrant.count;
}

/**
 * The sum of some figures, or null where one is not known.
 * @param {(number | null)[]} figures
 */
export const sumKnown = (figures) => (figures.includes(null) ? null : figures.reduce((/** @type {number} */ sum, one) => sum + (one ?? 0), 0));

/**
 * Whether two values stand further apart than the terms allow, measured on the greater.
 * @param {number | null} a
 * @param {number | null} b
 * @param {number | null} gap in percent
 */
const farApart = (a, b, gap) => a !== null && b !== null && gap !== null && Math.abs(a - b) * WHOLE > Math.max(a, b) * gap;

/**
 * What a sponsor should know of a planned contest; none of it refuses the contest.
 * @param {Match} match
 * @param {{a: number | null, b: number | null}} values
 * @param {Sponsoring} terms
 * @returns {string[]}
 */
export function warningsOf({ ends, a, b }, values, { gap }) {
  const kinds = [a, b].map((side) => new Set(side.map(({ kind }) => kind)));
  const has = (/** @type {readonly string[]} */ wanted) => kinds.some((side) => wanted.some((kind) => side.has(kind)));
  const beasts = has(["creature", "prisoner"]);
  return [
    ...(a.length === 0 || b.length === 0 ? ["oneSided"] : []),
    ...(!beasts && farApart(values.a, values.b, gap) ? ["unequal"] : []),
    ...(beasts && ends !== "death" ? ["notDeath"] : []),
    ...(kinds.some((side) => side.has("prisoner") && FIGHTERS.some((kind) => side.has(kind))) ? ["dishonor"] : []),
  ];
}

/**
 * What was held less a sum handed back, taken from the newest first, so that the month it was counted in is the one put right.
 * @param {{time: number, gp: number}[]} held
 * @param {number} gp
 */
export function heldLess(held, gp) {
  let left = gp;
  return held.toReversed().map((row) => {
    const taken = Math.min(left, row.gp);
    left -= taken;
    return { ...row, gp: row.gp - taken };
  }).filter((row) => row.gp > 0).toReversed();
}

/**
 * How many days so many contests fill.
 * @param {number} contests
 * @param {number | null} most the most in a day
 */
export const daysFor = (contests, most) => (most ? Math.ceil(contests / most) : 1);

/**
 * What the sponsor lets the schools spend: the sums set aside for their kinds of fighter, else the whole budget on any of them.
 * @param {Plan} plan
 * @returns {{kinds: ReadonlyArray<string>, gp: number}[]}
 */
function purses({ budget, shares }) {
  const set = Object.values(shares).some((gp) => gp !== null);
  return set ? FIGHTERS.flatMap((kind) => (shares[kind] ? [{ kinds: [kind], gp: shares[kind] ?? 0 }] : [])) : [{ kinds: FIGHTERS, gp: budget ?? 0 }];
}

/**
 * Who the schools send for a sponsor's money: each has a part of it by its part
 * of the town's fighters, and spends that on those of its own who fought least, the cheapest first.
 * @param {Stable[]} stables
 * @param {Plan} plan
 * @returns {Pick[]}
 */
export function sentBy(stables, plan) {
  const heads = stables.reduce((sum, one) => sum + one.heads, 0);
  /** @type {Pick[]} */
  const sent = [];
  for (const { kinds, gp } of purses(plan)) {
    for (const { school, heads: own, offers } of stables) {
      let left = heads === 0 ? 0 : (gp * own) / heads;
      for (const offer of offers.toSorted((x, y) => x.fought - y.fought || (x.fee ?? 0) - (y.fee ?? 0))) {
        if (offer.fee === null || offer.fee > left || !kinds.includes(offer.kind)) continue;
        left -= offer.fee;
        sent.push({ ...offer, school });
      }
    }
  }
  return sent;
}

/**
 * Fighters matched one against one, each with the nearest to it in worth the terms allow. One with no match is left out.
 * @param {Pick[]} picks
 * @param {number | null} gap
 * @returns {[Pick, Pick][]}
 */
export function pairsOf(picks, gap) {
  const line = picks.toSorted((x, y) => (x.worth ?? 0) - (y.worth ?? 0));
  /** @type {[Pick, Pick][]} */
  const pairs = [];
  while (line.length > 1) {
    const one = /** @type {Pick} */ (line.shift());
    const near = line.filter((other) => !farApart(one.worth, other.worth, gap));
    // Of those near enough, one from another school before a comrade.
    const foe = near.find(({ school }) => school !== one.school) ?? near[0];
    if (!foe) continue;
    line.splice(line.indexOf(foe), 1);
    pairs.push([one, foe]);
  }
  return pairs;
}
