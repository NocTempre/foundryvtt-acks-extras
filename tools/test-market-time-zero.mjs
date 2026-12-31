/**
 * A world's clock starts at 0, and a stored time of 0 is a real time. The
 * markets' due-work reads a till watermark, a venture entry's posted time and
 * the import sweep's stamp: an unset watermark is never "refreshed", an entry
 * posted at 0 is dated 0 (a missing time falls back to the sweep's clock), and
 * an advance with nothing due writes no place. Covers `refreshTill`,
 * `storedTime`, `processVentureActions` and `processImports`. Every figure and
 * table below is invented.
 *
 * Run: node tools/test-market-time-zero.mjs
 */
import assert from "node:assert";
import { queue, runQueued } from "./suite.mjs";
import { CALENDAR, DAY, MONTH_DAYS } from "./time-unit-fixture.mjs";
import { marketFoundry, setProperty, stage, statedTables } from "./foundry-mock.mjs";

globalThis.foundry = marketFoundry();
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } };

const cards = [];
stage({ game: {
  time: { calendar: CALENDAR },
  settings: { get: () => null },
  users: { filter: () => [], get: () => null, activeGM: null },
  user: { isGM: true, id: "gm" },
  actors: [],
} });
globalThis.ChatMessage = { create: async (m) => void cards.push(m), getSpeaker: () => ({}) };
// One class, one baseline, one impact cap: the entry branch needs nothing else.
const TABLES = {
  "mercantile.marketCharacteristics": { rows: [{ marketClass: 3, baselineCargo: "10" }] },
  "mercantile.impactProse": { impactCap: 7, familyScaledClass: 2, familiesPerImpact: 3 },
};
globalThis.acksExtras = {
  lib: {
    tables: statedTables(TABLES),
  },
};
const actors = { "Actor.trader": { uuid: "Actor.trader", id: "trader", name: "Trader", items: [], isOwner: true, testUserPermission: () => true } };
globalThis.fromUuid = async (uuid) => actors[uuid] ?? null;
globalThis.fromUuidSync = (uuid) => actors[uuid] ?? null;

const { refreshTill } = await import("../scripts/markets/engine/till.mjs");
const trade = await import("../scripts/markets/engine/trade.mjs");
const { storedTime } = trade;
const { processVentureActions } = await import("../scripts/markets/engine/ventures.mjs");
const { processImports } = await import("../scripts/markets/engine/imports.mjs");

/** A market place whose `update` writes dotted paths back into `system` as Foundry would, and records each. */
function place({ market = {}, goods = {} } = {}) {
  const writes = [];
  const system = {
    hasMarket: true,
    marketClass: 3,
    market: {
      urbanFamilies: 0,
      tillTargetGp: null,
      tillRefreshTime: null,
      marketLog: [],
      ...market,
      goods: { imports: [], commissions: [], actions: [], ventures: [], merchPrices: [], solicitations: [], searches: [], lastProcessedTime: 0, ...goods },
    },
  };
  return {
    writes,
    uuid: "Actor.place",
    name: "Place",
    type: "acks-extras.location",
    documentName: "Actor",
    system,
    update: async (data) => {
      writes.push(data);
      for (const [path, value] of Object.entries(data)) {
        const keys = path.replace(/^system\./, "").split(".");
        let at = system;
        for (const k of keys.slice(0, -1)) at = at[k];
        at[keys.at(-1)] = value;
      }
    },
  };
}
const advance = (to) => {
  game.time.worldTime = to;
};

// ---- a stored time reads as itself, and only a missing or non-numeric one falls back ----
queue("storedTime", async () => {
  assert.strictEqual(storedTime(0, 99), 0, "0 is a real time");
  assert.strictEqual(storedTime(5, 99), 5, "a stored time reads as itself");
  assert.strictEqual(storedTime("7", 99), 7, "a numeric string reads as its number");
  assert.strictEqual(storedTime(null, 99), 99, "null is missing");
  assert.strictEqual(storedTime(undefined, 99), 99, "undefined is missing");
  assert.strictEqual(storedTime("soon", 99), 99, "a non-number is missing");
});

