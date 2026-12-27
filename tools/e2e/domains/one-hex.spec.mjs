// @ts-check
/**
 * One character's first hex, from the coin in a purse to the sixth month, done
 * by the controls the Judge sees: the ruler picked, coin moved, land taken and
 * surveyed, followers settled, a stronghold raised and taken into use, six
 * months run from one page, and the bandits of a low morale beaten. No figure
 * of the book is typed here: each check compares what the world stored with
 * what it stored before. Every page of the window is then opened at the size
 * the window opens at, and a control that has to be scrolled to fails.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<{ uuid: string }>, track: (uuid: string, kind: string) => void }} Ledger */
/** @typedef {{ dialog: (page: Page, text: string) => Locator, card: (page: Page, text: string) => Promise<Locator>, openSheet: (page: Page, uuid: string) => Promise<Locator>, label: (key: string, data?: Record<string, unknown>) => string, wholeOf: (page: Page, uuid: string) => Promise<string>, shownPage: (win: Locator) => Locator, pagesHiding: (win: Locator) => Promise<string[]> }} Windows */
/** @typedef {{ treasuryGp: number, territory: { landValue: number | null, believed: number | null, revealed: boolean, families: number }[], structures: { costGp: number }[], months: { net?: number }[], morale: { current: number | null } }} Kept what the walk reads of a domain */

const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));
const { dialog, card, openSheet, label, wholeOf, shownPage, pagesHiding } = /** @type {Windows} */ (/** @type {unknown} */ (fixtures));
const { expect, fillSocket, live, blocked, tab, stored, advanceMonths, actorRows, coin, rig } = fixtures;

live(import.meta.url);

/** @type {(key: string, data?: Record<string, unknown>) => string} */
const D = (key, data) => label(`ACKS-DOMAINS.${key}`, data);
const MONTHS = 6;
/** Coin enough for any hex the rules price, in gp. */
const PURSE = 4_000_000;
/** Days no stronghold of one hex outlasts. */
const DAYS = "9999";
/** A ruler the families look up to: under one of no level they leave, and none is left to turn bandit. */
const RULER_LEVEL = 9;
/** A morale low enough that families turn bandit. */
const LOW = "-4";

/** @type {(page: Page, uuid: string) => Promise<Kept>} */
const kept = async (page, uuid) => {
  /** @type {unknown} */
  const whole = JSON.parse(await wholeOf(page, uuid));
  const { system, items } = /** @type {{ system: Kept, items: { system: Kept["structures"][number] }[] }} */ (whole);
  return { ...system, structures: items.map((item) => item.system) };
};

/** @type {(sheet: Locator, name: string) => Locator} The row of This month's list that waits for `name`. */
const need = (sheet, name) => sheet.locator(`[data-need="${name}"]`);

/** @type {(sheet: Locator, action: string) => Locator} The press a page shows. */
const press = (sheet, action) => shownPage(sheet).locator(`[data-action="${action}"]`);

/** @type {(board: Locator, name: string) => Promise<void>} Press the board's button that says `name`. */
const answer = (board, name) => board.getByRole("button", { name, exact: true }).click();

