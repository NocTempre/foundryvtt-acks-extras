// @ts-check
/**
 * The Style window: a color picked is seen on that seat alone until it is
 * saved, a shipped style is never written over, the style in use is changed in
 * its socket, and a style with every value typed in by hand draws as the
 * shipped one it copies. The style the world stood on is put back.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ create: (kind: string, data: object) => Promise<{ id: string, uuid: string, name: string }>, track: (uuid: string, kind: string) => void }} Ledger */
const { expect } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<{ judge: Page, player: Page, ledger: Ledger }, object> }} */ (/** @type {unknown} */ (fixtures));
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(key: string) => string} label
 * @property {(control: Locator) => Promise<Locator>} opens
 * @property {(page: Page) => Promise<Locator>} settingsMenus
 * @property {(win: Locator, id: string) => Promise<void>} tab
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 */
const { live, tagOf, label, opens, settingsMenus, shut, putSetting, tab } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));
/**
 * @typedef {object} StyleKit
 * @property {(page: Page) => Promise<Locator>} openStyleWindow
 * @property {(page: Page, paper: "light" | "dark", token: string) => Promise<string>} drawnColor
 * @property {(win: Locator) => Promise<Record<string, string>>} statedValues
 * @property {(page: Page) => Promise<Record<string, string>>} drawnValues
 * @property {(win: Locator) => Promise<number>} typeEveryValue
 * @property {(zone: Locator, uuid: string) => Promise<void>} dropTable
 * @property {(win: Locator) => Promise<number>} cutSelects
 */
const { openStyleWindow, drawnColor, statedValues, drawnValues, typeEveryValue, dropTable, cutSelects } = /** @type {{ looks: StyleKit }} */ (/** @type {unknown} */ (fixtures)).looks;

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const PAPER = "--acks-paper";
const GREEN = { typed: "#c8e0c0", drawn: "rgb(200, 224, 192)" };

/** @type {(win: Locator) => Locator} The socket that holds the style in use. */
const socket = (win) => win.locator('[data-bucket="styleInUse"]');
/** @type {(win: Locator) => Locator} */
const save = (win) => win.locator('footer [data-action="ok"]');
/** @type {(win: Locator, name: string) => Locator} One of the other styles on offer. */
const offered = (win, name) => win.locator('[data-kind="style"]').filter({ hasText: name });

/** @type {(judge: Page, style: string, walk: () => Promise<void>) => Promise<void>} Walk with a style in use, on seats that draw the world's, and put back what stood. */
async function under(judge, style, walk) {
  const was = await putSetting(judge, "acks-extras", "style", style);
  const seat = await putSetting(judge, "acks-extras", "look", "world");
  try {
    await walk();
  } finally {
    await putSetting(judge, "acks-extras", "look", seat);
    await putSetting(judge, "acks-extras", "style", was);
  }
}

/** @type {(win: Locator, ledger: Ledger, name: string) => Promise<string>} Name the GM's own style in use, and have its table swept with the test's. */
async function nameIt(win, ledger, name) {
  await win.locator("[data-style-name]").fill(name);
  await win.locator("[data-style-name]").blur();
  await save(win).click();
  await expect(socket(win)).toContainText(name);
  const uuid = (await socket(win).locator("[data-uuid]").first().getAttribute("data-uuid")) ?? "";
  expect(uuid).toMatch(/^RollTable\./u);
  ledger.track(uuid, "RollTable");
  return uuid;
}

test("a color is seen here first, kept in a new style on Save, and the socket swaps styles", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const seat = await putSetting(player, "acks-extras", "look", "world");
  try {
    await under(judge, "acks", async () => {
      const shipped = await drawnColor(judge, "light", PAPER);
      const menus = await settingsMenus(judge);
      const win = await opens(menus.and(judge.locator('[data-key="acks-extras.styleWindow"]')));
      await expect(save(win)).toBeDisabled();
      await tab(win, "controls");
      const paper = win.locator(`input[data-value="light ${PAPER}"]`);
      await paper.fill(GREEN.typed);
      await expect.poll(() => drawnColor(judge, "light", PAPER)).toBe(GREEN.drawn);
      expect(await drawnColor(player, "light", PAPER), "nothing is kept yet").toBe(shipped);

      await save(win).click();
      await expect.poll(() => drawnColor(player, "light", PAPER)).toBe(GREEN.drawn);
      await tab(win, "use");
      const uuid = await nameIt(win, ledger, `Reed green ${tag}`);
      await expect(offered(win, label("ACKS-LIB.styleWindow.shipped.acks"))).toBeVisible();

      await offered(win, label("ACKS-LIB.styleWindow.shipped.acks")).locator('[data-action="pickStyle"]').click();
      await expect.poll(() => drawnColor(player, "light", PAPER)).toBe(shipped);
      const other = await ledger.create("RollTable", { name: `Weather ${tag}`, formula: "1d6" });
      await dropTable(socket(win), other.uuid);
      await expect(judge.locator("#notifications")).toContainText(label("ACKS-LIB.styleWindow.notAStyle"));
      await expect(socket(win)).toContainText(label("ACKS-LIB.styleWindow.shipped.acks"));
      await dropTable(socket(win), uuid);
      await expect.poll(() => drawnColor(player, "light", PAPER)).toBe(GREEN.drawn);

      await tab(win, "controls");
      await win.locator(`button[data-action="putBack"][data-value="light ${PAPER}"]`).click();
      await expect.poll(() => drawnColor(judge, "light", PAPER)).toBe(shipped);
      expect(await drawnColor(player, "light", PAPER), "put back here alone until it is saved").toBe(GREEN.drawn);
      const asks = await opens(win.locator('[data-action="close"]'));
      await asks.locator('[data-action="yes"]').click();
      await expect(win).toBeHidden();
      await expect.poll(() => drawnColor(judge, "light", PAPER)).toBe(GREEN.drawn);
    });
  } finally {
    await putSetting(player, "acks-extras", "look", seat);
  }
});

