// @ts-check
/* global game, foundry */
/**
 * A converted throw's two presses. A normal click rolls at once and its card
 * names every figure that fed the result. A right click opens the override
 * board: one row per roller, the modifier and the target filled in from the
 * module's own figures and both open to change. "Roll once" throws with what the
 * board holds and stores nothing; "Save changes" keeps the difference on the
 * row's holder and throws nothing.
 *
 * The board is asked on the seat that pressed, never inside a roller, since many
 * throws are rolled on the Judge's client for a player's press. Its answer is
 * sparse: only a figure somebody changed is an edit (`readEdits` reads a relayed
 * one again). A saved change is read by the roller itself (`savedChange`), so a
 * relayed or an automatic throw uses it too. It is a difference, so weather,
 * level and conditions still move the throw beneath it.
 */
import { MODULE_ID } from "./constants.mjs";
import { notifyGuidance } from "./notify.mjs";
import { fieldHtml, rollDetailsDialog, situationalLabel } from "./roll-dialog.mjs";
import { saveSpec, saveSucceeds, saveThrow } from "./saves.mjs";
import { escape as esc, makeLoc, unset } from "./util.mjs";

const LANG_PREFIX = "ACKS-LIB.throwDialog";
const loc = makeLoc(LANG_PREFIX);

/** Whether a player may change the figures of a throw that is theirs before it is rolled; false leaves every edit to the Judge. */
const PLAYERS_EDIT = true;

/**
 * Whether this user is a Judge.
 * @param {unknown} user
 * @returns {boolean}
 */
export const isJudge = (user) => user !== null && typeof user === "object" && Reflect.get(user, "isGM") === true;

/**
 * Whether this user may change a throw's figures at all; whose throw it is, is the caller's to check.
 * @param {unknown} user
 * @returns {boolean}
 */
export const mayEditThrows = (user) => isJudge(user) || PLAYERS_EDIT;

/** The button of a right click, as an event numbers it. */
const RIGHT_BUTTON = 2;

/**
 * Whether a press asks for the override board: a right click, a long press or the menu key.
 * A window's action hears a right click as `auxclick`, which a middle click sends too, and a listener
 * of our own hears `contextmenu`, whose button is the left one from the menu key.
 * @param {unknown} event
 * @returns {boolean}
 */
export function asksBoard(event) {
  if (event === null || typeof event !== "object") return false;
  const type = /** @type {unknown} */ (Reflect.get(event, "type"));
  return type === "contextmenu" || (type === "auxclick" && Reflect.get(event, "button") === RIGHT_BUTTON);
}

/**
 * A sheet action that rolls on a click and opens the board on a right click: the
 * handler reads which from its event (`asksBoard`). Where one action serves
 * many throws, `has` says which target has a board; another's right click does nothing.
 * @template Sheet
 * @template {HTMLElement} Target
 * @param {(this: Sheet, event: Event, target: Target) => unknown} handler
 * @param {(target: Target) => boolean} [has]
 * @returns {{handler: (this: Sheet, event: Event, target: Target) => unknown, buttons: number[]}}
 */
export function rollAction(handler, has = () => true) {
  return {
    buttons: [0, RIGHT_BUTTON],
    handler(event, target) {
      if (asksBoard(event)) {
        if (!has(target)) return undefined;
        event.preventDefault();
        event.stopPropagation();
      }
      return handler.call(this, event, target);
    },
  };
}

/** The widest figure an edit may hold, either side of zero. */
const EDIT_LIMIT = 999;

/**
 * The figures a hand changed; an absent one stands as worked out. `by` is a change
 * to a modifier the changer was not shown (`askUnseen`).
 * @typedef {{modifier?: number, target?: number, by?: number}} ThrowEdit
 */

/** @typedef {Record<string, ThrowEdit>} ThrowEdits The edits by the row's key. */

