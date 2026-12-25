// @ts-check
/**
 * A gladiator school's whole job on the Judge's seat, through its own window:
 * the terms typed, a trainee taken and trained, a trainer hired, the fighter
 * rented out, sent to a place's games to the death and slain there, and the
 * months paid, with the keeper's purse and the fighter's record read after each.
 * Then the keeper's player runs it on the terms. Every document is the test's own.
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
 * @property {(page: Page, type: string) => Promise<{ uuid: string, name: string }[]>} actorRows
 */
const { expect, pickFrom, coin: copper } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, opens, card, stored, shut, tab, actorRows } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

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
/** Terms whose throws can only end one way: the training takes and a rented fighter wins, by the setup form's tabs. */
const PAGES = { fighters: { candidate: 20, kit: 10, months: 1, worth: 100, gradRoll: "1d1", gradFail: 0 }, costs: { upkeep: 2 }, contests: { rent: 50, prize: 10, deathTimes: 2, fateRoll: "1d1", slain: 0, lost: 0, slainDeath: 0 } };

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
 * A place's school, on this seat's screen.
 * @param {Page} page
 * @param {Made} place
 */
async function school(page, place) {
  const sheet = await openSheet(page, place.uuid);
  await tab(sheet, "games");
  return opens(sheet.locator('[data-action="openSchool"]'));
}

test("a Judge runs a school from the first trainee to the ring and the month's bill", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const keeper = await keeperOf(ledger, tag);
  const coin = (/** @type {number} */ gp) => expect.poll(() => coinOf(judge, keeper.uuid)).toBe(gp);
  const yard = await ledger.create("Actor", { name: `Reed yard ${tag}`, type: "acks-extras.location", system: { school: { keeper: keeper.uuid, paidTo: LONG_AGO } } });
  const ring = await ledger.create("Actor", { name: `Reed ring ${tag}`, type: "acks-extras.location", system: { games: { heading: "The ring" } } });
  const name = `Flint ${tag}`;
  try {
    const sheet = await openSheet(judge, yard.uuid);
    await tab(sheet, "games");
    const setup = await opens(sheet.locator('[data-action="setUpSchool"]'));
    for (const [page, terms] of Object.entries(PAGES)) {
      await tab(setup, page);
      for (const [key, value] of Object.entries(terms)) {
        await setup.locator(`input[name="terms.${key}"]`).fill(String(value));
        await setup.locator(`input[name="terms.${key}"]`).blur();
        await stored(judge, yard.uuid, `system.school.terms.${key}`).toBe(value);
      }
    }

    await shut(setup);

    const win = await school(judge, yard);
    const row = win.locator("[data-fighter]").first();
    const take = await opens(win.locator('[data-action="takeTrainee"]'));
    await expect(take.locator('input[name="gp"]')).toHaveValue("30");
    await take.locator('input[name="name"]').fill(name);
    await take.getByRole("button", { name: L("takeIn") }).click();
    await stored(judge, yard.uuid, "system.school.fighters.0.state").toBe("training");
    await coin(170);

    await row.locator('[data-action="finishTraining"]').click();
    await expect(await card(judge, L("passed"))).toBeVisible();
    await stored(judge, yard.uuid, "system.school.fighters.0.state").toBe("ready");

    await tab(win, "staff");
    const hire = await opens(win.locator('[data-action="addStaff"]'));
    await hire.locator('input[name="name"]').fill("Sedge");
    await hire.locator('input[name="wage"]').fill("5");
    await hire.getByRole("button", { name: L("keep") }).click();
    await expect(win.locator("[data-staff]")).toContainText("Sedge");
    await tab(win, "fighters");

    // The rent less the prize for the win.
    await row.locator('[data-action="rentOut"]').click();
    await expect(await card(judge, L("fate.won"))).toBeVisible();
    await coin(215);
    await expect(row).toContainText("1 : 0");

    const send = await opens(win.locator('[data-action="sendToGames"]'));
    await pickFrom(send.locator('select[name="ring"]'), { label: ring.name });
    await send.locator('input[name="foe"]').fill("Bramble");
    await send.locator('input[name="death"]').check();
    await expect(send.locator('input[name="rent"]')).toHaveValue("100");
    await send.getByRole("button", { name: L("send") }).click();
    await expect(row).toContainText(L("state.booked", { place: ring.name }));
    await expect(row.locator('[data-action="rentOut"]')).toHaveCount(0);

    const hall = await openSheet(judge, ring.uuid);
    await tab(hall, "games");
    const games = await opens(hall.locator('[data-action="openGames"]'));
    const ruling = await opens(games.locator('[data-action="decideBout"]'), "right");
    await ruling.locator('select[name="winner"]').selectOption("b");
    await ruling.getByRole("button", { name: label("ACKS-LIB.throwDialog.once") }).click();
    await stored(judge, yard.uuid, "system.school.fighters.0.state").toBe("dead");
    await coin(315);
    await expect(games).toContainText(label("ACKS-LOCATION.games.record", { won: 1, lost: 1 }));
    await expect(row).toContainText("1 : 1");
    await shut(games);
    await shut(hall);

    const bill = await opens(win.locator('[data-action="payMonth"]'), "right");
    for (const [part, gp] of [["upkeep", "10"], ["wages", "5"], ["healer", "0"]]) await bill.locator(`input[name="${part}"]`).fill(String(gp));
    await bill.getByRole("button", { name: L("pay"), exact: true }).click();
    await coin(300);
    await expect(win.locator('[data-action="payMonth"]')).toHaveCount(0);
    await tab(win, "money");
    await expect(win.locator('[data-action="openLedger"]')).toBeVisible();
  } finally {
    for (const { uuid, name: made } of await actorRows(judge, "character")) if (made === name) await ledger.track(uuid, "Actor");
  }
});

test("the keeper's player runs the school on its terms, and changes none of them", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const keeper = await keeperOf(ledger, tag);
  const fighter = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: OWNER } });
  const yard = await ledger.create("Actor", { name: `Reed yard ${tag}`, type: "acks-extras.location", ownership: { default: OBSERVER }, system: { school: { keeper: keeper.uuid, terms: { ...PAGES.fighters, ...PAGES.costs, ...PAGES.contests }, fighters: [{ id: "reedfighter00001", uuid: fighter.uuid, state: "ready", worth: 100 }] } } });
  const win = await school(player, yard);
  await expect(win.locator('[data-action="editFighter"], [data-action="editStaff"]')).toHaveCount(0);
  await win.locator('[data-action="rentOut"]').click();
  await expect.poll(() => coinOf(judge, keeper.uuid)).toBe(245);
  await stored(judge, yard.uuid, "system.school.fighters.0.fights").toHaveLength(1);
  await expect(win.locator("[data-fighter]")).toContainText("1 : 0");
});
