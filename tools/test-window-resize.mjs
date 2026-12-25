/**
 * Which application is a window of this module (scripts/lib/window-resize.mjs).
 *
 * `isModuleWindow` on plain objects. That the hook gives such a window its
 * drag corner, and leaves a core window without one, is the smoke's to prove
 * (tools/e2e/smoke.spec.mjs).
 */
import assert from "node:assert/strict";
import { installWindowResize, isModuleWindow } from "../scripts/lib/window-resize.mjs";
import { passed, test as ok } from "./suite.mjs";

const app = (classes) => ({ options: { classes } });

ok("a window of this module is told by the module's class or a class it prefixes", () => {
  assert.equal(isModuleWindow(app(["acks-extras"])), true);
  assert.equal(isModuleWindow(app(["acks-ui", "acks-extras-importer-dialog"])), true);
});

ok("a window of anyone else is not, a look-alike prefix included", () => {
  assert.equal(isModuleWindow(app(["acks-ui", "acks", "acks2"])), false);
  assert.equal(isModuleWindow(app(["acks-extrasy"])), false);
  assert.equal(isModuleWindow(app(undefined)), false);
  assert.equal(isModuleWindow(null), false);
});

ok("a window opens at the size its class names, at the seat's type size, and a size given to it is kept", () => {
  let rootPx = 16;
  /** @type {Record<string, string>} */
  const board = { "--acks-extras-win-form": "640px", "--acks-extras-win-tall": "680px" };
  /** @type {Record<string, (...args: unknown[]) => void>} */
  const hooks = {};
  Object.assign(globalThis, {
    Hooks: { on: (/** @type {string} */ name, /** @type {() => void} */ fn) => Object.assign(hooks, { [name]: fn }) },
    document: { body: {}, documentElement: {} },
    getComputedStyle: () => ({ fontSize: `${rootPx}px`, getPropertyValue: (/** @type {string} */ name) => board[name] ?? "" }),
  });
  installWindowResize();
  /** @type {(given?: {width?: number}) => unknown[]} */
  const open = (given) => {
    const win = { hasFrame: true, options: { classes: ["acks-extras", "acks-extras-win--form", "acks-extras-win--tall"], window: {}, position: { width: "auto", height: "auto" } } };
    const render = { isFirstRender: true, window: {}, position: { width: "auto", height: "auto", ...given } };
    hooks["preRenderApplicationV2"]?.(win, {}, render);
    return [render.position.width, render.position.height];
  };
  assert.deepEqual(open(), [640, 680]);
  rootPx = 32;
  assert.deepEqual(open(), [1280, 1360]);
  assert.deepEqual(open({ width: 500 }), [500, 1360]);
});

console.log(`${passed} checks passed.`);
