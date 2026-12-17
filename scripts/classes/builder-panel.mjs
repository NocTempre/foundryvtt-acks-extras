// @ts-check
/**
 * What the class sheet's builder pane draws: the stored builder's own rows
 * from the item alone, and the figures that read the builder tables once those
 * are in hand. The pane is its own part of the sheet, so the first draws
 * at once and the second fills when the tables land.
 */
import { builderTables, issueLabels, planFor } from "./builder.mjs";

/**
 * The stored builder, as far as the pane reads it.
 * @typedef {object} BuilderState
 * @property {boolean} [enabled]
 * @property {{type: string, label: string, value: number, delayed: boolean}[]} [magic]
 * @property {string[]} [tradeoffs]
 */

/**
 * The class document, as far as the pane reads it.
 * @typedef {{system: {builder?: BuilderState}}} ClassItem
 */

/**
 * The builder tables the pane reads.
 * @typedef {object} PanelTables
 * @property {Record<string, {label?: string}>} [magicTypes]
 * @property {{key: string, label?: string}[]} [tradeoffs]
 */

/**
 * What the pane reads from the tables.
 * @typedef {object} BuilderFigures
 * @property {boolean} builderHasTables
 * @property {string[]} magicTypeKeys
 * @property {{index: number, type: string, label: string, value: number, delayed: boolean, typeLabel: string | null}[]} builderMagic
 * @property {{key: string, label: string, checked: boolean}[]} builderTradeoffs
 * @property {string[]} builderUnknownTradeoffs
 */

/**
 * The pane's figures: `tables` null is a sheet with the builder off, or one whose tables are not in hand, which draws the stored rows alone.
 * @param {BuilderState} builder
 * @param {PanelTables | null} tables
 * @returns {BuilderFigures}
 */
export function builderFigures(builder, tables) {
  const magicTypes = tables?.magicTypes ?? {};
  const rows = tables?.tradeoffs ?? [];
  const chosen = builder.tradeoffs ?? [];
  return {
    builderHasTables: Boolean(tables),
    magicTypeKeys: Object.keys(magicTypes),
    builderMagic: (builder.magic ?? []).map((m, index) => ({
      index,
      type: m.type,
      label: m.label,
      value: m.value,
      delayed: m.delayed,
      typeLabel: magicTypes[m.type]?.label ?? null,
    })),
    builderTradeoffs: rows.map((row) => ({ key: row.key, label: row.label ?? row.key, checked: chosen.includes(row.key) })),
    builderUnknownTradeoffs: chosen.filter((key) => rows.every((row) => row.key !== key)),
  };
}

/**
 * The figures of a settled pane: those that read the tables, and the plan's summary and issues.
 * @param {ClassItem} item
 * @param {BuilderState} builder
 * @returns {BuilderFigures & {builderSummary: unknown, builderIssues: string[]}}
 */
export function settledFigures(item, builder) {
  const plan = /** @type {{summary: unknown, issues: {key: string}[]}} */ (planFor(item));
  return { ...builderFigures(builder, /** @type {PanelTables | null} */ (builderTables())), builderSummary: plan.summary, builderIssues: issueLabels(plan.issues) };
}
