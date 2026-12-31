// @ts-check
/**
 * What the markets' acts share on the one writer (`lib/market-acts.mjs`): who may ask, and whose row is meant.
 */
import { err, perform, writeInTurn } from "../../lib/market-acts.mjs";
import { unlessPassed } from "../../lib/market-queue.mjs";
import { coinReach } from "../../lib/money.mjs";
import { senderOwns } from "../../lib/sockets.mjs";
import { actorAt } from "../../lib/util.mjs";
import { marketSets } from "../rules.mjs";

export { err, unlessPassed, writeInTurn };

/**
 * @typedef {import("../../lib/market-acts.mjs").LogRow} LogRow
 * @typedef {{marketLog: LogRow[], goods: {spells: import("./spell-services.mjs").SpellState, enchanting: import("./magic-commission.mjs").Enchanting[]}}} MarketData
 * @typedef {{uuid: string, name: string, isOwner: boolean, system: {marketClass: number | null, market: MarketData | null}, update: (changes: object) => Promise<unknown>}} Market
 * @typedef {{uuid: string, name: string, isOwner: boolean, system: {spells?: object}}} Person
 * @typedef {import("../../lib/market-acts.mjs").Answer} Answer
 * @typedef {import("../../lib/market-acts.mjs").Request} Request
 * @typedef {import("../../lib/market-acts.mjs").Turn} Turn
 */

/**
 * An act's turn at a market, with what its own press sends.
 * @template R
 * @typedef {Omit<Turn, "location" | "request"> & {location: Market, request: R}} MarketTurn
 */

/** @type {(location: unknown) => Market} */
export const asMarket = (location) => /** @type {Market} */ (location);

/**
 * The rule against a trader who does not stand at the market, whoever asks.
 * @param {unknown} trader
 * @param {unknown} location
 * @returns {{error: string, [detail: string]: unknown} | null}
 */
export function outOfReach(trader, location) {
  const reach = coinReach(/** @type {never} */ (trader), /** @type {never} */ (location));
  if (reach.can) return null;
  const onMap = reach.reason === "notHere" && Boolean(reach.scene);
  return err(onMap ? "notAtMarket" : "noMarketAccess", { name: /** @type {Person} */ (trader).name, market: asMarket(location).name, scene: reach.scene ?? "" });
}

/**
 * The character an act is done for, where the asking seat owns them and they are at the market or the Judge passes that.
 * @param {Market} location
 * @param {string} uuid
 * @param {string | null} requestUserId
 * @param {Market} [turnAt] the market whose turn it is, where that is another
 * @returns {Promise<{person: Person, refusal: null} | {person: null, refusal: Answer}>}
 */
export async function personHere(location, uuid, requestUserId, turnAt = location) {
  const person = /** @type {Person | null} */ (await actorAt(uuid));
  if (!person) return { person: null, refusal: err("noBuyer") };
  if (!senderOwns(requestUserId, /** @type {never} */ (person))) return { person: null, refusal: err("notYours") };
  const refusal = unlessPassed(turnAt, outOfReach(person, location));
  return refusal ? { person: null, refusal } : { person, refusal: null };
}

/** The rules set of an act of the services: the goods trade's. */
export const TRADE = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["trade"]);

/** @type {<R extends {id: string}>(rowsAt: (location: Market) => R[], owner: (row: R) => string) => (location: import("../../lib/market-acts.mjs").MarketPlace, request: {id: string}) => Promise<(Person | null)[]>} whose row a request names by its id, as the documents an act writes */
export const rowOwner = (rowsAt, owner) => async (location, { id }) => {
  const row = rowsAt(/** @type {Market} */ (/** @type {unknown} */ (location))).find((held) => held.id === id);
  return [row ? /** @type {Person | null} */ (await actorAt(owner(row))) : null];
};

/**
 * Ask for a service's acts from any seat, by the name each has behind the service's own.
 * @param {string} service
 * @returns {(place: unknown, act: string, request?: object) => Promise<Answer | undefined>}
 */
export const pressOf = (service) => (place, act, request) => perform(`${service}.${act}`, place, request);
