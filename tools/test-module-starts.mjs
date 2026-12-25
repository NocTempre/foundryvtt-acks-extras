// @ts-check
/**
 * The module starts: its entry, and every other file under `scripts/`, loads
 * where Foundry has not yet made `game.i18n`, `game.settings` or a world.
 * Language is read when something is drawn, never while a file loads: a read
 * that throws there stops the whole module, and each one found is named here.
 *
 * Foundry's classes answer to any name, so this says nothing of what a hook does.
 *
 * Usage: node tools/test-module-starts.mjs
 */
import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { registerHooks } from "node:module";
import { passed, testAsync } from "./suite.mjs";

const ROOT = new URL("../", import.meta.url);

/** @type {Set<string>} */
const loaded = new Set();
registerHooks({
  load(url, context, next) {
    loaded.add(url);
    return next(url, context);
  },
});

/**
 * Something that is whatever a loading file takes it for: a class, a call or a bag of either.
 * @returns {object}
 */
function anything() {
  /** @type {Map<string | symbol, unknown>} */
  const held = new Map();
  held.set("then", undefined).set(Symbol.toPrimitive, () => "").set(Symbol.iterator, () => [].values());
  /** A class to extend. */
  function Made() { /* holds nothing */ }
  held.set("prototype", Made.prototype);
  return new Proxy(Made, {
    get(_made, key) {
      if (!held.has(key)) held.set(key, anything());
      return held.get(key);
    },
    set: (_made, key, value) => Boolean(held.set(key, value)),
    apply: anything,
  });
}

/** @type {Set<string>} */
const early = new Set();
const game = {
  /** Answers, so that one early read does not hide the next. */
  get i18n() {
    const lines = (new Error("read").stack ?? "").split("\n").filter((line) => line.includes("/scripts/"));
    early.add(lines.map((line) => line.slice(line.indexOf("/scripts/") + 1).replace(")", "")).join(" < "));
    return { localize: String, format: String, has: () => false, lang: "en" };
  },
};
const world = Object.fromEntries(["foundry", "CONFIG", "CONST", "ui"].map((name) => [name, anything()]));
Object.assign(globalThis, world, { game, canvas: {}, Hooks: { on: () => 0, once: () => 0, off: () => true, call: () => true, callAll: () => true } });

await testAsync("the entry loads before Foundry has a language, a setting or a world", async () => {
  await import("../scripts/module.mjs");
});

await testAsync("so does every file it leaves for later", async () => {
  await import("../scripts/henchmen/apps/train-dialog.mjs");
  await import("../scripts/importer/condition-labels.mjs");
  await import("../scripts/importer/ocr.mjs");
  await import("../scripts/importer/picture-text.mjs");
  await import("../scripts/lib/board-tables.mjs");
  await import("../scripts/lib/data/gear-extras.mjs");
  await import("../scripts/lib/door-pick.mjs");
  await import("../scripts/magic/cast-control.mjs");
  await import("../scripts/magic/apps/cast-dialog.mjs");
  await import("../scripts/magic/apps/devotion-window.mjs");
  await import("../scripts/magic/apps/item-design-window.mjs");
  await import("../scripts/magic/apps/sacrifice-window.mjs");
  await import("../scripts/markets/engine/till.mjs");
  await import("../scripts/monsters/kits-app.mjs");
  await import("../scripts/monsters/recipe-editor.mjs");
  const files = globSync("scripts/**/*.mjs", { cwd: ROOT }).map((file) => file.replaceAll("\\", "/"));
  assert.ok(files.length > 0);
  assert.deepEqual(files.filter((file) => !loaded.has(new URL(file, ROOT).href)), [], "import these here too");
});

await testAsync("no file reads language while it loads", () => {
  assert.deepEqual([...early], [], "read these when something is drawn, not at the top of the file");
  return Promise.resolve();
});

console.log(`module starts: ${passed} passed`);
