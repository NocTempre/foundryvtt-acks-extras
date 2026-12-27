// @ts-check
/**
 * What a tester who knows the books and not the code tried on the Judge's
 * screen: tokens of two parties, two who could pay, a public roll asked for
 * behind the screen, an old card, a reload, a second Judge, one page in three
 * panels, a kept figure, a natural 1 or 20, a cell with several throws, and the
 * art as scenes change. No printed figure is named: dice and modifiers are the walk's.
 */
import * as fixtures from "../fixtures.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: { parent: string }) => Promise<Made>, track: (uuid: string, kind: string) => unknown, sweepTracked: () => Promise<unknown> }} Ledger */
/** @typedef {{ judge: Page, judge2: Page, player: Page, ledger: Ledger }} Seats */
/** @typedef {{ toBe: (want: unknown) => Promise<void> }} Asked */
/**
 * @typedef {object} Helpers
 * @property {(url: string) => void} live
 * @property {() => string} tagOf
 * @property {(control: Locator, button?: "left" | "right") => Promise<Locator>} opens
 * @property {(page: Page, text: string) => Promise<Locator>} card
 * @property {(reason: string) => never} blocked
 * @property {(page: Page, scope: string, key: string) => Asked} storedSetting
 * @property {(page: Page, scope: string, key: string, value: unknown) => Promise<unknown>} putSetting
 * @property {(page: Page, id: string) => Promise<unknown>} viewScene
 * @property {(page: Page) => Promise<unknown>} rejoin
 * @property {(win: Locator) => Promise<void>} shut
 * @property {(field: Locator, want: string | { label: string }) => Promise<unknown>} pickFrom
 */
const { expect, looks, play, screen } = fixtures;
const { test } = /** @type {{ test: import("@playwright/test").TestType<Seats, object> }} */ (/** @type {unknown} */ (fixtures));
const { live, tagOf, opens, card, blocked, storedSetting, putSetting, viewScene, rejoin, shut, pickFrom } = /** @type {Helpers} */ (/** @type {unknown} */ (fixtures));

live(import.meta.url);

test.afterEach(({ judge }) => screen.putDown(judge));

const NEW = { annotation: { type: "replaces", description: "none: new surface" } };
const MODULE = "acks-extras";
/** Far past any printed figure, so the die's own face decides. */
const FAR = 90;
/** The lowest face of any die. */
const LOWEST = /** @type {[number, number]} */ ([1, 1000]);

const { S, nameOf, drawer, block, lines, raised } = screen;
/** @type {(page: Page, id: string) => Locator} */
const heading = (page, id) => screen.titleOf(block(page, id));
/** @type {(page: Page, id: string) => Locator} The last cell of a table's first line. */
const firstCell = (page, id) => lines(block(page, id)).first().locator("td").last();
/** @type {(open: Locator) => Promise<void>} */
const agree = (open) => open.locator('button[type="submit"]').first().click();

