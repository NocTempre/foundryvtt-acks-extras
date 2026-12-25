// @ts-check
/**
 * The sewers' sludge with nothing imported: a party whose token stands in a
 * Region of it spends a turn, the window opens on who owes a save, a failed one
 * weakens until the Judge clears it, and a fall in it sickens by the clock until
 * cured. A figure typed in the window is the Region's own. Every figure and
 * document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toBeNull: () => Promise<void>, toMatchObject: (want: object) => Promise<void>, not: { toBeNull: () => Promise<void> } }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, sidebarTab, rig, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** The die face nearest its lowest: every save fails. */
const LOWEST = 0.999;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-FORMATION.sludge.${key}`, data);
const FLAG = "flags.acks-extras.sludge";

/**
 * A party of one whose token stands in a stretch of sludge.
 * @param {Page} judge
 * @param {Ledger} ledger
 */
async function ground(judge, ledger) {
  const tag = tagOf();
  const party = await ledger.create("Actor", { name: `Reed party ${tag}`, type: "acks-extras.party" });
  const wader = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  const scene = await ledger.create("Scene", { name: `Reed sewer ${tag}`, width: 2000, height: 1000, grid: { size: 100, distance: 5, units: "ft" }, environment: { darknessLevel: 0, darknessLock: true }, tokenVision: false });
  const region = await ledger.create("Region", { name: "Channel", shapes: [{ type: "rectangle", x: 0, y: 0, width: 2000, height: 1000, rotation: 0, hole: false }] }, { parent: scene.uuid });
  const sludge = await ledger.create("RegionBehavior", { name: "Sludge", type: "acks-extras.sludge", system: { every: 1, guardedEvery: 3, attack: -3, damage: -1, restTurns: 2, reaction: -3, onset: "4" } }, { parent: region.uuid });
  await ledger.create("Token", { name: party.name, actorId: party.id, x: 300, y: 300 }, { parent: scene.uuid });
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  await directory.locator(`[data-entry-id="${wader.id}"]`).dragTo(sheet);
  await expect(sheet.locator(`li[data-actor-id="${wader.id}"]`)).toBeVisible();
  return { sheet, wader, sludge, win: judge.locator('[id^="acks-extras-sludge-"]') };
}

test("a turn in the sludge opens the window, and a failed save weakens until cleared", NEW, async ({ judge, ledger }) => {
  const { sheet, wader, sludge, win } = await ground(judge, ledger);
  await rig(judge, LOWEST);
  await tab(sheet, "mode");
  await sheet.locator('[data-tab="mode"] [data-action="advanceTurn"]').click();
  await stored(judge, wader.uuid, `${FLAG}.owes.air`).toBe(1);
  const row = win.locator(`[data-tab="air"] [data-person="${wader.id}"]`);
  await expect(row).toContainText(L("owes"));
  await win.locator('[data-action="sludgeSaveAll"]').click();
  await expect(row).toContainText(L("air.failed"));
  await stored(judge, wader.uuid, `${FLAG}.owes.air`).toBe(0);
  await row.locator('[data-action="sludgeClear"]').click();
  await expect(row).not.toContainText(L("air.failed"));
  await tab(win, "figures");
  await win.locator('input[name="every"]').fill("2");
  await win.locator('input[name="every"]').press("Tab");
  await stored(judge, sludge.uuid, "system.every").toBe(2);
});

test("a fall in the sludge sickens after its onset, and a cure ends it", NEW, async ({ judge, ledger }) => {
  const { sheet, wader, win } = await ground(judge, ledger);
  await rig(judge, LOWEST);
  await tab(sheet, "judge");
  await sheet.locator('[data-action="openSludge"]').click();
  await tab(win, "sick");
  const row = win.locator(`[data-tab="sick"] [data-person="${wader.id}"]`);
  await row.locator('[data-action="sludgeFell"]').click();
  await expect(row).toContainText(L("sick.fell"));
  await row.locator('[data-action="sludgeSave"]').click();
  await expect(row).toContainText(L("sick.carries"));
  await expect(row).toContainText(L("sick.in", { hours: 4 }));
  await row.locator('[data-action="sludgeCure"]').click();
  await stored(judge, wader.uuid, `${FLAG}.sickness`).toBeNull();
  await expect(row).not.toContainText(L("sick.carries"));
});
