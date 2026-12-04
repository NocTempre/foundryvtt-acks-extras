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

/** The commit-on-blur hook armed on a header's restored field, so the next redraw can drop it before its field is removed. */
const blurHooks = new WeakMap();

/** Keep a `change` from reaching the form that holds the band. */
const swallow = (ev) => ev.stopPropagation();

/**
 * The named field of a stale band that holds focus: its caret and any text
 * typed into it and not yet committed. Core's part sync looks for a part's
 * prior copy inside the content box only, so the copy in the header is removed
 * and its field would otherwise lose focus. A node is told by `nodeType`, since
 * a detached window builds its own.
 */
function heldField(root, stale) {
  const active = root.ownerDocument?.activeElement;
  if (!active || active.nodeType !== 1 || !active.name || !stale.some((b) => b.contains(active))) return null;
  const text = active.matches("input");
  return {
    name: active.name,
    text,
    dirty: text && active.value !== active.defaultValue,
    value: active.value,
    start: text ? active.selectionStart : null,
    end: text ? active.selectionEnd : null,
    direction: text ? active.selectionDirection : null,
  };
}

/**
 * Put focus, caret and uncommitted text back on the fresh band's field of the
 * same name. A value set by script is not a user edit, so the browser would
 * fire no `change` when the field is left or Enter is pressed; the text is
 * committed from `blur` or Enter instead, until either commits it. Once the user
 * types again the browser fires its own `change` on Enter.
 */
function restoreField(header, band, held) {
  const field = band.querySelector(`[name="${CSS.escape(held.name)}"]`);
  if (!field || field.disabled) return;
  if (held.dirty) field.value = held.value;
  field.focus({ preventScroll: true });
  if (held.text && Number.isInteger(held.start)) field.setSelectionRange(held.start, held.end, held.direction ?? "none");
  if (!held.dirty) return;
  const hook = new AbortController();
  blurHooks.set(header, hook);
  field.addEventListener("change", (ev) => {
    hook.abort();
    if (field.value === field.defaultValue) ev.stopPropagation();
  }, { once: true, signal: hook.signal });
  const commit = () => {
    if (field.value === field.defaultValue) return;
    const Change = field.ownerDocument.defaultView?.Event ?? Event;
    field.dispatchEvent(new Change("change", { bubbles: true }));
  };
  let typed = false;
  field.addEventListener("input", () => { typed = true; }, { signal: hook.signal });
  field.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.isComposing && !typed) commit();
  }, { signal: hook.signal });
  field.addEventListener("blur", commit, { once: true, signal: hook.signal });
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
  const bands = [...(element?.querySelectorAll(`[data-application-part="${part}"]`) ?? [])];
  const band = bands.find((b) => b.parentElement !== header) ?? bands[0];
  if (!header || !band) return;
  header.classList.add(HEADER_CLASS);
  // The stale band's blur hook must not fire when that band is removed below.
  blurHooks.get(header)?.abort();
  blurHooks.delete(header);
  const stale = bands.filter((b) => b !== band);
  const held = heldField(element, stale);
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
  if (band.dataset.guarded) return;
  band.dataset.guarded = "1";
  for (const type of ["pointerdown", "dblclick"]) {
    band.addEventListener(type, (ev) => {
      if (ev.target.closest(CONTROLS)) ev.stopPropagation();
    });
  }
}
