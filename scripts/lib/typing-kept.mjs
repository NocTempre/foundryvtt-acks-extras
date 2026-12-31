// @ts-check
/**
 * Typing that outlives a redraw. A sheet that saves on every change redraws
 * when the save lands, and by then the user is typing in the next field: the
 * browser would commit the half-typed text as its field is removed, and the
 * fresh field would open without it. `installTypingKept` carries the focused
 * field's text and caret, and a value committed while the redraw was under
 * way, into every redraw of every window of this module; `header-band.mjs` uses the same steps for the band it moves itself.
 */
import { focusIsLost, identity, PRESS_FOCUS_TTL_MS } from "./press-focus.mjs";
import { writesLanded } from "./record-delete.mjs";
import { elementOf, isElement } from "./util.mjs";
import { isModuleWindow } from "./window-resize.mjs";

/**
 * The commit-on-blur hook armed on a restored field, by the element that outlives the redraw (a header, a window's content), so the next redraw can drop it before its field is removed.
 * @type {WeakMap<Element, AbortController>}
 */
const blurHooks = new WeakMap();

/** @typedef {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement} NamedControl  A field of a window's form. */

/** @typedef {{key: string, index: number, count: number, text: boolean, dirty: boolean, value: string, start: number | null, end: number | null, direction: "forward" | "backward" | "none" | null, caretless: boolean}} HeldField */

/**
 * Keep a `change` from reaching the form. Removing a focused field with typed
 * text makes the browser fire `change` on it, which would save half a word.
 * @param {Event} ev
 */
export const swallow = (ev) => {
  ev.stopPropagation();
};

/** The fields a redraw carries. A file box takes no value from a script; a button takes the focus alone, for the Enter that follows a Tab onto it. */
const FIELDS = "input:not([type=file]), select, textarea, button";

/**
 * A field of a form.
 * @param {unknown} el
 * @returns {el is NamedControl}
 */
const isField = (el) => isElement(el) && el.matches(FIELDS);

/**
 * What a field is known by across a redraw: its name, else its `data-*` set. Blank where it has neither.
 * @param {NamedControl} field
 * @returns {string}
 */
const keyOf = (field) => (field.name ? `name ${field.name}` : identity(field));

/**
 * A field text is typed into.
 * @param {HTMLElement} el
 * @returns {el is HTMLInputElement | HTMLTextAreaElement}
 */
const isText = (el) => el.matches("input:not([type=checkbox], [type=radio]), textarea");

/**
 * What a field held when Enter was pressed in it: that text is spent, and a box that adds a row opens empty again.
 * @type {WeakMap<Element, string>}
 */
const entered = new WeakMap();

/**
 * The control's default value, where it has one.
 * @param {NamedControl} field
 * @returns {string | undefined}
 */
const defaultOf = (field) => ("defaultValue" in field ? field.defaultValue : undefined);

/**
 * The fields of one key under `root`, in document order: rows of a list can share a key.
 * @param {ParentNode} root
 * @param {string} key
 * @returns {NamedControl[]}
 */
const sharing = (root, key) => [...root.querySelectorAll(FIELDS)].filter(isField).filter((field) => keyOf(field) === key);

/**
 * The field that holds focus inside one of `parts`: its caret and any
 * text typed into it and not yet committed.
 * @param {Element[]} parts  what a redraw is about to remove
 * @returns {HeldField | null}
 */
export function heldField(parts) {
  const active = parts[0]?.ownerDocument.activeElement;
  if (!isField(active) || !keyOf(active)) return null;
  const part = parts.find((p) => p.contains(active));
  if (!part) return null;
  const input = isText(active) ? active : null;
  const same = sharing(part, keyOf(active));
  return {
    key: keyOf(active),
    index: same.indexOf(active),
    count: same.length,
    text: input !== null,
    dirty: input !== null && input.value !== input.defaultValue && entered.get(input) !== input.value,
    value: active.value,
    start: input ? input.selectionStart : null,
    end: input ? input.selectionEnd : null,
    direction: input ? input.selectionDirection : null,
    caretless: input?.selectionStart === null && input.type !== "color",
  };
}

/**
 * The held field's successor in a fresh part. A button of a list that has grown or shrunk has none: its place in the list is another row's now.
 * @param {ParentNode} part
 * @param {HeldField} held
 * @returns {NamedControl | undefined}
 */
function successorOf(part, held) {
  const same = sharing(part, held.key);
  const field = same[held.index];
  return field?.matches("button") && same.length !== held.count ? undefined : field;
}

