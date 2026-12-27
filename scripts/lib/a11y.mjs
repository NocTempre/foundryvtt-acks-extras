// @ts-check
/**
 * Label association — binds a rendered window's `<label>`s to the controls
 * they front, and mints the ids that binding needs. Runs on every application,
 * not only this module's.
 */

/**
 * What a `<label>` may name: Foundry's form-associated custom elements plus
 * native form controls. `<multi-checkbox>` takes the accessible name without
 * taking focus (it assigns no `_primaryInput`).
 */
export const LABELABLE = [
  "input:not([type=hidden])",
  "select",
  "textarea",
  "meter",
  "output",
  "progress",
  "prose-mirror",
  "multi-select",
  "multi-checkbox",
  "string-tags",
  "file-picker",
  "color-picker",
  "range-picker",
  "document-tags",
  "formula-input",
  "hue-slider",
  "autocomplete-tags",
  "code-mirror",
].join(",");

// `<button>` is labelable but is a last resort, reached only through the
// fallback below: naming it is better than naming nothing, but a field in the
// same group always wins the binding.

/**
 * A form control a label may name. `labels` exists only on the native
 * form-associated elements.
 *
 * @typedef {HTMLElement & { labels?: NodeListOf<HTMLLabelElement> | null }} Control
 */

/** @typedef {HTMLElement | DocumentFragment} Root */

/** @typedef {{ root: Root, prefix: string, minted: Set<string> }} Pass */

/**
 * The elements under `scope` that match `selector`, as the controls they are.
 *
 * @param {ParentNode} scope
 * @param {string} selector
 * @returns {Control[]}
 */
function controlsIn(scope, selector) {
  return /** @type {Control[]} */ ([...scope.querySelectorAll(selector)]);
}

/**
 * An id derived from the control's own `name`, suffixed until unique.
 * `minted` tracks ids made during this pass, since a detached fragment is not
 * yet reachable from `getElementById`.
 *
 * @param {Control} control
 * @param {string} seed
 * @param {Set<string>} minted
 * @returns {string}
 */
function mintId(control, seed, minted) {
  const name = control.getAttribute("name");
  const stem = name ? name.replaceAll(/[^\w-]+/gu, "-").replaceAll(/^-|-$/gu, "") : "f";
  const taken = (/** @type {string} */ id) => minted.has(id) || document.getElementById(id) !== null;
  let id = `${seed}-${stem}`;
  for (let n = 2; taken(id); n++) id = `${seed}-${stem}-${n}`;
  minted.add(id);
  return id;
}

/**
 * Whether a control already announces a name — bound `<label>`, wrapping
 * `<label>`, or an ARIA name the host wrote.
 *
 * @param {Control} control
 * @returns {boolean}
 */
function named(control) {
  if (control.labels?.length || control.closest("label") || control.getAttribute("aria-label") || control.getAttribute("aria-labelledby")) return true;
  return false;
}

/**
 * The control a caption fronts, or null when it fronts none. Candidates
 * follow the label inside the label's own parent, excluding a control already
 * inside another `<label>` (so a group heading never ticks its first member)
 * or inside a nested `.form-group` (which belongs to that group's own label).
 *
 * @param {HTMLLabelElement} label
 * @param {Root} root
 * @returns {Control | null}
 */
function controlFor(label, root) {
  const scope = label.parentElement;
  if (!scope || !root.contains(scope)) return null;
  const ownGroup = label.closest(".form-group");
  /** @type {Control | null} */
  let button = null;
  for (const control of controlsIn(scope, `${LABELABLE},button`)) {
    const after = label.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING;
    if (!after) continue;
    if (control.closest("label")) continue;
    if (control.closest(".form-group") !== ownGroup) continue;
    if (control.tagName === "BUTTON") {
      button ??= control;
      continue;
    }
    return control;
  }
  return button;
}

/**
 * Whether an element of the page or of this subtree already holds `id`.
 *
 * @param {Root} root
 * @param {string} id
 * @returns {boolean}
 */
function idExists(root, id) {
  return id !== "" && (document.getElementById(id) !== null || root.querySelector(`#${CSS.escape(id)}`) !== null);
}

/**
 * The caption naming a control that shares its id: walk out until a `for`
 * naming the old id turns up, stopping before any scope that also holds the
 * keeper.
 *
 * @param {Control} control
 * @param {Element | null} holder  The element the id resolved to before the control was re-minted.
 * @param {Root} root
 * @returns {HTMLLabelElement | null}
 */
function captionOf(control, holder, root) {
  for (let scope = control.parentElement; scope && root.contains(scope); scope = scope.parentElement) {
    if (holder && scope.contains(holder)) break;
    const caption = /** @type {HTMLLabelElement | null} */ (scope.querySelector(`label[for="${CSS.escape(control.id)}"]`));
    if (caption) return caption;
  }
  return null;
}

