// @ts-check
/**
 * The Judge's screen as it is used: three panels raised with their pages and
 * diagrams, the panels one screen has room for and the arrows to the rest, the
 * bar and the player list above the drawer, any page in any panel, a press on
 * every table, a figure kept and marked, a table popped out, whose rolls the
 * screen hides, and the art on the players' side. The
 * pages are the Judge's own import, so no printed figure is named here.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown, sweepTracked: () => Promise<unknown> }} Ledger */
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
 * @property {(page: Page, id: string) => Promise<Locator>} sidebarTab
 * @property {(page: Page, text?: string) => Promise<number>} cardsHolding
 * @property {(page: Page, ledger: Ledger, name: string, people: Made[]) => Promise<Made & { sheet: Locator }>} partyOf
 */
const { expect, looks, play, screen } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, label, opens, card, blocked, storedSetting, putSetting, viewScene, select, rejoin, shut, sidebarTab, cardsHolding, partyOf } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

test.afterEach(({ judge }) => screen.putDown(judge));

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };

const OWNER = 3;
/** The pages the three panels open on, and those that hold diagrams. */
const PANELS = [3, 4, 7];
const DIAGRAMS = [12, 13, 21];
/** The seven diagrams of the pages above. */
const DRAWN = 7;
/** The least width a panel is given while more than one stands, in pixels. */
const PANEL = 720;
const { S, nameOf, drawer, block, lines, raised, titleOf } = screen;

/** @type {(page: Page) => Locator} The panels in view. */
const panels = (page) => drawer(page).locator("[data-open]").filter({ visible: true });

/** @type {(ledger: Ledger, judge: Page, more?: object, joins?: (hero: Made) => Promise<unknown>) => Promise<{ hero: Made, token: Made, scene: Made }>} An armed character of the player's, whose token stands on the Judge's scene. `joins` puts them in a party first, which would take a token off its scene. */
async function fighter(ledger, judge, more = {}, joins = () => Promise.resolve()) {
  const tag = tagOf();
  const hero = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character", system: { details: { level: 1 } } });
  await ledger.create("Item", { name: "Eel spear", type: "weapon", system: { damage: { base: { formula: "1d6" } }, equipped: true } }, { parent: hero.uuid });
  await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 500 } }, { parent: hero.uuid });
  await joins(hero);
  const scene = await ledger.create("Scene", { name: `Reed field ${tag}`, width: 1000, height: 1000, tokenVision: false, ...more });
  const token = await ledger.create("Token", { name: hero.name, actorId: hero.id, actorLink: true, x: 300, y: 300 }, { parent: scene.uuid });
  await viewScene(judge, scene.id);
  await select(judge, "tokens", token.id);
  return { hero, token, scene };
}

