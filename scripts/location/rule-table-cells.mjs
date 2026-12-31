/**
 * What the rule-table sheet does with one table cell and one column draft,
 * apart from Foundry: the text a cell is shown as, the value a typed text
 * becomes, whether two cells hold the same thing, how an open band reads, whether
 * a row has been edited since the import wrote it, and how the Columns tab's
 * draft rows become a column set. Pure, so the suites and the sheet read one
 * implementation.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { htmlText } from "../lib/secrets.mjs";
import { escape, makeLoc } from "../lib/util.mjs";
import { fits, rangeOf, rowDigest, sameColumn } from "../lib/table-codecs.mjs";
import { TABLE_COLUMN_PREFIX, humanize } from "../lib/table-shapes.mjs";

const RULE_TABLE_PREFIX = `${LANG_PREFIX}.ruleTable`;

/** @typedef {import("../lib/table-codecs.mjs").Column} Column */
/** @typedef {{key: string, value: unknown, absent: boolean, raw: boolean}} ItemField one field of a list line: the item column's key (blank for a plain item), its stored value, whether the stored item held no such key, and whether the stored item is one the item columns do not shape */
/** @typedef {{key?: string, label?: string, type?: string, choices?: string, blank?: boolean, items?: Draft[]}} Draft a column row of the Columns tab as its controls hold it */
/** @typedef {{key: string, raw: string|boolean|number|null, absent?: boolean, rawItem?: boolean, drawn?: string, orig?: string}} FieldReading what a line's control held: `orig` is the JSON of a stored value drawn as text because it did not fit, `drawn` the text it was drawn as */

/**
 * Whether a value is blank: missing, null, empty text or an empty list.
 * @param {unknown} value
 * @returns {boolean}
 */
