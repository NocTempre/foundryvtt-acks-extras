// @ts-check
/**
 * How a trader's carriage reads, pictured for the eye: the form that announces a trip, the form that takes cargo aboard and what
 * waits under Needs you now, on the Judge's seat and on the player's, with nothing cut off. Then an importer's
 * correction on a market: the note is marked as an erratum and its page is a link. Every figure of the first is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toBeLessThan: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(judge: Page) => Promise<{ player: string, trusted: string }>} playerIds
 * @property {(page: Page, type: string, fields?: string[]) => Promise<Row[]>} actorRows
 * @property {(why: string) => never} blocked
 * @property {(win: Locator) => Promise<string[]>} pagesHiding
 * @property {(win: Locator) => Promise<void>} tablesRead
 * @property {(page: Page, slug: string, anchor: string) => Promise<void>} walkGuide
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, openSheet, tab, shut, opens, rig, advanceDay, stored, playerIds, actorRows, blocked, pagesHiding, tablesRead, walkGuide } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const [OBSERVER, OWNER] = [2, 3];
const LOCATION = "acks-extras.location";
const TRIP = "system.market.goods.trips.0";

/** @type {(win: Locator, name: string) => Promise<void>} Save a window as a picture, with every page of it whole. */
async function look(win, name) {
  await tablesRead(win);
  expect.soft(await pagesHiding(win), `${name}: what is cut or below the fold`).toEqual([]);
  await win.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

test("a trip announced, its cargo and what waits, on both seats", { annotation: { type: "replaces", description: "hand: venturer trade routes by eye" } }, async ({ judge, player, ledger }) => {
  test.setTimeout(240_000);
  const { player: seat } = await playerIds(judge);
  const mine = { ownership: { default: 0, [seat]: OWNER } };
  const town = (/** @type {string} */ name) => ledger.create("Actor", { name, type: LOCATION, ownership: { default: OBSERVER }, system: { market: { marketClassOverride: 4 } } });
  const [ford, harbor] = [await town("Old ford"), await town("Old harbor")];
  const trader = await ledger.create("Actor", { name: "Marcus", type: "character", ...mine });
  await ledger.create("Item", { name: "Gold", type: "money", system: { quantity: 5000, coppervalue: 100 } }, { parent: trader.uuid });
  const wagon = await ledger.create("Actor", { name: "Old cart", type: "acks-extras.vehicle", ...mine, system: { kind: "land", cargo: { capacityStone: 100 } } });
  const scene = await ledger.create("Scene", { name: "Old road", width: 1200, height: 800, padding: 0, grid: { type: 1, size: 100, distance: 6, units: "mi" }, tokenVision: false });
  const spots = /** @type {const} */ ([["Old ford", ford, 300], ["Old harbor", harbor, 700], ["Marcus", trader, 300]]);
  for (const [name, actor, x] of spots) await ledger.create("Token", { name, actorId: actor.id, actorLink: true, x, y: 300 }, { parent: scene.uuid });

  const win = await openSheet(player, ford.uuid);
  await tab(win, "ventures");
  await win.locator(`[data-entry="vehicle"][value="${wagon.uuid}"]`).check();
  await win.locator('[data-action="ventureEnter"]').click();
  await expect(win.locator('[data-action="ventureCancel"]')).toHaveCount(1);
  const desk = await openSheet(judge, ford.uuid);
  await tab(desk, "ventures");
  await expect(desk.getByText(label("ACKS-MARKETS.now.header"))).toBeVisible();
  await look(win, "needs-you-now-player");
  await look(desk, "needs-you-now-judge");
  await advanceDay(judge);
  await expect(win.locator('[data-action="ventureCancel"]')).toHaveCount(0, { timeout: 60_000 });

  await win.locator('[data-venture-view="carriage"]').click();
  const plan = await opens(win.locator('[data-carriage="plan"]').first());
  await look(plan, "announce-a-trip");
  await shut(plan);
  await walkGuide(player, "markets", "announce-a-trip");
  await stored(judge, ford.uuid, `${TRIP}.miles.road`).toBe(24);
  await win.locator('[data-carriage="ask"][data-kind="shippers"]').click();
  await expect(win.locator('[data-action="ventureCancel"]')).toHaveCount(1);
  await advanceDay(judge);
  await expect(win.locator('[data-action="ventureCancel"]')).toHaveCount(0, { timeout: 60_000 });
  for (const one of [judge, player]) await rig(one, 0);
  await win.locator('[data-carriage="contract"]').first().click();
  await stored(judge, ford.uuid, `${TRIP}.offers.0.state`).toBe("agreed");
  await look(win, "carriage");
  const take = await opens(win.locator('[data-carriage="take"]').first());
  await look(take, "take-aboard");
  await shut(take);
  await shut(win);
  await look(desk, "needs-you-now-judge-later");
  await shut(desk);
});

test("an importer's correction on a market is marked and opens its page @corpus", { annotation: { type: "replaces", description: "hand: errata, step 5" } }, async ({ judge }) => {
  /** @type {unknown} */
  const rows = await actorRows(judge, LOCATION, ["system.notes"]);
  const held = /** @type {{ uuid: string, at: Record<string, string | null> }[]} */ (rows).find(({ at }) => at["system.notes"]?.includes('#erratum"'));
  if (!held) blocked("needs import: a market whose book misprints its profile");
  const sheet = await openSheet(judge, held?.uuid ?? "");
  await tab(sheet, "notes");
  const note = sheet.locator('[data-acks-entry$="#erratum"]');
  await expect(note).toBeVisible();
  await note.screenshot({ path: test.info().outputPath("market-correction.png") });
  await expect(note.getByRole("link").or(note.locator("a, [data-page]")).first(), "its page is a link").toBeVisible();
  await shut(sheet);
});
