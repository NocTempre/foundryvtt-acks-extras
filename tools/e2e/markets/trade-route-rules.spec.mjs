// @ts-check
/**
 * The rules of a trade route between markets, played in its window: how far it
 * reaches by road and by water, what a market's own demand and a route's share
 * of it do apart, what a player is shown, the same route laid twice, each
 * covenant's load, what the Judge may set over a refusal, and what becomes of a
 * route when its market changes, goes or is copied. A range is read off the
 * window, never stated; every other figure is the test's own.
 */
// owner-asked: "I definitely want comprehensive tests and hand clone proofs of the dual magic updated sheet, the gladiator school factions, the skirmish mode, and the trade route tools ASAP."
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toBeGreaterThan: (than: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string }>} playerIds
 * @property {(page: Page, key: string) => Promise<string>} goodRef
 * @property {(page: Page, uuid: string) => Promise<void>} removeDoc
 */

const { expect, trading, play, fillSocket } = fixtures;
const { says, pane, figure, type, town, traveller, steadyData, routeByHand, newRoute, steadyEnds, traderWindow } = trading;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, openSheet, tab, shut, stored, playerIds, goodRef, removeDoc } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const GOODS = "system.market.goods";
const [GOOD, OTHER] = ["pottery", "tools"];
const OWNER = 3;
/** The way between, shorter than any market's range. */
const NEAR = 5;

/** @type {(ledger: Ledger, more?: { ford?: object, harbor?: object }) => Promise<{ ford: Made, harbor: Made }>} A large market and a small one, no map between them. */
const pair = async (ledger, { ford = {}, harbor = {} } = {}) => ({
  ford: await ledger.create("Actor", town("Old ford", 3, { [GOOD]: 3 }, ford)), harbor: await ledger.create("Actor", town("Old harbor", 5, { [GOOD]: -2 }, harbor)),
});

/** @type {(page: Page, uuid: string) => Promise<string>} */
const demandAt = (page, uuid) => trading.demandAt(page, uuid, GOOD);

for (const water of [false, true]) {
  test(`a route by ${water ? "water" : "road"} reaches to the mile of the shorter range and no further @corpus`, NEW, async ({ judge, ledger }) => {
    const { ford, harbor } = await pair(ledger);
    const fresh = await newRoute(judge, ford.uuid, harbor.uuid);
    if (water) await fresh.locator('[data-action="setWater"][data-water="1"]').click();
    await type(figure(fresh, "draftMiles"), NEAR);
    await expect(fresh).not.toContainText(says("outOfRange"));
    const ranges = await trading.rangesShown(fresh);
    expect(ranges).toHaveLength(2);
    const edge = Math.min(...ranges);
    expect(edge).toBeGreaterThan(0);
    // The larger market reaches further: it is the smaller's range that binds.
    expect(ranges[0]).toBeGreaterThan(edge);
    await type(figure(fresh, "draftMiles"), edge);
    await expect(fresh).not.toContainText(says("outOfRange"));
    await type(figure(fresh, "draftMiles"), edge + 1);
    await expect(fresh).toContainText(says("outOfRange"));

    // Laid anyway it is kept by the Judge's word and moves demand; left to the range it moves nothing, until it is back at the edge.
    await fresh.locator('[data-action="ok"]').click();
    await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.0.water`).toBe(water);
    await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.0.miles`).toBe(edge + 1);
    await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
    const page = pane(judge, "demand");
    await expect(page).toContainText(says("keptByHand"));
    await page.locator('[data-action="keepRoute"]').click();
    await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(0);
    await expect(page).toContainText(says("movesNothing"));
    await type(figure(page, "miles"), edge);
    await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
  });
}

