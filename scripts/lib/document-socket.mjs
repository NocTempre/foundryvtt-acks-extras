// @ts-check
/* global document, foundry, fromUuid, fromUuidSync */
/**
 * A socket: an inventory bucket that holds one linked document. A drop fills
 * it, another replaces what it holds, the X empties it, the name opens it and
 * the list button offers what fits, for a hand that cannot drag, and the plus
 * makes a new one. A name no document stands for yet is shown as a name alone.
 * `socketView` is what `templates/lib/bucket.hbs` draws; `bindSockets` wires a
 * sheet's or a dialog's root after each render, and `drawSocket` draws and wires
 * one in a dialog, which has no render of its own to call again.
 */
import { BUCKET_LANG_PREFIX, BUCKET_TEMPLATE } from "./bucket.mjs";
import { RULES_PACK_ID } from "./library.mjs";
import { notifyGuidance } from "./notify.mjs";
import { tableDocId, tableStampId } from "./table-codecs.mjs";
import { escape, makeLoc } from "./util.mjs";

/** @typedef {{uuid: string, name: string, img?: string | null, documentName: string, sheet?: {render: (options: object) => unknown} | null}} Linked */
/** @typedef {{uuid: string, name: string, img?: string | null, caption?: string, glyph?: string | {src: string}}} Choice one row of a socket's list; a `uuid` with no dot is the caller's own key for a thing no document stands for, drawn with `glyph` */
/** @typedef {{takes: (doc: Linked) => boolean, refusal: string, write: (uuid: string, doc: Partial<Linked> | null, at: number) => unknown, choices?: () => Choice[] | Promise<Choice[]>, make?: () => Promise<Linked | null>, remove?: (at: number) => unknown}} Socket what it accepts, the line a refused drop is told, its writer, called with "" when emptied and with the place of the row dropped on (-1 for none), what its list offers, what its plus makes (null where nothing was made), and, for a list, what takes the row at a place away */
/** @typedef {{uuid: string, name: string, caption?: string, glyph?: string | {src: string}, img?: string, missing?: boolean, itemId?: string, deletes?: boolean, qtyText?: string, captionTip?: string, extra?: {partial: string}, chips?: {text: string, tip?: string, tone?: string}[]}} LinkRow one link of a list: `missing` draws a row no document answers for dashed, `itemId` lets a sheet drag its own item out, `deletes` says the thing itself goes with its row, and `extra` and `chips` are the row's own (`templates/lib/bucket-row.hbs`) */

const loc = makeLoc(BUCKET_LANG_PREFIX);
const ACTIONS = Object.freeze({ clear: "socketClear", open: "socketOpen", list: "socketList", make: "socketMake" });
/** A list longer than this opens with a filter over it. */
const FILTER_ABOVE = 10;

/** @param {string} uuid */
const held = (uuid) => /** @type {Partial<Linked> | null} */ (/** @type {unknown} */ (uuid.includes(".") ? fromUuidSync(uuid) : null));

/**
 * One socket, as `templates/lib/bucket.hbs` draws it.
 * @param {object} socket
 * @param {string} socket.key names it to `bindSockets`
 * @param {string} socket.legend
 * @param {string} [socket.icon] a Font Awesome class for the heading
 * @param {string} [socket.uuid] what it holds, "" while empty
 * @param {string} [socket.name] read off the document where it is not stated, as the picture is
 * @param {string} [socket.img]
 * @param {string} [socket.caption] a line under the name
 * @param {string | {src: string}} [socket.glyph] the mark of a thing with no picture: a Font Awesome class or an icon file
 * @param {string} [socket.hint] the words of the empty socket
 * @param {boolean} [socket.editable]
 * @param {boolean} [socket.removable] false where what it holds is the value an emptied socket falls back to
 * @param {boolean} [socket.listed] draws the list button; the socket's `choices` fill it
 * @param {string} [socket.word] a name on record for what it holds, shown where no document answers to `uuid`
 * @param {boolean} [socket.fillable] false where a drop never puts a document behind the name
 * @param {string} [socket.makeLabel] draws the plus and names it; the socket's `make` answers it
 */
