// @ts-check
/**
 * The Way page of the trade routes window, by road and by water, with each
 * figure read off a map and set by hand, what a ship makes of the depth, and
 * what a player sees; and a route that comes with no miles, as a book's does,
 * which takes them from the map or from the Judge. Every figure is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("../play.mjs").Made} Made */
/** @typedef {import("../play.mjs").Ledger} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(key: string, data?: object) => string} label
 */

const { expect, trading, fillSocket } = fixtures;
const { barred, figure, linesOf, mapWith, openAsTrader, openRoute, pane, routeByHand, says, town, traveller, turnTo, type } = trading;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, openSheet, shut, stored, playerIds, label } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const ROUTE = "system.market.goods.tradeRoutes.0";
const OWNER = 3;
/** The bend both the road and the river follow between the two markets, thirty miles long. */
const BEND = [[350, 350], [550, 200], [750, 350]];
const WAY = 30;
const wayText = (/** @type {string} */ key, /** @type {object} */ data = {}) => label(`ACKS-MARKETS.way.${key}`, data);

/** @type {(ledger: Ledger, flags: object, route?: (harbor: string) => object[]) => Promise<{ ford: Made, harbor: Made, scene: () => Promise<Made> }>} Two markets with demand, and the map they come to stand on once `scene` is asked for. */
async function twoMarkets(ledger, flags, route) {
  const harbor = await ledger.create("Actor", town("Old harbor", 5, { pottery: -2 }));
  const ford = await ledger.create("Actor", town("Old ford", 3, { pottery: 3 }, { goods: route ? { tradeRoutes: route(harbor.uuid) } : {} }));
  return { ford, harbor, scene: () => ledger.create("Scene", mapWith("Old valley", [{ actorId: ford.id, x: 300, y: 300 }, { actorId: harbor.id, x: 700, y: 300 }], [{ points: BEND, flags }])) };
}

/** @type {(at: Locator, name: string) => Promise<void>} Put a figure back to the map's with its open hands. */
const back = (at, name) => at.locator(`[data-action="ownFigure"][data-name="${name}"]`).first().click();

test("a river's depth and current are typed on its line, and the route's way reads them @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, harbor, scene } = await twoMarkets(ledger, { water: { kind: "river", name: "Old river" } });
  const map = await scene();
  for (const uuid of await linesOf(judge, map.uuid)) {
    const win = await openSheet(judge, uuid);
    await win.getByLabel(label("ACKS-BATTLEMAP.water.depth"), { exact: true }).fill("8");
    await win.getByLabel(label("ACKS-BATTLEMAP.water.depth"), { exact: true }).press("Tab");
    await stored(judge, uuid, "flags.acks-extras.water.depth").toBe(8);
    await win.getByLabel(label("ACKS-BATTLEMAP.water.currentLabel"), { exact: true }).selectOption("slow");
    await stored(judge, uuid, "flags.acks-extras.water.current").toBe("slow");
    await win.getByLabel(label("ACKS-BATTLEMAP.water.flowLabel"), { exact: true }).selectOption("along");
    await stored(judge, uuid, "flags.acks-extras.water.flow").toBe("along");
    await shut(win);
  }
  await routeByHand(judge, { from: ford.uuid, to: harbor.uuid, water: true });
  await stored(judge, ford.uuid, `${ROUTE}.miles`).toBe(WAY);
  await turnTo(judge, "way");
  const way = pane(judge, "way");
  await expect(way).toContainText("Old river");
  await expect(figure(way, "wayDepth")).toHaveValue("8");
  await expect(figure(way, "wayCurrent")).toHaveValue("slow");
  await expect(figure(way, "wayFlow")).toHaveValue("on");

  // A ship that draws more than the river is deep cannot pass; one that draws nothing to speak of can.
  const ship = await ledger.create("Actor", { name: "Old barge", type: "acks-extras.vehicle", system: { kind: "sea", draft: 9 } });
  await fillSocket(way.locator('[data-bucket="vehicle"]'), ship.uuid);
  await expect(way).toContainText(wayText("is.blocked", { where: "Old river" }));
  await type(figure(way, "wayDepth"), 90);
  await stored(judge, ford.uuid, `${ROUTE}.stretches.0.depth`).toBe(90);
  await expect(way).toContainText(wayText("is.safe"));
  await back(way, "wayDepth");
  await stored(judge, ford.uuid, `${ROUTE}.stretches.length`).toBe(0);
  await expect(figure(way, "wayDepth")).toHaveValue("8");
  await type(figure(way, "draft"), 1);
  await stored(judge, ship.uuid, "system.draft").toBe(1);

  // Depth never moves the range or the miles.
  await stored(judge, ford.uuid, `${ROUTE}.miles`).toBe(WAY);
});

