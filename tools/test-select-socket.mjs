// @ts-check
/**
 * The keyboard after a pick from the list of a drop down drawn as a socket
 * (scripts/lib/select-socket.mjs): a pick that draws the window again leaves the
 * focus on the new page's list button, and one the user has moved on from does not.
 * A small tree of plain objects stands in for the window; `tools/e2e/formation/pick-keyboard.spec.mjs`
 * asks the same of a real one.
 */
import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
import { passed, testAsync } from "./suite.mjs";

/** @typedef {{nodeType: number, press?: (event: object) => void, focus?: () => void}} Node_ */
/** @typedef {{button: Node_ | null, replaceChildren: () => void, querySelector: (wanted: string) => object | null, contains: (one: object | null) => boolean}} Place */
/** @typedef {{value: string, text: string, dataset: object, disabled: boolean, selected: boolean, closest: () => null}} Option_ */
/** @typedef {{name: string, place: Place | null, options: Option_[], addEventListener: (type: string, fn: () => void) => void, [more: string]: unknown}} Select */
/** @typedef {{nodeType: number, selects: Select[], querySelectorAll: () => Select[], contains: (one: Select) => boolean}} Win */

const nothing = () => undefined;
const body = { nodeType: 1 };
const page = { body, documentElement: { nodeType: 1 }, activeElement: /** @type {object} */ (body), createElement: () => makePlace(), querySelector: () => null };
/** @type {Map<string, (app: object, root: Win) => void>} */
const hooks = new Map();
/** @type {Win} The window that stands open: a button off its page takes no focus. */
let open = { nodeType: 1, selects: [], querySelectorAll: () => [], contains: () => false };

Object.assign(globalThis, {
  document: page,
  MutationObserver: class { observe = nothing; },
  Hooks: { on: (/** @type {string} */ name, /** @type {(app: object, root: Win) => void} */ fn) => hooks.set(name, fn) },
  CONFIG: {},
  game: { actors: new Map(), i18n: { localize: (/** @type {string} */ key) => key, format: (/** @type {string} */ key) => key } },
  fromUuidSync: () => null,
  foundry: {
    utils: { parseHTML: (/** @type {string} */ html) => html },
    applications: {
      // The template is fetched, so a socket is drawn after its window's render is over.
      handlebars: { renderTemplate: () => setTimeout(1, "") },
      api: { DialogV2: { prompt: () => Promise.resolve("Actor.b") } },
    },
  },
});
const { installSelectSockets } = await import("../scripts/lib/select-socket.mjs");

/** The element a select is drawn in: one bucket with the button that opens its list. */
function makePlace() {
  const place = {
    dataset: {}, classList: { toggle: nothing }, setAttribute: nothing, button: /** @type {Node_ | null} */ (null),
    replaceChildren() {
      place.button = {
        nodeType: 1,
        focus() {
          if (place.button && open.selects.some((select) => select.place === place)) page.activeElement = place.button;
        },
        ...{
          addEventListener(/** @type {string} */ _type, /** @type {(event: object) => void} */ fn) {
            if (place.button) place.button.press = fn;
          },
        },
      };
    },
    querySelector: (/** @type {string} */ wanted) => (wanted === "button" ? place.button : { dataset: {}, addEventListener: nothing, querySelectorAll: () => [], querySelector: (/** @type {string} */ inner) => (inner.includes("socketList") ? place.button : null) }),
    contains: (/** @type {object | null} */ one) => Boolean(one) && Object.is(one, place.button),
  };
  return place;
}

/**
 * One `<select>` of two people, the first of them picked.
 * @param {string} name
 * @returns {Select}
 */
function makeSelect(name) {
  /** @type {{type: string, fn: () => void}[]} */
  const heard = [];
  const bare = { outerHTML: `<select name="${name}">`, removeAttribute: nothing };
  const options = ["Actor.a", "Actor.b"].map((value) => ({ value, text: value, dataset: {}, disabled: false, selected: value === "Actor.a", closest: () => null }));
  /** @type {Select} */
  const select = {
    place: null, name, options, ...bare, dataset: {}, style: {}, labels: [], attributes: [], multiple: false, disabled: false, hidden: false, ownerDocument: page,
    selectedOptions: options.slice(0, 1),
    getAttribute: () => name,
    cloneNode: () => ({ ...bare }),
    addEventListener(/** @type {string} */ type, /** @type {() => void} */ fn) { heard.push({ type, fn }); },
    dispatchEvent(/** @type {{type: string}} */ { type }) { for (const one of heard) if (one.type === type) one.fn(); },
    after(/** @type {Place} */ place) { select.place = place; },
  };
  return select;
}

/** @param {Win} root */
const drawn = (root) => hooks.get("renderApplicationV2")?.({ options: { classes: ["acks-extras"] } }, root);

/**
 * A window of the module with these drop downs, drawn.
 * @param {string[]} names
 */
async function openWindow(...names) {
  open = { nodeType: 1, selects: names.map(makeSelect), querySelectorAll: () => open.selects, contains: (one) => open.selects.includes(one) };
  drawn(open);
  await setTimeout(10);
}

/**
 * Take the list's answer in a socket whose window draws its page again on the change.
 * @param {number} at
 * @param {object} then what holds the focus when the page is drawn
 */
async function pick(at, then) {
  const select = open.selects[at];
  const button = select?.place?.button;
  select?.addEventListener("change", () => {
    open.selects = open.selects.map(({ name }) => makeSelect(name));
    page.activeElement = then;
    drawn(open);
  });
  button?.focus?.();
  button?.press?.({ preventDefault: nothing, stopPropagation: nothing });
  await setTimeout(20);
  assert.notEqual(open.selects[at], select, "the page was drawn again");
}

installSelectSockets();

await testAsync("a pick that draws the window again leaves the keyboard on the same socket's list button", async () => {
  await openWindow("system.liege", "system.employer");
  await pick(1, body);
  const button = open.selects[1]?.place?.button;
  assert.ok(button, "the new page's socket is drawn");
  assert.equal(page.activeElement === button, true);
});

await testAsync("focus the user has since put elsewhere is left there", async () => {
  await openWindow("system.employer");
  const field = { nodeType: 1 };
  await pick(0, field);
  assert.equal(page.activeElement, field);
});

console.log(`${passed} checks passed.`);
