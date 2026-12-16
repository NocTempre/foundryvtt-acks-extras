/* global game, foundry, RollTable */
/**
 * AcksRuleTableSheet: the sheet a Judge views and edits an imported rules table
 * in. It extends core's RollTable sheet and keeps everything core's does (the
 * Results and Summary tabs, Normalize, the result sheet, drawing) and adds:
 *
 *  - a source line on a stamped table (cite, stamp id, the version that wrote it);
 *  - the table's own typed columns: a value in view, an input per column under
 *    each result in edit mode, and an Edited marker on a row changed since the
 *    import wrote it;
 *  - a Columns tab (edit mode) with the Rolled and Check values switches and the
 *    column list. The column set and the switches are written through
 *    `setColumns` and `setTableSwitches`, never as a raw flags write, and never
 *    refused: a column set that cannot be stored (`columnProblems`) stops that
 *    one save and is named on the tab;
 *  - "Not rolled" where the formula stands, with no Draw and no Reset, for a
 *    table whose `rolled` switch is off.
 *
 * A cell's value is checked against its column as it is typed and marked where
 * it does not fit; the refusal itself, and the warning that follows turning
 * Check values on, are `table-validate.mjs`'s and are not posted here.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { stampOf } from "../../lib/source-stamp.mjs";
import { codecFor, columnProblems, columnsOf, fits, parseTableId, rowOf, unfitRows, COLUMN_TYPES } from "../../lib/table-codecs.mjs";
import { keyboardTabs } from "../../lib/tab-keys.mjs";
import { setColumns, setTableSwitches } from "../table-columns.mjs";
import {
  cellFits, cellText, cellValue, choicesText, columnWords, columnsFromDrafts, labelDraft, rangeParts, rowEdited, sameCell, sameColumns,
} from "../rule-table-cells.mjs";

const { RollTableSheet } = foundry.applications.sheets;

const TPL = `modules/${MODULE_ID}/templates/location/rule-table`;
const CORE_TPL = "templates/sheets/roll-table";
const SOURCE_PARTIAL = `${TPL}/source.hbs`;
const DETAILS_PARTIAL = `${CORE_TPL}/result-details.hbs`;
const ROW_PARTIAL = `${TPL}/column-row.hbs`;
const RULE_TABLE_PREFIX = `${LANG_PREFIX}.ruleTable`;

const loc = (key, data) => (data ? game.i18n.format(`${RULE_TABLE_PREFIX}.${key}`, data) : game.i18n.localize(`${RULE_TABLE_PREFIX}.${key}`));
const isBlank = (value) => value === undefined || value === null || value === "";

/** The type's name in the module's words. */
const typeName = (type) => loc(`type.${type}`);

/** The one line that says a cell does not fit, by what happens to the value next. */
const unfitLine = (column, { refused }) => loc(refused ? "cell.refused" : "cell.unfit", { column: columnWords(column), type: typeName(column.type) });

