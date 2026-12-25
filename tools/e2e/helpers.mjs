/**
 * What a spec does and reads through a seat's page, so the spec itself runs no
 * page code and names no wording.
 */
import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { ROOT } from "./env.mjs";
import { windowMeasure } from "./shot.mjs";
import { markOwn, ownPages, pageRefs, withoutRefs } from "../../scripts/importer/page-refs.mjs";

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

/** @type {(text: string) => string} The pages a text names, as `data-pages` holds them on the figure whose tooltip named them. */
export const tipPages = (text) => pageRefs(text).map((ref) => ref.name).join("; ");

/** @type {(win: import("@playwright/test").Locator) => Promise<string[]>} Every tooltip of a window that still names a page, a key of the module's read as its words. */
export const tipsNamingPages = async (win) => {
  const tips = await win.locator("[data-tooltip], [data-tooltip-text]").evaluateAll((all) => all.map((el) => el.getAttribute("data-tooltip-text") ?? el.getAttribute("data-tooltip") ?? ""));
  return tips.map((tip) => (/^ACKS-[\w.-]+$/u.test(tip) ? label(tip) : tip)).filter((tip) => tipPages(tip) !== "");
};

/** @type {(page: import("@playwright/test").Page, uuid: string) => Promise<import("@playwright/test").Locator>} Open the sheet of the document at `uuid` and answer its window. */
export async function openSheet(page, uuid) {
  const id = await page.evaluate(async (ref) => {
    const doc = await fromUuid(ref);
    await doc.sheet.render({ force: true });
    // One open already stays behind the windows opened since.
    doc.sheet.bringToFront();
    return doc.sheet.id;
  }, uuid);
  const win = page.locator(`[id="${id}"]`);
  await expect(win).toBeVisible();
  // A part that waits for its imported tables stands as an outline until they are read.
  await expect(win.locator(".acks-extras-rules-pending")).toHaveCount(0, { timeout: 60_000 });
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

/** @type {(win: import("@playwright/test").Locator) => Promise<void>} Wait until a window is drawn the same half a second apart. */
export async function drawnOut(win) {
  await expect.poll(async () => {
    const drawn = await win.innerHTML();
    await win.page().waitForTimeout(500);
    return drawn === await win.innerHTML();
  }).toBe(true);
}

/** @type {(control: import("@playwright/test").Locator, button?: "left" | "right") => Promise<import("@playwright/test").Locator>} Press `control`, with the right button where asked, and answer the window it opens: the one frame its page did not hold before. Told by the frame and not by a count, since an answered window leaves its page a moment after the press. */
export async function opens(control, button = "left") {
  const page = control.page();
  await frames(page).evaluateAll((all) => {
    for (const el of all) el.dataset.e2eSeen = "";
  });
  // One window builds a large list and holds the page for about fifteen seconds.
  await control.click({ button, timeout: 60_000 });
  const opened = page.locator(".application:has(> .window-header):not([data-e2e-seen])");
  await expect(opened).toHaveCount(1, { timeout: 60_000 });
  return page.locator(`[id="${await opened.getAttribute("id")}"]`);
}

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
export const corner = (win) => win.locator(":scope > .window-resize-handle");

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

/** A window's drag corner is shown, nothing covers it, and a real pointer on it makes the window larger. */
export async function resizes(win) {
  const handle = corner(win);
  await expect(handle).toBeVisible();
  await handle.click({ trial: true });
  const [was, at] = [await win.boundingBox(), await handle.boundingBox()];
  const { mouse } = win.page();
  await mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await mouse.down();
  await mouse.move(at.x + 60, at.y + 70, { steps: 20 });
  await mouse.up();
  const now = await win.boundingBox();
  expect(now.width + now.height).toBeGreaterThan(was.width + was.height);
}

/** The `[kind, type]` of every sheet this module draws for a document of its own (`module.json`), and the system's character, monster, item, spell and ability. */
export function sheetTypes() {
  const declared = JSON.parse(fs.readFileSync(path.join(ROOT, "module.json"), "utf8")).documentTypes;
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
  const at = win.locator(`[data-action="tab"][data-tab="${id}"]`).first();
  const group = win.locator(`[data-action="openTabGroup"][data-tabs~="${id}"]`);
  const press = { timeout: 5000 };
  await expect(async () => {
    if ((await group.count()) > 0 && (await group.getAttribute("aria-pressed", press)) !== "true") await group.click(press);
    if (await at.isVisible()) await at.click(press);
    await expect(at).toHaveClass(/(?:^|\s)active(?:\s|$)/u, { timeout: 500 });
  }).toPass({ timeout: 30_000 });
}

/** @type {(win: import("@playwright/test").Locator) => import("@playwright/test").Locator} The page a tabbed window shows. */
export const shownPage = (win) => win.locator('.tab[data-group="primary"].active');

/**
 * Open every page of a tabbed window at the size it stands at, and answer what each hides or breaks:
 * the faults of the window rules, every control that has to be scrolled to, and every row with one-line and two-line entries.
 * @param {import("@playwright/test").Locator} win
 * @returns {Promise<string[]>}
 */
export async function pagesHiding(win) {
  const ids = await win.locator('.tab[data-group="primary"]').evaluateAll((pages) => pages.map((page) => page.getAttribute("data-tab") ?? ""));
  /** @type {string[]} */
  const found = [];
  for (const id of ids) {
    await tab(win, id);
    const { faults, notes } = await windowMeasure(win);
    found.push(...[...faults, ...notes.filter((note) => /^(?:below the fold|uneven lines)/u.test(note))].map((what) => `${id}: ${what}`));
  }
  return found;
}

/** Press the sidebar's tab `id` and answer that tab's panel. */
export async function sidebarTab(page, id) {
  await page.locator(`#sidebar-tabs [data-tab="${id}"]`).click();
  return page.locator(`#${id}`);
}

/** @typedef {{ game: { time: { worldTime: number, advance: (by: number) => Promise<number> } }, acksExtras: { lib: { worldTime: { nextMonthStart: (at: number) => number, secondsPerDay: () => number, clockReading: () => { hour: number, hoursPerDay: number, secondsPerHour: number } | null } } } }} Clock the game clock and the module's reading of the world calendar's months */

/** @type {(page: import("@playwright/test").Page, n: number) => Promise<void>} Move the game clock to the start of the world calendar's next month, `n` times over. */
export const advanceMonths = (page, n) => page.evaluate(async (months) => {
  const { game, acksExtras } = /** @type {Clock} */ (/** @type {unknown} */ (globalThis));
  for (let i = 0; i < months; i++) await game.time.advance(acksExtras.lib.worldTime.nextMonthStart(game.time.worldTime) - game.time.worldTime);
}, n);

/** @type {(page: import("@playwright/test").Page) => Promise<void>} Move the game clock one day of the world calendar on, as the party sheet's **+1 day** does. */
export const advanceDay = (page) => page.evaluate(async () => {
  const { game, acksExtras } = /** @type {Clock} */ (/** @type {unknown} */ (globalThis));
  await game.time.advance(acksExtras.lib.worldTime.secondsPerDay());
});

/** @type {(page: import("@playwright/test").Page, hour: number) => Promise<void>} Move the game clock on to the next time the world calendar reads `hour`. */
export const advanceToHour = (page, hour) => page.evaluate(async (want) => {
  const { game, acksExtras } = /** @type {Clock} */ (/** @type {unknown} */ (globalThis));
  const now = acksExtras.lib.worldTime.clockReading();
  if (!now) throw new Error("the world keeps no clock");
  await game.time.advance(((want - now.hour + now.hoursPerDay) % now.hoursPerDay) * now.secondsPerHour);
}, hour);

/** @typedef {{ fromUuid: (uuid: string) => Promise<object>, acksExtras: { classes: { templates: { materializeTemplates: (cls: object, rows: object[]) => Promise<unknown> } } } }} Printed */

/** @type {(page: import("@playwright/test").Page, uuid: string, rows: object[]) => Promise<void>} Write printed rows as a class's starting templates, as an import does once it has read them off a page. */
export const printTemplates = (page, uuid, rows) => page.evaluate(async ([id, printed]) => {
  const { fromUuid, acksExtras } = /** @type {Printed} */ (/** @type {unknown} */ (globalThis));
  await acksExtras.classes.templates.materializeTemplates(await fromUuid(id), printed);
}, /** @type {[string, object[]]} */ ([uuid, rows]));

/** The open dialog that shows `text`. Foundry gives a dialog no accessible name, so it is found by what it says. */
export function dialog(page, text) {
  return page.getByRole("dialog").filter({ hasText: text });
}

/** The newest chat card that shows `text`, in the chat tab this opens. */
export async function card(page, text) {
  await page.evaluate(() => { ui.sidebar.changeTab("chat", "primary"); ui.sidebar.expand(); });
  return page.locator("#chat [data-message-id]").filter({ hasText: text }).last();
}

/** @type {(page: import("@playwright/test").Page, text?: string) => Promise<number>} How many of the world's chat messages hold `text`. */
export const cardsHolding = (page, text = "") => page.evaluate((wanted) => {
  const { game } = /** @type {{ game: { messages: { contents: { content: string }[] } } }} */ (/** @type {unknown} */ (globalThis));
  return game.messages.contents.filter(({ content }) => content.includes(wanted)).length;
}, text);

/** What core's own lang key `key` shows on this seat, for a control of core's that has no hook but its words. */
export const coreLabel = (page, key) => page.evaluate((k) => game.i18n.localize(k), key);

/**
 * How many parts the glyph named `name` on the token `tokenId` draws on this seat, 0 without one.
 * @param {import("@playwright/test").Page} page
 * @param {string} tokenId
 * @param {string} name
 * @returns {Promise<number>}
 */
export const glyphParts = (page, tokenId, name) => page.evaluate(([id, glyph]) =>
  canvas.tokens?.get(id)?.children.find((child) => child.name === glyph)?.children.length ?? 0, [tokenId, name]);

/**
 * View the scene `sceneId` as a Judge does, from the Scenes tab's context menu,
 * and answer once its canvas holds the scene's tokens and the menu is gone: the
 * menu closes with an animation after the view, and a press on the canvas
 * while it is still closing only closes it. A scene the canvas already shows
 * is answered at once: core's menu offers no View for it.
 */
export async function viewScene(page, sceneId) {
  if (await page.waitForFunction(() => !canvas.loading) && await page.evaluate(([id]) => canvas.ready && canvas.scene?.id === id, [sceneId])) return;
  const directory = await sidebarTab(page, "scenes");
  await directory.locator(`[data-entry-id="${sceneId}"]`).click({ button: "right" });
  await page.locator("#context-menu").getByText(await coreLabel(page, "SCENE.View"), { exact: true }).click();
  await expect.poll(() => page.evaluate(([id]) => canvas.ready && !canvas.loading && canvas.scene?.id === id, [sceneId]), { timeout: 30_000 }).toBe(true);
  await expect(page.locator("#context-menu")).toHaveCount(0);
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

/** @type {(win: import("@playwright/test").Locator) => Promise<void>} Turn a rollable table's sheet to its edit view, where it opened on the other. */
export async function editView(win) {
  const summary = win.locator('[data-action="tab"][data-tab="summary"]');
  if (!(await summary.count())) await win.locator('[data-action="changeMode"]').click();
  await expect(summary).toBeVisible();
}

/** @type {(sheet: import("@playwright/test").Locator) => Promise<void>} Turn a sheet's edit mode on, where it is off. */
export async function editing(sheet) {
  const edit = sheet.locator('[data-action="editMode"]');
  if ((await edit.getAttribute("aria-pressed")) !== "true") await edit.click();
  await expect(edit).toHaveAttribute("aria-pressed", "true");
}

/** @type {(sheet: import("@playwright/test").Locator, classUuid: string, band?: string) => Promise<void>} Bind the character of an open sheet to a class through its Choose class window, with the starting package whose band starts at `band` where one is named. */
export async function chooseClass(sheet, classUuid, band) {
  await tab(sheet, "class");
  const picker = await opens(sheet.locator('[data-action="classPick"]:visible'));
  await picker.getByLabel(label("ACKS-CLASSES.pick.showAll")).check();
  await pickFrom(picker.locator('select[name="acks-class"]'), classUuid);
  if (band) await picker.locator('select[name="acks-template"]').selectOption(band);
  await picker.getByRole("button", { name: label("ACKS-CLASSES.pick.apply"), exact: true }).click();
  await expect(picker).toHaveCount(0);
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
  const { x, y } = await page.evaluate((point) => {
    /** @typedef {{ pan: (view: object) => void, clientCoordinatesFromCanvas: (at: object) => { x: number, y: number } }} Board */
    const { canvas } = /** @type {{ canvas: Board }} */ (/** @type {unknown} */ (globalThis));
    canvas.pan({ ...point, scale: 1 });
    return canvas.clientCoordinatesFromCanvas(point);
  }, at);
  await page.mouse.click(x, y);
}

/** @type {(page: import("@playwright/test").Page, key: string) => Promise<string>} What a socket holds for a trade good: its item, or its own key where the catalogue has none. */
export const goodRef = (page, key) => page.evaluate((good) => {
  const { acksExtras } = /** @type {{ acksExtras: { markets: { merchandiseFor: (key: string) => { uuid?: string } | null } } }} */ (/** @type {unknown} */ (globalThis));
  return acksExtras.markets.merchandiseFor(good)?.uuid ?? good;
}, key);
