/* global game, foundry, RollTable */
/**
 * AcksRuleTableSheet: the sheet a Judge views and edits an imported rules table
 * in. It extends core's RollTable sheet and keeps everything core's does (the
 * Results and Summary tabs, Normalize, the result sheet, drawing) and adds:
 *
 *  - a source line on a stamped table (cite, stamp id, the version that wrote it);
 *  - the table's own typed columns: a value in view, an input per column under
 *    each result in edit mode (a list cell is one line per item, each with the
 *    same inputs a plain cell uses, and up, down, remove and add), and an Edited marker on a row changed since the
 *    import wrote it;
 *  - a Columns tab (edit mode) with the Rolled and Check values switches and the
 *    column list (a list column's item columns sit under it, one level deep). The column set and the switches are written through
 *    `setColumns` and `setTableSwitches`, never as a raw flags write, and never
 *    refused: a column set that cannot be stored (`columnProblems`) stops that
 *    one save and is named on the tab;
 *  - "Not rolled" where the formula stands, with no Draw and no Reset, for a
 *    table whose `rolled` switch is off;
 *  - for a table of the rules compendium whose codec can grow: an "Add entry"
 *    strip under the rows (a key box for a keyed one), which core's add button
 *    in the table head shares. It saves the form first, then writes through
 *    `addEntry`.
 *
 * A cell's value is checked against its column as it is typed and marked where
 * it does not fit; the refusal itself, and the warning that follows turning
 * Check values on, are `table-validate.mjs`'s and are not posted here.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { stampOf } from "../../lib/source-stamp.mjs";
import { codecFor, columnProblems, columnsOf, fits, parseTableId, rowOf, tableDocId, unfitRows, COLUMN_TYPES } from "../../lib/table-codecs.mjs";
import { rulesPack } from "../../lib/library.mjs";
import { notifyFault } from "../../lib/notify.mjs";
import { addEntry, mayWriteTables, readTable } from "../table-import.mjs";
import { membersOf } from "../table-source.mjs";
import { keyboardTabs } from "../../lib/tab-keys.mjs";
import { setColumns, setTableSwitches } from "../table-columns.mjs";
import {
  blankFields, cellFits, cellText, cellValue, choicesText, columnWords, columnsFromDrafts, itemColumns, itemFields, labelDraft, listValue, moveOrder, plainItems, rangeParts, rowEdited, sameCell, sameColumns, shownText,
} from "../rule-table-cells.mjs";

/** @typedef {import("../../lib/table-codecs.mjs").Column} Column */
/** @typedef {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} Field */
/** @typedef {import("../rule-table-cells.mjs").ItemField} ItemField */
/** @typedef {import("../rule-table-cells.mjs").FieldReading} FieldReading */
/** @typedef {import("../rule-table-cells.mjs").Draft} Draft */
/** @typedef {{value: string, label: string, selected: boolean}} MenuOption */
/** @typedef {{key: string, isBoolean: boolean, isNumber: boolean, isChoice: boolean, isJson: boolean, step: string, checked: boolean, text: string, options: MenuOption[], unfit: boolean, orig?: string, name?: string, id?: string, column?: string, isItem?: boolean, aria?: string, absent?: boolean, rawItem?: boolean}} FieldView one typed input as `cell-input.hbs` draws it */
/** @typedef {{fields: FieldView[], unfit: boolean}} LineView one line of a list cell */
/** @typedef {{header: string[], lines: LineView[], blank: LineView}} ListView a list cell: its header words (a record list's), its lines and the blank line the add button copies */
/** @typedef {{key: string, label: string, type: string, blank: boolean, choices: string, isChoice: boolean, isList: boolean, read: boolean, typeOptions: MenuOption[], items?: ColumnRowView[], blankItem?: ColumnRowView}} ColumnRowView a column as the Columns tab draws it */
/** @typedef {{rolled: boolean, validate: boolean, columns: Column[], codecColumns: Column[] | null, codecKeys: Set<string>, unfit: Set<string>, unfitCount: number, stampLine: {cite: string, id: string, written: string} | null}} TableState */

const { RollTableSheet } = foundry.applications.sheets;
/** Core's own add-row action, kept for a table that cannot grow. */
const coreCreateResult = /** @type {(this: object, event: Event, target: HTMLElement) => Promise<void>} */ (/** @type {unknown} */ (RollTableSheet.DEFAULT_OPTIONS.actions.createResult));

const TPL = `modules/${MODULE_ID}/templates/location/rule-table`;
const CORE_TPL = "templates/sheets/roll-table";
const SOURCE_PARTIAL = `${TPL}/source.hbs`;
const DETAILS_PARTIAL = `${CORE_TPL}/result-details.hbs`;
const ROW_PARTIAL = `${TPL}/column-row.hbs`;
const LINE_PARTIAL = `${TPL}/column-line.hbs`;
const CELL_INPUT_PARTIAL = `${TPL}/cell-input.hbs`;
const LIST_LINE_PARTIAL = `${TPL}/list-line.hbs`;
const RULE_TABLE_PREFIX = `${LANG_PREFIX}.ruleTable`;