test("tokens of two parties, or a stranger's, are asked which party a press is for @corpus", NEW, async ({ judge, ledger }) => {
  test.setTimeout(300_000);
  const tag = tagOf();
  /** @type {Made[]} */
  const people = [];
  for (const name of ["Wren", "Moss", "Fern"]) people.push(await play.person(ledger, `${name} ${tag}`));
  const [wren, moss, fern] = /** @type {[Made, Made, Made]} */ (people);
  const reed = await play.party(judge, ledger, `Reed party ${tag}`, [wren]);
  const sedge = await play.party(judge, ledger, `Sedge party ${tag}`, [moss]);
  await screen.closeAll(judge);
  const { tokens } = await play.field(judge, ledger, `Reed field ${tag}`, [wren, moss, fern].map((actor, at) => ({ actor, column: 3 + at })));
  const [first, second, stranger] = /** @type {[string, string, string]} */ (tokens.map(({ id }) => id));
  const lower = await raised(judge, [7]);
  try {
    for (const [chosen, isBoth] of /** @type {const} */ ([[[first, second], true], [[stranger], false]])) {
      await screen.choose(judge, [...chosen]);
      const asked = await opens(heading(judge, "p7b0"));
      await expect(asked).toContainText(S("pick.party"));
      const names = asked.locator("select option");
      for (const { name } of [reed, sedge]) await expect(names.filter({ hasText: name })).toHaveCount(1);
      if (isBoth) await expect(names, "only the parties of the chosen tokens").toHaveCount(2);
      await pickFrom(asked.locator("select"), { label: sedge.name });
      await agree(asked);
      await expect(screen.windowsOf(judge, sedge.name)).toBeVisible();
      await expect(screen.windowsOf(judge, reed.name)).toHaveCount(0);
      await screen.closeAll(judge);
    }
    await screen.choose(judge, [first]);
    await heading(judge, "p7b0").click();
    await expect(screen.windowsOf(judge, reed.name), "one party's own token asks nothing").toBeVisible();
  } finally {
    await screen.closeAll(judge);
    await lower();
  }
});

test("of two who could pay the Judge picks one, and a monster or an empty purse pays nothing @corpus", NEW, async ({ judge, ledger }) => {
  const tag = tagOf();
  const [wren, moss] = [await play.person(ledger, `Wren ${tag}`), await play.person(ledger, `Moss ${tag}`)];
  const wolf = await play.beast(ledger, `Wolf ${tag}`);
  for (const { uuid } of [wren, moss, wolf]) await ledger.create("Item", { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 5 } }, { parent: uuid });
  const { tokens } = await play.field(judge, ledger, `Reed inn ${tag}`, [wren, moss, wolf].map((actor, at) => ({ actor, column: 3 + at })));
  const [first, second, beast] = /** @type {[string, string, string]} */ (tokens.map(({ id }) => id));
  const lower = await raised(judge, [23]);
  const purses = () => Promise.all([wren, moss, wolf].map(({ uuid }) => looks.purse(judge, uuid)));
  const cell = firstCell(judge, "p23b1");
  /** @type {(gp: number) => Promise<void>} */
  const pays = async (gp) => {
    const price = screen.priceOf(judge);
    await price.fill(String(gp));
    await price.press("Enter");
    await expect(price).toHaveCount(0);
  };
  try {
    await screen.choose(judge, [first, second]);
    const asked = await opens(cell, "right");
    await expect(asked).toContainText(S("pick.payer"));
    await pickFrom(asked.locator("select"), { label: moss.name });
    await agree(asked);
    await pays(2);
    await expect.poll(purses).toEqual([500, 300, 500]);
    await screen.choose(judge, [second]);
    await opens(cell, "right");
    await pays(4);
    await expect(play.told(judge, S("cannotPay", { name: moss.name }))).toBeVisible();
    expect(await purses(), "a purse too small is left whole").toEqual([500, 300, 500]);
    await looks.clearNotices(judge);
    await screen.choose(judge, [beast]);
    await cell.click();
    await expect(play.told(judge, S("choosePayer"))).toBeVisible();
    expect(await purses(), "a monster is never charged").toEqual([500, 300, 500]);
  } finally {
    await looks.clearNotices(judge);
    await lower();
  }
});