test("a market's own demand, a route's shift and the Judge's pin are three figures, each changed alone @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, harbor } = await pair(ledger);
  await routeByHand(judge, { from: ford.uuid, to: harbor.uuid, miles: NEAR });
  const page = pane(judge, "demand");
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
  await trading.turnToGood(judge, GOOD);
  const shift = Number(await figure(page, "shift", GOOD).inputValue());
  expect(shift).toBeGreaterThan(0);
  expect(Number(await demandAt(judge, harbor.uuid))).toBe(-2 + shift);

  // The market's own figure typed on the route's page is written to the market, and the shift worked from it.
  await type(figure(page, "own", GOOD), 1);
  await stored(judge, harbor.uuid, `${GOODS}.demand.0.modifier`).toBe(1);
  await type(figure(page, "shift", GOOD), 4);
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.0.byHand`).toBe(4);
  expect(await demandAt(judge, harbor.uuid)).toBe("5");

  // A shift typed for a good the route does not move is kept, and none at all is not the same as nought.
  await trading.turnToGood(judge, OTHER);
  await type(figure(page, "shift", OTHER), 2);
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(2);
  await stored(judge, harbor.uuid, `${GOODS}.demand.length`).toBe(1);
  await type(figure(page, "own", OTHER), 0);
  await stored(judge, harbor.uuid, `${GOODS}.demand.length`).toBe(2);

  // Pinned, the good stands where the Judge put it, whatever the route does.
  const sheet = await openSheet(judge, harbor.uuid);
  await tab(sheet, "ventures");
  await sheet.locator('[data-venture-view="demand"]').click();
  await sheet.locator(`[data-action="pinDemand"][data-category="${GOOD}"]`).click();
  await stored(judge, harbor.uuid, `${GOODS}.demandOverrides.0.modifier`).toBe(5);
  await trading.turnToGood(judge, GOOD);
  await expect(figure(page, "shift", GOOD)).toBeDisabled();
  await type(figure(page, "own", GOOD), -3);
  await stored(judge, harbor.uuid, `${GOODS}.demand.0.modifier`).toBe(-3);
  await expect(sheet.locator(`[data-demand="${GOOD}"]`)).toHaveValue("5");
});

test("a market whose class changes, by any window, has its routes worked again @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, harbor } = await pair(ledger);
  await routeByHand(judge, { from: ford.uuid, to: harbor.uuid, miles: NEAR });
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
  await stored(judge, ford.uuid, `${GOODS}.demandShifts.length`).toBe(0);
  // The small one is made the larger: the other gives way instead.
  const sheet = await openSheet(judge, harbor.uuid);
  await tab(sheet, "gmMarket");
  await sheet.locator('select[name="system.market.marketClassOverride"]').selectOption("1");
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(0);
  await stored(judge, ford.uuid, `${GOODS}.demandShifts.length`).toBe(1);
});

test("the same route is told of from either end and another way beside it is not, and two on one pair move demand once @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, harbor } = await pair(ledger);
  await routeByHand(judge, { from: ford.uuid, to: harbor.uuid, miles: NEAR });
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
  const moved = await demandAt(judge, harbor.uuid);

  const back = await newRoute(judge, harbor.uuid, ford.uuid);
  await expect(back).toContainText(says("alreadyThere"));
  await expect(back.locator('[data-action="ok"]')).toHaveText(new RegExp(says("addAnyway"), "u"));
  await back.locator('[data-action="setWater"][data-water="1"]').click();
  await expect(back).not.toContainText(says("alreadyThere"));
  await type(figure(back, "draftMiles"), NEAR + 1);
  await back.locator('[data-action="ok"]').click();
  await stored(judge, harbor.uuid, `${GOODS}.tradeRoutes.length`).toBe(1);
  expect(await demandAt(judge, harbor.uuid)).toBe(moved);
});

test("a route whose market is gone, and a trader's route to it, are still found and dropped @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, harbor } = await pair(ledger);
  const [road, left] = ["Down the reeds", "Old harbor"];
  const marcus = await ledger.create("Actor", traveller("Marcus", [ford.uuid, harbor.uuid]));
  await ledger.create("Item", steadyData(road, [ford.uuid, harbor.uuid], [GOOD, GOOD]), { parent: marcus.uuid });
  await routeByHand(judge, { from: harbor.uuid, to: ford.uuid, miles: NEAR });
  await stored(judge, harbor.uuid, `${GOODS}.tradeRoutes.length`).toBe(1);
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
  await removeDoc(judge, ford.uuid);
  // What it moved is taken back at once.
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(0);

  await trading.turnTo(judge, "all");
  const all = pane(judge, "all");
  await expect(all.getByText(says("state.gone"))).toHaveCount(2);
  await all.getByRole("button", { name: road }).click();
  await trading.turnTo(judge, "steady");
  await pane(judge, "steady").locator('[data-action="dropSteady"]').click();
  await judge.getByRole("dialog").locator('[data-action="yes"]').click();
  await stored(judge, marcus.uuid, "items.length").toBe(0);

  await trading.turnTo(judge, "all");
  await all.getByRole("button", { name: left, exact: true }).click();
  await trading.turnTo(judge, "demand");
  await pane(judge, "demand").locator('[data-action="dropRoute"]').click();
  await judge.getByRole("dialog").locator('[data-action="yes"]').click();
  await stored(judge, harbor.uuid, `${GOODS}.tradeRoutes.length`).toBe(0);
});

test("a copied market brings its own demand and none of the routes @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, harbor } = await pair(ledger);
  await routeByHand(judge, { from: harbor.uuid, to: ford.uuid, miles: NEAR });
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
  const copy = await trading.duplicate(judge, harbor.uuid);
  ledger.track(copy, "Actor");
  await stored(judge, copy, `${GOODS}.demand.0.modifier`).toBe(-2);
  await stored(judge, copy, `${GOODS}.tradeRoutes.length`).toBe(0);
  await stored(judge, copy, `${GOODS}.demandShifts.length`).toBe(0);
  await stored(judge, harbor.uuid, `${GOODS}.tradeRoutes.length`).toBe(1);
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(1);
});

test("a player reads what their trader was told, and nothing of the Judge's figures @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  const { ford, harbor } = await pair(ledger);
  const mill = await ledger.create("Actor", town("Old mill", 5, { [GOOD]: 7 }));
  const marcus = await ledger.create("Actor", traveller("Marcus", [ford.uuid, harbor.uuid], { ownership: { default: 0, [seat]: OWNER } }));
  for (const to of [harbor, mill]) await routeByHand(judge, { from: ford.uuid, to: to.uuid, miles: NEAR });
  await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.length`).toBe(2);
  // The report is wrong on purpose: it is what the trader believes.
  await trading.reported(judge, { marketUuid: harbor.uuid, marketName: "Old harbor", assessorUuid: marcus.uuid, ownerUuid: marcus.uuid, beliefs: [{ category: GOOD, dm: 6, own: null, label: "Pottery" }] });

  await traderWindow(judge, player, marcus.uuid);
  await trading.turnTo(player, "all");
  const all = pane(player, "all");
  // The mill has not been visited, so only one of the two routes is there.
  await expect(all).not.toContainText("Old mill");
  await all.getByRole("button", { name: says("between", { from: "Old ford", to: "Old harbor" }), exact: true }).click();
  await trading.turnTo(player, "demand");
  const page = pane(player, "demand");
  const told = page.locator("tbody tr");
  await expect(told).toHaveCount(1);
  // Told what the good stands at and no more: neither its own demand nor the route's shift, and nothing of the other market.
  expect((await told.locator("td").allTextContents()).map((text) => text.replaceAll(/[^\d+]/gu, ""))).toEqual(["", "", "", "+6"]);
  await expect(page).toContainText(says("notAssessed"));
  // The route's miles stand greyed; nothing on the page can be typed over.
  await expect(page.locator("input")).toHaveCount(1);
  await expect(page.locator('input[data-figure="miles"]')).toBeDisabled();
  for (const act of ["dropRoute", "keepRoute"]) await expect(page.locator(`[data-action="${act}"]`)).toHaveCount(0);
});

