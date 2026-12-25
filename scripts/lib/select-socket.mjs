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
 */
import { drawSocket, socketView } from "./document-socket.mjs";
import { BUCKET_LANG_PREFIX } from "./bucket.mjs";
import { elementOf, makeLoc } from "./util.mjs";
import { isModuleWindow } from "./window-resize.mjs";

const loc = makeLoc(BUCKET_LANG_PREFIX);
/** What the uuid of a thing that can be dragged opens with. */
const UUID = /^(?:Compendium|Actor|Cards|Folder|Item|JournalEntry|RollTable|Scene|User)\../u;
/** An option's words where it stands for none. */
const NO_WORDS = /^[\s—–-]*$/u;

/** @type {WeakMap<HTMLSelectElement, HTMLElement>} each drawn select's socket */
const places = new WeakMap();
/** @type {WeakSet<Element>} the windows whose later changes are followed */
const followed = new WeakSet();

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
 * Take the option a socket was given, as a press on the drop down would.
 * @param {HTMLSelectElement} select
 * @param {HTMLOptionElement | undefined} option
 */
function choose(select, option) {
  if (!option || option.selected) return;
  option.selected = true;
  for (const type of ["input", "change"]) select.dispatchEvent(new Event(type, { bubbles: true }));
}

/**
 * Draw what a select holds now into its socket.
 * @param {HTMLSelectElement} select
 * @returns {Promise<void>}
 */
async function draw(select) {
  const place = places.get(select);
  if (!place) return;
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
}

/**
 * Put a socket in one select's place.
 * @param {HTMLSelectElement} select
 */
function dress(select) {
  const place = select.ownerDocument.createElement("div");
  place.className = "acks-extras-pick-socket";
  for (const { name, value } of select.attributes) if (name.startsWith("data-tooltip")) place.setAttribute(name, value);
  places.set(select, place);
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
    if (!places.has(select) && !select.multiple && picksDocuments(select)) dress(select);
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
