// @ts-check
/**
 * The setting **Use errata**, off and then on: a young creature's Hit Dice, the bonus of a trainer who knows its kind
 * and a building's goods each follow the printed page with the setting off, follow the erratum and say so with it
 * on, and lose the mark once a hand types the figure. The figures compared are the ones the world worked out, so
 * none is written here.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string }} Made */
/** @typedef {{ uuid: string, name: string, pack: string | null }} Row */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown }} Ledger */
/** @typedef {{ judge: Page, player: Page, ledger: Ledger }} Seats */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(page: Page, uuid: string) => Promise<Locator>} openSheet
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(field: Locator, want: string) => Promise<unknown>} pickFrom
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, uuid: string) => Promise<string>} wholeOf
 * @property {(page: Page, type: string, fields?: string[]) => Promise<Row[]>} actorRows
 * @property {(page: Page, type: string) => Promise<Row[]>} indexRows
 * @property {(why: string) => never} blocked
 */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, openSheet, tab, shut, pickFrom, card, putSetting, wholeOf, actorRows, indexRows, blocked } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const ERRATA = "useErrata";
const HIT_DICE = "5";
const TYPED = "4";
const mark = () => label("ACKS-LIB.errata.mark");

/** @type {(page: Page, uuid: string) => Promise<Record<string, unknown>>} A document as plain data, free of its id. */
async function plain(page, uuid) {
  /** @type {unknown} */
  const parsed = JSON.parse(await wholeOf(page, uuid));
  const { _id, folder, ownership, ...data } = /** @type {Record<string, unknown>} */ (parsed);
  return data;
}

/** @type {(page: Page, actor: Made) => Promise<Locator>} The Full Monster sheet. */
async function full(page, actor) {
  const small = await openSheet(page, actor.uuid);
  await small.locator('[data-action="fcOpenFull"]').last().click();
  const win = page.locator(`[id*="${actor.id}"]`).filter({ has: page.locator('[data-action="tab"][data-tab="ecology"]') });
  await expect(win).toBeVisible();
  return win;
}

/** @type {(field: Locator, value: string) => Promise<void>} Type into a field and leave it. */
async function type(field, value) {
  await field.fill(value);
  await field.blur();
}

