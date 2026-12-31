// @ts-check
/**
 * The figures a Judge types over in a market, each in the window that worked
 * it out: the price and the days of a purchase, the price and the merchant's
 * bargaining of a sale, the gate's toll and tariff, a spellcaster's fee, and
 * the throw, days and price of a magic item on order. Beside them the sockets
 * the buyer and the market report's goods are picked in. Every figure is the
 * test's own. owner-asked: "Why are there any of these left?" (the checks by
 * hand, 2026-12-25).
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ actor: Made, row: Made | null, uuid: string }} Person */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toBeLessThan: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string, trusted: string }>} playerIds
 * @property {(ledger: Ledger, name: string, said?: { gp?: number | null, owners?: Record<string, number> }) => Promise<Person>} person
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, uuid: string, name: string) => Promise<string>} heldItem
 * @property {(why: string) => never} blocked
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, coin, stored, playerIds, person, wholeOf, heldItem, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "market-venturer and pick-sockets, their checks by hand" } };
const LOCATION = "acks-extras.location";
const GOODS = "system.market.goods";
/** Of the test's own, in gp: what the wares list at, what is typed over it, and the days typed for an order. */
const [COST, BUY_AT, SELL_AT, DAYS] = [40, 33, 21, 5];

/** @type {(win: Locator, name: string, value: number | string) => Promise<void>} */
async function type(win, name, value) {
  const field = win.locator(`[name="${name}"]`);
  await field.fill(String(value));
  await field.press("Tab");
}

/** @type {(win: Locator) => Promise<void>} Send a form, and wait until its window is gone. */
async function send(win) {
  await win.locator('button[type="submit"], [data-action="ok"]').last().click();
  await expect(win).toHaveCount(0);
}

/** @type {(ledger: Ledger, more?: object) => Promise<{ town: Made, buyer: Person, other: Person, ware: string, tag: string }>} A market, two characters with coin, and wares nobody else has. */
async function market(ledger, more = {}) {
  const tag = tagOf();
  const ware = `Reed kettle ${tag}`;
  await ledger.create("Item", { name: ware, type: "item", system: { cost: COST } });
  const buyer = await person(ledger, `Marcus ${tag}`, { gp: 5000 });
  const other = await person(ledger, `Livia ${tag}`, { gp: 5000 });
  const town = await ledger.create("Actor", { name: `Reed harbor ${tag}`, type: LOCATION, system: { market: { marketClassOverride: 3, ...more } } });
  // Who trades stands at the market.
  await fixtures.trading.mapOf(ledger, [town, buyer.actor, other.actor], 0);
  return { town, buyer, other, ware, tag };
}

/** @type {(place: Locator, ware: string) => Promise<Locator>} The Buy window of one of the shop's wares. */
async function buying(place, ware) {
  await place.locator("[data-shop-search]").fill(ware);
  // The last one bought leaves the list for those out of stock, whenever the page is next drawn.
  await place.locator("[data-shop-out]").check();
  const line = place.locator("[data-shop-row]").filter({ hasText: ware });
  return opens(line.locator('[data-action="openPurchase"]'));
}

