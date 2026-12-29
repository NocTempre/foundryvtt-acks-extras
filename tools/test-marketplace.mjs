// @ts-check
/**
 * The marketplace's rules of its own: when a day's work ends, a price taken
 * apart, a trader's map of a market, treasure as goods, and a market's months
 * kept apart by party. Every figure, good and place below is INVENTED; none is
 * read off a page.
 *
 * Run: npm test
 */
import assert from "node:assert/strict";
import * as floorLogic from "../scripts/marketplace/floor-logic.mjs";
import * as bookmarkLogic from "../scripts/marketplace/bookmark-logic.mjs";
import * as dayEndLogic from "../scripts/marketplace/day-end-logic.mjs";
import * as expertiseLogic from "../scripts/marketplace/expertise-logic.mjs";
import * as marketCardsLogic from "../scripts/marketplace/market-cards-logic.mjs";
import * as marketMapLogic from "../scripts/marketplace/market-map-logic.mjs";
import * as privateDemand from "../scripts/marketplace/private-demand.mjs";
import * as privateWindowsLogic from "../scripts/marketplace/private-windows-logic.mjs";
import * as rollWindow from "../scripts/marketplace/roll-window.mjs";
import * as treasureGoodsLogic from "../scripts/marketplace/treasure-goods-logic.mjs";
import { passed, test, testAsync } from "./suite.mjs";

// Handed stand-ins for the documents and pages they read, so loosely typed here.
const { answersWhen, demandMood, monthMoney, moveSpec, priceLadder, priceMood, rolledSteps, seasonSteps, sizeSteps, stageOf } = /** @type {Record<string, any>} */ ({ answersWhen: floorLogic.answersWhen, demandMood: floorLogic.demandMood, monthMoney: floorLogic.monthMoney, moveSpec: floorLogic.moveSpec, priceLadder: floorLogic.priceLadder, priceMood: floorLogic.priceMood, rolledSteps: floorLogic.rolledSteps, seasonSteps: floorLogic.seasonSteps, sizeSteps: floorLogic.sizeSteps, stageOf: floorLogic.stageOf });
const { goodsOfMonth, goodsOnArrival, hagglesOfMonth, hagglesOnArrival, monthsToKeep, parkStays, partitionActions, returningActions, switchParty } = /** @type {Record<string, any>} */ ({ goodsOfMonth: bookmarkLogic.goodsOfMonth, goodsOnArrival: bookmarkLogic.goodsOnArrival, hagglesOfMonth: bookmarkLogic.hagglesOfMonth, hagglesOnArrival: bookmarkLogic.hagglesOnArrival, monthsToKeep: bookmarkLogic.monthsToKeep, parkStays: bookmarkLogic.parkStays, partitionActions: bookmarkLogic.partitionActions, returningActions: bookmarkLogic.returningActions, switchParty: bookmarkLogic.switchParty });
const { misfiledSolicits, shiftedPrice, stampDays, sunsetFinder, workEnd } = /** @type {Record<string, any>} */ ({ misfiledSolicits: dayEndLogic.misfiledSolicits, shiftedPrice: dayEndLogic.shiftedPrice, stampDays: dayEndLogic.stampDays, sunsetFinder: dayEndLogic.sunsetFinder, workEnd: dayEndLogic.workEnd });
const { likelyExpertise } = /** @type {Record<string, any>} */ ({ likelyExpertise: expertiseLogic.likelyExpertise });
const { htmlToText, isMarketCard, isTableReceipt, locationFromWrites, locationNamedIn, templateTail } = /** @type {Record<string, any>} */ ({ htmlToText: marketCardsLogic.htmlToText, isMarketCard: marketCardsLogic.isMarketCard, isTableReceipt: marketCardsLogic.isTableReceipt, locationFromWrites: marketCardsLogic.locationFromWrites, locationNamedIn: marketCardsLogic.locationNamedIn, templateTail: marketCardsLogic.templateTail });
const { decoyDm, dmText, emptyMap, mapAfterChoice, mapAfterReport, mapAfterReveal } = /** @type {Record<string, any>} */ ({ decoyDm: marketMapLogic.decoyDm, dmText: marketMapLogic.dmText, emptyMap: marketMapLogic.emptyMap, mapAfterChoice: marketMapLogic.mapAfterChoice, mapAfterReport: marketMapLogic.mapAfterReport, mapAfterReveal: marketMapLogic.mapAfterReveal });
const { demandText, hidePartyDemand, showOwnDemand } = /** @type {Record<string, any>} */ ({ demandText: privateDemand.demandText, hidePartyDemand: privateDemand.hidePartyDemand, showOwnDemand: privateDemand.showOwnDemand });
const { knownMarkets, routeKnowledge } = /** @type {Record<string, any>} */ ({ knownMarkets: privateWindowsLogic.knownMarkets, routeKnowledge: privateWindowsLogic.routeKnowledge });
const { askRoll, asksWindow, situational } = /** @type {Record<string, any>} */ ({ askRoll: rollWindow.askRoll, asksWindow: rollWindow.asksWindow, situational: rollWindow.situational });
const { goodNamed, lotLabel, stackOf } = /** @type {Record<string, any>} */ ({ goodNamed: treasureGoodsLogic.goodNamed, lotLabel: treasureGoodsLogic.lotLabel, stackOf: treasureGoodsLogic.stackOf });

