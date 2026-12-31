// @ts-check
/**
 * A drop down of documents, drawn as a socket. Its `<select>` stays in the page,
 * unseen, as the field's value: a form submits it and a listener hears its
 * change as before, while a drop, the X and the list button set it.
 *
 * Any `<select>` of the module's windows whose options are documents is drawn
 * so: an option is one by a uuid or a world actor's id as its value, or by `data-uuid`
 * beside a value of its own. `data-socket-pick` draws one that may open with no document to
 * offer. An option with no value is the empty socket, and its words are the hint.
 * A button that adds what a select holds names its `data-pick` in `data-needs-pick`, and is grey while the socket is empty.
 */
import { drawSocket, socketView } from "./document-socket.mjs";
import { BUCKET_LANG_PREFIX } from "./bucket.mjs";
import { notifyGuidance } from "./notify.mjs";
import { focusIsLost, PRESS_FOCUS_TTL_MS } from "./press-focus.mjs";
import { elementOf, makeLoc } from "./util.mjs";
import { isModuleWindow } from "./window-resize.mjs";

const loc = makeLoc(BUCKET_LANG_PREFIX);
/** What the uuid of a thing that can be dragged opens with. */
const UUID = /^(?:Compendium|Actor|Cards|Folder|Item|JournalEntry|RollTable|Scene|User)\../u;
/** An option's words where it stands for none. */
const NO_WORDS = /^[\s—–-]*$/u;

/** @type {WeakMap<HTMLSelectElement, HTMLElement>} each drawn select's socket */
const places = new WeakMap();
/** @type {WeakMap<HTMLSelectElement, ParentNode>} the window each drawn select was drawn in */
const homes = new WeakMap();
/** @type {WeakSet<Element>} the windows whose later changes are followed */
const followed = new WeakSet();
/** @type {{home: ParentNode, tag: string, nth: number, at: number} | null} the select whose socket last took a pick with the keyboard in it */
let picked = null;

/**
 * The document an option stands for, or else its bare value.
 * @param {HTMLOptionElement} option
 * @returns {string}
 */
const keyOf = (option) => [option.dataset["uuid"], game.actors.get(option.value)?.uuid].find(Boolean) ?? option.value;

/**
 * One option as the socket's list offers it, under the heading its group gives: the document's picture, or the mark of its kind.
 * @param {HTMLOptionElement} option
 */
function choiceOf(option) {
  const uuid = keyOf(option);
  const doc = /** @type {{img?: string | null, avatar?: string, thumb?: string | null, documentName?: string} | null} */ (/** @type {unknown} */ (uuid.includes(".") ? fromUuidSync(uuid) : null));
  const glyph = /** @type {Record<string, {sidebarIcon?: string} | undefined>} */ (/** @type {unknown} */ (CONFIG))[doc?.documentName ?? ""]?.sidebarIcon;
  return { uuid, name: option.text.trim(), img: [doc?.img, doc?.avatar, doc?.thumb].find(Boolean) ?? "", caption: option.closest("optgroup")?.label ?? "", ...(glyph ? { glyph } : {}) };
}

/**
 * Whether a select's options are documents.
 * @param {HTMLSelectElement} select
 * @returns {boolean}
 */
const picksDocuments = (select) => "socketPick" in select.dataset || [...select.options].some((option) => UUID.test(keyOf(option)));

/**
 * What the field is called: its label's words, without those of a control inside it.
 * @param {HTMLSelectElement} select
 * @returns {string}
 */
function legendOf(select) {
  const named = select.getAttribute("aria-label");
  if (named) return named;
  const label = /** @type {HTMLElement | undefined} */ (select.labels[0]?.cloneNode(true)) ?? select.closest(".form-group")?.querySelector("label")?.cloneNode(true);
  if (!label) return "";
  for (const inner of /** @type {HTMLElement} */ (label).querySelectorAll("select, .acks-extras-pick-socket")) inner.remove();
  return label.textContent?.trim() ?? "";
}

/**
 * What tells a select from the others of its window: its own tag, without what drawing or locking it changes, and
 * without what the window's bindings add after its page stands (`associateLabels`, `data-wired`), since a socket may be drawn before them.
 * @param {HTMLSelectElement} select
 * @returns {string}
 */
function tagOf(select) {
  const bare = /** @type {HTMLSelectElement} */ (select.cloneNode(false));
  for (const name of ["style", "disabled", "hidden", "id", "aria-labelledby", "data-wired"]) bare.removeAttribute(name);
  return bare.outerHTML;
}

/**
 * The selects of a window that share one tag.
 * @param {ParentNode} home
 * @param {string} tag
 * @returns {HTMLSelectElement[]}
 */
const tagged = (home, tag) => [...home.querySelectorAll("select")].filter((one) => tagOf(one) === tag);

/**
 * The select that stands in a window now for one it drew earlier, since a window may be drawn again while a socket's list is open; undefined where none answers, or several and none by its id.
 * @param {HTMLSelectElement} select
 * @returns {HTMLSelectElement | undefined}
 */
function standing(select) {
  const home = homes.get(select);
  if (!home || home.contains(select)) return select;
  const same = tagged(home, tagOf(select));
  return same.length > 1 ? same.find(({ id }) => id !== "" && id === select.id) : same[0];
}

/**
 * Remember the socket a pick was made in, when it holds the keyboard: the pick may draw its window again.
 * @param {HTMLSelectElement} select
 */
