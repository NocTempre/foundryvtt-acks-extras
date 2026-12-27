// @ts-check
/**
 * A question opens in the middle of the screen, at one of the named widths, and
 * stands still from its first frame: a contest's board, a ruling's, the level a
 * character gains and what a starting template offers. The four stand for every
 * question, which all open through the same board.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toMatchObject: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 */
const { expect, looks } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, openSheet, tab, opens } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

/** A character no player owns earns no experience. */
const OWNER = 3;
const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

/** The named widths of a window (`--acks-extras-win-*`), in pixels. */
const WIDTHS = [380, 480, 640, 780, 900, 1180];
/** How far a rounded edge may stand off, in pixels. */
const NEAR = 2;

/**
 * Press `control` and hold the question it opens to its place: its box in each of its first frames.
 * @param {Locator} control
 * @param {"left" | "right"} [button]
 * @returns {Promise<Locator>}
 */
async function asks(control, button = "left") {
  const page = control.page();
  await looks.watchBoxes(page);
  const win = await opens(control, button);
  const [boxes, view] = [await looks.boxesOf(win), page.viewportSize()];
  const last = boxes.at(-1);
  if (!last || !view) throw new Error("the question was never drawn");
  const off = boxes.filter((box) => Math.abs(box.left - last.left) > NEAR || Math.abs(box.top - last.top) > NEAR || Math.abs(box.width - last.width) > NEAR);
  expect.soft(off, "frames the question stood elsewhere in").toEqual([]);
  expect.soft(WIDTHS.filter((width) => Math.abs(width - last.width) <= NEAR), `a named width for ${String(last.width)} px`).toHaveLength(1);
  expect.soft(Math.abs(last.left + last.width / 2 - view.width / 2), "how far it stands off the middle, across").toBeLessThanOrEqual(NEAR);
  expect.soft(Math.abs(last.top + last.height / 2 - view.height / 2), "how far it stands off the middle, down").toBeLessThanOrEqual(NEAR);
  return win;
}

test("a contest's board and a ruling's open in the middle and stand still", NEW, async ({ judge, ledger }) => {
  const card = [{ id: "reedbout00000001", kind: "To a fall", a: { name: "Reed" }, b: { name: "Sedge" }, oddsA: 3, oddsB: 1, value: 60, prize: null, fix: 0, winner: "" }];
  const { uuid } = await ledger.create("Actor", { name: `Reed ring ${tagOf()}`, type: "acks-extras.location", system: { games: { heading: "The ring", card } } });
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "games");
  const games = await opens(sheet.locator('[data-action="openGames"]'));
  const board = await asks(games.locator('[data-action="addBout"]'));
  await board.locator('[data-action="close"]').first().click();
  await expect(board).toHaveCount(0);
  await (await asks(games.locator('[data-action="decideBout"]'), "right")).locator('[data-action="close"]').first().click();
});

test("what a starting template offers is asked in the middle and stands still", NEW, async ({ judge, ledger }) => {
  const { uuid } = await ledger.create("Item", { name: `Eel catcher ${tagOf()}`, type: "bundle", flags: { core: { sheetClass: "acks-extras.StartingTemplateSheet" } } });
  const kit = await openSheet(judge, uuid);
  await (await asks(kit.locator('[data-action="kitOffer"][data-kind="spell"]'))).locator('[data-action="close"]').first().click();
});

test("the level a character gains is asked in the middle and stands still", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const cls = await ledger.create("Item", { name: `Reed Warden ${tag}`, ...looks.WARDEN });
  const hero = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: OWNER } });
  const sheet = await openSheet(judge, hero.uuid);
  await looks.readyToRise(sheet, cls.uuid);
  await (await asks(sheet.locator('[data-action="levelUp"]'))).locator('[data-action="close"]').first().click();
});