{
  const H = 3600;
  const D = 24 * H;
  const hours = { day: D, hour: H };
  const at = (/** @type {any} */ day, /** @type {any} */ hour) => day * D + hour * H;
  // Sunset an hour later each day from 18:00, as a calendar's would move.
  const sun = { ...hours, sunsetAfter: sunsetFinder({
    componentsOf: (/** @type {any} */ t) => ({ day: Math.floor(t / D), hour: Math.floor((t % D) / H), minute: Math.floor((t % H) / 60), second: t % 60 }),
    sunsetOf: (/** @type {any} */ c) => 18 + c.day * 0.25, hour: H, minute: 60, day: D,
  }) };
  const row = (/** @type {any} */ id, /** @type {any} */ resolveTime, extra = {}) => ({ id, actorUuid: "A", status: "pending", kind: "assess", postedTime: at(0, 8), resolveTime, ...extra });

  test("without a sun, a day's work takes eight hours", () => {
    assert.equal(workEnd([], at(0, 8), hours), at(0, 16));
    // A second day's work, posted the same morning or the same evening, is the next day's.
    assert.equal(workEnd([at(0, 16)], at(0, 8), hours), at(1, 16));
    assert.equal(workEnd([at(0, 16)], at(0, 17), hours), at(1, 16));
    // The next morning is a new day, whenever yesterday's work ended.
    assert.equal(workEnd([at(0, 20)], at(1, 7), hours), at(1, 15));
    // Work begun late counts as the day it began.
    assert.equal(workEnd([at(1, 4)], at(1, 8), hours), at(1, 16));
  });

  test("under Calendaria, a day's work ends at sunset", () => {
    assert.equal(workEnd([], at(0, 8), sun), at(0, 18));
    assert.equal(workEnd([], at(0, 12), sun), at(0, 18));
    assert.equal(workEnd([], at(0, 19), sun), at(1, 18.25));
    assert.equal(workEnd([at(0, 18)], at(0, 9), sun), at(1, 18.25));
    assert.equal(workEnd([at(0, 18)], at(0, 18), sun), at(1, 18.25));
    assert.equal(workEnd([at(0, 18), at(1, 18.25)], at(0, 9), sun), at(2, 18.5));
  });

  test("each new day is given its end, one a day for each character", () => {
    const before = [row("old", at(0, 16))];
    /** @type {any[]} */
    const after = [row("old", at(0, 16)), row("new", at(1, 16) + D), row("other", at(1, 8), { actorUuid: "B" })];
    assert.equal(stampDays(before, after, { now: at(0, 8), clock: hours, wait: true }), true);
    assert.deepEqual(after.map((r) => r.resolveTime), [at(0, 16), at(1, 16), at(0, 16)]);
  });

  test("a day kept in another list counts, and one the clock went back over does not", () => {
    const spell = [{ id: "s", actorUuid: "A", resolveTime: at(0, 16) }];
    /** @type {any[]} */
    const after = [row("n", 0)];
    stampDays([], after, { now: at(0, 8), clock: hours, wait: true, others: spell });
    assert.equal(after[0].resolveTime, at(1, 16));
    /** @type {any[]} */
    const back = [row("future", at(9, 16), { status: "done", postedTime: at(9, 8) }), row("n", 0)];
    stampDays([back[0]], back, { now: at(0, 8), clock: hours, wait: true });
    assert.equal(back[1].resolveTime, at(0, 16));
  });

  test("withdrawing a day brings the later ones forward", () => {
    const before = [row("a", at(0, 16)), row("b", at(1, 16)), row("c", at(2, 16))];
    /** @type {any[]} */
    const after = [row("a", at(0, 16)), row("b", at(1, 16), { status: "cancelled" }), row("c", at(1, 16) + 5)];
    stampDays(before, after, { now: at(0, 9), clock: hours, wait: true });
    assert.equal(after[2].resolveTime, at(1, 16));
  });

  test("with the clock's hold off, a day is over as it is posted", () => {
    /** @type {any[]} */
    const after = [row("a", at(1, 8))];
    assert.equal(stampDays([], after, { now: at(0, 8), clock: hours, wait: false }), true);
    assert.equal(after[0].resolveTime, at(0, 8));
  });

  test("a solicitation worked and finished on a month's first day is found", () => {
    const monthOf = (/** @type {any} */ t) => Math.floor(t / (30 * D));
    const first = row("s", at(30, 16), { kind: "solicit", postedTime: at(30, 8) });
    const o = { now: at(30, 16), day: D, monthOf };
    assert.deepEqual(misfiledSolicits([first], o).map((/** @type {any} */ r) => r.id), ["s"]);
    // Before it is due, and on any later day, the module settles it itself.
    assert.equal(misfiledSolicits([first], { ...o, now: at(30, 15) }).length, 0);
    assert.equal(misfiledSolicits([row("s", at(31, 16), { kind: "solicit", postedTime: at(31, 8) })], { ...o, now: at(31, 16) }).length, 0);
    // Work of the month before is lost, as the module has it.
    assert.equal(misfiledSolicits([row("s", at(30, 1), { kind: "solicit", postedTime: at(29, 17) })], o).length, 0);
  });

  test("a month's price changed by the Judge", () => {
    const row = { category: "salt", monthStartTime: 5, priceCp: 900, detail: "2d6 - 7: -3 → -1 steps, fall" };
    assert.deepEqual(shiftedPrice(row, 2, 100), { ...row, priceCp: 1100, detail: "2d6 - 7: -1 → +1 steps, fall" });
    assert.equal(shiftedPrice(row, -20, 100).priceCp, 100);
  });
}

