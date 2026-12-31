/**
 * What a spec does and reads through a seat's page, so the spec itself runs no
 * page code and names no wording.
 */
import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { timed } from "./clients.mjs";
import { ROOT } from "./env.mjs";
import { windowMeasure } from "./shot.mjs";
import { markOwn, ownPages, pageRefs, withoutRefs } from "../../scripts/lib/page-refs.mjs";
import { resolveLevelValue } from "../../scripts/lib/vocab.mjs";

let lang;
/** The module's own words, flat keys and the few nested ones alike. */
export function langFile() {
  return (lang ??= JSON.parse(fs.readFileSync(path.join(ROOT, "lang", "en.json"), "utf8")));
}

/** The text `key` shows, read off `lang/en.json`, with `data` filled in. Throws on a key that is not there. */
export function label(key, data = {}) {
  const text = langFile()[key] ?? key.split(".").reduce((at, part) => at?.[part], langFile());
  if (typeof text !== "string") throw new Error(`lang/en.json has no key ${key}`);
  return text.replaceAll(/\{(\w+)\}/gu, (whole, name) => data[name] ?? whole);
}

/** @type {(words: unknown) => string[]} */
const strings = (words) => (typeof words === "string" ? [words] : Object.values(words ?? {}).flatMap(strings));

/** Where the module's own strings name a page, as the page links read them. */
const OWN_PAGES = ownPages(strings(langFile()));

/** @type {(text: string) => string} A tooltip's text as a drawn window holds it: its pages stand as links under the group instead. */
export const tipWords = (text) => withoutRefs(markOwn(text, OWN_PAGES));

/** @type {(text: string) => string} A text as a window draws it: each page it names is a link, and reads as the link's name. */
export const drawnWords = (text) => pageRefs(text).toReversed().reduce((said, { start, end, label: name }) => said.slice(0, start) + name + said.slice(end), text);

/** @type {(text: string) => string | RegExp} What finds a text on a card or in a dialog that names a page: as it is written, or with its pages drawn as links. A text that names none is itself. */
export const pagedText = (text) => {
  const drawn = drawnWords(text);
  return drawn === text ? text : new RegExp([text, drawn].map((said) => said.split(/\s+/u).map((word) => RegExp.escape(word)).join(String.raw`\s+`)).join("|"), "iu");
};

/** @type {(text: string) => string} The pages a text names, as `data-pages` holds them on the figure whose tooltip named them. */
export const tipPages = (text) => pageRefs(text).map((ref) => ref.name).join("; ");

/** @type {(win: import("@playwright/test").Locator) => Promise<string[]>} Every tooltip of a window that still names a page, a key of the module's read as its words. */
export const tipsNamingPages = async (win) => {
  const tips = await win.locator("[data-tooltip], [data-tooltip-text]").evaluateAll((all) => all.map((el) => el.getAttribute("data-tooltip-text") ?? el.getAttribute("data-tooltip") ?? ""));
  return tips.map((tip) => (/^ACKS-[\w.-]+$/u.test(tip) ? label(tip) : tip)).filter((tip) => tipPages(tip) !== "");
};

/** @type {(page: import("@playwright/test").Page, uuid: string) => Promise<import("@playwright/test").Locator>} Open the sheet of the document at `uuid` and answer its window. */
export async function openSheet(page, uuid) {
  // Another seat's document reaches this page a moment after it is made.
  await page.waitForFunction(async (ref) => Boolean(await fromUuid(ref)), uuid);
  const id = await page.evaluate(async (ref) => {
    const doc = await fromUuid(ref);
    await doc.sheet.render({ force: true });
    return doc.sheet.id;
  }, uuid);
  const win = page.locator(`[id="${id}"]`);
  await expect(win).toBeVisible();
  await tablesRead(win);
  // One open already stays behind the windows opened since.
  await pressTitle(win);
  return win;
}

/** @type {(page: import("@playwright/test").Page) => import("@playwright/test").Locator} The windows open on a seat. */
export const frames = (page) => page.locator(".application:has(> .window-header)");

/** @type {(page: import("@playwright/test").Page) => { button: import("@playwright/test").Locator, contents: import("@playwright/test").Locator }} Foundry's own window of an Adventure: the button that imports it, and the lines of what it holds. */
export function coreImporter(page) {
  const win = frames(page).filter({ has: page.locator(".adventure-contents") });
  return { button: win.locator('footer button[type="submit"]'), contents: win.locator(".import-controls li, .import-controls label") };
}

/** @type {(win: import("@playwright/test").Locator, text: string) => Promise<void>} Press the line `text` of a window's header menu. */
export async function headerMenu(win, text) {
  await win.locator('[data-action="toggleControls"]').click();
  await win.page().locator(".context-item, .header-control").filter({ hasText: text }).filter({ visible: true }).click();
}

/** @type {(win: import("@playwright/test").Locator) => Promise<void>} Wait until a window holds no outline: a part that waits for its imported tables stands as one until they are read. */
export const tablesRead = (win) => expect(win.locator(".acks-extras-rules-pending")).toHaveCount(0, { timeout: 60_000 });

/** @type {(win: import("@playwright/test").Locator) => Promise<void>} Wait until a window is drawn the same half a second apart. */
export async function drawnOut(win) {
  await expect.poll(async () => {
    const drawn = await win.innerHTML();
    await win.page().waitForTimeout(500);
    return drawn === await win.innerHTML();
  }).toBe(true);
}

/** @type {(control: import("@playwright/test").Locator, button?: "left" | "right") => Promise<void>} Press a control as a hand does, a greyed one too: it still takes a press, and Playwright alone would wait for it to come alive. */
export async function pressIt(control, button = "left") {
  await expect(control).toBeVisible();
  // One window builds a large list and holds the page for about fifteen seconds.
  await control.click({ button, timeout: 60_000, force: (await control.getAttribute("aria-disabled")) === "true" });
}

/** @type {(control: import("@playwright/test").Locator, button?: "left" | "right") => Promise<import("@playwright/test").Locator>} Press `control`, with the right button where asked, and answer the window it opens: the one frame its page did not hold before. Told by the frame and not by a count, since an answered window leaves its page a moment after the press. */
export async function opens(control, button = "left") {
  const page = control.page();
  // The window that holds the control may still be on its way, and is not the one it opens.
  await expect(control).toBeVisible();
  await frames(page).evaluateAll((all) => {
    for (const el of all) el.dataset.e2eSeen = "";
  });
  await pressIt(control, button);
  const opened = page.locator(".application:has(> .window-header):not([data-e2e-seen])");
  await expect(opened).toHaveCount(1, { timeout: 60_000 });
  return page.locator(`[id="${await opened.getAttribute("id")}"]`);
}

/** @type {(list: import("@playwright/test").Locator, name: string) => import("@playwright/test").Locator} The choices of a socket's list with this whole name, a variant's behind its family's: another's may only begin with the same word. */
export const choiceNamed = (list, name) => list.locator("li").filter({ has: list.page().locator(".acks-extras-bucket__name").filter({ hasText: new RegExp(`^\\s*(?:[^,]+, )?${RegExp.escape(name)}\\s*$`, "u") }) }).getByRole("radio");

/** @type {(field: import("@playwright/test").Locator, want: string | { label: string } | { index: number }) => Promise<unknown>} Pick from a drop down, or from the list of the socket that stands in its place where it picks documents. */
export async function pickFrom(field, want) {
  const socket = field.locator("xpath=following-sibling::*[1][contains(@class, 'acks-extras-pick-socket')]");
  // The socket is put in a moment after its window is drawn, and hides the list.
  await expect.poll(async () => await socket.count() > 0 || await field.isVisible()).toBe(true);
  if (!(await socket.count())) return field.selectOption(want);
  const find = () => field.evaluate((/** @type {HTMLSelectElement} */ el, wanted) => {
    const all = [...el.options];
    const told = typeof wanted === "string" ? { value: wanted } : wanted;
    const option = "index" in told ? all[told.index] : all.find((one) => ("label" in told ? one.label.trim() === told.label : one.value === told.value));
    return option ? { value: option.value, held: option.selected, place: all.filter((one) => one.value && !one.disabled).indexOf(option) } : null;
  }, want);
  // A window may read the library before it offers anything.
  await expect.poll(find, { message: "the socket offers it" }).not.toBeNull();
  const at = await find();
  if (!at || at.held) return at;
  if (at.value) {
    const list = await opens(socket.locator('[data-action="socketList"]'));
    await list.locator('input[name="choice"]').nth(at.place).check();
    await list.locator('[data-action="ok"]').click();
    await expect(list).toHaveCount(0);
  } else await socket.locator('[data-action="socketClear"]').click();
  return at;
}

