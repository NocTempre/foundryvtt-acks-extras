// @ts-check
/**
 * What the walks of the Judge's screen read off its map and off a page: which
 * tables a page holds and what a press on each is for, whether a press was
 * answered, and what a player's window shows on the screen's other side. A spec
 * reaches them as `screen` through `fixtures.mjs`. No printed word is named here.
 */
import { expect } from "@playwright/test";
import { BLOCKS, pageOf, PAGES } from "../../scripts/judge-screen/blocks.mjs";
import { closeAll } from "./looks/windows.mjs";
import { blocked, label, printed, putSetting } from "./play.mjs";

export { closeAll, PAGES };

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ said: string[], marks: string }} Seen what the seat was told in notices, and everything else a press can change */
/** @typedef {{ statuses: Iterable<string> }} Bearer */
/** @typedef {{ id: string, hasFrame: boolean, rendered: boolean, tabGroups?: object }} Frame */
/**
 * @typedef {object} World
 * @property {{ messages: { size: number }, combats: { contents: { id: string, round: number, turn: number, turns: unknown[] }[] }, time: { worldTime: number } }} game
 * @property {{ applications: { instances: Map<string, Frame> } }} foundry
 * @property {(uuid: string) => Bearer | null} fromUuidSync
 */

/** @type {(page: number) => string[]} The tables, notes and diagrams of a page, as the map names them. */
export const blocksOf = (page) => BLOCKS.filter((block) => pageOf(block) === page).map(({ id }) => id);

/** @type {(key: string, data?: Record<string, unknown>) => string} The screen's own words. */
export const S = (key, data) => label(`ACKS-JUDGESCREEN.${key}`, data);
/** @type {(id: string) => string} The module's name for a table. */
export const nameOf = (id) => S(`block.${id}`);

/** @type {(page: Page) => Locator} */
export const drawer = (page) => page.locator("#acks-extras-judge-screen");
/** @type {(page: Page, id: string) => Locator} */
export const block = (page, id) => drawer(page).locator(`[data-block="${id}"]`).first();
/** @type {(at: Locator) => Locator} What a press on a table's title lands on: the title over it, or its first heading cell where the page prints the title inside the table. */
export const titleOf = (at) => at.locator("h3 button, thead [data-spot]").first();
/** @type {(at: Locator) => Locator} The lines of a table that hold a printed line. */
export const lines = (at) => at.locator("tbody tr:has(:is(td, th) + td)");

/** @type {(page: Page, at: number, id: string) => Locator} A table in one of the open panels, counted from 0. */
export const inPanel = (page, at, id) => drawer(page).locator("[data-open]").filter({ has: page.locator(`select[data-panel="${String(at)}"]`) }).locator(`[data-block="${id}"]`);
/** @type {(at: Locator) => Locator} What is marked as picked in a table. */
export const marked = (at) => at.locator(".is-on");
/** @type {(page: Page, name: string) => Locator} The open windows named so. */
export const windowsOf = (page, name) => page.locator(".application:has(> .window-header)").filter({ hasText: name });
/** @type {(page: Page, name: string) => Locator} The open windows whose title is so: another may hold the name inside. */
export const titled = (page, name) => windowsOf(page, name).filter({ has: page.locator(".window-header").filter({ hasText: name }) });
/** @type {(page: Page) => Locator} The figure a price's board asks for. */
export const priceOf = (page) => page.locator('.application input[type="number"]');

/** @type {(page: Page) => Promise<number>} Where the sidebar begins, its open tab counted. */
export const sidebarEdge = (page) => page.evaluate(() => Math.min(...[...document.querySelectorAll("#sidebar, #sidebar > *")].map((part) => part.getBoundingClientRect()).filter(({ width }) => width > 0).map(({ left }) => left)));

/** @type {(page: Page) => Promise<void>} Wait until the sidebar's fold or opening has run its course. */
export const sidebarStill = (page) => page.evaluate(async () => {
  const moves = document.querySelector("#sidebar")?.getAnimations({ subtree: true }) ?? [];
  await Promise.allSettled(moves.map((move) => move.finished));
});

