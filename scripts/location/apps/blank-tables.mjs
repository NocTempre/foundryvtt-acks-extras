// @ts-check
/* global game, foundry */
/**
 * The "Missing Rules Tables" window: every table the module reads that no layer
 * of the registry has, grouped by rules document, each with a button that
 * writes it blank into the rules compendium and opens it for editing. The list
 * redraws when a table is written by any route.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { codecDocId, codecIds, codecTableId, isRawTable } from "../../lib/table-codecs.mjs";
import { onTablesWritten, present } from "../../lib/tables.mjs";
import { rulesPack } from "../../lib/library.mjs";
import { openSingleton } from "../../lib/open-window.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { mayWriteTables, setTable } from "../table-import.mjs";
import { membersOf } from "../table-source.mjs";
import { tableLabel } from "../table-list.mjs";
import { openTableSheet } from "./rule-table-sheet.mjs";

/** @typedef {{docId: string, tableId: string}} TableName */
/** @typedef {{tableId: string, label: string}} ListedTable */
/** @typedef {{docId: string, label: string, open: boolean, countTip: string, rows: (ListedTable & {createLabel: string})[]}} Group */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */
/** @typedef {NonNullable<ConstructorParameters<typeof foundry.applications.api.ApplicationV2>[0]> & {filter?: string | undefined, docs?: string[] | undefined}} MissingOptions */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const loc = makeLoc(LANG_PREFIX);

/**
 * Every table with a stored form that no layer has.
 * @returns {TableName[]}
 */
const missingTables = () => codecIds()
  .map((key) => ({ docId: codecDocId(key), tableId: codecTableId(key) }))
  .filter(({ docId, tableId }) => !isRawTable(docId, tableId) && !present(docId, tableId));

/**
 * @param {{label: string}} a
 * @param {{label: string}} b
 */
const byLabel = (a, b) => a.label.localeCompare(b.label);

/**
 * The window's groups: one per rules document, documents and tables in label order.
 * @param {TableName[]} rows
 * @param {Set<string>} open the document ids shown expanded
 * @returns {Group[]}
 */
function groupsOf(rows, open) {
  /** @type {Map<string, ListedTable[]>} */
  const byDoc = new Map();
  for (const { docId, tableId } of rows) {
    if (!byDoc.has(docId)) byDoc.set(docId, []);
    byDoc.get(docId)?.push({ tableId, label: tableLabel(tableId) });
  }
  return [...byDoc]
    .map(([docId, tables]) => ({
      docId,
      label: tableLabel(docId),
      open: open.has(docId),
      countTip: loc("missing.countTip", { count: tables.length }),
      rows: tables.toSorted(byLabel).map((row) => ({ ...row, createLabel: loc("missing.createLabel", { table: row.label }) })),
    }))
    .toSorted(byLabel);
}

/**
 * The document id of the group an element stands in.
 * @param {Element} element
 */
const docOf = (element) => /** @type {HTMLElement | null} */ (element.closest("[data-doc]"))?.dataset["doc"] ?? "";

