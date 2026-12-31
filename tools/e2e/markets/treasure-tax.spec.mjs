// @ts-check
/**
 * Found treasure sold where a city taxes it, by hand and with nothing imported:
 * the Judge writes the terms on the market, the Sell window shows both prices
 * beside each other, an open sale that the official asks about pays the share
 * once and only as the Judge presses, and a fence pays its own share and calls
 * no official. Every figure and document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, card, coin, rig, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** The die face nearest its lowest: an official with any chance asks. */
const LOWEST = 0.999;
/** What the idol is worth, what the city asks of it and what the fence pays, in gp and hundredths. */
const WORTH = 80;
const CITY = 25;
const FENCE = 40;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-MARKETS.treasure.${key}`, data);

/**
 * A market that taxes treasure and a trader with two idols, the terms typed by hand.
 * @param {Page} judge
 * @param {Ledger} ledger
 */
async function ground(judge, ledger) {
  const tag = tagOf();
  const market = await ledger.create("Actor", { name: `Reed market ${tag}`, type: "acks-extras.location", system: { market: { marketClassOverride: 1, marketLog: [] } } });
  const seller = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  const idols = [];
  for (const name of ["Reed idol", "Sedge idol"]) idols.push(await ledger.create("Item", { name, type: "item", system: { cost: WORTH } }, { parent: seller.uuid }));
  // Who sells stands at the market.
  await fixtures.trading.mapOf(ledger, [market, seller], 0);
  const sheet = await openSheet(judge, market.uuid);
  await tab(sheet, "gmSettings");
  await sheet.locator('[data-action="toggleTreasureTax"]').click();
  await stored(judge, market.uuid, "system.market.goods.treasureTax.on").toBe(true);
  const form = await opens(sheet.locator('[data-action="treasureTerms"]'));
  for (const [name, value] of Object.entries({ "tax.chance": 10, "tax.step": 5, "tax.stepGp": 50, "tax.share": CITY, "fence.share": FENCE })) await form.locator(`input[name="${name}"]`).fill(String(value));
  await form.getByRole("button", { name: L("keep") }).click();
  await stored(judge, market.uuid, "system.market.goods.treasureTax.share").toBe(CITY);
  await tab(sheet, "trade");
  const trader = sheet.locator("select").filter({ has: judge.locator(`option[value="${seller.uuid}"]`) });
  if (await trader.count() > 0) await pickFrom(trader.first(), seller.uuid);
  await tab(sheet, "sales");
  return { market, seller, idols, sheet };
}

/**
 * Sell one item as found treasure on a route.
 * @param {Locator} sheet
 * @param {Made} item
 * @param {"open" | "fence"} route
 */
async function sell(sheet, item, route) {
  const win = await opens(sheet.locator(`[data-action="openSell"][data-item-id="${item.id}"]`));
  await win.locator('input[name="found"]').check();
  await win.locator(`input[name="route"][value="${route}"]`).check();
  await expect(win.locator('input[name="unitGp"]')).toHaveValue(String(route === "fence" ? WORTH * FENCE / 100 : WORTH));
  await win.locator('footer button[type="submit"]').click();
}

test("an official who asks takes the city's share once, on the Judge's press", NEW, async ({ judge, ledger }) => {
  const { market, seller, idols: [first], sheet } = await ground(judge, ledger);
  await rig(judge, LOWEST);
  await sell(sheet, /** @type {Made} */ (first), "open");
  await stored(judge, market.uuid, "system.market.goods.treasureSales").toHaveLength(1);
  const asked = await card(judge, L("asksTitle"));
  await expect.poll(() => coin(judge, seller.uuid)).toBe(WORTH * 100);
  await asked.locator('[data-action="treasureTake"]').click();
  await expect.poll(() => coin(judge, seller.uuid)).toBe(WORTH * (100 - CITY));
  await expect(asked.locator('[data-action="treasureTake"]')).toHaveCount(0);
});

test("a fence pays its share, counts toward the month and calls no official", NEW, async ({ judge, ledger }) => {
  const { market, seller, idols: [first, second], sheet } = await ground(judge, ledger);
  await rig(judge, LOWEST);
  await sell(sheet, /** @type {Made} */ (first), "fence");
  await expect.poll(() => coin(judge, seller.uuid)).toBe(WORTH * FENCE);
  await stored(judge, market.uuid, "system.market.goods.treasureSales").toHaveLength(1);
  await expect(judge.locator("#chat li[data-message-id]").filter({ hasText: seller.name }).filter({ hasText: L("official") })).toHaveCount(0);
  // The fence's sale has raised the chance the next open one is asked about.
  await sell(sheet, /** @type {Made} */ (second), "open");
  const asked = await card(judge, L("asksTitle"));
  await expect(asked).toContainText(L("chanceLine", { chance: 10, steps: 1, step: 5, target: 15, gp: `${WORTH} gp` }));
});
