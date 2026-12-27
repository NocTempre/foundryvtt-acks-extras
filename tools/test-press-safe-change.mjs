/**
 * `writeOnChange` (scripts/lib/press-safe-change.mjs) at the edges a seat
 * cannot raise: a pointercancel releases a held change, a press on something
 * that is not a control holds nothing, and after a release the next change is
 * written once. That a change made during a press on a control lands with the
 * click, and one made with no press lands at once, is
 * `tools/e2e/lib/press-focus.spec.mjs`.
 */
import assert from "node:assert/strict";
import { drawnOnce, keepPress, writeOnChange } from "../scripts/lib/press-safe-change.mjs";
import { passed, testAsync as check } from "./suite.mjs";

/** An EventTarget standing in for a DOM node, matched by a fixed answer to `closest`. */
class Node extends EventTarget {
  constructor({ control = false, value = "" } = {}) {
    super();
    this.control = control;
    this.value = value;
  }

  closest(selector) {
    return selector !== "select" && (this.control || selector === "*") ? this : null;
  }
}

/** Dispatch `type` so its target is `node`, through `root`'s listeners as the DOM would bubble it. */
const fire = (root, node, type) => {
  const event = new Event(type);
  Object.defineProperty(event, "target", { value: node });
  root.dispatchEvent(event);
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

const setup = () => {
  const doc = new EventTarget();
  const root = new EventTarget();
  root.ownerDocument = doc;
  const writes = [];
  writeOnChange(root, (field) => writes.push(field.value));
  return { doc, root, writes };
};

await check("a pointercancel releases the held change too", async () => {
  const { doc, root, writes } = setup();
  fire(root, new Node({ control: true }), "pointerdown");
  fire(root, new Node({ value: "c" }), "change");
  doc.dispatchEvent(new Event("pointercancel"));
  await tick();
  assert.deepEqual(writes, ["c"]);
});

await check("a press on something that is not a control holds nothing", async () => {
  const { root, writes } = setup();
  fire(root, new Node(), "pointerdown");
  fire(root, new Node({ value: "d" }), "change");
  assert.deepEqual(writes, ["d"]);
});

await check("after a release, the next change is written at once and only once", async () => {
  const { doc, root, writes } = setup();
  fire(root, new Node({ control: true }), "pointerdown");
  doc.dispatchEvent(new Event("pointerup"));
  await tick();
  assert.deepEqual(writes, [], "a press with no change writes nothing");
  fire(root, new Node({ value: "e" }), "change");
  assert.deepEqual(writes, ["e"]);
  doc.dispatchEvent(new Event("pointercancel"));
  await tick();
  assert.deepEqual(writes, ["e"], "a stray pointercancel after the press writes nothing more");
});

await check("a window's redraw waits for the press on any part of it, a release nobody saw included, and one with no press does not", async () => {
  const { doc, root } = setup();
  const app = { _renderHTML: (/** @type {string} */ context) => Promise.resolve(context) };
  keepPress(app, root);
  /** @type {unknown[]} */
  const drawn = [];
  const draw = async (/** @type {string} */ what) => drawn.push(await app._renderHTML(what));
  await draw("first");
  for (const [end, buttons] of [["pointerup", 0], ["pointermove", 0]]) {
    fire(root, new Node(), "pointerdown");
    const late = draw(end);
    doc.dispatchEvent(Object.assign(new Event("pointermove"), { buttons: 1 }));
    await tick();
    assert.equal(drawn.includes(end), false, "the press is still down");
    doc.dispatchEvent(Object.assign(new Event(end), { buttons }));
    await late;
  }
  assert.deepEqual(drawn, ["first", "pointerup", "pointermove"]);
});

await check("the windows of a document draw once after a job of many writes, a closed one not at all, and one asked to open at once", async () => {
  /** @type {string[]} */
  const drawn = [];
  // The method is the class's, so a window let go must show it again.
  const drawing = { rendered: true, name: "", render(/** @type {unknown} */ options) {
    drawn.push(`${this.name}${options ? " opens" : ""}`);
    return Promise.resolve(this);
  } };
  const [sheet, shut, idle] = ["sheet", "shut", "idle"].map((name) => Object.assign(/** @type {(proto: object) => typeof drawing} */ (Object.create)(drawing), { name }));
  const doc = { apps: { sheet, shut, idle } };
  const write = () => Promise.all([sheet.render(false), shut.render(false)]);
  await drawnOnce(doc, async () => {
    await write();
    await drawnOnce(doc, write);
    await sheet.render({ force: true });
    shut.rendered = false;
    assert.deepEqual(drawn, ["sheet opens"], "nothing draws before the outer job ends");
  });
  assert.deepEqual(drawn, ["sheet opens", "sheet"]);
  await assert.rejects(drawnOnce(doc, () => Promise.reject(new Error("refused"))), /refused/u);
  await sheet.render(false);
  assert.deepEqual(drawn, ["sheet opens", "sheet", "sheet"], "a job that fails lets go too");
});

console.log(`test-press-safe-change: ${passed} passed`);
