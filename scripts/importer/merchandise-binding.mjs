/**
 * Merchandise binding: the register's printed grids become one
 * `acks-extras.merchandise` item per good, and the demand grid appends to the
 * item each of its rows maps to.
 *
 * Pure, so the harness can drive it with invented grids. The runtime half
 * (creating and updating documents) lives in `importing/variations.mjs`
 * (`importMerchandise`). Every number here is parsed from a cell the seat's own
 * book supplied, and a price is the gold the transform read at its stated
 * positions (`transforms/merchandise-records.mjs`), carried on the row's
 * `facts`; nothing is defaulted, and a label or named good that maps to
 * no key is returned in `unmapped` for the caller to report rather than
 * dropped.
 */
import { MERCHANDISE_TYPE } from "../markets/constants.mjs";
import {
  DEMAND_AGE_KEYS,
  DEMAND_COLUMN_KEYS,
  MARKET_CLASS_COUNT,
  merchandiseKeyOf,
  normalizeGoodLabel,
} from "../markets/merchandise-keys.mjs";
import { bookText } from "./prose.mjs";
import { stampForEntry } from "./importing/state.mjs";
import { MODULE_ID } from "./constants.mjs";
import { said } from "./notice.mjs";

/** The good whose price and tariff follow the printed procedure for staple food. */
const STAPLE_KEY = "grainVegetables";

/** A minus sign, en or em dash: the page prints a negative with any of them. */
const MINUSES = /[−–—]/g;

/**
 * A printed quantity, whole or decimal, thousands separators removed. A dash,
 * an empty cell, or anything else that holds no figure is null.
 * @param {*} raw
 * @returns {number|null}
 */