{
  // Figures of the test's own, not the book's.
  const shifts = { largeClassEdge: 2, largeClassShift: 3, smallClassEdge: 5, smallClassShift: 4, sowingShift: 2, harvestShift: 1 };
  const base = { category: "salt", baseCp: 1000, stepCp: 100, demand: { own: 2, routes: -1, pin: null }, marketClass: 1, shifts, season: null };

  test("the month's record gives back its roll", () => {
    assert.deepEqual(rolledSteps("2d6 - 7: -3 → +1 steps"), { roll: -3, total: 1, season: null });
    assert.deepEqual(rolledSteps("2d6 - 7: 2 → -1 steps, fall"), { roll: 2, total: -1, season: "fall" });
    assert.equal(rolledSteps("typed by hand"), null);
  });

  test("size and season move a price only where they apply", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((c) => sizeSteps(c, shifts)), [3, 3, 0, 0, -4, -4]);
    assert.deepEqual(["spring", "fall", "summer"].map((s) => seasonSteps("grainVegetables", s, shifts)), [2, -1, 0]);
    assert.equal(seasonSteps("salt", "spring", shifts), 0);
  });

  test("a price is taken apart into lasting demand, the month's roll and the trader's own steps", () => {
    // Rolled at demand +1 (2 - 1), size +3, dice -2: +2 steps, 12gp. Then it wore one step down and was haggled one more.
    const price = { priceCp: 1100, detail: "2d6 - 7: -2 → +2 steps" };
    const l = priceLadder({ ...base, price, haggled: -1, favour: 2 });
    assert.deepEqual([l.demand.now, l.demand.atRoll, l.demand.moved, l.size, l.roll, l.since], [1, 1, 0, 3, -2, -1]);
    assert.deepEqual([l.lastingCp, l.openingCp, l.marketCp, l.buyCp, l.sellCp], [1400, 1200, 1100, 800, 1200]);
    // Every step between the book's price and the market's is accounted for.
    assert.equal(l.baseCp + (l.demand.atRoll + l.size + l.seasonal + l.roll + l.since) * l.stepCp, l.marketCp);
  });

  test("demand the Judge moved after the roll is told apart, and a pin answers alone", () => {
    const price = { priceCp: 1200, detail: "2d6 - 7: -2 → +2 steps" };
    assert.equal(priceLadder({ ...base, demand: { own: 5, routes: 0, pin: null }, price }).demand.moved, 4);
    assert.equal(priceLadder({ ...base, demand: { own: 5, routes: 2, pin: -3 }, price: null }).demand.now, -3);
    const unasked = priceLadder({ ...base, price: null });
    assert.deepEqual([unasked.marketCp, unasked.buyCp, unasked.sellCp, unasked.lastingCp], [null, null, null, 1400]);
  });

  test("prices and demand read in a word", () => {
    assert.deepEqual([1200, 1100, 800, null].map((cp) => priceMood(cp, 1000, 100)), ["dear", "fair", "cheap", ""]);
    assert.deepEqual([2, 0, -1, null].map(demandMood), ["wanted", "steady", "plentiful", ""]);
  });

  test("the month's money: goods, fees, profit on what was sold", () => {
    const me = "Actor.a";
    const rows = [
      { actorUuid: me, time: 5, type: "ventureTrade", gp: 999, stones: 1, costGp: 0, category: "old" },
      { actorUuid: me, time: 10, type: "ventureAction", gp: -20 },
      { actorUuid: me, time: 11, type: "ventureTrade", gp: -300, stones: -30, costGp: null, category: "salt" },
      { actorUuid: me, time: 12, type: "ventureTrade", gp: 250, stones: 10, costGp: 100, category: "salt" },
      { actorUuid: me, time: 13, type: "purchase", gp: -7 },
      { actorUuid: me, time: 14, type: "carriageDelivered", gp: 40 },
      { actorUuid: "Actor.b", time: 13, type: "ventureTrade", gp: 5, stones: 1 },
    ];
    const m = monthMoney(rows, { actorUuid: me, since: 10 });
    assert.deepEqual([m.bought, m.sold, m.cost, m.fees, m.carried, m.profit, m.purse], [300, 250, 100, 20, 40, 170, -30]);
    assert.deepEqual(m.trades.map((/** @type {any} */ t) => [t.selling, t.stones, t.unitGp, t.profit]), [[true, 10, 25, 150], [false, 30, 10, null]]);
  });

  test("work answers at sunset, or in hours", () => {
    const o = { hour: 3600, day: 86_400, sunset: true, days: 0 };
    assert.deepEqual(answersWhen(100, 50, o), { key: "sunset" });
    assert.deepEqual(answersWhen(28_800, 0, { ...o, sunset: false }), { key: "hours", n: 8 });
    assert.deepEqual(answersWhen(200_000, 0, { ...o, days: 2 }), { key: "days", n: 2 });
    assert.deepEqual(answersWhen(89_800, 0, { ...o, days: 1 }), { key: "sunsetTomorrow" });
    assert.deepEqual(answersWhen(90_000, 0, { ...o, sunset: false, days: 1 }), { key: "tomorrow" });
    assert.deepEqual(answersWhen(10, 10, o), { key: "soon" });
  });

  test("the step to take now", () => {
    const at = (/** @type {any} */ o) => stageOf({ entered: true, entering: false, open: 0, knows: 0, ...o });
    assert.deepEqual([at({ entered: false }), at({ entered: false, entering: true }), at({}), at({ open: 1 }), at({ knows: 2 })], ["enter", "entering", "learn", "trade", "trade"]);
  });

  test("moving loads asks each stack for its share", () => {
    assert.deepEqual(moveSpec([{ id: "a", qty: 5 }, { id: "b", qty: 9 }], { deletes: ["a"], updates: [{ id: "b", qty: 6 }] }), [{ id: "a" }, { id: "b", quantity: 3 }]);
  });
}