// ---- the till: an unset watermark is never refreshed; 0 is a month's start ----
queue("till", async () => {
  advance(0);
  const till = place({ market: { tillTargetGp: 0 } });
  assert.deepStrictEqual(await refreshTill(till), { refreshed: true, addedGp: 0 }, "an unset till refreshes in a world's first month");
  assert.strictEqual(till.system.market.tillRefreshTime, 0, "the month's start 0 is stored as the watermark");
  assert.strictEqual(till.writes.length, 1, "one write for the refresh");
  assert.deepStrictEqual(await refreshTill(till), { refreshed: false }, "a stamped 0 is a refreshed month");
  assert.strictEqual(till.writes.length, 1, "the second call writes nothing");
  advance(2 * DAY);
  assert.strictEqual((await refreshTill(till)).refreshed, false, "later in the same month, still refreshed");
  advance(MONTH_DAYS * DAY);
  assert.strictEqual((await refreshTill(till)).refreshed, true, "the next month refreshes again");
  assert.strictEqual(till.system.market.tillRefreshTime, MONTH_DAYS * DAY, "and stamps its own start");
  const undef = place({ market: { tillTargetGp: 0, tillRefreshTime: undefined } });
  advance(0);
  assert.strictEqual((await refreshTill(undef)).refreshed, true, "an undefined watermark is unset too");
  const forced = place({ market: { tillTargetGp: 0, tillRefreshTime: 0 } });
  assert.strictEqual((await refreshTill(forced, { force: true })).refreshed, true, "force refreshes a stamped month");
});

// ---- a venture entry posted at 0 is dated 0, a missing time is dated by the sweep ----
queue("venture entry", async () => {
  const enter = (extra) => ({ id: "a1", kind: "enter", partyId: "p1", actorUuid: "Actor.trader", cargoSt: 20, vehicleUuids: [], status: "pending", resolveTime: DAY, ...extra });
  const enteredTimeOf = async (action) => {
    const loc = place({ market: { urbanFamilies: 0 }, goods: { actions: [action] } });
    const sweep = await processVentureActions(loc, [], 3 * DAY);
    assert.ok(sweep, "a due entry resolves");
    const row = sweep.ventures.find((v) => v.partyId === "p1");
    assert.ok(row?.entered, "the party is entered");
    return row.enteredTime;
  };
  advance(3 * DAY);
  assert.strictEqual(await enteredTimeOf(enter({ postedTime: 0 })), 0, "an entry posted at world time 0 is dated 0, not the sweep's day");
  assert.strictEqual(await enteredTimeOf(enter({ postedTime: 100 })), 100, "an entry keeps the time it was posted");
  assert.strictEqual(await enteredTimeOf(enter({})), 3 * DAY, "an entry that stores no time is dated by the sweep");
  assert.strictEqual(await enteredTimeOf(enter({ postedTime: null })), 3 * DAY, "a null posted time is missing");
  // An entered row stamped 0 reads as the month's first day, the same day its entry was posted.
  const { visitStartDay } = await import("../scripts/markets/rules/known.mjs");
  const dayOf = (t) => Math.floor(t / DAY);
  const zeroRow = [{ partyId: "p1", monthStartTime: 0, entered: true, enteredTime: 0 }];
  const zeroEntry = [{ kind: "enter", partyId: "p1", status: "done", postedTime: 0 }];
  assert.strictEqual(visitStartDay({ ventures: zeroRow, actions: zeroEntry, partyId: "p1", monthStart: 0, at: 3 * DAY, dayOf }), 0, "a visit entered at time 0 began on day 0");
});

// ---- the import sweep writes a place only when something resolved ----
queue("idle sweep", async () => {
  advance(2 * DAY);
  const idle = place();
  assert.deepStrictEqual(await processImports(idle), { resolved: 0 }, "a sweep with nothing due resolves nothing");
  assert.deepStrictEqual(idle.writes, [], "and writes no place");
  advance(4 * DAY);
  await processImports(idle);
  assert.deepStrictEqual(idle.writes, [], "an advance with nothing due writes no place, however far the clock moved");

  // A till with a target is refreshed once, in the first month, and never again.
  advance(0);
  const stocked = place({ market: { tillTargetGp: 0 } });
  await processImports(stocked);
  assert.strictEqual(stocked.writes.length, 1, "the first sweep of a first month writes the till watermark once");
  advance(2 * DAY);
  await processImports(stocked);
  await processImports(stocked);
  assert.strictEqual(stocked.writes.length, 1, "later advances in that month write nothing");
});

