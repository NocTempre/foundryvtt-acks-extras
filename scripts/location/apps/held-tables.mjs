// @ts-check
/* global foundry, fromUuid, ui */
/**
 * The question an import ends on where the Judge had changed a rules table it read: every change it left
 * standing, the Judge's value beside the book's, with a box that puts the book's in its place. Nothing is
 * ticked to begin with, and a closed window keeps every change.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { codecFor, columnsOf } from "../../lib/table-codecs.mjs";
import { DIALOG_CLASSES } from "../../lib/ask.mjs";
import { htmlText } from "../../lib/secrets.mjs";
import { escape, makeLoc } from "../../lib/util.mjs";
import { takeHeldEdits, takeHeldTables } from "../table-import.mjs";
import { columnWords, sameCell, shownText } from "../rule-table-cells.mjs";
import { tableLabel } from "../table-list.mjs";

/** @typedef {import("../../lib/table-codecs.mjs").Column} Column */
/** @typedef {import("../../lib/table-codecs.mjs").HeldEdit} HeldEdit */
/** @typedef {import("../table-import.mjs").HeldTable} HeldTable */
/** @typedef {{text: string, range: (number | null)[] | null, values: Record<string, unknown>}} RowFacts */
/** @typedef {{label: string, yours: string, book: string}} Line one value of a change that differs */

const HELD_PREFIX = `${LANG_PREFIX}.heldTables`;
const loc = makeLoc(HELD_PREFIX);

/** @type {(value: unknown) => string} */
const words = (value) => htmlText(typeof value === "string" ? value : "") || "—";

/** @type {(columns: unknown) => string} */
const columnList = (columns) => /** @type {Column[]} */ (columns).map((column) => columnWords(column)).join(", ");

/** @type {(range: RowFacts["range"]) => string} */
const rangeText = (range) => (range ?? []).map((edge) => edge ?? "…").join("–");

/**
 * The values a changed row and the book's differ in; the row's words where the book's table has no such row, or where only its link differs.
 * @param {RowFacts} yours
 * @param {RowFacts | null} book
 * @param {Column[]} columns
 * @returns {Line[]}
 */
function rowLines(yours, book, columns) {
  if (!book) {
    const values = columns.map((column) => shownText(column, yours.values[column.key]));
    return [{ label: loc("rowText"), yours: [words(yours.text), ...values].filter((text) => text !== "—").join(" · ") || "—", book: loc("notInBook") }];
  }
  const text = { label: loc("rowText"), yours: words(yours.text), book: words(book.text) };
  const lines = [
    text,
    { label: loc("rowRange"), yours: rangeText(yours.range), book: rangeText(book.range) },
    ...columns
      .filter(({ key }) => !sameCell(yours.values[key], book.values[key]))
      .map((column) => ({ label: columnWords(column), yours: shownText(column, yours.values[column.key]), book: shownText(column, book.values[column.key]) })),
  ].filter((line, i) => i > 1 || line.yours !== line.book);
  return lines.length ? lines : [text];
}

/**
 * A held change as its heading and the values it differs in.
 * @param {HeldEdit} edit
 * @param {Column[]} columns the columns its table is read by
 * @returns {{heading: string, lines: Line[]}}
 */
export function changeOf(edit, columns) {
  if (edit.path === "columns") return { heading: "", lines: [{ label: loc("columns"), yours: columnList(edit.current), book: columnList(edit.page) }] };
  if (!edit.path.startsWith("results.")) return { heading: "", lines: [{ label: loc(edit.path), yours: words(edit.current), book: words(edit.page) }] };
  const yours = /** @type {RowFacts} */ (edit.current);
  // The row's key names it, with its words or its first value beside, since a list's key is its place alone.
  const named = columns.map((column) => shownText(column, yours.values[column.key])).find((text) => text !== "—");
  const heading = [edit.path.slice("results.".length), yours.text || named].filter(Boolean).join(" · ");
  return { heading, lines: rowLines(yours, /** @type {RowFacts | null} */ (edit.page), columns) };
}

/**
 * One change as a row with its box.
 * @param {HeldEdit} edit
 * @param {Column[]} columns
 * @returns {string}
 */