{
  const places = [
    { uuid: "Actor.harbour", name: "Harbour" },
    { uuid: "Actor.docks", name: "Harbour Docks" },
    { uuid: "Actor.ost", name: "Millbrook" },
    { uuid: "Actor.twinA", name: "Millford" },
    { uuid: "Actor.twinB", name: "Millford" },
  ];

  test("a market card is the acks-extras receipt wrapper", () => {
    assert.ok(isMarketCard('<div class="acks-extras-markets-receipt"><strong>x</strong></div>'));
    assert.ok(!isMarketCard("<p>an attack roll</p>"));
  });

  test("only a character's own receipt may go to the whole table", () => {
    const receipt = '<div class="acks-extras-markets-receipt"><div class="acks-extras-markets-receipt-place">Harbour</div>Bought</div>';
    const unnamed = '<div class="acks-extras-markets-receipt">Salt: +3</div>';
    assert.equal(isTableReceipt(receipt, { spokenByMarket: false }), true);
    assert.equal(isTableReceipt(receipt, { spokenByMarket: true }), false);
    assert.equal(isTableReceipt(unnamed, { spokenByMarket: false }), false);
    assert.equal(isTableReceipt("<p>an attack roll</p>", { spokenByMarket: false }), false);
  });

  test("card text: tags and entities gone", () => {
    assert.equal(htmlToText("<strong>Mira bought 2× Rope at Harbour</strong><br>Total: 2gp &amp; change"), "Mira bought 2× Rope at Harbour Total: 2gp & change");
  });

  test("the market a card names: whole words, the longest, never an ambiguous pair", () => {
    assert.equal(locationNamedIn("Mira bought 1× Lantern at Harbour Docks", places), "Actor.docks");
    assert.equal(locationNamedIn("Mira entered the market at Harbour (impact 1)", places), "Actor.harbour");
    assert.equal(locationNamedIn("Mira bought 1× Lantern at Harbourmaster", places), null); // not a whole word
    assert.equal(locationNamedIn("Mira sold 3× Wool at Millford", places), null); // two places of that name
    assert.equal(locationNamedIn("nothing here", places), null);
  });

  test("with no name in the text, the latest market write that mentions the trader", () => {
    const now = 100_000;
    const writes = [
      { uuid: "Actor.ost", at: now - 2000, text: '{"system":{"market":{"marketLog":[{"actorUuid":"Actor.mira"}]}}}' },
      { uuid: "Actor.harbour", at: now - 500, text: '{"system":{"market":{"ventures":[]}}}' },
    ];
    assert.equal(locationFromWrites(writes, { traderUuid: "Actor.mira", now }), "Actor.ost");
    assert.equal(locationFromWrites(writes, { traderUuid: "Actor.other", now }), "Actor.harbour"); // latest, within 3s
    assert.equal(locationFromWrites(writes, { traderUuid: "Actor.other", now: now + 5000 }), null); // too old to guess
  });

  test("the fixed words a localized line ends with", () => {
    assert.equal(
      templateTail("{name} came to {location}. The rest is the Judge's call."),
      "The rest is the Judge's call.",
    );
    assert.equal(templateTail("{name} entered the market at {location}"), "");
  });
}

