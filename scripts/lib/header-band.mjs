// @ts-check
/**
 * The band is the window header: a sheet renders its title band as a part
 * named `band`, and this moves it into Foundry's `.window-header`, before the
 * header's controls, so the header stays the drag handle and keeps its
 * buttons while the band's fields still live in the sheet's form.
 *
 * Each render appends a fresh band to the window content; the copy already in
 * the header is the previous render's and is removed, because the mixin
 * cannot replace a part it no longer finds inside the content. A press on one
 * of the band's own controls stops at the band; anywhere else it falls
 * through to the header, which drags the window on a pointerdown and
 * minimizes it on a double click.
 */
import { elementOf } from "./util.mjs";

/** The class the header takes once it holds a band; the shared chrome rules in `lib-frame.css` are keyed on it. */
const HEADER_CLASS = "acks-extras-band-header";

/** A control in the band keeps the header's two gestures for itself. */
const CONTROLS = "input, button, a, select, textarea, label";

/**
 * The commit-on-blur hook armed on a header's restored field, so the next redraw can drop it before its field is removed.
 * @type {WeakMap<Element, AbortController>}
 */
const blurHooks = new WeakMap();

/** @typedef {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement} NamedControl  A control a band holds by name. */

/** @typedef {{name: string, text: boolean, dirty: boolean, value: string, start: number | null, end: number | null, direction: "forward" | "backward" | "none" | null}} HeldField */

/**
 * Keep a `change` from reaching the form that holds the band.
 * @param {Event} ev
 */
const swallow = (ev) => {
  ev.stopPropagation();
};

/**
 * An element node, told by `nodeType` since a detached window builds its own.
 * @param {unknown} node
 * @returns {node is HTMLElement}
 */
const isElement = (node) => typeof node === "object" && node !== null && "nodeType" in node && node.nodeType === 1;

/**
 * A named control: an element with a non-blank `name`.
 * @param {HTMLElement} el
 * @returns {el is NamedControl}
 */
const isNamed = (el) => "name" in el && typeof el.name === "string" && el.name !== "";

/**
 * A text input.
 * @param {HTMLElement} el
 * @returns {el is HTMLInputElement}
 */
const isInput = (el) => el.matches("input");

/**
 * The control's default value, where it has one.
 * @param {NamedControl} field
 * @returns {string | undefined}
 */
const defaultOf = (field) => ("defaultValue" in field ? field.defaultValue : undefined);

/**
 * The named field of a stale band that holds focus: its caret and any text
 * typed into it and not yet committed. Core's part sync looks for a part's
 * prior copy inside the content box only, so the copy in the header is removed
 * and its field would otherwise lose focus.
 * @param {Element} root
 * @param {Element[]} stale
 * @returns {HeldField | null}
 */
function heldField(root, stale) {
  const active = root.ownerDocument.activeElement;
  if (!isElement(active) || !isNamed(active) || stale.every((b) => !b.contains(active))) return null;
  const input = isInput(active) ? active : null;
  return {
    name: active.name,
    text: input !== null,
    dirty: input !== null && input.value !== input.defaultValue,
    value: active.value,
    start: input ? input.selectionStart : null,
    end: input ? input.selectionEnd : null,
    direction: input ? input.selectionDirection : null,
  };
}

/**
 * Put focus, caret and uncommitted text back on the fresh band's field of the
 * same name. A value set by script is not a user edit, so the browser would
 * fire no `change` when the field is left or Enter is pressed; the text is
 * committed from `blur` or Enter instead, until either commits it. Once the user
 * types again the browser fires its own `change` on Enter.
 * @param {Element} header
 * @param {Element} band
 * @param {HeldField} held
 */
function restoreField(header, band, held) {
  const field = band.querySelector(`[name="${CSS.escape(held.name)}"]`);
  if (!isElement(field) || !isNamed(field) || field.disabled) return;
  if (held.dirty) field.value = held.value;
  field.focus({ preventScroll: true });
  if (held.text && typeof held.start === "number" && "setSelectionRange" in field) field.setSelectionRange(held.start, held.end, held.direction ?? "none");
  if (!held.dirty) return;
  const hook = new AbortController();
  blurHooks.set(header, hook);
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

/**
 * Move the band part of a rendered sheet into its window header. Called from
 * the sheet's `_onRender`; a window with no header or no band is left as it
 * is. A field of the stale band that held focus holds it again in the fresh
 * one, with its caret and any text typed and not yet committed.
 * @param {Element|ArrayLike<Element>} root the application's element
 * @param {string} [part] the band's part id
 */
export function moveBandIntoHeader(root, part = "band") {
  const element = elementOf(root);
  const header = element?.querySelector(":scope > .window-header");
  const bands = [...(element?.querySelectorAll(`[data-application-part="${part}"]`) ?? [])].filter(isElement);
  const band = bands.find((b) => b.parentElement !== header) ?? bands[0];
  if (!header || !band) return;
  header.classList.add(HEADER_CLASS);
  // The stale band's blur hook must not fire when that band is removed below.
  blurHooks.get(header)?.abort();
  blurHooks.delete(header);
  const stale = bands.filter((b) => b !== band);
  const held = element ? heldField(element, stale) : null;
  for (const old of stale) {
    // Removing a focused field with typed text makes the browser fire `change`
    // on it, and the form then holds the fresh band's field of the same name as
    // well. Stopped at the stale band, the redraw commits nothing.
    old.addEventListener("change", swallow, { capture: true, once: true });
    old.remove();
  }
  const controls = header.querySelector("button[data-action=toggleControls]");
  if (band.parentElement !== header) header.insertBefore(band, controls ?? null);
  if (held) restoreField(header, band, held);
  if (band.dataset["guarded"]) return;
  band.dataset["guarded"] = "1";
  for (const type of ["pointerdown", "dblclick"]) {
    band.addEventListener(type, (ev) => {
      if (isElement(ev.target) && ev.target.closest(CONTROLS)) ev.stopPropagation();
    });
  }
}
