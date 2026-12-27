/**
 * Which application is a window of this module (scripts/lib/window-resize.mjs).
 *
 * `isModuleWindow` on plain objects. That the hook gives such a window its
 * drag corner, and leaves a core window without one, is the smoke's to prove
 * (tools/e2e/smoke.spec.mjs).
 */
import assert from "node:assert/strict";
import { installWindowResize, isModuleWindow } from "../scripts/lib/window-resize.mjs";
import { spotFor } from "../scripts/lib/window-place.mjs";
import { redrawOpening } from "../scripts/lib/watch-mixin.mjs";
import { isLoose, kindOf, takeFrame } from "../scripts/lib/window-frame.mjs";
import { passed, test as ok } from "./suite.mjs";

class Sheet { options = {}; }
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
  const board = { "--acks-extras-win-form": "640px", "--acks-extras-win-tall": "680px", "--acks-extras-frame-object": "framed", "--acks-extras-frame-holder": "framed", "--acks-extras-frame-other": "none" };
  /** @type {Record<string, (...args: unknown[]) => void>} */
  const hooks = {};
  Object.assign(globalThis, {
    Hooks: { on: (/** @type {string} */ name, /** @type {() => void} */ fn) => Object.assign(hooks, { [name]: fn }) },
    document: { body: {}, documentElement: {} },
    foundry: { applications: { api: { DocumentSheetV2: Sheet } } },
    getComputedStyle: () => ({ fontSize: `${rootPx}px`, getPropertyValue: (/** @type {string} */ name) => board[name] ?? "" }),
  });
  installWindowResize();
  /** @type {(given?: {width?: number}) => unknown[]} */
  const open = (given) => {
    const win = { constructor: { DEFAULT_OPTIONS: {} }, hasFrame: true, position: {}, options: { classes: ["acks-extras", "acks-extras-holder", "acks-extras-win--form", "acks-extras-win--tall"], window: {}, position: { width: "auto", height: "auto" } } };
    const render = { isFirstRender: true, window: {}, position: { width: "auto", height: "auto", ...given } };
    hooks["preRenderApplicationV2"]?.(win, {}, render);
    return [render.position.width, render.position.height];
  };
  assert.deepEqual(open(), [640, 680]);
  rootPx = 32;
  assert.deepEqual(open(), [1280, 1360]);
  assert.deepEqual(open({ width: 500 }), [500, 1360]);
});

ok("the board says which kinds of window have a frame: one without is not sized and not minimized", () => {
  /** @type {Record<string, string>} */
  const board = { "--acks-extras-frame-object": "framed", "--acks-extras-frame-holder": "framed", "--acks-extras-frame-other": "none" };
  Object.assign(globalThis, { getComputedStyle: () => ({ getPropertyValue: (/** @type {string} */ name) => board[name] ?? "" }) });
  const taken = (/** @type {object} */ base, /** @type {string[]} */ ...classes) => {
    /** @type {{options: {classes: string[], window: {minimizable: boolean}}}} */
    const win = Object.assign(base, { options: { classes: ["acks-extras", ...classes], window: { minimizable: true } } });
    /** @type {{window: {resizable?: boolean}}} */
    const render = { window: {} };
    takeFrame(win, render);
    return [kindOf(win), isLoose(win), render.window.resizable, win.options.window.minimizable];
  };
  assert.deepEqual(taken(new Sheet()), ["object", false, true, true]);
  assert.deepEqual(taken({}, "acks-extras-holder"), ["holder", false, true, true]);
  assert.deepEqual(taken({}), ["other", true, false, false]);
  board["--acks-extras-frame-other"] = "framed";
  assert.deepEqual(taken({}), ["other", false, true, true]);
});

ok("a window opens clear of another's close button, and with its own where the other cannot cover it", () => {
  const screen = { width: 1252, height: 1000, across: 1600 };
  const tall = { width: 1180, height: 680, bar: 66 };
  const low = { width: 780, height: 368, bar: 40 };
  /** @type {(one: {width: number, height: number, bar: number}, two: {width: number, height: number, bar: number}) => boolean[]} is each one's close button clear of the other */
  const shuts = (one, two) => {
    const first = { ...one, ...spotFor(one, screen, []) };
    const second = { ...two, ...spotFor(two, screen, [first]) };
    const clear = (/** @type {typeof first} */ of, /** @type {typeof first} */ under) => of.left + of.width - 10 >= under.left + under.width || of.top + of.bar <= under.top || of.top >= under.top + under.height;
    return [clear(first, second), clear(second, first)];
  };
  assert.deepEqual(shuts(tall, low)[0], true);
  assert.deepEqual(shuts(low, tall), [true, true]);
});

