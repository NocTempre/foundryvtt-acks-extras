// @ts-check
/**
 * A gladiator school's whole job on the Judge's seat, through its own window:
 * the terms typed, a trainee taken and trained, a trainer hired, the fighter
 * rented out, sent to a place's games to the death and slain there, and the
 * months paid, with the keeper's purse and the fighter's record read after each.
 * Then the keeper's player runs it on the terms, another player sees none of it,
 * and a school kept on a place moves into a faction once. Every document is the test's own.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(win: Locator, id: string) => Promise<unknown>} tab
 * @property {(page: Page) => Promise<void>} rejoin
 * @property {(page: Page, type: string) => Promise<{ uuid: string, name: string }[]>} actorRows
 */
const { expect, pickFrom, coin: copper } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, opens, card, stored, shut, tab, actorRows, rejoin } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const OWNER = 3;
const OBSERVER = 2;
/** @type {(page: Page, uuid: string) => Promise<number>} What the coin on an actor is worth in gold, in whatever coin it was paid. */
const coinOf = async (page, uuid) => await copper(page, uuid) / 100;
const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
/** Long before the world's first day, so that months are owed whatever the world's date. */
const LONG_AGO = -20_000_000;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const L = (key, data) => label(`ACKS-LOCATION.school.${key}`, data);
/** Terms whose throws can only end one way: the training takes and a rented fighter wins. */
const TERMS = { candidate: 20, kit: 10, months: 1, worth: 100, gradRoll: "1d1", gradFail: 0, upkeep: 2, rent: 50, prize: 10, deathTimes: 2, fateRoll: "1d1", slain: 0, lost: 0, slainDeath: 0 };

/**
 * A keeper with two hundred gold pieces.
 * @param {Ledger} ledger
 * @param {string} tag
 */
async function keeperOf(ledger, tag) {
  const keeper = await ledger.create("Actor", { name: `Reed ${tag}`, type: "character", ownership: { default: OWNER } });
  await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 200 } }, { parent: keeper.uuid });
  return keeper;
}

/**
 * A school seated at a place of its own.
 * @param {Ledger} ledger
 * @param {string} tag
 * @param {object} system
 */
async function houseOf(ledger, tag, system) {
  const yard = await ledger.create("Actor", { name: `Reed yard ${tag}`, type: "acks-extras.location", ownership: { default: OBSERVER } });
  return ledger.create("Actor", { name: `Reed school ${tag}`, type: "acks-extras.faction", ownership: { default: OBSERVER }, system: { kind: "school", seatUuid: yard.uuid, ...system } });
}

test("a Judge runs a school from the first trainee to the ring and the month's bill", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const keeper = await keeperOf(ledger, tag);
  const coin = (/** @type {number} */ gp) => expect.poll(() => coinOf(judge, keeper.uuid)).toBe(gp);
  const house = await houseOf(ledger, tag, { leaderUuid: keeper.uuid, paidTo: LONG_AGO });
  const ring = await ledger.create("Actor", { name: `Reed ring ${tag}`, type: "acks-extras.location", system: { games: { heading: "The ring" } } });
  const name = `Flint ${tag}`;
  try {
    const win = await openSheet(judge, house.uuid);
    await tab(win, "terms");
    for (const [key, value] of Object.entries(TERMS)) {
      const field = win.locator(`input[name="system.school.terms.${key}"]`);
      await field.fill(String(value));
      await field.blur();
      await stored(judge, house.uuid, `system.school.terms.${key}`).toBe(value);
    }

    await tab(win, "yard");
    const row = win.locator("[data-fighter]");
    const stands = (/** @type {string} */ zone) => expect(win.locator(`[data-zone="${zone}"]`)).toContainText(name);
    const take = await opens(win.getByRole("button", { name: L("takeTrainee") }));
    await expect(take.locator('input[name="gp"]')).toHaveValue("30");
    await take.locator('input[name="name"]').fill(name);
    await take.getByRole("button", { name: L("takeIn") }).click();
    await stored(judge, house.uuid, "system.school.fighters.0.state").toBe("training");
    await coin(170);
    await stands("training");

    await row.locator('[data-action="finishTraining"]').click();
    await expect(await card(judge, L("passed"))).toBeVisible();
    await stored(judge, house.uuid, "system.school.fighters.0.state").toBe("ready");
    await stands("ready");

    await tab(win, "staff");
    const hire = await opens(win.locator('[data-action="addStaff"]'));
    await hire.locator('input[name="name"]').fill("Sedge");
    await hire.locator('input[name="wage"]').fill("5");
    await hire.getByRole("button", { name: L("keep") }).click();
    await expect(win.locator('[data-role="trainer"]')).toContainText("Sedge");
    await tab(win, "yard");

    // The rent less the prize for the win.
    await row.locator('[data-action="rentOut"]').click();
    await expect(await card(judge, L("fate.won"))).toBeVisible();
    await coin(215);
    await expect(row).toContainText(L("record", { won: 1, lost: 0 }));

    const send = await opens(win.locator('[data-action="sendToGames"]'));
    await pickFrom(send.locator('select[name="ring"]'), { label: ring.name });
    await send.locator('input[name="foe"]').fill("Bramble");
    await send.locator('input[name="death"]').check();
    await expect(send.locator('input[name="rent"]')).toHaveValue("100");
    await send.getByRole("button", { name: L("send") }).click();
    await stands("games");
    await expect(row.locator('[data-action="rentOut"]')).toHaveClass(/is-locked/u);

    const hall = await openSheet(judge, ring.uuid);
    await tab(hall, "games");
    const games = await opens(hall.locator('[data-action="openGames"]'));
    const ruling = await opens(games.locator('[data-action="decideBout"]'), "right");
    await ruling.locator('select[name="winner"]').selectOption("b");
    await ruling.getByRole("button", { name: label("ACKS-LIB.throwDialog.once") }).click();
    await stored(judge, house.uuid, "system.school.fighters.0.state").toBe("dead");
    await coin(315);
    await expect(games).toContainText(label("ACKS-LOCATION.games.record", { won: 1, lost: 1 }));
    await expect(row).toContainText(L("record", { won: 1, lost: 1 }));
    await shut(games);
    await shut(hall);
    await stands("gone");

    await tab(win, "money");
    const bill = await opens(win.locator('[data-action="payMonth"]'), "right");
    for (const [part, gp] of [["upkeep", "10"], ["wages", "5"], ["healer", "0"]]) await bill.locator(`input[name="${part}"]`).fill(String(gp));
    await bill.getByRole("button", { name: L("pay"), exact: true }).click();
    await coin(300);
    await expect(win.locator('[data-action="payMonth"]')).toHaveClass(/is-locked/u);
    // The page lists the bill; rows go to the ledger's journal only once there are more than the page holds.
    for (const [what, gp] of [["upkeep", "10"], ["wages", "5"]]) await expect(win.locator("[data-money]").filter({ hasText: label(`ACKS-FACTIONS.money.what.${what}`) })).toContainText(`−${gp}`);
  } finally {
    for (const { uuid, name: made } of await actorRows(judge, "character")) if (made === name) await ledger.track(uuid, "Actor");
  }
});

