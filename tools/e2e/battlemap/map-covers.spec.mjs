// @ts-check
/**
 * Covers over a map's printed marks. The Judge drags a box round a printed key
 * with the Tiles control's cover tool and players see plain floor there while
 * the Judge still reads it; a box over a secret door is covered with wall, goes
 * once the door is opened or made a plain one, comes back when it is made
 * secret again, and stays where the automation is switched off. A cover inside
 * a trap's Region goes once the trap is known, and a place's own trap does the
 * same. The map is
 * drawn by the test; the scene and its tiles are swept with it.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {(page: Page, sceneId: string) => Promise<void>} viewScene
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<unknown>} tab
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, uuid: string, path: string) => { toBe: (want: unknown) => Promise<void> }} stored
 */
const { expect, pickFrom } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, viewScene, putSetting, openSheet, tab, sidebarTab, stored } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);
const { KEY, MARK, mapOf, coversOf, drag, inkIn, THROUGH, change, doorStands } = fixtures.covers;

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const [PLAIN, SECRET, OPEN] = [1, 2, 1];
/** A trapped floor that ends under the lettered door, so that the middle of the door's cover lies outside it, and a box round a second secret door on that floor. */
const [FLOOR, PIT] = [{ type: "rectangle", x: 700, y: 380, width: 400, height: 200, rotation: 0, hole: false }, { x: 860, y: 420, w: 90, h: 70 }];

test("a box drawn round a printed key covers it for players and leaves it for the Judge", NEW, async ({ judge, player, ledger }) => {
  const { map } = await mapOf(judge, ledger);
  await viewScene(player, map.id);
  expect(await inkIn(player, KEY), "the key is printed on the map").toBeGreaterThan(0.05);

  await drag(judge, KEY);
  await expect.poll(async () => (await coversOf(judge, map.id)).length).toBe(1);
  const [laid] = await coversOf(judge, map.id);
  expect(laid).toMatchObject({ cover: "key", hidden: false, playersOnly: true });
  // It lies where the box was drawn, not on the middle of it.
  expect(Math.abs(Number(laid?.box.x) - KEY.x)).toBeLessThan(12);
  expect(Math.abs(Number(laid?.box.y) - KEY.y)).toBeLessThan(12);
  await expect.poll(() => inkIn(player, KEY), { message: "a player sees plain floor" }).toBeLessThan(0.005);
  expect(await inkIn(judge, KEY, THROUGH), "the Judge reads the key through the cover").toBeGreaterThan(0.05);
});

test("a secret door's cover goes when it is opened or made a plain door, and comes back when it is secret again", NEW, async ({ judge, player, ledger }) => {
  const { map, door } = await mapOf(judge, ledger);
  await viewScene(player, map.id);
  const lettered = await inkIn(player, MARK);
  await drag(judge, MARK);
  await expect.poll(async () => (await coversOf(judge, map.id)).map(({ cover }) => cover)).toEqual(["secret1"]);
  // The letter is gone and the wall runs on: 12 of the box's 110 rows are wall.
  await expect.poll(() => inkIn(player, MARK)).toBeLessThan(lettered - 0.02);
  expect(await inkIn(player, MARK)).toBeGreaterThan(0.08);
  const hidden = () => expect.poll(async () => (await coversOf(judge, map.id)).map((cover) => cover.hidden));

  await change(judge, door.uuid, { ds: OPEN });
  await hidden().toEqual([true]);
  await change(judge, door.uuid, { ds: 0, door: PLAIN });
  await hidden().toEqual([true]);
  await change(judge, door.uuid, { door: SECRET });
  await hidden().toEqual([false]);
  await change(judge, door.uuid, { door: PLAIN });
  await hidden().toEqual([true]);
});

test("with the automation off an opened secret door keeps its cover", NEW, async ({ judge, ledger }) => {
  const { map, door } = await mapOf(judge, ledger);
  const was = await putSetting(judge, "acks-extras", "automateMapCovers", false);
  try {
    await drag(judge, MARK);
    await expect.poll(async () => (await coversOf(judge, map.id)).length).toBe(1);
    await change(judge, door.uuid, { ds: OPEN });
    expect(await doorStands(judge, door.uuid)).toBe(OPEN);
    expect((await coversOf(judge, map.id)).map(({ hidden }) => hidden)).toEqual([false]);
  } finally {
    await putSetting(judge, "acks-extras", "automateMapCovers", was);
  }
});

test("a trap's cover goes when the trap is found, and the cover of a secret door in its wall stays", NEW, async ({ judge, ledger }) => {
  const { map } = await mapOf(judge, ledger);
  await ledger.create("Wall", { c: [PIT.x, PIT.y + PIT.h / 2, PIT.x + PIT.w, PIT.y + PIT.h / 2], door: SECRET }, { parent: map.uuid });
  await drag(judge, PIT);
  await expect.poll(async () => (await coversOf(judge, map.id)).length).toBe(1);
  await drag(judge, MARK);
  await expect.poll(async () => (await coversOf(judge, map.id)).map(({ cover }) => cover)).toEqual(["secret1", "secret1"]);
  const hidden = () => expect.poll(async () => (await coversOf(judge, map.id)).toSorted((a, b) => a.box.y - b.box.y).map((cover) => cover.hidden));

  // A trap zone the party learns of.
  const region = await ledger.create("Region", { name: "Trapped floor", shapes: [FLOOR] }, { parent: map.uuid });
  const zone = await ledger.create("RegionBehavior", { name: "Loose flagstone", type: "acks-extras.trapZone", system: { state: "armed", known: false } }, { parent: region.uuid });
  await change(judge, zone.uuid, { "system.known": true });
  await hidden().toEqual([true, false]);
  await change(judge, zone.uuid, { "system.known": false });
  await hidden().toEqual([false, false]);

  // A place's own trap, dragged onto its Things here tab and shown to the table there.
  const place = await ledger.create("Actor", { name: `Trapped hall ${map.name}`, type: "acks-extras.location" });
  const trap = await ledger.create("Item", { name: `Hall trap ${map.name}`, type: "acks-extras.trap" });
  const config = await openSheet(judge, region.uuid);
  await pickFrom(config.locator("select").filter({ has: judge.locator(`option[value="${place.uuid}"]`) }), place.uuid);
  await stored(judge, place.uuid, "system.regionUuid").toBe(region.uuid);
  const home = await openSheet(judge, place.uuid);
  await tab(home, "things");
  const items = await sidebarTab(judge, "items");
  await items.locator(`[data-entry-id="${trap.id}"]`).dragTo(home);
  await home.locator('[data-action="keyingOpen"]').click();
  await expect(home.locator('[data-key-field="hidden"]')).toBeChecked();
  await hidden().toEqual([false, false]);
  await home.locator('[data-key-field="hidden"]').uncheck();
  await hidden().toEqual([true, false]);
});
