// @ts-check
/**
 * What waits on a trader at one market, soonest first: the rows of "Needs you
 * now" on the Ventures tab, of the character's Trade tab, and that tab's count.
 */
import { LANG } from "../constants.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { dayOfWorldTime, daysUntil } from "../../lib/world-time.mjs";
import { loansOf } from "../engine/capital.mjs";
import { tripsOf } from "../engine/carriage.mjs";
import { guildhousesOf } from "../engine/guildhouses.mjs";
import { lotsUnwatched } from "../engine/handled-goods.mjs";
import { workLeft } from "../engine/dedicated-day.mjs";
import { investmentsOf } from "../engine/investments.mjs";
import { merchandiseFor } from "../engine/merchandise.mjs";
import { partyMembers, partyOf } from "../engine/parties.mjs";
import { marketMonthStart } from "../engine/trade.mjs";
import { ventureFor } from "../engine/ventures.mjs";
import { warehousesOf } from "../engine/warehouses.mjs";
import { tradedCp } from "../rules/haggle.mjs";

const loc = makeLoc(LANG);
const CP_PER_GP = 100;

/** How many days ahead a payment is told of. */
const SOON_DAYS = 7;

/**
 * @typedef {import("./venture-entry.mjs").Holder} Holder
 * @typedef {import("./carriage-desk.mjs").Place} Place
 * @typedef {import("../rules/haggle.mjs").Haggle} Haggle
 * @typedef {{label: string, tone: string}} Chip
 * @typedef {{haggle?: string, view?: string, holding?: string, roll?: boolean, tip?: string, other?: {holding: string, label: string}, carriage?: string, from?: string, trip?: string, cancel?: string, watch?: Array<{uuid: string, name: string}>, id?: string, label?: string}} Act
 * @typedef {{days: number, hours?: number | null, what: string, detail: string, needs: boolean, chip?: Chip, act?: Act}} Waiting
 * @typedef {Waiting & {when: string}} WaitingRow
 * @typedef {{id: string, kind: string, status: string, category: string, tripId: string, partyId: string, actorUuid: string, resolveTime: number}} QueuedAction
 * @typedef {{category: string, priceCp: number, monthStartTime: number}} MonthPrice
 * @typedef {{haggles: Haggle[], merchPrices: MonthPrice[], actions: QueuedAction[]}} Goods
 * @typedef {{trader: Holder | null, isGM: boolean, everyone?: boolean}} Seat `everyone` where the Judge reads every trader's rows
 * @typedef {(actorUuid: string) => boolean} Mine
 */

/** @type {(cp: number) => string} */
const gpOf = (cp) => gpLabel(cp / CP_PER_GP);

/** @type {(place: Place) => Goods} */
const goodsOf = (place) => /** @type {{goods: Goods}} */ (place.system.market).goods;

/** @type {(category: string) => {label: string, priceStepGp: number} | null} */
const merchOf = (category) => {
  /** @type {unknown} */
  const found = merchandiseFor(category);
  return /** @type {{label: string, priceStepGp: number} | null} */ (found);
};

/** @type {(uuid: string) => string} */
const nameOf = (uuid) => /** @type {string | undefined} */ (actorOfUuid(uuid)?.name) ?? "";

/**
 * Prices a merchant offers for a concession, each waiting on an answer.
 * @param {Place} place
 * @param {Mine} mine
 * @returns {Waiting[]}
 */
function hagglesWaiting(place, mine) {
  const { haggles, merchPrices } = goodsOf(place);
  const month = marketMonthStart();
  return haggles.filter((row) => row.state === "grudging" && row.monthStartTime === month && mine(row.actorUuid)).map((row) => {
    const merch = merchOf(row.category);
    const priceCp = merchPrices.find((price) => price.category === row.category && price.monthStartTime === month)?.priceCp ?? 0;
    const stepCp = Math.max(1, Math.round((merch?.priceStepGp ?? 0) * CP_PER_GP));
    const offered = tradedCp({ priceCp, stepCp, row: { ...row, state: "agreed" }, direction: "", favour: 0 });
    return { days: 0, what: merch?.label ?? row.category, detail: loc("now.offered"), needs: true, chip: { label: loc("ventures.desk.perStone", { gp: gpOf(offered) }), tone: "warn" }, act: { haggle: row.category } };
  });
}

/**
 * The visit's goods still being handled with nobody named to watch them (RR p. 377).
 * @param {Place} place
 * @param {Holder} trader
 * @returns {Waiting[]}
 */