/**
 * One roller's row: `source` is the line under the name (where the figures come
 * from), `target` null where the throw has none to show; the figures are the
 * worked-out ones, before any saved change. `holder` is the document a saved
 * change is kept on and `id` its name there; without both the row offers no save.
 * `blank` draws an empty target field where the throw has a target and nothing says what it is.
 * @typedef {{key: string, name: string, source?: string, modifier: number, target?: number | null, blank?: boolean, holder?: unknown, id?: string}} ThrowRow
 */

/** @typedef {{modifier: number, target: number}} SavedChange What is added to a throw's worked-out modifier and target each time it is made. */

/** @typedef {{isOwner?: boolean, getFlag?: (scope: string, key: string) => unknown, update?: (changes: Record<string, unknown>) => Promise<unknown>}} Holder A document that can keep a saved change. */

/** The flag saved changes are kept under, by the throw's id. */
const SAVED_FLAG = "throwEdits";

/**
 * What a holder keeps for one throw, as stored; null for none.
 * @param {unknown} holder
 * @param {string | undefined} id
 * @returns {Record<string, unknown> | null}
 */
export function savedEntry(holder, id) {
  if (!id || holder === null || typeof holder !== "object") return null;
  const all = /** @type {Holder} */ (holder).getFlag?.(MODULE_ID, SAVED_FLAG);
  /** @type {unknown} */
  const kept = all !== null && typeof all === "object" ? Reflect.get(all, id) : null;
  return kept !== null && typeof kept === "object" ? /** @type {Record<string, unknown>} */ (kept) : null;
}

/**
 * The change saved for one throw, null where none moves a figure.
 * @param {unknown} holder
 * @param {string | undefined} id
 * @returns {SavedChange | null}
 */
export function savedChange(holder, id) {
  const kept = savedEntry(holder, id);
  const modifier = figure(kept?.["modifier"]) ?? 0;
  const target = figure(kept?.["target"]) ?? 0;
  return modifier === 0 && target === 0 ? null : { modifier, target };
}

/**
 * Keep, or clear where nothing is left, what a holder stores for one throw. The
 * keys are written in full, so a merge leaves no older figure standing.
 * @param {unknown} holder
 * @param {string} id
 * @param {Record<string, unknown> | null} entry
 */
export async function keepEntry(holder, id, entry) {
  if (entry === null && savedEntry(holder, id) === null) return;
  await /** @type {Holder} */ (holder).update?.({ [`flags.${MODULE_ID}.${SAVED_FLAG}.${id}`]: entry ?? unset() });
}

/**
 * Whether this seat may keep a change to the row.
 * @param {ThrowRow} row
 * @returns {boolean}
 */
const maySave = (row) => Boolean(row.id) && row.holder !== null && typeof row.holder === "object" && Reflect.get(row.holder, "isOwner") === true;

/**
 * A row's figures as the board opens on them, its saved change included.
 * @param {ThrowRow} row
 * @returns {{modifier: number, target: number | null}}
 */
function openedOn(row) {
  const saved = savedChange(row.holder, row.id);
  return { modifier: row.modifier + (saved?.modifier ?? 0), target: typeof row.target === "number" ? row.target + (saved?.target ?? 0) : null };
}

/**
 * A whole number within the limit from what a field or a payload holds, else null.
 * @param {unknown} value
 * @returns {number | null}
 */
function figure(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isInteger(n) && Math.abs(n) <= EDIT_LIMIT ? n : null;
}

/**
 * One edit as sent, its figures read again; null where it holds none.
 * @param {unknown} raw
 * @returns {ThrowEdit | null}
 */
export function readEdit(raw) {
  if (raw === null || typeof raw !== "object") return null;
  const modifier = figure(Reflect.get(raw, "modifier"));
  const target = figure(Reflect.get(raw, "target"));
  const by = figure(Reflect.get(raw, "by"));
  if (modifier === null && target === null && by === null) return null;
  return { ...(modifier === null ? {} : { modifier }), ...(target === null ? {} : { target }), ...(by === null ? {} : { by }) };
}

/**
 * The edits of a relayed press that its sender may make: a key `may` refuses, and
 * a figure that is no whole number, are dropped.
 * @param {unknown} raw
 * @param {(key: string) => boolean} may
 * @returns {ThrowEdits}
 */
