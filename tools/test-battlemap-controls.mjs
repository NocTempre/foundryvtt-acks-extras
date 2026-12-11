/**
 * The Battlemap scene-control group's cases no seat reaches, EXECUTED:
 * `installSceneControls` is run against a stand-in `Hooks`, and the tools its
 * `getSceneControlButtons` handler registers are called as core calls them.
 * What stays here: a scripted activation hands no event and still arms, a
 * palette closed over a brush the sheet or the palette armed disarms it and
 * leaves the toolbar alone, a palette closed with no control current activates
 * nothing, a toolbar render and a scene update that is not a grid change on the
 * scene in view redraw nothing, one predicate names why the Country brush
 * refuses a scene, and a toolbar with no brush button is left alone. The rest
 * (the press on the group's button resting the group, a tool arming, leaving a
 * tool disarming, the brush drawn off with its reason, a palette's close and
 * Escape, a grid change redrawing the tools) is walked on two seats by
 * `tools/e2e/battlemap/battlemap.spec.mjs`.
 */
import assert from "node:assert/strict";

const root = (p) => new URL(`../${p}`, import.meta.url);

const hooks = {};
const activated = [];
globalThis.Hooks = { once() {}, on: (name, fn) => (hooks[name] = fn) };
globalThis.CONST = { GRID_MIN_SIZE: 50, GRID_TYPES: { SQUARE: 1 } };
globalThis.game = {
  i18n: { format: (k) => k, localize: (k) => k },
  user: { isGM: true },
  settings: { register() {}, get: () => null },
};
globalThis.ui = {
  notifications: { info() {}, warn() {}, error() {} },
  controls: { control: { name: "acksBattlemap" }, activate: (arg) => activated.push(arg) },
};
globalThis.foundry = {
  applications: {
    api: {
      ApplicationV2: class {
        render() { return this; }
      },
      HandlebarsApplicationMixin: (Base) => class extends Base {},
      DialogV2: { confirm: async () => true },
    },
    handlebars: { loadTemplates: async () => {} },
  },
  utils: { expandObject: (o) => o, hasProperty: () => false, getProperty: () => undefined },
};
globalThis.canvas = { scene: null, stage: { scale: { x: 1 } } };
globalThis.document = { addEventListener() {}, removeEventListener() {} };
globalThis.PIXI = new Proxy({}, { get: () => class {} });

const { installSceneControls } = await import(root("scripts/battlemap/module.mjs").href);
const { session, CAPTURE_MODES } = await import(root("scripts/battlemap/session.mjs").href);
const { terrainPaint, TerrainPaletteApp } = await import(root("scripts/battlemap/terrain-paint.mjs").href);
const { CONTROL_GROUP } = await import(root("scripts/battlemap/constants.mjs").href);

installSceneControls();
const controls = {};
hooks.getSceneControlButtons(controls);
const group = controls[CONTROL_GROUP];
assert.ok(group, "the hook registers the group");

// What arming leaves behind, recorded where the real objects would act.
const calls = [];
const palettes = [];
session.arm = (mode) => calls.push(["session.arm", mode]);
session.disarm = () => calls.push(["session.disarm"]);
terrainPaint.arm = (...args) => calls.push(["terrainPaint.arm", args[1]?.by]);
terrainPaint.disarm = () => calls.push(["terrainPaint.disarm"]);
TerrainPaletteApp.prototype.render = function render() { palettes.push(this); return this; };

/** A tick for the zero-delay timer the tool schedules. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const reset = () => { calls.length = 0; activated.length = 0; palettes.length = 0; };

// A scripted activation hands no event: it arms, and does not rest the group.
const armedBy = { terrain: ["terrainPaint.arm", "tool"] };
for (const name of [...CAPTURE_MODES, "terrain"]) {
  reset();
  group.tools[name].onChange(undefined, true);
  await tick();
  assert.deepEqual(activated, [], `${name}: a scripted activation does not rest the group`);
  assert.deepEqual(calls[0], name === "terrain" ? armedBy.terrain : ["session.arm", name], `${name}: a scripted activation arms`);
  assert.equal(palettes.length, name === "terrain" ? 1 : 0, `${name}: the palette opens for the brush alone`);
}

// Closing the palette disarms the brush whatever armed it, and only one the
// toolbar's tool armed touches the toolbar.
const closePalette = (armed, { control = CONTROL_GROUP, tool = "terrain" } = {}) => {
  reset();
  terrainPaint.armedBy = armed;
  ui.controls.control = control ? { name: control } : null;
  ui.controls.tool = tool ? { name: tool } : null;
  new TerrainPaletteApp()._onClose({});
};

closePalette("tool", { control: null, tool: null });
assert.deepEqual(activated, [], "no control current: nothing is activated");

for (const by of ["sheet", "palette"]) {
  closePalette(by);
  assert.deepEqual(calls, [["terrainPaint.disarm"]], `${by}: a palette closed over its brush disarms it`);
  assert.deepEqual(activated, [], `${by}: and does not touch the toolbar`);
}

// One predicate names why the Country brush is refused a scene, and the toolbar
// is left alone where it holds no brush button.
const paint = await import(root("scripts/battlemap/terrain-paint.mjs").href);
Object.assign(CONST.GRID_TYPES, { GRIDLESS: 0, HEXODDR: 2, HEXEVENR: 3, HEXODDQ: 4, HEXEVENQ: 5 });
const square = { grid: { type: CONST.GRID_TYPES.SQUARE } };
const hex = { grid: { type: CONST.GRID_TYPES.HEXODDQ } };
const gridless = { grid: { type: CONST.GRID_TYPES.GRIDLESS } };
assert.equal(paint.brushRefusalKey(hex), null, "a hex grid refuses nothing");
for (const scene of [square, gridless, null]) {
  assert.equal(paint.brushRefusalKey(scene), "ACKS-BATTLEMAP.terrain.hexOnly", "any other grid refuses with the key the click speaks");
}
assert.doesNotThrow(() => paint.markBrushControl({ querySelector: () => null }, square), "a toolbar with no brush button is left alone");

// A grid change redraws the tools on the scene in view only; another change, or another scene, does not.
canvas.scene = square;
const rendered = [];
ui.controls.render = (arg) => rendered.push(arg);
hooks.updateScene(square, { name: "x" });
hooks.updateScene({ grid: {} }, { grid: { type: 1 } });
assert.equal(rendered.length, 0, "another change, or another scene, does not redraw the tools");
canvas.scene = null;

console.log("battlemap controls: ok");
