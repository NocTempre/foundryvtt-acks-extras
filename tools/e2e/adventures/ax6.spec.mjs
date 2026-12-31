// @ts-check
/** AX6 played through by the JJ's Party 2 (JJ pp. 449-463), since the book prints no party of its own: every map, way, place, fight, trap and find, then the experience (`adventure.mjs`). */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ judge: Page, ledger: Parameters<typeof fixtures.playAdventure>[0]["ledger"] }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, not: { toBe: (want: unknown) => Promise<void> } }} Asked */
/** @typedef {{ type: string, system: { unrest: { noise: { causes: { level: string }[], levels: { id: string, name: string }[] }, clearing: { rooms: { name: string }[] }, altars: { list: { name: string }[] } } } }} Area */
/**
 * @typedef {object} Helpers
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(app: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator) => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, type: string, fields: string[]) => Promise<{ uuid: string, at: Record<string, unknown> }[]>} actorRows
 */
const { bookGaps, expect, live, onlyWhenOn, playAdventure, sittings } = fixtures;
const { openSheet, tab, opens, card, stored, rig, wholeOf, actorRows } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));
const test = /** @type {import("@playwright/test").TestType<Seats, object>} */ (/** @type {unknown} */ (fixtures.test));

live(import.meta.url);
onlyWhenOn("ax6");

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const HOURS = 3_600_000;
const ADVENTURE = { book: "ax6", party: ["jj.pc5", "jj.pc6", "jj.pc7", "jj.pc8", "jj.pc9"], maps: ["jj.region1Map"] };
/** Each part stands alone and is played in a sitting. */
const PARTS = 4;

const WHOLE = sittings("ax6.", PARTS);

// Asked for a few steps alone, only they are played.
if (WHOLE.length === PARTS) {
  test("AX6 holds what the book prints @corpus @world-wide", NEW, async ({ judge, ledger }) => {
    test.setTimeout(HOURS);
    expect(await bookGaps({ judge, ledger }, ADVENTURE), "where the world and the book differ").toEqual([]);
  });
}

for (const { part, of } of WHOLE) {
  test(`AX6 plays through, part ${part} of ${of}: its maps, ways, places, fights, traps and finds @corpus @world-wide`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(3 * HOURS);
    expect(await playAdventure({ judge, ledger }, ADVENTURE, { part, of }), "what went wrong, place by place").toEqual([]);
  });
}

test("AX6's noise, clearing and altars run on what its import filled @corpus", NEW, async ({ judge, ledger }) => {
  const held = await actorRows(judge, "acks-extras.location", ["flags.acks-extras.cookbook.id"]);
  const area = held.find(({ at }) => at["flags.acks-extras.cookbook.id"] === "ax6.area");
  expect(area, "AX6's keyed area is imported").toBeTruthy();
  // A copy, so that the walk leaves the import as it was.
  /** @type {unknown} */
  const copy = JSON.parse(await wholeOf(judge, area?.uuid ?? ""));
  const { type, system } = /** @type {Area} */ (copy);
  const { noise, clearing, altars } = system.unrest;
  const level = noise.levels.find(({ id }) => id === noise.causes[0]?.level)?.name ?? "";
  expect(level, "the first cause of noise names its level").toBeTruthy();
  const place = await ledger.create("Actor", { name: `AX6 ${fixtures.tagOf()}`, type, system });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "people");
  const win = await opens(sheet.locator('[data-unrest] [data-action="openUnrest"]'));
  const page = async (/** @type {string} */ id) => win.locator(`nav [data-tab="${id}"]`).click();

  // The highest faces: the noise carries, and the band wins its room.
  await rig(judge, 0);
  await page("noise");
  await win.locator('[data-action="pickCause"]').first().click();
  await stored(judge, place.uuid, "system.unrest.noise.level").not.toBe("");
  await win.locator('[data-action="makeNoise"]').click();
  await expect(await card(judge, fixtures.label("ACKS-LOCATION.unrest.noiseTitle", { level }))).toBeVisible();

  await page("clearing");
  await win.locator('footer [data-action="clearNext"]').click();
  await stored(judge, place.uuid, "system.unrest.clearing.rooms.0.done").toBe(true);
  await expect(await card(judge, clearing.rooms[0]?.name ?? "")).toBeVisible();

  await page("altars");
  await win.locator('[data-action="pickDeed"][data-deed="smash"]').click();
  await win.locator('footer [data-action="doDeed"]').click();
  await stored(judge, place.uuid, "system.unrest.altars.list.0.state").toBe("smashed");
  await expect(await card(judge, altars.list[0]?.name ?? "")).toBeVisible();
});
