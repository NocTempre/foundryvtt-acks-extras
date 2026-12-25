// @ts-check
/**
 * A venturer's whole trade, on the player's seat with the Judge at the clock:
 * goods bought in one market, a load of cargo contracted for, both carried down
 * the road and sold and delivered in the next, a steady trade route set up
 * between the two, and the visit going on into the next month with no second
 * toll. What is lost of goods nobody watched is the Judge's roll on the way.
 * Every document is the test's own and is swept at its end; every figure typed
 * is the test's own, and every printed one is the import's.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toEqual: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: object) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, uuid: string, to: { x: number, y: number }) => Promise<void>} walkToken
 * @property {(page: Page, slug: string, anchor: string) => Promise<void>} walkGuide
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, uuid: string, name: string) => Promise<string>} heldItem
 */
/** @typedef {{ judge: Page, player: Page, ford: string, harbor: string, trader: string, wagon: string, token: string }} Road */

const { expect, pickFrom, drawnOut, headerMenu } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, openSheet, opens, tab, shut, stored, coin, advanceDay, advanceMonths, rig, walkToken, walkGuide, playerIds, heldItem } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const LOCATION = "acks-extras.location";
const GOOD = "pottery";
const [OBSERVER, OWNER] = [2, 3];
/** Where the two markets stand on the map, four squares of six miles apart. */
const [AT_FORD, AT_HARBOR] = [{ x: 300, y: 300 }, { x: 700, y: 300 }];
/** The stones bought, and of the shippers' cargo taken on. */
const [BOUGHT, CARGO] = [4, 6];
const VENTURE = "system.market.goods.ventures";
const TRIP = "system.market.goods.trips.0";

/** @type {(win: Locator, name: string) => Promise<void>} Turn the Ventures tab to one of its views. */
const view = (win, name) => win.locator(`[data-venture-view="${name}"]`).click();

/** @type {(dialog: Locator) => Promise<void>} Press the one button of a question the module asks. */
const submit = (dialog) => dialog.locator('button[data-action="ok"]').click();

/** @type {(on: Road, win: Locator) => Promise<void>} Let the day posted on a market's tab pass: it waits in Needs you now with a press to withdraw it, and is gone once worked. */
async function workDay({ judge }, win) {
  const waiting = win.locator('[data-action="ventureCancel"]');
  await expect(waiting).toHaveCount(1);
  await advanceDay(judge);
  await expect(waiting).toHaveCount(0, { timeout: 60_000 });
}

/** @type {(on: Road, market: string) => Promise<Locator>} Open a market on the player's seat and bring the wagon through its gate, which takes a day. */
async function enter(on, market) {
  const win = await openSheet(on.player, market);
  await tab(win, "ventures");
  await win.locator(`[data-entry="vehicle"][value="${on.wagon}"]`).check();
  await win.locator('[data-action="ventureEnter"]').click();
  await workDay(on, win);
  await stored(on.judge, market, `${VENTURE}.0.entered`).toBe(true);
  return win;
}

/** @type {(on: Road, win: Locator) => Promise<void>} Spend a day finding who trades the good, then pick it. */
async function solicit(on, win) {
  await view(win, "goods");
  await win.locator('[data-goods-scope="all"]').click();
  await win.locator(`[data-good-row="${GOOD}"] [data-action="ventureSolicit"]`).click();
  await workDay(on, win);
  // The first good open to trade is picked already.
  const [desk, pick] = [win.locator(`[data-good="${GOOD}"]`), win.locator(`[data-good-pick="${GOOD}"]`)];
  await expect(desk.or(pick).first()).toBeVisible();
  if (await pick.count()) await pick.click();
}

/** @type {(win: Locator, deal: { way: "buy" | "sell", stones: number, hold: string }) => Promise<void>} Trade the picked good. */
async function trade(win, { way, stones, hold }) {
  const desk = win.locator(`[data-good="${GOOD}"]`).first();
  await desk.locator(`[data-offer-way][value="${way}"]`).click();
  await desk.locator('[data-offer="stones"]').fill(String(stones));
  await pickFrom(desk.locator('[data-offer="hold"]'), hold);
  await desk.locator('[data-action="ventureTrade"]').click();
}

/** @type {(ledger: Ledger, name: string, extra: object) => Promise<Made>} */
const market = (ledger, name, extra) => ledger.create("Actor", { name, type: LOCATION, ownership: { default: OBSERVER }, system: { market: { marketClassOverride: 4 } }, ...extra });

