// @ts-check
/**
 * The tabs of every window of the module, reached and pressed from the keyboard
 * (scripts/lib/tab-keys.mjs): core's bare anchors take the focus, Enter and
 * Space press them once however often the window is drawn, a tab that is a
 * button is left as it is, and so is a window that is not the module's.
 *
 * Stand-in elements; that the focus shows and the page turns is the live walk's.
 */
import assert from "node:assert/strict";
import { keyboardWindow } from "../scripts/lib/tab-keys.mjs";
import { passed, test } from "./suite.mjs";

/** @param {string} tagName */
function tabOf(tagName) {
  /** @type {Map<string, string>} */ const attributes = new Map();
  /** @type {((event: object) => void)[]} */ const heard = [];
  return {
    tagName, attributes, presses: 0,
    hasAttribute: (/** @type {string} */ name) => attributes.has(name),
    setAttribute: (/** @type {string} */ name, /** @type {string} */ value) => attributes.set(name, value),
    get tabIndex() { return Number(attributes.get("tabindex")); },
    set tabIndex(/** @type {number} */ at) { attributes.set("tabindex", String(at)); },
    addEventListener: (/** @type {string} */ _type, /** @type {(event: object) => void} */ listener) => heard.push(listener),
    click() { this.presses += 1; },
    key(/** @type {string} */ key) { for (const listener of heard) listener({ key, preventDefault: () => undefined }); },
  };
}

/** @type {(wears: string, tabs: object[]) => Element} */
const windowOf = (wears, tabs) => /** @type {Element} */ (/** @type {unknown} */ ({ matches: (/** @type {string} */ sel) => sel === wears, querySelectorAll: (/** @type {string} */ sel) => (sel.startsWith("nav.tabs") ? tabs : []) }));

test("a tab drawn as a bare anchor takes the focus, and Enter and Space press it once", () => {
  const tab = tabOf("A");
  const win = windowOf(".acks-extras", [tab]);
  keyboardWindow(win);
  keyboardWindow(win);
  assert.equal(tab.attributes.get("tabindex"), "0");
  assert.equal(tab.attributes.get("data-keyboard-focus"), "true");
  for (const key of ["Enter", " ", "a"]) tab.key(key);
  assert.equal(tab.presses, 2);
});

test("a tab that is a button, and a window of another's, are left as they are", () => {
  const [button, foreign] = [tabOf("BUTTON"), tabOf("A")];
  keyboardWindow(windowOf(".acks-extras", [button]));
  keyboardWindow(windowOf(".other", [foreign]));
  keyboardWindow(null);
  assert.deepEqual([button.attributes.size, foreign.attributes.size], [0, 0]);
});

console.log(`\n${passed} passed`);