/** The window, one per seat; `filter` fills its search box and `docs` names the documents it opens expanded. */
export class MissingTables extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: "acks-extras-missing-tables",
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-extras-missing-tables", "acks-extras-win--form", "acks-extras-win--tall"],
    window: { title: `${LANG_PREFIX}.missing.title`, resizable: true, icon: "fa-solid fa-table-list" },
    actions: { createTable: MissingTables.#onCreate },
  };

  /** @override */
  static PARTS = {
    list: { template: `modules/${MODULE_ID}/templates/location/blank-tables.hbs`, scrollable: [""] },
  };

  /** What the search box holds. */
  #filter = "";

  /** @type {Set<string>} The documents the reader expanded. */
  #open = new Set();

  /** @type {(() => void) | null} Ends the subscription to table writes. */
  #unsubscribe = null;

  /** @param {MissingOptions} [options] */
  constructor(options = {}) {
    super(options);
    this.#filter = options.filter ?? "";
    this.#open = new Set(options.docs);
  }

  /**
   * Puts `filter` in the search box and expands `docs`.
   * @param {string} filter
   * @param {string[]} [docs]
   */
  find(filter, docs = []) {
    this.#filter = filter;
    for (const docId of docs) this.#open.add(docId);
    void this.render();
  }

  /**
   * @override
   * @param {RenderOptions} options
   * @returns {Promise<RenderContext & {filter: string, groups: Group[]}>}
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return { ...context, filter: this.#filter, groups: groupsOf(missingTables(), this.#open) };
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.#unsubscribe = onTablesWritten(() => {
      void this.render();
    });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#applyFilter();
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    const field = /** @type {HTMLInputElement | null} */ (element.querySelector("[data-find]"));
    field?.addEventListener("input", () => {
      this.#filter = field.value;
      this.#applyFilter();
    });
    for (const summary of element.querySelectorAll("details[data-doc] > summary")) {
      summary.addEventListener("click", () => {
        this.#remember(/** @type {HTMLDetailsElement} */ (summary.parentElement));
      });
    }
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    this.#unsubscribe?.();
    void super._onClose(options);
  }

  /**
   * Keeps the reader's choice for a group whose summary is about to toggle it.
   * @param {HTMLDetailsElement} group
   */
  #remember(group) {
    if (group.open) this.#open.delete(docOf(group));
    else this.#open.add(docOf(group));
  }

  /** Hides the rows whose name does not hold the search text, and expands the documents that still show one. */
  #applyFilter() {
    const wanted = this.#filter.trim().toLocaleLowerCase();
    let shown = 0;
    for (const element of this.element.querySelectorAll("details[data-doc]")) {
      const group = /** @type {HTMLDetailsElement} */ (element);
      const hits = showMatches(group, wanted);
      group.hidden = !hits;
      group.open = wanted ? hits > 0 : this.#open.has(docOf(group));
      shown += hits;
    }
    const none = /** @type {HTMLElement | null} */ (this.element.querySelector("[data-no-match]"));
    if (none) none.hidden = shown > 0;
  }

  /**
   * @this {MissingTables}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onCreate(_event, target) {
    const button = /** @type {HTMLButtonElement} */ (target);
    const tableId = /** @type {HTMLElement | null} */ (button.closest("[data-table]"))?.dataset["table"] ?? "";
    button.disabled = true;
    try {
      await createBlankTable(docOf(button), tableId);
    } finally {
      button.disabled = false;
      await this.render();
    }
  }
}

/**
 * Hides the rows of a group whose name does not hold the search text.
 * @param {Element} group
 * @param {string} wanted
 * @returns {number} how many rows stay shown
 */
function showMatches(group, wanted) {
  let hits = 0;
  for (const element of group.querySelectorAll("tr[data-table]")) {
    const row = /** @type {HTMLElement} */ (element);
    row.hidden = !String(row.querySelector("th")?.textContent).toLocaleLowerCase().includes(wanted);
    if (!row.hidden) hits++;
  }
  return hits;
}

/**
 * Writes one missing table blank and opens its sheet in edit mode. A table something already has is left as it stands.
 * @param {string} docId
 * @param {string} tableId
 */
async function createBlankTable(docId, tableId) {
  if (present(docId, tableId)) return;
  if (!mayWriteTables()) {
    notifyGuidance("warn", game.i18n.localize("ACKS-LOCATION.tables.needsPack"));
    return;
  }
  const key = `${docId}.${tableId}`;
  try {
    await setTable(docId, tableId, null);
    const pack = rulesPack();
    const main = pack ? (await membersOf(pack, key)).find((m) => m.subKey === null) : undefined;
    if (main) await openTableSheet(main.doc);
  } catch (error) {
    console.error(`${MODULE_ID} | creating ${key} failed`, error);
    notifyFault("error", game.i18n.format("ACKS-LOCATION.tables.writeFailed", { table: key, reason: error instanceof Error ? error.message : String(error) }));
  }
}

/**
 * Opens the window, or raises the open one.
 * @param {string} [filter] text for its search box
 * @param {string[]} [docs] the documents to show expanded
 */
export function openMissingTables(filter, docs) {
  return openSingleton(MissingTables, { filter, docs }, (open) => {
    if (filter !== undefined || docs) open.find(filter ?? "", docs);
  });
}