/** @type {(socket: import("@playwright/test").Locator, uuid: string) => Promise<void>} Fill a socket with a document from its list. */
export async function fillSocket(socket, uuid) {
  const list = await opens(socket.locator('[data-action="socketList"]'));
  await list.locator(`input[name="choice"][value="${uuid}"]`).check();
  await list.locator('[data-action="ok"]').click();
  await expect(list).toHaveCount(0);
}

/** Close a window by its header: windows overlap, and an overlapped control cannot be pressed. */
export async function shut(win) {
  await win.locator('[data-action="close"]').first().click();
  await expect(win).toHaveCount(0);
}

/** @type {(page: import("@playwright/test").Page) => Promise<import("@playwright/test").Locator>} The buttons of the module's settings menus, as Game Settings lists them under the module's tab. */
export async function settingsMenus(page) {
  await (await sidebarTab(page, "settings")).locator('[data-app="configure"]').click();
  await page.locator('nav [data-tab="acks-extras"]').first().click();
  return page.locator('button[data-key^="acks-extras."]');
}

/** A window's drag corner, which core marks by its class alone. */
export const corner = (/** @type {import("@playwright/test").Locator} */ win) => win.locator(":scope > .window-resize-handle");

/** @type {(win: import("@playwright/test").Locator) => Promise<void>} A window without a frame has its close button alone and no corner, and moves by a free space of its page. */
export async function loose(win) {
  await expect(corner(win)).toHaveCount(0);
  await expect(win.locator(":scope > .window-header > button:visible")).toHaveCount(1);
  const was = await win.boundingBox();
  const { mouse } = win.page();
  // The page's own margin, inside its left edge, takes no press.
  await mouse.move(was.x + 4, was.y + was.height / 2);
  await mouse.down();
  await mouse.move(was.x + 44, was.y + was.height / 2, { steps: 5 });
  await mouse.up();
  const now = await win.boundingBox();
  expect(now.x).toBeGreaterThan(was.x);
}

/** @type {(win: import("@playwright/test").Locator) => Promise<void>} A settings menu keeps the frame where it shows what is in the world; each kind is checked by its own. */
export const framedOrLoose = async (win) => ((await corner(win).count()) ? resizes : loose)(win);

/** @typedef {{ x: number, y: number, width: number, height: number }} Box where something is drawn */

/**
 * A window's drag corner is shown, nothing covers it, and a real pointer on it makes the window larger.
 * @param {import("@playwright/test").Locator} win
 */
export async function resizes(win) {
  const handle = corner(win);
  await expect(handle).toBeVisible();
  await handle.click({ trial: true });
  const [was, at] = /** @type {[Box, Box]} */ ([await win.boundingBox(), await handle.boundingBox()]);
  const { mouse } = win.page();
  await mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await mouse.down();
  await mouse.move(at.x + 60, at.y + 70, { steps: 20 });
  await mouse.up();
  const now = /** @type {Box} */ (await win.boundingBox());
  expect(now.width + now.height).toBeGreaterThan(was.width + was.height);
}

/** The `[kind, type]` of every sheet this module draws for a document of its own (`module.json`), and the system's character, monster, item, spell and ability. */
export function sheetTypes() {
  const { documentTypes: declared } = /** @type {{ documentTypes: Record<string, Record<string, unknown> | undefined> }} */ (JSON.parse(fs.readFileSync(path.join(ROOT, "module.json"), "utf8")));
  const own = ["Actor", "Item"].flatMap((kind) => Object.keys(declared[kind] ?? {}).map((type) => [kind, `acks-extras.${type}`]));
  return [["Actor", "character"], ["Actor", "monster"], ["Item", "item"], ["Item", "spell"], ["Item", "ability"], ...own];
}

/**
 * Press a window's tab, its group first where the window groups its tabs down the side, until the window shows it. A sheet draws
 * its column of groups just after it opens and hides its tabs with it, so one look at the window can fall between the two.
 * @param {import("@playwright/test").Locator} win
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function tab(win, id) {
  const tabs = win.locator(`[data-action="tab"][data-tab="${id}"]`);
  // A column of groups folded to icons keeps its page buttons, out of sight: a user presses the tab in view.
  const seen = tabs.filter({ visible: true }).first();
  const group = win.locator(`[data-action="openTabGroup"][data-tabs~="${id}"]`);
  const press = { timeout: 5000 };
  await expect(async () => {
    if ((await group.count()) > 0 && (await group.getAttribute("aria-pressed", press)) !== "true") await group.click(press);
    const inView = await seen.isVisible();
    if (inView) await seen.click(press);
    await expect(inView ? seen : tabs.first()).toHaveClass(/(?:^|\s)active(?:\s|$)/u, { timeout: 500 });
  }).toPass({ timeout: 30_000 });
}

/** @type {(win: import("@playwright/test").Locator, selector: string) => Promise<import("@playwright/test").Locator>} Turn a tabbed window to the page that holds a control, and answer the control. */
export async function reach(win, selector) {
  const control = win.locator(selector).first();
  await control.waitFor({ state: "attached" });
  const page = await control.evaluate((el) => /** @type {HTMLElement | null} */ (el.closest(".tab[data-tab]"))?.dataset["tab"] ?? "");
  if (page && !(await control.isVisible())) await tab(win, page);
  return control;
}

/** @type {(sheet: import("@playwright/test").Locator, mode: string) => Promise<void>} Set how a party travels, on the page that holds the choice. */
export async function travelMode(sheet, mode) {
  await tab(sheet, "mode");
  await sheet.locator('select[name="travel.mode"]').selectOption(mode);
}

/** @type {(win: import("@playwright/test").Locator) => Promise<string[]>} The pages a tabbed window has a tab for. A page this document has no use for is drawn empty and has none; one that holds something and has none is a fault. */
export async function pagesOffered(win) {
  // Found and read in one step: a redraw in between would leave each page found off the window, and its tab with it.
  const pages = await win.evaluate((root) => [...root.querySelectorAll('.tab[data-group="primary"][data-tab]:not(nav *)')].map((page) => {
    const id = page.getAttribute("data-tab") ?? "";
    const offered = Boolean(page.closest(".application")?.querySelector(`[data-action="tab"][data-tab="${id}"], [data-action="openTabGroup"][data-tabs~="${id}"]`));
    return { id, offered, holds: page.textContent.trim() !== "" || page.querySelector("input, select, button, img") !== null };
  }));
  expect(pages.filter(({ offered, holds }) => holds && !offered).map(({ id }) => id), "pages that hold something and have no tab").toEqual([]);
  return pages.filter(({ offered }) => offered).map(({ id }) => id);
}

/** @type {(win: import("@playwright/test").Locator) => import("@playwright/test").Locator} The page a tabbed window shows. */
export const shownPage = (win) => win.locator('.tab[data-group="primary"].active');

/**
 * Open every page of a tabbed window at the size it stands at, and answer what each hides or breaks:
 * the faults of the window rules, every control that has to be scrolled to, and every row with one-line and two-line entries.
 * The window is left on the page it stood on.
 * @param {import("@playwright/test").Locator} win
 * @returns {Promise<string[]>}
 */
export async function pagesHiding(win) {
  /** @type {string[]} */
  const found = [];
  const [stood] = await shownPage(win).evaluateAll((all) => all.map((page) => page.getAttribute("data-tab") ?? ""));
  for (const id of await pagesOffered(win)) {
    await tab(win, id);
    const { faults, notes } = await windowMeasure(win);
    found.push(...[...faults, ...notes.filter((note) => /^(?:below the fold|uneven lines)/u.test(note))].map((what) => `${id}: ${what}`));
  }
  if (stood) await tab(win, stood);
  return found;
}