export function socketView({ key, legend, icon = "", uuid = "", hint = loc("drop"), editable = true, removable = true, listed = false, word = "", fillable = true, makeLabel = "", ...stated }) {
  const rows = uuid || word ? [{ ...rowOf(uuid, { word, missing: editable && fillable, ...stated }), locked: !editable || !removable }] : [];
  const empty = rows.length === 0;
  return { key, legend, icon, head: null, empty: empty && !editable, emptyText: loc("empty"), rows, canDrop: editable && empty, makeAction: ACTIONS.make, makeLabel: editable ? makeLabel : "", dropLabel: hint, listAction: ACTIONS.list, listLabel: editable && listed ? loc("list", { name: legend }) : "" };
}

/**
 * What a row of a table holds, its name the way to the document: nothing in the row takes a drop or empties it.
 * @param {{key: string, legend: string, uuid: string, name: string}} held `uuid` is "" for a thing no document stands for
 */
export const heldView = ({ key, legend, uuid, name }) => socketView({ key, legend, uuid, ...(uuid ? { name } : { word: name }), removable: false, fillable: false });

/**
 * A list of links as the bucket draws it: a drop adds one and the X takes one away (`remove`).
 * @param {{key: string, legend: string, icon: string, hint: string, editable: boolean, listed?: boolean, makeLabel?: string, rows: LinkRow[]}} list
 */
export function socketListView({ key, legend, icon, hint, editable, listed = false, makeLabel = "", rows }) {
  return { ...socketView({ key, legend, icon, hint, editable, listed, makeLabel }), rows: rows.map(({ uuid, ...stated }) => ({ ...rowOf(uuid, stated), locked: !editable })), empty: rows.length === 0 && !editable, canDrop: editable };
}

/**
 * The row of what a socket holds, as stated or else as its document reads. With no `uuid` it is a name no
 * document stands for: marked so, and dashed where a drop can put one behind it (`missing`).
 * @param {string} uuid
 * @param {Partial<LinkRow> & {word?: string}} stated
 */
function rowOf(uuid, { name = "", word = "", img = "", caption = "", glyph = missingGlyph(uuid), missing = false, ...own }) {
  const doc = name && img ? null : held(uuid);
  const shown = [name, doc?.name, word, loc("gone")].find(Boolean) ?? "";
  const art = [img, doc?.img].find(Boolean) ?? "";
  const bare = uuid ? {} : { missing, glyphTip: loc(missing ? "nameOnly" : "nameKept") };
  return {
    ...own, ...bare, uuid, name: shown, caption, img: art, glyph: art ? "" : glyph, kind: "document",
    openAction: uuid.includes(".") ? ACTIONS.open : "", removeAction: ACTIONS.clear, removeLabel: loc(own.deletes ? "delete" : "remove", { name: shown }),
  };
}

/** The picture of a row with none: a broken link, or a plain mark for a thing no document stands for. */
const missingGlyph = (/** @type {string} */ uuid) => (uuid.includes(".") ? "fa-link-slash" : "fa-tag");

/**
 * The document a drop carries, or null.
 * @param {DragEvent} event
 */
async function dropped(event) {
  const { uuid = "" } = /** @type {{uuid?: string}} */ (foundry.applications.ux.TextEditor.implementation.getDragEventData(event));
  return /** @type {Linked | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`Item.${string}`} */ (uuid)) : null));
}

/**
 * Take a drop on one socket.
 * @param {Socket} socket
 * @param {DragEvent} event
 */
async function take({ takes, refusal, write }, event) {
  const row = /** @type {Element | null} */ (event.target)?.closest(".acks-extras-bucket__row");
  const at = row?.parentElement ? [...row.parentElement.children].indexOf(row) : -1;
  const doc = await dropped(event);
  if (doc && takes(doc)) await write(doc.uuid, doc, at);
  else notifyGuidance("warn", refusal);
}

/**
 * Offer a list of documents as radios, and answer the one taken.
 * @param {string} legend
 * @param {Choice[]} offered
 * @param {string} [now] the one held already
 * @returns {Promise<string>} its uuid, "" where none was taken
 */
