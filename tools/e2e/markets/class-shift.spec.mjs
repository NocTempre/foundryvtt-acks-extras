// @ts-check
/**
 * A market's class moved for a time: a row typed on the place's Market page
 * moves it and ends by the clock, and a vagary that disrupts trade offers the
 * same on its card. Beside it, the month of an investment, whose form opens
 * filled in from what the dice came to. owner-asked: "Why are there any of
 * these left?" (the checks by hand, 2026-12-25).
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ actor: Made, row: Made | null, uuid: string }} Person */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void>, toEqual: (want: unknown) => Promise<void>, toHaveLength: (want: number) => Promise<void>, toMatchObject: (want: object) => Promise<void>, toBeGreaterThan: (want: number) => Promise<void>, toBeLessThan: (want: number) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, uniform: number) => Promise<void>} rig
 * @property {(page: Page) => Promise<void>} advanceDay
 * @property {(page: Page, n: number) => Promise<void>} advanceMonths
 * @property {(page: Page, uuid: string, at: string) => Asked} stored
 * @property {(ledger: Ledger, name: string, said?: { gp?: number | null, owners?: Record<string, number> }) => Promise<Person>} person
 * @property {(page: Page, text: string) => Promise<number>} cardsHolding
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(why: string) => never} blocked
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, opens, rig, advanceDay, advanceMonths, stored, person, cardsHolding, sidebarTab, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "class shifts and investment fortunes, their checks by hand" } };
const LOCATION = "acks-extras.location";
const SHIFTS = "system.market.classShifts";

test("a class shift moves the market while it runs and ends by the clock", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [CLASS, STEPS, MONTHS] = [3, 1, 1];
  const { uuid } = await ledger.create("Actor", { name: `Reed harbor ${tag}`, type: LOCATION, system: { market: { marketClassOverride: CLASS } } });
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "gmMarket");
  /** The hiring page's class, whose tip says when something moves it. */
  const moved = sheet.locator(`[data-tooltip*="${label("ACKS-LOCATION.classShift.moved")}"]`);
  await expect(moved).toHaveCount(0);
  await sheet.getByRole("button", { name: label("ACKS-LOCATION.classShift.add") }).click();
  await stored(judge, uuid, `${SHIFTS}.length`).toBe(1);
  for (const [name, value] of /** @type {[string, number][]} */ ([["months", MONTHS], ["steps", STEPS]])) {
    const field = sheet.locator(`input[name="${SHIFTS}.0.${name}"]`);
    await field.fill(String(value));
    await field.press("Tab");
    await stored(judge, uuid, `${SHIFTS}.0.${name}`).toBe(value);
  }
  await expect(moved, "the place says its class is moved").toHaveCount(1);
  await stored(judge, uuid, "system.market.marketClassOverride").toBe(CLASS);

  // A day in, it still runs. Its month counts from the day it was added, so it ends during the next calendar month: the end takes the row and says so.
  await advanceDay(judge);
  await stored(judge, uuid, `${SHIFTS}.length`).toBe(1);
  await advanceMonths(judge, MONTHS + 1);
  await stored(judge, uuid, `${SHIFTS}.length`).toBe(0);
  await expect(moved).toHaveCount(0);

  // A row can be taken off by hand before its time.
  await sheet.getByRole("button", { name: label("ACKS-LOCATION.classShift.add") }).click();
  await stored(judge, uuid, `${SHIFTS}.length`).toBe(1);
  await sheet.getByRole("button", { name: label("ACKS-LOCATION.classShift.remove") }).click();
  await stored(judge, uuid, `${SHIFTS}.length`).toBe(0);
});

test("a month of an investment opens filled in from its throw, and what is typed over it is what is paid @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const holder = await person(ledger, `Marcus ${tag}`, { gp: 1000 });
  const WORTH = 1000;
  const held = (/** @type {string} */ id) => ({ id, actorUuid: holder.uuid, name: `Reed kiln ${id.slice(-1)}`, kind: "business", risk: 2, worthCp: WORTH * 100, ratePct: 1, madeTime: 0, nextDueTime: 9e12, waiting: 1 });
  const { uuid } = await ledger.create("Actor", { name: `Reed harbor ${tag}`, type: LOCATION, system: { market: { marketClassOverride: 3, goods: { investments: [held("reedinvestment01"), held("reedinvestment02")] } } } });
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "ventures");
  await sheet.locator('[data-venture-view="holdings"]').click();
  const settle = sheet.locator('[data-holdings-desk] [data-holding="fortune"]');
  await expect(settle).toHaveCount(2);

  // Two throws, at the two ends of the dice: the form is filled in for each, and not alike.
  const filled = [];
  for (const [at, uniform] of [0, 0.999].entries()) {
    await rig(judge, uniform);
    const form = await opens(settle.first());
    const note = form.locator('[name="note"]');
    if (await note.inputValue() === "") blocked("needs import: the fortunes of an investment");
    filled.push(JSON.stringify(await Promise.all(["note", "returnPct", "worthPct", "factorPct", "factorMonths", "idleMonths"].map((name) => form.locator(`[name="${name}"]`).inputValue()))));
    await form.locator('[name="note"]').fill(`Kiln fire ${at}`);
    await form.locator('[name="returnPct"]').fill("0");
    await form.locator('[name="worthPct"]').fill("-10");
    await form.locator('[data-action="ok"], button[type="submit"]').last().click();
    await expect(settle).toHaveCount(1 - at);
  }
  expect(filled[0]).not.toBe(filled[1]);
  for (const at of [0, 1]) {
    await stored(judge, uuid, `system.market.goods.investments.${at}.waiting`).toBe(0);
    await stored(judge, uuid, `system.market.goods.investments.${at}.worthCp`).toBe(WORTH * 90);
  }
});