const isBlank = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/** JSON text with object keys in sorted order, so equal data compares equal. */
function canon(value) {
  if (Array.isArray(value)) return `[${value.map(canon).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canon(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Whether two cell values are the same stored value, blank (missing, null or
 * empty text) read as one value.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export const sameCell = (a, b) => (isBlank(a) && isBlank(b)) || canon(a) === canon(b);

/** Whether text parses as JSON. */
function parsesAsJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The text a cell's control holds. A value that fits its column is written as
 * the control expects it: JSON text for a structured column (a stored string
 * that is not JSON stays as it is, so it comes back as the same string), the
 * value's own text otherwise. A value that does not fit is always shown as text,
 * since a number input or a checkbox cannot hold it.
 * @param {{type: string}} column
 * @param {unknown} value
 * @returns {string}
 */
export function cellText(column, value) {
  if (isBlank(value)) return "";
  if (column?.type === "json") return typeof value === "string" && !parsesAsJson(value) ? value : JSON.stringify(value);
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value);
  return typeof value === "number" || typeof value === "boolean" || typeof value === "bigint" ? String(value) : "";
}

/**
 * The value a cell's typed text becomes. A blank text is `null`. Text that does
 * not read as the column's type stays text, so what the Judge typed is kept
 * (and a table that checks values refuses it); a structured column that does
 * not parse is stored as the string.
 * @param {{type: string}} column
 * @param {string|boolean|number|null} raw what the control held
 * @returns {unknown}
 */
export function cellValue(column, raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw;
  const text = String(raw);
  if (text.trim() === "") return null;
  switch (column?.type) {
    case "integer":
    case "number": {
      const n = Number(text);
      return Number.isFinite(n) ? n : text;
    }
    case "boolean": return text.trim() === "true" ? true : text.trim() === "false" ? false : text;
    case "json": {
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    }
    default: return text;
  }
}

/**
 * Whether a control's own value fits its column, as the column would see it once
 * stored.
 * @param {{type: string}} column
 * @param {string|boolean|number|null} raw
 * @returns {boolean}
 */
export const cellFits = (column, raw) => fits(column, cellValue(column, raw));

/**
 * A list column's item columns.
 * @param {{items?: Column[]}|null|undefined} column
 * @returns {Column[]}
 */
export const itemColumns = (column) => (Array.isArray(column?.items) ? column.items : []);

/**
 * Whether a list column's items are plain values: its one item column has a blank key.
 * @param {{items?: Column[]}|null|undefined} column
 * @returns {boolean}
 */
export const plainItems = (column) => itemColumns(column).length === 1 && itemColumns(column)[0]?.key === "";

/**
 * The places the lines of a list stand in once the line at `at` moves `by` places (one up is -1), as the old place of each new one. A move off either end changes nothing.
 * @param {number} count
 * @param {number} at
 * @param {number} by
 * @returns {number[]}
 */
export function moveOrder(count, at, by) {
  const order = Array.from({ length: count }, (_, i) => i);
  const to = at + by;
  if (at < 0 || at >= count || to < 0 || to >= count) return order;
  order.splice(at, 1);
  order.splice(to, 0, at);
  return order;
}

/**
 * One list item as the fields it draws as: a field per item column, or one raw field where the stored item is not shaped by the item columns (it is kept as it is, never reshaped).
 * @param {{items?: Column[]}} column
 * @param {unknown} item
 * @returns {ItemField[]}
 */
export function itemFields(column, item) {
  const items = itemColumns(column);
  if (plainItems(column)) return [{ key: "", value: item, absent: false, raw: false }];
  const keys = new Set(items.map((c) => c.key));
  const record = item !== null && typeof item === "object" && !Array.isArray(item) ? /** @type {Record<string, unknown>} */ (item) : null;
  if (!record || Object.keys(record).some((k) => !keys.has(k))) return [{ key: "", value: item, absent: false, raw: true }];
  return items.map((c) => ({ key: c.key, value: record[c.key], absent: !(c.key in record), raw: false }));
}

/**
 * The fields of an item not yet written: one per item column, each blank and absent.
 * @param {{items?: Column[]}} column
 * @returns {ItemField[]}
 */
export const blankFields = (column) => itemColumns(column).map((c) => ({ key: c.key, value: undefined, absent: true, raw: false }));

/**
 * A list's value from the readings of its lines, in line order, one array of field readings per line. A record item leaves out a blank field its stored item did not hold, and text left as it was drawn is the stored value, not its text.
 * @param {{items?: Column[]}} column
 * @param {FieldReading[][]} lines
 * @returns {unknown[]}
 */
export function listValue(column, lines) {
  const items = itemColumns(column);
  /** @type {(type: string, f: FieldReading) => unknown} */
  const read = (type, f) => (f.orig !== undefined && typeof f.raw === "string" && f.raw === f.drawn ? JSON.parse(f.orig) : cellValue({ type }, f.raw));
  return lines.map((fields) => {
    const [first] = fields;
    if (first?.rawItem) return read("json", first);
    if (plainItems(column)) return first ? read(items[0]?.type ?? "string", first) : null;
    return Object.fromEntries(fields.flatMap((f) => {
      const value = read(items.find((c) => c.key === f.key)?.type ?? "string", f);
      return f.absent && (value === null || value === false) ? [] : [[f.key, value]];
    }));
  });
}

/**
 * A list as the one line a view cell shows: plain values joined by commas, a record item's values by spaces and the items by semicolons.
 * @param {{type: string, items?: Column[]}} column
 * @param {unknown} value
 * @returns {string}
 */
export function listShown(column, value) {
  if (!Array.isArray(value)) return cellText(column, value);
  const items = itemColumns(column);
  const one = (/** @type {unknown} */ item) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return cellText(items[0] ?? column, item);
    const record = /** @type {Record<string, unknown>} */ (item);
    return items.map((c) => cellText(c, record[c.key])).filter(Boolean).join(" ");
  };
  return value.map(one).join(plainItems(column) ? ", " : "; ");
}

/**
 * A view's description in words, where an import stored a language key for it.
 * @param {unknown} context what the sheet's part is drawn from
 * @returns {{descriptionHTML?: string}} empty where it says words already
 */
export function describedInWords(context) {
  const { descriptionHTML = "" } = /** @type {{descriptionHTML?: string}} */ (context);
  const said = htmlText(descriptionHTML);
  return said && game.i18n.has(said) ? { descriptionHTML: `<p>${escape(game.i18n.localize(said))}</p>` } : {};
}

/**
 * A value as a view cell reads it; a list of words in a structured column reads as the words.
 * @param {Column} column
 * @param {unknown} value
 * @returns {string}
 */
export function shownText(column, value) {
  if (isBlank(value)) return "—";
  if (typeof value === "boolean") return makeLoc(RULE_TABLE_PREFIX)(value ? "yes" : "no");
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) return value.join(", ");
  return column.type === "list" ? listShown(column, value) : cellText(column, value);
}

/**
 * A result's `range` as the pieces a view says in words: `single`, `span`,
 * `atMost` (no lower edge), `atLeast` (no upper edge) or `any` (both open). An
 * open end is never reported as the number core stores for it.
 * @param {number[]|{range?: number[]}} result
 * @returns {{kind: "single"|"span"|"atMost"|"atLeast"|"any", min: number|null, max: number|null}}
 */
export function rangeParts(result) {
  const { min, max } = rangeOf(result);
  if (min === null && max === null) return { kind: "any", min, max };
  if (min === null) return { kind: "atMost", min, max };
  if (max === null) return { kind: "atLeast", min, max };
  return { kind: min === max ? "single" : "span", min, max };
}

/**
 * Whether a stamped row has been changed since the import wrote it: the stamp's
 * `sum` differs from the digest of the row over the codec's columns. A row with
 * no stamp or no digest, or a table with no codec, is never edited.
 * @param {object} result a TableResult or its data
 * @param {object[]|null} codecColumns the codec's columns, or null where none claims the table
 * @returns {boolean}
 */
export function rowEdited(result, codecColumns) {
  if (!codecColumns) return false;
  const stamp = /** @type {{flags?: import("./table-source.mjs").TableData["flags"]} | null | undefined} */ (result)?.flags?.[MODULE_ID]?.cookbook;
  // A row added blank by hand keeps a digest for the re-import's sake, and was never the import's.
  if (stamp?.added) return false;
  const sum = stamp?.sum;
  return typeof sum === "string" && sum !== "" && sum !== rowDigest(result, codecColumns);
}

/**
 * A readable name with its first letter alone in capitals.
 * @param {string} text
 * @returns {string}
 */
const sentence = (text) => text.slice(0, 1) + text.slice(1).toLowerCase();

/**
 * A column's label as words: the localized words where the label is a lang
 * key (a codec's columns carry one), a codec's key made readable where no words
 * are written for it, else the label as written, else the key.
 * @param {{key?: string, label?: string}} column
 * @param {{has?: Function, localize?: Function}|null} [i18n] where words come from; offline, none
 * @returns {string}
 */
export function columnWords(column, i18n = globalThis.game?.i18n) {
  const label = String(column?.label ?? "").trim();
  if (label && i18n?.has?.(label)) return i18n.localize(label);
  if (label.startsWith(`${TABLE_COLUMN_PREFIX}.`)) return sentence(humanize(label.slice(TABLE_COLUMN_PREFIX.length + 1)));
  return label || String(column?.key ?? "");
}

/** The label the Columns tab draws: the words of a lang key, a plain label as written, a blank one blank. */
export const labelDraft = (column, i18n = globalThis.game?.i18n) => (String(column?.label ?? "").trim() ? columnWords(column, i18n) : "");

/** The choices a text names: comma-separated, trimmed, empty entries dropped. */
export const parseChoices = (text) => String(text ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** A column's choices as the text the Choices field holds. */
export const choicesText = (column) => (Array.isArray(column?.choices) ? column.choices.join(", ") : "");

/**
 * The column set a Columns tab's draft rows stand for. A choice column whose
 * Choices text is unchanged keeps the stored list as it is (a choice that holds
 * a comma survives a save that did not touch it).
 * A label left as the words of the stored column's lang key is saved back as
 * the key. A list column's `items` drafts are read the same way, against the stored column's item columns.
 * @param {Draft[]|undefined} drafts
 * @param {Column[]} stored the table's present columns
 * @param {{has?: Function, localize?: Function}|null} [i18n] where a lang key's words come from
 * @returns {Column[]}
 */
export function columnsFromDrafts(drafts, stored = [], i18n = globalThis.game?.i18n) {
  return (drafts ?? []).map((d) => {
    const key = (d.key ?? "").trim();
    const kept = stored.find((c) => c.key === key);
    const typed = (d.label ?? "").trim();
    /** @type {Column} */
    const column = { key, label: kept?.label && typed === labelDraft(kept, i18n) ? kept.label : typed, type: d.type ?? "", blank: Boolean(d.blank) };
    if (column.type === "choice") {
      const text = d.choices ?? "";
      column.choices = kept && Array.isArray(kept.choices) && choicesText(kept) === text.trim() ? [...kept.choices] : parseChoices(text);
    }
    if (column.type === "list") column.items = columnsFromDrafts(d.items, itemColumns(kept), i18n);
    return column;
  });
}

/**
 * Whether two column sets are the same, in the same order.
 * @param {object[]} a
 * @param {object[]} b
 * @returns {boolean}
 */
export const sameColumns = (a, b) => a.length === b.length && a.every((c, i) => sameColumn(c, b[i]));
