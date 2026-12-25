// @ts-check
/**
 * What the class sheet's builder pane draws: the stored builder's own rows
 * from the item alone, and the figures that read the builder tables once those
 * are in hand. The pane is its own part of the sheet, so the first draws
 * at once and the second fills when the tables land.
 */
import { builderTables, issueLabels, planFor } from "./builder.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";

/**
 * The stored builder, as far as the pane reads it.
 * @typedef {object} BuilderState
 * @property {boolean} [enabled]
 * @property {{type: string, label: string, value: number, delayed: boolean}[]} [magic]
 * @property {string[]} [tradeoffs]
 * @property {{key: string, skills?: boolean}[]} [trades]
 * @property {string} [stronghold]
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
 * @property {import("./builder-powers.mjs").TradeRow[]} [powerTrades]
 * @property {import("./builder-powers.mjs").Stronghold[]} [strongholds]
 */

/**
 * What the pane reads from the tables.
 * @typedef {object} BuilderFigures
 * @property {boolean} builderHasTables
 * @property {string[]} magicTypeKeys
 * @property {{index: number, type: string, label: string, value: number, delayed: boolean, typeLabel: string | null}[]} builderMagic
 * @property {{key: string, label: string, checked: boolean}[]} builderTradeoffs
 * @property {string[]} builderUnknownTradeoffs
 * @property {{index: number, skills: boolean, options: PanelOption[]}[]} builderTrades
 * @property {PanelOption[]} builderStrongholds
 */

/** @typedef {{value: string, label: string, selected: boolean}} PanelOption */

const BUILDER_PREFIX = `${LANG_PREFIX}.builder`;
const loc = /** @type {(key: string, data?: object) => string} */ (makeLoc(BUILDER_PREFIX));

/**
 * A select's options, blank first; a stored value no row answers to stays an option under its key.
 * @param {{key: string, label: string}[]} rows
 * @param {string} current
 * @returns {PanelOption[]}
 */
const optionsFor = (rows, current) =>
  [{ key: "", label: "—" }, ...rows, ...(current && rows.every((row) => row.key !== current) ? [{ key: current, label: current }] : [])]
    .map(({ key, label }) => ({ value: key, label, selected: key === current }));

/**
 * A trade in words: what it gives up, then what it opens and when.
 * @param {import("./builder-powers.mjs").TradeRow} row
 * @returns {string}
 */
const tradeLabel = ({ spend, gain }) =>
  loc("tradeLine", { spend: loc("tradePicks", spend), gain: gain.map((picks) => loc("tradePicks", picks)).join(", ") });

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
    builderTrades: (builder.trades ?? []).map(({ key, skills }, index) => ({
      index,
      skills: Boolean(skills),
      options: optionsFor((tables?.powerTrades ?? []).map((row) => ({ key: row.key, label: tradeLabel(row) })), key),
    })),
    builderStrongholds: optionsFor(tables?.strongholds ?? [], builder.stronghold ?? ""),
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
