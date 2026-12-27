// @ts-check
/**
 * The repair tool's check of abilities the module finds by name, opened from
 * Game Settings. An ability of the test's own is listed, marked, still counts
 * renamed and is not listed again; no imported ability is listed at all. The
 * scan reads the whole world, so only the test's own row is picked and fixed.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Doc */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Doc> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toContain: (want: unknown) => Promise<void>, not: { toEqual: (want: unknown) => Promise<void> } }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page) => Promise<Locator>} settingsMenus
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, type: string, fields?: string[]) => Promise<{uuid: string, name: string, at: Record<string, unknown>}[]>} indexRows
 * @property {() => string} tagOf
 * @property {(why: string) => never} blocked
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, settingsMenus, opens, shut, openSheet, tab, stored, indexRows, tagOf, blocked, wholeOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const { PART } = fixtures.casts;

/** @type {(text: string) => {flags: {"acks-extras"?: {extras?: {effects?: {type: string}[]}}}}} */
const parseMarked = JSON.parse;

const CHECK = '[data-check="abilities.readers"]';

/** The repair window, its ability check scanned. */
async function scan(/** @type {import("@playwright/test").Page} */ judge) {
  const menus = await settingsMenus(judge);
  const win = await opens(menus.and(judge.locator('[data-key="acks-extras.repairTool"]')));
  const check = win.locator(CHECK);
  await check.locator('[data-action="scanOne"]').click();
  await expect(check.locator(PART.scanned)).toBeVisible({ timeout: 120_000 });
  return { win, check };
}

test("an ability typed Riding is listed, Fix selected marks it, renamed it keeps the marks and is not listed again", { annotation: { type: "replaces", description: "hand check: ability markers: an ability typed Riding; the Capability key offers a list" } }, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  const tag = tagOf();
  const item = await ledger.create("Item", { name: "Riding", type: "ability" });
  const marked = async () => {
    const whole = parseMarked(await wholeOf(judge, item.uuid));
    return (whole.flags["acks-extras"]?.extras?.effects ?? []).filter((row) => row.type === "capability");
  };

  const { win, check } = await scan(judge);
  const mine = check.locator("tr").filter({ has: judge.locator(`[data-uuid="${item.uuid}"]`) });
  await mine.locator("input[data-pick]").check();
  await win.locator('[data-action="fixSelected"]').click();
  await judge.getByRole("dialog").filter({ hasText: label("ACKS-LIB.repair.confirm", { count: 1 }) }).locator('[data-action="yes"]').click();
  await expect(check.getByText(label("ACKS-LIB.repair.report.counts", { fixed: 1, failed: 0 }), { exact: true })).toBeVisible({ timeout: 120_000 });
  await expect.poll(async () => (await marked()).length).toBe(2);
  const rows = await marked();
  await shut(win);

  const sheet = await openSheet(judge, item.uuid);
  await sheet.locator('input[name="name"]').fill(`Horsemanship ${tag}`);
  await sheet.locator('input[name="name"]').blur();
  await stored(judge, item.uuid, "name").toBe(`Horsemanship ${tag}`);
  expect(await marked()).toEqual(rows);

  // A capability row's key offers the keys a feature reads.
  await tab(sheet, "mechanics");
  const editor = await opens(sheet.locator('[data-action="effectEdit"]').first());
  const key = editor.locator('input[name="key"]');
  const list = await key.getAttribute("list");
  expect(await editor.locator(`datalist[id="${list}"] option`).count()).toBeGreaterThan(1);
  await shut(editor);
  await shut(sheet);

  const again = await scan(judge);
  await expect(again.check.locator(`[data-uuid="${item.uuid}"]`)).toHaveCount(0);
});

test("the scan lists no imported ability among those not marked @corpus", { annotation: { type: "replaces", description: "hand check: ability markers: the scan lists no imported marked power" } }, async ({ judge }) => {
  test.setTimeout(600_000);
  const at = "flags.acks-extras.cookbook.id";
  const rows = await indexRows(judge, "ability", [at]);
  if (rows.every((row) => !row.at[at])) blocked("needs import: the books' powers");
  const { check } = await scan(judge);
  await expect(check.getByText(label("ACKS-ABILITIES.repair.readers.imported"))).toHaveCount(0);
});
