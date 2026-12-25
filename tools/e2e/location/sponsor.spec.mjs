// @ts-check
/**
 * Games put on by a player's character: the town's schools choose who fights
 * for the budget, the cost leaves the sponsor's purse, a contest taken off
 * hands its part back, and where the crowd cannot decide the player does.
 * Every document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made> }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(win: Locator, id: string) => Promise<unknown>} tab
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(page: Page, uuid: string) => Promise<number>} coin
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, opens, stored, coin } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

test("a player sponsors games, pays for them, and spares the beaten", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const patron = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: 3 } });
  const purse = await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 500 } }, { parent: patron.uuid });
  const purseHolds = (/** @type {number} */ gp) => stored(judge, purse.uuid, "system.quantity").toBe(gp);
  const table = await ledger.create("RollTable", { name: `Reed crowd ${tag}`, formula: "1d1", replacement: true, results: [{ type: "text", description: "Muttering", range: [1, 1] }] });
  const ring = await ledger.create("Actor", { name: `Reed ring ${tag}`, type: "acks-extras.location", ownership: { default: 2 }, system: { market: { urbanFamilies: 50 }, games: { heading: "The ring", crowd: { tableUuid: table.uuid, map: [{ at: 1, verdict: "open" }] }, sponsoring: { open: true, perFamily: 2, plan: { who: patron.uuid } } } } });
  const fighters = [];
  for (const name of ["Flint", "Bramble"]) {
    const { uuid } = await ledger.create("Actor", { name: `${name} ${tag}`, type: "character", system: { details: { level: 0 } } });
    fighters.push({ id: `reed${name.toLowerCase()}`.padEnd(16, "0"), uuid });
  }
  const yard = await ledger.create("Actor", { name: `Reed yard ${tag}`, type: "acks-extras.location", ownership: { default: 2 }, system: { parentUuid: ring.uuid } });
  await ledger.create("Actor", { name: `Reed school ${tag}`, type: "acks-extras.faction", ownership: { default: 2 }, system: { kind: "school", seatUuid: yard.uuid, school: { fighters, terms: { worth: 100, rent: 50 } } } });

  const sheet = await openSheet(player, ring.uuid);
  await tab(sheet, "games");
  const theirs = await opens(sheet.locator('[data-action="openGames"]'));
  const plan = await opens(theirs.locator('[data-action="sponsorGames"]'));
  await plan.locator('input[name="budget"]').fill("120");
  await plan.locator('input[name="budget"]').blur();
  await stored(judge, ring.uuid, "system.games.sponsoring.plan.budget").toBe(120);
  await plan.locator('[data-action="schoolsChoose"]').click();
  await stored(judge, ring.uuid, "system.games.sponsoring.plan.matches").toHaveLength(1);
  await expect(plan.locator("[data-entrant]")).toHaveCount(2);
  await expect(plan.locator('input[name="rent"]')).toHaveCount(0);
  await plan.locator('[data-action="holdGames"]').click();
  await purseHolds(400);
  await stored(judge, ring.uuid, "system.games.card.0.sponsor").toBe(patron.uuid);
  await stored(judge, ring.uuid, "system.games.held.0.gp").toBe(100);

  const hall = await openSheet(judge, ring.uuid);
  await tab(hall, "games");
  const win = await opens(hall.locator('[data-action="openGames"]'));
  const ruling = await opens(win.locator('[data-action="decideBout"]'), "right");
  await ruling.locator('select[name="winner"]').selectOption("a");
  await ruling.getByRole("button", { name: label("ACKS-LIB.throwDialog.once") }).click();
  await win.locator('[data-action="askCrowd"]').click();
  await stored(judge, ring.uuid, "system.games.card.0.losers.0.verdict").toBe("open");
  await theirs.locator('[data-action="sponsorSays"][data-say="spared"]').click();
  await stored(judge, ring.uuid, "system.games.card.0.losers.0.verdict").toBe("spared");
});

test("a contest taken off the card hands its cost back", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const patron = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 10 } }, { parent: patron.uuid });
  const paid = { id: "reedpaid00000001", a: { name: "Reed" }, b: { name: "Sedge" }, sponsor: patron.uuid, cost: 30, paid: 30 };
  const place = await ledger.create("Actor", { name: `Reed pit ${tag}`, type: "acks-extras.location", system: { games: { heading: "The pit", card: [paid] } } });
  const sheet = await openSheet(judge, place.uuid);
  await tab(sheet, "games");
  const win = await opens(sheet.locator('[data-action="openGames"]'));
  await win.locator('[data-action="dropBout"]').click();
  await judge.getByRole("dialog").last().locator('button[data-action="yes"], button[data-action="ok"]').first().click();
  await stored(judge, place.uuid, "system.games.card").toHaveLength(0);
  // Whichever gold row it lands in: the system gives a new character one of its own.
  await expect.poll(() => coin(judge, patron.uuid)).toBe(4000);
});
