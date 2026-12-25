// @ts-check
/**
 * AX3's tax on treasure found under a city, the fence who asks no questions
 * (p. 57) and sewer sludge (p. 64), from the figures the `cityTravel`
 * extraction stages (`treasureProse`, `sludgeProse`) to that document's
 * tables. It reads no source, and a figure not staged is left out.
 */
import { turnsPerHour } from "../../lib/time-unit.mjs";
import { CITY_TRAVEL_DOC_ID, PRODUCES as TRAVEL_PRODUCES, assembleCityTravelTables } from "../city-travel-binding.mjs";

/** The city's document with these tables beside its travel's own, each by the raw table it comes from. */
export const PRODUCES = Object.freeze({
  [CITY_TRAVEL_DOC_ID]: { ...TRAVEL_PRODUCES[CITY_TRAVEL_DOC_ID], treasureTax: "treasureProse", treasureFence: "treasureProse", sewerSludge: "sludgeProse" },
});

/** @typedef {"turn" | "hour"} Span */
/** @typedef {{chance?: number, step?: number, stepGp?: number, share?: number, fenceShare?: number, friendShare?: number}} RawTreasure percents; `step` is added for each `stepGp` of treasure sold before */
/** @typedef {{saveSpan?: Span, guardedSpan?: Span, guardBonus?: number, weakened?: number, restTurns?: number, fallBonus?: number, onset?: string, reaction?: number, alertness?: number, throws?: number, runShare?: number}} RawSludge `weakened` is one figure for attacks and damage, `alertness` one for surprise and initiative */
/** @typedef {{treasureProse?: RawTreasure, sludgeProse?: RawSludge}} RawPerils */

/** @param {Span | undefined} span */
const turnsOf = (span) => (span === undefined ? undefined : { turn: 1, hour: turnsPerHour() }[span]);

/**
 * The figures a page gave, or null where it gave none.
 * @param {Record<string, unknown>} figures
 */
function held(figures) {
  const kept = Object.entries(figures).filter(([, value]) => value !== undefined && value !== null);
  return kept.length > 0 ? Object.fromEntries(kept) : null;
}

/**
 * The tables these figures give, by name.
 * @param {RawPerils} [raw]
 */
export function assemblePerils({ treasureProse = {}, sludgeProse = {} } = {}) {
  const { chance, step, stepGp, share, fenceShare, friendShare } = treasureProse;
  const { saveSpan, guardedSpan, weakened, alertness, ...same } = sludgeProse;
  const tables = {
    treasureTax: held({ chance, step, stepGp, share }),
    treasureFence: held({ share: fenceShare, friendShare }),
    sewerSludge: held({ ...same, every: turnsOf(saveSpan), guardedEvery: turnsOf(guardedSpan), attack: weakened, damage: weakened, surprise: alertness, initiative: alertness }),
  };
  return Object.fromEntries(Object.entries(tables).filter(([, table]) => table !== null));
}

/**
 * The city's whole document: its travel's tables and these.
 * @param {RawPerils} [raw]
 */
export const assembleCityTables = (raw = {}) => ({ ...assembleCityTravelTables(raw), ...assemblePerils(raw) });