export function parseQuantity(raw) {
  const text = normalizeGoodLabel(raw).replace(MINUSES, "-");
  const m = /^(\d[\d,]*(?:\.\d+)?|\.\d+)$/.exec(text);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

/**
 * A printed demand modifier: a signed whole, decimal, fraction or mixed
 * number. `value` is null for an empty cell or a bare dash, which the page
 * prints for no modifier; `bad` is set for text that is neither, so the caller
 * reports it instead of storing it.
 * @param {*} raw
 * @returns {{value: number|null, bad: boolean}}
 */
export function parseDemand(raw) {
  const text = normalizeGoodLabel(raw)
    .replace(MINUSES, "-")
    .replace(/½/g, " 1/2")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text === "-") return { value: null, bad: false };
  const m = /^([+-])?\s*(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$|^([+-])?\s*(\d+(?:\.\d+)?)$/.exec(text);
  if (!m) return { value: null, bad: true };
  let value;
  let sign;
  if (m[3] !== undefined) {
    if (!Number(m[4])) return { value: null, bad: true };
    value = Number(m[2] ?? 0) + Number(m[3]) / Number(m[4]);
    sign = m[1];
  } else {
    value = Number(m[6]);
    sign = m[5];
  }
  return { value: sign === "-" ? -value : value, bad: false };
}

/**
 * A random-table band: a range, or a single figure (a range of one). A row the
 * extraction states as the special result prints no figure and has no range.
 * Null when the cell is none of those.
 * @param {*} raw
 * @param {boolean} [special] whether the row is stated as the special result
 * @returns {{min: number|null, max: number|null, special: boolean}|null}
 */
export function parseBand(raw, special = false) {
  const text = normalizeGoodLabel(raw).replace(MINUSES, "-");
  if (special) return text && !/\d/.test(text) ? { min: null, max: null, special: true } : null;
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(text);
  if (range) return { min: Number(range[1]), max: Number(range[2]), special: false };
  const single = /^(\d+)$/.exec(text);
  return single ? { min: Number(single[1]), max: Number(single[1]), special: false } : null;
}

/**
 * A random-table row's band, its special result as the transform marked it.
 * @param {unknown} row
 */
function bandOfRow(row) {
  const { cells, facts } = /** @type {{cells?: {band?: unknown}, facts?: {special?: boolean}}} */ (row);
  return parseBand(cells?.band, facts?.special);
}

/**
 * A race's demand groups as the transform read them, or its whole sentence as `stray` where it read none.
 * @param {unknown} row
 * @returns {{groups: {amount: number, goods: string[]}[], stray: string}}
 */
function racialOf(row) {
  const { cells, facts } = /** @type {{cells?: {text?: string}, facts?: ReturnType<typeof racialOf>}} */ (row);
  return facts ?? { groups: [], stray: normalizeGoodLabel(cells?.text) };
}

/** The label as the item's name: footnote marks off, spacing repaired, first letter capital. */
const nameOf = (label) =>
  normalizeGoodLabel(label)
    .replace(/\s*,\s*/g, ", ")
    .replace(/^[a-z]/, (c) => c.toUpperCase());

/** The rows of a grid the executor read, or none. */
const rowsOf = (grids, name) => grids?.[name]?.rows ?? [];

/**
 * Read the merchandise table's grids into one planned item per good.
 *
 * `common` and `precious` carry the goods; `randomCommon` and `randomPrecious`
 * carry each good's band, matched by label. A row that maps to no key, or to a
 * key already planned, is reported in `unmapped` and produces no item.
 *
 * @param {object} grids the entry's materialized `fields.grids`
 * @returns {{rows: Array<{key: string, tier: string, label: string, cells: object, facts: object|null, random: object|null}>,
 *   unmapped: Array<{where: string, label: string, reason: string, of?: string}>}}
 */
export function planMerchandise(grids) {
  const unmapped = [];
  const rows = [];
  const byKey = new Map();
  for (const tier of ["common", "precious"]) {
    for (const row of rowsOf(grids, tier)) {
      const label = nameOf(row.label);
      const key = merchandiseKeyOf(label);
      if (!key) {
        unmapped.push({ where: tier, label, reason: "noKey" });
        continue;
      }
      if (byKey.has(key)) {
        unmapped.push({ where: tier, label, reason: "duplicate", of: key });
        continue;
      }
      const planned = { key, tier, label, cells: row.cells ?? {}, facts: row.facts ?? null, random: null };
      byKey.set(key, planned);
      rows.push(planned);
    }
  }
  for (const [name, table] of [["randomCommon", "common"], ["randomPrecious", "precious"]]) {
    for (const row of rowsOf(grids, name)) {
      const label = nameOf(row.label);
      const key = merchandiseKeyOf(label);
      const planned = key ? byKey.get(key) : null;
      if (!planned) {
        unmapped.push({ where: name, label, ...(key ? { reason: "noGood", of: key } : { reason: "noKey" }) });
        continue;
      }
      const band = bandOfRow(row);
      if (!band) {
        unmapped.push({ where: name, label, reason: "unreadableBand" });
        continue;
      }
      planned.random = { table, ...band };
    }
  }
  return { rows, unmapped };
}

/**
 * The creation data of one merchandise item from a planned row.
 *
 * A figure the page did not supply stays null. The staple's tariff and season
 * marks are procedure, so they are written here (and only when set, so a
 * repair never resets a Judge's own mark on another good). A good the entry's
 * `meta.goods` names carries the demand it shares and the power it needs.
 *
 * @param {{key: string, tier: string, label: string, cells: object, facts: object|null, random: object|null}} planned
 * @param {object} entry the cookbook entry the table came from
 * @param {string} id the entry id
 * @returns {object} creation data for `Item.create`
 */
export function bindMerchandiseRow(planned, entry, id) {
  const cite = entry?.cite ?? "";
  const cells = planned.cells ?? {};
  const container = normalizeGoodLabel(cells.container);
  const dailyStones = Array.from({ length: MARKET_CLASS_COUNT }, (_, i) => parseQuantity(cells[`c${i + 1}`]));
  // A figure the page marks is offered only at an extreme of demand (RR p. 374, the table's footnote).
  const scarceIn = Array.from({ length: MARKET_CLASS_COUNT }, (_, i) => String(cells[`c${i + 1}`] ?? "").trim().endsWith("*"));
  const staple = planned.key === STAPLE_KEY;
  const ties = entry?.meta?.goods?.[planned.key] ?? {};
  return {
    name: planned.label,
    type: MERCHANDISE_TYPE,
    ...(entry?.icon ? { img: entry.icon } : {}),
    // The stamp Remove ALL Imports finds documents by; a row claims its own id
    // so removal and a repair are per good.
    flags: { [MODULE_ID]: { cookbook: stampForEntry(entry, { id: `${id}.${planned.key}`, cite }) } },
    system: {
      key: planned.key,
      tier: planned.tier,
      ...(container ? { container } : {}),
      pricePerStoneGp: planned.facts?.pricePerStoneGp ?? null,
      priceStepGp: planned.facts?.priceStepGp ?? null,
      dailyStones,
      ...(scarceIn.includes(true) ? { scarceIn } : {}),
      ...(planned.random ? { random: { table: planned.random.table, min: planned.random.min, max: planned.random.max, special: planned.random.special } } : {}),
      ...(staple ? { tariffExempt: true, seasonalPrice: true } : {}),
      ...(ties.sharesDemandOf ? { sharesDemandOf: ties.sharesDemandOf } : {}),
      ...(ties.requiresPower ? { requiresPower: ties.requiresPower } : {}),
      description: bookText([], cite, { id, book: entry?.book, page: entry?.pages?.[0] }),
    },
  };
}

/**
 * Read the demand grids into the layers each good takes.
 *
 * `environment` rows map by label to a good and give a modifier per column;
 * `racial` rows carry the amounts and the goods each names, read by the
 * transform (`transforms/merchandise-records.mjs` `racialGroups`). The age-band
 * header text the environment grid carries is returned as printed. Everything
 * that maps to no good, every unreadable cell, and every good named twice for
 * one race is reported in `unmapped`.
 *
 * @param {object} grids the demand entry's materialized `fields.grids`
 * @returns {{byKey: Map<string, {environment: object, racial: object}>,
 *   ageHeaders: object, unmapped: Array<{where: string, label: string, reason: string, of?: string}>}}
 */
export function planDemand(grids) {
  const unmapped = [];
  const byKey = new Map();
  const layer = (key) => {
    if (!byKey.has(key)) byKey.set(key, { environment: {}, racial: {} });
    return byKey.get(key);
  };

  for (const row of rowsOf(grids, "environment")) {
    const label = nameOf(row.label);
    const key = merchandiseKeyOf(label);
    if (!key) {
      unmapped.push({ where: "environment", label, reason: "noKey" });
      continue;
    }
    const target = layer(key).environment;
    for (const column of DEMAND_COLUMN_KEYS) {
      const raw = row.cells?.[column];
      if (raw === undefined || raw === null) continue;
      const { value, bad } = parseDemand(raw);
      if (bad) unmapped.push({ where: "environment", label: `${label} / ${column}`, reason: "unreadableCell", of: normalizeGoodLabel(raw) });
      else target[column] = value;
    }
  }

  for (const row of rowsOf(grids, "racial")) {
    const race = String(row.key ?? row.label ?? "").trim().toLowerCase();
    const where = `racial:${race}`;
    const { groups, stray } = racialOf(row);
    if (stray) unmapped.push({ where, label: stray, reason: groups.length ? "textAhead" : "noModifier" });
    for (const group of groups) {
      for (const good of group.goods) {
        const key = merchandiseKeyOf(good);
        if (!key) {
          unmapped.push({ where, label: good, reason: "noKey" });
          continue;
        }
        const target = layer(key).racial;
        if (race in target && target[race] !== group.amount) {
          unmapped.push({ where, label: good, reason: "namedTwice" });
          continue;
        }
        target[race] = group.amount;
      }
    }
  }

  const ageHeaders = {};
  const header = grids?.environment?.header ?? {};
  for (const column of DEMAND_AGE_KEYS) if (header[column]) ageHeaders[column] = String(header[column]).trim();
  return { byKey, ageHeaders, unmapped };
}

/**
 * One line per unmapped item, for a console report and the notification: the
 * grid it came from, the printed text, and why it was left out.
 * @param {Array<{where: string, label: string, reason: string, of?: string}>} unmapped
 * @returns {string[]}
 */
export const describeUnmapped = (unmapped) => unmapped.map((u) => `${u.where}: ${u.label} (${said(`unmapped.${u.reason}`, { of: u.of })})`);
