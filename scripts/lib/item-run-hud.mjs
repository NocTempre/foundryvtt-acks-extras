// @ts-check
/* global Hooks, canvas, CONFIG, document, console */
/**
 * The item runner's presses on core's Token HUD (canvas 4): one `control-icon` in
 * the right column for each item on the token's actor that carries an
 * `itemRun.activation`, in the actor's item order. A toggle item reads Raise or
 * Lower by its state and lights core's `active` class while raised; a fuse
 * reads Light and an item of any other kind reads Use. Always-on items carry no
 * activation and draw none. An item whose spending kind has nothing left draws
 * none, so nothing dead sits on the HUD; nor does a fuse that is lit while the
 * stack holds no spare to light.
 *
 * - `itemRunHudControls(items, deps)` is the pure choice: which items, their
 *   verb, their picture and whether each is raised.
 * - A seat sees the control for an item that passes Foundry's `isOwner`; no role
 *   is read. The press is `item.use()`, the same door as the sheet rows and the
 *   hotbar macro (`patches/item-use.mjs`), so nothing is refused here that the
 *   door would not refuse.
 * - A control's name is its `aria-label` and its tooltip is empty, which core
 *   shows as the label.
 * - The HUD redraws after a press and whenever one of the actor's items changes,
 *   so `active` follows the state the Judge's window wrote.
 */
import { LANG_PREFIX, MINTED_ITEM_IMG, MODULE_ID } from "./constants.mjs";
import { itemRunOf, itemRunUsedUp, litCountOf, useHasBoard } from "./item-run-logic.mjs";
import { stackCountOf, referredName } from "./item-model.mjs";
import { elementOf, makeLoc } from "./util.mjs";

const loc = makeLoc(LANG_PREFIX);

/**
 * An item as this file reads it: a document, or a stand-in carrying the fields it asks.
 * @typedef {object} HudItem
 * @property {string} id
 * @property {string} uuid
 * @property {string | null | undefined} [name]
 * @property {string} [type]
 * @property {string | null | undefined} [img]
 * @property {number | null | undefined} [sort]
 * @property {boolean | undefined} [isOwner]
 * @property {{effects?: Iterable<{flags?: object}> | null} | null | undefined} [actor]
 */

/** @typedef {"raise" | "lower" | "use" | "light"} HudVerb */

/** @typedef {{id: string, name: string, kind: string, verb: HudVerb, active: boolean, img: string}} HudControl */

/** @typedef {{uuid: string | null, items: Iterable<HudItem> & {get: (id: string) => {use: (options: {event: Event}) => Promise<unknown>} | null | undefined}}} HudActor */

/** @typedef {{rendered: boolean, render: () => unknown, object?: {document?: {actor?: HudActor | null} | null} | null | undefined}} HudApp the token HUD, as it is read */

/** The picture a control wears where its item carries none of its own: core's aura glyph. */
export const HUD_FALLBACK_IMG = "icons/svg/aura.svg";

/** The class every control this file draws carries, and the selector the redraw clears by. */
const CONTROL_CLASS = "acks-extras-item-hud";

/**
 * An item's own picture, or the aura glyph where it has none or wears a default one.
 * @param {HudItem} item
 * @param {(item: HudItem) => Iterable<string>} imgsOf the pictures that mean "none of its own"
 * @returns {string}
 */
function pictureOf(item, imgsOf) {
  const img = typeof item.img === "string" ? item.img.trim() : "";
  if (!img) return HUD_FALLBACK_IMG;
  return new Set(imgsOf(item)).has(img) ? HUD_FALLBACK_IMG : img;
}

/**
 * The verb a control reads: Raise or Lower for a toggle by its state, Light for a fuse, Use for any other kind.
 * @param {string} kind
 * @param {boolean} active
 * @returns {HudVerb}
 */
function verbOf(kind, active) {
  if (kind === "toggle") return active ? "lower" : "raise";
  return kind === "fuse" ? "light" : "use";
}

/**
 * The controls the HUD draws for a list of items, in order of the items' `sort`
 * (ties keep the list's order).
 *
 * @param {Iterable<HudItem> | null | undefined} items an actor's items
 * @param {object} [deps]
 * @param {(item: HudItem) => boolean} [deps.owns] whether this seat may press the item; Foundry's own `isOwner` by default
 * @param {(item: HudItem) => Iterable<{flags?: object}>|null|undefined} [deps.effectsOf] the Active Effects a fuse's lit state is read from; the item's actor's by default
 * @param {(item: HudItem) => Iterable<string>} [deps.defaultImgsOf] the pictures that stand for "no picture of its own" for this item, which the fallback replaces
 * @returns {HudControl[]}
 */
export function itemRunHudControls(items, { owns = (item) => item.isOwner === true, defaultImgsOf = () => [], effectsOf = (item) => item.actor?.effects } = {}) {
  /** @type {{order: number, control: HudControl}[]} */
  const found = [];
  for (const item of Array.from(items ?? [])) {
    const run = itemRunOf(item);
    if (!run || !owns(item) || itemRunUsedUp(item)) continue;
    const { kind, state } = run.activation;
    if (kind === "fuse") {
      const lit = litCountOf(effectsOf(item), item.uuid);
      if (lit > 0 && (stackCountOf(item) ?? 1) <= lit) continue;
    }
    const active = kind === "toggle" && state.active;
    found.push({ order: Number(item.sort) || 0, control: { id: item.id, name: referredName(item), kind, verb: verbOf(kind, active), active, img: pictureOf(item, defaultImgsOf) } });
  }
  // Array#sort is stable, so equal `sort` values keep the list's order.
  return found.sort((a, b) => a.order - b.order).map((entry) => entry.control);
}

