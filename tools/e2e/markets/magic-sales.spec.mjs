// @ts-check
/**
 * The month's limit on the magic items a market buys, with a table of the
 * test's own in the rules compendium: the Sales page counts what is sold and
 * what is left, the Sell window says so and greys once nothing is, a die is thrown once for a chance,
 * and a limit typed in edit mode stands in gold. Every figure is invented.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(button: Locator) => Promise<void>} staysDark
 * @property {(control: Locator, button?: "left" | "right") => Promise<void>} pressIt
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect, pickFrom, casts: { setRecord }, play: { setRulesTable } } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, shut, staysDark, pressIt, rig, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const TABLE = "transactionsByRarity";
const GRID = { rows: [
  { rarity: "common", byMarketClass: ["2", "2", "2", "2", "2", "2"], minCost: 0, maxCost: 100 },
  { rarity: "rare", byMarketClass: ["40%", "40%", "40%", "40%", "40%", "40%"], minCost: 101, maxCost: null },
] };
/** The die face nearest its lowest, which any chance takes. */
const LOWEST = 0.999;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-MARKETS.${key}`, data);

test("a market buys so many magic items a month, throws a chance once, and takes a typed limit", NEW, async ({ judge, ledger }) => {
  const was = await setRulesTable(judge, "magicItems", TABLE, GRID);
  try {
    const tag = tagOf();
    const market = await ledger.create("Actor", { name: `Reed market ${tag}`, type: "acks-extras.location", system: { market: { marketClassOverride: 1, marketLog: [] } } });
    const seller = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
    const charm = await ledger.create("Item", { name: "Reed charm", type: "item", system: { cost: 50, quantity: 5 } }, { parent: seller.uuid });
    await setRecord(judge, charm.uuid, "markets.magic", true);
    await setRecord(judge, charm.uuid, "markets.identified", "full");
    const sheet = await openSheet(judge, market.uuid);
    await tab(sheet, "trade");
    const trader = sheet.locator("select").filter({ has: judge.locator(`option[value="${seller.uuid}"]`) });
    if (await trader.count() > 0) await pickFrom(trader.first(), seller.uuid);
    await tab(sheet, "sales");
    /** @type {(rarity: string) => Locator} */
    const row = (rarity) => sheet.locator("[data-sales-trader] tbody tr").filter({ hasText: label(`ACKS-MARKETS.magic.rarities.${rarity}`) });
    await expect(row("common").locator("td").last()).toHaveText("2");

    const offer = sheet.locator(`[data-action="openSell"][data-item-id="${charm.id}"]`);
    // A seller who is not at the market: a plain press does nothing, and the Judge's right click goes past it.
    await expect(offer).toHaveAttribute("aria-disabled", "true");
    await staysDark(offer);
    await pressIt(offer);
    const past = await opens(offer, "right");
    await expect(judge.locator('input[name="unitGp"]'), "only the right click opened a window").toHaveCount(1);
    await shut(past);
    await fixtures.trading.mapOf(ledger, [market, seller], 0);
    await expect(offer).not.toHaveAttribute("aria-disabled", "true");
    const win = await opens(offer);
    await expect(win).toContainText(L("availability.buysMore", { remaining: 2, rarity: L("magic.rarities.common") }));
    await win.locator('input[name="qty"]').fill("2");
    await win.locator('input[name="unitGp"]').fill("50");
    await win.locator('footer button[type="submit"]').click();
    await stored(judge, market.uuid, "system.market.goods.magicSales").toHaveLength(1);
    await expect(row("common").locator("td").last()).toHaveText("0");
    await expect(offer).toHaveAttribute("aria-disabled", "true");

    await rig(judge, LOWEST);
    await row("rare").locator('[data-action="magicSalesLimit"]').click();
    await expect(row("rare").locator("td").last()).toHaveText("1");

    await expect(row("common").locator('[data-action="magicSalesLimit"]')).toHaveCount(0);
    await sheet.locator('[data-action="editMode"]').click();
    const board = await opens(row("common").locator('[data-action="magicSalesLimit"]'));
    await board.locator('input[name="typed"]').fill("7");
    await board.getByRole("button", { name: label("ACKS-LIB.throwDialog.save") }).click();
    await expect(row("common").locator("td").last()).toHaveText("5");
    await expect(row("common").locator("td").first()).toContainText("7");
  } finally {
    await setRulesTable(judge, "magicItems", TABLE, was);
  }
});
