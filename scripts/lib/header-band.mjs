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
import { dropHook, heldField, isElement, restoreField, swallow } from "./typing-kept.mjs";
import { elementOf } from "./util.mjs";

/** The class the header takes once it holds a band; the shared chrome rules in `lib-frame.css` are keyed on it. */
const HEADER_CLASS = "acks-extras-band-header";

/** A control in the band keeps the header's two gestures for itself. */
const CONTROLS = "input, button, a, select, textarea, label";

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
  // The header is a dark ground on either seat, so what stands on it reads the dark palette.
  band.classList.add("themed", "theme-dark");
  // The stale band's blur hook must not fire when that band is removed below.
  dropHook(header);
  const stale = bands.filter((b) => b !== band);
  // Core's part sync looks for a part's prior copy inside the content box only, so the copy in the header is this module's to carry.
  const held = heldField(stale);
  for (const old of stale) {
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
