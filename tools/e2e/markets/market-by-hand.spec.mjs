// @ts-check
/**
 * Two markets filled as a book's import fills them are built again from their
 * sheets alone, a trade route is laid over each pair, and the pairs are the
 * same: whole records, the route's demand, and a trader's visit at the same
 * dice. Every name and figure is the test's own.
 */
// owner-asked: "I definitely want comprehensive tests and hand clone proofs of the dual magic updated sheet, the gladiator school factions, the skirmish mode, and the trade route tools ASAP."
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */

const { expect, trading } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, advanceMonths, rig } = /** @type {{ live: (url: string) => void, advanceMonths: (page: Page, n: number) => Promise<void>, rig: (page: Page, uniform: number) => Promise<void> }} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const GOOD = "pottery";
/** The way between, shorter than any market's range. */
const MILES = 5;

test("two markets and the route between them, built by hand, equal the ones an import's data makes @corpus", { annotation: { type: "replaces", description: "hand-built against imported, markets and trade routes" } }, async ({ judge, ledger }) => {
  test.setTimeout(900_000);
  await advanceMonths(judge, 1);
  await rig(judge, 0.5);
  const filled = (/** @type {string} */ name, /** @type {object} */ market, /** @type {object} */ more) => ledger.create("Actor", { name, type: "acks-extras.location", img: "icons/svg/city.svg", system: { market, ...more } });
  const marsh = await ledger.create("Actor", { name: "The low marsh", type: "acks-extras.location" });
  const ford = await filled("Reed ford", {
    marketClassOverride: 3, urbanFamilies: 1200,
    goods: { demand: [{ category: "tools", modifier: -1 }, { category: GOOD, modifier: 3 }, { category: "salt", modifier: 0 }, { category: "textiles", modifier: 1 }], gateToll: "city", playersSeeDemand: true, treasureTax: { on: true, picture: "icons/svg/coins.svg" }, treasureFence: { refusesLawful: true } },
  }, { region: "The low marsh", banner: "icons/svg/tower.svg", notes: "<p>A ford below the reed beds.</p>", gmNotes: "<p>The toll keeper is bought.</p>" });
  const harbor = await filled("Eel harbor", {
    marketClassOverride: 5, urbanFamilies: 180,
    goods: { demand: [{ category: GOOD, modifier: -2 }, { category: "salt", modifier: 2 }, { category: "tools", modifier: 1 }], demandOverrides: [{ category: "tools", modifier: 4 }], masterworkContact: true, wearPrices: true },
  }, { region: "The low marsh", parentUuid: marsh.uuid });

  const built = [];
  for (const { uuid } of [ford, harbor]) {
    const mine = await trading.marketByHand(judge, await trading.storedMarket(judge, uuid));
    ledger.track(mine, "Actor");
    for (const one of [uuid, mine]) await trading.castingsRolled(judge, one);
    expect(await trading.recordOf(judge, mine)).toEqual(await trading.recordOf(judge, uuid));
    built.push(mine);
  }
  const [fordAgain = "", harborAgain = ""] = built;

  // The same route over each pair, and the same demand read on it at both markets.
  const pairs = /** @type {[string, string][]} */ ([[ford.uuid, harbor.uuid], [fordAgain, harborAgain]]);
  const shown = [];
  for (const [from, to] of pairs) {
    await trading.routeByHand(judge, { from, to, miles: MILES });
    const page = trading.pane(judge, "demand");
    const small = await trading.demandShown(judge);
    await page.locator(`[data-action="readAt"][data-uuid="${from}"]`).click();
    await expect(page.locator(`[data-action="readAt"][data-uuid="${from}"]`)).toHaveAttribute("aria-pressed", "true");
    shown.push({ small, large: await trading.demandShown(judge) });
  }
  expect(shown[0]?.small.length).toBeGreaterThan(0);
  expect(shown[1]).toEqual(shown[0]);
  for (const at of /** @type {const} */ ([0, 1])) {
    const [first, again] = [await trading.recordOf(judge, pairs[0]?.[at] ?? ""), await trading.recordOf(judge, pairs[1]?.[at] ?? "")];
    expect(again).toEqual(first);
  }

  // In play: a trader of the same means goes through the gate of each and asks after the same good, both from the same day: a visit takes days.
  const visits = [];
  const day = await trading.clock(judge);
  for (const [, to] of pairs) {
    await trading.clockBack(judge, day);
    expect(await trading.clock(judge)).toBe(day);
    const trader = await ledger.create("Actor", { name: "Marcus", type: "character" });
    await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 5000, coppervalue: 100 } }, { parent: trader.uuid });
    // Who trades stands at the market.
    await trading.mapOf(ledger, [{ id: to.split(".").at(-1) ?? "" }, trader], 0);
    visits.push(await trading.tradeAt(judge, { market: to, trader: trader.uuid, good: GOOD }));
  }
  expect(visits[0]?.rows.length).toBeGreaterThan(0);
  expect(visits[1]).toEqual(visits[0]);
});
