// @ts-check
/**
 * A spell held by concentration, where a party is played: the party's token
 * wears it, the party sheet's rail counts it and the Order tab names it; the
 * party explores no slower for it; hurrying is warned of; and all of it goes
 * with the condition. A condition that slows a member reaches the speed the
 * party's actor stores. The scene, the party and the caster are the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, sweepTracked: (options: { only: string[] }) => Promise<unknown> }} Ledger */
/** @typedef {{ judge: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(key: string) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uuid: string, at: string) => { toBe: (want: unknown) => Promise<void> }} stored
 * @property {(page: Page, type: string, fields: string[]) => Promise<{ uuid: string, at: Record<string, unknown> }[]>} actorRows
 * @property {(page: Page, id: string) => Promise<void>} viewScene
 * @property {(page: Page, tokenId: string, name: string) => Promise<number>} glyphParts
 * @property {() => string} tagOf
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, label, openSheet, tab, sidebarTab, stored, actorRows, viewScene, glyphParts, tagOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** The glyph draws a backing and a picture for each spell, and nothing else until it is hovered. */
const PARTS_OF_ONE = 2;
const GLYPH = "acks-extras-held-glyph";
const replaces = { annotation: { type: "replaces", description: "formation-held-spell" } };

test("a held spell shows on the party's token and sheet, slows nobody exploring, and is warned of when the party hurries", replaces, async ({ judge, ledger }) => {
  const tag = tagOf();
  const party = await ledger.create("Actor", { name: `Held party ${tag}`, type: "acks-extras.party" });
  const mage = await ledger.create("Actor", { name: `Holder ${tag}`, type: "character", system: {} });
  const scene = await ledger.create("Scene", { name: `Held scene ${tag}`, width: 1200, height: 800, grid: { size: 100 }, tokenVision: false });
  const token = await ledger.create("Token", { name: party.name, actorId: party.id, x: 300, y: 300 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  const sheet = await openSheet(judge, party.uuid);
  await tab(sheet, "order");
  const directory = await sidebarTab(judge, "actors");
  await directory.locator(`[data-entry-id="${mage.id}"]`).dragTo(sheet);
  const row = sheet.locator(`li[data-actor-id="${mage.id}"]`);
  await expect(row).toBeVisible();
  const rows = await actorRows(judge, "acks-extras.party", ["system.movement.base"]);
  const speed = rows.find((r) => r.uuid === party.uuid)?.at["system.movement.base"];
  expect(speed).toBeGreaterThan(0);
  const cell = sheet.getByRole("button", { name: new RegExp(`^${label("ACKS-FORMATION.frame.figure.held")}`, "u") });
  await expect(cell).toHaveCount(0);

  const held = await ledger.create("ActiveEffect", { name: `Hold ${tag}`, statuses: ["concentrating"] }, { parent: mage.uuid });
  await expect(cell).toBeVisible();
  await expect.poll(() => glyphParts(judge, token.id, GLYPH)).toBe(PARTS_OF_ONE);
  await stored(judge, party.uuid, "system.movement.base").toBe(speed);
  const warning = sheet.getByRole("paragraph").filter({ hasText: mage.name });
  await expect(warning).toHaveCount(0);

  await tab(sheet, "mode");
  await sheet.getByRole("button", { name: label("ACKS-FORMATION.frame.pill.hurried") }).click();
  await tab(sheet, "order");
  await expect(warning).toBeVisible();

  await ledger.sweepTracked({ only: [held.uuid] });
  await expect(cell).toHaveCount(0);
  await expect(warning).toHaveCount(0);
  await expect.poll(() => glyphParts(judge, token.id, GLYPH)).toBe(0);
});