for (const shipped of ["acks", "foundry"]) {
  test(`a style typed by hand draws as the shipped one it copies: ${shipped}`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(600_000);
    await under(judge, shipped, async () => {
      const win = await openStyleWindow(judge);
      const wanted = await statedValues(win);
      const drawn = await drawnValues(judge);
      expect(await typeEveryValue(win)).toBe(Object.keys(wanted).length);
      await save(win).click();
      await expect(save(win)).toBeDisabled();
      await tab(win, "use");
      await nameIt(win, ledger, `Hand copy of ${shipped} ${tagOf()}`);
      await expect(socket(win)).toContainText(String(Object.keys(wanted).length));
      expect(await statedValues(win)).toEqual(wanted);
      await shut(win);
      expect(await drawnValues(judge), "drawn as the shipped one, value by value").toEqual(drawn);
    });
  });
}

test("a seat with a look of its own keeps it while the Style window is open, until it changes a color", NEW, async ({ judge }) => {
  await under(judge, "acks", async () => {
    const worlds = await drawnColor(judge, "light", "--acks-extras-main-fill");
    await putSetting(judge, "acks-extras", "look", "core");
    await expect.poll(() => drawnColor(judge, "light", "--acks-extras-main-fill")).not.toBe(worlds);
    const own = await drawnColor(judge, "light", "--acks-extras-main-fill");
    const win = await openStyleWindow(judge);
    await expect(win).toContainText(label("ACKS-LIB.styleWindow.ownLook"));
    expect(await drawnColor(judge, "light", "--acks-extras-main-fill"), "the seat's own look, with the window open").toBe(own);
    // Whatever look draws the window, a dropdown's letters fit in its box.
    await tab(win, "letters");
    expect(await cutSelects(win), "dropdowns with their letters cut off").toBe(0);
    await tab(win, "controls");
    await win.locator(`input[data-value="light ${PAPER}"]`).fill(GREEN.typed);
    await expect.poll(() => drawnColor(judge, "light", PAPER)).toBe(GREEN.drawn);
    const asks = await opens(win.locator('[data-action="close"]'));
    await asks.locator('[data-action="yes"]').click();
    await expect(win).toBeHidden();
    await expect.poll(() => drawnColor(judge, "light", "--acks-extras-main-fill")).toBe(own);
  });
});

test("a seat with a look of its own sees what it saves or puts in use, after the window closes too", { annotation: { type: "replaces", description: "none: a saved style vanished on a seat with a look of its own" } }, async ({ judge, ledger }) => {
  await under(judge, "acks", async () => {
    await putSetting(judge, "acks-extras", "look", "book");
    const shipped = await drawnColor(judge, "light", PAPER);
    const win = await openStyleWindow(judge);
    await tab(win, "controls");
    await win.locator(`input[data-value="light ${PAPER}"]`).fill(GREEN.typed);
    await save(win).click();
    await expect(judge.locator("#notifications")).toContainText(label("ACKS-LIB.styleWindow.drawsWorlds"));
    await tab(win, "use");
    const uuid = await nameIt(win, ledger, `Reed green ${tagOf()}`);
    await shut(win);
    expect(await drawnColor(judge, "light", PAPER), "saved, with the window closed").toBe(GREEN.drawn);

    await putSetting(judge, "acks-extras", "style", "acks");
    await putSetting(judge, "acks-extras", "look", "book");
    await expect.poll(() => drawnColor(judge, "light", PAPER)).toBe(shipped);
    const again = await openStyleWindow(judge);
    await dropTable(socket(again), uuid);
    await expect.poll(() => drawnColor(judge, "light", PAPER)).toBe(GREEN.drawn);
    await shut(again);
    expect(await drawnColor(judge, "light", PAPER), "put in use, with the window closed").toBe(GREEN.drawn);
  });
});

test("a world that never picked a style keeps the look its default sheets ask for, and a seat its own", NEW, async ({ judge }) => {
  await under(judge, "", async () => {
    const was = await putSetting(judge, "acks-extras", "uiPreset", "foundry");
    try {
      const win = await openStyleWindow(judge);
      await expect(socket(win)).toContainText(label("ACKS-LIB.styleWindow.shipped.foundry"));
      const plain = await drawnColor(judge, "light", "--acks-extras-main-fill");
      await shut(win);
      await putSetting(judge, "acks-extras", "uiPreset", "acksCore");
      await expect.poll(() => drawnColor(judge, "light", "--acks-extras-main-fill")).not.toBe(plain);
      await putSetting(judge, "acks-extras", "look", "core");
      await expect.poll(() => drawnColor(judge, "light", "--acks-extras-main-fill")).toBe(plain);
    } finally {
      await putSetting(judge, "acks-extras", "uiPreset", was);
    }
  });
});
