/**
 * Which application is a window of this module (scripts/lib/window-resize.mjs).
 *
 * `isModuleWindow` on plain objects. That the hook gives such a window its
 * drag corner, and leaves a core window without one, is the smoke's to prove
 * (tools/e2e/smoke.spec.mjs).
 */
import assert from "node:assert/strict";
import { isModuleWindow } from "../scripts/lib/window-resize.mjs";

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log("ok   " + name); };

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

console.log(`${passed} checks passed.`);