// A long jump still resolves the order that came due inside it, and stamps the sweep.
queue("long jump", async () => {
  const order = { id: "o1", buyerUuid: "Actor.gone", itemName: "Crate", qty: 1, status: "ordered", lost: true, arrivalTime: 5 * DAY, rollDetail: "" };
  const jumped = place({ goods: { imports: [order], lastProcessedTime: DAY } });
  advance(40 * DAY);
  assert.deepStrictEqual(await processImports(jumped), { resolved: 1 }, "an order due during a long jump resolves");
  assert.strictEqual(jumped.system.market.goods.imports[0].status, "lostRevealed", "its row is resolved");
  assert.strictEqual(jumped.system.market.goods.lastProcessedTime, 40 * DAY, "the sweep that resolved it stamps the clock it ran at");
  const before = jumped.writes.length;
  advance(41 * DAY);
  await processImports(jumped);
  assert.strictEqual(jumped.writes.length, before, "nothing further is due, so nothing further is written");
});

// ---- a month's bill is paid by a payer who is away, and owed only where the purse is short ----
queue("monthly bills away", async () => {
  const { pressTurn } = await import("../scripts/lib/market-queue.mjs");
  const { settleLoans } = await import("../scripts/markets/engine/capital.mjs");
  const { settleRents } = await import("../scripts/markets/engine/warehouses.mjs");
  const { resolveSpellWork } = await import("../scripts/markets/engine/spell-services.mjs");
  acksExtras.location = { reach: { depositReach: () => ({ can: false, reason: "notHere" }) } };
  Object.assign(/** @type {typeof globalThis} */ (globalThis).game, { users: { filter: () => [], get: () => null, activeGM: { isSelf: true } } });
  actors["Actor.trader"].system = {};
  for (const [purseGp, owedCp] of [[7, 0], [6, 700]]) {
    Object.assign(acksExtras.lib, { money: { transferCoin: (/** @type {{gp: number, gate?: boolean, judge?: boolean}} */ { gp, gate = true, judge = false }) => Promise.resolve({ ok: (!gate || judge) && gp <= purseGp }) } });
    const bills = () => [{ actorUuid: "Actor.trader", buyerUuid: "Actor.trader", spell: "Hum", principalCp: 0, monthlyCp: 700, owedCp: 0, nextDueTime: 0 }];
    const market = place({ goods: { loans: bills(), warehouses: bills(), spells: { perpetual: bills() } } });
    for (const settle of [settleLoans, settleRents, resolveSpellWork]) await pressTurn(market.uuid, { key: "sweep", open: () => Promise.resolve() }, () => settle(market, DAY));
    const { loans, warehouses, spells } = /** @type {{loans: {owedCp: number}[], warehouses: {owedCp: number}[], spells: {perpetual: {owedCp: number}[]}}} */ (market.system.market.goods);
    assert.deepStrictEqual([loans, warehouses, spells.perpetual].map((rows) => rows[0]?.owedCp), [owedCp, owedCp, owedCp], `interest, rent and a spell's fee, ${purseGp}gp in the purse`);
  }
});