test("a character knows only the markets whose maps hold a reading", () => {
  const maps = [
    { marketUuid: "Actor.o", marketName: "Millbrook", entries: { salt: { dm: "2", time: 50 }, wine: { dm: 0, time: 90 } } },
    { marketUuid: "Actor.e", marketName: "Empty", entries: {} },
    { marketUuid: "Actor.a", marketName: "Old name", entries: { silk: { dm: -1, time: 10 } } },
  ];
  const known = knownMarkets(maps, (/** @type {any} */ uuid) => (uuid === "Actor.a" ? "Harbour" : undefined));
  assert.deepEqual(known.map((/** @type {any} */ m) => [m.marketName, m.latest]), [["Harbour", 10], ["Millbrook", 90]]);
  assert.deepEqual(known[1].beliefs, [{ category: "salt", dm: 2, time: 50 }, { category: "wine", dm: 0, time: 90 }]);
});

test("a route's goods as its trader's maps have them", () => {
  const { rows, unknown } = routeKnowledge({
    goods: [{ key: "wine", label: "Wine" }, { key: "salt", label: "Salt" }, { key: "seaSalt", label: "Sea salt" }, { key: "silk", label: "Silk" }],
    subject: [{ category: "salt", dm: 3 }, { category: "wine", dm: 0 }],
    mate: [{ category: "wine", dm: -2 }],
    reports: [
      { time: 1, beliefs: [{ category: "salt", dm: 3, own: 1 }, { category: "wine", dm: 0, own: 0 }] },
      { time: 2, beliefs: [{ category: "wine", dm: 1, own: 5 }] },
    ],
    sharesOf: (/** @type {any} */ key) => (key === "seaSalt" ? "salt" : key),
  });
  assert.deepEqual(rows, [
    { key: "salt", label: "Salt", mate: null, own: 1, shift: 2, now: 3 },
    { key: "seaSalt", label: "Sea salt", mate: null, own: 1, shift: 2, now: 3 },
    { key: "wine", label: "Wine", mate: -2, own: 0, shift: 0, now: 0 },
  ]);
  assert.equal(unknown, 1);
});

test("with no maps, nothing is known, whatever the reports say", () => {
  const goods = [{ key: "salt", label: "Salt" }];
  assert.deepEqual(routeKnowledge({ goods, subject: [], mate: [], reports: [{ time: 1, beliefs: [{ category: "salt", dm: 3, own: 1 }] }] }), { rows: [], unknown: 1 });
});