/** @typedef {{getDefaultArtwork?: (data: {type?: string | undefined}) => {img?: string | null} | null | undefined, DEFAULT_ICON?: string | null}} ItemClassArt */

/**
 * The pictures that mean "no picture of its own" for an item: the one the importer mints gear with, the system's default for the item's type and Foundry's.
 * @param {HudItem} item
 * @returns {string[]}
 */
function stockImgsOf(item) {
  const klass = /** @type {ItemClassArt} */ (/** @type {unknown} */ (CONFIG.Item.documentClass));
  /** @type {(string | null | undefined)[]} */
  const imgs = [MINTED_ITEM_IMG, klass.getDefaultArtwork?.({ type: item.type })?.img, klass.DEFAULT_ICON];
  return imgs.flatMap((img) => (typeof img === "string" && img !== "" ? [img] : []));
}

/**
 * The canvas's HUD layer, or undefined while there is no canvas. An actor's items answer `use`,
 * which `patches/item-use.mjs` puts on the item class and the system's types do not list.
 * @returns {{hud?: {token?: HudApp | null} | null} | undefined}
 */
function canvasHud() {
  return typeof canvas === "undefined" ? undefined : /** @type {{hud?: {token?: HudApp | null} | null}} */ (/** @type {unknown} */ (canvas));
}

/**
 * The HUD application for the token now open, or null.
 * @returns {HudApp | null}
 */
const openHud = () => {
  const hud = canvasHud()?.hud?.token;
  return hud?.rendered ? hud : null;
};

/**
 * One control's button: the item's picture, its verb and name as the label, `active` while raised.
 * @param {HudApp} hud
 * @param {HudActor} actor
 * @param {HudControl} control
 * @returns {HTMLButtonElement}
 */
function buildButton(hud, actor, control) {
  const label = loc(`itemRun.hud.${control.verb}`, { item: control.name });
  const button = document.createElement("button");
  button.type = "button";
  button.className = `control-icon ${CONTROL_CLASS}${control.active ? " active" : ""}`;
  button.dataset["tooltip"] = "";
  button.setAttribute("aria-label", label);
  if (control.active) button.setAttribute("aria-pressed", "true");
  const img = document.createElement("img");
  img.src = control.img;
  img.alt = "";
  button.appendChild(img);
  for (const type of useHasBoard(actor.items.get(control.id)) ? ["click", "contextmenu"] : ["click"]) {
    button.addEventListener(type, (event) => {
      void press(event, hud, actor, control, button);
    });
  }
  return button;
}

/**
 * The press of a control: use its item, then redraw the HUD whatever came of it.
 * @param {Event} event
 * @param {HudApp} hud
 * @param {HudActor} actor
 * @param {HudControl} control
 * @param {HTMLButtonElement} button
 */
async function press(event, hud, actor, control, button) {
  event.preventDefault();
  if (event.type === "contextmenu") event.stopPropagation();
  const item = actor.items.get(control.id);
  if (!item) return;
  button.disabled = true;
  try {
    await item.use({ event });
  } catch (error) {
    console.error(`${MODULE_ID} | the HUD press of an item failed`, error);
  } finally {
    if (hud.rendered) void hud.render();
  }
}

/**
 * Draw the controls into a rendered HUD, replacing any an earlier render of it left.
 * @param {HudApp} hud
 * @param {HTMLElement} html
 */
function draw(hud, html) {
  const actor = hud.object?.document?.actor;
  const root = elementOf(html);
  if (!actor || !root) return;
  for (const old of root.querySelectorAll(`.${CONTROL_CLASS}`)) old.remove();
  const controls = itemRunHudControls(actor.items, { defaultImgsOf: stockImgsOf });
  if (!controls.length) return;
  const column = root.querySelector(".col.right") ?? root;
  for (const control of controls) column.appendChild(buildButton(hud, actor, control));
}

let installed = false;

/** Register the hooks: the HUD's own render, and a redraw of the open HUD when an item or an effect of its actor is made, changed or deleted. */
export function installItemRunHud() {
  if (installed) return;
  installed = true;
  Hooks.on("renderTokenHUD", (hud, html) => {
    draw(/** @type {HudApp} */ (/** @type {unknown} */ (hud)), html);
  });
  /**
   * The open HUD, where the document belongs to the actor whose token it is.
   * @param {{parent: {uuid: string | null} | null}} doc
   * @returns {HudApp | null}
   */
  const ownHud = (doc) => {
    const hud = openHud();
    const actor = hud?.object?.document?.actor;
    return hud && actor && doc.parent?.uuid === actor.uuid ? hud : null;
  };
  /** @param {{parent: {uuid: string | null} | null}} doc */
  const redrawFor = (doc) => {
    void ownHud(doc)?.render();
  };
  Hooks.on("updateItem", (item, changed) => {
    if (["flags", "system", "img", "name", "sort"].some((key) => key in changed)) redrawFor(item);
  });
  Hooks.on("createItem", redrawFor);
  Hooks.on("deleteItem", redrawFor);
  // A fuse's lit state is read off the actor's effects, so the HUD follows them too.
  Hooks.on("createActiveEffect", redrawFor);
  Hooks.on("deleteActiveEffect", redrawFor);
}