/** A column as the Columns tab draws it. */
function columnRow(column, { read = false } = {}) {
  const type = COLUMN_TYPES.includes(column.type) ? column.type : "string";
  return {
    key: column.key ?? "",
    label: labelDraft(column),
    type,
    blank: column.blank !== false,
    choices: choicesText(column),
    isChoice: type === "choice",
    read,
    typeOptions: COLUMN_TYPES.map((value) => ({ value, label: typeName(value), selected: value === type })),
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
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-rule-table"],
    position: { width: 760, height: 720 },
    actions: {
      addColumn: AcksRuleTableSheet.#onAddColumn,
      removeColumn: AcksRuleTableSheet.#onRemoveColumn,
    },
  };

  /** @override */
  static PARTS = {
    sheet: { template: `${TPL}/view.hbs`, templates: [DETAILS_PARTIAL, SOURCE_PARTIAL], scrollable: ["table[data-results] tbody"], root: true },
    header: { template: `${CORE_TPL}/edit/header.hbs` },
    source: { template: SOURCE_PARTIAL },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    results: { template: `${TPL}/results.hbs`, templates: [DETAILS_PARTIAL], scrollable: ["table[data-results] tbody"] },
    columns: { template: `${TPL}/columns.hbs`, templates: [ROW_PARTIAL], scrollable: [""] },
    summary: { template: `${TPL}/summary.hbs` },
    footer: { template: "templates/generic/form-footer.hbs" },
  };

  /** @override */
  static MODE_PARTS = {
    edit: ["header", "source", "tabs", "results", "columns", "summary", "footer"],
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

  /** What the parts being drawn read: the table's columns, switches, source and the cells that do not fit. */
  #state = null;

  /** The Columns tab's column set and switches as the last submit read them, for `_processSubmitData`. */
  #draft = null;

  /* -------------------------------------------- */
  /*  Context                                      */
  /* -------------------------------------------- */

  /** Reads everything the parts draw from the table. */
  #readTable() {
    const table = this.document;
    const own = table.flags?.[MODULE_ID] ?? {};
    const stamp = stampOf(table);
    const parsed = stamp?.id ? parseTableId(stamp.id) : null;
    const codec = parsed ? codecFor(parsed.key) : null;
    const codecKeys = new Set((codec?.columns ?? []).map((c) => c.key));
    const columns = columnsOf(table);
    const unfit = new Set(unfitRows(columns, table.results.contents).map(({ ordinal, key }) => `${ordinal - 1}:${key}`));
    return {
      rolled: own.rolled !== false,
      validate: own.validate === true,
      columns,
      codecColumns: codec?.columns ?? null,
      codecKeys,
      unfit,
      unfitCount: unfit.size,
      stampLine: stamp ? { cite: String(stamp.cite ?? "").trim(), id: stamp.id ?? "", written: stamp.run ? loc("writtenBy", { module: MODULE_ID, version: stamp.run }) : loc("writtenByNoRun") } : null,
    };
  }

  /** @inheritDoc */
  async _preparePartContext(partId, context, options) {
    this.#state = this.#readTable();
    const s = this.#state;
    context = await super._preparePartContext(partId, context, options);
    context.rolled = s.rolled;
    context.validate = s.validate;
    context.stampLine = s.stampLine;
    context.columns = s.columns.map((c) => ({ ...c, label: columnWords(c) }));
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
      const kind = unfit && !isBlank(value) ? "text" : column.type;
      const stored = !isBlank(value);
      const blankOption = column.blank !== false || !stored;
      return {
        key: column.key,
        label: columnWords(column),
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
        shown: this.#shown(column, value),
        unfit,
        message: unfit ? unfitLine(column, { refused: false }) : "",
      };
    });
    return {
      ...base,
      ordinal: i + 1,
      rangeText: this.isEditMode ? "" : this.#rangeText(result),
      edited: rowEdited(result, s.codecColumns),
      cells,
    };
  }

  /** A value as a view cell reads it. */
  #shown(column, value) {
    if (isBlank(value)) return "—";
    if (typeof value === "boolean") return loc(value ? "yes" : "no");
    return cellText(column, value);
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
  }

  /** @inheritDoc Core's href-less tab anchors take no focus, so each draw puts the tab bar in the keyboard's reach. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
    if (this.isEditMode) this.#refreshProblems();
  }

  /** Routes an input or change event to the cell check or the column list. */
  #onInput(event) {
    const el = event.target;
    if (el?.nodeType !== 1) return;
    if (el.matches("[data-rt-cell]")) this.#checkCell(el);
    else if (el.closest("[data-column-list]")) {
      if (el.matches('[data-col="type"]')) el.closest("[data-column-row]")?.querySelector("[data-col-choices]")?.toggleAttribute("hidden", el.value !== "choice");
      this.#refreshProblems();
    }
  }

  /** Marks a cell whose typed value does not fit its column, with one line, and clears the mark when it does. */
  #checkCell(el) {
    const column = columnsOf(this.document).find((c) => c.key === el.dataset.column);
    const wrap = el.closest("[data-rt-cell-wrap]");
    const msg = wrap?.querySelector("[data-rt-msg]");
    if (!column || !wrap || !msg) return;
    const raw = el.type === "checkbox" ? el.checked : el.value;
    const validate = this.document.flags?.[MODULE_ID]?.validate === true;
    // An unticked box over a value that was never set is the blank it started as, not a typed "no".
    const typedBlank = column.type === "boolean" && raw === false && isBlank(rowOf(this.document.results.get(el.closest("[data-result-id]")?.dataset.resultId))[column.key]);
    let line = "";
    if (!typedBlank && !cellFits(column, raw)) line = unfitLine(column, { refused: validate });
    msg.textContent = line;
    msg.toggleAttribute("hidden", !line);
    wrap.classList.toggle("is-unfit", Boolean(line));
    if (line) el.setAttribute("aria-invalid", "true");
    else el.removeAttribute("aria-invalid");
  }

  /** The column drafts the Columns tab holds, as `{key, label, type, choices, blank}` in list order. */
  #readDrafts(root) {
    return [...(root?.querySelectorAll?.("[data-column-list] [data-column-row]") ?? [])].map((row) => {
      const field = (name) => row.querySelector(`[data-col="${name}"]`);
      return { key: field("key")?.value, label: field("label")?.value, type: field("type")?.value, choices: field("choices")?.value, blank: Boolean(field("blank")?.checked) };
    });
  }

  /** Names every problem the column list has, under the list; hides the line when there is none. */
  #refreshProblems(root = this.element) {
    const line = root?.querySelector?.("[data-column-problems]");
    if (!line) return [];
    const problems = [...new Set(columnProblems(columnsFromDrafts(this.#readDrafts(root), columnsOf(this.document))))];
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
   */
  static #onAddColumn(_event, button) {
    const tab = button.closest("[data-tab]") ?? this.element;
    const template = tab.querySelector("[data-column-template]");
    const rows = tab.querySelector("[data-column-rows]");
    if (!template || !rows) return;
    const holder = template.ownerDocument.createElement("div");
    holder.innerHTML = template.innerHTML;
    const row = holder.firstElementChild;
    if (!row) return;
    rows.append(row);
    row.querySelector('[data-col="key"]')?.focus();
    this.#refreshProblems();
  }

  /**
   * Takes a column row out of the list, in the form only; its values leave the
   * rows when the sheet is saved.
   * @this {AcksRuleTableSheet}
   */
  static #onRemoveColumn(_event, button) {
    button.closest("[data-column-row]")?.remove();
    this.#refreshProblems();
  }

  /* -------------------------------------------- */
  /*  Submit                                       */
  /* -------------------------------------------- */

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
    const replace = [];
    (Array.isArray(data.results) ? data.results : Object.values(data.results ?? {})).forEach((entry, i) => {
      const own = entry?.flags?.[MODULE_ID];
      const row = own?.row;
      if (!row) return;
      const stored = rowOf(this.document.results.get(entry._id) ?? sorted[i]);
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
      if (!Object.keys(row).length) delete own.row;
      if (!Object.keys(own).length) delete entry.flags[MODULE_ID];
      if (!Object.keys(entry.flags).length) delete entry.flags;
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

/** Registers the sheet for RollTables, not the default: core's own stays one click away in the sheet configuration. Call once at `init`. */
export function registerRuleTableSheet() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(RollTable, MODULE_ID, AcksRuleTableSheet, {
    makeDefault: false,
    label: `${RULE_TABLE_PREFIX}.sheet`,
  });
}