{
  const M2 = 200;
  const M3 = 300;
  const monthOf = (/** @type {any} */ t) => (t >= M3 ? M3 : M2);

  test("a month's shop rows are bookmarked and come back", () => {
    const goods = { ledger: [{ partyId: "a", itemKey: "rope", monthStartTime: M3, bought: 2 }, { partyId: "b", itemKey: "rope", monthStartTime: M2, bought: 1 }], existenceRolls: [], totals: [], partyMonths: [] };
    const kept = goodsOfMonth(goods, M3);
    assert.deepEqual(kept.ledger.map((/** @type {any} */ r) => r.partyId), ["a"]);
    // Back in month 2: its rows only; then month 3 again from the bookmark.
    const inM2 = goodsOnArrival(goods, M2, {});
    assert.deepEqual(inM2.ledger.map((/** @type {any} */ r) => r.partyId), ["b"]);
    const inM3 = goodsOnArrival(inM2, M3, kept);
    assert.deepEqual(inM3.ledger.map((/** @type {any} */ r) => [r.partyId, r.bought]), [["a", 2]]);
    // No doubling when the live list already holds the row.
    assert.equal(goodsOnArrival(goods, M3, kept).ledger.length, 1);
  });

  test("posted days wait for their party (or their month)", () => {
    const actions = [
      { id: 1, partyId: "a", status: "pending", postedTime: 310 },
      { id: 2, partyId: "b", status: "pending", postedTime: 210 },
      { id: 3, partyId: "b", status: "done", postedTime: 205 },
    ];
    const byParty = partitionActions(actions, { activePartyId: "a", month: M3, monthOf });
    assert.deepEqual([byParty.live.map((/** @type {any} */ a) => a.id), byParty.parked.map((/** @type {any} */ a) => a.id)], [[1, 3], [2]]);
    const byMonth = partitionActions(actions, { activePartyId: null, month: M3, monthOf });
    assert.deepEqual(byMonth.parked.map((/** @type {any} */ a) => a.id), [2]);
    assert.deepEqual(returningActions(byParty.parked, { activePartyId: "b", month: M2, monthOf }).back.map((/** @type {any} */ a) => a.id), [2]);
    assert.deepEqual(returningActions(byParty.parked, { activePartyId: "a", month: M3, monthOf }).stay.map((/** @type {any} */ a) => a.id), [2]);
  });

  test("other parties' open stays are set aside, then given back", () => {
    const ventures = [
      { partyId: "a", entrantUuid: "", monthStartTime: M3, entered: true, staySettled: false, stayCpPerDay: 90 },
      { partyId: "b", entrantUuid: "", monthStartTime: M2, entered: true, staySettled: false, stayCpPerDay: 50 },
      { partyId: "b", entrantUuid: "", monthStartTime: M2 - 100, entered: true, staySettled: true, stayCpPerDay: 40 },
    ];
    const away = parkStays(ventures, "a", {});
    assert.deepEqual(away.rows.map((/** @type {any} */ v) => v.stayCpPerDay), [90, 0, 40]);
    assert.deepEqual(Object.values(away.setAside), [{ fee: 50, payer: "" }]);
    const back = parkStays(away.rows, "b", away.setAside);
    assert.deepEqual(back.rows.map((/** @type {any} */ v) => v.stayCpPerDay), [0, 50, 40]);
    assert.deepEqual(Object.values(back.setAside), [{ fee: 90, payer: "" }]);
  });

  test("a waiting party's visit has no payer, so a month's end cannot carry it on", () => {
    const visit = (/** @type {any} */ partyId, over = {}) => ({ partyId, entrantUuid: "", monthStartTime: M2, entered: true, staySettled: false, stayCpPerDay: 50, payerUuid: `Actor.${partyId}`, ...over });
    const ventures = [visit("a"), visit("b"), visit("b", { monthStartTime: M2 - 100, staySettled: true }), visit("b", { monthStartTime: M2 - 200, entered: false })];
    const away = parkStays(ventures, "a", {});
    assert.deepEqual(away.rows.map((/** @type {any} */ v) => [v.stayCpPerDay, v.payerUuid]), [[50, "Actor.a"], [0, ""], [50, ""], [50, "Actor.b"]]);
    // Again under the same party: nothing already set aside is lost.
    const again = parkStays(away.rows, "a", away.setAside);
    assert.deepEqual(again, away);
    // With no party running, everything is as it was.
    const back = parkStays(again.rows, null, again.setAside);
    assert.deepEqual(back, { rows: ventures, setAside: {} });
  });

  test("a month's haggling comes back without undoing what is live", () => {
    const row = (/** @type {any} */ actorUuid, /** @type {any} */ category, /** @type {any} */ monthStartTime, /** @type {any} */ steps) => ({ actorUuid, category, monthStartTime, steps });
    const goods = { haggles: [row("A", "salt", M2, 1), row("A", "wine", M3, 2)] };
    const kept = hagglesOfMonth(goods, M2);
    assert.deepEqual(kept, [row("A", "salt", M2, 1)]);
    assert.deepEqual(hagglesOnArrival({ haggles: [row("A", "wine", M3, 2)] }, M2, kept), [row("A", "wine", M3, 2), row("A", "salt", M2, 1)]);
    assert.deepEqual(hagglesOnArrival({ haggles: [row("A", "salt", M2, 3)] }, M2, kept), [row("A", "salt", M2, 3)]);
  });

  test("bookmarks kept and party switches", () => {
    assert.deepEqual(monthsToKeep([100, M2, M3], { clockMonths: [M2], left: M3 }).sort(), [M2, M3]);
    assert.deepEqual(monthsToKeep([100, M2, M3, 400], { keep: 2 }), [400, M3]);
    const s1 = switchParty({ active: null, clocks: {} }, "a", 1000);
    assert.deepEqual(s1, { state: { active: "a", clocks: { a: { time: 1000 } } }, time: 1000 });
    const s2 = switchParty(s1.state, "b", 1500);
    assert.deepEqual([s2.time, s2.state.clocks.a.time, s2.state.active], [1500, 1500, "b"]);
    const s3 = switchParty({ ...s2.state, clocks: { ...s2.state.clocks, b: { time: 900 } } }, "a", 900);
    assert.deepEqual([s3.time, s3.state.clocks.b.time], [1500, 900]);
  });
}

