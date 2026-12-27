/**
 * A spoil in a place's house pile has no claim control, on both seats. A spoil
 * is made the way a Judge makes one, with the monster sheet's Add spoil, then
 * moved into the place by two drags: onto the Items directory, and from it onto
 * the place's open sheet, which files it under the house. The Judge's row has
 * the release lock and the take, a player who does not own the place has
 * neither until the Judge releases the row and then only the take, and one who
 * does own it holds the lock and releases the row itself. No seat is ever
 * offered anything else on the row. A thing dragged off the place onto a character
 * leaves the place. Every name is the test's own and every
 * document is swept at its end.
 */
import { test, expect, live, label, openSheet, opens, tab, shut, sidebarTab, stored, playerIds, tagOf, OWNER, play } from "../fixtures.mjs";

const { countOf, dragApart } = play;

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ uuid: string, id: string }} Made */
/** @typedef {{ create: (kind: string, data: object) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */

live(import.meta.url);

const OBSERVER = 2;
const FLAG = "flags.acks-extras.storage.retrievable";
const S = (key) => label(`ACKS-LOCATION.storage.${key}`);
const LOCK = '[data-action="houseRetrievable"]';
const TAKE = '[data-action="retrieveRow"]';
/** Any control on a row that is neither the lock nor the take: a throw, a claim. */
const OTHER = `[data-action]:not(${LOCK}):not(${TAKE})`;

/** The row a place's Storage tab shows, the only one the place holds. */
const rowOf = (/** @type {Locator} */ sheet) => sheet.locator('[data-tab="storage"] [data-item-id]');

/** A place the player observes, or owns where `owned`, and a player's id. */
async function place(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, { owned = false }) {
  const ids = await playerIds(judge);
  const made = await ledger.create("Actor", {
    name: `Spoil place ${tagOf()}`,
    type: "acks-extras.location",
    ownership: { default: OBSERVER, ...(owned ? { [ids.player]: OWNER } : {}) },
  });
  return made;
}

/**
 * A spoil on a fresh monster, added from its full sheet's Spoils tab, dragged
 * onto the Items directory and from there onto the place's open Storage tab.
 * Answers the Judge's place sheet and the id of the house row it made.
 */
async function spoilInHouse(/** @type {Page} */ judge, /** @type {Ledger} */ ledger, /** @type {Made} */ home) {
  const beast = await ledger.create("Actor", { name: `Spoil beast ${tagOf()}`, type: "monster" });
  const card = await openSheet(judge, beast.uuid);
  await card.locator('[data-action="fcOpenFull"]').last().click();
  const full = judge.locator(`[id*="${beast.id}"]`).filter({ has: judge.locator('[data-action="tab"][data-tab="spoils"]') });
  await tab(full, "spoils");
  await shut(await opens(full.locator('[data-action="createSpoil"]')));
  const made = full.locator('section[data-tab="spoils"] [data-item-id]');
  await expect(made).toHaveCount(1);

  const directory = await sidebarTab(judge, "items");
  const entries = async () => Promise.all((await directory.locator("[data-entry-id]").all()).map((e) => e.getAttribute("data-entry-id")));
  const before = new Set(await entries());
  await made.dragTo(directory);
  await expect.poll(async () => (await entries()).filter((id) => !before.has(id)).length).toBe(1);
  const [worldId] = (await entries()).filter((id) => !before.has(id));
  await ledger.track(`Item.${worldId}`, "Item");
  await shut(full);
  await shut(card);

  const sheet = await openSheet(judge, home.uuid);
  await tab(sheet, "storage");
  await directory.locator(`[data-entry-id="${worldId}"]`).dragTo(sheet);
  await expect(rowOf(sheet)).toHaveCount(1);
  return { sheet, rowId: await rowOf(sheet).getAttribute("data-item-id") };
}

/** The place's Storage tab on a seat. */
async function storageOf(/** @type {Page} */ page, /** @type {Made} */ home) {
  const sheet = await openSheet(page, home.uuid);
  await tab(sheet, "storage");
  return sheet;
}

