/**
 * What a spec does and reads through a seat's page, so the spec itself runs no
 * page code and names no wording.
 */
import fs from "node:fs";
import path from "node:path";
import { expect } from "@playwright/test";
import { ROOT } from "./env.mjs";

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

/** Open the sheet of the document at `uuid` and answer its window. */
export async function openSheet(page, uuid) {
  const id = await page.evaluate(async (ref) => {
    const doc = await fromUuid(ref);
    await doc.sheet.render({ force: true });
    return doc.sheet.id;
  }, uuid);
  const win = page.locator(`[id="${id}"]`);
  await expect(win).toBeVisible();
  return win;
}

const frames = (page) => page.locator(".application:has(> .window-header)");

/** Press `control` and answer the window it opens: the one frame more on its page. */
export async function opens(control) {
  const page = control.page();
  const before = await frames(page).count();
  // One window builds a large list and holds the page for about fifteen seconds.
  await control.click({ timeout: 60_000 });
  await expect(frames(page)).toHaveCount(before + 1, { timeout: 60_000 });
  return page.locator(`[id="${await frames(page).last().getAttribute("id")}"]`);
}

/** Close a window by its header: windows overlap, and an overlapped control cannot be pressed. */
export async function shut(win) {
  await win.locator('[data-action="close"]').first().click();
  await expect(win).toHaveCount(0);
}

/** The buttons of the module's settings menus, as Game Settings lists them under the module's tab. */
export async function settingsMenus(page) {
  await (await sidebarTab(page, "settings")).locator('[data-app="configure"]').click();
  await page.locator('nav [data-tab="acks-extras"]').first().click();
  return page.locator('button[data-key^="acks-extras."]');
}

/** A window's drag corner, which core marks by its class alone. */
export const corner = (win) => win.locator(":scope > .window-resize-handle");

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

/** Press a window's tab. */
export async function tab(win, id) {
  await win.locator(`[data-action="tab"][data-tab="${id}"]`).first().click();
}

/** Press the sidebar's tab `id` and answer that tab's panel. */
export async function sidebarTab(page, id) {
  await page.locator(`#sidebar-tabs [data-tab="${id}"]`).click();
  return page.locator(`#${id}`);
}

/** The open dialog that shows `text`. Foundry gives a dialog no accessible name, so it is found by what it says. */
export function dialog(page, text) {
  return page.getByRole("dialog").filter({ hasText: text });
}

/** The newest chat card that shows `text`, in the chat tab this opens. */
export async function card(page, text) {
  await page.evaluate(() => { ui.sidebar.changeTab("chat", "primary"); ui.sidebar.expand(); });
  return page.locator("#chat [data-message-id]").filter({ hasText: text }).last();
}

/** What core's own lang key `key` shows on this seat, for a control of core's that has no hook but its words. */
export const coreLabel = (page, key) => page.evaluate((k) => game.i18n.localize(k), key);

/**
 * View the scene `sceneId` as a Judge does, from the Scenes tab's context menu,
 * and answer once its canvas holds the scene's tokens and the menu is gone: the
 * menu closes with an animation after the view, and a press on the canvas
 * while it is still closing only closes it. A scene the canvas already shows
 * is answered at once: core's menu offers no View for it, and opens a first scene by itself.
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

/**
 * Every Item of `type` the world holds, in its Items directory (`pack` null) and
 * in each world Item pack (`pack` its collection id), as `{ uuid, name, pack, at }`,
 * where `at` maps each stored path in `fields` to its value or null. It finds
 * which entry carries a figure without opening every pack's sheets.
 */
export function indexRows(page, type, fields = []) {
  return page.evaluate(async ([kind, paths]) => {
    const row = (src, uuid, pack) => ({ uuid, name: src.name, pack, at: Object.fromEntries(paths.map((p) => [p, foundry.utils.getProperty(src, p) ?? null])) });
    const rows = game.items.filter((i) => i.type === kind).map((i) => row(i._source, i.uuid, null));
    for (const pack of game.packs.filter((p) => p.metadata.packageType === "world" && p.documentName === "Item")) {
      for (const e of await pack.getIndex({ fields: ["type", ...paths] })) if (e.type === kind) rows.push(row(e, e.uuid, pack.collection));
    }
    return rows;
  }, [type, fields]);
}

/** Every Actor of `type` the world holds, in its Actors directory and in each world Actor pack, as `indexRows` gives Items. */
export function actorRows(page, type, fields = []) {
  return page.evaluate(async ([kind, paths]) => {
    const row = (src, uuid, pack) => ({ uuid, name: src.name, pack, at: Object.fromEntries(paths.map((p) => [p, foundry.utils.getProperty(src, p) ?? null])) });
    const rows = game.actors.filter((a) => a.type === kind).map((a) => row(a._source, a.uuid, null));
    for (const pack of game.packs.filter((p) => p.metadata.packageType === "world" && p.documentName === "Actor")) {
      for (const e of await pack.getIndex({ fields: ["type", ...paths] })) if (e.type === kind) rows.push(row(e, e.uuid, pack.collection));
    }
    return rows;
  }, [type, fields]);
}

/** @typedef {{ uuid: string, documentName: string, name?: string, content?: string }} Named a world document, as `tagged` reads one */

/**
 * Every world document whose name or chat text carries `tag`: what a feature wrote for one test, and nobody else's.
 * @param {import("@playwright/test").Page} page
 * @param {string} tag
 * @returns {Promise<{ uuid: string, kind: string }[]>}
 */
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

/** Store `value` in a setting from this seat, a state a test starts from that no window of ours sets, and answer what it held so a `finally` puts it back. */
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

/** The client point at the centre of a token on the viewed scene, for a real pointer press on it. */
export function tokenPoint(page, tokenId) {
  return page.evaluate((id) => {
    const token = canvas.tokens.get(id);
    const box = (canvas.app.canvas ?? canvas.app.view).getBoundingClientRect();
    const at = canvas.stage.worldTransform.apply(token.center);
    return { x: box.left + at.x, y: box.top + at.y };
  }, tokenId);
}

/** What the coin an actor carries is worth, in copper. */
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