test("one character takes a hex, builds on it and rules it for six months @corpus", { annotation: { type: "replaces", description: "none: new surface" } }, async ({ judge, ledger }) => {
  const marcus = await ledger.create("Actor", { name: "Marcus", type: "character", system: { details: { level: RULER_LEVEL } } });
  await ledger.create("Item", { name: "Gold", type: "money", system: { coppervalue: 100, quantity: PURSE } }, { parent: marcus.uuid });
  const { uuid } = await ledger.create("Actor", { name: "Barony of Reed", type: "acks-extras.domain" });
  /** @returns {Promise<string[]>} The place made for the stronghold. */
  const places = async () => {
    /** @type {unknown} */
    const rows = await actorRows(judge, "acks-extras.location");
    return /** @type {{ uuid: string, name: string, pack: string | null }[]} */ (rows).filter((r) => r.pack === null && r.name.startsWith("Barony of Reed")).map((r) => r.uuid);
  };
  const sheet = await openSheet(judge, uuid);
  try {
    await test.step("an empty domain says what it lacks, and hides nothing", async () => {
      await expect(need(sheet, "land")).toContainText(D("needs.land.none"));
      expect(await pagesHiding(sheet)).toEqual([]);
    });

    await test.step("the ruler is picked and coin goes into the treasury", async () => {
      await tab(sheet, "overview");
      await fillSocket(sheet.locator('[data-bucket="ruler"]'), marcus.uuid);
      await stored(judge, uuid, "system.rulerUuid").toBe(marcus.uuid);
      const purse = await coin(judge, marcus.uuid);
      await sheet.locator('[data-action="treasuryMove"]').click();
      const board = dialog(judge, D("needs.coin.gp"));
      await board.locator('[name="gp"]').fill(String(PURSE / 2));
      await answer(board, D("needs.coin.once"));
      await stored(judge, uuid, "system.treasuryGp").toBe(PURSE / 2);
      expect(purse - (await coin(judge, marcus.uuid))).toBe((PURSE / 2) * 100);
    });

    await test.step("the land is bought, and its worth is the Judge's", async () => {
      await tab(sheet, "hexes");
      await press(sheet, "landTake").click();
      const board = dialog(judge, D("claim.board.how"));
      await board.locator('[name="how"]').selectOption("bought");
      const price = Number(await board.locator('[name="cost"]').inputValue());
      if (price === 0) {
        await judge.keyboard.press("Escape");
        blocked("needs import: the price of land in the domain rules");
      }
      await board.locator('[name="hexes"]').fill("2");
      await expect(board.locator('[name="cost"]')).toHaveValue(String(price * 2));
      await board.locator('[name="hexes"]').fill("1");
      await board.locator('[name="terrain"]').selectOption("grassland");
      await board.locator('[name="payer"]').selectOption("treasury");
      await answer(board, D("claim.once"));
      await stored(judge, uuid, "system.treasuryGp").toBe(PURSE / 2 - price);
      const { territory: [hex] } = await kept(judge, uuid);
      expect(hex?.landValue).toBeGreaterThan(0);
      expect(hex?.believed).toBeNull();
      await expect(await card(judge, D("claim.card.taken"))).toContainText(D("claim.card.secret"));
    });

    await test.step("a survey that succeeds tells the ruler the truth", async () => {
      await rig(judge, 0);
      await press(sheet, "landSurvey").click();
      const { territory: [hex] } = await kept(judge, uuid);
      await stored(judge, uuid, "system.territory.0.believed").toBe(hex?.landValue);
      await rig(judge, 0.5);
    });

    await test.step("a stronghold is raised, paid for and taken into use", async () => {
      await tab(sheet, "month");
      await expect(need(sheet, "stronghold")).toBeVisible();
      await need(sheet, "stronghold").locator('[data-action="goTab"]').click();
      await press(sheet, "buildStronghold").click();
      await answer(dialog(judge, D("build.board.cost")), D("build.board.once"));
      await tab(sheet, "month");
      const project = need(sheet, "project");
      await expect(project).toBeVisible();
      await expect(need(sheet, "stronghold")).toHaveCount(0);
      const { treasuryGp: before } = await kept(judge, uuid);
      await project.locator('[data-action="buildWork"]').click();
      const board = dialog(judge, D("site.board.days"));
      await board.locator('[name="days"]').fill(DAYS);
      await answer(board, D("site.work"));
      await expect(await card(judge, D("site.card.work"))).toBeVisible();
      await project.locator('[data-action="buildEnter"]').click();
      await stored(judge, uuid, "items.length").toBe(1);
      await expect(project).toHaveCount(0);
      await expect(need(sheet, "stronghold")).toHaveCount(0);
      const { treasuryGp: after, structures } = await kept(judge, uuid);
      expect(after).toBeLessThan(before);
      expect(structures[0]?.costGp).toBeGreaterThan(0);
    });

    await test.step("followers bring families", async () => {
      await tab(sheet, "people");
      await press(sheet, "landFollowers").click();
      await stored(judge, uuid, "system.territory.0.families").toBeGreaterThan(0);
    });

    await test.step("six months are run from one page", async () => {
      for (let month = 1; month <= MONTHS; month++) {
        await advanceMonths(judge, 1);
        await tab(sheet, "month");
        await sheet.locator('[name="system.month.administered"]').check();
        await press(sheet, "runMonth").click();
        await stored(judge, uuid, "system.months.length").toBe(month);
        await expect(sheet.locator('[name="system.month.administered"]')).not.toBeChecked();
      }
      await expect(await card(judge, D("month.card.title", { name: "Barony of Reed" }))).toBeVisible();
      const { territory: [hex] } = await kept(judge, uuid);
      expect(hex?.revealed).toBe(true);
    });

    await test.step("a low morale makes bandits, and beating them sends the rest home", async () => {
      await tab(sheet, "morale");
      const at = sheet.locator('[name="system.morale.current"]');
      await at.fill(LOW);
      await at.press("Tab");
      await stored(judge, uuid, "system.morale.current").toBe(Number(LOW));
      await tab(sheet, "month");
      await expect(need(sheet, "bandits")).toBeVisible();
      await tab(sheet, "revenue");
      await expect(shownPage(sheet).getByText(D("month.figure.bandits"), { exact: true })).toBeVisible();
      await tab(sheet, "month");
      const { territory: before } = await kept(judge, uuid);
      await need(sheet, "bandits").locator('[data-action="banditsBeaten"]').click();
      const board = dialog(judge, D("needs.beaten.killed"));
      await board.locator('[name="killed"]').fill("1");
      await answer(board, D("needs.beaten.once"));
      await stored(judge, uuid, "system.territory.0.families").toBe((before[0]?.families ?? 0) - 1);
      await stored(judge, uuid, "system.morale.current").toBeGreaterThan(Number(LOW));
    });

    await test.step("a domain that has lived hides nothing either", async () => {
      expect(await pagesHiding(sheet)).toEqual([]);
    });
  } finally {
    for (const made of await places()) ledger.track(made, "Actor");
  }
});