test("the keeper's player runs the school on its terms, and changes none of them", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const keeper = await keeperOf(ledger, tag);
  const fighter = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: OWNER } });
  const house = await houseOf(ledger, tag, { leaderUuid: keeper.uuid, school: { terms: TERMS, fighters: [{ id: "reedfighter00001", uuid: fighter.uuid, state: "ready", worth: 100 }] } });
  const win = await openSheet(player, house.uuid);
  await expect(win.locator('[data-tab="terms"]')).toHaveCount(0);
  await tab(win, "yard");
  await expect(win.locator('[data-action="editFighter"], [data-action="editStaff"]')).toHaveCount(0);
  await win.locator('[data-action="rentOut"]').click();
  await expect.poll(() => coinOf(judge, keeper.uuid)).toBe(245);
  await stored(judge, house.uuid, "system.school.fighters.0.fights").toHaveLength(1);
  await expect(win.locator("[data-fighter]")).toContainText(L("record", { won: 1, lost: 0 }));
});

test("a fighter dead by their own sheet stands among the gone, and cannot be rented", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const fighter = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  await ledger.create("ActiveEffect", { name: "Dead", statuses: ["dead"] }, { parent: fighter.uuid });
  const house = await houseOf(ledger, tag, { school: { terms: TERMS, fighters: [{ id: "reedfighter00001", uuid: fighter.uuid, state: "ready" }] } });
  const win = await openSheet(judge, house.uuid);
  await tab(win, "yard");
  await expect(win.locator('[data-zone="gone"]')).toContainText(fighter.name);
  await expect(win.locator('[data-action="rentOut"]')).toHaveClass(/is-locked/u);
});

test("a player who holds no keeper sees no page of the school", NEW, async ({ player, ledger }) => {
  const tag = tagOf();
  const keeper = await ledger.create("Actor", { name: `Reed ${tag}`, type: "character" });
  const house = await houseOf(ledger, tag, { leaderUuid: keeper.uuid, school: { terms: TERMS, fighters: [{ id: "reedfighter00001", name: "Hidden", state: "ready" }] } });
  const win = await openSheet(player, house.uuid);
  await expect(win.locator('[data-tab="yard"], [data-tab="staff"], [data-tab="money"], [data-tab="terms"]')).toHaveCount(0);
  await expect(win).not.toContainText("Hidden");
});

test("a school kept on a place becomes a faction seated there, once", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const keeper = await keeperOf(ledger, tag);
  const yard = await ledger.create("Actor", { name: `Old yard ${tag}`, type: "acks-extras.location", system: { school: { keeper: keeper.uuid, terms: { worth: 77 }, fighters: [{ id: "reedfighter00001", name: "Flint", state: "ready" }] } } });
  const seated = async () => (await actorRows(judge, "acks-extras.faction")).filter(({ name }) => name === yard.name).map(({ uuid }) => uuid);
  try {
    for (const _again of [1, 2]) {
      await judge.reload();
      await rejoin(judge);
      await expect.poll(async () => (await seated()).length).toBe(1);
      const [house = ""] = await seated();
      await stored(judge, house, "system.seatUuid").toBe(yard.uuid);
      await stored(judge, house, "system.leaderUuid").toBe(keeper.uuid);
      await stored(judge, house, "system.school.terms.worth").toBe(77);
      await stored(judge, house, "system.school.fighters").toHaveLength(1);
      await stored(judge, yard.uuid, "system.school.fighters").toHaveLength(0);
    }
  } finally {
    for (const uuid of await seated()) await ledger.track(uuid, "Actor");
  }
});