test("the raised screen fills its panels, draws its diagrams, and each window has room for its own number @corpus", NEW, async ({ judge }) => {
  const view = judge.viewportSize();
  const lower = await raised(judge, PANELS);
  try {
    for (const [width, height] of /** @type {const} */ ([[1366, 768], [1920, 1080], [2560, 1440]])) {
      await judge.setViewportSize({ width, height });
      const room = Math.min(PANELS.length, Math.max(1, Math.floor(await screen.sidebarEdge(judge) / PANEL)));
      await expect(panels(judge), `panels at ${String(width)} px`).toHaveCount(room);
      const [back, on] = ["-1", "1"].map((by) => drawer(judge).locator(`[data-action="along"][data-by="${by}"]`));
      if (!back || !on) throw new Error("the drawer has no arrows");
      if (room === PANELS.length) for (const arrow of [back, on]) await expect(arrow, "greyed, never gone").toBeDisabled();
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
  const lower = await raised(judge, PANELS);
  try {
    await drawer(judge).locator('[data-action="open"]').click();
    await expect(drawer(judge).locator("[data-open]")).toHaveCount(PANELS.length + 1);
    for (let left = PANELS.length; left > 0; left -= 1) {
      await drawer(judge).locator('[data-action="shut"]').filter({ visible: true }).first().click();
      await expect(drawer(judge).locator("[data-open]")).toHaveCount(left);
    }
    await expect(drawer(judge).locator('[data-action="shut"]')).toBeDisabled();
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
  const lower = await raised(judge, PANELS);
  try {
    // The widest one as `raised` leaves it, then a seat's own, then a small laptop's.
    for (const size of [null, { width: 1600, height: 1000 }, { width: 1366, height: 768 }]) {
      if (size) await judge.setViewportSize(size);
      const wide = `at ${String(size?.width ?? "full")} px`;
      for (const at of [bar, players]) await expect.poll(async () => (await footOf(at)) <= ((await drawer(judge).locator("[data-part-pages]").boundingBox())?.y ?? 0) + 1, `the bar and the players stand above the drawer ${wide}`).toBe(true);
      await sidebarTab(judge, "scenes");
      await expect.poll(async () => {
        const box = await drawer(judge).boundingBox();
        return box !== null && box.x + box.width <= await screen.sidebarEdge(judge) + 1;
      }, `the raised drawer ends where the open sidebar begins, ${wide}`).toBe(true);
    }
    const press = drawer(judge).locator('[data-action="raise"]');
    await press.click();
    await expect(press, "the bar's own button lowers the screen").toHaveAttribute("aria-expanded", "false");
  } finally {
    await lower();
  }
  await expect.poll(async () => [await footOf(bar), await footOf(players)]).toEqual(before);
});

/** @type {(page: Page, handle: Locator, by: { x?: number, y?: number }) => Promise<void>} Take a handle by its middle and let it go so far from there. */
async function dragged(page, handle, { x = 0, y = 0 }) {
  await handle.hover();
  const box = await handle.boundingBox();
  if (!box) throw new Error("the handle is not in view");
  const [left, top] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(left + x, top + y, { steps: 8 });
  await page.mouse.up();
}

test("the tab clears the player list and the hotbar, drags along the foot of the window, and is kept", NEW, async ({ judge }) => {
  const was = await putSetting(judge, "acks-extras", "judgeScreenPlace", {});
  const view = judge.viewportSize();
  const tab = drawer(judge).locator('[data-action="raise"]');
  const at = async () => await tab.boundingBox() ?? { x: 0, y: 0, width: 0, height: 0 };
  try {
    for (const size of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
      await judge.setViewportSize(size);
      for (const part of await judge.locator("#players, #hotbar > *").filter({ visible: true }).all()) {
        await expect.poll(async () => {
          const [one, other] = [await at(), await part.boundingBox()];
          return other !== null && (one.x + one.width <= other.x || one.x >= other.x + other.width || one.y + one.height <= other.y);
        }, `the tab is clear of ${String(await part.getAttribute("id"))} at ${String(size.width)} px`).toBe(true);
      }
    }
    const before = await at();
    await dragged(judge, tab, { x: 300 });
    await expect(tab, "a drag is no press").toHaveAttribute("aria-expanded", "false");
    await expect.poll(async () => Math.round((await at()).x - before.x)).toBe(300);
    await tab.press("ArrowRight");
    await expect.poll(async () => Math.round((await at()).x - before.x)).toBeGreaterThan(300);
    const kept = Math.round((await at()).x);
    await rejoin(judge);
    await expect.poll(async () => Math.round((await at()).x)).toBe(kept);
    await dragged(judge, tab, { x: 1200 });
    await judge.setViewportSize({ width: 1366, height: 768 });
    await expect.poll(async () => (await at()).x + (await at()).width <= await screen.sidebarEdge(judge) + 1, "inside a smaller window").toBe(true);
  } finally {
    if (view) await judge.setViewportSize(view);
    await putSetting(judge, "acks-extras", "judgeScreenPlace", was);
  }
});

test("the pages' upper edge drags for their height, and is kept @corpus", NEW, async ({ judge }) => {
  const was = await putSetting(judge, "acks-extras", "judgeScreenPlace", {});
  const lower = await raised(judge, [3]);
  const edge = drawer(judge).getByRole("separator");
  const tall = async () => Math.round((await drawer(judge).locator("[data-page]").boundingBox())?.height ?? 0);
  try {
    const before = await tall();
    await dragged(judge, edge, { y: 100 });
    await expect.poll(async () => Math.abs(before - 100 - await tall()) <= 2, "as much lower as it was dragged").toBe(true);
    const dragDown = await tall();
    await edge.press("ArrowUp");
    await expect.poll(tall).toBeGreaterThan(dragDown);
    const kept = await tall();
    await rejoin(judge);
    await expect.poll(async () => Math.abs(kept - await tall()) <= 1, "kept after a reload").toBe(true);
    await dragged(judge, edge, { y: 350 });
    await expect.poll(async () => Number(await edge.getAttribute("aria-valuenow"))).toBe(Number(await edge.getAttribute("aria-valuemin")));
    await expect.poll(async () => ((await judge.locator("#players").boundingBox())?.y ?? 0) + ((await judge.locator("#players").boundingBox())?.height ?? 0) <= ((await drawer(judge).boundingBox())?.y ?? 0) + 1, "the player list stands over the whole drawer").toBe(true);
  } finally {
    await lower();
    await putSetting(judge, "acks-extras", "judgeScreenPlace", was);
  }
});

test("the pages' type is left alone while their size holds, and is sized again once it changes @corpus", NEW, async ({ judge }) => {
  const lower = await raised(judge, PANELS);
  try {
    await expect(panels(judge).locator("[data-page]").first()).toBeVisible();
    // Low enough that the window's height, and not the panel's width, says how large a page is: the sidebar's width changes none.
    const width = judge.viewportSize()?.width ?? 1920;
    await judge.setViewportSize({ width, height: 700 });
    const fold = async () => {
      const from = await screen.sidebarEdge(judge);
      await judge.locator('#sidebar [data-action="toggleState"]').click();
      await expect.poll(() => screen.sidebarEdge(judge)).not.toBe(from);
      await screen.sidebarStill(judge);
    };
    // Each move once first: a font it is the first to load sizes the pages again, as it should.
    const moves = async () => {
      for (const id of ["actors", "items", "chat"]) await sidebarTab(judge, id);
      await fold();
      await fold();
    };
    await moves();
    const before = await screen.typeSizes(panels(judge));
    expect(before.filter(Boolean).length, "a page's type is drawn smaller to fit, or its sizing would not show").toBeGreaterThan(0);
    const sizings = await screen.typeSizings(judge);
    await moves();
    expect(await sizings(), "no page is sized again as the sidebar turns its tabs, folds and opens").toBe(0);
    expect(await screen.typeSizes(panels(judge))).toEqual(before);
    await judge.setViewportSize({ width, height: 800 });
    await expect.poll(sizings, "a larger page is sized again").toBeGreaterThan(0);
  } finally {
    await lower();
  }
});

test("the headings throw for the chosen token, and the tables throw themselves @corpus", NEW, async ({ judge, ledger }) => {
  const { hero, scene } = await fighter(ledger, judge);
  const lower = await raised(judge, PANELS);
  try {
    // The saves' title names no one save, so it opens the sheet's own rolls; a column's heading throws its save.
    await titleOf(block(judge, "p4b0")).click();
    const sheet = screen.windowsOf(judge, hero.name);
    await expect(sheet.locator('[data-action="roll"][data-roll^="save:"]').first()).toBeVisible();
    await shut(sheet);
    const throwing = { p3b1: titleOf(block(judge, "p3b1")), p3b4: titleOf(block(judge, "p3b4")), p4b0: block(judge, "p4b0").locator('[data-spot="p4b0.0.1"]'), p4b1: titleOf(block(judge, "p4b1")) };
    for (const [id, press] of Object.entries(throwing)) {
      const before = await cardsHolding(judge, "");
      await press.click();
      await expect.poll(() => cardsHolding(judge, ""), `a card for ${nameOf(id)}`).toBeGreaterThan(before);
      await expect(await card(judge, hero.name)).toBeVisible();
    }
    for (const id of ["p3b4", "p4b1"]) await shut(await opens(titleOf(block(judge, id)), "right"));
    await lines(block(judge, "p7b8")).first().locator("td").last().click();
    await expect(await card(judge, nameOf("p7b8"))).toContainText("Judges Screen Inserts");
  } finally {
    await lower();
  }
  const people = await raised(judge, [18, 19, 23]);
  try {
    await lines(block(judge, "p18b6")).first().locator("td").last().click();
    await expect(await card(judge, nameOf("p18b6"))).toBeVisible();
    const obeys = titleOf(block(judge, "p18b13"));
    const told = await cardsHolding(judge, hero.name);
    await obeys.click();
    // A refusal posts a second card, which asks whether the Judge insists.
    await expect.poll(() => cardsHolding(judge, hero.name), "a card for the obedience throw").toBeGreaterThan(told);
    await shut(await opens(obeys, "right"));
    const had = await looks.purse(judge, hero.uuid);
    // The board asks what is paid, so the figure is the walk's and not the page's.
    const board = await opens(block(judge, "p23b1").locator('td[data-spot="p23b1.2.1"]'), "right");
    await board.locator('input[type="number"]').fill("2");
    await board.locator('input[type="number"]').press("Enter");
    await expect.poll(() => looks.purse(judge, hero.uuid)).toBe(had - 200);
    const wolf = await play.beast(ledger, `Wolf ${tagOf()}`);
    const token = await ledger.create("Token", { name: wolf.name, actorId: wolf.id, actorLink: true, x: 500, y: 300 }, { parent: scene.uuid });
    await select(judge, "tokens", token.id);
    const reacts = titleOf(block(judge, "p19b0"));
    await reacts.click();
    await expect(await card(judge, wolf.name)).toBeVisible();
    await shut(await opens(reacts, "right"));
  } finally {
    await people();
  }
});

test("a modifier picked goes into the next throw and is spent by it @corpus", NEW, async ({ judge }) => {
  const lower = await raised(judge, PANELS);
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
  const lower = await raised(judge, PANELS);
  try {
    const title = titleOf(block(judge, "p7b8"));
    const cell = lines(block(judge, "p7b8")).first().locator("td").last();
    await expect(title).not.toContainText(S("changed"));
    const board = await opens(cell, "right");
    await board.locator('input[name="modifier.0"]').fill("2");
    await board.getByRole("button", { name: label("ACKS-LIB.throwDialog.save") }).click();
    await expect(title).toContainText(S("changed"));
  } finally {
    await lower();
    await putSetting(judge, "acks-extras", "judgeScreenEdits", was);
  }
});

test("three tables stand popped out at once, and a line pressed there throws the same @corpus", NEW, async ({ judge }) => {
  const lower = await raised(judge, PANELS);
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
  const lower = await raised(judge, PANELS);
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

test("any page stands in any panel, whole, and the arrows turn past both ends @corpus", NEW, async ({ judge }) => {
  test.setTimeout(600_000);
  const view = judge.viewportSize();
  // Wide enough for the three panels, so each can be worked.
  await judge.setViewportSize({ width: 2560, height: 1440 });
  const lower = await raised(judge, PANELS);
  const panel = (/** @type {number} */ at) => drawer(judge).locator("[data-open]").filter({ has: judge.locator(`select[data-panel="${String(at)}"]`) });
  const picked = (/** @type {number} */ at) => panel(at).locator("select[data-panel]");
  try {
    /** @type {string[]} */
    const empty = [];
    for (const [i, page] of screen.PAGES.entries()) {
      const at = i % PANELS.length;
      await picked(at).selectOption(String(page));
      const shown = panel(at).locator(`[data-page="${String(page)}"]`);
      await expect(shown, `page ${String(page)} in panel ${String(at + 1)}`).toBeVisible();
      for (const id of screen.blocksOf(page)) {
        const one = shown.locator(`[data-block="${id}"]`);
        const pictures = one.locator("button[data-spot] img");
        const isFull = await pictures.count() > 0 ? await expect.poll(() => looks.loaded(pictures)).toBe(1).then(() => true, () => false) : ((await one.locator("tbody").textContent()) ?? "").trim() !== "";
        if (!isFull) empty.push(`page ${String(page)}: ${nameOf(id)} (${id})`);
      }
    }
    expect(empty, "every table and diagram of every page is drawn").toEqual([]);
    const [first, last] = [screen.PAGES.at(0), screen.PAGES.at(-1)].map(String);
    for (const at of PANELS.keys()) {
      await picked(at).selectOption(String(last));
      await panel(at).getByRole("button", { name: S("next"), exact: true }).click();
      await expect(picked(at)).toHaveValue(String(first));
      await panel(at).getByRole("button", { name: S("previous"), exact: true }).click();
      await expect(picked(at)).toHaveValue(String(last));
    }
    await expect(drawer(judge).locator(`[data-page="${String(last)}"]`), "one page in all three panels").toHaveCount(PANELS.length);
  } finally {
    if (view) await judge.setViewportSize(view);
    await lower();
  }
});

/** What the screen says where a press found nothing to work on, or failed. A line that names a creature or a thing the world lacks is posted instead, and says so. */
const REFUSED = [...["party", "place", "domain", "vehicle", "token", "fight", "mount", "weapon", "door"].map((need) => S(`need.${need}`)), S("need.market", { name: "" }).trim(), S("noLines"), S("choosePayer")];
/** @type {(judge: Page, id: string, hero: string) => Promise<string[]>} Press a table's title and one of its lines, and answer what went wrong. */
async function pressBoth(judge, id, hero) {
  const at = block(judge, id);
  const title = titleOf(at);
  const body = at.locator("tbody");
  const drawn = at.locator("button[data-spot]:has(img)");
  let line = body.locator("[data-spot]").first();
  if (await drawn.count() > 0) line = drawn;
  else if (await lines(at).count() > 0) line = lines(at).first().locator("td").last();
  /** @type {string[]} */
  const wrong = [];
  for (const [what, spot] of /** @type {const} */ ([["title", title], ["line", line]])) {
    if (await spot.count() === 0) continue;
    const said = await screen.pressed(judge, spot, hero, [...REFUSED, S("failed", { name: nameOf(id) })]);
    if (said) wrong.push(`${nameOf(id)} (${id}), ${what}: ${said}`);
  }
  return wrong;
}

for (const [name, from, to] of /** @type {const} */ ([["fights and dungeons", 2, 8], ["travel, armies and sieges", 9, 16], ["towns, people, magic and trade", 17, 24]])) {
  test(`every table answers a press on its title and on a line: ${name} @corpus`, NEW, async ({ judge, ledger }) => {
    test.setTimeout(1_200_000);
    const tag = tagOf();
    const place = await ledger.create("Actor", { name: `Reed village ${tag}`, type: "acks-extras.location", system: { market: { marketClassOverride: 4 } } });
    await ledger.create("Actor", { name: `Reed marches ${tag}`, type: "acks-extras.domain" });
    await ledger.create("Actor", { name: `Reed cart ${tag}`, type: "acks-extras.vehicle" });
    const { hero, token, scene } = await fighter(ledger, judge, screen.mapOf(place.uuid), async (one) => {
      await partyOf(judge, ledger, `Reed party ${tag}`, [one]);
      await screen.closeAll(judge);
    });
    const pages = screen.PAGES.filter((page) => page >= from && page <= to);
    const lower = await raised(judge, pages.slice(0, 1));
    const needy = new Set(Object.values(screen.NEEDY).flat());
    /** @type {string[]} */
    const wrong = [];
    try {
      for (const page of pages) {
        await putSetting(judge, "acks-extras", "judgeScreenPanels", [page]);
        await expect(drawer(judge).locator(`[data-page="${String(page)}"]`)).toBeVisible();
        for (const id of screen.blocksOf(page).filter((one) => !needy.has(one))) {
          await select(judge, "tokens", token.id);
          wrong.push(...await pressBoth(judge, id, hero.uuid));
        }
      }
      expect(wrong, "every table answered").toEqual([]);
    } finally {
      for (const fight of await screen.fightsOn(judge, scene.id)) await ledger.track(fight, "Combat");
      await lower();
    }
  });
}

test("a place with no market says so, and the printed table answers instead @corpus", NEW, async ({ judge, ledger }) => {
  const place = await ledger.create("Actor", { name: `Reed ford ${tagOf()}`, type: "acks-extras.location" });
  await fighter(ledger, judge, screen.mapOf(place.uuid));
  const lower = await raised(judge, [18]);
  try {
    await play.posts(judge, nameOf("p18b0"), () => titleOf(block(judge, "p18b0")).click());
    await expect(play.told(judge, S("need.market", { name: place.name }))).toBeVisible();
  } finally {
    await looks.clearNotices(judge);
    await screen.closeAll(judge);
    await lower();
  }
});

test("a door, a rider with its mount and a fight's count answer their tables @corpus", NEW, async ({ judge, ledger }) => {
  test.setTimeout(600_000);
  const tag = tagOf();
  const rider = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
  const steed = await ledger.create("Actor", { name: `Moss ${tag}`, type: "acks-extras.animal" });
  const ground = await play.field(judge, ledger, `Reed yard ${tag}`, [{ actor: rider, column: 3 }, { actor: steed, column: 5 }]);
  const door = await ledger.create("Wall", { c: [900, 300, 900, 500], door: 1 }, { parent: ground.scene.uuid });
  const combat = await play.fight(judge, ledger, ground, [rider, steed]);
  const lower = await raised(judge, [3]);
  /** @type {string[]} */
  const wrong = [];
  const each = async (/** @type {readonly string[]} */ ids, /** @type {() => Promise<void>} */ chosen) => {
    for (const id of ids) {
      await putSetting(judge, "acks-extras", "judgeScreenPanels", [Number(/^p(?<page>\d+)b/u.exec(id)?.groups?.["page"])]);
      await expect(block(judge, id)).toBeVisible();
      await chosen();
      wrong.push(...await pressBoth(judge, id, rider.uuid));
    }
  };
  try {
    // The second in the fight acts at eight, so the tile that prints it brings the turn there.
    for (const id of screen.NEEDY.count) {
      await expect(block(judge, id)).toBeVisible();
      await block(judge, id).locator("[data-spot]").filter({ hasText: /^8\D*$/u }).first().click();
      await expect.poll(() => screen.turnOf(judge, combat.uuid)).toBe(1);
    }
    await each(screen.NEEDY.door, () => select(judge, "walls", door.id));
    await each(screen.NEEDY.mount, () => screen.choose(judge, ground.tokens.map(({ id }) => id)));
    expect(wrong, "every table answered").toEqual([]);
  } finally {
    await lower();
  }
});

test("a right press opens the board of each kind of throw, and the menu throws every table of its page @corpus", NEW, async ({ judge }) => {
  const lower = await raised(judge, [4, 13, 16, 18]);
  try {
    for (const [id, page] of /** @type {const} */ ([["p4b0", 4], ["p13b6", 13], ["p16b0", 16], ["p18b1", 18]])) {
      await putSetting(judge, "acks-extras", "judgeScreenPanels", [page]);
      await expect(block(judge, id)).toBeVisible();
      await shut(await opens(lines(block(judge, id)).first().locator("td").last(), "right"));
    }
    await putSetting(judge, "acks-extras", "judgeScreenPanels", [24]);
    await expect(block(judge, "p24b0")).toBeVisible();
    const before = await cardsHolding(judge, "");
    await block(judge, "p24b0").locator("[data-spot]").first().click();
    await expect.poll(() => cardsHolding(judge, "")).toBe(before + screen.thrownBy(24));
  } finally {
    await lower();
  }
});

test("the players see the art the Judge picks at each height, open to the pointer, and none once the screen is down @corpus", NEW, async ({ judge, player }) => {
  const was = await putSetting(judge, "acks-extras", "judgeScreenArt", {});
  const lower = await raised(judge, PANELS);
  try {
    await expect(screen.artOn(player), "the inserts' own cover stands in with no adventure").toBeVisible();
    await expect(screen.artOn(judge)).toHaveCount(0);
    await expect(drawer(player)).toHaveCount(0);
    const { general } = await screen.pictures(judge);
    const own = "icons/svg/castle.svg";
    for (const [height, share] of /** @type {const} */ ([["low", 20], ["third", 33], ["half", 50]])) {
      const board = await opens(drawer(judge).getByRole("button", { name: S("players") }));
      await board.locator('file-picker[name="chosen"] input[type="text"]').fill(own);
      await board.locator('file-picker[name="chosen"] input[type="text"]').press("Tab");
      await expect(board.locator('input[name="pick"][value="own"]')).toBeChecked();
      await board.locator('select[name="height"]').selectOption(height);
      await board.getByRole("button", { name: S("keep") }).click();
      await expect(board).toHaveCount(0);
      await expect.poll(async () => (await screen.artSeen(player)).share, `the art at ${height}`).toBe(share);
      expect(await screen.artSeen(player)).toMatchObject({ isLifted: true, isOpen: true, isClear: true });
      expect((await screen.artSeen(player)).src).toContain(own);
    }
    const [tile] = general;
    if (tile !== undefined) {
      const board = await opens(drawer(judge).getByRole("button", { name: S("players") }));
      await board.locator(`input[name="pick"][value="${tile}"]`).check({ force: true });
      await board.getByRole("button", { name: S("keep") }).click();
      await expect(board).toHaveCount(0);
      await expect.poll(async () => (await screen.artSeen(player)).src).toContain(tile);
    }
  } finally {
    await lower();
    await putSetting(judge, "acks-extras", "judgeScreenArt", was);
  }
  await expect(screen.artOn(player)).toHaveCount(0);
});

test("the Judge turns the screen round to what the players see, and nothing changes for them @corpus", NEW, async ({ judge, player }) => {
  const was = await putSetting(judge, "acks-extras", "judgeScreenArt", { chosen: "icons/svg/castle.svg", shown: "icons/svg/castle.svg", height: "half" });
  const lower = await raised(judge, PANELS);
  try {
    await expect(screen.artOn(player)).toBeVisible();
    const seen = await screen.artSeen(player);
    await drawer(judge).getByRole("button", { name: S("turnRound") }).click();
    await expect(screen.artOn(judge)).toBeVisible();
    await expect(drawer(judge).locator("[data-open]")).toHaveCount(0);
    const { src, share, isLifted } = await screen.artSeen(judge);
    expect({ src, share, isLifted }).toEqual({ src: seen.src, share: seen.share, isLifted: true });
    expect(await screen.artSeen(player)).toEqual(seen);
    await drawer(judge).getByRole("button", { name: S("turnBack") }).click();
    await expect(screen.artOn(judge)).toHaveCount(0);
    await expect(drawer(judge).locator("[data-open]")).toHaveCount(PANELS.length);
    await expect(screen.artOn(player)).toBeVisible();
  } finally {
    await lower();
    await putSetting(judge, "acks-extras", "judgeScreenArt", was);
  }
});

test("the players see the cover of the adventure the scene came from, with nothing picked @corpus", NEW, async ({ judge, player, ledger }) => {
  const [cover] = (await screen.pictures(judge)).covers;
  if (!cover) return blocked("needs import: an adventure of AX1 to AX6, with its pictures");
  const was = await putSetting(judge, "acks-extras", "judgeScreenArt", {});
  const scene = await ledger.create("Scene", { name: `Reed hall ${tagOf()}`, width: 1000, height: 1000, ...screen.fromBook(cover.book) });
  const lower = await raised(judge, PANELS);
  try {
    await viewScene(judge, scene.id);
    await expect(screen.artOn(player)).toBeVisible();
    await expect.poll(async () => (await screen.artSeen(player)).src).toContain(cover.src);
  } finally {
    await lower();
    await putSetting(judge, "acks-extras", "judgeScreenArt", was);
  }
  return undefined;
});
