/* global game, Hooks, ui, foundry */
/**
 * Type validation of a table's rows. A table whose own flags say
 * `validate: true` and hold `columns` refuses a write that puts a value in a
 * column it does not fit, before the value reaches automation. It applies to
 * any such table, stamped or not; a table with `validate` off or no columns is
 * left alone, and an import's own writes (`IMPORT_WRITE`) pass.
 *
 * A change to the columns or to `validate` itself is never refused: the rows
 * that no longer fit stay as they are, and the client that wrote it is told how
 * many (`updateRollTable`). The refusal applies to every seat, since the
 * switch is the Judge's own control. A deletion operator is never checked as
 * a value. The verdict is `fits` (`lib/table-codecs.mjs`), the same test the
 * readers apply, so a value that passes here never reads as blank.
 */
import { MODULE_ID, IMPORT_WRITE } from "./constants.mjs";
import { columnsOf, fits, isOperator, rowOf, unfitRows } from "../lib/table-codecs.mjs";
import { columnWords } from "./rule-table-cells.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

/** A table's flag, from a document or a change set written nested or flat. */
function changedFlag(changes, path) {
  const nested = foundry.utils.getProperty(changes, `flags.${MODULE_ID}.${path}`);
  return nested !== undefined ? nested : changes?.[`flags.${MODULE_ID}.${path}`];
}

/** The typed values a result's data (a change or a creation) sets, nested or flat. */
function rowSet(data) {
  const row = { ...(foundry.utils.getProperty(data, `flags.${MODULE_ID}.row`) ?? {}) };
  const prefix = `flags.${MODULE_ID}.row.`;
  for (const [k, v] of Object.entries(data ?? {})) if (k.startsWith(prefix)) row[k.slice(prefix.length)] = v;
  return row;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The first value a row change sets that does not fit its column, or null.
 * A key with no column, a value equal to the one stored (so an unfit value left
 * standing never blocks a later write) and a deletion operator are skipped.
 * @param {object[]} columns
 * @param {object} stored the row as stored
 * @param {object} set the values the write sets
 * @returns {{key: string, column: object}|null}
 */
export function firstMisfit(columns, stored, set) {
  for (const [key, value] of Object.entries(set ?? {})) {
    const column = columns.find((c) => c.key === key);
    if (!column || isOperator(value) || same(stored?.[key], value)) continue;
    if (!fits(column, value)) return { key, column };
  }
  return null;
}

/** The 1-based place of `target` among `results` in range order, or the next place when it is not among them. */
function ordinalOf(results, target) {
  const ordered = [...results].sort((a, b) => (a.range?.[0] ?? 0) - (b.range?.[0] ?? 0));
  const at = ordered.indexOf(target);
  return at < 0 ? ordered.length + 1 : at + 1;
}

/** Tells the Judge which value was refused, by table, row and column: never the value. */
function refuse(table, ordinal, column) {
  notifyGuidance("error", game.i18n.format("ACKS-LOCATION.tables.valueRefused", { table: table?.name ?? "", row: ordinal, column: columnWords(column) }));
  return false;
}

/** Registers the hooks. Call once at `init`. */
export function installTableValidation() {
  Hooks.on("preCreateRollTable", (table, data, options) => {
    if (options?.[IMPORT_WRITE]) return;
    const flags = data?.flags?.[MODULE_ID] ?? table.flags?.[MODULE_ID] ?? {};
    if (flags.validate !== true || !Array.isArray(flags.columns)) return;
    const results = data?.results ?? [];
    for (const r of results) {
      const bad = firstMisfit(flags.columns, {}, rowSet(r));
      if (bad) return refuse(table, ordinalOf(results, r), bad.column);
    }
  });

  Hooks.on("preUpdateRollTable", (table, changes, options) => {
    if (options?.[IMPORT_WRITE]) return;
    // The table as it will stand: a change to the columns or to `validate` never refuses by itself,
    // but the rows it sets are checked against the columns it leaves.
    const own = table.flags?.[MODULE_ID] ?? {};
    const columns = changedFlag(changes, "columns");
    const validate = changedFlag(changes, "validate");
    if ((validate !== undefined ? validate : own.validate) !== true) return;
    const list = Array.isArray(columns) ? columns : columnsOf(table);
    if (!list.length) return;
    for (const entry of Array.isArray(changes?.results) ? changes.results : []) {
      const stored = table.results.get(entry?._id);
      const bad = firstMisfit(list, rowOf(stored), rowSet(entry));
      if (bad) return refuse(table, ordinalOf([...table.results], stored), bad.column);
    }
  });

  // A new result already holds its own data when the hook runs, so a create is compared with nothing.
  const resultHook = (created) => (result, changes, options) => {
    if (options?.[IMPORT_WRITE]) return;
    const table = result.parent;
    if (!table || table.flags?.[MODULE_ID]?.validate !== true) return;
    const list = columnsOf(table);
    if (!list.length) return;
    const bad = firstMisfit(list, created ? {} : rowOf(result), rowSet(changes));
    if (bad) return refuse(table, ordinalOf([...table.results], result), bad.column);
  };
  Hooks.on("preCreateTableResult", resultHook(true));
  Hooks.on("preUpdateTableResult", resultHook(false));

  // The writer is told, once, how many rows a new column set or a newly switched-on validation leaves not fitting.
  Hooks.on("updateRollTable", (table, changes, options, userId) => {
    if (userId !== game.user?.id) return;
    const touched = changedFlag(changes, "columns") !== undefined || changedFlag(changes, "validate") === true;
    if (!touched || table.flags?.[MODULE_ID]?.validate !== true) return;
    const count = unfitRows(columnsOf(table), [...table.results]).length;
    if (count) notifyFault("warn", game.i18n.format("ACKS-LOCATION.tables.rowsUnfit", { count, table: table.name }));
  });
}
