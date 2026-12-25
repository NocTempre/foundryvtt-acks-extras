// @ts-check
/**
 * The Judge's screen as it is used: three panels raised with their pages and
 * diagrams, the panels one screen has room for and the arrows to the rest, the
 * bar and the player list above the drawer, the presses on its lines, a figure
 * kept and marked, a table popped out, and whose rolls the screen hides. The
 * pages are the Judge's own import, so no printed figure is named here.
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
 * @property {(key: string, data?: Record<string, unknown>) => string} label
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(reason: string) => never} blocked
 * @property {(page: Page, scope: string, key: string) => Asked} storedSetting
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, id: string) => Promise<unknown>} viewScene
 * @property {(page: Page, layer: "walls" | "tokens", id: string) => Promise<void>} select
 * @property {(page: Page) => Promise<unknown>} rejoin
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 */
const { expect, looks } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, opens, card, blocked, storedSetting, putSetting, viewScene, select, rejoin, shut, cardsHolding } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

const OWNER = 3;
/** The pages the three panels open on, and one that holds diagrams. */
const PANELS = [3, 4, 7];
const DIAGRAMS = [12, 13];
/** The seven diagrams of the pages above. */
const DRAWN = 7;
/** The least width a panel is given while more than one stands, in pixels. */
const PANEL = 720;
/** @type {(key: string, data?: Record<string, unknown>) => string} */
const S = (key, data) => label(`ACKS-JUDGESCREEN.${key}`, data);
const nameOf = (/** @type {string} */ block) => S(`block.${block}`);

/** @type {(page: Page) => Locator} */
const drawer = (page) => page.locator("#acks-extras-judge-screen");
/** @type {(page: Page) => Locator} The panels in view. */
const panels = (page) => drawer(page).locator("[data-open]").filter({ visible: true });
/** @type {(page: Page, id: string) => Locator} */
const block = (page, id) => drawer(page).locator(`[data-block="${id}"]`).first();
/** @type {(at: Locator) => Locator} The lines of a table that hold a printed line. */
const lines = (at) => at.locator("tbody tr:has(:is(td, th) + td)");

/**
 * Raise the screen on these pages, and answer what puts the seat back as it was.
 * @param {Page} judge
 * @param {number[]} [pages]
 * @returns {Promise<() => Promise<void>>}
 */
async function raised(judge, pages = PANELS) {
  const press = drawer(judge).locator('[data-action="raise"]');
  const was = await putSetting(judge, "acks-extras", "judgeScreenPanels", pages);
  if ((await press.getAttribute("aria-expanded")) !== "true") await press.click();
  await expect(press).toHaveAttribute("aria-expanded", "true");
  const lower = async () => {
    if ((await press.getAttribute("aria-expanded")) === "true") await press.click();
    await expect(press).toHaveAttribute("aria-expanded", "false");
    await putSetting(judge, "acks-extras", "judgeScreenPanels", was);
  };
  await expect(drawer(judge).locator("[data-open]")).toHaveCount(pages.length);
  if (await drawer(judge).getByText(S("noPage")).count() > 0) {
    await lower();
    blocked("needs import: the Judges Screen Inserts");
  }
  return lower;
}

