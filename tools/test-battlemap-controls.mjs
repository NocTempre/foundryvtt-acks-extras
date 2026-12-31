/**
 * The Battlemap scene-control group's cases no seat reaches, EXECUTED:
 * `installSceneControls` is run against a stand-in `Hooks`, and the tools its
 * `getSceneControlButtons` handler registers are called as core calls them.
 * What stays here: a scripted activation hands no event and still arms. The
 * rest (the press on the group's button resting the group, a tool arming,
 * leaving a tool disarming) is walked by `tools/e2e/battlemap/battlemap.spec.mjs`.
 */
import { stage } from "./foundry-mock.mjs";
import assert from "node:assert/strict";


const hooks = {};
const activated = [];
stage({ Hooks: { on: (name, fn) => (hooks[name] = fn) } });
globalThis.CONST = { GRID_MIN_SIZE: 50, GRID_TYPES: { SQUARE: 1 } };
stage({ game: { user: { isGM: true }, settings: { get: () => null } } });
stage({ ui: { controls: { control: { name: "acksBattlemap" }, activate: (arg) => activated.push(arg) } } });
stage({ foundry: {
  applications: { api: {
    ApplicationV2: class {
      render() { return this; }
    },
    DialogV2: { confirm: async () => true },
  } },
  utils: { expandObject: (o) => o, getProperty: () => undefined },
} });
globalThis.canvas = { scene: null, stage: { scale: { x: 1 } } };
globalThis.document = { addEventListener() {}, removeEventListener() {} };
globalThis.PIXI = new Proxy({}, { get: () => class {} });

const { installSceneControls } = await import("../scripts/battlemap/module.mjs");
const { session, CAPTURE_MODES } = await import("../scripts/battlemap/session.mjs");
const { CONTROL_GROUP } = await import("../scripts/battlemap/constants.mjs");

installSceneControls();
const controls = {};
hooks.getSceneControlButtons(controls);
const group = controls[CONTROL_GROUP];
assert.ok(group, "the hook registers the group");

// What arming leaves behind, recorded where the real objects would act.
const calls = [];
session.arm = (mode) => calls.push(["session.arm", mode]);
session.disarm = () => calls.push(["session.disarm"]);

/** A tick for the zero-delay timer the tool schedules. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const reset = () => { calls.length = 0; activated.length = 0; };

// A scripted activation hands no event: it arms, and does not rest the group.
for (const name of CAPTURE_MODES) {
  reset();
  group.tools[name].onChange(undefined, true);
  await tick();
  assert.deepEqual(activated, [], `${name}: a scripted activation does not rest the group`);
  assert.deepEqual(calls[0], ["session.arm", name], `${name}: a scripted activation arms`);
}

console.log("battlemap controls: ok");