/**
 * A string of the rule-table sheet, localized, or formatted with `data`.
 * @param {string} key
 * @param {Record<string, string | number>} [data]
 * @returns {string}
 */
const loc = (key, data) => (data ? game.i18n.format(`${RULE_TABLE_PREFIX}.${key}`, data) : game.i18n.localize(`${RULE_TABLE_PREFIX}.${key}`));
/**
 * Whether a value is blank: missing, null, empty text or an empty list.
 * @param {unknown} value
 * @returns {boolean}
 */
const isBlank = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/**
 * The type's name in the module's words.
 * @param {string} type
 * @returns {string}
 */
const typeName = (type) => loc(`type.${type}`);

/**
 * The one line that says a cell does not fit, by what happens to the value next.
 * @param {Column} column
 * @param {{refused: boolean}} how
 * @returns {string}
 */
const unfitLine = (column, { refused }) => loc(refused ? "cell.refused" : "cell.unfit", { column: columnWords(column), type: typeName(column.type) });

/**
 * What one control of a list line holds, as `listValue` reads it.
 * @param {Field} el
 * @returns {FieldReading}
 */
function readField(el) {
  return {
    key: el.dataset["item"] ?? "",
    raw: controlValue(el),
    absent: el.hasAttribute("data-absent"),
    rawItem: el.hasAttribute("data-raw-item"),
    drawn: el.dataset["drawn"],
    orig: el.dataset["orig"],
  };
}

/**
 * One typed input's view: the kind of control, its text, its choices and the marks a template draws. A stored value that does not fit is drawn as text, and an item's carries its JSON so text left as drawn is the stored value.
 * @param {Column} column
 * @param {unknown} value
 * @param {boolean} unfit
 * @param {Partial<FieldView>} extra what the input is named and found by: `name`, its label's `id` and `column`, and for a list item `isItem`, `aria`, `absent` and `rawItem`
 * @returns {FieldView}
 */
function fieldView(column, value, unfit, extra) {
  const kind = unfit && !isBlank(value) ? "text" : column.type;
  const stored = !isBlank(value);
  const blankOption = column.blank !== false || !stored;
  return {
    key: column.key,
    isBoolean: kind === "boolean",
    isNumber: kind === "integer" || kind === "number",
    isChoice: kind === "choice",
    isJson: kind === "json",
    step: kind === "integer" ? "1" : "any",
    checked: value === true,
    text: kind === "boolean" ? "" : cellText(column, value),
    options: kind === "choice"
      ? [
          ...(blankOption ? [{ value: "", label: "", selected: !stored }] : []),
          ...(column.choices ?? []).map((c) => ({ value: c, label: c, selected: value === c })),
        ]
      : [],
    unfit,
    ...(extra.isItem && unfit && stored ? { orig: JSON.stringify(value) } : {}),
    ...extra,
  };
}

/**
 * A list cell's view: one line per item with the fields it draws as, the header a record list has, and a blank line the add button copies.
 * @param {Column} column
 * @param {unknown[]} value
 * @returns {ListView}
 */
function listView(column, value) {
  const items = itemColumns(column);
  const plain = plainItems(column);
  /** @type {(f: ItemField) => FieldView} */
  const draw = (f) => {
    /** @type {Column} */
    const item = f.raw ? { key: "", type: "json", blank: true } : items.find((c) => c.key === f.key) ?? { key: f.key, type: "string" };
    return fieldView(item, f.value, f.raw || !fits(item, f.value), { column: column.key, isItem: true, aria: columnWords(plain || f.raw ? column : item), absent: f.absent, rawItem: f.raw });
  };
  /** @type {(fields: ItemField[]) => LineView} */
  const line = (fields) => {
    const drawn = fields.map(draw);
    return { fields: drawn, unfit: drawn.some((f) => f.unfit) };
  };
  return { header: plain ? [] : items.map((c) => columnWords(c)), lines: value.map((item) => line(itemFields(column, item))), blank: line(blankFields(column)) };
}

/**
 * What a control holds, as `cellValue` reads it: a box's state, else its text.
 * @param {Field} el
 * @returns {string | boolean}
 */
const controlValue = (el) => ("checked" in el && el.type === "checkbox" ? el.checked : el.value);

/**
 * Puts the keyboard in the first control under a node matching `selector`.
 * @param {Element | null | undefined} root
 * @param {string} selector
 */
function focusIn(root, selector) {
  const el = root?.querySelector(selector);
  if (isField(el)) el.focus();
}

/**
 * Whether a node is a form control.
 * @param {Element | null | undefined} node
 * @returns {node is Field}
 */
const isField = (node) => Boolean(node?.matches("input, select, textarea"));