function loadingWaiting(place, trader) {
  /** @type {unknown} */
  const found = ventureFor(place, trader);
  const visit = /** @type {{loadedDay?: number | null, watchUuid?: string} | undefined} */ (found);
  const left = (visit?.loadedDay ?? 0) - (dayOfWorldTime(game.time.worldTime) ?? 0);
  if (left <= 0 || visit?.watchUuid) return [];
  const members = /** @type {Holder[]} */ (partyMembers(String(partyOf(trader).id)));
  const watch = (members.length ? members : [trader]).map(({ uuid, name }) => ({ uuid, name }));
  return [{ days: 0, what: loc("now.loading"), detail: loc("now.unwatched"), needs: true, chip: { label: loc("now.unwatchedChip"), tone: "warn" }, act: { watch } }];
}

/**
 * The lots handled with nobody watching, for the Judge to say what each lost (RR p. 377).
 * @param {Place} place
 * @param {Mine} mine
 * @returns {Waiting[]}
 */
const lossesWaiting = (place, mine) => lotsUnwatched(place, dayOfWorldTime(game.time.worldTime) ?? 0).filter(({ actorUuid }) => mine(actorUuid)).map(({ id, kind, label, stones, actorUuid }) => ({
  days: 0, what: loc("loss.what"), detail: loc(`loss.lot.${kind}`, { stones, label, name: nameOf(actorUuid) }), needs: true,
  act: { holding: "loss", roll: true, tip: loc("loss.rollTip"), id, label: loc("loss.roll"), other: { holding: "lossNone", label: loc("loss.none") } },
}));

/**
 * Coin owed or soon due for a loan or for rented space.
 * @param {Array<{id: string, actorUuid: string, monthlyCp: number, owedCp: number, nextDueTime: number}>} rows
 * @param {"loan" | "rent"} kind
 * @returns {Waiting[]}
 */
function billsWaiting(rows, kind) {
  return rows.flatMap(/** @returns {Waiting[]} */ ({ id, actorUuid, monthlyCp, owedCp, nextDueTime }) => {
    const what = `${loc(`now.${kind}`)}, ${nameOf(actorUuid)}`;
    if (owedCp > 0) return [{ days: 0, what, detail: loc("now.owed", { gp: gpOf(owedCp) }), needs: true, chip: { label: loc(`now.${kind}Late`), tone: "neg" }, act: { holding: kind === "loan" ? "repay" : "rentPay", id, label: loc("spells.pay") } }];
    const days = Math.max(0, daysUntil(nextDueTime));
    return days <= SOON_DAYS ? [{ days, what, detail: loc("now.due", { gp: gpOf(monthlyCp) }), needs: false }] : [];
  });
}

/**
 * Investments with a month to settle or coin to collect, and a monopoly's coin.
 * @param {Place} place
 * @param {Mine} mine
 * @param {boolean} isGM
 * @returns {Waiting[]}
 */
function returnsWaiting(place, mine, isGM) {
  const investments = investmentsOf(place).filter(({ actorUuid }) => mine(actorUuid)).flatMap(({ id, name, waiting, accruedCp, closed, worthCp }) => {
    const ended = closed && waiting === 0;
    const cp = accruedCp + (ended ? worthCp : 0);
    return [
      ...(waiting > 0 && isGM ? [{ days: 0, what: name, detail: loc("invest.waiting", { n: waiting }), needs: true, act: { holding: "fortune", roll: true, tip: loc("invest.fortuneTip"), id, label: loc("invest.fortune") } }] : []),
      ...(cp > 0 ? [{ days: 0, what: name, detail: loc("now.collect", { gp: gpOf(cp) }), needs: true, act: { holding: "collect", id, label: loc("invest.collect") } }] : []),
    ];
  });
  const houses = guildhousesOf(place).filter(({ actorUuid, accruedCp }) => mine(actorUuid) && accruedCp > 0)
    .map(({ id, accruedCp }) => ({ days: 0, what: loc("now.monopoly"), detail: loc("now.collect", { gp: gpOf(accruedCp) }), needs: true, act: { holding: "guildCollect", id, label: loc("invest.collect") } }));
  return [...investments, ...houses];
}

/**
 * Offers on the trader's trips that wait on an answer or a contract.
 * @param {Place} place
 * @param {Mine} mine
 * @returns {Waiting[]}
 */
