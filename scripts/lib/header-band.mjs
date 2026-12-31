// @ts-check
/**
 * A window has one header: its head (`templates/lib/window-head.hbs`, or a band
 * with the same class) is drawn in the content, and this moves it into
 * Foundry's `.window-header`, before the header's controls, so the header stays
 * the drag handle and keeps its buttons while the head's fields still live in
 * the sheet's form.
 *
 * Each render draws a fresh head in the window content; the copy already in
 * the header is the previous render's and is removed, because the mixin
 * cannot replace a part it no longer finds inside the content. A press on one
 * of the head's own controls stops at the head; anywhere else it falls
 * through to the header, which drags the window on a pointerdown and
 * minimizes it on a double click.
 */
import { MODULE_ID } from "./constants.mjs";
import { dropHook, heldField, restoreField, swallow } from "./typing-kept.mjs";
import { elementOf, isElement } from "./util.mjs";

/** The head, wherever a template draws it. */
const HEAD = `.${MODULE_ID}-window-head`;

/** The class the header takes once it holds a head; the chrome rules in `lib-parts.css` are keyed on it. */
const HEADER_CLASS = "acks-extras-band-header";

/** A control in the head keeps the header's two gestures for itself. */
const CONTROLS = "input, button, a, select, textarea, label";

/**
 * Take off a scene whose file is gone, so the header is the plain one and shows no broken picture.
 * @param {Element} head
 */
function dropMissingScene(head) {
  const scene = head.querySelector(`.${MODULE_ID}-scene-strip`);
  if (!scene) return;
  const { complete, naturalWidth } = /** @type {HTMLImageElement} */ (scene);
  if (complete && !naturalWidth) scene.remove();
  else scene.addEventListener("error", scene.remove.bind(scene), { once: true });
}

/**
 * Keep the picture that was there, showing what the fresh head's shows: a file picker opened from it writes to that
 * element, so a render while the picker is open must not drop it.
 * @param {Element[]} stale
 * @param {Element} head
 */
function keepPicture(stale, head) {
  const [was, now] = [...stale, head].map((each) => each.querySelector('img[data-action="editImage"]')).filter(isElement);
  if (!now || was?.getAttribute("data-edit") !== now.getAttribute("data-edit")) return;
  for (const { name, value } of now.attributes) was.setAttribute(name, value);
  now.replaceWith(was);
}

/**
 * Move a rendered window's head into its header; a window that draws none is
 * left as it is. A field of the stale head that held focus holds it again in
 * the fresh one, with its caret and any text typed and not yet committed.
 * @param {Element|ArrayLike<Element>} root the application's element
 */
export function moveHeadIntoHeader(root) {
  const element = elementOf(root);
  const header = element?.querySelector(":scope > .window-header");
  const heads = [...(element?.querySelectorAll(HEAD) ?? [])].filter(isElement);
  const head = heads.find((each) => each.parentElement !== header) ?? heads[0];
  if (!header || !head) return;
  header.classList.add(HEADER_CLASS);
  // A frame's header is a dark ground on either seat, so what stands on it reads the dark palette; without one it is the page's paper.
  if (!element?.classList.contains(`${MODULE_ID}-loose`)) head.classList.add("themed", "theme-dark");
  // The stale head's blur hook must not fire when that head is removed below.
  dropHook(header);
  const stale = heads.filter((each) => each !== head);
  // Core's part sync looks for a part's prior copy inside the content box only, so the copy in the header is this module's to carry.
  const held = heldField(stale);
  keepPicture(stale, head);
  for (const old of stale) {
    old.addEventListener("change", swallow, { capture: true, once: true });
    old.remove();
  }
  const controls = header.querySelector(":scope > button");
  if (head.parentElement !== header) header.insertBefore(head, controls ?? null);
  if (held) restoreField(header, head, held);
  dropMissingScene(head);
  if (head.dataset["guarded"]) return;
  head.dataset["guarded"] = "1";
  for (const type of ["pointerdown", "dblclick"]) {
    head.addEventListener(type, (ev) => {
      if (isElement(ev.target) && ev.target.closest(CONTROLS)) ev.stopPropagation();
    });
  }
}

/** Give every window its one header, after each render. Called once, ahead of `installWindowResize`. */
export function installWindowHeads() {
  Hooks.on("renderApplicationV2", (_app, element) => {
    moveHeadIntoHeader(element);
  });
}
