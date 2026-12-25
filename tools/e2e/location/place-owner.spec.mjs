/**
 * A place's writes follow who owns it, on a player's seat. The owner presses
 * the controls that write the place (the role select, Detach on a sub-place
 * the seat also owns, Hold goods on the Storage tab, Add market on Settings)
 * and each press lands on the stored document, with no Judge-only tab offered.
 * A player who only observes the same kind of place keeps its tabs for reading
 * (Storage shows) and is offered none of those controls, and the place stays as
 * the Judge made it. Every name is the test's own and every document is swept
 * at its end.
 */
import { test, expect, live, openSheet, tab, shut, stored, playerIds, tagOf, OWNER } from "../fixtures.mjs";

live(import.meta.url);

const OBSERVER = 2;
const LOCATION = "acks-extras.location";
const PROVIDER = "flags.acks-extras.storage.provider";
const NAV = (id) => `a[data-action="tab"][data-tab="${id}"]`;
const ROLE = 'select[name="system.role"]';
const ROW = (uuid) => `section[data-tab="contents"] [data-place-uuid="${uuid}"]`;

/** @type {(judge: import("@playwright/test").Page, ledger: { create: (type: string, data: object) => Promise<{ uuid: string }> }, as: { owned: boolean }) => Promise<{ home: { uuid: string }, child: { uuid: string } }>} A place the player owns, or only observes, and a sub-place of it at the same level. */
async function placeWithChild(judge, ledger, { owned }) {
  const ids = await playerIds(judge);
  const ownership = { default: OBSERVER, ...(owned ? { [ids.player]: OWNER } : {}) };
  const home = await ledger.create("Actor", { name: `Owner place ${tagOf()}`, type: LOCATION, ownership });
  const child = await ledger.create("Actor", { name: `Owner child ${tagOf()}`, type: LOCATION, ownership, system: { parentUuid: home.uuid } });
  return { home, child };
}

test("a place's owner writes its role, lifts a sub-place out, holds goods and adds a market, with no Judge tab", { annotation: { type: "replaces", description: "location-place-owner" } }, async ({ judge, player, ledger }) => {
  const { home, child } = await placeWithChild(judge, ledger, { owned: true });
  const sheet = await openSheet(player, home.uuid);

  // Settings is the owner's; Things and the hiring pools stay the Judge's.
  await expect(sheet.locator(NAV("gmSettings"))).toHaveCount(1);
  await expect(sheet.locator(NAV("things"))).toHaveCount(0);
  await expect(sheet.locator(NAV("gmView"))).toHaveCount(0);

  // The role select writes the stored role.
  await stored(judge, home.uuid, "system.role").toBe("");
  await sheet.locator(ROLE).selectOption("gate");
  await stored(judge, home.uuid, "system.role").toBe("gate");

  // Detach on the sub-place row clears its parent, and the row goes.
  await expect(sheet.locator(ROW(child.uuid))).toBeVisible();
  await stored(judge, child.uuid, "system.parentUuid").toBe(home.uuid);
  await sheet.locator(`${ROW(child.uuid)} [data-action="detachPlace"]`).click();
  await stored(judge, child.uuid, "system.parentUuid").toBe("");
  await expect(sheet.locator(ROW(child.uuid))).toHaveCount(0);

  // Hold goods switches storage on and goes; Open manager is the owner's on the tab.
  await tab(sheet, "storage");
  await stored(judge, home.uuid, PROVIDER).toBeNull();
  await sheet.locator('[data-action="holdGoods"]').click();
  await stored(judge, home.uuid, PROVIDER).toBe(true);
  await expect(sheet.locator('[data-action="openManager"]')).toBeVisible();
  await expect(sheet.locator('[data-action="holdGoods"]')).toHaveCount(0);

  // Add market, pressed on Settings, gives the place a market.
  await tab(sheet, "gmSettings");
  await stored(judge, home.uuid, "system.market").toBeNull();
  await sheet.locator('section[data-tab="gmSettings"] [data-action="addMarket"]').click();
  await stored(judge, home.uuid, "system.market").not.toBeNull();

  await shut(sheet);
});

test("a player who only observes a place reads it and is offered none of its writes", { annotation: { type: "replaces", description: "location-place-owner" } }, async ({ judge, player, ledger }) => {
  const { home, child } = await placeWithChild(judge, ledger, { owned: false });
  const sheet = await openSheet(player, home.uuid);

  // What the seat does see: the sub-place's row and the Storage tab.
  await expect(sheet.locator(ROW(child.uuid))).toBeVisible();
  await expect(sheet.locator(NAV("storage"))).toHaveCount(1);

  // Contents: no Settings tab, no role select, no Add market, no Detach.
  await expect(sheet.locator(NAV("gmSettings"))).toHaveCount(0);
  await expect(sheet.locator(NAV("things"))).toHaveCount(0);
  await expect(sheet.locator(NAV("gmView"))).toHaveCount(0);
  await expect(sheet.locator(ROLE)).toHaveCount(0);
  await expect(sheet.locator('[data-action="addMarket"]')).toHaveCount(0);
  await expect(sheet.locator(`${ROW(child.uuid)} [data-action="detachPlace"]`)).toHaveCount(0);

  // Storage: no switch to turn it on and no manager.
  await tab(sheet, "storage");
  await expect(sheet.locator('section[data-tab="storage"]')).toBeVisible();
  await expect(sheet.locator('[data-action="holdGoods"]')).toHaveCount(0);
  await expect(sheet.locator('[data-action="openManager"]')).toHaveCount(0);

  // Nothing of the place changed.
  await stored(judge, home.uuid, "system.role").toBe("");
  await stored(judge, home.uuid, "system.market").toBeNull();
  await stored(judge, home.uuid, PROVIDER).toBeNull();
  await stored(judge, child.uuid, "system.parentUuid").toBe(home.uuid);

  await shut(sheet);
});