export function readEdits(raw, may) {
  /** @type {ThrowEdits} */
  const out = {};
  if (raw === null || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw)) {
    const edit = may(key) ? readEdit(value) : null;
    if (edit) out[key] = edit;
  }
  return out;
}

/**
 * What the board's fields answer against the figures it opened on: only what changed.
 * @param {ThrowRow[]} rows
 * @param {(name: string) => unknown} valueOf  a field's value by its name, `modifier.<row>` or `target.<row>`
 * @returns {ThrowEdits}
 */
export function changedEdits(rows, valueOf) {
  /** @type {ThrowEdits} */
  const out = {};
  for (const [i, row] of rows.entries()) {
    const said = readEdit({ modifier: valueOf(`modifier.${i}`), target: valueOf(`target.${i}`) });
    /** @type {ThrowEdit} */
    const edit = {};
    const opened = openedOn(row);
    if (said?.modifier !== undefined && said.modifier !== opened.modifier) edit.modifier = said.modifier;
    if (said?.target !== undefined && (opened.target !== null || row.blank === true) && said.target !== opened.target) edit.target = said.target;
    if (Object.keys(edit).length > 0) out[row.key] = edit;
  }
  return out;
}

/**
 * A figure with its sign.
 * @param {number} n
 * @returns {string}
 */
const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

/**
 * The card's line of what moved a throw's figures: a saved change first, then what a hand changed.
 * @param {{modifier: number, target: number | null, by: number, to: number | null}} moved
 * @param {{modifier: boolean, target: boolean}} byHand  which figure a hand changed
 * @returns {string}
 */
function changedLine({ modifier, target, by, to }, byHand) {
  /** @type {{kept: string[], hand: string[]}} */
  const said = { kept: [], hand: [] };
  if (by !== 0) said[byHand.modifier ? "hand" : "kept"].push(loc("changedModifier", { from: signed(modifier), to: signed(modifier + by) }));
  if (to !== target) said[byHand.target ? "hand" : "kept"].push(loc("changedTarget", { from: target ?? "—", to }));
  return changeLines(said).join(". ");
}

/**
 * The card's lines of what was changed before a roll: the saved changes, then the ones made by hand.
 * @param {{kept: string[], hand: string[]}} said
 * @returns {string[]}
 */
export function changeLines(said) {
  return [
    said.kept.length > 0 ? loc("savedLine", { changes: said.kept.join(", ") }) : "",
    said.hand.length > 0 ? loc("changed", { changes: said.hand.join(", ") }) : "",
  ].filter(Boolean);
}

/**
 * A throw as it is rolled once its saved change and its edit are applied; an
 * edited figure stands in place of a saved one. `asked` is the change to its
 * modifier as `rollThrow` takes it, a labelled term beside the worked-out one
 * (null where there is none), `by` that change as a number; `changed` is the
 * card's line, "" where nothing was changed.
 * @param {{modifier?: number, target: number | null}} figures  as worked out
 * @param {ThrowEdit | null} [edit]
 * @param {SavedChange | null} [saved]
 * @returns {{asked: {value: number, label: string} | null, by: number, modifier: number, target: number | null, changed: string}}
 */
export function editedThrow({ modifier = 0, target }, edit = null, saved = null) {
  const kept = saved ?? { modifier: 0, target: 0 };
  const hand = edit ?? {};
  const by = (hand.modifier ?? modifier + kept.modifier) - modifier + (hand.by ?? 0);
  const to = hand.target ?? (target === null ? null : target + kept.target);
  const byHand = hand.modifier !== undefined || Boolean(hand.by);
  return {
    asked: by === 0 ? null : { value: by, label: byHand ? situationalLabel() : loc("savedTerm") },
    by,
    modifier: modifier + by,
    target: to,
    changed: changedLine({ modifier, target, by, to }, { modifier: byHand, target: hand.target !== undefined }),
  };
}