function rememberPick(select) {
  const home = homes.get(select);
  if (!home || !places.get(select)?.contains(select.ownerDocument.activeElement)) return;
  const tag = tagOf(select);
  picked = { home, tag, nth: tagged(home, tag).indexOf(select), at: Date.now() };
}

/**
 * Give the keyboard back to the socket a pick was made in, once it stands drawn in its window's new page.
 * A socket is drawn after its window's render is over, so the window's own `PressFocus` finds no button yet.
 * @param {HTMLSelectElement} select
 * @param {HTMLElement} place
 */
function returnFocus(select, place) {
  if (!picked || homes.get(select) !== picked.home || tagOf(select) !== picked.tag || tagged(picked.home, picked.tag)[picked.nth] !== select) return;
  const doc = select.ownerDocument;
  if (place.contains(doc.activeElement)) return;
  if (Date.now() - picked.at > PRESS_FOCUS_TTL_MS || !focusIsLost(doc)) picked = null;
  else place.querySelector("button")?.focus({ preventScroll: true });
}

/**
 * Take the option a socket was given, as a press on the drop down would.
 * @param {HTMLSelectElement} drawn
 * @param {HTMLOptionElement | undefined} given
 */
function choose(drawn, given) {
  if (!given) return;
  const select = standing(drawn);
  const option = select === drawn ? given : [...select?.options ?? []].find((one) => one.value === given.value && !one.disabled);
  if (!select || !option) {
    notifyGuidance("warn", loc("notOffered"));
    return;
  }
  if (option.selected) return;
  rememberPick(select);
  option.selected = true;
  for (const type of ["input", "change"]) select.dispatchEvent(new Event(type, { bubbles: true }));
}

/**
 * Grey the button that adds what a select holds, with the reason, while it holds nothing.
 * @param {HTMLSelectElement} select
 */
function holdAdding(select) {
  const { pick } = select.dataset;
  if (!pick) return;
  for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ ((select.closest(".application") ?? select.ownerDocument).querySelectorAll(`button[data-needs-pick="${CSS.escape(pick)}"]`))) {
    button.disabled = select.disabled || !select.value;
    if (button.disabled) button.dataset["tooltipText"] = loc([...select.options].some((option) => option.value) ? "pickFirst" : "noneFit");
    else delete button.dataset["tooltipText"];
  }
}

/**
 * Draw what a select holds now into its socket.
 * @param {HTMLSelectElement} select
 * @returns {Promise<void>}
 */
async function draw(select) {
  const place = places.get(select);
  if (!place) return;
  holdAdding(select);
  const options = [...select.options];
  const blank = options.find((option) => !option.value);
  const offered = options.filter((option) => option.value && !option.disabled);
  const held = select.selectedOptions[0];
  const stated = held?.value ? choiceOf(held) : { uuid: "" };
  const hint = blank && !NO_WORDS.test(blank.text) ? blank.text.trim() : loc("drop");
  const view = socketView({ ...stated, key: "pick", legend: legendOf(select), hint, editable: !select.disabled, removable: Boolean(blank), listed: true });
  const documentOf = (/** @type {{uuid: string}} */ doc) => offered.find((option) => [doc.uuid, /** @type {{actor?: {uuid?: string} | null}} */ (doc).actor?.uuid].includes(keyOf(option)));
  place.hidden = select.hidden;
  place.classList.toggle("is-locked", select.disabled);
  await drawSocket(place, view, {
    takes: (doc) => Boolean(documentOf(doc)),
    refusal: loc("notOffered"),
    choices: () => offered.map(choiceOf),
    write: (uuid, doc) => {
      choose(select, uuid ? (doc?.uuid ? documentOf({ ...doc, uuid }) : undefined) ?? offered.find((option) => keyOf(option) === uuid) : blank);
    },
  }, { editable: !select.disabled });
  returnFocus(select, place);
}

/**
 * Put a socket in one select's place.
 * @param {HTMLSelectElement} select
 * @param {ParentNode} root the window it stands in
 */
function dress(select, root) {
  const place = select.ownerDocument.createElement("div");
  place.className = "acks-extras-pick-socket";
  for (const { name, value } of select.attributes) if (name.startsWith("data-tooltip")) place.setAttribute(name, value);
  places.set(select, place);
  homes.set(select, root);
  select.style.display = "none";
  select.after(place);
  const redraw = () => {
    draw(select).catch(console.error);
  };
  select.addEventListener("change", redraw);
  // A window may lock a field or change what it offers without drawing it again.
  new MutationObserver(redraw).observe(select, { attributes: true, attributeFilter: ["disabled", "hidden"], childList: true, subtree: true });
  redraw();
}

/**
 * Draw every drop down of documents under a root as a socket, each once.
 * @param {ParentNode} root
 */
function dressSelects(root) {
  for (const select of root.querySelectorAll("select")) {
    if (!places.has(select) && !select.multiple && picksDocuments(select)) dress(select, root);
  }
}

/** Draw the sockets of every window of this module, now and whenever a part of one is drawn again. Called once, at `init`. */
export function installSelectSockets() {
  Hooks.on("renderApplicationV2", (app, element) => {
    const root = elementOf(element);
    if (!root || !isModuleWindow(app)) return;
    dressSelects(root);
    if (followed.has(root)) return;
    followed.add(root);
    new MutationObserver(() => {
      dressSelects(root);
    }).observe(root, { subtree: true, childList: true });
  });
}
