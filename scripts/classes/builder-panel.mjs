// @ts-check
/**
 * What the class sheet's builder pane draws: the stored builder's own rows
 * from the item alone, and the figures that read the builder tables once those
 * are in hand. The pane is its own part of the sheet, so the first draws
 * at once and the second fills when the tables land.
 */
import { builderTables, issueLabels, planFor, raceForClass } from "./builder.mjs";
import { baseXpCost } from "./builder-logic.mjs";
import { racialStacking } from "./builder-powers.mjs";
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
 * @typedef {{system: {builder?: BuilderState, levels?: {level: number, xp?: number | null}[]}}} ClassItem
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

/**
 * Where a class's experience comes from, in words: its build with the race's cost, while the build's price is the
 * figure 2nd level holds. Blank for a build of no race, and where a part of the price is not in the world.
 * @param {import("./builder-powers.mjs").Builder | undefined} builder
 * @param {import("./builder-powers.mjs").RaceSystem | null | undefined} race
 * @param {object | null} tables
 * @param {number | null | undefined} second the experience of 2nd level
 * @returns {string}
 */
export function pricedWords(builder, race, tables, second) {
  const raceCost = racialStacking(builder, race).rung?.xpCost;
  if (!builder || !tables || typeof raceCost !== "number") return "";
  /** @type {object[]} */
  const unread = [];
  const base = /** @type {number} */ (baseXpCost(builder, tables, race, unread));
  if (unread.length > 0 || base !== second) return "";
  const { hdValue = 0, fighting, thievery, magic = [], tradeoffs = [] } = builder;
  const parts = {
    base, raceCost, hd: hdValue, fighting: `${fighting?.value ?? 0}${fighting?.sub ?? ""}`, thievery: thievery?.value ?? 0,
    magic: magic.map(({ type, value }) => `${type} ${value}`).join(", ") || game.i18n.localize(`${LANG_PREFIX}.sheet.xpBuildNoMagic`), race: builder.race?.value, tradeoffs: tradeoffs.length,
  };
  return game.i18n.format(`${LANG_PREFIX}.sheet.xpBuildTip`, Object.fromEntries(Object.entries(parts).map(([key, part]) => [key, String(part)])));
}

/**
 * `pricedWords` of a class document, blank for one that is not built.
 * @param {ClassItem} item
 * @returns {string}
 */
export function pricedWordsOf(item) {
  const { builder, levels = [] } = item.system;
  if (!builder?.enabled) return "";
  const race = /** @type {{system: import("./builder-powers.mjs").RaceSystem} | null} */ (raceForClass(item));
  return pricedWords(builder, race?.system, /** @type {object | null} */ (builderTables()), levels.find((row) => row.level === 2)?.xp);
}