/** @type {(within: import("@playwright/test").Locator) => import("@playwright/test").Locator} The window something lies in, or a window itself. */
const windowAround = (within) => within.locator("xpath=ancestor-or-self::*[contains(concat(' ', normalize-space(@class), ' '), ' application ')]").last();

/** @type {(win: import("@playwright/test").Locator) => Promise<{ x: number, y: number, ahead: boolean }>} A spot of a window's title bar that a pointer reaches and no button takes, and whether the window stands ahead of all others already. */
async function titleSpot(win) {
  const found = await win.evaluate((el) => {
    const depth = (/** @type {Element} */ at) => Number(getComputedStyle(at).zIndex) || 0;
    const ahead = [...document.querySelectorAll(".application:has(> .window-header)")].every((other) => other === el || depth(other) < depth(el));
    const box = el.querySelector(":scope > .window-header")?.getBoundingClientRect();
    if (!box) return null;
    for (const down of [0.5, 0.2, 0.8]) {
      for (let x = box.left + 6; x < box.right; x += 8) {
        const y = box.top + box.height * down;
        const hit = document.elementFromPoint(x, y);
        if (hit && el.contains(hit) && !hit.closest("button, a, input, select, [data-action]")) return { x, y, ahead };
      }
    }
    return null;
  });
  if (!found) throw new Error("another window lies over the whole title bar, so nobody can reach this one");
  return found;
}

/** @type {(within: import("@playwright/test").Locator) => Promise<void>} Bring the window something lies in ahead of the others by a press on its title bar; one that is ahead needs none. */
export async function pressTitle(within) {
  const win = windowAround(within);
  const { x, y, ahead } = await titleSpot(win);
  if (!ahead) await win.page().mouse.click(x, y);
}

/** @type {(win: import("@playwright/test").Locator, across: number) => Promise<void>} Drag a window by its title bar, so far to the right or, below 0, to the left; it stops at the edge of the screen. */
export async function dragTitle(win, across) {
  const { x, y } = await titleSpot(win);
  const page = win.page();
  const { mouse } = page;
  // Past the edge of the screen a pointer says nothing to the page.
  const edge = (page.viewportSize()?.width ?? Infinity) - 2;
  await mouse.move(x, y);
  await mouse.down();
  await mouse.move(Math.max(2, Math.min(edge, x + across)), y, { steps: 12 });
  await mouse.up();
}

/**
 * Press the sidebar's tab `id`, and answer that tab's panel. A window that lies over it is the module's fault, and fails the press.
 * @param {import("@playwright/test").Page} page
 * @param {string} id
 */
export async function sidebarTab(page, id) {
  // A press on the tab that is open already folds the sidebar away.
  if (!await page.locator(`#sidebar:has(#sidebar-content.expanded) #sidebar-tabs [data-tab="${id}"].active`).count()) await page.locator(`#sidebar-tabs [data-tab="${id}"]`).click();
  return page.locator(`#${id}`);
}

/** @type {(page: import("@playwright/test").Page) => Promise<import("@playwright/test").Locator>} Turn the sidebar's Placeables tab to the Regions of the viewed scene, and answer it. */
export async function regionList(page) {
  const panel = await sidebarTab(page, "placeables");
  await panel.locator('[data-action="tab"][data-tab^="region"]').click();
  return panel;
}

/**
 * Press an entry of a row's right-click menu, and wait until the menu has folded away.
 * A press on the page while it folds starts a second closing in core, which takes away the next menu.
 * @param {import("@playwright/test").Page} page
 * @param {import("@playwright/test").Locator} row
 * @param {string} entry the whole text of the entry
 */
export async function pressMenu(page, row, entry) {
  await row.click({ button: "right" });
  const menu = page.locator("#context-menu");
  await menu.getByText(entry, { exact: true }).click();
  await expect(menu, `the menu closes after ${entry}`).toHaveCount(0);
}

/** @type {(page: import("@playwright/test").Page, id: string) => Promise<import("@playwright/test").Locator>} Open the window of a Region of the viewed scene by **Edit** on its right-click menu in the sidebar, the one way to a locked one. */
export async function openRegion(page, id) {
  const list = await regionList(page);
  await list.locator(`.placeable-entry[data-entry-id="${id}"]`).click({ button: "right" });
  const menu = page.locator("#context-menu");
  const win = await opens(menu.getByText(await coreLabel(page, "SIDEBAR.Edit"), { exact: true }));
  await expect(menu).toHaveCount(0);
  return win;
}

/** @type {(page: import("@playwright/test").Page) => Promise<void>} Fold the sidebar away by the arrow under its tabs. */
export async function foldSidebar(page) {
  const open = page.locator("#sidebar:has(#sidebar-content.expanded)");
  if (await open.count()) await open.locator('[data-action="toggleState"]').click();
  await expect(open).toHaveCount(0);
}

/** The module's version in the tree the walks run from, as an import stamps it on what it writes. */
export const moduleVersion = () => /** @type {{ version: string }} */ (JSON.parse(fs.readFileSync(path.join(ROOT, "module.json"), "utf8"))).version;

/** @typedef {{ game: { time: { worldTime: number, advance: (by: number) => Promise<number> } }, acksExtras: { lib: { worldTime: { nextMonthStart: (at: number) => number, secondsPerDay: () => number, clockReading: () => { hour: number, hoursPerDay: number, secondsPerHour: number } | null, secondsToNextDawn: (reading: object, calendar: { secondsPerHour: number }) => number } } } }} Clock the game clock and the module's reading of the world calendar's months */

/** @type {(page: import("@playwright/test").Page, n: number) => Promise<void>} Move the game clock to the start of the world calendar's next month, `n` times over. */
export const advanceMonths = (page, n) => page.evaluate(async (months) => {
  const { game, acksExtras } = /** @type {Clock} */ (/** @type {unknown} */ (globalThis));
  for (let i = 0; i < months; i++) await game.time.advance(acksExtras.lib.worldTime.nextMonthStart(game.time.worldTime) - game.time.worldTime);
}, n);

/** @type {(value: unknown, least: number) => number | undefined} The first class level, of the fourteen, at which a value of an imported row reaches `least`. */
export const levelReaching = (value, least) => Array.from({ length: 14 }, (_, at) => at + 1).find((level) => (resolveLevelValue(value, level) ?? 0) >= least);

/** @type {(page: import("@playwright/test").Page) => Promise<void>} Move the game clock one day of the world calendar on, as the party sheet's **+1 day** does. */
export const advanceDay = (page) => page.evaluate(async () => {
  const { game, acksExtras } = /** @type {Clock} */ (/** @type {unknown} */ (globalThis));
  await game.time.advance(acksExtras.lib.worldTime.secondsPerDay());
});

/** @type {(page: import("@playwright/test").Page, hour: number) => Promise<void>} Move the game clock on to the next time the world calendar reads `hour` on the stroke; one that reads it now stays. */
export const advanceToHour = (page, hour) => page.evaluate(async (want) => {
  const { game, acksExtras } = /** @type {Clock} */ (/** @type {unknown} */ (globalThis));
  const now = acksExtras.lib.worldTime.clockReading();
  if (!now) throw new Error("the world keeps no clock");
  // The module's wait for its dawn, asked for another hour: the minutes an earlier test left are counted, and on the stroke it is a whole day.
  await game.time.advance(acksExtras.lib.worldTime.secondsToNextDawn({ ...now, dawn: want }, now) % (now.hoursPerDay * now.secondsPerHour));
}, hour);

/** @typedef {{ fromUuid: (uuid: string) => Promise<object>, acksExtras: { classes: { templates: { materializeTemplates: (cls: object, rows: object[]) => Promise<unknown> } } } }} Printed */