test("a purchase and a sale go at the price typed, an order comes on the day typed, and the buyer is picked in a socket @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const { town, buyer, other, ware } = await market(ledger);
  const place = await openSheet(judge, town.uuid);
  await tab(place, "trade");
  await pickFrom(place.locator('[data-tab="trade"] [data-trade-trader]'), buyer.uuid);

  // Picked from the socket's list, the other character pays; the figures typed are what is paid.
  const buy = await buying(place, ware);
  await pickFrom(buy.locator('[name="buyerUuid"]'), other.uuid);
  await type(buy, "unitGp", BUY_AT);
  await type(buy, "qty", 1);
  const [had, theirs] = [await coin(judge, buyer.uuid), await coin(judge, other.uuid)];
  await send(buy);
  await expect.poll(() => coin(judge, other.uuid), "the character in the socket pays the price typed").toBe(theirs - BUY_AT * 100);
  expect(await coin(judge, buyer.uuid)).toBe(had);
  const bought = await heldItem(judge, other.uuid, ware);

  // From a hub, the days open for typing; the order waits that long and no other.
  const order = await buying(place, ware);
  await expect(order.locator('[name="waitDays"]'), "no hub, no days").toBeDisabled();
  await order.locator('[name="hub"]').selectOption("regional");
  await expect(order.locator('[name="waitDays"]')).toBeEnabled();
  await type(order, "waitDays", DAYS);
  await type(order, "unitGp", BUY_AT);
  await send(order);
  await stored(judge, town.uuid, `${GOODS}.imports.length`).toBe(1);
  await stored(judge, town.uuid, `${GOODS}.imports.0.hub`).toBe("regional");
  await stored(judge, town.uuid, `${GOODS}.imports.0.unitPriceCp`).toBe(BUY_AT * 100);
  await tab(place, "orders");
  await expect(place.locator('section[data-tab="orders"]')).toContainText(label("ACKS-MARKETS.imports.etaDays", { days: String(DAYS) }));

  await tab(place, "sales");
  // The sale: the seller stands in a socket nobody can change here, and the merchant's bargaining is kept on the seller when ticked.
  await pickFrom(place.locator('[data-tab="sales"] [data-trade-trader]'), other.uuid);
  const id = bought.split(".").at(-1);
  const sell = await opens(place.locator(`[data-action="openSell"][data-item-id="${id}"]`));
  await expect(sell.locator("select[data-socket-pick]")).toBeDisabled();
  await type(sell, "bargainBy", 2);
  await sell.locator('[name="keepBargain"]').check();
  await type(sell, "unitGp", SELL_AT);
  const purse = await coin(judge, other.uuid);
  await send(sell);
  await expect.poll(() => coin(judge, other.uuid)).toBe(purse + SELL_AT * 100);

  await tab(place, "trade");
  const again = await buying(place, ware);
  await expect(again.locator('[name="bargainBy"]'), "the change kept from the sale").toHaveValue("2");
  await type(again, "bargainBy", 0);
  await again.locator('[name="keepBargain"]').check();
  await send(again);
  const last = await buying(place, ware);
  await expect(last.locator('[name="bargainBy"]'), "a change of 0 kept takes it off").toHaveValue("0");
  await shut(last);
});

test("the gate takes the toll and tariff typed, and what it works out where they are left blank @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const { buyer, tag } = await market(ledger);
  const [TOLL, TARIFF, CARGO] = [17, 6, 400];
  const enter = async (/** @type {boolean} */ typed) => {
    const town = await ledger.create("Actor", { name: `Sedge harbor ${typed ? "typed" : "blank"} ${tag}`, type: LOCATION, system: { market: { marketClassOverride: 3 } } });
    await fixtures.trading.mapOf(ledger, [town, buyer.actor], 0);
    const sheet = await openSheet(judge, town.uuid);
    await tab(sheet, "ventures");
    await pickFrom(sheet.locator('[data-tab="ventures"] [data-trade-trader]'), buyer.uuid);
    await sheet.locator('[data-entry="otherSt"]').fill(String(CARGO));
    await sheet.locator('[data-entry="otherSt"]').press("Tab");
    const toll = sheet.locator('[data-entry="tollGp"]');
    if (await toll.count() === 0) blocked("needs import: the tolls of the Revised Rulebook");
    for (const [key, value] of typed ? /** @type {[string, number][]} */ ([["tollGp", TOLL], ["tariffGp", TARIFF]]) : []) {
      await sheet.locator(`[data-entry="${key}"]`).fill(String(value));
      await sheet.locator(`[data-entry="${key}"]`).press("Tab");
    }
    const had = await coin(judge, buyer.uuid);
    await sheet.locator('[data-action="ventureEnter"]').click();
    await stored(judge, town.uuid, `${GOODS}.actions.length`).toBe(1);
    const paid = had - await coin(judge, buyer.uuid);
    /** @type {unknown} */
    const whole = JSON.parse(await wholeOf(judge, town.uuid));
    const [row] = /** @type {{ system: { market: { goods: { actions: { tollCp: number, tariffCp: number }[] } } } }} */ (whole).system.market.goods.actions;
    await shut(sheet);
    return { paid, toll: row?.tollCp ?? 0, tariff: row?.tariffCp ?? 0 };
  };
  const typed = await enter(true);
  expect(typed).toMatchObject({ toll: TOLL * 100, tariff: TARIFF * 100 });
  expect(typed.paid).toBeGreaterThanOrEqual((TOLL + TARIFF) * 100);
  const blank = await enter(false);
  expect(blank.toll, "the gate works out its own toll").toBeGreaterThan(0);
  expect(blank.paid).toBeGreaterThanOrEqual(blank.toll + blank.tariff);
});

