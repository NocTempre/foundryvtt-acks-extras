/**
 * The smoke: both seats load with no error logged, every settings menu of the
 * module opens and closes, and moves where it has no frame, every sheet it draws opens on a window with a drag corner that
 * resizes it and closes, a core window that asks for no corner gets none, a
 * monster's full sheet opens from its card, a window title its header cuts
 * short shows whole on a hover and a press on it dismisses that tooltip, and the player's seat
 * opens a sheet it may see and finds the guide link and the button that copies a problem report under Help
 * and Documentation, and its load after a system update shows the system's
 * welcome and writes no world setting. The
 * checks every test makes (fixtures.mjs) fail it on a thrown or logged error,
 * a raw lang key in a window and a dialog left open.
 */
import { coreLabel, corner, dialog, expect, framedOrLoose, label, live, openSheet, opens, probeError, opensReportPage, putSetting, resizes, secondWindow, settingsMenus, sheetTypes, shut, sidebarTab, storedSetting, test, timed } from "./fixtures.mjs";

live(import.meta.url);

/** @typedef {{judge: import("@playwright/test").Page, player: import("@playwright/test").Page, ledger: {fixture: (marker: string, kind: string, data: object) => Promise<{id: string, uuid: string}>}}} Seats */

const replaces = { annotation: { type: "replaces", description: "window-contract" } };

test("both seats load the world", replaces, async (/** @type {Seats} */ { judge, player }) => {
  await expect(await sidebarTab(judge, "chat")).toBeVisible();
  await expect(await sidebarTab(player, "chat")).toBeVisible();
});

test("every settings menu opens, moves or resizes, and closes", replaces, async (/** @type {Seats} */ { judge }) => {
  const menus = await settingsMenus(judge);
  await expect(menus.first()).toBeVisible();
  for (const menu of await menus.all()) {
    const win = await opens(menu);
    await framedOrLoose(win);
    await shut(win);
  }
});

test("every sheet type opens, resizes and closes", replaces, async (/** @type {Seats} */ { judge, ledger }) => {
  for (const [kind, type] of sheetTypes()) {
    const doc = await ledger.fixture(`smoke/${kind}-${type.split(".").pop()}`.toLowerCase(), kind, { name: `Smoke ${type}`, type });
    const win = await openSheet(judge, doc.uuid);
    await resizes(win);
    await shut(win);
  }
});

test("a monster's full sheet opens from its card on the Statblock tab", { annotation: { type: "replaces", description: "test-monster-sheet-import" } }, async (/** @type {Seats} */ { judge, ledger }) => {
  const beast = await ledger.fixture("smoke/monster-full", "Actor", { name: "Smoke monster", type: "monster" });
  const card = await openSheet(judge, beast.uuid);
  await card.locator('[data-action="fcOpenFull"]').last().click();
  const full = judge.locator(`[id*="${beast.id}"]`).filter({ has: judge.locator('[data-action="tab"][data-tab="statblock"]') });
  await expect(full).toBeVisible();
  await resizes(full);
  await shut(full);
  await shut(card);
});

test("a window title cut short shows whole on a hover", { annotation: { type: "replaces", description: "test-window-title" } }, async (/** @type {Seats} */ { judge, ledger }) => {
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

test("a core window that asks for no drag corner is left without one", { annotation: { type: "replaces", description: "test-window-resize" } }, async (/** @type {Seats} */ { judge }) => {
  const settings = /** @type {import("@playwright/test").Locator} */ (await sidebarTab(judge, "settings"));
  const support = settings.locator('[data-action="openApp"][data-app="support"]');
  const win = await opens(support);
  await expect(corner(win)).toHaveCount(0);
  await shut(win);
});

test("the player's seat opens a sheet it may see", replaces, async (/** @type {Seats} */ { ledger, player }) => {
  const doc = await ledger.fixture("smoke/seen", "Item", { name: "Smoke seen", type: "acks-extras.attitude", ownership: { default: 2 } });
  const win = await openSheet(player, doc.uuid);
  await resizes(win);
  await shut(win);
});

test("the player's seat finds the guide and the problem report under Help and Documentation", replaces, async (/** @type {Seats} */ { player }) => {
  /** @type {import("@playwright/test").Locator} */
  const docs = (await sidebarTab(player, "settings")).locator("section[data-help-docs]");
  const guide = docs.locator('a[href="https://noctempre.github.io/foundryvtt-acks-extras/"]');
  await expect(guide).toHaveCount(1);
  await expect(guide).toHaveAttribute("target", "_blank");
  const version = await probeError(player);
  const win = await timed("press to the report's window", () => opens(docs.getByRole("button", { name: label("ACKS-LIB.help.bug.label") })));
  const report = await win.getByRole("textbox", { name: label("ACKS-LIB.report.text") }).inputValue();
  await timed("press to the report's page", () => opensReportPage(player, () => win.getByRole("button", { name: label("ACKS-LIB.report.copy") }).click()));
  const search = (await sidebarTab(player, "actors")).locator("input[type=search]");
  await search.press("ControlOrMeta+v");
  // A one-line field takes each line end of a pasted text as a space: all of the report the window shows is there.
  await expect(search).toHaveValue(report.replaceAll("\n", " "));
  await expect(search).toHaveValue(new RegExp(RegExp.escape(`acks-extras ${version}`), "u"));
  await expect(search).toHaveValue(/smoke probe at <address> in <world>/u);
  await expect(search).not.toHaveValue(/could not be read/u);
  await search.fill("");
});

test("the player's load after a system update shows the welcome and writes no world setting", { annotation: { type: "replaces", description: "lib-welcome-version" } }, async (/** @type {Seats} */ { judge, player }) => {
  // The state a world is in after a system update that no Judge has loaded yet: an older welcome version stored.
  const was = await putSetting(judge, "acks", "welcomeMessageVersion", "0.0.1");
  try {
    /** @type {{ win: import("@playwright/test").Page, errors: string[] }} */
    const { win, errors } = await secondWindow(player);
    const welcome = dialog(win, await coreLabel(win, "ACKS.Welcome.Title"));
    await expect(welcome).toBeVisible();
    expect(errors, "what the player's window logged from its first script").toEqual([]);
    await storedSetting(win, "acks", "welcomeMessageVersion").toBe("0.0.1");
    await storedSetting(judge, "acks", "welcomeMessageVersion").toBe("0.0.1");
    await win.close();
  } finally {
    await putSetting(judge, "acks", "welcomeMessageVersion", was);
  }
});