test("two covenants' loads are counted apart and add up, and the Judge may type over one @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, harbor } = await pair(ledger);
  const both = [ford.uuid, harbor.uuid];
  const marcus = await ledger.create("Actor", traveller("Marcus", both));
  const quinta = await ledger.create("Actor", traveller("Quinta", both));
  const marketParties = [{ id: "reeds", name: "The reeds", memberUuids: [marcus.uuid] }, { id: "eels", name: "The eels", memberUuids: [quinta.uuid] }];
  await play.withSettings(judge, { marketParties }, async () => {
    await routeByHand(judge, { from: ford.uuid, to: harbor.uuid, miles: NEAR });
    // Marcus sells at both ends, Quinta at one: the second is on this road by a route of their own.
    await ledger.create("Item", steadyData("Eels up", [ford.uuid, harbor.uuid], [OTHER, GOOD]), { parent: quinta.uuid });
    await trading.sold(judge, ford.uuid, [{ actorUuid: marcus.uuid, category: GOOD, stones: 30 }]);
    await trading.sold(judge, harbor.uuid, [{ actorUuid: marcus.uuid, category: OTHER, stones: 12 }, { actorUuid: quinta.uuid, category: GOOD, stones: 8 }]);
    await trading.turnTo(judge, "traffic");
    const page = pane(judge, "traffic");
    await expect(figure(page, "load", "reeds")).toHaveValue("42");
    await expect(figure(page, "load", "eels")).toHaveValue("8");
    await expect(page.locator("tfoot")).toContainText("50");
    await type(figure(page, "load", "eels"), 20);
    await expect(page.locator("tfoot")).toContainText("62");
    await expect(figure(page, "load", "reeds")).toHaveValue("42");
    await page.locator('[data-action="ownFigure"][data-key="eels"]').click();
    await expect(page.locator("tfoot")).toContainText("50");
  });
});