test("a vagary that disrupts trade offers to move the town's class on its card, and a right click opens the figures @corpus", NEW, async ({ judge, ledger }) => {
  test.slow();
  const tag = tagOf();
  const ruler = await ledger.create("Actor", { name: `Marcus ${tag}`, type: "character" });
  const town = await ledger.create("Actor", { name: `Reed harbor ${tag}`, type: LOCATION, system: { market: { marketClassOverride: 3 } } });
  const domain = await ledger.create("Actor", { name: `Barony of Reed ${tag}`, type: "acks-extras.domain", system: { rulerUuid: ruler.uuid, territory: [{ families: 400 }], holdings: [{ id: "reedholding00001", uuid: town.uuid, role: "other" }] } });
  const sheet = await openSheet(judge, domain.uuid);
  await tab(sheet, "realmMonth");
  await sheet.locator('[data-action="realmRecruiting"]').first().click();
  const press = sheet.locator('[data-action="realmVagaries"][data-uuid]').first();
  const list = await opens(press, "right");
  const ids = (await Promise.all((await list.locator('select[name="entry"] option').all()).map((one) => one.getAttribute("value")))).filter(Boolean);
  await shut(list);
  if (ids.length === 0) blocked("needs import: the vagaries of the Judges Journal");
  const button = judge.locator(`button[data-market="${town.uuid}"]`);
  for (const id of ids) {
    const before = await cardsHolding(judge, "");
    const board = await opens(press, "right");
    await board.locator('select[name="entry"]').selectOption(id);
    await board.locator('[data-action="once"]').click();
    await expect.poll(() => cardsHolding(judge, "")).toBeGreaterThan(before);
    if (await button.count()) break;
  }
  await sidebarTab(judge, "chat");
  await expect(button.last(), "one vagary of the book disrupts trade").toBeVisible();
  const said = Number(await button.last().getAttribute("data-steps"));
  const figures = await opens(button.last(), "right");
  await expect(figures.locator('input[name="steps"]')).toHaveValue(String(said));
  await figures.locator('input[name="steps"]').fill("-2");
  await figures.locator('[data-action="once"]').click();
  await stored(judge, town.uuid, `${SHIFTS}.length`).toBe(1);
  await stored(judge, town.uuid, `${SHIFTS}.0.steps`).toBe(-2);
});

test("a market given another class rolls its hirelings and its magic items again @corpus", { annotation: { type: "replaces", description: "hirelings and magic items of a market's new class, their checks by hand" } }, async ({ judge, ledger }) => {
  test.slow();
  const [ROLLS, STOCK] = ["system.market.marketRolls", "system.market.goods.magicStock"];
  const { uuid } = await ledger.create("Actor", { name: `Reed harbor ${tagOf()}`, type: LOCATION, system: { market: { marketClassOverride: 3 } } });
  const sheet = await openSheet(judge, uuid);
  await tab(sheet, "recruitment");
  await sheet.getByRole("button", { name: label("ACKS-LOCATION.place.catchUp") }).click();
  await stored(judge, uuid, `${ROLLS}.0.marketClass`).toBe(3);

  await tab(sheet, "gmSettings");
  const mode = sheet.getByLabel(label("ACKS-MARKETS.magicStock.modeLabel"));
  if (await mode.count() === 0) blocked("needs import: the magic items a market offers a month");
  await mode.selectOption("keep");
  await stored(judge, uuid, `${STOCK}.mode`).toBe("keep");
  await tab(sheet, "trade");
  await stored(judge, uuid, `${STOCK}.marketClass`).toBe(3);

  await tab(sheet, "gmMarket");
  await sheet.locator('select[name="system.market.marketClassOverride"]').selectOption("2");
  await stored(judge, uuid, `${ROLLS}.0.marketClass`).toBe(2);
  await tab(sheet, "trade");
  await stored(judge, uuid, `${STOCK}.marketClass`).toBe(2);
});