test("a public roll the Judge asks for is seen, an old card stays, and a hidden one stays hidden after a reload and once the screen is down @corpus", NEW, async ({ judge, player, ledger }) => {
  test.setTimeout(300_000);
  const tag = tagOf();
  const table = await ledger.create("RollTable", { name: `Reed omens ${tag}`, formula: "1d1", results: [{ type: "text", name: `Omen ${tag}`, range: [1, 1] }] });
  const [wren, moss] = [await play.person(ledger, `Wren ${tag}`), await play.beast(ledger, `Moss ${tag}`)];
  const ground = await play.field(judge, ledger, `Reed yard ${tag}`, [{ actor: wren, column: 3 }, { actor: moss, column: 5 }]);
  const combat = await play.fight(judge, ledger, ground, [wren, moss]);
  const mode = await putSetting(judge, "core", "messageMode", "public");
  await looks.say(judge, `/r 1d6 # Before ${tag}`);
  await expect(await card(player, `Before ${tag}`)).toBeVisible();
  const lower = await raised(judge, [7]);
  const seen = () => play.chat(player, tag).allTextContents();
  /** @type {(word: string) => Promise<void>} A public roll, after which every earlier trace would stand too. */
  const shows = async (word) => {
    await looks.say(judge, `/publicroll 1d6 # ${word} ${tag}`);
    await expect(play.chat(player, `${word} ${tag}`)).toHaveCount(1);
  };
  try {
    await storedSetting(judge, "core", "messageMode").toBe("gm");
    await looks.say(judge, `/r 1d6 # Hidden ${tag}`);
    await expect(await card(judge, `Hidden ${tag}`)).toBeVisible();
    await screen.draws(judge, table.id);
    await expect(await card(judge, `Omen ${tag}`)).toBeVisible();
    await screen.throwsInitiative(judge, combat.uuid);
    await shows("Asked");
    expect((await seen()).length, "the old card and the asked one alone").toBe(2);
    await looks.say(judge, `/r 1d6 # Later ${tag}`);
    await expect(await card(judge, `Later ${tag}`)).toBeVisible();
    await judge.reload();
    await rejoin(judge);
    await expect(drawer(judge).locator('[data-action="raise"]')).toHaveAttribute("aria-expanded", "true");
    await looks.say(judge, `/r 1d6 # Reloaded ${tag}`);
    await expect(await card(judge, `Reloaded ${tag}`)).toBeVisible();
    await player.reload();
    await rejoin(player);
    await card(player, "");
    await shows("Again");
    expect((await seen()).length, "a reload of either seat shows no more").toBe(3);
  } finally {
    await lower();
  }
  await storedSetting(judge, "core", "messageMode").toBe("public");
  await looks.say(judge, `/r 1d6 # After ${tag}`);
  await expect(play.chat(player, `After ${tag}`)).toHaveCount(1);
  expect((await seen()).length, "lowering shows nothing that was hidden").toBe(4);
  await putSetting(judge, "core", "messageMode", mode);
});

test("a roll mode the Judge picks behind the screen holds, and outlives it @corpus", NEW, async ({ judge, player }) => {
  const tag = tagOf();
  const mode = await putSetting(judge, "core", "messageMode", "blind");
  const lower = await raised(judge, [7]);
  try {
    await storedSetting(judge, "core", "messageMode").toBe("gm");
    await card(player, "");
    await putSetting(judge, "core", "messageMode", "public");
    await looks.say(judge, `/r 1d6 # Open ${tag}`);
    await expect(play.chat(player, `Open ${tag}`)).toHaveCount(1);
  } finally {
    await lower();
  }
  await storedSetting(judge, "core", "messageMode").toBe("public");
  await putSetting(judge, "core", "messageMode", mode);
});