/** @type {(seats: Seats) => Promise<Road>} Two markets on one map, and the player's venturer at the first with a wagon and coin. */
async function road({ judge, player, ledger }) {
  const { player: seat } = await playerIds(judge);
  const mine = { ownership: { default: 0, [seat]: OWNER } };
  const ford = await market(ledger, "Old ford", {});
  const harbor = await market(ledger, "Old harbor", {});
  const trader = await ledger.create("Actor", { name: "Marcus", type: "character", ...mine });
  await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 5000, coppervalue: 100 } }, { parent: trader.uuid });
  const wagon = await ledger.create("Actor", { name: "Old cart", type: "acks-extras.vehicle", ...mine, system: { kind: "land", cargo: { capacityStone: 100 } } });
  const scene = await ledger.create("Scene", { name: "Old road", width: 1200, height: 800, padding: 0, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  const parent = { parent: scene.uuid };
  await ledger.create("Token", { name: "Old ford", actorId: ford.id, actorLink: true, ...AT_FORD }, parent);
  await ledger.create("Token", { name: "Old harbor", actorId: harbor.id, actorLink: true, ...AT_HARBOR }, parent);
  const token = await ledger.create("Token", { name: "Marcus", actorId: trader.id, actorLink: true, ...AT_FORD }, parent);
  return { judge, player, ford: ford.uuid, harbor: harbor.uuid, trader: trader.uuid, wagon: wagon.uuid, token: token.uuid };
}

/** @type {(on: Road) => Promise<void>} At the first market: buy, lose some of it unwatched, contract for cargo, take it aboard under a watcher's eye, and leave. */
async function loadUp(on) {
  const { judge, player, ford, trader, wagon } = on;
  const win = await enter(on, ford);

  // Goods view: a day's solicitation, the haggling, the purchase into the wagon.
  await solicit(on, win);
  for (const seat of [judge, player]) await rig(seat, 0);
  await win.locator(`[data-good="${GOOD}"] [data-action="ventureHaggle"]`).first().click();
  await stored(judge, ford, "system.market.goods.haggles.0.state").toBe("agreed");
  const purse = await coin(judge, trader);
  await trade(win, { way: "buy", stones: BOUGHT, hold: wagon });
  await stored(judge, wagon, "items.0.system.quantity").toBe(BOUGHT);
  await expect.poll(() => coin(judge, trader)).toBeLessThan(purse);

  // Carriage view: the trip as the guide announces it, its miles read off the map.
  await walkGuide(player, "markets", "announce-a-trip");
  await stored(judge, ford, `${TRIP}.miles.road`).toBe(24);
  await win.locator('[data-carriage="ask"][data-kind="shippers"]').click();
  await workDay(on, win);

  // The goods bought were handled with nobody watching: only the Judge is asked what was lost, and types half.
  await expect(win.locator('[data-holding="loss"]')).toHaveCount(0);
  const desk = await openSheet(judge, ford);
  await tab(desk, "ventures");
  const board = await opens(desk.locator('[data-holding="loss"]'), "right");
  await board.locator('[name="lossPct"]').fill("50");
  await submit(board);
  await stored(judge, wagon, "items.0.system.quantity").toBe(BOUGHT / 2);
  await expect(desk.locator('[data-holding="loss"]')).toHaveCount(0);
  await shut(desk);

  // The contract, thrown at its best, then the cargo aboard with Marcus beside it. A charter somebody offered that day stands below the trip announced.
  await win.locator('[data-carriage="contract"]').click();
  await stored(judge, ford, `${TRIP}.offers.0.state`).toBe("agreed");
  const take = await opens(win.locator('[data-carriage="take"]').first());
  await take.locator('[name="amount"]').fill(String(CARGO));
  await pickFrom(take.locator('[name="holdUuid"]'), wagon);
  await submit(take);
  await stored(judge, ford, `${TRIP}.offers.0.state`).toBe("taken");
  await stored(judge, wagon, "items.length").toBe(2);
  // The market is drawn again more than once as the cargo is written; a press between two drawings reaches neither.
  await drawnOut(win);
  await pickFrom(win.locator("[data-venture-watch]"), trader);
  await stored(judge, ford, `${VENTURE}.0.watchUuid`).toBe(trader);
  await stored(judge, ford, `${VENTURE}.0.handled.length`).toBe(0);
  await advanceDay(judge);

  await win.locator("[data-ask]").filter({ hasText: label("ACKS-MARKETS.ventures.leave") }).click();
  await win.locator('[data-action="ventureLeave"]').click();
  await stored(judge, ford, `${VENTURE}.0.entered`).toBe(false);
  await shut(win);
}

/** @type {(on: Road) => Promise<Locator>} At the second market: deliver the cargo and sell the goods, the Judge clearing what nobody watched. */
async function sellUp(on) {
  const { judge, ford, harbor, trader, wagon } = on;
  const win = await enter(on, harbor);
  const purse = await coin(judge, trader);
  await win.locator('[data-carriage="deliver"]').first().click();
  await stored(judge, ford, `${TRIP}.status`).toBe("delivered");
  await expect.poll(() => coin(judge, trader)).toBeGreaterThan(purse);
  await stored(judge, wagon, "items.length").toBe(1);

  await solicit(on, win);
  const before = await coin(judge, trader);
  await trade(win, { way: "sell", stones: BOUGHT / 2, hold: wagon });
  await stored(judge, wagon, "items.length").toBe(0);
  await expect.poll(() => coin(judge, trader)).toBeGreaterThan(before);
  await advanceDay(judge);

  // Two lots went unwatched here: the first pressed as nothing lost, the next rolled from the page's dice.
  const desk = await openSheet(judge, harbor);
  await tab(desk, "ventures");
  await expect(desk.locator('[data-holding="loss"]')).toHaveCount(2);
  await desk.locator('[data-holding="lossNone"]').first().click();
  await expect(desk.locator('[data-holding="loss"]')).toHaveCount(1);
  await desk.locator('[data-holding="loss"]').click();
  await expect(desk.locator('[data-holding="loss"]')).toHaveCount(0);
  await shut(desk);
  return win;
}

/** @type {(on: Road) => Promise<void>} The Judge gives the venturer, on their Trade tab, a steady route that joins the two markets and carries the good. */
async function setRoute({ judge, ford, harbor, trader }) {
  const sheet = await openSheet(judge, trader);
  // A character with no trader's proficiency is marked one from the sheet's own menu, and has the tab from then on.
  await headerMenu(sheet, label("ACKS-MARKETS.trader.menuOff"));
  await tab(sheet, "trade");
  await sheet.locator('[data-action="traderView"][data-view="holdings"]').click();
  const page = await opens(sheet.locator('[data-action="itemCreate"][data-type="acks-extras.tradeRoute"]'));
  await page.locator('[name="name"]').fill("Old road");
  await page.locator('[name="name"]').press("Tab");
  const route = await heldItem(judge, trader, "Old road");
  for (const [name, value, at] of /** @type {[string, string, string][]} */ ([["system.markets.0", ford, "markets.0"], ["system.markets.1", harbor, "markets.1"], ["system.goods.0", GOOD, "goods.0"]])) {
    await pickFrom(page.locator(`[name="${name}"]`), value);
    await stored(judge, route, `system.${at}`).toBe(value);
  }
  await shut(page);
  await shut(sheet);
}

test("a venturer carries goods and cargo from one market to the next, and trades on there month after month @corpus", { annotation: { type: "replaces", description: "market-venture" } }, async ({ judge, player, ledger }) => {
  test.slow();
  // The first market's days all fall in one month of the world calendar.
  await advanceMonths(judge, 1);
  const on = await road({ judge, player, ledger });
  const { harbor, token, trader } = on;
  await loadUp(on);

  // Down the road, a day's travel.
  await walkToken(judge, token, AT_HARBOR);
  await advanceDay(judge);
  const win = await sellUp(on);
  await setRoute(on);
  await expect(win.locator(`[data-good-row="${GOOD}"]`)).toContainText(label("ACKS-MARKETS.goods.route"));

  // The next month: the visit stands, the gate asks nothing again, and only the stay already owed is paid.
  await advanceMonths(judge, 1);
  await stored(judge, harbor, `${VENTURE}.length`).toBe(2);
  await stored(judge, harbor, `${VENTURE}.1.entered`).toBe(true);
  await stored(judge, harbor, `${VENTURE}.1.tollCp`).toBe(0);
  await stored(judge, harbor, `${VENTURE}.0.staySettled`).toBe(true);
  await expect(win.locator("[data-venture-entry]")).toHaveCount(0);
  await solicit(on, win);
  const purse = await coin(judge, trader);
  await trade(win, { way: "buy", stones: 1, hold: on.wagon });
  await expect.poll(() => coin(judge, trader)).toBeLessThan(purse);

  // And back: the return trip opens filled in from the one just made.
  await view(win, "carriage");
  const back = await opens(win.locator('[data-carriage="plan"]').first());
  await expect(back.locator('[name="destinationUuid"]')).toHaveValue(on.ford);
  await expect(back.locator('[name="miles.road"]')).toHaveValue("24");
  // Pressed with no day typed, from the other page, it goes back to the page that lacks it.
  await back.locator('[data-action="tab"][data-tab="impact"]').click();
  await expect(back.locator('[name="daysAway"]')).toBeHidden();
  await back.locator('[data-action="ok"]').click();
  await expect(back.locator('[name="daysAway"]')).toBeVisible();
  await back.locator('[name="daysAway"]').fill("3");
  await submit(back);
  await stored(judge, harbor, `${TRIP}.destinationUuid`).toBe(on.ford);
});