/** @type {(page: import("@playwright/test").Page, uuid: string, rows: object[]) => Promise<void>} Write printed rows as a class's starting templates, as an import does once it has read them off a page. */
export const printTemplates = (page, uuid, rows) => page.evaluate(async ([id, printed]) => {
  const { fromUuid, acksExtras } = /** @type {Printed} */ (/** @type {unknown} */ (globalThis));
  await acksExtras.classes.templates.materializeTemplates(await fromUuid(id), printed);
}, /** @type {[string, object[]]} */ ([uuid, rows]));

/** The open dialog that shows `text`, its pages linked or not. Foundry gives a dialog no accessible name, so it is found by what it says. */
export function dialog(/** @type {import("@playwright/test").Page} */ page, /** @type {string | RegExp} */ text) {
  return page.getByRole("dialog").filter({ hasText: typeof text === "string" ? pagedText(text) : text });
}

/** The newest chat card that shows `text`, its pages linked or not, in the chat tab this opens. */
export async function card(page, text) {
  await page.evaluate(() => { ui.sidebar.changeTab("chat", "primary"); ui.sidebar.expand(); });
  return page.locator("#chat [data-message-id]").filter({ hasText: typeof text === "string" ? pagedText(text) : text }).last();
}

/** @type {(page: import("@playwright/test").Page, text?: string) => Promise<number>} How many of the world's chat messages hold `text`. */
export const cardsHolding = (page, text = "") => page.evaluate((wanted) => {
  const { game } = /** @type {{ game: { messages: { contents: { content: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.messages.contents.filter(({ content }) => content.includes(wanted)).length;
}, text);

/** @type {(page: import("@playwright/test").Page, key: string) => Promise<string>} What core's own lang key `key` shows on this seat, for a control of core's that has no hook but its words. */
export const coreLabel = (page, key) => page.evaluate((k) => /** @type {{ game: { i18n: { localize: (key: string) => string } } }} */ (/** @type {unknown} */ (globalThis)).game.i18n.localize(k), key);

/**
 * How many parts the glyph named `name` on the token `tokenId` draws on this seat, 0 without one.
 * @param {import("@playwright/test").Page} page
 * @param {string} tokenId
 * @param {string} name
 * @returns {Promise<number>}
 */
export const glyphParts = (page, tokenId, name) => page.evaluate(([id, glyph]) =>
  canvas.tokens?.get(id)?.children.find((child) => child.name === glyph)?.children.length ?? 0, [tokenId, name]);

/** @type {(page: import("@playwright/test").Page, sceneId: string) => Promise<void>} Wait until the seat's canvas shows the scene and is done drawing it. */
const onCanvas = (page, sceneId) => expect.poll(() => page.evaluate(([id]) => canvas.ready && !canvas.loading && canvas.scene?.id === id, [sceneId]), { timeout: 30_000 }).toBe(true);

/** @type {(box: import("@playwright/test").Locator) => Promise<void>} Wait until a box has kept its height for ten drawn frames: a slow seat may take longer over an unfolding than any fixed time. */
const steady = (box) => box.evaluate(async (el) => {
  let [height, kept] = [-1, 0];
  while (kept < 10) {
    await new Promise(requestAnimationFrame);
    const now = el.getBoundingClientRect().height;
    kept = now === height ? kept + 1 : 0;
    height = now;
  }
});

/**
 * View the scene `sceneId` as the seat's own user does, a Judge from the Scenes tab's context menu and a player from the scene's card in the navigation bar,
 * and answer once its canvas holds the scene's tokens and the menu is gone: the
 * menu closes with an animation after the view, and a press on the canvas
 * while it is still closing only closes it. A scene the canvas already shows
 * is answered at once: core's menu offers no View for it.
 * @param {import("@playwright/test").Page} page
 * @param {string} sceneId
 */
export async function viewScene(page, sceneId) {
  await page.waitForFunction(() => !canvas.loading);
  if (await page.evaluate(([id]) => canvas.ready && canvas.scene?.id === id, [sceneId])) return;
  if (!(await page.evaluate(() => /** @type {{ game: { user: { isGM: boolean } } }} */ (/** @type {unknown} */ (globalThis)).game.user.isGM))) {
    const inBar = page.locator(`#scene-navigation [data-scene-id="${sceneId}"][data-action="viewScene"]`);
    if (!(await inBar.isVisible())) await page.locator('#scene-navigation [data-action="toggleExpand"]').click();
    await inBar.click();
    await onCanvas(page, sceneId);
    if (await page.locator("#scene-navigation.expanded").count()) await page.locator('#scene-navigation [data-action="toggleExpand"]').click();
    return;
  }
  const directory = await sidebarTab(page, "scenes");
  const entry = directory.locator(`[data-entry-id="${sceneId}"]`);
  const search = directory.locator('input[type="search"]');
  // A scene filed in a closed folder is found as a person finds it: the search opens the folder.
  const filed = !(await entry.isVisible());
  if (filed) {
    await search.fill(await page.evaluate((id) => {
      const { game: world } = /** @type {{ game: { scenes: { get: (id: unknown) => { name: string } | undefined } } }} */ (/** @type {unknown} */ (globalThis));
      return world.scenes.get(id)?.name ?? "";
    }, sceneId));
  }
  await entry.click({ button: "right" });
  const view = page.locator("#context-menu").getByText(await coreLabel(page, "SCENE.View"), { exact: true });
  await expect(view).toBeVisible();
  // Core leaves a menu open that is pressed while it still unfolds.
  await steady(page.locator("#context-menu"));
  // The press answers only once the scene has begun to draw, which a server without a graphics card takes long over.
  await view.click({ timeout: 60_000 });
  if (filed) await search.fill("");
  await onCanvas(page, sceneId);
  // Core may still leave its menu open over the drawn scene: a person puts it away with Escape.
  const menu = page.locator("#context-menu");
  await expect(menu).toHaveCount(0, { timeout: 5000 }).catch(() => page.keyboard.press("Escape"));
  await expect(menu).toHaveCount(0);
}

/**
 * Run `act` and answer once the canvas draw it set off is done. Core's
 * `canvasReady` fires before the draw's last await and `loading` drops after
 * it; a scene deleted under a draw ends the draw on a level that is gone, with
 * a page error.
 */
export async function redrawn(page, act) {
  await page.evaluate(() => {
    globalThis.e2eDrawn = false;
    Hooks.once("canvasReady", () => { globalThis.e2eDrawn = true; });
  });
  await act();
  await expect.poll(() => page.evaluate(() => globalThis.e2eDrawn && !canvas.loading), { timeout: 30_000 }).toBe(true);
}

/**
 * Expect on whether a seat may see the sheet of the document at `uuid`, as
 * `{ found, visible }`: asked as core's render asks it (`isVisible`), never by
 * a render, which a refusal turns into a console warning.
 */
export function sheetSight(page, uuid) {
  return expect.poll(() => page.evaluate(async (ref) => {
    const doc = await fromUuid(ref);
    return { found: Boolean(doc), visible: doc?.sheet.isVisible ?? null };
  }, uuid));
}

/** Expect on a stored value, asked until it holds: `await stored(judge, uuid, "system.hp.value").toBe(3)`. A missing document or path reads null. */
export function stored(page, uuid, at) {
  return expect.poll(() => page.evaluate(async ([ref, key]) => foundry.utils.getProperty((await fromUuid(ref))?._source ?? {}, key) ?? null, [uuid, at]));
}

/** @type {(page: import("@playwright/test").Page, uuid: string) => Promise<string>} Everything stored of a document, its embedded ones included, to compare with itself later. */
export const wholeOf = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid: read } = /** @type {{fromUuid: (uuid: string) => Promise<{toObject: () => object}>}} */ (/** @type {unknown} */ (globalThis));
  return JSON.stringify((await read(ref)).toObject());
}, uuid);

/** @type {(page: import("@playwright/test").Page, uuid: string) => Promise<void>} Delete a document, as a Judge at another window would while this one goes on. */
export const removeDoc = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid: read } = /** @type {{fromUuid: (uuid: string) => Promise<{delete: () => Promise<unknown>}>}} */ (/** @type {unknown} */ (globalThis));
  await (await read(ref)).delete();
}, uuid);

