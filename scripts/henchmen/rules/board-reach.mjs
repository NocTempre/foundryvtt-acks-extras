// @ts-check
/**
 * Why a board cannot make a search, as the board's grey button says and the
 * press is refused: the kind is not offered here, the market has none, it is
 * past the rarest there is, or the hirer may not hire so high (RR 164, 168,
 * JJ 118-119). What the Judge keeps hidden never shows here.
 */
import { henchmanExpr, mercenaryExpr, rarityExpr, searchSteps, shiftRarity, specialistExpr } from "./availability.mjs";
import { parseAvailability } from "./dice.mjs";
import { classOffer, offerOf } from "./offers.mjs";
import { searchKey } from "./searches.mjs";
import { optTable } from "../../lib/tables.mjs";

/** @typedef {import("./searches.mjs").Spec} Spec */
/** @typedef {{market: import("./offers.mjs").OfferMarket | null | undefined, marketClass: number | null, cap: number | null, waits?: boolean, judge?: boolean}} Reach `cap` is the highest level the hirer may hire, null where none is known; `marketClass` the one the board reads the market at */
/** @typedef {{why: "off" | "desert" | "none" | "legendary" | "cap", cap?: number}} Refusal */

/** Whether a troop is one only a realm with a desert has. */
export const needsDesert = (/** @type {string} */ type) => Boolean(/** @type {{rows: {type: string, desert?: boolean}[]} | null} */ (optTable("availability", "mercenaryAvailability"))?.rows.some((row) => row.type === type && row.desert));

/** @typedef {{table: string, read: (spec: Spec, marketClass: number | null) => unknown}} Printed */
/** @type {Printed} */
const NOTHING = { table: "", read: () => null };
/**
 * Where each generic kind's number is printed.
 * @type {Record<string, Printed>}
 */
const PRINTED = {
  henchman: { table: "henchmanAvailability", read: (spec, marketClass) => henchmanExpr(spec.level ?? 0, marketClass) },
  mercenary: { table: "mercenaryAvailability", read: (spec, marketClass) => mercenaryExpr(spec.troopType, marketClass) },
  specialist: { table: "specialistAvailability", read: (spec, marketClass) => specialistExpr(spec.specialistType, marketClass) },
};

/**
 * The dice a market rolls for a generic kind: its own number, else the table's. With `open` false a number the
 * Judge hides is left out.
 * @param {Spec} spec
 * @param {Reach["market"]} market
 * @param {number | null} marketClass
 * @param {boolean} [open]
 * @returns {string}
 */
export function numberHere(spec, market, marketClass, open = true) {
  const { number, hidden } = offerOf(market, searchKey(spec));
  if ((number && (open || !hidden)) || spec.localId) return number;
  const { table, read } = (Object.hasOwn(PRINTED, spec.kind) ? PRINTED[spec.kind] : PRINTED["henchman"]) ?? NOTHING;
  return optTable("availability", table) ? (/** @type {{expr?: string} | null} */ (read(spec, marketClass))?.expr ?? "") : "";
}

/** How many ranks the imported rarity of a general proficiency goes up to, 0 with none imported. */
export const printedRanks = () => Object.keys(optTable("rarity", "specificQualificationMods") ?? {}).filter((key) => /^gpRank\d+$/u.test(key)).length;

/**
 * The rarity a directed search is made at, as this viewer is shown it; null past the rarest.
 * @param {Spec} spec
 * @param {Reach} reach
 * @returns {string | null}
 */
export function rarityOf(spec, { market, waits = false, judge = false }) {
  const steps = searchSteps();
  const rank = Math.max(1, spec.proficiencyRanks ?? 1);
  /** @type {string | null} */
  let tier;
  if (spec.kind === "henchmanByProficiency") {
    const ladder = /** @type {Record<string, string | undefined>} */ (optTable("rarity", "specificQualificationMods") ?? {});
    tier = ladder[`gpRank${rank}`] ?? null;
  } else {
    const above = spec.kind === "henchmanByClass" ? Math.max(0, (spec.level ?? 0) - 1) * (steps.perLevel ?? 0) : rank * (steps.perRank ?? 0);
    const base = classOffer(market, spec.classKey ?? "", judge).seen;
    tier = base ? shiftRarity(base, above) : null;
  }
  return tier && waits ? (shiftRarity(tier, -(steps.eased ?? 0)) ?? tier) : tier;
}

/**
 * Why this search cannot be made, or null where it can.
 * @param {Spec} spec
 * @param {Reach} reach
 * @returns {Refusal | null}
 */
export function refusalOf(spec, reach) {
  const { market, marketClass, cap } = reach;
  const none = (/** @type {string | null} */ expr) => marketClass !== null && (expr === null || parseAvailability(expr) === null);
  // Whoever has a class is of 1st level at least.
  if (cap !== null && (spec.level ?? (spec.classKey ? 1 : 0)) > cap) return { why: "cap", cap };
  if (["henchman", "mercenary", "specialist"].includes(spec.kind)) {
    if (spec.general) return null;
    const { off, hidden } = offerOf(market, searchKey(spec));
    if (off) return hidden ? null : { why: "off" };
    if (spec.troopType && needsDesert(spec.troopType) && !market?.desertRealm) return { why: "desert" };
    return none(numberHere(spec, market, marketClass, false)) ? { why: "none" } : null;
  }
  if (spec.classKey && classOffer(market, spec.classKey).seenOff) return { why: "off" };
  const tier = rarityOf(spec, reach);
  if (!tier) return { why: "legendary" };
  return none(rarityExpr(tier, marketClass)) ? { why: "none" } : null;
}