/**
 * Appends a copy of a template's markup to a container.
 * @param {Element|null|undefined} template
 * @param {Element|null|undefined} rows
 * @returns {Element|null} the new element, or null where there was no template or container
 */
function appendFrom(template, rows) {
  if (!template || !rows) return null;
  const holder = template.ownerDocument.createElement("div");
  holder.innerHTML = template.innerHTML;
  const row = holder.firstElementChild;
  if (row) rows.append(row);
  return row;
}

/**
 * A column as the Columns tab draws it. A list column carries its item columns as rows of their own and a blank one for the add button; an item column has no List option.
 * @param {Column} column
 * @param {{read?: boolean, nested?: boolean}} [options] `read`: the module reads this column; `nested`: it is an item column
 * @returns {ColumnRowView}
 */
function columnRow(column, { read = false, nested = false } = {}) {
  const type = COLUMN_TYPES.includes(column.type) && !(nested && column.type === "list") ? column.type : "string";
  return {
    key: column.key ?? "",
    label: labelDraft(column),
    type,
    blank: column.blank !== false,
    choices: choicesText(column),
    isChoice: type === "choice",
    isList: type === "list",
    read,
    typeOptions: COLUMN_TYPES.filter((value) => !(nested && value === "list")).map((value) => ({ value, label: typeName(value), selected: value === type })),
    ...(nested ? {} : {
      items: itemColumns(column).map((item) => columnRow(item, { nested: true })),
      blankItem: columnRow({ key: "", label: "", type: "string", blank: true }, { nested: true }),
    }),
  };
}

/**
 * The sheet of an imported rules table: core's RollTable sheet with the table's
 * own typed columns, a Columns tab and a source line.
 */