// ---- a visit that outlasts its month, and goods handled with nobody watching ----
/** @typedef {{monthStartTime: number, entered: boolean, tollCp: number, staySettled: boolean, stayFromTime: number, enteredTime: number, handled: object[]}} VisitRow */
/** @type {(location: unknown) => VisitRow[]} */
const visitsAt = (location) => /** @type {{system: {market: {goods: {ventures: VisitRow[]}}}}} */ (location).system.market.goods.ventures;
/** Set the world for a visit at one market: one trader, coin that lands, a market in reach or out of it, and the switches. */
const visiting = (/** @type {{near?: boolean, on?: boolean, others?: object[]}} */ { near = true, on = true, others = [] } = {}) => {
  acksExtras.location = { reach: { depositReach: () => ({ can: near }) } };
  Object.assign(acksExtras.lib, { money: { transferCoin: (/** @type {{gp: number, from: {uuid: string}}} */ { gp, from }) => Promise.resolve({ ok: Boolean(coins.push(`${from.uuid} ${gp}`)) }) } });
  Object.assign(/** @type {typeof globalThis} */ (globalThis).game, { actors: others, users: { filter: () => [], get: () => null, activeGM: { isSelf: true } }, settings: { get: (/** @type {string} */ _id, /** @type {string} */ key) => (key === "marketsContinueVisits" ? on : null) } });
};
/** @type {string[]} */
const coins = [];
const standing = (more = {}) => ({ partyId: "default", entrantUuid: "", monthStartTime: 0, entered: true, enteredTime: 20 * DAY, payerUuid: "Actor.trader", stayCpPerDay: 100, tollCp: 900, tariffCp: 0, stayDays: 0, stayPaidCp: 0, staySettled: false, stayAt: "berth", loadedDay: null, watchUuid: "", handled: [], ...more });
const MONTH = MONTH_DAYS * DAY;

queue("a visit goes on into the next month", async () => {
  const sweep = async (/** @type {object} */ world, /** @type {object} */ row, at = MONTH + DAY) => {
    visiting(world);
    coins.length = 0;
    advance(at);
    const swept = /** @type {{ventures: VisitRow[]} | null} */ (/** @type {unknown} */ (await processVentureActions(place({ goods: { ventures: [row] } }), [], at)));
    return swept?.ventures ?? [];
  };
  const lot = { id: "lot", kind: "buy", actorUuid: "Actor.trader", category: "salt", label: "Salt", stones: 40, valueCp: 800, holdUuid: "Actor.trader", doneDay: MONTH_DAYS + 3 };
  const [old, next] = await sweep({}, standing({ handled: [lot] }));
  assert.deepStrictEqual(coins, ["Actor.trader 10"], "the old month's stay is paid once, through its last day");
  assert.deepStrictEqual([next.monthStartTime, next.entered, next.tollCp, next.staySettled, next.stayFromTime, next.enteredTime], [MONTH, true, 0, false, MONTH, 20 * DAY], "the new month's row is entered, owes no toll and counts its stay from the month's start");
  assert.deepStrictEqual([old.handled.length, next.handled.length], [0, 1], "goods still being handled go with the visit");
  for (const [why, world, row, at] of /** @type {[string, object, object, number][]} */ ([
    ["the payer is elsewhere", { near: false }, standing(), MONTH],
    ["the switch is off", { on: false }, standing(), MONTH],
    ["a whole month was skipped", {}, standing(), 2 * MONTH],
    ["the party had left", {}, standing({ entered: false }), MONTH],
    ["the party has since entered another market", { others: [{ uuid: "Actor.other", system: { market: { goods: { ventures: [standing({ enteredTime: 25 * DAY })] } } } }] }, standing(), MONTH],
  ])) assert.strictEqual((await sweep(world, row, at)).length <= 1, true, `no visit goes on where ${why}`);
});