/** The id a saving throw's saved change is kept under on its maker: one for every place the save is thrown. */
const saveId = (/** @type {string} */ save) => `save-${save}`;

/** @typedef {Parameters<typeof saveSpec>[0]} Saver */

/** @typedef {NonNullable<Parameters<typeof saveSpec>[2]>} SaveOptions */

/**
 * The whole number a save's spec adds to its die, a part written as dice left out.
 * @param {ReturnType<typeof saveSpec>} spec
 * @returns {number}
 */
function saveModifier(spec) {
  let sum = 0;
  for (const part of spec.parts) if (part.side === "roll") sum += Number(part.value) || 0;
  return sum;
}

/**
 * The change a saver keeps to one save.
 * @param {unknown} actor
 * @param {string} save
 * @returns {SavedChange | null}
 */
export const savedSaveChange = (actor, save) => savedChange(actor, saveId(save));

/**
 * What a save is worked out from, each part by name.
 * @param {ReturnType<typeof saveSpec>} spec
 * @returns {string}
 */
export const saveSource = (spec) => spec.parts.map((part) => `${part.label} ${typeof part.value === "number" ? signed(part.value) : part.value}`).join(", ");

/**
 * The row a saving throw shows on the board: the modifier its parts add to the
 * die, the target they leave, and each part by name. Null where nothing is rolled.
 * @param {string} key
 * @param {string} name
 * @param {Saver} actor
 * @param {string} save
 * @param {SaveOptions} [options]
 * @returns {ThrowRow | null}
 */
export function saveRow(key, name, actor, save, options = {}) {
  const spec = saveSpec(actor, save, options);
  if (spec.target === null || spec.auto) return null;
  return { key, name, source: saveSource(spec), modifier: saveModifier(spec), target: spec.target, holder: actor, id: saveId(save) };
}

/**
 * `saveThrow` with the saver's saved change and an edit applied: the change to the modifier joins the roll as
 * its situational term, the verdict is read against the edited target, and
 * `source` is what it was worked out from, `changed` the card's line and `figured` the target before the change. A spec
 * that rolls nothing takes no edit.
 * @param {Saver} actor
 * @param {string} save
 * @param {SaveOptions} options
 * @param {ThrowEdit | null} [edit]
 * @returns {Promise<Awaited<ReturnType<typeof saveThrow>> & {source: string, figured: number | null, changed: string}>}
 */
export async function editedSave(actor, save, options, edit = null) {
  const spec = saveSpec(actor, save, options);
  const worked = saveModifier(spec);
  const thrown = editedThrow({ modifier: worked, target: spec.target }, edit, savedSaveChange(actor, save));
  const { by } = thrown;
  const made = await saveThrow(actor, save, by === 0 ? options : { ...options, situational: (Number(options.situational) || 0) + by });
  if (!made.roll) return { ...made, source: "", figured: spec.target, changed: "" };
  return { ...made, source: saveSource(spec), figured: spec.target, target: thrown.target, success: saveSucceeds({ natural: made.natural, total: made.total, target: thrown.target }), changed: thrown.changed };
}

/**
 * What an edit changed about a save, as `editedSave` words it, for a client that did not roll it.
 * @param {ReturnType<typeof saveSpec>} spec
 * @param {ThrowEdit | null} edit
 * @param {Saver} actor
 * @param {string} save
 * @returns {string}
 */
export const saveChanged = (spec, edit, actor, save) => editedThrow({ modifier: saveModifier(spec), target: spec.target }, edit, savedSaveChange(actor, save)).changed;

/**
 * What one field answers: a box `"1"` ticked and `""` not, any other its value, null for no field.
 * @param {unknown} element
 * @returns {string | null}
 */
export function fieldAnswer(element) {
  if (element === null || typeof element !== "object") return null;
  if (Reflect.get(element, "type") === "checkbox") return Reflect.get(element, "checked") === true ? "1" : "";
  const value = /** @type {unknown} */ (Reflect.get(element, "value"));
  return typeof value === "string" ? value : null;
}

