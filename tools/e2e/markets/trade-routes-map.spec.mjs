// @ts-check
/**
 * Trade routes as a Judge makes them in their window and picks them on the map,
 * and as a player sees them whose trader has been to no market. Every document is the test's own, and so
 * is every figure typed.
 */
import { test, expect, live, drawRoad, fillSocket, headerMenu, label, openSheet, playerIds, pressMap, rejoin, shut, stored, tab, viewScene, trading } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("../guide.mjs").Seats} Seats */
/** @typedef {{ id: string, uuid: string }} Made */

const NEW = { annotation: { type: "replaces", description: "trade-routes-map" } };
const [OBSERVER, OWNER] = [2, 3];
const GOODS = "system.market.goods";
const GOOD = "pottery";

const idsOf = /** @type {(judge: Page) => Promise<{ player: string }>} */ (/** @type {unknown} */ (playerIds));

/** @type {(key: string, data?: object) => string} */
const R = (key, data) => label(`ACKS-MARKETS.routes.${key}`, data);

/** @type {(page: Page, name: string) => Locator} an open page of the routes window, its tab apart */
const pane = (page, name) => page.locator(`section[data-tab="${name}"]`);

/** @type {(seats: Pick<Seats, "judge" | "ledger">) => Promise<{ ford: Made, harbor: Made, scene: Made }>} Two markets with demand of their own, and a bent road between them. */
async function country({ judge, ledger }) {
  const place = (/** @type {string} */ name, /** @type {number} */ modifier, /** @type {number} */ marketClassOverride) => ledger.create("Actor", { name, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { market: { marketClassOverride, goods: { demand: [{ category: GOOD, modifier }] } } } });
  const [ford, harbor] = [await place("Old ford", 3, 3), await place("Old harbor", -2, 5)];
  const scene = await ledger.create("Scene", { name: "Old road", width: 1200, height: 800, padding: 0, ownership: { default: OBSERVER }, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  const parent = { parent: scene.uuid };
  for (const [{ id }, x] of /** @type {[Made, number][]} */ ([[ford, 300], [harbor, 700]])) await ledger.create("Token", { actorId: id, actorLink: true, x, y: 300 }, parent);
  await drawRoad(judge, ledger, scene.uuid, [[350, 350], [550, 200], [750, 350]]);
  return { ford, harbor, scene };
}

/** @type {(judge: Page, from: Made, to: Made) => Promise<Locator>} Open New route from a market's Demand view and name the other end; answers the market's own window. */
async function newRoute(judge, from, to) {
  const sheet = await openSheet(judge, from.uuid);
  await tab(sheet, "ventures");
  await sheet.locator('[data-venture-view="demand"]').click();
  await sheet.locator('[data-route="add"]').click();
  await fillSocket(pane(judge, "new").locator('[data-bucket="to"]'), to.uuid);
  await expect(pane(judge, "new").locator('[data-action="pickWay"][aria-pressed="true"]')).toContainText(R("miles", { miles: 30 }));
  return sheet;
}

test("a route follows its road, moves the smaller market alone, and is warned of the second time @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, harbor } = await country({ judge, ledger });
  await newRoute(judge, ford, harbor);
  await pane(judge, "new").locator('[data-action="ok"]').click();
  await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.0.miles`).toBe(30);

  // The harbor's own figure stands, and what the route moves is a row of its own.
  await stored(judge, harbor.uuid, `${GOODS}.demand.0.modifier`).toBe(-2);
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.0.category`).toBe(GOOD);
  await stored(judge, ford.uuid, `${GOODS}.demandShifts.length`).toBe(0);

  // A figure typed over a shift is marked, and the mark puts the worked one back.
  const page = pane(judge, "demand");
  await trading.turnToGood(judge, GOOD);
  await page.locator(`[data-figure="shift"][data-key="${GOOD}"]`).fill("4");
  await page.locator(`[data-figure="shift"][data-key="${GOOD}"]`).press("Tab");
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.0.byHand`).toBe(4);
  await page.locator(`[data-action="ownFigure"][data-key="${GOOD}"]`).click();
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.0.byHand`).toBe(null);

  // Beyond the harbor's range it is told of and moves nothing, until the Judge keeps it.
  await page.locator('[data-figure="miles"]').fill("900");
  await page.locator('[data-figure="miles"]').press("Tab");
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(0);
  await page.locator('[data-action="keepRoute"]').click();
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);

  // The same route again.
  await newRoute(judge, ford, harbor);
  await expect(pane(judge, "new")).toContainText(R("alreadyThere"));
  await pane(judge, "new").getByRole("button", { name: R("openIt") }).click();
  await pane(judge, "demand").locator('[data-action="dropRoute"]').click();
  await judge.getByRole("dialog").locator('[data-action="yes"]').click();
  await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.length`).toBe(0);
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(0);
});

test("the map draws the routes, and a press on a line picks one", NEW, async ({ judge, ledger }) => {
  const { ford, harbor, scene } = await country({ judge, ledger });
  const sheet = await newRoute(judge, ford, harbor);
  await pane(judge, "new").locator('[data-action="ok"]').click();
  await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.length`).toBe(1);
  // Both windows lie over the map.
  for (const win of [trading.routesWindow(judge), sheet]) await shut(win);
  await viewScene(judge, scene.id);
  await judge.locator('button[data-action="control"][data-control="acksBattlemap"]').click();
  await judge.locator('button[data-tool="mapModes"]').click();
  const modes = judge.locator("#acks-extras-map-modes");
  await modes.locator("[data-mode]").filter({ hasText: R("title") }).click();
  await expect(modes).toContainText(R("pickOne"));
  // Halfway along the first stretch of the road.
  await pressMap(judge, { x: 450, y: 275 });
  await expect(modes).toContainText(R("between", { from: "Old ford", to: "Old harbor" }));
  await modes.locator('[data-act="open"]').click();
  await expect(pane(judge, "demand")).toBeVisible();

  // The mode is kept, so the world opens on it before its tables are read; an error logged there fails the test.
  await rejoin(judge);
  await viewScene(judge, scene.id);
  await judge.locator('button[data-action="control"][data-control="acksBattlemap"]').click();
  await judge.locator('button[data-tool="mapModes"]').click();
  await expect(modes).toContainText(R("pickOne"));
  await pressMap(judge, { x: 450, y: 275 });
  await expect(modes).toContainText(R("between", { from: "Old ford", to: "Old harbor" }));
});