test("a young creature's Hit Dice and a trainer's bonus follow the errata only while the setting is on @corpus", { annotation: { type: "replaces", description: "hand: errata, steps 1 to 5, 2 and 3" } }, async ({ judge, ledger }) => {
  test.setTimeout(240_000);
  const rows = await indexRows(judge, "ability");
  const trade = rows.find(({ name }) => name === "Animal Training");
  if (!trade || (await actorRows(judge, "monster")).every(({ pack }) => pack === null)) blocked("needs import: the Monstrous Manual's rules and the Revised Rulebook's proficiencies");
  const tag = tagOf();
  const trainer = await ledger.create("Actor", { name: `Errata trainer ${tag}`, type: "character" });
  await ledger.create("Item", await plain(judge, trade?.uuid ?? ""), { parent: trainer.uuid });
  const was = await putSetting(judge, "acks-extras", ERRATA, false);
  /** @type {Record<string, string>} */
  const dice = {};
  /** @type {Record<string, string>} */
  const bonus = {};
  try {
    for (const on of [false, true]) {
      await putSetting(judge, "acks-extras", ERRATA, on);
      const beast = await ledger.create("Actor", { name: `Errata cub ${String(on)} ${tag}`, type: "monster" });
      const win = await full(judge, beast);
      const [count, plus] = [win.locator('[name$=".hd.count"]'), win.locator('[name$=".hd.bonus"]')];
      await tab(win, "rating");
      await type(count, HIT_DICE);
      await tab(win, "attributes");
      await win.locator('select[name$=".age"]').selectOption("baby");
      await tab(win, "rating");
      await win.locator('[data-action="workOutFigures"]').click();
      await expect(await card(judge, label("ACKS-MONSTERS.growth.card"))).toBeVisible();
      await expect(count).not.toHaveValue(HIT_DICE);
      dice[String(on)] = `${await count.inputValue()}+${await plus.inputValue()}`;
      const marks = win.getByText(mark(), { exact: true });
      const told = (await card(judge, label("ACKS-MONSTERS.growth.card"))).getByText(mark(), { exact: true });
      if (on) {
        await expect(marks.first(), "the sheet says the figure is an erratum's").toBeVisible();
        await expect(told.first(), "the card says so too").toBeVisible();
        await win.screenshot({ path: test.info().outputPath("errata-mark.png") });
      } else {
        await expect(marks).toHaveCount(0);
        await expect(told).toHaveCount(0);
      }

      // A figure typed by hand stands, and no erratum is claimed for it.
      await type(count, TYPED);
      await expect(marks).toHaveCount(0);
      await win.locator('[data-action="workOutFigures"]').click();
      await expect(count).toHaveValue(TYPED);
      await expect(marks).toHaveCount(0);

      // The trainer's bonus for knowing its kind, on the board a right click opens and on the card.
      await tab(win, "training");
      await pickFrom(win.locator('select[name$=".trainer"]'), trainer.uuid);
      await win.locator('select[name$=".kind"]').last().selectOption({ label: label("ACKS-MONSTERS.taming.kind.domestic") });
      await tab(win, "trainable");
      await win.locator('input[type="checkbox"][name$=".tame"]').check();
      await tab(win, "training");
      const hand = win.locator('[data-action="takeInHand"]');
      await hand.click({ button: "right" });
      const board = judge.locator("dialog[open]");
      const field = board.locator('[name="trained"]');
      await expect(field).toBeVisible();
      bonus[String(on)] = (await field.inputValue()) || ((await field.getAttribute("placeholder")) ?? "");
      await expect(board.getByText(mark(), { exact: true })).toHaveCount(on ? 1 : 0);
      await field.fill(TYPED);
      await board.locator('button[data-action="once"]').click();
      await expect(board).toHaveCount(0);
      const met = await card(judge, label("ACKS-MONSTERS.taming.field.trained"));
      await expect(met).toContainText(`+${TYPED}`);
      await expect(met.getByText(mark(), { exact: true }), "a typed bonus is no erratum's").toHaveCount(0);
      await hand.click();
      await expect((await card(judge, label("ACKS-MONSTERS.taming.field.trained"))).getByText(mark(), { exact: true })).toHaveCount(on ? 1 : 0);
      await shut(win);
    }
    expect(dice["true"], "the two readings of the Hit Dice differ").not.toBe(dice["false"]);
    expect(bonus["true"], "the two pages' bonuses differ").not.toBe(bonus["false"]);
  } finally {
    await putSetting(judge, "acks-extras", ERRATA, was);
  }
});

test("a building's goods come from its wages or, by the errata, from its coin", { annotation: { type: "replaces", description: "hand: errata, step 4" } }, async ({ judge, ledger }) => {
  const [WAGES, COIN, TIMES] = [7, 50, 3];
  const place = await ledger.create("Actor", { name: `Errata street ${tagOf()}`, type: "acks-extras.location", system: { market: { marketClassOverride: 4 } } });
  const was = await putSetting(judge, "acks-extras", ERRATA, false);
  try {
    for (const on of [false, true]) {
      await putSetting(judge, "acks-extras", ERRATA, on);
      const sheet = await openSheet(judge, place.uuid);
      await tab(sheet, "buildings");
      await sheet.locator('[data-action="buildingAdd"]').click();
      const row = sheet.locator("[data-building-id]").last();
      const field = (/** @type {string} */ name) => row.locator(`[data-building-field="${name}"]`);
      if ((await field("worth").count()) === 0) await field("type").selectOption("shop");
      await type(field("wages"), String(WAGES));
      await type(field("coin"), String(COIN));
      await type(field("times"), String(TIMES));
      await expect(field("worth")).toHaveAttribute("placeholder", String((on ? COIN : WAGES) * TIMES));
      await expect(row.getByText(mark(), { exact: true })).toHaveCount(on ? 1 : 0);
      await type(field("worth"), "1");
      await expect(row.getByText(mark(), { exact: true })).toHaveCount(0);
      await shut(sheet);
    }
  } finally {
    await putSetting(judge, "acks-extras", ERRATA, was);
  }
});
