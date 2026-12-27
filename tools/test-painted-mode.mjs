// @ts-check
/**
 * A map mode that reads tables, on a world that opens its map before they are
 * read (`scripts/battlemap/painted-mode.mjs`).
 *
 * Run: node tools/test-painted-mode.mjs
 */
import assert from "node:assert/strict";
import { passed, testRound } from "./suite.mjs";

/** @this {object} */
function Container() {
  Object.assign(this, { removeChildren: () => [] });
}
Object.assign(globalThis, { game: { user: { isGM: true } }, PIXI: { Container } });
const { drawPainted, paintedMode, panelOf } = await import("../scripts/battlemap/painted-mode.mjs");

const scene = /** @type {never} */ ({ id: "road" });
const controls = { addChild: (/** @type {object} */ child) => Object.assign(child, { parent: controls }) };
const board = /** @type {never} */ ({ scene, controls });
const view = { mode: "routes", opacity: 1, handout: false };
const panel = /** @type {never} */ ({ template: "routes" });
let held = false;
let landing = true;
let painted = 0;
let drawn = 0;
const again = () => {
  drawn++;
  drawPainted(board, view, again);
};
paintedMode({
  key: "routes",
  label: "routes",
  act: () => undefined,
  rules: {
    settled: () => held,
    load: () => Promise.resolve().then(() => {
      held = landing;
    }),
  },
  paint: () => {
    assert.ok(held, "painted before the tables were in hand");
    painted++;
  },
  panel: () => {
    assert.ok(held, "its panel was read before the tables were in hand");
    return panel;
  },
});
const t = testRound(() => {
  held = false;
  landing = true;
  painted = 0;
  drawn = 0;
});
const settle = () => new Promise((resolve) => {
  setTimeout(resolve);
});

await t("nothing is painted or read until the tables land, and then once", async () => {
  drawPainted(board, view, again);
  assert.deepEqual([painted, panelOf("routes", scene)], [0, null]);
  await settle();
  assert.deepEqual([painted, drawn, panelOf("routes", scene)], [1, 1, panel]);
});

await t("tables that did not land are not asked for over and over", async () => {
  landing = false;
  drawPainted(board, view, again);
  await settle();
  assert.deepEqual([painted, drawn], [0, 0]);
});

await t("tables already in hand are painted at once", () => {
  held = true;
  drawPainted(board, view, again);
  assert.deepEqual([painted, drawn], [1, 0]);
});

console.log(`test-painted-mode: ${passed} checks passed.`);