test("a player's window holds no market their trader has not been to, and no way to make a route between markets", NEW, async ({ judge, player, ledger }) => {
  const { ford, harbor } = await country({ judge, ledger });
  const { player: seat } = await idsOf(judge);
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character", ownership: { default: 0, [seat]: OWNER } });
  await headerMenu(await openSheet(judge, marcus.uuid), label("ACKS-MARKETS.trader.menuOff"));
  await newRoute(judge, ford, harbor);
  await pane(judge, "new").locator('[data-action="ok"]').click();
  await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.length`).toBe(1);

  const sheet = await openSheet(player, marcus.uuid);
  await tab(sheet, "trade");
  await sheet.locator('[data-action="traderView"][data-view="holdings"]').click();
  await sheet.locator('[data-action="traderRoutes"]').click();
  // The trader has been to neither market, so the route between them is not theirs to know.
  await expect(pane(player, "steady")).toBeVisible();
  for (const judges of ["new", "traffic"]) await expect(player.locator(`[data-action="tab"][data-tab="${judges}"]`)).toHaveCount(0);
  await trading.routesWindow(player).locator('[data-action="openTabGroup"]').filter({ hasText: R("group.routes") }).click();
  await expect(pane(player, "all")).toContainText(R("noRoutes"));
  await expect(pane(player, "all")).not.toContainText("Old ford");
});