/** The width each panel takes, what stands beside them, and the widest a seat is made, in pixels. */
const ROOM = { panel: 720, beside: 400, widest: 2560 };
/** @type {Map<Page, () => Promise<unknown>>} What puts each seat with a raised screen back as it was. */
const standing = new Map();

/**
 * Put a seat's raised screen down, if one still stands: after a walk, whatever became of it. A failure here is reported beside the walk's own and never in its place.
 * @param {Page} judge
 * @returns {Promise<void>}
 */
export async function putDown(judge) {
  const back = standing.get(judge);
  standing.delete(judge);
  const failed = await back?.().then(() => "", String);
  expect.soft(failed ?? "", "the screen is put down").toBe("");
}

/**
 * Raise the screen on these pages, each with room to stand in view, and answer what puts the seat back as it was.
 * @param {Page} judge
 * @param {number[]} pages
 * @returns {Promise<() => Promise<void>>}
 */
export async function raised(judge, pages) {
  const press = drawer(judge).locator('[data-action="raise"]');
  const view = judge.viewportSize();
  const width = Math.min(ROOM.widest, pages.length * ROOM.panel + ROOM.beside);
  const was = await putSetting(judge, "acks-extras", "judgeScreenPanels", pages);
  standing.set(judge, async () => {
    await judge.evaluate(() => /** @type {{ acksExtras: { judgeScreen: { lower: () => Promise<unknown> } } }} */ (/** @type {unknown} */ (globalThis)).acksExtras.judgeScreen.lower());
    await putSetting(judge, "acks-extras", "judgeScreenPanels", was);
    if (view) await judge.setViewportSize(view);
    await expect(press).toHaveAttribute("aria-expanded", "false");
  });
  if (view && view.width < width) await judge.setViewportSize({ ...view, width });
  if ((await press.getAttribute("aria-expanded")) !== "true") await press.click();
  await expect(press).toHaveAttribute("aria-expanded", "true");
  const lower = () => putDown(judge);
  await expect(drawer(judge).locator("[data-open]")).toHaveCount(pages.length);
  // Only a world without the pages blocks the walk: a page it holds and does not draw is a fault.
  if ((await printed(judge, "judgeScreen", `p${String(pages[0])}`)) === null) {
    await lower();
    blocked("needs import: the Judges Screen Inserts");
  }
  await expect(drawer(judge).getByText(S("noPage"))).toHaveCount(0);
  return lower;
}

/** @type {(page: Page, id: string) => Promise<void>} Take the first draw of a table to the chat. */
export const draws = (page, id) => page.evaluate(async (at) => {
  const { game } = /** @type {{ game: { tables: { get: (id: string) => { draw: () => Promise<unknown> } | undefined } } }} */ (/** @type {unknown} */ (globalThis));
  await game.tables.get(at)?.draw();
}, id);