ok("on a small screen the third of three large windows keeps a title bar to take it by, whichever is raised over the rest", () => {
  const screen = { width: 1304, height: 768, across: 1366, tools: 88 };
  const wide = { width: 1180, height: 680, bar: 65 };
  const open = [{ ...wide, left: 0, top: 44 }, { ...wide, left: 124, top: 88 }];
  for (const size of [{ width: 900, height: 680, bar: 65 }, { width: 900, height: 680, bar: 40 }]) {
    const all = [...open, { ...size, ...spotFor(size, screen, open) }];
    for (const one of all) {
      const y = one.top + one.bar / 2;
      const free = Array.from({ length: one.width }, (_, step) => one.left + step).filter((x) => all.every((other) => other === one || x < other.left || x >= other.left + other.width || y < other.top || y >= other.top + other.height));
      assert.ok(free.length >= 48, `the window at ${one.left}, ${one.top}`);
    }
  }
});

ok("where the screen has no room to keep every title bar in reach, a new window stays in reach beside the ones used last", () => {
  const screen = { width: 1252, height: 1000, across: 1600, tools: 88 };
  const wide = { width: 1180, height: 680, bar: 65 };
  const back = { ...wide, height: 670, left: 72, top: 40 };
  const front = { ...wide, left: 0, top: 0 };
  for (const width of [900, 1180]) {
    const { left, top } = spotFor({ ...wide, width }, screen, [back, front]);
    const y = top + wide.bar / 2;
    assert.ok(y > front.height || left + width - 48 >= front.left + front.width, `${width} wide at ${left}, ${top}`);
  }
});

ok("the windows used over the map open with its middle, the scene controls and each other's title bar free", () => {
  const setup = { width: 480, height: 680, bar: 40, own: { left: 120, top: 70 } };
  const brush = { width: 380, height: 662, bar: 40, own: { left: 120, top: 70 } };
  const modes = { width: 380, height: 450, bar: 40, own: { left: Number.MAX_SAFE_INTEGER, top: 70 } };
  for (const screen of [{ width: 1252, height: 1000, across: 1600, tools: 88 }, { width: 1018, height: 768, across: 1366, tools: 88 }]) {
    for (const order of [[brush], [setup, brush], [setup, brush, modes], [brush, modes], [setup, modes, brush]]) {
      /** @type {{left: number, top: number, width: number, height: number, bar: number}[]} */
      const open = [];
      for (const { own, ...size } of order) open.push({ ...size, ...spotFor(size, screen, open, own) });
      const at = (/** @type {number} */ x, /** @type {number} */ y) => open.findLast((one) => x >= one.left && x < one.left + one.width && y >= one.top && y < one.top + one.height);
      assert.equal(at(screen.across / 2, screen.height / 2), undefined, `the middle at ${screen.across}`);
      for (const one of open) {
        assert.ok(one.left >= screen.tools && one.left + one.width <= screen.width);
        assert.equal(at(one.left + one.width - 10, one.top + 20), one, `its close button at ${screen.across}`);
      }
    }
  }
  assert.deepEqual(spotFor(brush, { width: 1252, height: 1000, across: 1600, tools: 88 }, [], brush.own), { left: 120, top: 70 });
});

ok("a sheet still opening is drawn again when its document, or one inside it, changes; one core knows of is left to core", () => {
  /** @type {string[]} */
  const drawn = [];
  const sheet = (/** @type {string} */ id, classes = ["acks-extras"]) => ({ id, options: { classes }, render: () => drawn.push(id) });
  const [market, known] = [sheet("market"), sheet("known")];
  redrawOpening({ _sheet: null, apps: {}, parent: { _sheet: market, apps: {} } });
  redrawOpening({ _sheet: known, apps: { known } });
  redrawOpening({ _sheet: sheet("other", ["core"]), apps: {} });
  assert.deepEqual(drawn, ["market"]);
});

console.log(`${passed} checks passed.`);