/**
 * The value a named control of the pressed button's form holds.
 * @param {HTMLButtonElement} button
 * @param {string} name
 * @returns {string | null}
 */
function fieldValue(button, name) {
  return fieldAnswer(button.form?.elements.namedItem(name));
}

/**
 * One figure's cell.
 * @param {string} name
 * @param {string} label
 * @param {number | null} value
 * @returns {string}
 */
function figureCell(name, label, value) {
  return `<td class="acks-nums"><input type="number" step="1" name="${name}" value="${value ?? ""}" aria-label="${esc(label)}" /></td>`;
}

/**
 * The line under a row's name: where its figures come from, and with a saved change what they were worked out as.
 * @param {ThrowRow} row
 * @returns {string}
 */
function sourceText(row) {
  if (!savedChange(row.holder, row.id)) return row.source ?? "";
  const kept = typeof row.target === "number" ? loc("workedAgainst", { modifier: signed(row.modifier), target: row.target }) : loc("worked", { modifier: signed(row.modifier) });
  return [row.source, kept].filter(Boolean).join("; ");
}

/**
 * The board's table.
 * @param {ThrowRow[]} rows
 * @param {string} modifierHead
 * @returns {string}
 */
function tableHtml(rows, modifierHead) {
  const targets = rows.some((row) => typeof row.target === "number" || row.blank === true);
  const targetHead = loc("target");
  const body = rows.map((row, i) => {
    const text = sourceText(row);
    const opened = openedOn(row);
    const source = text ? `<span class="acks-extras-roll-detail">${esc(text)}</span>` : "";
    const aim = opened.target === null && row.blank !== true ? "<td></td>" : figureCell(`target.${i}`, `${row.name}: ${targetHead}`, opened.target);
    return `<tr><td>${esc(row.name)}${source}</td>${figureCell(`modifier.${i}`, `${row.name}: ${modifierHead}`, opened.modifier)}${targets ? aim : ""}</tr>`;
  });
  const heads = `<th>${esc(loc("name"))}</th><th class="acks-nums">${esc(modifierHead)}</th>${targets ? `<th class="acks-nums">${esc(targetHead)}</th>` : ""}`;
  return `<table class="acks-table"><thead><tr>${heads}</tr></thead><tbody>${body.join("")}</tbody></table>`;
}

/**
 * Keep what the board changed, each row's on its own holder, as the difference
 * from the worked-out figures: back at them, nothing is kept.
 * @param {ThrowRow[]} rows
 * @param {ThrowEdits} edits
 */
async function saveEdits(rows, edits) {
  for (const row of rows) {
    const edit = edits[row.key];
    if (!edit || !maySave(row) || !row.id) continue;
    const opened = openedOn(row);
    const modifier = (edit.modifier ?? opened.modifier) - row.modifier;
    const target = typeof row.target === "number" ? (edit.target ?? opened.target ?? row.target) - row.target : 0;
    await keepEntry(row.holder, row.id, modifier === 0 && target === 0 ? null : { modifier, target });
  }
}

/**
 * The board's window. "Roll once" answers what `read` made of the fields; "Save
 * changes", offered only with `save`, hands it to `save` and answers null, as closing does.
 * @template T
 * @param {{title: string, content: string | (() => string), tables?: import("./table-swaps.mjs").BoardTables | null, read: (valueOf: (name: string) => string | null) => T, save?: ((said: T) => Promise<void>) | null, render?: (event: Event, dialog: {element: HTMLElement}) => void, once?: {icon: string, label: string, class?: string}, cancel?: boolean}} opts `once` names the first button where nothing is rolled, `cancel` adds one that answers as closing does; `tables` names the rules tables the press rolls on, each a socket the Judge may put another in: "Roll once" reads it until the press's `withSwap` ends, a save keeps it, and a `content` that is a function is drawn again from it
 * @returns {Promise<T | null>}
 */
