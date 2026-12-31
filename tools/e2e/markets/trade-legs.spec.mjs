// @ts-check
/**
 * One route to each stretch: a way past another market is made as the routes
 * between neighbours, the longer one is read off those, and one laid over
 * others is told of and parted. A trader's own steady route is held to none of
 * it. Every document is the test's own, and so is every figure.
 */
import { test, expect, live, drawRoad, fillSocket, openSheet, pressIt, shut, stored, tab, trading } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("../guide.mjs").Seats} Seats */
/** @typedef {{ id: string, uuid: string }} Made */

const NEW = { annotation: { type: "replaces", description: "trade-legs" } };
const GOODS = "system.market.goods";
const OBSERVER = 2;
const { figure, pane, says, turnTo } = trading;

/** @type {(judge: import("@playwright/test").Page, uuid: string) => Promise<import("@playwright/test").Locator>} the Demand view of a market's sheet, where its routes are listed */
async function demandView(judge, uuid) {
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "ventures");
  await sheet.locator('[data-venture-view="demand"]').click();
  return sheet;
}

/** @type {(seats: Pick<Seats, "judge" | "ledger">, held?: (harbor: Made) => object[]) => Promise<{ ford: Made, mill: Made, harbor: Made }>} Three markets along one road, the mill between the other two, with any route the ford starts with. */
async function road({ judge, ledger }, held = () => []) {
  const place = (/** @type {string} */ name, /** @type {number} */ modifier, /** @type {number} */ marketClassOverride, /** @type {object[]} */ tradeRoutes = []) =>
    ledger.create("Actor", { name, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { market: { marketClassOverride, goods: { demand: [{ category: "pottery", modifier }], reach: { road: 60, water: null }, tradeRoutes } } } });
  const [mill, harbor] = [await place("Old mill", 1, 5), await place("Old harbor", -4, 5)];
  const ford = await place("Old ford", 3, 3, held(harbor));
  const scene = await ledger.create("Scene", { name: "Old road", width: 1400, height: 600, padding: 0, ownership: { default: OBSERVER }, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  for (const [{ id }, x] of /** @type {[Made, number][]} */ ([[ford, 200], [mill, 600], [harbor, 1000]])) await ledger.create("Token", { actorId: id, actorLink: true, x, y: 300 }, { parent: scene.uuid });
  await drawRoad(judge, ledger, scene.uuid, [[250, 350], [650, 350], [1050, 350]]);
  return { ford, mill, harbor };
}

test("a way past another market is made as the routes between, and the longer one is read off them @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, mill, harbor } = await road({ judge, ledger });
  await (await demandView(judge, ford.uuid)).locator('[data-route="add"]').click();
  const fresh = pane(judge, "new");
  await fillSocket(fresh.locator('[data-bucket="to"]'), harbor.uuid);
  const whole = fresh.locator('[data-action="pickWay"][data-key="road"]');
  await expect(fresh.locator('[data-action="pickWay"][data-key="road-through"]')).toHaveAttribute("aria-pressed", "true");
  await expect(whole).toHaveAttribute("aria-disabled", "true");
  // The grey way takes no plain press.
  await pressIt(whole);
  await expect(whole).toHaveAttribute("aria-pressed", "false");
  await fresh.getByRole("button", { name: says("addMany", { n: 2 }) }).click();
  await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.length`).toBe(1);
  await stored(judge, mill.uuid, `${GOODS}.tradeRoutes.length`).toBe(1);

  await turnTo(judge, "all");
  const all = pane(judge, "all");
  await all.getByRole("button", { name: says("throughOthers") }).click();
  await all.getByRole("button", { name: says("between", { from: "Old ford", to: "Old harbor" }), exact: true }).or(all.getByRole("button", { name: says("between", { from: "Old harbor", to: "Old ford" }), exact: true })).click();
  await expect(figure(pane(judge, "demand"), "miles")).toHaveValue("48");
  await expect(pane(judge, "demand")).toContainText(says("madeOf", { n: 2, names: "Old mill" }));
});

test("a route laid over others is told of, and parted at the market it passes @corpus", NEW, async ({ judge, ledger }) => {
  const { ford, mill, harbor } = await road({ judge, ledger }, ({ uuid }) => [{ id: "overTheMill00000", marketUuid: uuid, miles: 48, water: false }]);
  await (await demandView(judge, ford.uuid)).locator('[data-route="open"]').click();
  await turnTo(judge, "all");
  await expect(pane(judge, "all")).toContainText(says("overlaps"));
  await pane(judge, "all").getByRole("button", { name: says("between", { from: "Old ford", to: "Old harbor" }), exact: true }).click();
  await pane(judge, "demand").getByRole("button", { name: says("split") }).click();
  await stored(judge, ford.uuid, `${GOODS}.tradeRoutes.length`).toBe(2);
  await stored(judge, mill.uuid, `${GOODS}.tradeRoutes.length`).toBe(1);
  await expect(pane(judge, "demand").getByRole("button", { name: says("split") })).toHaveCount(0);
  // The harbor gives way to the ford over the whole way, and to the mill beside it.
  await stored(judge, harbor.uuid, `${GOODS}.demandShifts.length`).toBe(2);
  await shut(trading.routesWindow(judge));
});

test("the missing routes of a map are found and added, but for one unchecked @corpus", NEW, async ({ judge, ledger }) => {
  const { ford } = await road({ judge, ledger });
  await (await demandView(judge, ford.uuid)).locator('[data-route="add"]').click();
  await turnTo(judge, "all");
  const all = pane(judge, "all");
  await all.getByRole("button", { name: says("find") }).click();
  // One box for each stretch, and one for all of them.
  const boxes = all.locator('[data-action="wantRoute"]:not([data-key=""])');
  await expect(boxes).toHaveCount(2);
  await boxes.first().click();
  await expect(boxes.first()).not.toBeChecked();
  await all.locator('[data-action="ok"]').click();
  await all.getByRole("button", { name: says("find") }).click();
  await expect(boxes).toHaveCount(1);
  await shut(trading.routesWindow(judge));
});