export class AcksRuleTableSheet extends RollTableSheet {
  // The form submits on Save and never on change, so the sheet does not re-render under a Judge's typing and the
  // frame's own scroll is the backstop; the footer stays pinned because the Results, Columns and Summary sections
  // each scroll inside the window (core's own layout for Results), never the frame.
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-rule-table", "acks-extras-win--board", "acks-extras-win--tall"],
    actions: {
      addColumn: AcksRuleTableSheet.#onAddColumn,
      removeColumn: AcksRuleTableSheet.#onRemoveColumn,
      addItemColumn: AcksRuleTableSheet.#onAddItemColumn,
      addListItem: AcksRuleTableSheet.#onAddListItem,
      removeListItem: AcksRuleTableSheet.#onRemoveListItem,
      moveListItem: AcksRuleTableSheet.#onMoveListItem,
      addEntry: AcksRuleTableSheet.#onAddEntry,
      createResult: AcksRuleTableSheet.#onCreateResult,
    },
  };

  /** @override */
  static PARTS = {
    sheet: { template: `${TPL}/view.hbs`, templates: [DETAILS_PARTIAL, SOURCE_PARTIAL], scrollable: ["table[data-results] tbody"], root: true },
    header: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    results: { template: `${TPL}/results.hbs`, templates: [DETAILS_PARTIAL, CELL_INPUT_PARTIAL, LIST_LINE_PARTIAL], scrollable: ["table[data-results] tbody"] },
    columns: { template: `${TPL}/columns.hbs`, templates: [ROW_PARTIAL, LINE_PARTIAL], scrollable: [""] },
    summary: { template: `${TPL}/summary.hbs`, templates: [SOURCE_PARTIAL] },
    footer: { template: "templates/generic/form-footer.hbs" },
  };

  /** @override */
  static MODE_PARTS = {
    edit: ["header", "tabs", "results", "columns", "summary", "footer"],
    view: ["sheet", "footer"],
  };

  /** @override */
  static TABS = {
    sheet: {
      tabs: [
        { id: "results", icon: "fa-solid fa-table-rows", label: "TABLE.TABS.results" },
        { id: "columns", icon: "fa-solid fa-table-columns", label: `${RULE_TABLE_PREFIX}.tabColumns` },
        { id: "summary", icon: "fa-solid fa-memo-pad", label: "TABLE.TABS.summary" },
      ],
      initial: "results",
    },
  };

  /**
   * What the parts being drawn read: the table's columns, switches, source and the cells that do not fit.
   * @type {TableState | null}
   */
  #state = null;

  /** The Columns tab's column set and switches as the last submit read them, for `_processSubmitData`. */
  #draft = null;

  /* -------------------------------------------- */
  /*  Context                                      */
  /* -------------------------------------------- */

  /**
   * Reads everything the parts draw from the table.
   * @returns {TableState}
   */
  #readTable() {
    const table = this.document;
    const own = table.flags?.[MODULE_ID] ?? {};
    const stamp = stampOf(table);
    const parsed = stamp?.id ? parseTableId(stamp.id) : null;
    const codec = parsed ? codecFor(parsed.key) : null;
    const codecKeys = new Set((codec?.columns ?? []).map((c) => c.key));
    const columns = columnsOf(table);
    const bad = unfitRows(columns, table.results.contents);
    const unfit = new Set(bad.map(({ ordinal, key }) => `${ordinal - 1}:${key}`));
    return {
      rolled: own.rolled !== false,
      validate: own.validate === true,
      columns,
      codecColumns: codec?.columns ?? null,
      codecKeys,
      unfit,
      unfitCount: bad.reduce((sum, { count }) => sum + count, 0),
      stampLine: stamp ? { cite: String(stamp.cite ?? "").trim(), id: stamp.id ?? "", written: stamp.run ? loc("writtenBy", { module: MODULE_ID, version: stamp.run }) : loc("writtenByNoRun") } : null,
    };
  }

  /** @inheritDoc */
  async _preparePartContext(partId, context, options) {
    this.#state = this.#readTable();
    const s = this.#state;
    context = await super._preparePartContext(partId, context, options);
    context.rolled = s.rolled;
    Object.assign(context, {
      headed: this.isEditMode ? null : { name: this.document.name, img: this.document.img },
      switch: this.isEditable ? { action: "changeMode", ...(this.isEditMode ? { icon: "fa-solid fa-eye", label: "TABLE.ACTIONS.ChangeMode.View" } : { icon: "fa-solid fa-pen", label: "TABLE.ACTIONS.ChangeMode.Edit" }) } : null,
    });
    context.validate = s.validate;
    context.stampLine = s.stampLine;
    context.columns = s.columns.map((c) => ({ ...c, label: columnWords(c) }));
    if (partId === "results") Object.assign(context, { growth: await this.#growthContext() });
    if (partId === "columns") {
      context.tab = context.tabs.columns;
      context.columnRows = s.columns.map((c) => columnRow(c, { read: s.codecKeys.has(c.key) }));
      context.blankColumn = columnRow({ key: "", label: "", type: "string", blank: true });
      context.unfitCount = s.unfitCount;
    }
    if (partId === "footer" && !s.rolled) {
      // Core's render reads the Draw button whenever the footer renders, so it stays in the markup, hidden.
      context.buttons = context.buttons
        .filter((b) => b.action !== "resetResults")
        .map((b) => (b.action === "drawResult" ? { ...b, hidden: true } : b));
    }
    return context;
  }

  /**
   * A result as the sheet draws it: core's, plus its place in the order, the
   * range in words (an open end is open, never the number core stores for it),
   * the Edited marker and one cell per column of the table.
   * @param {TableResult} result
   * @param {number} i the result's place in the sorted order, which names its inputs
   */
  async _prepareResult(result, i) {
    const base = await super._prepareResult(result);
    const s = this.#state ?? this.#readTable();
    const row = rowOf(result);
    const cells = s.columns.map((column) => {
      const value = row[column.key];
      const unfit = s.unfit.has(`${i}:${column.key}`);
      const head = { key: column.key, label: columnWords(column), shown: shownText(column, value), unfit, message: unfit ? unfitLine(column, { refused: false }) : "" };
      // A stored value that is not a list is drawn as text, marked unfit, and comes back unchanged unless it is edited.
      if (column.type === "list" && (Array.isArray(value) || isBlank(value))) return { ...head, list: listView(column, Array.isArray(value) ? value : []) };
      return { ...fieldView(column, value, unfit, { name: `results.${i}.flags.${MODULE_ID}.row.${column.key}`, id: `${this.id}-r${i}-${column.key}`, column: column.key }), ...head };
    });
    return {
      ...base,
      ordinal: i + 1,
      rangeText: this.isEditMode ? "" : this.#rangeText(result),
      edited: rowEdited(result, s.codecColumns),
      cells,
    };
  }

  /** A result's range in words, open ends read as open. */
  #rangeText(result) {
    const { kind, min, max } = rangeParts(result);
    switch (kind) {
      case "single": return String(min);
      case "span": return `${min}–${max}`;
      case "atMost": return loc("open.atMost", { max });
      case "atLeast": return loc("open.atLeast", { min });
      default: return loc("open.any");
    }
  }

  /* -------------------------------------------- */
  /*  Rendering                                    */
  /* -------------------------------------------- */

  /** @inheritDoc */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const root = this.element;
    // One delegated listener per kind, for the life of the window: the parts under it are replaced on a render.
    root.addEventListener("input", (event) => this.#onInput(event));
    root.addEventListener("change", (event) => this.#onInput(event));
    // Enter in the key box adds the entry; left alone it would submit the sheet.
    root.addEventListener("keydown", (event) => {
      const el = /** @type {Element | null} */ (event.target);
      if (event.key !== "Enter" || !el?.matches("[data-grow-key]")) return;
      event.preventDefault();
      void this.#addEntry();
    });
  }

  /** @inheritDoc Core's href-less tab anchors take no focus, so each draw puts the tab bar in the keyboard's reach. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
    if (this.isEditMode) this.#refreshProblems();
  }

  /**
   * The table's column set as it stands.
   * @returns {Column[]}
   */
  #columnSet() {
    return columnsOf(this.document);
  }

  /**
   * Routes an input or change event to the cell check or the column list.
   * @param {Event} event
   */
  #onInput(event) {
    const el = /** @type {Element | null} */ (event.target);
    if (el?.nodeType !== 1) return;
    if (el.matches("[data-grow-key]")) this.#growMessage(null);
    else if (isField(el) && el.matches("[data-rt-cell]")) this.#checkCell(el);
    else if (el.closest("[data-column-list]")) {
      if (isField(el) && el.matches('[data-col="type"]')) this.#onTypeChange(el);
      this.#refreshProblems();
    }
  }

  /**
   * A Type menu changed: shows the Choices field for a choice and, on a top-level column, the items block for a list, seeding one blank-keyed item column when it holds none.
   * @param {Field} select
   */
  #onTypeChange(select) {
    select.closest("[data-column-line]")?.querySelector("[data-col-choices]")?.toggleAttribute("hidden", select.value !== "choice");
    const block = select.closest("[data-item-row]") ? null : select.closest("[data-column-row]")?.querySelector(":scope > [data-col-items]");
    if (!block) return;
    block.toggleAttribute("hidden", select.value !== "list");
    const rows = block.querySelector("[data-item-rows]");
    if (select.value === "list" && rows && !rows.querySelector("[data-item-row]")) appendFrom(block.querySelector("[data-item-template]"), rows);
  }

  /**
   * Marks a list item whose typed value does not fit its item column: the input, its line, and the one line under the list that says so.
   * @param {Field} el an item's input
   */
  #checkItem(el) {
    const list = el.closest("[data-rt-list]");
    const column = this.#columnSet().find((c) => c.key === el.dataset["column"]);
    const msg = list?.querySelector("[data-rt-msg]");
    if (!list || !column || !msg) return;
    const item = el.hasAttribute("data-raw-item") ? { type: "json" } : itemColumns(column).find((c) => c.key === el.dataset["item"]);
    if (item && !cellFits(item, controlValue(el))) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
    const line = el.closest("[data-rt-line]");
    if (line) line.classList.toggle("is-unfit", Boolean(line.querySelector('[aria-invalid="true"]')));
    const any = Boolean(list.querySelector("[data-rt-line].is-unfit"));
    msg.textContent = any ? unfitLine(column, { refused: this.#state?.validate === true }) : "";
    msg.toggleAttribute("hidden", !any);
  }

  /**
   * Marks a cell whose typed value does not fit its column, with one line, and clears the mark when it does.
   * @param {Field} el
   */
  #checkCell(el) {
    if (el.dataset["item"] !== undefined) {
      this.#checkItem(el);
      return;
    }
    const column = this.#columnSet().find((c) => c.key === el.dataset["column"]);
    const wrap = el.closest("[data-rt-cell-wrap]");
    const msg = wrap?.querySelector("[data-rt-msg]");
    if (!column || !wrap || !msg) return;
    const raw = controlValue(el);
    const validate = this.#state?.validate === true;
    // An unticked box over a value that was never set is the blank it started as, not a typed "no".
    const typedBlank = column.type === "boolean" && raw === false && isBlank(rowOf(this.document.results.get(el.closest("[data-result-id]")?.getAttribute("data-result-id")))[column.key]);
    let line = "";
    if (!typedBlank && !cellFits(column, raw)) line = unfitLine(column, { refused: validate });
    msg.textContent = line;
    msg.toggleAttribute("hidden", !line);
    wrap.classList.toggle("is-unfit", Boolean(line));
    if (line) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
  }

  /**
   * The column drafts the Columns tab holds, in list order; a list column's carry its item columns' drafts as `items`.
   * @param {ParentNode | null | undefined} root
   * @returns {Draft[]}
   */
  #readDrafts(root) {
    /** @type {(line: Element | null, name: string) => string | undefined} */
    const valueOf = (line, name) => {
      const el = line?.querySelector(`[data-col="${name}"]`);
      return isField(el) ? el.value : undefined;
    };
    /** @type {(line: Element | null) => Draft} */
    const read = (line) => {
      const box = line?.querySelector('[data-col="blank"]');
      return { key: valueOf(line, "key"), label: valueOf(line, "label"), type: valueOf(line, "type"), choices: valueOf(line, "choices"), blank: isField(box) && "checked" in box && box.checked };
    };
    return [...(root?.querySelectorAll("[data-column-list] [data-column-row]") ?? [])].map((row) => {
      const draft = read(row.querySelector(":scope > [data-column-line]"));
      if (draft.type !== "list") return draft;
      return { ...draft, items: [...row.querySelectorAll(":scope > [data-col-items] [data-item-row] > [data-column-line]")].map(read) };
    });
  }

  /**
   * Names every problem the column list has, under the list; hides the line when there is none.
   * @param {ParentNode | null | undefined} [root]
   * @returns {string[]}
   */
  #refreshProblems(root = this.element) {
    const line = root?.querySelector("[data-column-problems]");
    if (!line) return [];
    const problems = [...new Set(columnProblems(columnsFromDrafts(this.#readDrafts(root), this.#columnSet())))];
    line.textContent = problems.map((p) => loc(`problem.${p}`)).join(" ");
    line.toggleAttribute("hidden", !problems.length);
    return problems;
  }

  /* -------------------------------------------- */
  /*  Columns tab actions                          */
  /* -------------------------------------------- */

  /**
   * Adds a blank column row to the list, in the form only: the column set is
   * written when the sheet is saved.
   * @this {AcksRuleTableSheet}
   * @param {Event} _event
   * @param {HTMLElement} button
   */
  static #onAddColumn(_event, button) {
    const tab = button.closest("[data-tab]") ?? this.element;
    focusIn(appendFrom(tab.querySelector("[data-column-template]"), tab.querySelector("[data-column-rows]")), '[data-col="key"]');
    this.#refreshProblems();
  }

  /**
   * Takes a column row or an item column row out of the list, in the form only; its values leave the
   * rows when the sheet is saved.
   * @this {AcksRuleTableSheet}
   * @param {Event} _event
   * @param {HTMLElement} button
   */
  static #onRemoveColumn(_event, button) {
    button.closest("[data-item-row], [data-column-row]")?.remove();
    this.#refreshProblems();
  }

  /**
   * Adds a blank item column row under a list column, in the form only.
   * @this {AcksRuleTableSheet}
   * @param {Event} _event
   * @param {HTMLElement} button
   */
  static #onAddItemColumn(_event, button) {
    const block = button.closest("[data-col-items]");
    focusIn(appendFrom(block?.querySelector("[data-item-template]"), block?.querySelector("[data-item-rows]")), '[data-col="key"]');
    this.#refreshProblems();
  }

  /* -------------------------------------------- */
  /*  Results tab list actions                     */
  /* -------------------------------------------- */

  /**
   * Adds an empty line at the foot of a list cell, in the form only: the cell is written when the sheet is saved.
   * @param {Event} _event
   * @param {HTMLElement} button
   */
  static #onAddListItem(_event, button) {
    const list = button.closest("[data-rt-list]");
    focusIn(appendFrom(list?.querySelector("[data-rt-line-template]"), list?.querySelector("[data-rt-lines]")), "[data-rt-cell]");
  }

  /**
   * Takes a line out of a list cell, in the form only.
   * @param {Event} _event
   * @param {HTMLElement} button
   */
  static #onRemoveListItem(_event, button) {
    const list = button.closest("[data-rt-list]");
    button.closest("[data-rt-line]")?.remove();
    if (list && !list.querySelector("[data-rt-line].is-unfit")) list.querySelector("[data-rt-msg]")?.setAttribute("hidden", "");
  }

  /**
   * Moves a line of a list cell one place up or down (the button's `data-by`), in the form only. A move off either end changes nothing.
   * @param {Event} _event
   * @param {HTMLElement} button
   */
  static #onMoveListItem(_event, button) {
    const line = button.closest("[data-rt-line]");
    const box = button.closest("[data-rt-lines]");
    if (!line || !box) return;
    const lines = [...box.children];
    const order = moveOrder(lines.length, lines.indexOf(line), Number(button.dataset["by"]));
    box.append(...order.map((at) => lines[at]));
    button.focus();
  }

  /* -------------------------------------------- */
  /*  Adding an entry                              */
  /* -------------------------------------------- */

  /**
   * What this document can gain, or null: only the rules compendium's own copy of a table whose codec grows it.
   * @returns {{docId: string, tableId: string, sub: string | null, codec: import("../../lib/table-codecs.mjs").TableCodec, keyed: boolean, keys: string[]} | null}
   */
  #growth() {
    const table = this.document;
    const id = stampOf(table)?.id;
    const parsed = id ? parseTableId(id) : null;
    const pack = rulesPack();
    if (!parsed || table.pack !== (pack?.collection ?? "") || table.id !== tableDocId(id)) return null;
    const codec = codecFor(parsed.key);
    const grows = codec?.grow ? codec.grows?.(parsed.subKey) : null;
    if (!codec || !grows) return null;
    return { docId: parsed.docId, tableId: parsed.tableId, sub: parsed.subKey, codec, keyed: grows.keyed, keys: grows.keys ?? [] };
  }

  /**
   * What the strip under the rows draws: the known keys the table does not hold yet.
   * @returns {Promise<{keyed: boolean, keys: string[]} | null>}
   */
  async #growthContext() {
    const growth = this.#growth();
    if (!growth) return null;
    const { docId, tableId, sub, codec, keyed, keys } = growth;
    const current = keys.length ? await readTable(docId, tableId) : null;
    return { keyed, keys: keys.filter((key) => codec.grow?.(current, key, sub) !== null) };
  }

  /**
   * Shows one line beside the key box, or hides it.
   * @param {"empty" | "taken" | "full" | null} key
   */
  #growMessage(key) {
    const line = this.element.querySelector("[data-grow-msg]");
    if (!line) return;
    line.textContent = key ? loc(`grow.${key}`) : "";
    line.toggleAttribute("hidden", !key);
  }

  /** Saves what is typed, adds one blank entry and puts the keyboard in its first field. A refused key writes nothing. */
  async #addEntry() {
    const growth = this.#growth();
    if (!growth) return;
    const { docId, tableId, sub, codec, keyed } = growth;
    const field = this.element.querySelector("[data-grow-key]");
    const key = isField(field) ? field.value.trim() : "";
    if (keyed && !key) {
      this.#growMessage("empty");
      if (isField(field)) field.focus();
      return;
    }
    if (!mayWriteTables()) {
      notifyFault("error", game.i18n.format("ACKS-LOCATION.tables.packLocked", { doc: docId }));
      return;
    }
    try {
      if (codec.grow?.(await readTable(docId, tableId), key, sub) === null) {
        this.#growMessage(keyed ? "taken" : "full");
        return;
      }
      await this.submit();
      if (this.#refreshProblems().length) return;
      const had = new Set(this.document.results.contents.map((r) => r.id));
      const before = new Set((await membersOf(rulesPack(), `${docId}.${tableId}`)).map((m) => m.doc.id));
      if (!(await addEntry(docId, tableId, { key, sub }))) return;
      await this.render();
      // New sub-tables no row links can only be reached by opening them, the first on top.
      const members = await membersOf(rulesPack(), `${docId}.${tableId}`);
      const linked = new Set(members.flatMap((m) => m.doc.results.contents.map((r) => r.documentUuid)));
      const unlinked = members.filter((m) => m.subKey !== null && !before.has(m.doc.id) && !linked.has(m.doc.uuid));
      for (const member of unlinked.toReversed()) await openTableSheet(member.doc);
      if (unlinked.length) return;
      const added = [...this.element.querySelectorAll("tr[data-result-id]")].find((row) => !had.has(row.getAttribute("data-result-id")));
      focusIn(added, "input:not([type=hidden]), select, textarea");
    } catch (error) {
      console.error(`${MODULE_ID} | adding an entry to ${docId}.${tableId} failed`, error);
      notifyFault("error", game.i18n.format("ACKS-LOCATION.tables.writeFailed", { table: `${docId}.${tableId}`, reason: error instanceof Error ? error.message : String(error) }));
    }
  }

  /**
   * The strip's button.
   * @this {AcksRuleTableSheet}
   */
  static async #onAddEntry() {
    await this.#addEntry();
  }

  /**
   * Core's add button: the same entry where the table can grow, core's own row where it cannot.
   * @this {AcksRuleTableSheet}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #onCreateResult(event, target) {
    if (this.#growth()) await this.#addEntry();
    else await coreCreateResult.call(this, event, target);
  }

  /* -------------------------------------------- */
  /*  Submit                                       */
  /* -------------------------------------------- */

  /**
   * The list cells of one result the Judge changed, as `[key, value]`: each list is read from its lines in the order they stand in, since a line's inputs are unnamed and a reorder leaves any index stale. An empty list is written as blank; a list left as stored is not written.
   * @param {ParentNode | null | undefined} form
   * @param {string} id the result's id
   * @param {Column[]} lists the table's list columns
   * @param {Record<string, unknown>} stored the result's stored row
   * @returns {[string, unknown][]}
   */
  #listChanges(form, id, lists, stored) {
    if (!lists.length) return [];
    const result = [...(form?.querySelectorAll("[data-result-id]") ?? [])].find((el) => el.getAttribute("data-result-id") === id);
    return lists.flatMap((column) => {
      const box = [...(result?.querySelectorAll("[data-rt-list]") ?? [])].find((el) => el.getAttribute("data-column") === column.key);
      if (!box) return [];
      const lines = [...box.querySelectorAll("[data-rt-lines] > [data-rt-line]")].map((line) => [...line.querySelectorAll("[data-rt-cell]")].filter(isField).map(readField));
      const value = listValue(column, lines);
      const next = value.length ? value : null;
      return sameCell(next, stored[column.key]) ? [] : [/** @type {[string, unknown]} */ ([column.key, next])];
    });
  }

  /**
   * The form's data with the typed cells read as the values they stand for and
   * only the cells that changed left in; the Columns tab's drafts and switches
   * are read aside for `_processSubmitData`.
   * @inheritDoc
   */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const columns = columnsOf(this.document);
    const byKey = new Map(columns.map((c) => [c.key, c]));
    const sorted = this.document.results.contents;
    const lists = columns.filter((c) => c.type === "list");
    const replace = [];
    (Array.isArray(data.results) ? data.results : Object.values(data.results ?? {})).forEach((entry, i) => {
      if (!entry) return;
      const stored = rowOf(this.document.results.get(entry._id) ?? sorted[i]);
      const row = entry.flags?.[MODULE_ID]?.row ?? {};
      for (const key of Object.keys(row)) {
        const column = byKey.get(key);
        if (!column) {
          delete row[key];
          continue;
        }
        const value = cellValue(column, row[key]);
        const unset = isBlank(stored[key]) && (isBlank(value) || (column.type === "boolean" && value === false));
        // A stored value that does not fit was drawn as its text: the text coming back as it went out is no change.
        const asDrawn = typeof row[key] === "string" && row[key] === cellText(column, stored[key]);
        if (unset || asDrawn || sameCell(value, stored[key])) {
          delete row[key];
          continue;
        }
        row[key] = value;
        if (column.type === "json" && value && typeof value === "object" && !Array.isArray(value)) replace.push([entry, key]);
      }
      for (const [key, value] of this.#listChanges(form, entry._id, lists, stored)) {
        entry.flags ??= {};
        entry.flags[MODULE_ID] ??= {};
        entry.flags[MODULE_ID].row ??= {};
        entry.flags[MODULE_ID].row[key] = value;
      }
      const own = entry.flags?.[MODULE_ID];
      if (own?.row && !Object.keys(own.row).length) delete own.row;
      if (own && !Object.keys(own).length) delete entry.flags[MODULE_ID];
      if (entry.flags && !Object.keys(entry.flags).length) delete entry.flags;
    });

    const switches = {};
    for (const name of ["rolled", "validate"]) {
      const box = form?.querySelector?.(`[data-switch="${name}"]`);
      if (box) switches[name] = Boolean(box.checked);
    }
    const hasColumns = Boolean(form?.querySelector?.("[data-column-list]"));
    const drafted = hasColumns ? columnsFromDrafts(this.#readDrafts(form), columns) : null;
    this.#draft = { columns: drafted, switches, replace, problems: drafted ? [...new Set(columnProblems(drafted))] : [] };
    return data;
  }

  /**
   * Writes the Columns tab first (the column set, then the switches, each its
   * own helper), so the cells that follow are checked against the set they were
   * saved with, then the rest of the form. A column set `columnProblems`
   * names stops this save and is shown on the tab.
   * @inheritDoc
   */
  async _processSubmitData(event, form, submitData, options = {}) {
    const draft = this.#draft;
    this.#draft = null;
    const table = this.document;
    if (draft?.problems.length) {
      this.#refreshProblems(form);
      await this.changeTab("columns", "sheet");
      return {};
    }
    let columns = columnsOf(table);
    if (draft?.columns && !sameColumns(draft.columns, columns)) {
      await setColumns(table, draft.columns);
      columns = draft.columns;
    }
    const own = table.flags?.[MODULE_ID] ?? {};
    const change = {};
    if (draft?.switches.rolled !== undefined && draft.switches.rolled !== (own.rolled !== false)) change.rolled = draft.switches.rolled;
    if (draft?.switches.validate !== undefined && draft.switches.validate !== (own.validate === true)) change.validate = draft.switches.validate;
    if (Object.keys(change).length) await setTableSwitches(table, change);
    // A formula the switch wrote stays: the Summary tab's blank formula field is a placeholder, not a request to clear it.
    if (!String(submitData.formula ?? "").trim() && (change.rolled === false || String(table.formula ?? "").trim())) delete submitData.formula;

    // A removed column's values left every row with `setColumns`; the form still holds them, and writing them back would undo that.
    const keep = new Set(columns.map((c) => c.key));
    for (const entry of Array.isArray(submitData.results) ? submitData.results : []) {
      const row = entry?.flags?.[MODULE_ID]?.row;
      if (row) for (const key of Object.keys(row)) if (!keep.has(key)) delete row[key];
    }
    // An object-valued cell replaces the stored object whole (an update merges objects, so a key the Judge cut would stay).
    for (const [entry, key] of draft?.replace ?? []) {
      const row = entry?.flags?.[MODULE_ID]?.row;
      if (row && key in row && fits(columns.find((c) => c.key === key) ?? {}, row[key])) row[key] = foundry.data.operators.ForcedReplacement.create(row[key]);
    }
    return super._processSubmitData(event, form, submitData, options);
  }
}

/**
 * Opens a table's sheet in edit mode.
 * @param {Pick<import("../table-source.mjs").PackTable, "sheet">} table a RollTable document
 */
export async function openTableSheet(table) {
  table.sheet.mode = "edit";
  await table.sheet.render({ force: true });
}

/** Registers the sheet for RollTables, not the default: core's own stays one click away in the sheet configuration. Call once at `init`. */
export function registerRuleTableSheet() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(RollTable, MODULE_ID, AcksRuleTableSheet, {
    makeDefault: false,
    label: `${RULE_TABLE_PREFIX}.sheet`,
  });
}