export async function askBoard({ title, content, tables = null, read, save = null, render, once = { icon: "fa-solid fa-dice-d20", label: loc("once"), class: "acks-btn--roll" }, cancel = false }) {
  /**
   * @param {boolean} keep
   * @returns {(event: Event, button: HTMLButtonElement) => {keep: boolean, said: T}}
   */
  const answer = (keep) => (_event, button) => ({ keep, said: read((name) => fieldValue(button, name)) });
  const buttons = [{ action: "once", ...once, default: true, callback: answer(false) }];
  const swap = isJudge(game.user) ? tables?.swap : undefined;
  if (save || swap) buttons.push({ action: "save", icon: "fa-solid fa-floppy-disk", label: loc(save ? "save" : "saveTables"), default: false, callback: answer(true) });
  const html = typeof content === "function" ? content() : content;
  const sockets = swap ? socketPlaces(tables?.keys ?? []) : "";
  const answered = /** @type {{keep: boolean, said: T} | null} */ (/** @type {unknown} */ (await foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title, resizable: true },
    content: sockets ? `${sockets}<div class="standard-form" data-board-fields>${html}</div>` : html,
    buttons: cancel ? [...buttons, { action: "cancel", icon: "fa-solid fa-xmark", label: game.i18n.localize("Cancel"), default: false }] : buttons,
    rejectClose: false,
    render: (/** @type {Event} */ event, /** @type {{element: HTMLElement}} */ dialog) => {
      render?.(event, dialog);
      if (swap) showTables(event, dialog, { content, render, swap, fits: tables?.fits ?? (() => true) }).catch(console.error);
    },
  })));
  return answered === null || typeof answered !== "object" ? null : settleBoard(answered, { save, swap });
}

/**
 * What a board's answer comes to: a save is kept and rolls nothing, and any other rolls on the tables put in for it.
 * @template T
 * @param {{keep: boolean, said: T}} answered
 * @param {{save: ((said: T) => Promise<void>) | null, swap: import("./table-swaps.mjs").TableSwap | undefined}} board
 * @returns {Promise<T | null>}
 */
async function settleBoard({ keep, said }, { save, swap }) {
  if (!keep) {
    await swap?.begin();
    return said;
  }
  await swap?.keep();
  await save?.(said);
  notifyGuidance("info", loc("saved"));
  return null;
}

/** The most table sockets a board stands open over its fields; more are folded away. */
const OPEN_SOCKETS = 2;

/**
 * Where a board's table sockets are drawn.
 * @param {string[]} tables
 */
function socketPlaces(tables) {
  const places = tables.map((key) => `<div data-board-table="${esc(key)}"></div>`).join("");
  return tables.length > OPEN_SOCKETS ? `<details><summary>${esc(game.i18n.format("ACKS-LIB.boardTable.fold", { count: String(tables.length) }))}</summary>${places}</details>` : places;
}

/**
 * Fill a board's table sockets, and draw its fields again when another table is put in one.
 * @param {Event} event
 * @param {{element: HTMLElement}} dialog
 * @param {{content: string | (() => string), render: ((event: Event, dialog: {element: HTMLElement}) => void) | undefined, swap: import("./table-swaps.mjs").TableSwap, fits: NonNullable<import("./table-swaps.mjs").BoardTables["fits"]>}} board
 */
async function showTables(event, dialog, { content, render, swap, fits }) {
  const { drawBoardTables, redrawFields } = await import("./board-tables.mjs");
  const fields = /** @type {HTMLElement | null} */ (dialog.element.querySelector("[data-board-fields]"));
  await drawBoardTables(dialog.element, { swap, fits }, () => {
    if (typeof content !== "function" || !fields) return;
    redrawFields(fields, content());
    render?.(event, dialog);
  });
}

/**
 * The changes to a throw this press makes. A normal click, a board with no row
 * and a seat that may change no figure answer none, and the throw is rolled as it stands.
 * @param {{title: string, rows: ThrowRow[], modifierLabel?: string, tables?: import("./table-swaps.mjs").BoardTables | null, event?: unknown}} opts
 * @returns {Promise<ThrowEdits | null>} null when the board was closed or saved: nothing is rolled
 */