/** @type {(page: import("@playwright/test").Page, uuid: string, data: object) => Promise<string>} What this seat's own write to a document is refused with: "permission" where the server refuses the seat, another failure's own words, empty where the write goes through. */
export const refusedWrite = (page, uuid, data) => page.evaluate(async ([ref, change]) => {
  const { fromUuid: read } = /** @type {{fromUuid: (uuid: string) => Promise<{id: string, update: (data: object) => Promise<unknown>}>}} */ (/** @type {unknown} */ (globalThis));
  const doc = await read(ref);
  const refusal = (/** @type {unknown} */ said) => String(said).includes("lacks permission to update") && String(said).includes(doc.id);
  // The server's refusal of this one document is the answer asked for, so its own line stays out of the log every test is held to; any other error still reaches it.
  const { error } = console;
  console.error = (...said) => {
    if (said.every((one) => !refusal(one))) error(...said);
  };
  try {
    return await doc.update(change).then(() => "", (/** @type {unknown} */ error_) => (refusal(error_) ? "permission" : String(error_)));
  } finally {
    console.error = error;
  }
}, /** @type {[string, object]} */ ([uuid, data]));

/** @type {(page: import("@playwright/test").Page, uuid: string, to: { x: number, y: number }) => Promise<void>} Walk a token to a point of its scene, whether or not this seat views it. */
export const walkToken = (page, uuid, to) => page.evaluate(async ([ref, at]) => {
  const { fromUuid: read } = /** @type {{fromUuid: (uuid: string) => Promise<{update: (data: object) => Promise<unknown>}>}} */ (/** @type {unknown} */ (globalThis));
  await (await read(ref)).update(at);
}, /** @type {[string, { x: number, y: number }]} */ ([uuid, to]));

/** The rows of `indexRows` and `actorRows`, for the documents named `documentName`. */
const typeRows = (page, documentName, type, fields) => page.evaluate(async ([name, kind, paths]) => {
  const row = (src, uuid, pack) => ({ uuid, name: src.name, pack, at: Object.fromEntries(paths.map((p) => [p, foundry.utils.getProperty(src, p) ?? null])) });
  const rows = game.collections.get(name).filter((d) => d.type === kind).map((d) => row(d._source, d.uuid, null));
  for (const pack of game.packs.filter((p) => p.metadata.packageType === "world" && p.documentName === name)) {
    for (const e of await pack.getIndex({ fields: ["type", ...paths] })) if (e.type === kind) rows.push(row(e, e.uuid, pack.collection));
  }
  return rows;
}, [documentName, type, fields]);

/**
 * Every Item of `type` the world holds, in its Items directory (`pack` null) and
 * in each world Item pack (`pack` its collection id), as `{ uuid, name, pack, at }`,
 * where `at` maps each stored path in `fields` to its value or null. It finds
 * which entry carries a figure without opening every pack's sheets.
 */
export const indexRows = (page, type, fields = []) => typeRows(page, "Item", type, fields);

/** @type {(page: import("@playwright/test").Page, type: string, fields?: string[]) => Promise<{ uuid: string, name: string, pack: string | null, at: Record<string, unknown> }[]>} Every Actor of `type` the world holds, in its Actors directory and in each world Actor pack, as `indexRows` gives Items. */
export const actorRows = (page, type, fields = []) => typeRows(page, "Actor", type, fields);

/** @typedef {{ uuid: string, documentName: string, name?: string, content?: string }} Named a world document, as `tagged` reads one */

/** @type {(page: import("@playwright/test").Page, tag: string) => Promise<{ uuid: string, kind: string }[]>} Every world document whose name or chat text carries `tag`. */
export function tagged(page, tag) {
  return page.evaluate((own) => {
    const { game } = /** @type {{ game: Record<"items" | "folders" | "tables" | "messages", Named[]> }} */ (/** @type {unknown} */ (globalThis));
    return [game.items, game.folders, game.tables, game.messages].flatMap((set) => set
      .filter((doc) => `${doc.name ?? ""} ${doc.content ?? ""}`.includes(own)).map((doc) => ({ uuid: doc.uuid, kind: doc.documentName })));
  }, tag);
}

/** Expect on a world or client setting's stored value, asked until it holds, as `stored` is on a document: `await storedSetting(judge, scope, key).toMatchObject({...})`. */
export function storedSetting(page, scope, key) {
  return expect.poll(() => page.evaluate(([s, k]) => JSON.parse(JSON.stringify(game.settings.get(s, k) ?? null)), [scope, key]));
}

/** @type {(page: import("@playwright/test").Page, scope: string, key: string, value: unknown) => Promise<unknown>} Store `value` in a setting from this seat, a state a test starts from that no window of ours sets, and answer what it held so a `finally` puts it back. */
export const putSetting = (page, scope, key, value) => page.evaluate(async ([s, k, v]) => { const was = game.settings.get(s, k); await game.settings.set(s, k, v); return was; }, [scope, key, value]);

/**
 * The statuses the world registers, as plain data a spec compares a surface or a
 * stored effect with, never as what it asserts: `registered` is
 * `CONFIG.statusEffects`, `shipped` the system's conditions then its combat
 * states, each with its name localized.
 */
export function statusRegistry(page) {
  return page.evaluate(() => {
    const plain = (status) => ({ ...JSON.parse(JSON.stringify(status)), name: game.i18n.localize(status.name ?? "") });
    return { registered: CONFIG.statusEffects.map(plain), shipped: [...(CONFIG.ACKS?.conditions ?? []), ...(CONFIG.ACKS?.combatStates ?? [])].map(plain) };
  });
}

/** @type {(page: import("@playwright/test").Page, tokenId: string) => Promise<{ x: number, y: number }>} The client point at the centre of a token on the viewed scene, for a real pointer press on it. */
export async function tokenPoint(page, tokenId) {
  /** @type {{ x: number, y: number }} */
  const spot = await page.evaluate((id) => {
    const box = (canvas.app.canvas ?? canvas.app.view).getBoundingClientRect();
    const at = canvas.stage.worldTransform.apply(canvas.tokens.get(id).center);
    return { x: box.left + at.x, y: box.top + at.y };
  }, tokenId);
  await page.mouse.move(spot.x, spot.y);
  await page.waitForFunction(() => canvas.tokens.hover, null, { timeout: 5000 }).catch(() => null); // a press before the canvas answers the pointer is lost; a seat with no token to see there answers none
  return spot;
}

/**
 * @typedef {{ x: number, y: number }} Spot
 * @typedef {{ id: string, document: Spot & { _source: Spot, getCenterPoint: (at: Spot) => Spot }, position: Spot, bounds: Spot & { width: number, height: number }, mouseInteractionManager: { rcTime: number, constructor: { DOUBLE_CLICK_TIME_MS: number } } | null, checkCollision: (to: Spot, how: object) => boolean }} Drawn
 * @typedef {{ pan: (view: object) => void, clientCoordinatesFromCanvas: (at: Spot) => Spot, dimensions: { size: number }, tokens: { active: boolean, hover: Drawn | null, preview: { children: Drawn[] }, placeables: Drawn[], get: (id: string) => Drawn | undefined } }} Table the canvas, as a hand on it meets it
 */

/** @type {(page: import("@playwright/test").Page, points: Spot[]) => Promise<void>} Scroll and zoom the map, as a hand does, until all these points of it are in view with room around them, and drawn there: until then core still answers where they lay before. */
const inView = (page, points) => page.evaluate(async (all) => {
  const { canvas } = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis));
  const [xs, ys] = [all.map(({ x }) => x), all.map(({ y }) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const around = canvas.dimensions.size * 4;
  const { clientWidth: wide, clientHeight: high } = document.documentElement;
  canvas.pan({ x: (left + right) / 2, y: (top + bottom) / 2, scale: Math.min(1, wide / 2 / (right - left + around), high / 2 / (bottom - top + around)) });
  for (let n = 0; n < 2; n += 1) await new Promise(requestAnimationFrame);
}, points);