queue("less than a stone gathers past the month and the visit", async () => {
  const { gatherDay, leaveMarket, openedStones, tidyStones } = await import("../scripts/markets/rules/arbitrage.mjs");
  const key = { partyId: "default", entrantUuid: "" };
  const row = (/** @type {number} */ monthStartTime, /** @type {number} */ stones, more = {}) => ({ ...key, category: "gems", monthStartTime, stones, ...more });
  const opened = (/** @type {ReturnType<typeof row>[]} */ rows, monthStart = 2 * MONTH) => {
    const { stones, asked } = openedStones(rows, key, { category: "gems", monthStart });
    return { stones, asked };
  };
  assert.deepStrictEqual([Array.from({ length: 10 }).reduce((/** @type {number} */ sum) => tidyStones(sum + 0.1), 0)], [1], "ten tenths are a whole stone");
  assert.deepStrictEqual(opened([row(MONTH, 3.4), row(0, 0.9)]), { stones: 0.4, asked: false }, "the latest month's part goes on, its whole stones and older parts do not");
  assert.deepStrictEqual(opened([row(MONTH, 0.9), row(2 * MONTH, 0)]), { stones: 0, asked: true }, "a part used up this month does not come back");
  assert.deepStrictEqual(opened([row(MONTH, 0.9, { partyId: "other" }), row(MONTH, 0.8, { category: "silk" }), row(3 * MONTH, 0.7)]), { stones: 0, asked: false }, "another party's, another good's and a later month's do not count");
  const state = { ventures: [standing({ monthStartTime: MONTH })], actions: [], solicitations: [row(MONTH, 2.3)] };
  leaveMarket(state, { ...key, monthStart: MONTH });
  assert.deepStrictEqual(opened(state.solicitations, MONTH), { stones: 0.3, asked: true }, "leaving closes the whole stones and keeps the part");
  /** @type {{stones: number, way?: string, other?: number}[]} */
  const both = [];
  for (const [gained, way, monthStart] of /** @type {[number, string, number][]} */ ([[0.6, "sell", 0], [0, "", 0], [0.5, "buy", MONTH], [0.4, "sell", 2 * MONTH]])) gatherDay({ solicitations: both, key, category: "gems", monthStart, opened: { gained, way, scarce: true } });
  assert.deepStrictEqual(both.map(({ stones, other }) => [stones, other]), [[0.6, 0], [0.5, 0.6], [1, 0.5]], "what gathers to sell and what gathers to buy are counted apart");
});

queue("a visit that went on does not make its own market known", async () => {
  const { knownSource, visitStartDay } = await import("../scripts/markets/rules/known.mjs");
  const dayOf = (/** @type {number} */ t) => Math.floor(t / DAY);
  const rows = [standing(), standing({ monthStartTime: MONTH })];
  const start = visitStartDay({ ventures: rows, partyId: "default", monthStart: MONTH, at: MONTH + DAY, dayOf });
  const source = (/** @type {object[]} */ ventures) => knownSource({ ventures }, { actorUuid: "Actor.trader", partyId: "default", locationUuid: "Actor.place" }, { visitStartDay: start, monthStart: MONTH, dayOf });
  assert.strictEqual(source(rows), null, "the same visit is no earlier one");
  assert.strictEqual(source([standing({ enteredTime: DAY }), rows[1]]), "record", "an earlier visit is");
});

queue("goods nobody watched", async () => {
  visiting();
  Object.assign(/** @type {typeof globalThis} */ (globalThis).game, { users: { filter: () => [], get: () => null, activeGM: null } });
  const { performLoss } = await import("../scripts/markets/engine/lost-goods.mjs");
  const { lotsUnwatched } = await import("../scripts/markets/engine/handled-goods.mjs");
  const { performWarehouse, noteHandled } = await import("../scripts/markets/engine/warehouses.mjs");
  Object.assign(TABLES, { "mercantile.cargoHandlingProse": { stonesPerHour: 7, stonesPerGp: 9, outsideTimes: 3 }, "mercantile.priceDriftProse": { hoursPerDay: 5 } });
  advance(4 * DAY);
  const stack = { id: "s", type: "item", system: { quantity: 50 }, getFlag: () => ({ merchandise: true, category: "salt", boughtCp: 20 }) };
  Object.assign(actors["Actor.trader"], { items: [stack], deleteEmbeddedDocuments: () => Promise.resolve(), updateEmbeddedDocuments: (/** @type {string} */ _kind, /** @type {Record<string, unknown>[]} */ rows) => {
    for (const row of rows) stack.system.quantity = Number(row["system.quantity"] ?? stack.system.quantity);
    return Promise.resolve();
  } });
  const visit = standing({ enteredTime: DAY });
  const lot = (/** @type {string} */ kind) => ({ kind, actorUuid: "Actor.trader", category: "salt", label: "Salt", valueCp: 1000, holdUuid: "Actor.trader" });
  noteHandled(visit, 50, { t: 4 * DAY, stored: false, lot: lot("buy") });
  const market = place({ goods: { ventures: [visit] } });
  Object.assign(market, { isOwner: true });
  assert.strictEqual(lotsUnwatched(market, 4).length, 0, "nothing is lost while it is still being handled");
  assert.strictEqual(lotsUnwatched(market, 6).length, 1, "a lot handled unwatched waits on the Judge");
  await performLoss(market, "loss", { id: lotsUnwatched(market, 6)[0].id, pct: 20 });
  assert.strictEqual(stack.system.quantity, 40, "a fifth of the stones leave the hold");
  assert.strictEqual(lotsUnwatched(market, 6).length, 0, "and the lot is settled");
  noteHandled(/** @type {never} */ (visitsAt(market)[0]), 50, { t: 4 * DAY, stored: false, lot: lot("sell") });
  coins.length = 0;
  await performLoss(market, "loss", { id: lotsUnwatched(market, 6)[0].id, pct: 30 });
  assert.deepStrictEqual(coins, ["Actor.trader 3"], "a sale's loss comes off its price");
  noteHandled(/** @type {never} */ (visitsAt(market)[0]), 50, { t: 4 * DAY, stored: false, lot: lot("buy") });
  cards.length = 0;
  await performLoss(market, "loss", { id: lotsUnwatched(market, 6)[0].id, pct: 150 });
  assert.match(JSON.stringify(cards), /loss\.gone/u, "the card tells of stones that had left the hold");
  assert.match(JSON.stringify(market.system.market), /: 100% of Salt/u, "and a percent stops at the whole lot");
  noteHandled(/** @type {never} */ (visitsAt(market)[0]), 50, { t: 4 * DAY, stored: false, lot: lot("buy") });
  await performWarehouse(market, "watch", { actorUuid: "Actor.trader", watchUuid: "Actor.trader" });
  assert.strictEqual(lotsUnwatched(market, 60).length, 0, "naming a watcher in time spares the lot");
});

