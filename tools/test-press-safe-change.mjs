/**
 * `writeOnChange` (scripts/lib/press-safe-change.mjs) at the edges a seat
 * cannot raise: a pointercancel releases a held change, a press on something
 * that is not a control holds nothing, and after a release the next change is
 * written once. That a change made during a press on a control lands with the
 * click, and one made with no press lands at once, is
 * `tools/e2e/lib/press-focus.spec.mjs`.
 */
import assert from "node:assert/strict";
import { writeOnChange } from "../scripts/lib/press-safe-change.mjs";

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok ${name}`);
};

/** An EventTarget standing in for a DOM node, matched by a fixed answer to `closest`. */
class Node extends EventTarget {
  constructor({ control = false, value = "" } = {}) {
    super();
    this.control = control;
    this.value = value;
  }

  closest() {
    return this.control ? this : null;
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

console.log(`test-press-safe-change: ${passed} passed`);