/** @type {(page: import("@playwright/test").Page, tokenId: string, on: Spot) => Promise<boolean>} Move the pointer to a point of the screen, and answer whether the map takes it as on this token. */
async function pointedAt(page, tokenId, on) {
  await page.mouse.move(on.x, on.y);
  return page.waitForFunction((id) => /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis)).canvas.tokens.hover?.id === id, tokenId, { timeout: 500 }).then(() => true, () => false);
}

/**
 * Put the pointer on a token where it can be taken hold of: a point of it that no other token or window covers. Null where it is covered whole.
 * @param {import("@playwright/test").Page} page
 * @param {string} tokenId a token of the viewed scene, in view
 * @returns {Promise<Spot | null>} the point on the screen
 */
async function holdOf(page, tokenId) {
  // The map's other tools, as the one the list of Regions turns on, take no hold of a token.
  if (!await page.evaluate(() => /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis)).canvas.tokens.active)) {
    await page.locator('button[data-action="control"][data-control="tokens"]').click();
    await page.waitForFunction(() => /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis)).canvas.tokens.active);
  }
  const points = await page.evaluate((id) => {
    const { canvas } = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis));
    const token = canvas.tokens.get(id);
    if (!token) return [];
    const { x, y, width, height } = token.bounds;
    const under = (/** @type {Spot} */ at) => canvas.tokens.placeables.filter(({ bounds: b }) => at.x >= b.x && at.y >= b.y && at.x <= b.x + b.width && at.y <= b.y + b.height).length;
    const parts = [0.5, 0.3, 0.7, 0.12, 0.88];
    return parts.flatMap((down) => parts.map((across) => ({ x: x + width * across, y: y + height * down })))
      .map((at) => ({ on: canvas.clientCoordinatesFromCanvas(at), count: under(at) }))
      .filter(({ on }) => document.elementFromPoint(on.x, on.y)?.tagName === "CANVAS").toSorted((a, b) => a.count - b.count).slice(0, 8);
  }, tokenId);
  for (const { on } of points) if (await pointedAt(page, tokenId, on)) return on;
  return null;
}

/** @type {(page: import("@playwright/test").Page, tokenId: string, to: Spot) => Promise<boolean>} Whether a token is drawn on the viewed map with no wall between it and a point it would be moved to. */
export const wayIsClear = (page, tokenId, to) => page.evaluate(([id, goal]) => {
  const { canvas } = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis));
  const token = canvas.tokens.get(id);
  if (!token) return false;
  const { width, height } = token.bounds;
  return !token.checkCollision({ x: goal.x + width / 2, y: goal.y + height / 2 }, { type: "move", mode: "any" });
}, /** @type {[string, Spot]} */ ([tokenId, to]));

/** @type {(page: import("@playwright/test").Page, count: number) => Promise<void>} Wait until this many frames are drawn. */
const drawnFrames = (page, count) => page.evaluate(async (most) => {
  for (let n = 0; n < most; n += 1) await new Promise(requestAnimationFrame);
}, count);

/** @type {(page: import("@playwright/test").Page, tokenId: string, to: Spot) => Promise<void>} Drag a token of the viewed scene by hand until its corner lies at a point of the map, with Shift held at the drop, which keeps it off the grid. */
export async function dragToken(page, tokenId, to) {
  // A token still gliding from its last move isn't yet where the map says it is: a hand waits until it has come to rest.
  await expect.poll(() => page.evaluate((id) => {
    const token = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis)).canvas.tokens.get(id);
    return token ? Math.round(Math.hypot(token.position.x - token.document._source.x, token.position.y - token.document._source.y)) : 0;
  }, tokenId), { message: "how far the token still has to glide", timeout: 10_000 }).toBe(0);
  const from = await page.evaluate((id) => {
    const { x = 0, y = 0 } = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis)).canvas.tokens.get(id)?.document ?? {};
    return { x, y };
  }, tokenId);
  await inView(page, [from, to]);
  const hold = await holdOf(page, tokenId);
  // Core hangs a token in hand by its middle, wherever on it the hand took hold.
  const { end, over } = await page.evaluate(([id, { x, y }]) => {
    const { canvas } = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis));
    const held = canvas.tokens.get(id)?.document;
    if (!held) throw new Error("the token to be dragged is not drawn on the map in view");
    const source = held._source;
    const middle = held.getCenterPoint(source);
    const on = canvas.clientCoordinatesFromCanvas(middle);
    const cover = document.elementFromPoint(on.x, on.y);
    return {
      end: canvas.clientCoordinatesFromCanvas({ x: middle.x + x - source.x, y: middle.y + y - source.y }),
      over: cover?.closest(".application")?.querySelector(".window-title")?.textContent.trim() ?? cover?.tagName ?? "nothing",
    };
  }, /** @type {[string, Spot]} */ ([tokenId, to]));
  if (!hold) throw new Error(`no point of the token can be taken hold of; over its middle lies ${over}`);
  await page.mouse.down();
  await page.keyboard.down("Shift");
  try {
    await page.mouse.move(end.x, end.y, { steps: 15 });
    // The canvas follows the hand a frame or more behind, and lets a move go by that comes too soon after another: as a real hand does, this one
    // goes on moving where it rests, a pixel off and back, until the picture under it has come to the spot, for as long as a slow seat may take.
    // It is looked at only with the hand on the spot itself.
    const carried = () => page.evaluate(([id, x, y]) => {
      const { canvas } = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis));
      const piece = canvas.tokens.preview.children.find((one) => one.id === id);
      return piece ? { off: Math.hypot(piece.document.x - x, piece.document.y - y), at: `${Math.round(piece.document.x)}, ${Math.round(piece.document.y)}` } : null;
    }, /** @type {[string, number, number]} */ ([tokenId, to.x, to.y]));
    let short = await carried();
    for (const until = Date.now() + 5000; (short === null || short.off > 2) && Date.now() < until; short = await carried()) {
      await page.mouse.move(end.x + 1, end.y);
      await drawnFrames(page, 6);
      await page.mouse.move(end.x, end.y);
      await drawnFrames(page, 6);
    }
    if (short === null || short.off > 2) throw new Error(short === null ? "no token follows the hand" : `the token in hand stands ${Math.round(short.off)} short of the spot ${to.x}, ${to.y}, at ${short.at}, taken up at ${from.x}, ${from.y}`);
    // A hand rests before it lets go; let go at once, the token can come down where the canvas had last measured its way to.
    // Eighteen drawn frames are 300 ms at the least, and longer on a seat that draws slowly.
    await drawnFrames(page, 18);
  } finally {
    await page.mouse.up();
    await page.keyboard.up("Shift");
  }
}

/** @type {(page: import("@playwright/test").Page, tokenId: string) => Promise<boolean>} Press the combat button on the menu a right click opens on a token of the viewed scene. Answers false, with nothing pressed, for a token that others cover whole. */
export async function joinFight(page, tokenId) {
  const middle = await page.evaluate((id) => {
    const { x = 0, y = 0, width = 0, height = 0 } = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis)).canvas.tokens.get(id)?.bounds ?? {};
    return { x: x + width / 2, y: y + height / 2 };
  }, tokenId);
  await inView(page, [middle]);
  const hold = await holdOf(page, tokenId);
  if (!hold) return false;
  await page.mouse.click(hold.x, hold.y, { button: "right" });
  await page.locator('#token-hud [data-action="combat"]').click();
  // A second right click shuts the menu, which would lie over the tokens beside it; a party's token goes in under its members, and takes its menu along.
  // It comes later than core's double click, which opens the token's own window.
  await page.waitForFunction((id) => {
    const hand = /** @type {{ canvas: Table }} */ (/** @type {unknown} */ (globalThis)).canvas.tokens.get(id)?.mouseInteractionManager;
    return !hand || performance.now() - hand.rcTime > hand.constructor.DOUBLE_CLICK_TIME_MS;
  }, tokenId);
  if (await pointedAt(page, tokenId, hold) && await page.locator("#token-hud").isVisible()) await page.mouse.click(hold.x, hold.y, { button: "right" });
  return true;
}

