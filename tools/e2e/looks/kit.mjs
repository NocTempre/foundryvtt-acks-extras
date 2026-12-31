// @ts-check
/**
 * What the specs of this folder and of the Judge's screen ask by name, as
 * `looks` of `fixtures.mjs`: the lists of windows, the acts on one window, and
 * the windows of the source that no list opens.
 */
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../env.mjs";
import { PEOPLE } from "./people.mjs";
import { PLACES } from "./places.mjs";
import { PLAY, TABLE } from "./play.mjs";
import { THINGS } from "./things.mjs";

export * from "./acts.mjs";
export * from "./style.mjs";
export { CANDIDATE, WARDEN } from "./people.mjs";
export { broken, dress, misread, pagesOf, readyToRise } from "./windows.mjs";
export { PEOPLE, PLACES, PLAY, TABLE, THINGS };

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */

/** A class that draws a window: it ends on one of Foundry's applications or on a base a file names for one. A class a function wraps around its caller's base is a part, not a window. */
const WINDOW = /class (?<name>\w+) extends (?<base>[^{]*(?:Application|Sheet|Mixin|Base|App|MissingTables|StorageManager)\b[^{]*)\{/gu;
/** The bases a mixin is handed, each under the name its file gives it. */
const PART = /^\s*return class (?<name>\w+)/gmu;

/** @returns {Map<string, string>} Every window class of the source, with what it extends. */
function windowClasses() {
  const root = path.join(ROOT, "scripts");
  /** @type {Map<string, string>} */
  const found = new Map();
  for (const file of fs.readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".mjs")) continue;
    const source = fs.readFileSync(path.join(root, file), "utf8");
    const parts = new Set([...source.matchAll(PART)].map(({ groups }) => groups?.["name"]));
    for (const { groups } of source.matchAll(WINDOW)) if (groups?.["name"] && !parts.has(groups["name"])) found.set(groups["name"], groups["base"] ?? "");
  }
  return found;
}

/** @returns {string[]} The window classes no list opens. A settings menu's class only names the window it opens. */
export function unlisted() {
  const opened = new Set([...PEOPLE, ...THINGS, ...PLACES, ...PLAY, ...TABLE].map(({ shows }) => shows));
  return [...windowClasses()].filter(([name, base]) => !opened.has(name) && !opened.has(base.trim())).map(([name]) => name);
}

/**
 * Follow closed windows through the browser's memory.
 * @param {Page} page
 * @returns {Promise<{ follow: (win: Locator) => Promise<void>, held: () => Promise<number>, stop: () => Promise<void> }>} `follow` is told of each window while it is open, and `held` answers how many of them the browser still keeps once it has cleaned up
 */
export async function windowMemory(page) {
  const browser = await page.context().newCDPSession(page);
  const followed = await page.evaluateHandle(() => /** @type {WeakRef<Element>[]} */ ([]));
  return {
    follow: async (win) => {
      await win.evaluate((el, list) => {
        list.push(new WeakRef(el));
      }, followed);
    },
    held: async () => {
      await browser.send("HeapProfiler.collectGarbage");
      return followed.evaluate((list) => list.filter((one) => one.deref()).length);
    },
    stop: () => browser.detach(),
  };
}
