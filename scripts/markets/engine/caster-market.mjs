// @ts-check
/**
 * What the two services a market's spellcasters sell share (`spell-services.mjs`,
 * `magic-commission.mjs`): who may ask, and the one writer each ask runs on.
 */
import { executeAsGM, registerHandler, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { actorAt } from "../../lib/util.mjs";
import { MARKET_LOG_CAP } from "../../location/data/market-log.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";
import { awayFromMarket } from "./trade.mjs";

/**
 * @typedef {{time: number, type: string, note: string, ref?: string, actorUuid?: string, gp?: number}} LogRow
 * @typedef {{marketLog: LogRow[], goods: {spells: import("./spell-services.mjs").SpellState, enchanting: import("./magic-commission.mjs").Enchanting[]}}} MarketData
 * @typedef {{uuid: string, name: string, isOwner: boolean, system: {marketClass: number | null, market: MarketData | null}, update: (changes: object) => Promise<unknown>}} Market
 * @typedef {{uuid: string, name: string, isOwner: boolean, system: {spells?: object}}} Person
 * @typedef {{error: string, [detail: string]: unknown} | {ok: true, [detail: string]: unknown}} Answer
 * @typedef {{requestUserId?: string | null, resolutionId?: string}} Request
 * @typedef {Record<string, (location: Market, request: never) => Promise<Answer>>} Writes
 */

/**
 * @param {string} error
 * @param {Record<string, unknown>} [data]
 * @returns {Answer}
 */
export const err = (error, data = {}) => ({ error, ...data });

/** @type {(location: unknown) => Market} */
export const asMarket = (location) => /** @type {Market} */ (location);

/**
 * The character an act is done for, where the asking seat owns them and they are at the market.
 * @param {Market} location
 * @param {string} uuid
 * @param {string | null} requestUserId
 * @returns {Promise<{person: Person, refusal: null} | {person: null, refusal: Answer}>}
 */
export async function personHere(location, uuid, requestUserId) {
  const person = /** @type {Person | null} */ (await actorAt(uuid));
  if (!person) return { person: null, refusal: err("noBuyer") };
  if (!senderOwns(requestUserId, /** @type {never} */ (person))) return { person: null, refusal: err("notYours") };
  const refusal = /** @type {Answer | null} */ (awayFromMarket(person, location, requestUserId));
  return refusal ? { person: null, refusal } : { person, refusal: null };
}

/**
 * The update that adds rows to the market's ledger.
 * @param {Market} location
 * @param {LogRow[]} rows
 * @returns {Record<string, unknown>}
 */
export const logged = (location, rows) => (rows.length ? { "system.market.marketLog": [...(location.system.market?.marketLog ?? []), ...rows].slice(-MARKET_LOG_CAP) } : {});

/**
 * A service's writes behind one call, run on the market's one writer inside its
 * write chain: the Judge's client where one is connected, else this seat where it owns the place.
 * @param {string} handler the socket name
 * @param {Writes} writes the writes by the name the socket carries
 * @returns {(place: unknown, write: string, request?: object) => Promise<Answer | undefined>}
 */
export function marketWriter(handler, writes) {
  const perform = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["trade"]).command(
    /** @type {(location: Market, write: string, request: object) => Promise<Answer>} */
    ((location, write, request) =>
      /** @type {Promise<Answer>} */ (serializeMarketWrite(location, async () => (await writes[write]?.(location, /** @type {never} */ (request))) ?? err("noMarket")))),
    { refuse: refuseAnswer },
  );
  registerHandler(handler, async (/** @type {{locationUuid: string, write: string}} */ { locationUuid, write, ...request }) => {
    const location = /** @type {Market | null} */ (await actorAt(locationUuid));
    return location?.system.market && Object.hasOwn(writes, write) ? perform(location, write, request) : err("noMarket");
  });
  return async (place, write, request = {}) => {
    const location = asMarket(place);
    if (!writerElsewhere() && location.isOwner) return /** @type {Promise<Answer>} */ (perform(location, write, { ...request, requestUserId: game.user.isGM ? null : game.user.id }));
    return /** @type {Promise<Answer | undefined>} */ (executeAsGM(handler, { locationUuid: location.uuid, write, ...request }));
  };
}