{
  /** Prices of the test's own. */
  /** @type {Record<string, number>} */
  const PRICES = { commonWood: 2, silk: 50, pottery: 3 };
  const goodFor = (/** @type {any} */ key) => (key in PRICES ? { label: key, pricePerStoneGp: PRICES[key] } : null);

  test("a lot's words name its good", () => {
    const named = { "stacks of hardwood planks": "commonWood", "silk scarves": "silk", "boxes of rare furs": "rareFurs", "tusks of ivory": "ivory", "wheels of cheese": "" };
    for (const [words, key] of Object.entries(named)) assert.equal(goodNamed(words), key, words);
    assert.deepEqual(lotLabel("1,200 × glass beads"), { count: 1200, noun: "glass beads" });
    assert.deepEqual(lotLabel("a painted fan"), { count: 1, noun: "a painted fan" });
  });

  test("goods at about the market's price become merchandise by the stone, worth the same in all", () => {
    const planks = stackOf({ label: "5 × stacks of hardwood planks", valueGp: 45, weight6: 120 }, goodFor);
    assert.deepEqual([planks.key, planks.quantity, planks.weight6], ["commonWood", 20, 6]);
    assert.ok(Math.abs(planks.quantity * planks.cost - 45) < 0.001);
  });

  test("a finished piece with a price of its own stays what it is", () => {
    assert.deepEqual(stackOf({ label: "4 × silk scarves", valueGp: 1000, weight6: 8 }, goodFor), { key: "", name: "silk scarves", quantity: 4, cost: 250, weight6: 2 });
    assert.deepEqual(stackOf({ label: "2 × songbirds", valueGp: 80, weight6: 0 }, goodFor), { key: "", name: "songbirds", quantity: 2, cost: 40, weight6: 0 });
  });
}