function changeHtml(edit, columns) {
  const { heading, lines } = changeOf(edit, columns);
  const bookTip = edit.cite ? ` data-tooltip-text="${escape(loc("bookTip", { cite: edit.cite }))}"` : "";
  const cells = lines.map(({ label, yours, book }) => `<tr><th scope="row">${escape(label)}</th><td>${escape(yours)}</td><td${bookTip}>${escape(book)}</td></tr>`).join("");
  const mayBeOurs = edit.unstamped ? `<p class="hint">${escape(loc("maybe"))}</p>` : "";
  return `<div class="acks-extras-held-row"><label><input type="checkbox" name="take" value="${escape(edit.key)}"> ${escape(heading || lines[0]?.label)}</label>
    <table class="acks-table acks-table--compact"><thead><tr><td></td><th scope="col">${escape(loc("yours"))}</th><th scope="col">${escape(loc("book"))}</th></tr></thead><tbody>${cells}</tbody></table>${mayBeOurs}</div>`;
}

/**
 * One table's changes under its name, each sub-table's under its own.
 * @param {HeldTable} table
 * @returns {Promise<string>}
 */
async function tableHtml({ doc, entry, edits }) {
  /** @type {Map<string, HeldEdit[]>} */
  const byDocument = new Map();
  for (const edit of edits) byDocument.set(edit.uuid, [...(byDocument.get(edit.uuid) ?? []), edit]);
  const sets = await Promise.all([...byDocument].map(async ([uuid, changes]) => {
    const stored = await fromUuid(/** @type {Parameters<typeof fromUuid>[0]} */ (uuid));
    const own = columnsOf(/** @type {object} */ (stored ?? {}));
    const columns = own.length ? own : codecFor(`${doc.id}.${entry.tableId}`)?.columns ?? [];
    const all = changes.length > 1 ? `<label><input type="checkbox" data-all> ${escape(loc("all"))}</label>` : "";
    return `<fieldset class="acks-extras-held-doc"><legend>${escape(`${tableLabel(doc.id)} — ${changes[0]?.name}`)}</legend>${all}${changes.map((edit) => changeHtml(edit, columns)).join("")}</fieldset>`;
  }));
  return sets.join("");
}

/**
 * Makes the box over a table's changes tick or clear them all.
 * @param {HTMLElement} root
 */
function wireAll(root) {
  for (const all of /** @type {NodeListOf<HTMLInputElement>} */ (root.querySelectorAll("[data-all]"))) {
    all.addEventListener("change", () => {
      for (const box of /** @type {NodeListOf<HTMLInputElement>} */ (all.closest("fieldset")?.querySelectorAll("[name=take]") ?? [])) box.checked = all.checked;
    });
  }
}

/**
 * The keys of the changes the Judge ticks; none where the window is closed.
 * @param {HeldTable[]} tables
 * @returns {Promise<Set<string>>}
 */
async function chosen(tables) {
  const html = await Promise.all(tables.map((table) => tableHtml(table)));
  /** @type {unknown} */
  const answer = await foundry.applications.api.DialogV2.wait({
    classes: [...DIALOG_CLASSES, "acks-extras-scroll", "acks-extras-win--form", "acks-extras-win--low"],
    window: { title: `${LANG_PREFIX}.heldTables.title`, icon: "fa-solid fa-pen", resizable: true },
    content: `<p class="hint">${escape(loc("intro"))}</p>${html.join("")}`,
    modal: false,
    rejectClose: false,
    buttons: [{
      action: "apply",
      label: `${LANG_PREFIX}.heldTables.apply`,
      default: true,
      callback: (_event, button) => [.../** @type {NodeListOf<HTMLInputElement>} */ (button.form?.querySelectorAll("[name=take]:checked") ?? [])].map((box) => box.value),
    }],
    render: (_event, dialog) => {
      wireAll(dialog.element);
    },
  });
  return new Set(Array.isArray(answer) ? answer : []);
}

/** @type {Promise<unknown>} The question open now: a later import's waits for its answer. */
let asking = Promise.resolve();

/** @returns {Promise<string[]>} */
async function ask() {
  const tables = takeHeldTables();
  if (!tables.length) return [];
  const take = await chosen(tables);
  if (!take.size) return [];
  const wrote = await takeHeldEdits(tables, take);
  if (wrote.length) ui.notifications.info(`${MODULE_ID} | ${loc("taken", { n: take.size })}`);
  return wrote;
}

/**
 * Asks about the changes the imports since the last call left standing, and writes the book's values over the ticked ones.
 * @returns {Promise<string[]>} the ids of the documents written
 */
export function askHeldTables() {
  const answered = asking.then(ask);
  asking = answered.catch(() => null);
  return answered;
}