/**
 * Drop the commit-on-blur hook of the field last restored under `keeper`, before a redraw removes that field.
 * @param {Element} keeper
 */
export function dropHook(keeper) {
  blurHooks.get(keeper)?.abort();
  blurHooks.delete(keeper);
}

/**
 * Put focus, caret and uncommitted text back on the fresh part's field of the
 * same key. A value set by script is not a user edit, so the browser would
 * fire no `change` when the field is left or Enter is pressed; the text is
 * committed from `blur` or Enter instead, until either commits it. Once the user
 * types again the browser fires its own `change` on Enter.
 * @param {Element} keeper  the element that outlives the redraw
 * @param {Element} part
 * @param {HeldField} held
 */
export function restoreField(keeper, part, held) {
  const field = successorOf(part, held);
  if (!field || field.disabled) return;
  if (held.dirty) field.value = held.value;
  field.focus({ preventScroll: true });
  if (held.text && typeof held.start === "number" && "setSelectionRange" in field) field.setSelectionRange(held.start, held.end, held.direction ?? "none");
  // A number box tells no caret: an untouched one is picked whole, so new digits replace the old, and typed text set under focus leaves the caret after it.
  if (held.caretless && !held.dirty && "select" in field) field.select();
  if (!held.dirty) return;
  if (held.caretless) for (const text of ["", held.value]) field.value = text;
  const hook = new AbortController();
  blurHooks.set(keeper, hook);
  field.addEventListener("change", (ev) => {
    hook.abort();
    if (field.value === defaultOf(field)) ev.stopPropagation();
  }, { once: true, signal: hook.signal });
  const commit = () => {
    if (field.value === defaultOf(field)) return;
    const Change = field.ownerDocument.defaultView?.Event ?? Event;
    field.dispatchEvent(new Change("change", { bubbles: true }));
  };
  let typed = false;
  // The union of control types has no one overload of `addEventListener` that types `keydown`.
  /** @type {HTMLElement} */
  const target = field;
  target.addEventListener("input", () => {
    typed = true;
  }, { signal: hook.signal });
  target.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.isComposing && !typed) commit();
  }, { signal: hook.signal });
  target.addEventListener("blur", commit, { once: true, signal: hook.signal });
}

/** @typedef {{_prepareContext: (options: object) => Promise<object>, _replaceHTML: (result: Record<string, HTMLElement>, content: HTMLElement, options: object) => void}} PartWindow  A window drawn in parts. */

/** @typedef {{part: string, key: string, index: number, value: string, checked: boolean}} Commit  A field's value as the user committed it. */

/**
 * The part a node sits in, by id.
 * @param {Element | null} node
 * @returns {{id: string, el: Element} | null}
 */
function partOf(node) {
  const el = node?.closest("[data-application-part]");
  return el ? { id: el.getAttribute("data-application-part") ?? "", el } : null;
}

/**
 * A committed field, to write into a part drawn from a document that does not hold it yet.
 * @param {unknown} field
 * @returns {Commit | null}
 */
function commitOf(field) {
  const part = isField(field) ? partOf(field) : null;
  if (!isField(field) || !part || !keyOf(field)) return null;
  return { part: part.id, key: keyOf(field), index: sharing(part.el, keyOf(field)).indexOf(field), value: field.value, checked: "checked" in field && field.checked };
}

/**
 * Write a commit into the fresh part, so the next save of the whole form carries it too.
 * @param {HTMLElement | undefined} fresh
 * @param {Commit} commit
 */
function carry(fresh, commit) {
  const field = fresh && sharing(fresh, commit.key)[commit.index];
  if (!field) return;
  if (field.matches("[type=checkbox], [type=radio]")) /** @type {HTMLInputElement} */ (field).checked = commit.checked;
  else field.value = commit.value;
}

/**
 * The link the focus is on, a page of a book or a document.
 * @param {Element | null} active
 * @returns {HTMLElement | null}
 */
const linkOf = (active) => (isElement(active) && active.matches("a[href]") ? active : null);

/**
 * The links under `root` to the same place as `link`, in document order.
 * @param {ParentNode} root
 * @param {HTMLElement} link
 * @returns {HTMLElement[]}
 */
const linksLike = (root, link) => [...root.querySelectorAll("a[href]")].filter(isElement).filter((each) => identity(each) === identity(link));

/** When the pointer last pressed anywhere: a press on the scene leaves no field holding the focus, and none may take it back. */
let pointedAt = 0;

/** @type {WeakMap<PartWindow, {prepare: PartWindow["_prepareContext"], replace: PartWindow["_replaceHTML"]}>} each window's own steps, so one opened again is not wrapped twice */
const ownSteps = new WeakMap();