queue("a load carried between two markets", async () => {
  visiting();
  const { performCarriage } = await import("../scripts/markets/engine/carriage.mjs");
  const offer = { id: "o", kind: "shippers", actorUuid: "Actor.trader", time: 0, detail: "", amount: 60, less: 0, state: "taken", cutPct: 0, agent: false, taken: 60, feeCp: 500, paidCp: 200, holdUuid: "" };
  const trip = { id: "t", partyId: "default", actorUuid: "Actor.trader", destination: "There", destinationUuid: "Actor.there", destClass: 3, miles: { road: 9, river: 0, sea: 0 }, departTime: 0, flags: [], hardHexes: 0, adjust: 0, charterSt: 0, charterBack: false, status: "open", deliveredTime: 0, offers: [offer] };
  const from = Object.assign(place({ goods: { trips: [trip] } }), { isOwner: true });
  const there = Object.assign(place(), { uuid: "Actor.there", isOwner: true });
  Object.assign(actors, { "Actor.there": there });
  advance(DAY);
  const player = { isGM: false, id: "player" };
  Object.assign(/** @type {typeof globalThis} */ (globalThis).game, { user: player, users: { filter: () => [], get: () => player, activeGM: null } });
  assert.strictEqual((await performCarriage(from, "deliver", { tripId: "t" }))?.error, "notEntered", "a player enters the destination first");
  Object.assign(there.system.market.goods, { ventures: [standing({ enteredTime: DAY })] });
  assert.ok((await performCarriage(from, "deliver", { tripId: "t" }))?.ok, "and then delivers");
  await new Promise(setImmediate);
  assert.strictEqual(visitsAt(there)[0]?.handled.length, 1, "the cargo is unloaded on the visit there");
  assert.strictEqual(/** @type {{trips: {status: string}[]}} */ (/** @type {unknown} */ (from.system.market.goods)).trips[0]?.status, "delivered");
});

/** @typedef {{name: string, type: string, system: {quantity: number}}} Ware */
/** @typedef {{id: string, data: Ware, toObject: () => Ware}} Held */
/** @typedef {import("../scripts/markets/engine/magic-stock.mjs")} StockEngine */
/** @typedef {Parameters<StockEngine["performStockMagic"]>[0]} Shop */

/**
 * A market that stocks its own magic items, and what it holds.
 * @param {string} mode
 */