/** @type {(ledger: Ledger, judge: Page) => Promise<{ hero: Made, token: Made }>} An armed character of the player's, whose token stands on the Judge's scene. */
async function fighter(ledger, judge) {
  const tag = tagOf();
  const hero = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", system: { details: { level: 1 } } });
  await ledger.create("Item", { name: "Eel spear", type: "weapon", system: { damage: "1d6", equipped: true } }, { parent: hero.uuid });
  await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 500 } }, { parent: hero.uuid });
  const scene = await ledger.create("Scene", { name: `Reed field ${tag}`, width: 1000, height: 1000, tokenVision: false });
  const token = await ledger.create("Token", { name: hero.name, actorId: hero.id, actorLink: true, x: 300, y: 300 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  await select(judge, "tokens", token.id);
  return { hero, token };
}

test("the raised screen fills its panels, draws its diagrams, and each window has room for its own number @corpus", NEW, async ({ judge }) => {
  const view = judge.viewportSize();
  const lower = await raised(judge);
  try {
    for (const [width, height] of /** @type {const} */ ([[1366, 768], [1920, 1080], [2560, 1440]])) {
      await judge.setViewportSize({ width, height });
      const sidebar = await judge.locator("#sidebar").boundingBox();
      const room = Math.min(PANELS.length, Math.max(1, Math.floor((width - (sidebar?.width ?? 0)) / PANEL)));
      await expect(panels(judge), `panels at ${String(width)} px`).toHaveCount(room);
      const [back, on] = ["-1", "1"].map((by) => drawer(judge).locator(`[data-action="along"][data-by="${by}"]`));
      if (!back || !on) throw new Error("the drawer has no arrows");
      if (room === PANELS.length) await expect(on).toBeHidden();
      else {
        await expect(back).toBeDisabled();
        for (let step = room; step < PANELS.length; step += 1) await on.click();
        await expect(on).toBeDisabled();
        await expect(drawer(judge).locator("[data-open]").last()).toBeVisible();
        for (let step = room; step < PANELS.length; step += 1) await back.click();
        await expect(back).toBeDisabled();
      }
    }
    await expect(drawer(judge).locator("[data-page]")).toHaveCount(PANELS.length);
    for (const each of await drawer(judge).locator("[data-page]").all()) await expect(each.locator("tbody tr")).not.toHaveCount(0);
  } finally {
    if (view) await judge.setViewportSize(view);
    await lower();
  }
  const down = await raised(judge, DIAGRAMS);
  try {
    const drawn = drawer(judge).locator("button[data-spot] img");
    await expect(drawn).toHaveCount(DRAWN);
    await expect.poll(() => looks.loaded(drawn)).toBe(DRAWN);
  } finally {
    await down();
  }
});

test("a panel added and panels closed are kept after a reload, and the last cannot be closed @corpus", NEW, async ({ judge }) => {
  const lower = await raised(judge);
  try {
    await drawer(judge).locator('[data-action="open"]').click();
    await expect(drawer(judge).locator("[data-open]")).toHaveCount(PANELS.length + 1);
    for (let left = PANELS.length; left > 0; left -= 1) {
      await drawer(judge).locator('[data-action="close"]').filter({ visible: true }).first().click();
      await expect(drawer(judge).locator("[data-open]")).toHaveCount(left);
    }
    await expect(drawer(judge).locator('[data-action="close"]')).toBeDisabled();
    await judge.reload();
    await rejoin(judge);
    await expect(drawer(judge).locator("[data-open]")).toHaveCount(1);
  } finally {
    await lower();
  }
});

test("the bar and the player list stand above the raised drawer, and come back down @corpus", NEW, async ({ judge }) => {
  const [bar, players] = [judge.locator("#hotbar"), judge.locator("#players")];
  const footOf = async (/** @type {Locator} */ at) => {
    const box = await at.boundingBox();
    return box ? Math.round(box.y + box.height) : 0;
  };
  const before = [await footOf(bar), await footOf(players)];
  const lower = await raised(judge);
  try {
    for (const at of [bar, players]) await expect.poll(async () => (await footOf(at)) <= ((await drawer(judge).locator("[data-part-pages]").boundingBox())?.y ?? 0) + 1).toBe(true);
  } finally {
    await lower();
  }
  await expect.poll(async () => [await footOf(bar), await footOf(players)]).toEqual(before);
});

test("the headings throw for the chosen token, and the tables throw themselves @corpus", NEW, async ({ judge, ledger }) => {
  const { hero } = await fighter(ledger, judge);
  const lower = await raised(judge);
  try {
    for (const id of ["p3b1", "p3b4", "p4b0", "p4b1"]) {
      const before = await cardsHolding(judge, "");
      await block(judge, id).getByRole("heading").getByRole("button").click();
      await expect.poll(() => cardsHolding(judge, ""), `a card for ${nameOf(id)}`).toBeGreaterThan(before);
      await expect(await card(judge, hero.name)).toBeVisible();
    }
    await lines(block(judge, "p7b8")).first().locator("td").last().click();
    await expect(await card(judge, nameOf("p7b8"))).toContainText("Judges Screen Inserts");
  } finally {
    await lower();
  }
  const people = await raised(judge, [18, 23]);
  try {
    await lines(block(judge, "p18b6")).first().locator("td").last().click();
    await expect(await card(judge, nameOf("p18b6"))).toBeVisible();
    const had = await looks.purse(judge, hero.uuid);
    // The board asks what is paid, so the figure is the walk's and not the page's.
    const board = await opens(block(judge, "p23b1").locator('td[data-spot="p23b1.2.1"]'), "right");
    await board.locator('input[type="number"]').fill("2");
    await board.locator('input[type="number"]').press("Enter");
    await expect.poll(() => looks.purse(judge, hero.uuid)).toBe(had - 200);
  } finally {
    await people();
  }
});

test("a modifier picked goes into the next throw and is spent by it @corpus", NEW, async ({ judge }) => {
  const lower = await raised(judge);
  try {
    const picks = drawer(judge).locator('[data-action="dropPick"]');
    const line = lines(block(judge, "p3b3"));
    await line.first().locator("td").last().click();
    await expect(picks).toHaveCount(1);
    await picks.click();
    await expect(picks).toHaveCount(0);
    await line.first().locator("td").last().click();
    await expect(picks).toHaveCount(1);
    await lines(block(judge, "p7b8")).first().locator("td").last().click();
    await expect(picks).toHaveCount(0);
    await expect(await card(judge, nameOf("p7b8"))).toBeVisible();
  } finally {
    await lower();
  }
});

test("a right press keeps a changed figure and marks its table in gold @corpus", NEW, async ({ judge }) => {
  const was = await putSetting(judge, "acks-extras", "judgeScreenEdits", {});
  const lower = await raised(judge);
  try {
    const title = block(judge, "p7b8").getByRole("heading").getByRole("button");
    const cell = lines(block(judge, "p7b8")).first().locator("td").last();
    await expect(title).not.toContainText(S("changed"));
    const board = await opens(cell, "right");
    await board.locator('input[name="modifier"]').fill("2");
    await board.getByRole("button", { name: label("ACKS-LIB.throwDialog.save") }).click();
    await expect(title).toContainText(S("changed"));
  } finally {
    await lower();
    await putSetting(judge, "acks-extras", "judgeScreenEdits", was);
  }
});

test("three tables stand popped out at once, and a line pressed there throws the same @corpus", NEW, async ({ judge }) => {
  const lower = await raised(judge);
  try {
    for (const id of ["p3b4", "p3b1", "p7b8"]) {
      // The panel the table stands in may be past the arrows, or under a window opened before.
      await looks.popOut(judge, id);
    }
    await expect(judge.locator('[id^="acks-extras-judge-screen-p"]:has(> header)')).toHaveCount(3);
    const popped = judge.locator("#acks-extras-judge-screen-p7b8");
    await lines(popped.locator('[data-block="p7b8"]')).first().locator("td").last().click();
    await expect(await card(judge, nameOf("p7b8"))).toBeVisible();
    for (const id of ["p7b8", "p3b1", "p3b4"]) await shut(judge.locator(`#acks-extras-judge-screen-${id}`));
    const own = await opens(block(judge, "p3b4").locator('[data-action="magnify"]'));
    await expect(own).toHaveAttribute("id", "acks-extras-judge-screen-p3b4");
  } finally {
    await lower();
  }
});

test("behind the raised screen the Judge's rolls leave no trace for a player, a player's own stay public, and lowering restores the mode @corpus", NEW, async ({ judge, player, ledger }) => {
  const tag = tagOf();
  const theirs = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", ownership: { default: OWNER } });
  const mine = await ledger.create("Actor", { name: `Moss ${tag}`, type: "monster" });
  const mode = await putSetting(judge, "core", "messageMode", "public");
  const lower = await raised(judge);
  const shown = (/** @type {Page} */ page) => page.locator("#chat [data-message-id]");
  try {
    await storedSetting(judge, "core", "messageMode").toBe("gm");
    await card(player, "");
    const before = await shown(player).count();
    await looks.say(judge, `/r 1d6 # Judge ${tag}`);
    await expect(await card(judge, `Judge ${tag}`)).toBeVisible();
    await looks.savesAgainstDeath(judge, mine.uuid);
    await expect(await card(judge, mine.name)).toBeVisible();
    await lines(block(judge, "p7b8")).first().locator("td").last().click();
    await expect(await card(judge, nameOf("p7b8"))).toBeVisible();
    // The player's own roll is the later one, so once it stands every earlier trace would too.
    await looks.say(player, `/r 1d6 # ${theirs.name}`);
    await expect(await card(player, theirs.name)).toBeVisible();
    await expect(await card(judge, theirs.name)).toBeVisible();
    expect(await shown(player).count(), "the player's log gained their own roll alone").toBe(before + 1);
  } finally {
    await lower();
    await storedSetting(judge, "core", "messageMode").toBe("public");
    await putSetting(judge, "core", "messageMode", mode);
  }
});
