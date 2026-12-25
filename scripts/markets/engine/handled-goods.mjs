// @ts-check
/**
 * What becomes of goods while they are loaded and unloaded (RR p. 377, p. 382):
 * consigned cargo noted on a visit as a trade's goods are, the time passengers
 * take to board, and the lots nobody watched.
 */
import { LANG } from "../constants.mjs";
import { now } from "../../henchmen/time.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { ventureKey } from "../rules/arbitrage.mjs";
import { visitOf } from "../rules/venture-days.mjs";
import { asMarket } from "./caster-market.mjs";
import { partyOf } from "./parties.mjs";
import { boardingHeads } from "./printed-trade.mjs";
import { marketMonthStart } from "./trade.mjs";
import { noteHandled } from "./warehouses.mjs";

/**
 * @typedef {import("./caster-market.mjs").Person} Person
 * @typedef {import("../rules/handled-goods.mjs").Batch} Batch
 * @typedef {import("./warehouses.mjs").Lot} Lot
 * @typedef {{partyId: string, entrantUuid: string, monthStartTime: number, entered: boolean, stayAt: string, loadedDay: number | null, watchUuid?: string, handled?: Batch[]}} Visit
 */

const LOSS_PREFIX = `${LANG}.loss`;
const loc = makeLoc(LOSS_PREFIX);

/** @type {(location: unknown) => Visit[]} A market's visits, in a copy that may be written back. */
export const visitsOf = (location) => {
  const { ventures = [] } = /** @type {{ventures?: Visit[]}} */ (/** @type {unknown} */ (asMarket(location).system.market?.goods ?? {}));
  return foundry.utils.deepClone([...ventures]);
};

/**
 * The visit a character is on at a market, in a copy of its rows that may be written back.
 * @param {unknown} location
 * @param {Person} person
 * @returns {{ventures: Visit[], visit: Visit | null}}
 */
export function visitHere(location, person) {
  const ventures = visitsOf(location);
  const { actions = [] } = /** @type {{actions?: object[]}} */ (/** @type {unknown} */ (asMarket(location).system.market?.goods ?? {}));
  const monthStart = marketMonthStart(now());
  const key = ventureKey({ ventures, actions }, { partyId: String(partyOf(/** @type {never} */ (person)).id), actorUuid: person.uuid, monthStart });
  const visit = visitOf(ventures, key, monthStart);
  return { ventures, visit: visit?.entered ? visit : null };
}

/**
 * Note consigned cargo on the visit it is loaded or unloaded in.
 * @param {unknown} location
 * @param {Person} person
 * @param {Lot & {stones: number}} lot
 * @returns {{changes: Record<string, unknown>, line: string}} nothing to write where no visit stands or nothing is handled
 */
export function noteCargo(location, person, { stones, ...lot }) {
  const { ventures, visit } = visitHere(location, person);
  if (!visit || stones <= 0) return { changes: {}, line: "" };
  const line = noteHandled(visit, stones, { t: now(), stored: false, lot });
  return { changes: { "system.market.goods.ventures": ventures }, line };
}

/**
 * How long passengers take to board or leave, or "" where the figure is not imported.
 * @param {number} heads
 * @returns {string}
 */
export function boardingLine(heads) {
  const each = boardingHeads();
  return each && heads > 0 ? loc("boarding", { turns: Math.max(1, Math.round(heads / each)) }) : "";
}

/**
 * The lots at a market that were over before anybody came to watch them.
 * @param {unknown} location
 * @param {number} today
 * @returns {Batch[]}
 */
export const lotsUnwatched = (location, today) => visitsOf(location).flatMap(({ handled = [] }) => handled).filter(({ doneDay }) => doneDay <= today);