/** @type {(page: Page, uuid: string) => Promise<void>} Everyone in a fight throws initiative anew. */
export const throwsInitiative = (page, uuid) => page.evaluate(async (at) => {
  const { fromUuidSync: found } = /** @type {{ fromUuidSync: (uuid: string) => { rollInitiative: (ids: string[]) => Promise<unknown>, combatants: { contents: { id: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  const fight = found(at);
  await fight.rollInitiative(fight.combatants.contents.map(({ id }) => id));
}, uuid);

/**
 * The tables a chosen character is not enough for: they work on a wall's door, on a rider with its mount, or on a fight that has begun.
 */
export const NEEDY = Object.freeze({
  door: BLOCKS.filter(({ tool }) => tool === "door").map(({ id }) => id),
  mount: BLOCKS.filter(({ tool }) => tool === "mount").map(({ id }) => id),
  count: BLOCKS.filter(({ tool }) => tool === "initiative").map(({ id }) => id),
});

/** @type {(page: Page, hero: string) => Promise<Seen>} */
const seen = (page, hero) => page.evaluate((uuid) => {
  const { game, foundry: api, fromUuidSync } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  const frames = [...api.applications.instances.values()].filter((app) => app.hasFrame && app.rendered).map(({ id, tabGroups }) => [id, tabGroups]);
  const fights = game.combats.contents.map(({ id, round, turn, turns }) => [id, round, turn, turns.length]);
  return {
    said: [...document.querySelectorAll("#notifications .notification")].map((at) => at.textContent.trim()),
    marks: JSON.stringify([frames, fights, game.messages.size, game.time.worldTime, [...fromUuidSync(uuid)?.statuses ?? []], document.querySelectorAll('[data-action="dropPick"]').length]),
  };
}, hero);

/** @type {(page: Page, hero: string) => Promise<Seen>} What is seen once two looks a moment apart agree and no window is still waiting on its tables. */
async function settled(page, hero) {
  const looks = [await seen(page, hero)];
  await expect.poll(async () => {
    looks.push(await seen(page, hero));
    return looks.at(-1)?.marks === looks.at(-2)?.marks && await page.locator(".acks-extras-rules-pending").count() === 0;
  }, { intervals: [200], timeout: 60_000 }).toBe(true);
  return seen(page, hero);
}

/** @type {(page: Page) => Promise<void>} Close what a press opened, clear its notices and drop the modifier it picked. */
async function cleared(page) {
  await closeAll(page);
  await page.evaluate(() => {
    const { ui } = /** @type {{ ui: { notifications: { clear: () => void } } }} */ (/** @type {unknown} */ (globalThis));
    ui.notifications.clear();
  });
  const picks = page.locator('#acks-extras-judge-screen [data-action="dropPick"]');
  while (await picks.count() > 0) {
    const held = await picks.count();
    await picks.first().click();
    await expect(picks).toHaveCount(held - 1);
  }
}

/**
 * Press a spot and say how it went: "" where it was answered by a card, a window, a pick, a mark or a turn, and otherwise what is wrong.
 * @param {Page} page
 * @param {Locator} spot
 * @param {string} hero the chosen character
 * @param {(string | RegExp)[]} refused what the module says where a press did not work
 * @returns {Promise<string>}
 */
export async function pressed(page, spot, hero, refused) {
  await cleared(page);
  const before = await settled(page, hero);
  await spot.click();
  const isAnswered = await expect.poll(async () => {
    const now = await seen(page, hero);
    return now.marks !== before.marks || now.said.length > 0;
  }, { timeout: 10_000 }).toBe(true).then(() => true, () => false);
  const { said } = await settled(page, hero);
  const wrong = said.filter((words) => refused.some((one) => (typeof one === "string" ? words.includes(one) : one.test(words))));
  await cleared(page);
  if (wrong.length > 0) return wrong.join("; ");
  return isAnswered ? "" : "nothing happened";
}

/** @type {(page: Page) => Promise<{ general: string[], covers: { book: string, src: string }[] }>} The pictures the world's imports cut for the players' side. */
export const pictures = (page) => page.evaluate(async () => {
  /** @typedef {{ loadArt: () => Promise<unknown>, artOf: (kind: string) => string, generalArt: () => { src: string }[] }} Art */
  const { loadArt, artOf, generalArt } = /** @type {Art} */ (/** @type {unknown} */ (await import("/modules/acks-extras/scripts/lib/scene-art.mjs")));
  await loadArt();
  const covers = ["ax1", "ax2", "ax3", "ax4", "ax5", "ax6"].map((book) => ({ book, src: artOf(`cover-${book}`) })).filter(({ src }) => src !== "");
  return { general: generalArt().map(({ src }) => src), covers };
});

/** @type {(book: string) => object} The mark of a scene an adventure's import made. */
export const fromBook = (book) => ({ flags: { "acks-extras": { cookbook: { book } } } });

/** @type {(page: Page) => Locator} The art on a player's window. */
export const artOn = (page) => page.locator("#acks-extras-judge-screen-art");

/** @type {(page: Page) => Promise<{ share: number, src: string, isLifted: boolean, isOpen: boolean, isClear: boolean }>} How much of a player's window the art takes, its picture, whether the hotbar stands above it, whether the pointer goes through it, and whether it is clear of the sidebar and the line chat is typed on. */
export const artSeen = (page) => page.evaluate(() => {
  const art = document.querySelector("#acks-extras-judge-screen-art");
  const box = art?.getBoundingClientRect();
  if (!art || !box) return { share: 0, src: "", isLifted: false, isOpen: false, isClear: false };
  const bar = document.querySelector("#hotbar")?.getBoundingClientRect();
  const beside = ["#chat-message", "#sidebar"].map((part) => document.querySelector(part)?.getBoundingClientRect()).filter((part) => part !== undefined);
  const image = getComputedStyle(art.children[1] ?? art).backgroundImage;
  return {
    share: Math.round((100 * box.height) / window.innerHeight),
    src: decodeURI(/url\("(?<src>[^"]*)"\)/u.exec(image)?.groups?.["src"] ?? ""),
    isLifted: bar !== undefined && bar.bottom <= box.top + 1,
    isOpen: !art.contains(document.elementFromPoint(window.innerWidth / 2, box.top + box.height / 2)),
    isClear: beside.length === 2 && beside.every((part) => part.width === 0 || part.left >= box.right - 1 || part.bottom <= box.top + 1),
  };
});

/** @type {(place: string) => object} The mark of a scene that is a place's map, by the place's uuid. */
export const mapOf = (place) => ({ flags: { "acks-extras": { location: place } } });

/** @type {(page: Page, ids: string[]) => Promise<void>} Choose these tokens together. */
export const choose = (page, ids) => page.evaluate((all) => {
  /** @typedef {{ activate: () => void, releaseAll: () => void, get: (id: string) => { control: (how: object) => void } | undefined }} Tokens */
  const { canvas } = /** @type {{ canvas: { tokens: Tokens } }} */ (/** @type {unknown} */ (globalThis));
  canvas.tokens.activate();
  canvas.tokens.releaseAll();
  for (const id of all) canvas.tokens.get(id)?.control({ releaseOthers: false });
}, ids);

/** @type {(page: Page, scene: string) => Promise<string[]>} The fights a press began on a scene. */
export const fightsOn = (page, scene) => page.evaluate((id) => {
  const { game } = /** @type {{ game: { combats: { contents: { uuid: string, combatants: { contents: { sceneId: string }[] } }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.combats.contents.filter(({ combatants }) => combatants.contents.some(({ sceneId }) => sceneId === id)).map(({ uuid }) => uuid);
}, scene);

/** @type {(page: Page, uuid: string) => Promise<number>} Whose turn a fight stands at. */
export const turnOf = (page, uuid) => page.evaluate((at) => /** @type {{ fromUuidSync: (uuid: string) => { turn: number } }} */ (/** @type {unknown} */ (globalThis)).fromUuidSync(at).turn, uuid);

/** @type {(page: number) => number} How many tables of a page one press on its menu throws. */
export const thrownBy = (page) => BLOCKS.filter((one) => pageOf(one) === page && one.mode === "band").length;

/**
 * Count how often the type on the raised pages is sized from now on.
 * @param {Page} page
 * @returns {Promise<() => Promise<number>>} the count so far, once the window has drawn what it was asked to
 */
export async function typeSizings(page) {
  const sized = await drawer(page).evaluateHandle((el) => {
    const count = { times: 0 };
    new MutationObserver((list) => {
      count.times += list.filter(({ target }) => /** @type {Element} */ (target).matches("[data-page], [data-block]")).length;
    }).observe(el, { subtree: true, attributes: true, attributeFilter: ["style"] });
    return count;
  });
  // The sidebar's width is heard of a frame after it changes.
  return () => sized.evaluate(async (count) => {
    for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
    return count.times;
  });
}

/** @type {(at: Locator) => Promise<string[]>} The size of the type on each page, and of each note with a size of its own. */
export const typeSizes = (at) => at.locator("[data-page], [data-block]").evaluateAll((all) => all.map((el) => /** @type {HTMLElement} */ (el).style.getPropertyValue("--squeeze")));