function magicShop(mode) {
  /** @type {Map<string, Held>} */
  const items = new Map();
  let made = 0;
  const own = {
    isOwner: true, items,
    createEmbeddedDocuments: (/** @type {string} */ _kind, /** @type {Ware[]} */ rows) => Promise.resolve(rows.map((data) => {
      made += 1;
      const item = { id: `i${made}`, data, toObject: () => structuredClone(data) };
      items.set(item.id, item);
      return item;
    })),
    deleteEmbeddedDocuments: (/** @type {string} */ _kind, /** @type {string[]} */ ids) => Promise.resolve(ids.map((id) => items.delete(id))),
  };
  const magicStock = { mode, divisor: null, month: null, marketClass: null, listed: [], counts: [], unlisted: [] };
  const shop = /** @type {Shop} */ (/** @type {unknown} */ (Object.assign(place({ goods: { magicStock } }), own)));
  return { shop, wares: () => [...items.values()].map(({ data }) => data.system) };
}

queue("magic items rolled at another class", async () => {
  const { performStockMagic, stockDue } = /** @type {StockEngine} */ (await import("../scripts/markets/engine/magic-stock.mjs"));
  const services = await import("../scripts/lib/services.mjs");
  services.register("magic-item-roll", { roll: () => Promise.resolve({ ok: true, item: { text: "Item", uuid: "Item.potion" } }) });
  const plain = { type: "item", name: "Item", system: { cost: 9, quantity: 1 }, flags: { "acks-extras": { markets: { magic: true } } } };
  Object.assign(actors, { "Item.potion": { toObject: () => structuredClone(plain) } });
  Object.assign(TABLES, { "magicItems.availabilityByType": { rows: [{ type: "potion", byMarketClass: ["-", "9", "6", "-", "2", "-"] }] } });
  const own = /** @type {{game: object, foundry: {utils: object}}} */ (/** @type {unknown} */ (globalThis));
  Object.assign(own.game, { user: { isGM: true, id: "gm" } });
  Object.assign(own.foundry.utils, { setProperty, getProperty: (/** @type {Ware} */ ware) => ware.system.quantity });
  for (const { mode, small } of [{ mode: "replace", small: 0 }, { mode: "keep", small: 5 }]) {
    advance(MONTH_DAYS * DAY);
    const { shop, wares } = magicShop(mode);
    const at = async (/** @type {number} */ marketClass) => {
      shop.system.marketClass = marketClass;
      const due = stockDue(shop);
      await performStockMagic(shop);
      return [due, wares().reduce((sum, { quantity }) => sum + quantity, 0)];
    };
    const sell = (/** @type {number} */ count) => Object.assign(wares()[0] ?? {}, { quantity: (wares()[0]?.quantity ?? 0) - count });
    assert.deepStrictEqual(await at(3), [true, 6], `${mode}: the month's six`);
    sell(1);
    assert.deepStrictEqual(await at(3), [false, 5], "a sale rolls nothing");
    assert.deepStrictEqual(await at(2), [true, 8], "of nine, one is sold");
    sell(3);
    assert.deepStrictEqual(await at(5), [true, small], "four sold are more than a small market has: nothing new, and what is unsold stays only where the shop keeps it");
    assert.deepStrictEqual(await at(2), [true, 5], "and all four still count at the larger class");
    advance(2 * MONTH_DAYS * DAY);
    assert.deepStrictEqual(await at(2), [true, 9], "a new month owes nothing to the last");
    if (mode !== "keep") continue;
    const { magicStock } = shop.system.market.goods;
    Object.assign(magicStock, { unlisted: [{ type: "potion", name: "Unpriced", qty: 2 }], counts: [] });
    for (const [i, ware] of wares().entries()) ware.quantity = i ? 0 : 1;
    assert.deepStrictEqual(await at(3), [true, 4], "two known by name alone count, and stay on the list");
    assert.strictEqual(shop.system.market.goods.magicStock.unlisted.length, 1);
  }
});