function offersWaiting(place, mine) {
  return tripsOf(place).filter(({ status, actorUuid }) => status === "open" && mine(actorUuid)).flatMap(({ destination, departTime, offers }) =>
    offers.filter(({ state }) => ["open", "asked", "proof", "agreed"].includes(state)).map(({ kind, state }) => ({
      days: Math.max(0, daysUntil(departTime)), what: loc("now.trip", { destination }), detail: loc(`carriage.kind.${kind}`), needs: true,
      chip: { label: loc(`carriage.state.${state}`), tone: state === "agreed" ? "" : "warn" }, act: { view: "carriage", label: loc("now.answer") },
    })));
}

/**
 * Loads carried here from other markets, their fee still owed.
 * @param {Place} place
 * @param {Mine} mine
 * @returns {Waiting[]}
 */
function deliveriesWaiting(place, mine) {
  const others = /** @type {Place[]} */ (/** @type {unknown} */ ([...game.actors])).filter(({ type, uuid, system }) => type === place.type && uuid !== place.uuid && system.market !== null);
  return others.flatMap((from) => tripsOf(from).filter((trip) => trip.status === "open" && trip.destinationUuid === place.uuid && mine(trip.actorUuid) && trip.offers.some(({ state }) => state === "taken"))
    .map(({ id, offers }) => {
      const owed = offers.filter(({ state }) => state === "taken").reduce((sum, { feeCp, paidCp }) => sum + feeCp - paidCp, 0);
      return { days: 0, what: loc("carriage.from", { name: from.name }), detail: loc("carriage.owed", { gp: gpOf(owed) }), needs: true, act: { carriage: "deliver", from: from.uuid, trip: id, label: loc("carriage.deliver") } };
    }));
}

/**
 * The days of work posted and not yet over.
 * @param {Place} place
 * @param {(action: QueuedAction) => boolean} shown
 * @param {Seat} seat
 * @returns {Waiting[]}
 */
function daysWaiting(place, shown, { isGM }) {
  return goodsOf(place).actions.filter((action) => action.status === "pending" && shown(action)).map(({ id, kind, category, tripId, actorUuid, resolveTime }) => {
    const about = category ? merchOf(category)?.label ?? category : tripsOf(place).find((trip) => trip.id === tripId)?.destination ?? "";
    const trader = /** @type {{isOwner?: boolean} | null} */ (actorOfUuid(actorUuid));
    const mayCancel = isGM || trader?.isOwner === true;
    return { ...workLeft(resolveTime), what: [loc(`ventures.kind.${kind}`), about].filter(Boolean).join(": "), detail: isGM ? nameOf(actorUuid) : "", needs: false, ...(mayCancel ? { act: { cancel: id } } : {}) };
  });
}

/** @type {(row: {days: number, hours?: number | null}) => string} */
const whenOf = ({ days, hours = null }) => {
  if (hours !== null) return loc("imports.etaHours", { hours });
  return days > 0 ? loc("imports.etaDays", { days }) : loc("now.today");
};

/**
 * Everything that waits at a market for a trader.
 * @param {Place} place
 * @param {Seat} seat
 * @returns {WaitingRow[]} soonest first; `needs` where the trader has something to do
 */
export function waitingAt(place, seat) {
  const { trader, isGM, everyone = false } = seat;
  /** @type {Mine} */
  const mine = (actorUuid) => everyone || actorUuid === trader?.uuid;
  const party = trader ? String(partyOf(trader).id) : "";
  const rows = [
    ...hagglesWaiting(place, (uuid) => uuid === trader?.uuid),
    ...(trader ? loadingWaiting(place, trader) : []),
    ...(isGM ? lossesWaiting(place, mine) : []),
    ...offersWaiting(place, (uuid) => uuid === trader?.uuid),
    ...deliveriesWaiting(place, (uuid) => uuid === trader?.uuid),
    ...billsWaiting(loansOf(place).filter(({ actorUuid }) => mine(actorUuid)), "loan"),
    ...billsWaiting(warehousesOf(place).filter(({ actorUuid }) => mine(actorUuid)), "rent"),
    ...returnsWaiting(place, mine, isGM),
    ...daysWaiting(place, ({ partyId }) => everyone || (trader !== null && partyId === party), seat),
  ];
  return rows.toSorted((a, b) => a.days - b.days || (a.hours ?? 0) - (b.hours ?? 0)).map((row) => ({ ...row, when: whenOf(row) }));
}