export async function askThrows({ title, rows, modifierLabel = "", tables = null, event = null }) {
  if (!asksBoard(event) || rows.length === 0 || !mayEditThrows(game.user)) return {};
  const savable = rows.some(maySave);
  return askBoard({
    title,
    tables,
    content: `<p class="hint">${esc(loc(savable ? "hint" : "hintOnce"))}</p>${tableHtml(rows, modifierLabel || loc("modifier"))}`,
    read: (valueOf) => changedEdits(rows, valueOf),
    save: savable ? (edits) => saveEdits(rows, edits) : null,
  });
}

/** The row key of a throw one roller makes alone. */
export const LONE = "throw";

/**
 * `askThrows` for one roller.
 * @param {{title: string, name: string, source?: string, modifier?: number, target?: number | null, blank?: boolean, holder?: unknown, id?: string, modifierLabel?: string, tables?: import("./table-swaps.mjs").BoardTables | null, event?: unknown}} opts
 * @returns {Promise<ThrowEdit | null>} the edit, empty where nothing was changed; null when nothing is to be rolled
 */
export async function askThrow({ title, name, source = "", modifier = 0, target = null, blank = false, holder = null, id = "", modifierLabel = "", tables = null, event = null }) {
  const edits = await askThrows({ title, rows: [{ key: LONE, name, source, modifier, target, blank, holder, id }], modifierLabel, tables, event });
  return edits ? edits[LONE] ?? {} : null;
}

/**
 * A board with fields of the caller's own over its rows. `save` keeps what was
 * said where the rows' holders cannot; without it the board only rolls.
 * @param {{title: string, rows: ThrowRow[], fields: import("./roll-dialog.mjs").DialogField[], hint: string, save?: ((said: {edits: ThrowEdits, said: Record<string, string>}) => Promise<void>) | null, render?: (event: Event, dialog: {element: HTMLElement}) => void}} opts
 * @returns {Promise<{edits: ThrowEdits, said: Record<string, string>} | null>} null when nothing is to be rolled
 */
export async function askThrowsWith({ title, rows, fields, hint, save = null, render }) {
  return askBoard({
    title,
    content: `<p class="hint">${esc(hint)}</p>${fields.map(fieldHtml).join("")}${tableHtml(rows, loc("modifier"))}`,
    read: (valueOf) => ({ edits: changedEdits(rows, valueOf), said: Object.fromEntries(fields.map(({ name }) => [name, /** @type {string} */ (valueOf(name) ?? "")])) }),
    save,
    ...(render ? { render } : {}),
  });
}

/**
 * One roller's board with a box for each circumstance the throw may be made
 * under. The boxes are read for this press alone; only the figures are saved.
 * @param {{title: string, row: Omit<ThrowRow, "key">, boxes: import("./roll-dialog.mjs").DialogField[], hint?: string}} opts
 * @returns {Promise<{edit: ThrowEdit, ticked: string[]} | null>} the ticked boxes by name; null when nothing is to be rolled
 */
export async function askThrowUnder({ title, row, boxes, hint = "" }) {
  const made = await askThrowsUnder({ title, rows: [{ ...row, key: LONE }], fields: boxes, hint });
  return made ? { edit: made.edits[LONE] ?? {}, ticked: boxes.filter((box) => made.said[box.name] === "1").map((box) => box.name) } : null;
}

/**
 * What the board's fields hold as it opens, read as a press reads them.
 * @param {import("./roll-dialog.mjs").DialogField[]} fields
 * @returns {Record<string, unknown>}
 */
const openingOf = (fields) => Object.fromEntries(fields.map(({ name, kind, value }) => {
  if (kind === "checkbox") return [name, value === true ? "1" : ""];
  return [name, String(value ?? "")];
}));

/**
 * Draw the rows again as a field over them changes. A target typed for a roller stays theirs.
 * @param {HTMLElement} root
 * @param {{fields: import("./roll-dialog.mjs").DialogField[], rowsFor: (said: Record<string, unknown>) => ThrowRow[], valueOf: (name: string) => string | null}} board
 */
