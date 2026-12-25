// @ts-check
/**
 * No stored document holds a control character, which draws as an empty box: the world's imports are read by the
 * repair check that finds them, and a document that holds one gets its bullet back without its record of the import
 * calling it edited.
 */
// owner-asked: "a check that no control character reaches a stored document"
import { test, expect, label, live, opens, settingsMenus, stored } from "../fixtures.mjs";

live(import.meta.url);

/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {import("@playwright/test").Page} Page */

/** How long a scan of every compendium may take with each book imported; a fix scans them again before it reports. */
const SCAN_MS = 120_000;

/** @type {(page: Page) => Promise<{ win: Locator, check: Locator }>} The repair window, opened from the module's settings, and its check for control characters once scanned. */
async function scanned(page) {
  const menus = await settingsMenus(page);
  const win = await opens(menus.filter({ hasText: label("ACKS-LIB.repair.menuLabel") }));
  const check = win.locator('article[data-check="importer.marks"]');
  await check.getByRole("button", { name: label("ACKS-LIB.repair.scan"), exact: true }).click();
  await expect(check.locator("table, .acks-extras-repair-clean, .acks-extras-repair-failed")).toHaveCount(1, { timeout: SCAN_MS });
  return { win, check };
}

test("no imported document holds a control character @corpus", { annotation: { type: "replaces", description: "a count of control characters over a fresh import" } }, async ({ judge }) => {
  const { check } = await scanned(judge);
  await expect(check.getByText(label("ACKS-LIB.repair.clean"), { exact: true })).toBeVisible();
});

test("an item and the creature that carries one get their bullets back", { annotation: { type: "replaces", description: "a hand repair of an older import" } }, async ({ judge, ledger }) => {
  const text = { type: "item", system: { description: "<p>\u{8D} First</p>" } };
  const item = await ledger.create("Item", { name: "Reed basket", ...text });
  await ledger.create("Actor", { name: "Ilsa Varne", type: "character", items: [{ name: "Reed satchel", ...text }] });
  const { win, check } = await scanned(judge);
  for (const name of ["Reed basket", "Ilsa Varne"]) await check.getByRole("checkbox", { name, exact: true }).check();
  await win.getByRole("button", { name: label("ACKS-LIB.repair.fixSelected"), exact: true }).click();
  await judge.getByRole("dialog").filter({ hasText: label("ACKS-LIB.repair.confirm", { count: 2 }) }).locator('[data-action="yes"]').click();
  await expect(check.getByText(label("ACKS-LIB.repair.report.counts", { fixed: 2, failed: 0 }), { exact: true })).toBeVisible({ timeout: SCAN_MS });
  await stored(judge, item.uuid, "system.description").toBe("<p>\u{2022} First</p>");
});
