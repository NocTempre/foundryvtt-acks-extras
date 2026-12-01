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
  return text.replace(/\{(\w+)\}/gu, (whole, name) => data[name] ?? whole);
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

/** Press a window's tab. */
export async function tab(win, id) {
  await win.locator(`[data-action="tab"][data-tab="${id}"]`).first().click();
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

/** Expect on a stored value, asked until it holds: `await stored(judge, uuid, "system.hp.value").toBe(3)`. A missing document or path reads null. */
export function stored(page, uuid, at) {
  return expect.poll(() => page.evaluate(async ([ref, key]) => foundry.utils.getProperty((await fromUuid(ref))?._source ?? {}, key) ?? null, [uuid, at]));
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
