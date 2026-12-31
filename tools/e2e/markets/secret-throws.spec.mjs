// @ts-check
/**
 * What the Judge throws in secret stays with the Judge: a player's seat gets no card and no roll when a city's official
 * is thrown for over a found treasure, nor when a wader's save against the sewers' sickness fails. The Judge's own seat
 * holds each throw, so an empty chat on the other seat means kept back and not never thrown. Every figure is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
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
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string, trusted: string }>} playerIds
 */
const { blocked, expect, pickFrom, play } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, card, rig, sidebarTab, stored, playerIds } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** The die face nearest its lowest: the official asks and the save fails. */
const LOWEST = 0.999;
const NEW = { annotation: { type: "replaces", description: "hand: treasure tax and sludge, step 4" } };
const posts = (/** @type {Page} */ page) => page.locator("#chat [data-message-id]");

/** @type {(judge: Page, player: Page, act: () => Promise<void>, until: () => Promise<void>) => Promise<void>} Throw as the Judge, and hold the player's chat to what it was. */
async function unseen(judge, player, act, until) {
  await sidebarTab(player, "chat");
  await sidebarTab(judge, "chat");
  const before = await posts(player).count();
  await act();
  await until();
  // A message of the Judge's that everyone may read closes the wait: what the player's seat was to get has come by then.
  const said = `heard ${tagOf()}`;
  await sidebarTab(judge, "chat");
  const box = judge.locator('#chat-message, [name="content"]').first();
  await box.click();
  await judge.keyboard.type(said);
  await judge.keyboard.press("Enter");
  await sidebarTab(player, "chat");
  await expect(posts(player).filter({ hasText: said })).toHaveCount(1);
  await expect(posts(player), "the player's seat was told nothing else").toHaveCount(before + 1);
}

test("an official thrown for over a found treasure is the Judge's alone to see", NEW, async ({ judge, player, ledger }) => {
  const [WORTH, SHARE] = [80, 25];
  const tag = tagOf();
  const ids = await playerIds(judge);
  const market = await ledger.create("Actor", { name: `Reed market ${tag}`, type: "acks-extras.location", system: { market: { marketClassOverride: 1, marketLog: [] } }, ownership: { default: 2 } });
  const seller = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: 0, [ids.player]: 3 } });
  const idol = await ledger.create("Item", { name: "Reed idol", type: "item", system: { cost: WORTH } }, { parent: seller.uuid });
  // Who sells stands at the market.
  await fixtures.trading.mapOf(ledger, [market, seller], 0);
  const sheet = await openSheet(judge, market.uuid);
  await tab(sheet, "gmSettings");
  await sheet.locator('[data-action="toggleTreasureTax"]').click();
  await stored(judge, market.uuid, "system.market.goods.treasureTax.on").toBe(true);
  const form = await opens(sheet.locator('[data-action="treasureTerms"]'));
  for (const [name, value] of Object.entries({ "tax.chance": 10, "tax.share": SHARE })) await form.locator(`input[name="${name}"]`).fill(String(value));
  await form.getByRole("button", { name: label("ACKS-MARKETS.treasure.keep") }).click();
  await stored(judge, market.uuid, "system.market.goods.treasureTax.share").toBe(SHARE);
  await tab(sheet, "trade");
  const trader = sheet.locator("select").filter({ has: judge.locator(`option[value="${seller.uuid}"]`) });
  if ((await trader.count()) > 0) await pickFrom(trader.first(), seller.uuid);
  await tab(sheet, "sales");
  const win = await opens(sheet.locator(`[data-action="openSell"][data-item-id="${idol.id}"]`));
  await win.locator('input[name="found"]').check();
  await win.locator('input[name="route"][value="open"]').check();
  await rig(judge, LOWEST);
  // The sale itself may be told to the table; the official's throw is what must not be.
  await win.locator('footer button[type="submit"]').click();
  const asked = await card(judge, label("ACKS-MARKETS.treasure.asksTitle"));
  await expect(asked).toBeVisible();
  await sidebarTab(player, "chat");
  await expect(posts(player).filter({ hasText: label("ACKS-MARKETS.treasure.asksTitle") }), "no word of the official on the player's seat").toHaveCount(0);
  await expect(posts(player).filter({ hasText: label("ACKS-MARKETS.treasure.official") })).toHaveCount(0);
});

test("a sale at a market whose class nobody set is refused in words @corpus", NEW, async ({ judge, ledger }) => {
  if (await play.printed(judge, "availability", "marketRulesProse") === null) blocked("needs import: the market rules of the Revised Rulebook");
  const tag = tagOf();
  const market = await ledger.create("Actor", { name: `Reed stalls ${tag}`, type: "acks-extras.location", system: { market: { marketLog: [] } } });
  const seller = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  const idol = await ledger.create("Item", { name: "Reed idol", type: "item", system: { cost: 80 } }, { parent: seller.uuid });
  await fixtures.trading.mapOf(ledger, [market, seller], 0);
  const sheet = await openSheet(judge, market.uuid);
  await tab(sheet, "trade");
  const trader = sheet.locator("select").filter({ has: judge.locator(`option[value="${seller.uuid}"]`) });
  if ((await trader.count()) > 0) await pickFrom(trader.first(), seller.uuid);
  await tab(sheet, "sales");
  const win = await opens(sheet.locator(`[data-action="openSell"][data-item-id="${idol.id}"]`));
  await win.locator('footer button[type="submit"]').click();
  await expect(play.told(judge, label("ACKS-MARKETS.trade.error.noClass", { market: market.name })).last()).toBeVisible();
  expect(await play.countOf(judge, seller.uuid, "Reed idol"), "the idol is still the seller's").toBe(1);
});

test("a failed save against the sewers' sickness is the Judge's alone to see", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const ids = await playerIds(judge);
  const party = await ledger.create("Actor", { name: `Reed party ${tag}`, type: "acks-extras.party", ownership: { default: 2 } });
  const wader = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: 0, [ids.player]: 3 } });
  const scene = await ledger.create("Scene", { name: `Reed sewer ${tag}`, width: 2000, height: 1000, ownership: { default: 2 } });
  const region = await ledger.create("Region", { name: "Channel", shapes: [{ type: "rectangle", x: 0, y: 0, width: 2000, height: 1000, rotation: 0, hole: false }] }, { parent: scene.uuid });
  await ledger.create("RegionBehavior", { name: "Sludge", type: "acks-extras.sludge", system: { every: 1, guardedEvery: 3, attack: -3, damage: -1, restTurns: 2, reaction: -3, onset: "4" } }, { parent: region.uuid });
  await ledger.create("Token", { name: "Reed party", actorId: party.id, x: 300, y: 300 }, { parent: scene.uuid });
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  await directory.locator(`[data-entry-id="${wader.id}"]`).dragTo(sheet);
  await expect(sheet.locator(`li[data-actor-id="${wader.id}"]`)).toBeVisible();
  await tab(sheet, "judge");
  await sheet.locator('[data-action="openSludge"]').click();
  const win = judge.locator('[id^="acks-extras-sludge-"]');
  await tab(win, "sick");
  const row = win.locator(`[data-tab="sick"] [data-person="${wader.id}"]`);
  await row.locator('[data-action="sludgeFell"]').click();
  await rig(judge, LOWEST);
  await unseen(judge, player, () => row.locator('[data-action="sludgeSave"]').click(), async () => {
    await expect(row).toContainText(label("ACKS-FORMATION.sludge.sick.carries"));
  });
  await shut(win);
});