function followFields(root, { fields, rowsFor, valueOf }) {
  const place = root.querySelector("[data-board-rows]");
  if (!place) return;
  const saidNow = () => Object.fromEntries(fields.map(({ name }) => [name, valueOf(name)]));
  let shown = rowsFor(openingOf(fields));
  const redraw = () => {
    const edits = changedEdits(shown, valueOf);
    shown = rowsFor(saidNow());
    place.replaceChildren(.../** @type {HTMLElement} */ (foundry.utils.parseHTML(`<div>${tableHtml(shown, loc("modifier"))}</div>`)).childNodes);
    for (const [i, { key }] of shown.entries()) {
      const input = /** @type {HTMLInputElement | null} */ (place.querySelector(`[name="target.${i}"]`));
      const typed = edits[key]?.target;
      if (input && typed !== undefined) input.value = String(typed);
    }
  };
  for (const { name } of fields) {
    const control = root.querySelector(`[name="${name}"]`);
    for (const type of ["input", "change"]) control?.addEventListener(type, redraw);
  }
}

/** @typedef {{edits: ThrowEdits, said: Record<string, unknown>}} MadeUnder The rows' edits, and each field's answer by its name. */

/**
 * Several throws' board under fields of the caller's own. `keep` is what a save
 * does with the fields beside the rows' figures; without it they are read for this press alone.
 * @param {{title: string, rows: ThrowRow[] | ((said: Record<string, unknown>) => ThrowRow[]), fields: import("./roll-dialog.mjs").DialogField[], hint?: string, foot?: string, tables?: import("./table-swaps.mjs").BoardTables | null, keep?: ((said: Record<string, unknown>) => Promise<unknown>) | null}} opts `rows` a function where the figures follow the fields; `foot` a line under the rows
 * @returns {Promise<MadeUnder | null>} null when nothing is to be rolled
 */
export async function askThrowsUnder({ title, rows, fields, hint = "", foot = "", tables = null, keep = null }) {
  const follows = typeof rows === "function";
  const rowsFor = follows ? rows : () => rows;
  const opened = rowsFor(openingOf(fields));
  const savable = Boolean(keep) || opened.some(maySave);
  const hints = [hint, loc(savable ? "hint" : "hintOnce")].filter(Boolean).map((text) => `<p class="hint">${esc(text)}</p>`);
  const table = opened.length > 0 ? tableHtml(opened, loc("modifier")) : "";
  return askBoard({
    title,
    tables,
    content: `${hints.join("")}${fields.map(fieldHtml).join("")}${follows ? `<div data-board-rows>${table}</div>` : table}${foot ? `<p class="hint">${esc(foot)}</p>` : ""}`,
    read: (valueOf) => {
      const said = Object.fromEntries(fields.map(({ name }) => [name, valueOf(name)]));
      return { edits: changedEdits(rowsFor(said), valueOf), said };
    },
    save: savable ? async ({ edits, said }) => {
      await saveEdits(rowsFor(said), edits);
      await keep?.(said);
    } : null,
    ...(follows ? { render: (_event, { element }) => {
      followFields(element, { fields, rowsFor, valueOf: (name) => fieldAnswer(element.querySelector(`[name="${name}"]`)) });
    } } : {}),
  });
}

/**
 * Ask a player who right-clicked for a modifier to a throw whose own figures are
 * the Judge's to know: the field stands alone, its hint says who holds the rest,
 * and nothing is saved from it.
 * @param {{title: string, event?: unknown}} opts
 * @returns {Promise<ThrowEdit | null>} null when the window is closed
 */
export async function askUnseen({ title, event = null }) {
  if (!asksBoard(event) || !mayEditThrows(game.user)) return {};
  const asked = await rollDetailsDialog({ title, hint: loc("unseenHint"), messageMode: "blind", lockMode: true, okLabel: loc("once") });
  if (!asked) return null;
  return asked.bonus === 0 ? {} : { by: asked.bonus };
}