test("the Judge sets a steady route past every refusal, and the player who holds it cannot change what it is worth @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  const { ford, harbor } = await pair(ledger);
  // No power, no level, and never in either market.
  const marcus = await ledger.create("Actor", traveller("Marcus", [], { ownership: { default: 0, [seat]: OWNER } }));
  const theirs = await traderWindow(judge, player, marcus.uuid);
  await expect(pane(player, "steady")).toContainText(says("noPower", { name: "Marcus" }));
  await expect(pane(player, "steady").locator('[data-action="ok"]')).toBeDisabled();
  await shut(theirs);

  const sheet = await openSheet(judge, marcus.uuid);
  await tab(sheet, "trade");
  await sheet.locator('[data-action="traderView"][data-view="holdings"]').click();
  await sheet.locator('[data-action="traderRoutes"]').click();
  const page = pane(judge, "steady");
  const [pottery, tools] = [await goodRef(judge, GOOD), await goodRef(judge, OTHER)];
  await steadyEnds(judge, [ford.uuid, harbor.uuid], [pottery, tools]);
  for (const market of ["Old ford", "Old harbor"]) await expect(page).toContainText(says("notVisited", { name: "Marcus", market }));
  await expect(page).toContainText(says("noPower", { name: "Marcus" }));
  await type(figure(page, "limit"), 1);
  await type(figure(page, "impact"), 7);
  await type(figure(page, "priceSteps"), 2);
  await page.locator('[data-action="ok"]').click();
  await stored(judge, marcus.uuid, "items.0.system.impact").toBe(7);
  await stored(judge, marcus.uuid, "items.0.system.priceSteps").toBe(2);

  // A second with the same goods is told of; with another good at each market it is another route (RR 41), and one past the number typed.
  await page.locator('[data-action="newSteady"]').click();
  await steadyEnds(judge, [harbor.uuid, ford.uuid], [tools, pottery]);
  await expect(page).toContainText(says("twin", { name: "Marcus" }));
  await fillSocket(page.locator('[data-bucket="good-0"]'), pottery);
  await fillSocket(page.locator('[data-bucket="good-1"]'), tools);
  await expect(page).not.toContainText(says("twin", { name: "Marcus" }));
  await expect(page).toContainText(says("full", { name: "Marcus", limit: 1 }));
  await page.locator('[data-action="ok"]').click();
  await stored(judge, marcus.uuid, "items.length").toBe(2);

  // On the player's seat the route's own sheet shows its two figures grey.
  const [held] = /** @type {{ _id: string }[]} */ (await play.worked(judge, marcus.uuid, "items"));
  const item = await openSheet(player, `${marcus.uuid}.Item.${held?._id}`);
  for (const at of ["impact", "priceSteps"]) await expect(item.locator(`[name="system.${at}"]`)).toBeDisabled();
});