/** @type {(page: import("@playwright/test").Page) => Promise<string[]>} Close every window as a person does, with Escape and then by its own cross, the front one first. Answers the titles of those that neither closes. */
export async function shutByHand(page) {
  const open = frames(page);
  for (let n = 0; n < 3 && await open.count() > 0; n++) {
    await page.keyboard.press("Escape");
    await expect(open).toHaveCount(0, { timeout: 2000 }).catch(() => null);
  }
  // Core takes no key while a pressed button of a form holds the focus, and a notice can lie over the cross.
  if (await open.count() > 0) await readNotices(page);
  /** @type {Map<string, string>} What lay over the cross of each that stays. */
  const stuck = new Map();
  for (let n = 0; n < 40; n++) {
    const next = await open.evaluateAll((all, known) => all.filter(({ id }) => !known.includes(id)).toSorted((a, b) => Number(getComputedStyle(b).zIndex) - Number(getComputedStyle(a).zIndex))[0]?.id ?? null, [...stuck.keys()]);
    if (next === null) break;
    const win = page.locator(`[id="${next}"]`);
    const over = await win.locator('[data-action="close"]').first().click({ timeout: 3000 }).then(() => expect(win).toHaveCount(0, { timeout: 3000 }))
      .then(() => null, (/** @type {unknown} */ error) => /<.*intercepts pointer events/u.exec(String(error))?.[0] ?? "");
    if (over !== null) stuck.set(next, over && `, ${over}`);
  }
  return Promise.all([...stuck].map(([id, over]) => page.locator(`[id="${id}"] .window-title`).first().textContent({ timeout: 1000 }).then((title) => `${title?.trim() ?? id}${over}`, () => `${id}${over}`)));
}

/** @type {(page: import("@playwright/test").Page) => Promise<number>} Click away the plain notices that lie over the windows, as a person does, until no more come up, and answer how many: core shows five at a time and keeps the rest waiting. A warning or an error stays. */
export async function readNotices(page) {
  const notice = page.locator("#notifications > .notification.info:not(.permanent, .progress)").first();
  let read = 0;
  // One can go by itself between the look and the click.
  for (let n = 0; n < 300 && await notice.isVisible(); n++) read += await notice.click({ timeout: 1000 }).then(() => 1, () => 0);
  return read;
}

/**
 * Drag one thing onto another as a hand does: the pointer rests over the target before it lets go, and moves all the while. A single move, as `dragTo` makes,
 * loses the drop with no word when the target draws itself again between the move and the release; a real mouse goes on telling the page where it is.
 * `dragTo` also leaves the drag hanging, and every later press dead, where the source is replaced as the pointer comes to it.
 * @type {(source: import("@playwright/test").Locator, target: import("@playwright/test").Locator) => Promise<void>}
 */
export async function dragByHand(source, target) {
  const { mouse } = target.page();
  // A list still being searched moves its rows, and the press would then take up another one.
  await expect.poll(async () => {
    const was = await source.boundingBox();
    await target.page().waitForTimeout(300);
    const now = await source.boundingBox();
    return Boolean(was && now) && was.x === now.x && was.y === now.y;
  }, "what is dragged lies still").toBe(true);
  await source.hover();
  await mouse.down();
  await target.hover();
  const box = await target.boundingBox();
  if (!box) throw new Error("what is dragged onto has no place on the screen");
  for (const off of [4, -4, 4, 0]) {
    await target.page().waitForTimeout(100);
    await mouse.move(box.x + box.width / 2 + off, box.y + box.height / 2);
  }
  await mouse.up();
}

/** @type {(page: import("@playwright/test").Page) => Promise<number>} How many screen pixels one of the viewed scene's takes. */
export const sceneScale = (page) => page.evaluate(() => /** @type {{stage: {scale: {x: number}}}} */ (/** @type {unknown} */ (canvas)).stage.scale.x);

/** @type {(page: import("@playwright/test").Page, uuid: string) => Promise<number>} What the coin an actor carries is worth, in copper. */
export function coin(page, uuid) {
  return page.evaluate(async (ref) => (await fromUuid(ref)).itemTypes.money
    .reduce((sum, item) => sum + Number(item.system.quantity) * Number(item.system.coppervalue), 0), uuid);
}

/** Every die this seat rolls reads from the top: 0 is its highest face, just under 1 its lowest. The test's end puts it back. */
export async function rig(page, uniform) {
  await page.evaluate((u) => {
    globalThis.__acksUniform ??= CONFIG.Dice.randomUniform;
    CONFIG.Dice.randomUniform = () => u;
  }, uniform);
}

/** @type {(page: import("@playwright/test").Page, uuid: string) => Promise<void>} Put a character on the system's own sheet, as **This Sheet** in its Configure Sheet window does. */
export async function systemSheet(page, uuid) {
  await page.evaluate(async (ref) => {
    /** @typedef {{ setFlag: (scope: string, key: string, value: string) => Promise<unknown> }} Flagged */
    const { CONFIG, fromUuid } = /** @type {{ CONFIG: { Actor: { sheetClasses: { character: Record<string, unknown> } } }, fromUuid: (at: string) => Promise<Flagged> }} */ (/** @type {unknown} */ (globalThis));
    const own = Object.keys(CONFIG.Actor.sheetClasses.character).find((id) => id.startsWith("acks."));
    if (!own) throw new Error("the system registers no character sheet");
    await (await fromUuid(ref)).setFlag("core", "sheetClass", own);
  }, uuid);
}

/** @type {(page: import("@playwright/test").Page, layer: "walls" | "tokens", id: string) => Promise<void>} Go to a scene control's layer and select the one thing there, as a press on it does. */
export async function select(page, layer, id) {
  await page.evaluate(([at, one]) => {
    /** @typedef {{ activate: () => void, get: (id: string) => { control: (how: { releaseOthers: boolean }) => void } | undefined }} Layer */
    const { canvas } = /** @type {{ canvas: Record<string, Layer> }} */ (/** @type {unknown} */ (globalThis));
    canvas[at ?? ""]?.activate();
    canvas[at ?? ""]?.get(one ?? "")?.control({ releaseOthers: true });
  }, [layer, id]);
}

/** @type {(button: import("@playwright/test").Locator) => Promise<void>} A greyed button keeps its ground and its words' color under the pointer. */
export async function staysDark(button) {
  // Read once a color on its way has come to rest.
  const look = () => button.evaluate(async (el) => {
    const { backgroundColor } = getComputedStyle(el);
    if (backgroundColor) await Promise.all(el.getAnimations().map((run) => run.finished));
    return [getComputedStyle(el).backgroundColor, getComputedStyle(el).color].join(" ");
  });
  const rest = await look();
  await button.hover({ force: true });
  expect(await look()).toBe(rest);
}

/** @type {(win: import("@playwright/test").Locator) => Promise<void>} Turn a rollable table's sheet to its edit view, where it opened on the other. */
export async function editView(win) {
  const summary = win.locator('[data-action="tab"][data-tab="summary"]');
  if (!(await summary.count())) await win.locator('[data-action="changeMode"]').click();
  await expect(summary).toBeVisible();
}

/** @type {(sheet: import("@playwright/test").Locator) => Promise<void>} Turn a sheet's edit mode on, where it is off: the switch in its title bar, or an item's pencil. */
export async function editing(sheet) {
  const edit = sheet.locator('[data-action="editMode"], [data-action="edit"]');
  if ((await edit.getAttribute("aria-pressed")) !== "true") await edit.click();
  await expect(edit).toHaveAttribute("aria-pressed", "true");
}

/** @type {(page: import("@playwright/test").Page) => Promise<string[]>} The titles of the open windows whose edit mode is off, where a field that sets a thing up is not drawn. */
export const outOfEdit = (page) => page.locator('.application:has(:is([data-action="editMode"], [data-action="edit"])[aria-pressed="false"])')
  .evaluateAll((wins) => wins.map((win) => win.querySelector(".window-title")?.textContent.trim() ?? win.id));