{
  test("a demand reading is written as acks-extras writes one", () => {
    assert.deepEqual([2, 0, -1, "3", null, undefined, "x"].map(demandText), ["+2", "0", "-1", "+3", "—", "—", "—"]);
  });

  /** A cell or row as the Goods table draws them, as far as the code reads it. */
  const cell = (/** @type {any} */ text, /** @type {any} */ nums) => ({ textContent: text, dataset: {}, classList: { contains: (/** @type {any} */ c) => nums && c === "acks-nums" } });
  const goodsRow = (/** @type {any} */ key, demandIsNums = true) => ({ dataset: { goodRow: key }, children: [cell(key, false), cell("+9", demandIsNums), cell("12", true)] });

  test("the Goods table shows the character's own readings, and nothing where they know nothing", () => {
    /** @type {any[]} */
    const rows = [goodsRow("salt"), goodsRow("wine"), goodsRow("silk", false)];
    showOwnDemand({ querySelectorAll: () => rows }, { salt: { dm: -2 } }, { tip: "Salt map" });
    assert.deepEqual(rows.map((r) => r.children[1].textContent), ["-2", "—", "+9"]);
    assert.equal(rows[0].children[1].dataset.tooltipText, "Salt map");
    assert.equal(rows[0].children[2].textContent, "12");
  });

  test("party-wide demand is put away for players; the Judge loses only the switch", () => {
    const page = () => {
      /** @type {string[]} */
      const hidden = [];
      let clicks = 0;
      return {
        hidden,
        clicks: () => clicks,
        querySelectorAll: (/** @type {any} */ sel) => [{ classList: { add: () => hidden.push(sel) } }],
        querySelector: () => ({ click: () => clicks++ }),
      };
    };
    const judge = page();
    const judgeSheet = { _ventureView: "demand" };
    hidePartyDemand(judgeSheet, judge, { isGM: true });
    assert.equal(judge.hidden.length, 1);
    assert.match(String(judge.hidden[0]), /togglePlayersSeeDemand/u);
    assert.equal(judgeSheet._ventureView, "demand");
    const player = page();
    const sheet = { _ventureView: "demand" };
    hidePartyDemand(sheet, player, { isGM: false });
    assert.equal(player.hidden.length, 3);
    assert.equal(sheet._ventureView, "goods");
    assert.equal(player.clicks(), 1);
  });

  test("market maps: assessments, choices, gifts", () => {
    /** @type {Record<string, number>} */
    const truth = { salt: 2, wine: -1, silk: 0 };
    const trueDmOf = (/** @type {any} */ c) => truth[c] ?? 0;
    const others = Object.values(truth);
    let map = emptyMap("M", "Market");
    map = mapAfterReport(map, { id: "r1", outcome: "success", beliefs: [{ category: "salt", dm: 2 }, { category: "wine", dm: -1 }], picks: 0, time: 10 }, trueDmOf);
    assert.deepEqual(map.entries.salt, { dm: 2, falsified: false, source: "assessment", time: 10 });
    // A false assessment leaves picks; choosing reads another good's demand, never the truth.
    const told = { id: "r2", outcome: "false", beliefs: [], picks: 2, time: 20 };
    map = mapAfterReport(map, told, trueDmOf);
    assert.deepEqual([map.picks, map.picksFalse], [2, true]);
    assert.equal(mapAfterReport({ ...map, picks: 0 }, told, trueDmOf).picks, 0, "the same report adds no picks");
    map = mapAfterChoice(map, ["silk", "salt", "wine"], { trueDmOf, others, time: 30, roller: () => 1 });
    assert.equal(map.picks, 0);
    assert.deepEqual([map.entries.silk.dm, map.entries.silk.falsified], [2, true]);
    assert.deepEqual([map.entries.salt.dm, map.entries.salt.falsified], [-1, true]);
    assert.equal(map.entries.wine.dm, -1, "only two picks: wine keeps its earlier true reading");
    map = mapAfterReveal(map, [["salt", 2], ["silk", 0]], 40, "judge");
    assert.deepEqual(map.entries.salt, { dm: 2, falsified: false, source: "judge", time: 40 });
    assert.deepEqual([decoyDm(2, [2, 2]), decoyDm(-1, [-1]), decoyDm(0, [])], [1, 0, 1], "where every good stands alike, one step off");
    assert.deepEqual([dmText(2), dmText(0), dmText(-3)], ["+2", "0", "−3"]);
  });
}

/** Words and trades of the test's own. */
test("a craft or a profession names the goods it deals in", () => {
  const catalog = [{ key: "salt", label: "Salt" }, { key: "silk", label: "Silk" }];
  const likely = new Map(likelyExpertise([{ name: "Profession (salt dealer)", rank: 1 }], catalog));
  assert.deepEqual([...likely.keys()], ["salt"]);
});

await testAsync("a click rolls at once, a right click asks first", async () => {
  /** @type {any} */ (globalThis).game = { settings: { get: () => "public" } };
  assert.deepEqual(await askRoll({ title: "x" }, { type: "click", button: 0 }), { bonus: 0, messageMode: "public", fields: {} });
  assert.deepEqual([{ type: "click" }, { type: "contextmenu" }, { type: "auxclick", button: 2 }, { type: "auxclick", button: 1 }, null].map(asksWindow), [false, true, true, false, false]);
});

test("a relayed modifier is a whole number within reason", () => {
  assert.deepEqual([situational("3"), situational(-2.7), situational("x"), situational(1e9)], [3, -2, 0, 999]);
});

console.log(`\n${passed} passed`);
