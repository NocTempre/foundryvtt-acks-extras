/**
 * The smoke: both seats load with no error logged, every settings menu of the
 * module and every sheet it draws opens on a window with a drag corner that
 * resizes it and closes, and the player's seat opens a sheet it may see. The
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

test("the player's seat opens a sheet it may see", replaces, async ({ ledger, player }) => {
  const doc = await ledger.fixture("smoke/seen", "Item", { name: "Smoke seen", type: "acks-extras.attitude", ownership: { default: 2 } });
  const win = await openSheet(player, doc.uuid);
  await resizes(win);
  await shut(win);
});
