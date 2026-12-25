// @ts-check
/* global Hooks, CONFIG */
/**
 * The sheet of a ledger's journal page: the table it is read in, and the same
 * table with the fields a Judge may write. Registers the page and moves what waited.
 */
import { MODULE_ID } from "./constants.mjs";
import { ledgerModel } from "./ledger-data.mjs";
import { LEDGER_TYPE, forgetLedgers, ledgerColumns, settleLedgers } from "./ledger.mjs";

/**
 * @typedef {import("./ledger-logic.mjs").LedgerRow} LedgerRow
 * @typedef {{kind: string, start: number, rows: LedgerRow[]}} PageSystem
 * @typedef {new (...args: unknown[]) => {isView: boolean, document: {system: PageSystem}, element: HTMLElement, _prepareContext(options: object): Promise<object>, _prepareSubmitData(...args: unknown[]): Record<string, unknown>}} SheetClass what the page reads of its base
 */

/** The page's sheet. */
function ledgerSheet() {
  /** @type {unknown} */
  const core = foundry.applications.sheets.journal.JournalEntryPageHandlebarsSheet;
  const Base = /** @type {SheetClass} */ (core);
  const parts = /** @type {{EDIT_PARTS: Record<string, object>}} */ (core).EDIT_PARTS;
  const template = `modules/${MODULE_ID}/templates/lib/ledger-page.hbs`;
  return class LedgerPageSheet extends Base {
    static DEFAULT_OPTIONS = { classes: ["acks-ui", "acks-extras", "acks-extras-scroll"], viewClasses: ["acks-ui", "acks-extras"], window: { icon: "fa-solid fa-book" } };

    static EDIT_PARTS = { header: parts["header"], content: { template, scrollable: [""] }, footer: parts["footer"] };

    static VIEW_PARTS = { content: { template, root: true } };

    /**
     * @override
     * @param {object} options
     */
    async _prepareContext(options) {
      const { kind, rows } = this.document.system;
      const columns = ledgerColumns(kind);
      const editing = !this.isView;
      return Object.assign(await super._prepareContext(options), {
        editing,
        columns: columns.map(({ label, edit }) => ({ label: game.i18n.localize(label), number: edit === "number" })),
        rows: rows.map((row) => ({
          id: row.id,
          cells: columns.map(({ key, label, edit, value }) => ({ key, label: game.i18n.localize(label), value: value(row), number: edit === "number", type: editing ? edit ?? "" : "" })),
        })),
      });
    }

    /**
     * The rows as the table's fields leave them, over what the form gives of the page itself.
     * @override
     * @param {unknown[]} args
     * @returns {Record<string, unknown>}
     */
    _prepareSubmitData(...args) {
      const data = super._prepareSubmitData(...args);
      const drawn = new Map([.../** @type {NodeListOf<HTMLElement>} */ (this.element.querySelectorAll("[data-ledger-row]"))].map((row) => [row.dataset["ledgerRow"], row]));
      const rows = this.document.system.rows.flatMap(/** @returns {LedgerRow[]} */ (row) => {
        const line = drawn.get(row.id);
        if (!line) return [row];
        if (/** @type {HTMLInputElement | null} */ (line.querySelector("[data-ledger-drop]"))?.checked) return [];
        const typed = [.../** @type {NodeListOf<HTMLInputElement>} */ (line.querySelectorAll("[data-ledger-field]"))].map((field) => [field.dataset["ledgerField"], field.type === "number" ? Number(field.value) || 0 : field.value]);
        return [/** @type {LedgerRow} */ ({ ...row, ...Object.fromEntries(typed) })];
      });
      return { ...data, system: { ...(/** @type {object | undefined} */ (data["system"])), rows } };
    }
  };
}

Hooks.once("init", () => {
  // Wrapped because a throw in `init` leaves the rest of the hook dead: without the page a row waits beside its owner.
  try {
    Object.assign(CONFIG.JournalEntryPage.dataModels, { [LEDGER_TYPE]: ledgerModel() });
    foundry.applications.apps.DocumentSheetConfig.registerSheet(JournalEntryPage, MODULE_ID, /** @type {never} */ (ledgerSheet()), {
      types: /** @type {never} */ ([LEDGER_TYPE]), makeDefault: true, label: "ACKS-LIB.ledger.sheet",
    });
  } catch (error) {
    console.error(`${MODULE_ID} | the ledger journal page failed to register`, error);
  }
});

Hooks.on("createJournalEntry", forgetLedgers);
Hooks.on("updateJournalEntry", forgetLedgers);
Hooks.on("deleteJournalEntry", forgetLedgers);
Hooks.once("ready", () => {
  settleLedgers().catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the ledgers could not be moved to their journals`, error);
  });
});