export async function pickDocument(legend, offered, now) {
  const rows = offered.map(({ uuid, name, img, caption = "", glyph = missingGlyph(uuid) }) => ({ uuid, name, caption, img, glyph: img ? "" : glyph, kind: "document", pick: true, radioName: "choice", locked: true }));
  const list = await foundry.applications.handlebars.renderTemplate(BUCKET_TEMPLATE, { key: "choice", pick: true, legend, rows, empty: !rows.length, emptyText: loc("noneFit") });
  const filter = rows.length > FILTER_ABOVE ? `<input type="search" name="filter" placeholder="${escape(loc("filter"))}" aria-label="${escape(loc("filter"))}">` : "";
  const taken = await foundry.applications.api.DialogV2.prompt({
    // Behind an open modal question nothing can be pressed, so the list opens over it as another.
    modal: Boolean(document.querySelector("dialog:modal")),
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: legend, icon: "fa-solid fa-list" },
    content: `${filter}<div class="acks-extras-bucket__choices">${list}</div>`,
    ok: { label: loc("take"), callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => new FormData(button.form ?? undefined).get("choice") ?? "" },
    render: (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ dialog) => {
      showChoices(dialog.element, now);
    },
  });
  return typeof taken === "string" ? taken : "";
}

/**
 * Offer what fits a socket as a list, and write the one taken.
 * @param {HTMLElement} box
 * @param {Socket} socket
 */
async function choose(box, { choices, write }) {
  const legend = box.querySelector(".acks-extras-bucket__legend")?.textContent.trim() ?? "";
  const now = /** @type {HTMLElement | null} */ (box.querySelector(".acks-extras-bucket__row"))?.dataset["uuid"];
  const taken = await pickDocument(legend, (await choices?.()) ?? [], now);
  /** @type {HTMLElement | null} */ (box.querySelector(`[data-action="${ACTIONS.list}"]`))?.focus();
  if (taken) await write(taken, held(taken), -1);
}

/**
 * Stand an open list on what the socket holds, the keyboard with it, mark the row picked, and wire its filter.
 * @param {HTMLElement} root
 * @param {string} [now]
 */
function showChoices(root, now) {
  const radios = /** @type {HTMLInputElement[]} */ ([...root.querySelectorAll('input[name="choice"]')]);
  const mark = () => {
    for (const radio of radios) radio.closest("li")?.classList.toggle("is-used", radio.checked);
  };
  for (const radio of radios) {
    radio.checked = radio.value === now;
    radio.addEventListener("change", mark);
  }
  mark();
  // Where the window opens the keyboard: core's own wait on the button, after the list, from which Tab leaves the window.
  (root.querySelector('input[name="filter"]') ?? radios.find((radio) => radio.checked) ?? radios[0])?.toggleAttribute("autofocus", true);
  if (!root.querySelector('input[name="filter"]')) return;
  const callback = (/** @type {Event | null} */ _event, /** @type {string} */ _query, /** @type {RegExp} */ rgx) => {
    for (const radio of radios) {
      const row = radio.closest("li");
      if (row) row.style.display = rgx.test(foundry.applications.ux.SearchFilter.cleanQuery(row.textContent)) ? "" : "none";
    }
  };
  new foundry.applications.ux.SearchFilter({ inputSelector: 'input[name="filter"]', contentSelector: ".acks-extras-bucket__choices", callback }).bind(root);
}

/**
 * The sockets of rows whose names only open what they hold: a drop goes on to the window.
 * @param {HTMLElement} root
 * @param {string[]} keys
 */
export function bindHeld(root, keys) {
  bindSockets(root, Object.fromEntries(keys.map((key) => [key, { takes: () => false, refusal: "", write: () => undefined }])), { editable: false });
}

/**
 * Make what a socket lacks, and hold it.
 * @param {Socket} socket
 */
async function makeOne({ make, write }) {
  const doc = await make?.();
  if (doc) await write(doc.uuid, doc, -1);
}