queue("a good's price for the month", async () => {
  visiting();
  cards.length = 0;
  advance(3 * DAY);
  Object.assign(TABLES, {
    "mercantile.merchandiseTypes": { rows: [{ type: "salt", pricePerStone: "10", priceStep: "2" }] },
    "mercantile.priceShiftProse": { stepDie: "1d4", stepLess: 1, largeClassEdge: 0, largeClassShift: 0, smallClassEdge: 9, smallClassShift: 0, sowingShift: 0, harvestShift: 0 },
  });
  const { performMonthPrice } = await import("../scripts/markets/engine/month-price.mjs");
  const category = "salt";
  const market = Object.assign(place({ goods: { demand: {} } }), { isOwner: true });
  const own = /** @type {{game: {user: object, users: object}}} */ (/** @type {unknown} */ (globalThis)).game;
  own.users = { filter: () => [], get: (/** @type {string} */ id) => (id === "player" ? { id, isGM: false } : null), activeGM: null };
  const prices = () => /** @type {{priceCp: number, monthStartTime: number}[]} */ (market.system.market.goods.merchPrices).map(({ priceCp, monthStartTime }) => [priceCp, monthStartTime]);
  own.user = { isGM: false, id: "player" };
  assert.strictEqual((await performMonthPrice(market, "price", { category, priceGp: 1 }))?.error, "priceJudge", "a player sets no price, on a place of their own too");
  own.user = { isGM: true, id: "gm" };
  assert.ok((await performMonthPrice(market, "price", { category, rolled: 3, other: 1 }))?.ok, "the Judge rolls it before anyone solicits");
  assert.deepStrictEqual(prices(), [[1600, 0]], "three steps of two over ten");
  assert.strictEqual((await performMonthPrice(market, "price", { category }))?.error, "priceStands", "a second press keeps the price that stands");
  assert.ok((await performMonthPrice(market, "price", { category, priceGp: 12.5 }))?.ok);
  assert.deepStrictEqual(prices(), [[1250, 0]], "a typed price takes its place");
});

queue("a trader's days of work", async () => {
  const { nextDayEnd, closeDayGap } = await import("../scripts/markets/rules/venture-days.mjs");
  const HOUR = DAY / 24;
  const clock = { day: DAY, length: 5 * HOUR, dayOf: (/** @type {number} */ t) => Math.floor(t / DAY) };
  const at = (/** @type {number} */ day, /** @type {number} */ hour) => day * DAY + hour * HOUR;
  const row = (/** @type {number} */ resolveTime, status = "pending", actorUuid = "a") => ({ actorUuid, status, resolveTime });
  const next = (/** @type {ReturnType<typeof row>[]} */ rows, /** @type {number} */ now, more = {}) => nextDayEnd(rows, { ...clock, ...more, actorUuid: "a", now });
  assert.strictEqual(next([], at(0, 8)), at(0, 13), "the answer comes when the hours are over");
  assert.strictEqual(next([row(at(0, 13))], at(0, 8)), at(1, 13), "a second starts the day after");
  assert.strictEqual(next([row(at(0, 13), "done")], at(0, 14)), at(1, 13), "also once the first is over");
  assert.strictEqual(next([row(at(0, 13), "done")], at(1, 6)), at(1, 11), "and the next morning starts at once");
  assert.strictEqual(next([row(at(1, 3))], at(1, 1)), at(2, 3), "work past midnight belongs to the day it began");
  assert.strictEqual(next([row(at(0, 13), "cancelled"), row(at(0, 13), "pending", "b")], at(0, 9)), at(0, 14), "a withdrawn day and another trader's take nothing");
  assert.strictEqual(next([row(at(1, 8))], at(0, 8), { length: DAY }), at(2, 8), "with no hours known each takes the whole day");
  const rows = [row(at(0, 13), "cancelled"), row(at(1, 13)), row(at(2, 13))];
  closeDayGap(rows, /** @type {never} */ (rows[0]), { ...clock, now: at(0, 10) });
  assert.deepStrictEqual(rows.map(({ resolveTime }) => resolveTime), [at(0, 13), at(0, 15), at(1, 15)], "a day withdrawn brings the later ones forward");
  const old = [row(at(1, 8)), row(at(2, 8), "cancelled"), row(at(3, 8))];
  closeDayGap(old, /** @type {never} */ (old[1]), { ...clock, now: at(0, 9) });
  assert.strictEqual(old[2]?.resolveTime, at(2, 8), "days laid out a whole day long come no later than they stood");
});

await runQueued("test-market-time-zero");