test("a second Judge's rolls are hidden too, and their turn back to the cover leaves the players a picture @corpus", NEW, async ({ judge, judge2, player }) => {
  const tag = tagOf();
  const modes = [await putSetting(judge, "core", "messageMode", "public"), await putSetting(judge2, "core", "messageMode", "public")];
  const was = await putSetting(judge, MODULE, "judgeScreenArt", {});
  const lower = await raised(judge, [7]);
  const art = async (/** @type {(board: Locator) => Promise<unknown>} */ pick) => {
    const board = await opens(drawer(judge2).getByRole("button", { name: S("players") }));
    await pick(board);
    await board.getByRole("button", { name: S("keep") }).click();
    await expect(board).toHaveCount(0);
  };
  try {
    await storedSetting(judge2, "core", "messageMode").toBe("gm");
    await card(player, "");
    await looks.say(judge2, `/r 1d6 # Second ${tag}`);
    await expect(await card(judge, `Second ${tag}`)).toBeVisible();
    await looks.say(judge, `/publicroll 1d6 # Asked ${tag}`);
    await expect(play.chat(player, `Asked ${tag}`)).toHaveCount(1);
    await expect(play.chat(player, `Second ${tag}`)).toHaveCount(0);
    await expect(screen.artOn(player)).toBeVisible();
    const { src: cover } = await screen.artSeen(player);
    const own = "icons/svg/castle.svg";
    await art(async (board) => {
      const path = board.locator('file-picker[name="chosen"] input[type="text"]');
      await path.fill(own);
      await path.press("Tab");
    });
    await expect.poll(async () => (await screen.artSeen(player)).src).toContain(own);
    await art((board) => board.getByLabel(S("ownCover")).check());
    await expect.poll(async () => (await screen.artSeen(player)).src).toBe(cover);
  } finally {
    await lower();
    await putSetting(judge, MODULE, "judgeScreenArt", was);
  }
  await storedSetting(judge2, "core", "messageMode").toBe("public");
  await putSetting(judge, "core", "messageMode", modes[0]);
  await putSetting(judge2, "core", "messageMode", modes[1]);
});

test("one page in three panels is one page: a modifier picked in one is spent once by a throw in another @corpus", NEW, async ({ judge }) => {
  const view = judge.viewportSize();
  await judge.setViewportSize({ width: 2560, height: 1440 });
  const lower = await raised(judge, [3, 3, 3]);
  const panel = (/** @type {number} */ at, /** @type {string} */ id) => screen.inPanel(judge, at, id);
  const picks = drawer(judge).locator('[data-action="dropPick"]');
  try {
    await lines(panel(0, "p3b3")).first().locator("td").last().click();
    await expect(picks).toHaveCount(1);
    for (const at of [0, 1, 2]) await expect(screen.marked(panel(at, "p3b3"))).not.toHaveCount(0);
    const thrown = lines(panel(2, "p3b4")).first().locator("td").last();
    await expect(await play.posts(judge, S("picked", { list: "" }).trim(), () => thrown.click())).toContainText(nameOf("p3b4"));
    await expect(picks).toHaveCount(0);
    await expect(screen.marked(panel(1, "p3b3"))).toHaveCount(0);
    await play.postsNothing(judge, () => play.posts(judge, nameOf("p3b4"), () => thrown.click()), S("picked", { list: "" }).trim());
  } finally {
    if (view) await judge.setViewportSize(view);
    await lower();
  }
});

test("a figure kept on a table goes into its next throws, there, popped out and after a reload, until it is put back @corpus", NEW, async ({ judge }) => {
  test.setTimeout(300_000);
  const was = await putSetting(judge, MODULE, "judgeScreenEdits", {});
  const lower = await raised(judge, [7, 6]);
  const keep = async (/** @type {string} */ id, /** @type {string} */ figure) => {
    const board = await opens(firstCell(judge, id), "right");
    await board.locator('input[name="modifier.0"]').fill(figure);
    await play.saveChanges(board);
    if (await board.count() > 0) await shut(board);
  };
  /** @type {(cell: Locator) => Promise<string>} The total of a throw whose die shows its lowest face. */
  const lowest = async (cell) => {
    await play.faces(judge, [LOWEST]);
    const post = await play.posts(judge, nameOf("p7b8"), () => cell.click());
    return ((await play.totalOf(post).textContent()) ?? "").trim();
  };
  try {
    expect(await lowest(firstCell(judge, "p7b8"))).toBe("1");
    await keep("p7b8", "2");
    await keep("p6b2", "3");
    expect(await lowest(firstCell(judge, "p7b8"))).toBe("3");
    const popped = await looks.popOut(judge, "p7b8");
    expect(await lowest(lines(popped.locator('[data-block="p7b8"]')).first().locator("td").last())).toBe("3");
    await shut(popped);
    await judge.reload();
    await rejoin(judge);
    await card(judge, "");
    expect(await lowest(firstCell(judge, "p7b8"))).toBe("3");
    await keep("p7b8", "0");
    await expect(heading(judge, "p7b8")).not.toContainText(S("changed"));
    await expect(heading(judge, "p6b2"), "another table's figure stands").toContainText(S("changed"));
    expect(await lowest(firstCell(judge, "p7b8"))).toBe("1");
  } finally {
    await lower();
    await putSetting(judge, MODULE, "judgeScreenEdits", was);
  }
});