test("a spellcaster is paid the fee typed, and a magic item on order keeps the throw, days and price typed @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const order = { id: "reedorder0000001", buyerUuid: "", itemName: `Reed wand ${tag}`, sourceUuid: "", level: 9, target: 12, researchCp: 90_000, completionTime: 9e12, made: false };
  const { town, buyer } = await market(ledger);
  const shop = await ledger.create("Actor", { name: `Sedge harbor ${tag}`, type: LOCATION, system: { market: { marketClassOverride: 1, goods: { enchanting: [{ ...order, buyerUuid: buyer.uuid }] } } } });
  await fixtures.trading.mapOf(ledger, [shop, buyer.actor], 0);
  const orders = await openSheet(judge, shop.uuid);
  await tab(orders, "orders");
  const pen = await opens(orders.locator(`[data-action="marketsAdjustMagic"][data-id="${order.id}"]`));
  for (const [name, value] of /** @type {[string, number][]} */ ([["target", 7], ["days", DAYS], ["researchGp", 450]])) await type(pen, name, value);
  await send(pen);
  await stored(judge, shop.uuid, `${GOODS}.enchanting.0.target`).toBe(7);
  await stored(judge, shop.uuid, `${GOODS}.enchanting.0.researchCp`).toBe(45_000);
  await expect(orders.locator("tr").filter({ has: judge.locator(`[data-id="${order.id}"]`) })).toContainText(label("ACKS-MARKETS.imports.etaDays", { days: String(DAYS) }));

  // A largest city has a caster for hire in any roll.
  const desk = orders.locator("[data-spell-desk]");
  if (await desk.count() === 0) blocked("needs import: the spellcasters for hire of the Revised Rulebook");
  await tab(orders, "spells");
  await pickFrom(orders.locator('[data-tab="spells"] [data-trade-trader]'), buyer.uuid);
  if (await desk.locator("[data-spell-hire]").count() === 0) await desk.locator("[data-spell-roll]").click();
  const hire = await opens(desk.locator("[data-spell-hire]").first());
  await type(hire, "spell", `Reed light ${tag}`);
  await type(hire, "onceGp", 13);
  const had = await coin(judge, buyer.uuid);
  await send(hire);
  await expect.poll(() => coin(judge, buyer.uuid)).toBe(had - 1300);
  expect(town.uuid).not.toBe(shop.uuid);
});

test("a market report takes its goods from a socket on the Judge's seat, and as presses up to their number on the player's @corpus", NEW, async ({ judge, player, ledger }) => {
  const { player: seat } = await playerIds(judge);
  const tag = tagOf();
  const { town } = await market(ledger);
  const owner = await person(ledger, `Reed factor ${tag}`, { owners: { [seat]: 3 } });
  const PICKS = 2;
  // A report stands on the trade house and is stamped to its owner: one made in the character's own things is nobody's to read.
  const report = { uuid: await fixtures.trading.reported(judge, { marketUuid: town.uuid, marketName: `Reed town ${tag}`, assessorUuid: owner.uuid, ownerUuid: owner.uuid, picks: PICKS, beliefs: [] }) };
  ledger.track(report.uuid, "Item");

  const mine = await openSheet(player, report.uuid);
  const goods = mine.locator('[data-action="toggleGood"]');
  if (await goods.count() === 0) blocked("needs import: the merchandise of the Revised Rulebook");
  await expect(mine.locator('[data-action="socketList"]'), "only the Judge adds a good outright").toHaveCount(0);
  const keys = (await Promise.all((await goods.all()).slice(0, PICKS + 1).map((one) => one.getAttribute("data-key")))).map(String);
  const press = (/** @type {string | undefined} */ key) => mine.locator(`[data-action="toggleGood"][data-key="${key}"]`);
  for (const key of keys.slice(0, PICKS)) {
    await press(key).click();
    await expect(press(key)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(press(keys[PICKS]), "the number is reached").toBeDisabled();
  await press(keys[0]).click();
  await expect(press(keys[PICKS]), "one put down frees a place").toBeEnabled();
  await press(keys[0]).click();
  await mine.locator('[data-action="chooseGoods"]').click();
  await stored(judge, report.uuid, "system.beliefs.length").toBe(PICKS);

  const whole = await openSheet(judge, report.uuid);
  const list = await opens(whole.locator('[data-action="socketList"]').first());
  await list.locator('input[name="choice"]').last().check();
  await list.locator('[data-action="ok"]').click();
  await stored(judge, report.uuid, "system.beliefs.length").toBe(PICKS + 1);
  const figure = whole.locator("[data-report-dm]").last();
  await figure.fill("2");
  await figure.press("Tab");
  await stored(judge, report.uuid, `system.beliefs.${PICKS}.dm`).toBe(2);
  await whole.locator('[data-action="removeBelief"]').last().click();
  await stored(judge, report.uuid, "system.beliefs.length").toBe(PICKS);
});