/**
 * Two controls sharing one id: `getElementById` resolves to the first, so the
 * later one is re-minted and its own caption carried across with it. The
 * passes change attributes, never which elements match, so one scan of the
 * controls serves all of them.
 *
 * @param {Control[]} controls
 * @param {Pass} pass
 */
function remintDuplicates(controls, { root, prefix, minted }) {
  const seen = new Set();
  for (const control of controls) {
    const id = control.id;
    if (!id) continue;
    const holder = document.getElementById(id) ?? root.querySelector(`#${CSS.escape(id)}`);
    if (!seen.has(id) && !(holder && holder !== control && holder.matches(LABELABLE))) {
      seen.add(id);
      continue;
    }
    const caption = captionOf(control, holder, root);
    control.id = mintId(control, prefix, minted);
    if (caption) caption.htmlFor = control.id;
  }
}

/**
 * Bind each unbound `<label>` to the control it fronts.
 *
 * @param {Pass} pass
 * @returns {number} How many labels were bound.
 */
function bindLabels({ root, prefix, minted }) {
  let bound = 0;
  for (const label of root.querySelectorAll("label")) {
    // A `for` naming an id no window holds is treated as absent and rebound.
    if (label.hasAttribute("for") && idExists(root, label.htmlFor)) continue;
    if (label.querySelector(LABELABLE)) continue;
    // A caption inside something already clickable would add a second effect to
    // one gesture.
    const interactive = label.parentElement?.closest("[data-action], a, button");
    if (interactive && root.contains(interactive)) continue;

    const control = controlFor(label, root);
    if (!control) continue;
    if (!control.id) control.id = mintId(control, prefix, minted);
    label.htmlFor = control.id;
    bound++;
  }
  return bound;
}

/**
 * A group of controls and the caption in it that names them.
 *
 * @type {[group: string, caption: string][]}
 */
const CAPTIONED = [[".form-group", "label"], [".acks-extras-frame__fact", ".acks-extras-frame__fact-label"], [".acks-attribute", ".acks-attribute-name"]];

/**
 * `for` names a single id, so a group with more than one control leaves the
 * rest silent once the first is bound; they borrow the group's caption
 * through `aria-labelledby` (the caption keeps its `for`).
 *
 * @param {Control[]} controls
 * @param {Pass} pass
 * @returns {number} How many controls borrowed a caption.
 */
function borrowCaptions(controls, { root, prefix, minted }) {
  let bound = 0;
  for (const control of controls) {
    if (named(control)) continue;
    const [host, words] = CAPTIONED.find(([selector]) => control.closest(selector)) ?? [];
    const group = host ? control.closest(host) : null;
    if (!group || !words || !root.contains(group)) continue;
    const caption = group.querySelector(words);
    if (!caption || caption.contains(control)) continue;
    if (!caption.id) {
      // Hung off the control the caption already names, so the pair stays
      // legible in the DOM and unique by construction.
      const names = caption.getAttribute("for");
      caption.id = `${names === null || names === "" ? mintId(control, prefix, minted) : names}-caption`;
    }
    control.setAttribute("aria-labelledby", caption.id);
    bound++;
  }
  return bound;
}

/**
 * Bind every unbound `<label>` under `root` to the control it fronts.
 * Idempotent, and safe to re-run on every render — ApplicationV2 replaces a
 * part's HTML wholesale, so each render needs its own pass.
 *
 * @param {Root | null | undefined} root  The subtree to bind — a window's whole root, or
 *                                the fragment an injector just built when it
 *                                lands after the render hook.
 * @param {object}   [options]
 * @param {string}   [options.seed] Prefix for minted ids; defaults to the
 *                                enclosing application's element id, which
 *                                Foundry already guarantees unique.
 * @returns {number} How many labels were bound.
 */
export function associateLabels(root, { seed } = {}) {
  if (!root?.querySelectorAll) return 0;
  const host = "closest" in root ? root : null;
  const prefix = seed
    ?? host?.closest(".application")?.id
    ?? host?.id
    ?? foundry.utils.randomID();
  /** @type {Pass} */
  const pass = { root, prefix, minted: new Set() };
  // Core's button that opens a text for writing is an icon alone.
  for (const pen of controlsIn(root, "prose-mirror > button.toggle:not([aria-label])")) pen.setAttribute("aria-label", game.i18n.localize("ACKS-LIB.windowHead.edit"));
  const controls = controlsIn(root, LABELABLE);
  remintDuplicates(controls, pass);
  let bound = bindLabels(pass);
  bound += borrowCaptions(controls, pass);

  // A control read through a `data-*` selector carries no `name` on purpose,
  // so a submit-on-change form does not write an unrecognised path; it still
  // needs a handle.
  for (const control of controls) {
    if (control.id || control.getAttribute("name")) continue;
    control.id = mintId(control, prefix, pass.minted);
  }
  return bound;
}