test("a natural 1 fails and a natural 20 succeeds whatever is added, and a cell with several throws asks which @corpus", NEW, async ({ judge }) => {
  const lower = await raised(judge, [4, 10]);
  try {
    for (const [face, added, outcome] of /** @type {const} */ ([[1, FAR, "failure"], [20, -FAR, "success"], [19, -FAR, "failure"], [2, FAR, "success"]])) {
      const board = await opens(firstCell(judge, "p4b0"), "right");
      await board.locator('input[name="modifier.0"]').fill(String(added));
      await play.faces(judge, [[face, 20]]);
      await play.posts(judge, nameOf("p4b0"), () => play.rollOnce(board));
      const post = play.chat(judge, nameOf("p4b0")).last();
      await expect(play.totalOf(post)).toHaveText(String(face + added));
      await expect(post, `a natural ${String(face)}`).toContainText(S(outcome));
    }
    const asked = await opens(block(judge, "p10b0").locator('[data-spot="p10b0.1.2"]'));
    const offered = asked.locator("select option");
    await expect(offered).not.toHaveCount(1);
    const wanted = (await offered.last().getAttribute("value")) ?? "";
    await pickFrom(asked.locator("select"), wanted);
    await play.throwIt(judge, asked, [[20, 20]]);
    const post = play.chat(judge, nameOf("p10b0")).last();
    await expect(post).toContainText(`${wanted}+`);
    await expect(post).toContainText(S("success"));
  } finally {
    await lower();
  }
});

test("a picture the Judge picked stays as scenes change and after the player reloads @corpus", NEW, async ({ judge, player, ledger }) => {
  const own = "icons/svg/castle.svg";
  const was = await putSetting(judge, MODULE, "judgeScreenArt", { chosen: own, shown: own, height: "third" });
  const scene = await ledger.create("Scene", { name: `Reed mere ${tagOf()}`, width: 1000, height: 1000 });
  const lower = await raised(judge, [7]);
  const shown = async () => (await screen.artSeen(player)).src;
  try {
    await expect.poll(shown).toContain(own);
    await viewScene(judge, scene.id);
    await expect.poll(shown).toContain(own);
    await player.reload();
    await rejoin(player);
    await expect.poll(shown).toContain(own);
  } finally {
    await lower();
    await putSetting(judge, MODULE, "judgeScreenArt", was);
  }
});

test("the cover the players see follows the Judge from one adventure's scene to another's @corpus", NEW, async ({ judge, player, ledger }) => {
  const [here, there] = (await screen.pictures(judge)).covers;
  if (!here || !there) return blocked("needs import: two adventures of AX1 to AX6, with their pictures");
  const was = await putSetting(judge, MODULE, "judgeScreenArt", {});
  const lower = await raised(judge, [7]);
  try {
    for (const { book, src } of [here, there, here]) {
      const scene = await ledger.create("Scene", { name: `Reed hall ${tagOf()}`, width: 1000, height: 1000, ...screen.fromBook(book) });
      await viewScene(judge, scene.id);
      await expect.poll(async () => (await screen.artSeen(player)).src).toContain(src);
    }
  } finally {
    await lower();
    await putSetting(judge, MODULE, "judgeScreenArt", was);
  }
  return undefined;
});
