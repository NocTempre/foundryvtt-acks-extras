// @ts-check
/**
 * What the character's Trade tab gathers from every market: what waits on the
 * trader, where they and their goods are, what they hold, and a month's ledger.
 */
import { LANG } from "../constants.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { daysUntil } from "../../lib/world-time.mjs";
import { disreputableAt, loansOf } from "../engine/capital.mjs";
import { tripsOf } from "../engine/carriage.mjs";
import { investmentsOf } from "../engine/investments.mjs";
import { riskLevels } from "../engine/printed-trade.mjs";
import { monthRows, ventureMonth, ventureRecordOf } from "../engine/venture-records.mjs";
import { loadsHeld, ventureFor } from "../engine/ventures.mjs";
import { warehousesOf } from "../engine/warehouses.mjs";
import { merchandiseCatalog } from "../engine/merchandise.mjs";
import { partyMembers, partyOf } from "../engine/parties.mjs";
import { askNewVenture, monthOn, ventureMonthContext } from "./venture-month.mjs";
import { waitingAt } from "./waiting.mjs";

const loc = makeLoc(LANG);
const CP_PER_GP = 100;

/**
 * @typedef {import("./venture-entry.mjs").Holder} Holder
 * @typedef {import("./carriage-desk.mjs").Place} Place
 * @typedef {{uuid: string, name: string, line: string, tag: string}} Going
 */

/** @type {(cp: number) => string} */
const gpOf = (cp) => gpLabel(cp / CP_PER_GP);

/** @returns {Place[]} every place with a market open */
const markets = () => /** @type {Place[]} */ (/** @type {unknown} */ ([...game.actors])).filter(({ system }) => Boolean(system.market));

/**
 * What waits on a trader over every market, soonest first.
 * @param {Holder} trader
 * @returns {Array<import("./waiting.mjs").WaitingRow & {uuid: string, market: string}>}
 */
const waitingFor = (trader) => markets().flatMap((place) => waitingAt(place, { trader, isGM: game.user.isGM }).map((row) => ({ ...row, uuid: place.uuid, market: place.name })))
  .toSorted((a, b) => a.days - b.days);

/** @type {(trader: Holder) => number} how much needs the trader: the count on their Trade tab */
export const waitingCount = (trader) => waitingFor(trader).filter(({ needs }) => needs).length;

/**
 * Where a trader and their goods are.
 * @param {Holder} trader
 * @returns {Going[]}
 */
function goingOn(trader) {
  const goods = /** @type {Array<{key: string}>} */ (merchandiseCatalog()).map(({ key }) => key);
  return markets().flatMap((place) => {
    const { uuid, name } = place;
    /** @type {unknown} */
    const found = ventureFor(place, trader);
    const visit = /** @type {{entered?: boolean} | undefined} */ (found);
    const trips = tripsOf(place).filter((trip) => trip.actorUuid === trader.uuid && trip.status === "open");
    const stones = goods.reduce((sum, key) => sum + Number(loadsHeld(/** @type {never} */ (place), key, /** @type {never} */ (trader.uuid))), 0);
    return [
      ...(visit?.entered ? [{ uuid, name, line: loc("trader.hereLine"), tag: loc("trader.here") }] : []),
      ...trips.map(({ destination, departTime }) => ({ uuid, name: loc("now.trip", { destination }), line: name, tag: loc("trader.leaves", { days: Math.max(0, daysUntil(departTime)) }) })),
      ...(stones > 0 ? [{ uuid, name, line: loc("trader.storedLine", { stones }), tag: loc("trader.stored") }] : []),
    ];
  });
}

/**
 * What a trader holds, by market.
 * @param {Holder} trader
 * @returns {object}
 */
function holdingsOf(trader) {
  const levels = riskLevels();
  const at = markets();
  const mine = (/** @type {{actorUuid: string}} */ { actorUuid }) => actorUuid === trader.uuid;
  const investments = at.flatMap((place) => investmentsOf(place).filter(mine).map((held) => ({ ...held, place })));
  return {
    cite: citeOf("mercantile", "investmentProse") ?? "",
    investments: investments.map(({ name, risk, worthCp, accruedCp, place }) => ({ uuid: place.uuid, market: place.name, name, risk: levels.find((level) => level.risk === risk)?.label ?? risk, worth: gpOf(worthCp), ready: accruedCp ? gpOf(accruedCp) : "" })),
    worth: gpOf(investments.reduce((sum, { worthCp }) => sum + worthCp, 0)),
    ready: gpOf(investments.reduce((sum, { accruedCp }) => sum + accruedCp, 0)),
    loans: at.flatMap((place) => loansOf(place).filter(mine).map(({ principalCp, monthlyCp, nextDueTime, owedCp }) => ({
      uuid: place.uuid, market: place.name, principal: gpOf(principalCp), monthly: gpOf(monthlyCp), due: loc("imports.etaDays", { days: Math.max(0, daysUntil(nextDueTime)) }), owed: owedCp ? gpOf(owedCp) : "", disreputable: disreputableAt(place, trader),
    }))),
    space: at.flatMap((place) => warehousesOf(place).filter(mine).map(({ stones, monthlyCp, nextDueTime, owedCp }) => ({
      uuid: place.uuid, market: place.name, stones, monthly: gpOf(monthlyCp), due: loc("imports.etaDays", { days: Math.max(0, daysUntil(nextDueTime)) }), owed: owedCp ? gpOf(owedCp) : "",
    }))),
  };
}

/** The tab's views. */
const TRADER_VIEWS = Object.freeze(["now", "holdings", "ledger", "research"]);

/**
 * What the view shown draws, with the buttons that change it.
 * @param {Holder} trader
 * @param {string} view
 * @param {number | undefined} start the month the ledger shows
 * @returns {{views: object[], view: Record<string, boolean>, now?: object, holdings?: object, venture?: object | null, monthRows?: ReturnType<typeof monthRows>}}
 */
export function traderViews(trader, view, start = ventureMonth()) {
  const shown = TRADER_VIEWS.includes(view) ? view : "now";
  const base = { views: TRADER_VIEWS.map((key) => ({ key, label: loc(`trader.view.${key}`), on: key === shown })), view: { [shown]: true } };
  if (shown === "now") return { ...base, now: { rows: waitingFor(trader), going: goingOn(trader) } };
  if (shown === "holdings") return { ...base, holdings: holdingsOf(trader) };
  if (shown !== "ledger") return base;
  const venture = ventureRecordOf(trader.uuid);
  return { ...base, venture: venture ? ventureMonthContext(venture, start) : { none: true, judge: game.user.isGM, month: monthOn(start) }, monthRows: monthRows([trader.uuid], start) };
}

/** @type {(trader: Actor) => Promise<unknown>} the Judge begins a venture for a trader and their party */
export function beginVentureFor(trader) {
  const party = /** @type {{id: string}} */ (partyOf(trader));
  return askNewVenture(/** @type {Holder} */ (/** @type {unknown} */ (trader)), /** @type {Holder[]} */ (/** @type {unknown} */ (partyMembers(party.id))));
}