/** @type {(sheet: import("@playwright/test").Locator, classUuid: string, band?: string) => Promise<void>} Bind the character of an open sheet to a class through its Choose class window, with the starting package whose band starts at `band` where one is named. */
export async function chooseClass(sheet, classUuid, band) {
  await tab(sheet, "class");
  const picker = await opens(sheet.locator('[data-action="classPick"]:visible'));
  await picker.getByLabel(label("ACKS-CLASSES.pick.showAll")).check();
  await pickFrom(picker.locator('select[name="acks-class"]'), classUuid);
  if (band) await picker.locator('select[name="acks-template"]').selectOption(band);
  await timed(`press to the class applied${band ? ", with a package" : ""}`, async () => {
    await picker.getByRole("button", { name: label("ACKS-CLASSES.pick.apply"), exact: true }).click();
    await expect(picker).toHaveCount(0);
  }, sheet.page());
}

/** @type {(page: import("@playwright/test").Page, uuid: string, name: string) => Promise<string>} The uuid of the item of this name an actor holds, once it does. */
export async function heldItem(page, uuid, name) {
  /** @type {{ name: string, uuid: string }[]} */
  let held = [];
  // Polled by name, so a miss prints what the actor holds instead.
  await expect.poll(async () => {
    held = await page.evaluate(async ([ref]) => {
      const { fromUuid } = /** @type {{ fromUuid: (at: string) => Promise<{ items: Iterable<{ name: string, uuid: string }> }> }} */ (/** @type {unknown} */ (globalThis));
      return [...(await fromUuid(ref ?? "")).items].map((item) => ({ name: item.name, uuid: item.uuid }));
    }, [uuid]);
    return held.map((item) => item.name);
  }).toContain(name);
  return held.find((item) => item.name === name)?.uuid ?? "";
}

/** @type {(page: import("@playwright/test").Page, ledger: import("./guide.mjs").Seats["ledger"], sceneUuid: string, points: [number, number][]) => Promise<void>} Draw a paved road through some points of a scene: a wall for each stretch, made a road in the wall's own window. */
export async function drawRoad(page, ledger, sceneUuid, points) {
  for (const [at, point] of points.slice(1).entries()) {
    const wall = await ledger.create("Wall", { c: [...(points[at] ?? point), ...point], move: 0, sight: 0, light: 0, sound: 0 }, { parent: sceneUuid });
    const win = await openSheet(page, wall.uuid);
    await win.getByLabel(label("ACKS-BATTLEMAP.routes.wallLabel"), { exact: true }).selectOption("paved");
    await stored(page, wall.uuid, "flags.acks-extras.road.surface").toBe("paved");
    await shut(win);
  }
}

/** @type {(page: import("@playwright/test").Page, at: { x: number, y: number }) => Promise<void>} Bring a point of the viewed scene to the middle of the view, and press it. */
export async function pressMap(page, at) {
  const { x, y } = await page.evaluate(async (point) => {
    /** @typedef {{ pan: (view: object) => void, app: { ticker: { addOnce: (heard: () => void, on: null, priority: number) => void } }, clientCoordinatesFromCanvas: (at: object) => { x: number, y: number } }} Board */
    const { canvas } = /** @type {{ canvas: Board }} */ (/** @type {unknown} */ (globalThis));
    canvas.pan({ ...point, scale: 1 });
    // The map answers for its new place once it is drawn there; the lowest priority is heard after the draw.
    await new Promise((/** @type {(drawn?: unknown) => void} */ drawn) => {
      canvas.app.ticker.addOnce(drawn, null, -50);
    });
    return canvas.clientCoordinatesFromCanvas(point);
  }, at);
  await page.mouse.click(x, y);
}

/**
 * Draw a Region on the viewed scene as a Judge does, with one of core's Region tools, and open its window. With
 * `to` it is a rectangle dragged from `from` to `to`; without, one hex, which a double click finishes. Both are points of the screen.
 * @param {import("@playwright/test").Page} page
 * @param {{ x: number, y: number }} from
 * @param {{ x: number, y: number }} [to]
 * @returns {Promise<import("@playwright/test").Locator>} the Region's window
 */
export async function drawRegion(page, from, to) {
  const tool = (/** @type {string} */ name) => page.locator(`button[data-action="tool"][data-tool="${name}"]`);
  const win = page.locator(".region-config");
  await page.locator('button[data-action="control"][data-control="regions"]').click();
  const count = (/** @type {"controlled" | "placeables"} */ which) => page.evaluate((key) => {
    const { canvas } = /** @type {{ canvas: { regions: Record<string, unknown[]> } }} */ (/** @type {unknown} */ (globalThis));
    return canvas.regions[key]?.length ?? 0;
  }, which);
  // A new shape joins the Region that is selected, so none is. With none selected Escape opens core's main menu.
  await tool("select").click();
  if (await count("controlled")) await page.keyboard.press("Escape");
  await expect.poll(() => count("controlled")).toBe(0);
  const drawn = await count("placeables");
  await tool(to ? "rectangle" : "grid").click();
  if (to) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  } else await page.mouse.dblclick(from.x, from.y);
  await expect.poll(() => count("placeables")).toBe(drawn + 1);
  await tool("select").click();
  const on = to ? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } : from;
  // A Region answers the mouse only once Select Regions is in hand, and hears the pointer when it comes onto it: it is moved off and on until the new one does. One beneath it may still count as hovered from before.
  const off = to ? { x: from.x - 20, y: from.y - 20 } : { x: from.x + 200, y: from.y };
  await expect.poll(async () => {
    await page.mouse.move(off.x, off.y);
    await page.mouse.move(on.x, on.y);
    return page.evaluate(() => {
      /** @typedef {{ scene: { regions: { contents: { object: { hover: boolean } | null }[] } } }} Board */
      const { canvas } = /** @type {{ canvas: Board }} */ (/** @type {unknown} */ (globalThis));
      return canvas.scene.regions.contents.at(-1)?.object?.hover ?? false;
    });
  }, { message: "the pointer is on the Region just drawn" }).toBe(true);
  await page.mouse.dblclick(on.x, on.y);
  await expect(win).toBeVisible();
  return win;
}

/** @type {(page: import("@playwright/test").Page, key: string) => Promise<string>} What a socket holds for a trade good: its item, or its own key where the catalogue has none, asked once the catalogue is read. */
export const goodRef = (page, key) => page.evaluate(async (good) => {
  const { marketSets } = /** @type {{ marketSets: { catalogue: { load: () => Promise<unknown> } } }} */ (await import("/modules/acks-extras/scripts/markets/rules.mjs"));
  await marketSets.catalogue.load();
  const { acksExtras } = /** @type {{ acksExtras: { markets: { merchandiseFor: (key: string) => Promise<{ uuid?: string } | null> } } }} */ (/** @type {unknown} */ (globalThis));
  return (await acksExtras.markets.merchandiseFor(good))?.uuid ?? good;
}, key);

/**
 * Wait until no actor, item or effect has been written and no token has moved or changed its look for a second, for ten seconds at most: a sheet's change goes on writing after what a test
 * reads has landed (a load, a coin's fold, a month's stock), and a write to a document the sweep has deleted, or a frame of a deleted token's animation, is an error in the test after.
 * @param {import("@playwright/test").Page} page
 */
export const quiet = (page) => page.evaluate(() => new Promise((done) => {
  const { Hooks: bus } = /** @type {{ Hooks: { on: (name: string, heard: () => void) => number, off: (name: string, id: number) => void } }} */ (/** @type {unknown} */ (globalThis));
  const hooks = ["Actor", "Item", "ActiveEffect"].flatMap((name) => ["create", "update", "delete"].map((act) => `${act}${name}`));
  let last = Date.now();
  const began = last;
  const heard = hooks.map((name) => ({ name, id: bus.on(name, () => {
    last = Date.now();
  }) }));
  const timer = setInterval(() => {
    const { canvas } = /** @type {{ canvas: { tokens?: { placeables: { animationContexts: Map<string, unknown> }[] } | null } }} */ (/** @type {unknown} */ (globalThis));
    if (canvas.tokens?.placeables.some((token) => token.animationContexts.size > 0)) last = Date.now();
    if (Date.now() - last < 1000 && Date.now() - began < 10_000) return;
    clearInterval(timer);
    for (const { name, id } of heard) bus.off(name, id);
    done(null);
  }, 100);
}));