/** @param {HTMLElement} target the name of what a socket holds */
async function open(target) {
  const doc = /** @type {Linked | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {`Item.${string}`} */ (target.dataset["uuid"] ?? ""))));
  await doc?.sheet?.render({ force: true });
}

/**
 * Wire one drawn socket. Its events stop here, so the window's own drop and actions never see them.
 * @param {HTMLElement} box
 * @param {Socket} socket
 */
function bindSocket(box, socket) {
  const over = (/** @type {boolean} */ on) => box.querySelector(".acks-extras-bucket__drop")?.classList.toggle("is-over", on);
  const run = (/** @type {Event} */ event, /** @type {() => unknown} */ act) => {
    event.preventDefault();
    event.stopPropagation();
    Promise.resolve(act()).catch(console.error);
  };
  box.addEventListener("dragover", (event) => {
    run(event, () => over(true));
  });
  box.addEventListener("dragleave", () => {
    over(false);
  });
  box.addEventListener("drop", (event) => {
    over(false);
    run(event, () => take(socket, event));
  });
  const own = [...box.querySelectorAll(`[data-action="${ACTIONS.clear}"]`)].filter((clear) => clear.closest("[data-bucket]") === box);
  for (const [at, clear] of own.entries()) {
    clear.addEventListener("click", (event) => {
      run(event, () => (socket.remove ? socket.remove(at) : socket.write("", null, -1)));
    });
  }
  box.querySelector(`[data-action="${ACTIONS.list}"]`)?.addEventListener("click", (event) => {
    run(event, () => choose(box, socket));
  });
  const plus = /** @type {HTMLButtonElement | null} */ (box.querySelector(`[data-action="${ACTIONS.make}"]`));
  plus?.addEventListener("click", (event) => {
    // One press makes one: a second waits until the first is done.
    plus.disabled = true;
    run(event, () => makeOne(socket).finally(() => {
      plus.disabled = false;
    }));
  });
}

/**
 * Wire the sockets drawn in a root, each once. The name opens its document for every seat; the rest needs `editable`.
 * @param {HTMLElement} root
 * @param {Record<string, Socket>} sockets by their `key`
 * @param {{editable?: boolean}} [options]
 */
export function bindSockets(root, sockets, { editable = true } = {}) {
  for (const [key, socket] of Object.entries(sockets)) {
    const box = /** @type {HTMLElement | null} */ (root.querySelector(`[data-bucket="${key}"]`));
    if (!box || box.dataset["wired"]) continue;
    box.dataset["wired"] = "1";
    for (const name of /** @type {NodeListOf<HTMLElement>} */ (box.querySelectorAll(`[data-action="${ACTIONS.open}"]`))) {
      name.addEventListener("click", (event) => {
        event.stopPropagation();
        open(name).catch(console.error);
      });
    }
    if (editable) bindSocket(box, socket);
  }
}

/**
 * Draw one socket into its place in a dialog and wire it; its writer calls this again with the new view.
 * A press that redraws the socket keeps the keyboard in it.
 * @param {HTMLElement} place
 * @param {ReturnType<typeof socketView>} view
 * @param {Socket} socket
 * @param {{editable?: boolean}} [options]
 */
export async function drawSocket(place, view, socket, options) {
  const focused = place.contains(document.activeElement);
  const drawn = foundry.utils.parseHTML(await foundry.applications.handlebars.renderTemplate(BUCKET_TEMPLATE, view));
  place.replaceChildren(/** @type {HTMLElement} */ (drawn));
  bindSockets(place, { [view.key]: socket }, options);
  if (focused) place.querySelector("button")?.focus();
}

/**
 * The uuid of an imported rules table, or of one part of it, in the world's rules compendium.
 * @param {string} docId
 * @param {string} tableId
 * @param {string | null} [part]
 */
export const rulesTableUuid = (docId, tableId, part = null) => `Compendium.${RULES_PACK_ID}.RollTable.${tableDocId(tableStampId(docId, tableId, part))}`;

/** Whether a document is a roll table, the test of a socket that takes one. */
export const isRollTable = (/** @type {{documentName?: string}} */ doc) => doc.documentName === "RollTable";