test("a spoil in the house pile is released by the Judge's lock, and no seat is offered a claim", { annotation: { type: "replaces", description: "test-location-spoil" } }, async ({ judge, player, ledger }) => {
  const home = await place(judge, ledger, { owned: false });
  const { sheet: asJudge, rowId } = await spoilInHouse(judge, ledger, home);
  const mark = (row) => row.locator(`[data-tooltip="${S("spoil")}"]`);

  // The Judge's row is marked a spoil and carries the lock and the take, and nothing else.
  await expect(mark(rowOf(asJudge))).toBeVisible();
  await expect(rowOf(asJudge).locator(LOCK)).toBeVisible();
  await expect(rowOf(asJudge).locator(TAKE)).toBeVisible();
  await expect(rowOf(asJudge).locator(OTHER)).toHaveCount(0);

  // A player who only observes the place sees the spoil, and no control on it while it is held back.
  const asPlayer = await storageOf(player, home);
  await expect(mark(rowOf(asPlayer))).toBeVisible();
  await expect(rowOf(asPlayer).locator("[data-action]")).toHaveCount(0);

  // The Judge releases it: the take shows for the player, the lock does not, and nothing else is offered.
  await rowOf(asJudge).locator(LOCK).click();
  await stored(judge, `${home.uuid}.Item.${rowId}`, FLAG).toBe(true);
  await expect(rowOf(asPlayer).locator(TAKE)).toBeVisible();
  await expect(rowOf(asPlayer).locator(LOCK)).toHaveCount(0);
  await expect(rowOf(asPlayer).locator(OTHER)).toHaveCount(0);

  await shut(asPlayer);
  await shut(asJudge);
});

test("a player who owns the place holds the lock and the take on a spoil and releases it", { annotation: { type: "replaces", description: "test-location-spoil" } }, async ({ judge, player, ledger }) => {
  const home = await place(judge, ledger, { owned: true });
  const { sheet: asJudge, rowId } = await spoilInHouse(judge, ledger, home);
  await shut(asJudge);

  const asPlayer = await storageOf(player, home);
  await expect(rowOf(asPlayer).locator(`[data-tooltip="${S("spoil")}"]`)).toBeVisible();
  await expect(rowOf(asPlayer).locator(LOCK)).toBeVisible();
  await expect(rowOf(asPlayer).locator(TAKE)).toBeVisible();
  await expect(rowOf(asPlayer).locator(OTHER)).toHaveCount(0);

  // The release is the owner's own press, whatever the seat's role.
  await rowOf(asPlayer).locator(LOCK).click();
  await stored(judge, `${home.uuid}.Item.${rowId}`, FLAG).toBe(true);
  await shut(asPlayer);
});

test("gear dragged off a place onto a character leaves the place", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge, ledger }) => {
  const home = await place(judge, ledger, { owned: false });
  const hero = /** @type {Made} */ (await ledger.create("Actor", { name: `Rope taker ${tagOf()}`, type: "character" }));
  const rope = `Reed rope ${tagOf()}`;
  const shelf = await ledger.create("Item", { name: rope, type: "item", system: { quantity: 3, weight6: 1, cost: 1 } });
  const sheet = await storageOf(judge, home);
  await (await sidebarTab(judge, "items")).locator(`[data-entry-id="${shelf.id}"]`).dragTo(sheet);
  await expect(rowOf(sheet)).toHaveCount(1);
  const taker = await openSheet(judge, hero.uuid);
  await tab(taker, "equipment");
  await dragApart(sheet, taker);
  await rowOf(sheet).locator("span").first().dragTo(taker.locator('[data-drop="loose"]'), { targetPosition: { x: 20, y: 8 } });
  await expect(taker.locator("[data-item-id]").filter({ hasText: rope })).not.toHaveCount(0);
  await expect.poll(() => countOf(judge, hero.uuid, rope)).toBe(3);
  await expect.poll(() => countOf(judge, home.uuid, rope)).toBe(0);
});
