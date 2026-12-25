/* global game */
/**
 * Known markets: whether a trader has been in a market before the current
 * visit, read the way `rules/known.mjs` decides it — the market's ledger
 * stamps, its venture days and venture rows, and the list its owner or the
 * Judge keeps on the trader, each dated by the calendar day (`lib/world-time.mjs`
 * `dayOfWorldTime`). The henchmen feature's `effectiveMarketClass` asks
 * `marketKnownTo` through the api at call time, so a mercantile network's
 * shift applies only where the rule says it does; the Trade tab shows the
 * answer and lets the trader's owner state it.
 */
import { MODULE_ID } from "../constants.mjs";
import { knownSource as knownRule, visitStartDay as visitRule } from "../rules/known.mjs";
import { dayOfWorldTime } from "../../lib/world-time.mjs";
import { now } from "../../henchmen/time.mjs";
import { disreputableAt } from "./capital.mjs";
import { partyOf } from "./parties.mjs";
import { marketMonthStart } from "./trade.mjs";
import { marketLedger } from "../../location/data/market-log.mjs";

const FLAG = "markets";

/** The list of markets known to this actor that its owner or the Judge keeps (location uuids). */
export function knownMarketsOf(actor) {
  const list = actor?.getFlag?.(MODULE_ID, FLAG)?.knownMarkets;
  return Array.isArray(list) ? list : [];
}

/** The record a market keeps, plain, for the pure rule. */
function recordOf(location) {
  const market = location.system.market;
  return {
    ledger: marketLedger(location),
    actions: market.goods?.actions ?? [],
    ventures: market.goods?.ventures ?? [],
  };
}

/**
 * Where this actor's knowledge of this market comes from: `"judge"`,
 * `"record"`, or null. `at` is the moment asked about (now by default);
 * `visitStartDay` overrides the day the current visit began, for a sweep
 * resolving a day posted earlier.
 * @param {Actor} location
 * @param {Actor} actor
 * @param {{at?: number, visitStartDay?: number|null}} [options]
 * @returns {"judge"|"record"|null}
 */
export function knownSource(location, actor, { at = now(), visitStartDay = null } = {}) {
  if (!location || !actor || !location.system?.market) return null;
  const record = recordOf(location);
  const partyId = partyOf(actor).id;
  const monthStart = marketMonthStart(at);
  const start = visitStartDay ?? visitRule({ ventures: record.ventures, actions: record.actions, partyId, monthStart, at, dayOf: dayOfWorldTime });
  return knownRule(
    { ...record, knownMarkets: knownMarketsOf(actor) },
    { actorUuid: actor.uuid, partyId, locationUuid: location.uuid },
    { visitStartDay: start, monthStart, dayOf: dayOfWorldTime },
  );
}

/** Had this actor been in this market before the current visit, and kept their name there (`disreputableAt`)? Options as `knownSource`. */
export function marketKnownTo(location, actor, options = {}) {
  return !disreputableAt(location, actor) && knownSource(location, actor, options) !== null;
}

/** The trader's owner (the Judge included) lists or delists a market on the trader. It writes the actor's flag, so a seat that does not own the actor is refused. */
export async function setMarketKnown(actor, location, known) {
  if (!actor?.isOwner) return { error: "notYours" };
  const list = knownMarketsOf(actor).filter((u) => u !== location.uuid);
  if (known) list.push(location.uuid);
  await actor.setFlag(MODULE_ID, FLAG, { ...actor.getFlag(MODULE_ID, FLAG), knownMarkets: list });
  return { ok: true, known: Boolean(known) };
}