test("by road the Judge sets the ground, the miles, the range and a new road's price, and a player reads the way alone @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  const { ford, harbor, scene } = await twoMarkets(ledger, { road: { surface: "gravel" } });
  await scene();
  await routeByHand(judge, { from: ford.uuid, to: harbor.uuid });
  await turnTo(judge, "way");
  const way = pane(judge, "way");
  await expect(way).toContainText(wayText("wheels"));
  await expect(figure(way, "wayRoad").first()).toHaveValue("gravel");

  await figure(way, "wayGround").first().selectOption("swamp");
  await stored(judge, ford.uuid, `${ROUTE}.stretches.0.ground`).toBe("swamp");
  await stored(judge, ford.uuid, `${ROUTE}.miles`).toBe(WAY);
  await type(figure(way, "wayMiles").first(), 24);
  await stored(judge, ford.uuid, `${ROUTE}.stretches.0.miles`).toBe(24);
  await stored(judge, ford.uuid, `${ROUTE}.miles`).toBe(24);
  await back(way, "wayMiles");
  await stored(judge, ford.uuid, `${ROUTE}.miles`).toBe(WAY);

  // Swamp with no road stops wheels.
  await figure(way, "wayRoad").first().selectOption("none");
  await expect(barred(way)).toBeVisible();

  // The range is the market's own, and a price typed is marked and taken back.
  await type(figure(way, "reach", harbor.uuid), 7);
  await stored(judge, harbor.uuid, "system.market.goods.reach.road").toBe(7);
  await expect(way).toContainText(says("over", { range: 7 }));
  await back(way, "reach");
  await stored(judge, harbor.uuid, "system.market.goods.reach.road").toBe(null);
  await type(figure(way, "roadPrice"), 1234);
  await stored(judge, ford.uuid, `${ROUTE}.build.gp`).toBe(1234);

  const marcus = await ledger.create("Actor", traveller("Marcus", [ford.uuid, harbor.uuid], { ownership: { default: 0, [seat]: OWNER } }));
  await openAsTrader(judge, player, marcus.uuid);
  await turnTo(player, "way");
  const theirs = pane(player, "way");
  await expect(figure(theirs, "wayMiles").first()).toBeDisabled();
  await expect(figure(theirs, "reach")).toHaveCount(0);
  await expect(figure(theirs, "roadPrice")).toHaveCount(0);
  await expect(theirs).not.toContainText("1234");
});

test("a route that comes with no miles moves nothing until the map or the Judge gives them @corpus", NEW, async ({ judge, ledger }) => {
  // Each its own id: a market that comes with a route another holds is a copy, and loses it.
  const bare = (/** @type {string} */ id) => (/** @type {string} */ marketUuid) => [{ id, marketUuid, miles: 0, water: false }];
  const { ford, harbor, scene } = await twoMarkets(ledger, { road: { surface: "gravel" } }, bare("printedroute0001"));
  await openRoute(judge, ford.uuid);
  const page = pane(judge, "demand");
  await expect(page).toContainText(says("state.unmeasured"));
  await stored(judge, harbor.uuid, "system.market.goods.demandShifts.length").toBe(0);
  // Both markets come to stand on a map with a road between them.
  await scene();
  await stored(judge, ford.uuid, `${ROUTE}.miles`).toBe(WAY);
  await stored(judge, ford.uuid, `${ROUTE}.typed`).toBe(false);
  await stored(judge, harbor.uuid, "system.market.goods.demandShifts.length").toBe(1);

  // Two that no map joins are given their miles by hand.
  const other = await twoMarkets(ledger, {}, bare("printedroute0002"));
  await openRoute(judge, other.ford.uuid);
  await expect(page).toContainText(says("state.unmeasured"));
  await type(figure(page, "miles"), 12);
  await stored(judge, other.ford.uuid, `${ROUTE}.miles`).toBe(12);
  await expect(page).not.toContainText(says("state.unmeasured"));
  await stored(judge, other.harbor.uuid, "system.market.goods.demandShifts.length").toBe(1);
});