/**
 * Keep typing across this window's redraws: the focused field's, and what was
 * committed after the redraw had read the document. The steps are taken on the
 * instance, since each window class is mixed with its own copy of the methods.
 * @param {PartWindow} app
 * @param {Element} root  the window's element, which outlives its redraws
 */
function keepTyping(app, root) {
  const { prepare, replace } = ownSteps.get(app) ?? { prepare: app._prepareContext, replace: app._replaceHTML };
  ownSteps.set(app, { prepare, replace });
  /** @type {Commit[]} */
  let commits = [];
  let removing = false;
  /** @type {{part: string, held: HeldField, at: number} | null} The field a redraw took the focus from, till it stands again or the user goes elsewhere. */
  let lost = null;
  const forget = () => {
    lost = null;
  };
  root.addEventListener("focusin", forget, { capture: true });
  /** @type {(content: HTMLElement) => void} Give the focus back to a field that stands again. */
  const giveBack = (content) => {
    if (!lost) return;
    const part = content.querySelector(`[data-application-part="${lost.part}"]`);
    if (Date.now() - lost.at > PRESS_FOCUS_TTL_MS || pointedAt > lost.at || !focusIsLost(content.ownerDocument)) forget();
    else if (part && successorOf(part, lost.held)) restoreField(content, part, lost.held);
  };
  root.addEventListener("change", (ev) => {
    const commit = removing ? null : commitOf(ev.target);
    if (removing) swallow(ev);
    else if (commit) commits.push(commit);
  }, { capture: true });
  root.addEventListener("keydown", (ev) => {
    if ("key" in ev && ev.key === "Enter" && isField(ev.target)) entered.set(ev.target, ev.target.value);
  }, { capture: true });
  app._prepareContext = function _prepareContext(options) {
    commits = [];
    return prepare.call(this, options);
  };
  app._replaceHTML = function _replaceHTML(result, content, options) {
    for (const commit of commits) carry(result[commit.part], commit);
    const part = partOf(content.ownerDocument.activeElement);
    const fresh = part && content.contains(part.el) ? result[part.id] : undefined;
    const link = fresh ? linkOf(content.ownerDocument.activeElement) : null;
    if (part && fresh && link) {
      const index = linksLike(part.el, link).indexOf(link);
      replace.call(this, result, content, options);
      // The fresh part's page links are drawn by an observer, whose turn comes before this one.
      queueMicrotask(() => linksLike(fresh, link)[index]?.focus({ preventScroll: true }));
      return;
    }
    const held = part && fresh ? heldField([part.el]) : null;
    if (!held || !fresh || !part || !successorOf(fresh, held)) {
      replace.call(this, result, content, options);
      if (held && part) lost = { part: part.id, held: { ...held, dirty: false }, at: Date.now() };
      else giveBack(content);
      return;
    }
    dropHook(content);
    removing = true;
    try {
      replace.call(this, result, content, options);
    } finally {
      removing = false;
    }
    restoreField(content, fresh, held);
    // What draws the window on after this can take the field out once more.
    lost = { part: part.id, held: { ...held, dirty: false }, at: Date.now() };
    content.ownerDocument.defaultView?.requestAnimationFrame(() => {
      giveBack(content);
    });
  };
}

/** Keep typing across the redraws of every window of this module. Called once, at `init`. */
export function installTypingKept() {
  document.addEventListener("pointerdown", () => {
    pointedAt = Date.now();
  }, { capture: true });
  Hooks.on("renderApplicationV2", (app, element, _context, options) => {
    const root = elementOf(element);
    // Core's two methods are protected, and the wrap is this file's to make.
    if (root && options.isFirstRender && "_syncPartState" in app && isModuleWindow(app)) keepTyping(/** @type {PartWindow} */ (/** @type {unknown} */ (app)), root);
  });
}

/**
 * Keep what is typed before a press reads the document: the field still holding the focus is written, and a write a
 * mouse press set off as it took the focus away is waited for.
 * @template {HTMLElement} Box
 * @param {{actor: object, element: HTMLElement}} sheet
 * @param {string} fields the selector of the fields `keep` writes
 * @param {(box: Box) => Promise<unknown>} keep
 * @returns {Promise<void>}
 */
export async function landTyped({ actor, element }, fields, keep) {
  const typing = [...element.querySelectorAll(fields)].find((box) => box.matches(":focus"));
  if (typing) await keep(/** @type {Box} */ (typing));
  await writesLanded(actor);
}
