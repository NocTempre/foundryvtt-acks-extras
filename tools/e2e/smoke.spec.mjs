/**
 * The smoke: both seats load with no error logged, every settings menu of the
 * module and every sheet it draws opens on a window with a drag corner that
 * resizes it and closes, a core window that asks for no corner gets none, a
 * monster's full sheet opens from its card, a window title its header cuts
 * short shows whole on a hover and a press on it dismisses that tooltip, and the player's seat
 * opens a sheet it may see and finds the guide and bug-form links under Help
 * and Documentation. The
 * checks every test makes (fixtures.mjs) fail it on a thrown or logged error,
 * a raw lang key in a window and a dialog left open.
 */
import { expect, live, openSheet, opens, resizes, settingsMenus, sheetTypes, shut, sidebarTab, test } from "./fixtures.mjs";

live(import.meta.url);

const replaces = { annotation: { type: "replaces", description: "window-contract" } };

test("both seats load the world", replaces, async ({ judge, player }) => {
  await expect(await sidebarTab(judge, "chat")).toBeVisible();
  await expect(await sidebarTab(player, "chat")).toBeVisible();
});

test("every settings menu opens, resizes and closes", replaces, async ({ judge }) => {
  const menus = await settingsMenus(judge);
  await expect(menus.first()).toBeVisible();
  for (const menu of await menus.all()) {
    const win = await opens(menu);
    await resizes(win);
    await shut(win);
  }
});

test("every sheet type opens, resizes and closes", replaces, async ({ judge, ledger }) => {
  for (const [kind, type] of sheetTypes()) {
    const doc = await ledger.fixture(`smoke/${kind}-${type.split(".").pop()}`.toLowerCase(), kind, { name: `Smoke ${type}`, type });
    const win = await openSheet(judge, doc.uuid);
    await resizes(win);
    await shut(win);
  }
});

test("a monster's full sheet opens from its card on the Statblock tab", { annotation: { type: "replaces", description: "test-monster-sheet-import" } }, async ({ judge, ledger }) => {
  const beast = await ledger.fixture("smoke/monster-full", "Actor", { name: "Smoke monster", type: "monster" });
  const card = await openSheet(judge, beast.uuid);
  await card.locator('[data-action="fcOpenFull"]').last().click();
  const full = judge.locator(`[id*="${beast.id}"]`).filter({ has: judge.locator('[data-action="tab"][data-tab="statblock"]') });
  await expect(full).toBeVisible();
  await resizes(full);
  await shut(full);
  await shut(card);
});

test("a window title cut short shows whole on a hover", { annotation: { type: "replaces", description: "test-window-title" } }, async ({ judge, ledger }) => {
  const name = `Smoke title ${"wide ".repeat(40)}`.trim();
  const doc = await ledger.fixture("smoke/title-item", "Item", { name, type: "acks-extras.attitude" });
  const win = await openSheet(judge, doc.uuid);
  const title = win.getByRole("heading", { name });
  await title.hover();
  await expect(judge.getByRole("tooltip")).toContainText(name);
  await expect(title).not.toHaveAttribute("aria-describedby");
  await title.click();
  await expect(judge.getByRole("tooltip")).toBeHidden();
  await shut(win);
});

test("a core window that asks for no drag corner is left without one", { annotation: { type: "replaces", description: "test-window-resize" } }, async ({ judge }) => {
  const support = (await sidebarTab(judge, "settings")).locator('[data-action="openApp"][data-app="support"]');
  const win = await opens(support);
  await expect(win.locator(":scope > .window-resize-handle")).toHaveCount(0);
  await shut(win);
});

test("the player's seat opens a sheet it may see", replaces, async ({ ledger, player }) => {
  const doc = await ledger.fixture("smoke/seen", "Item", { name: "Smoke seen", type: "acks-extras.attitude", ownership: { default: 2 } });
  const win = await openSheet(player, doc.uuid);
  await resizes(win);
  await shut(win);
});

test("the player's seat finds the guide and the bug form under Help and Documentation", replaces, async ({ player }) => {
  const docs = (await sidebarTab(player, "settings")).locator("section.documentation[data-help-docs]");
  const guide = docs.locator('a[href="https://noctempre.github.io/foundryvtt-acks-extras/"]');
  const bug = docs.locator('a[href="https://github.com/NocTempre/foundryvtt-acks-extras/issues/new?template=bug_report.yml"]');
  await expect(guide).toHaveCount(1);
  await expect(bug).toHaveCount(1);
  await expect(guide).toHaveAttribute("target", "_blank");
  await expect(bug).toHaveAttribute("target", "_blank");
});
