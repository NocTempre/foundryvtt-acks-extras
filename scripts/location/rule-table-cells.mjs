/**
 * What the rule-table sheet does with one table cell and one column draft,
 * apart from Foundry: the text a cell is shown as, the value a typed text
 * becomes, whether two cells hold the same thing, how an open band reads, whether
 * a row has been edited since the import wrote it, and how the Columns tab's
 * draft rows become a column set. Pure, so the suites and the sheet read one
 * implementation.
 */
import { MODULE_ID } from "./constants.mjs";
import { fits, rangeOf, rowDigest, sameColumn } from "../lib/table-codecs.mjs";

const isBlank = (value) => value === undefined || value === null || value === "";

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
  const sum = result?.flags?.[MODULE_ID]?.cookbook?.sum;
  return typeof sum === "string" && sum !== "" && sum !== rowDigest(result, codecColumns);
}

/**
 * A column's label as words: the localized words where the label is a lang
 * key (a codec's columns carry one), else the label as written, else the key.
 * @param {{key?: string, label?: string}} column
 * @param {{has?: Function, localize?: Function}|null} [i18n] where words come from; offline, none
 * @returns {string}
 */
export function columnWords(column, i18n = globalThis.game?.i18n) {
  const label = String(column?.label ?? "").trim();
  if (label && i18n?.has?.(label)) return i18n.localize(label);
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
 * @param {{key?: string, label?: string, type?: string, choices?: string, blank?: boolean}[]} drafts
 * A label left as the words of the stored column's lang key is saved back as
 * the key.
 * @param {object[]} stored the table's present columns
 * @param {{has?: Function, localize?: Function}|null} [i18n] where a lang key's words come from
 * @returns {{key: string, label: string, type: string, choices?: string[], blank: boolean}[]}
 */
export function columnsFromDrafts(drafts, stored = [], i18n = globalThis.game?.i18n) {
  return (drafts ?? []).map((d) => {
    const key = String(d?.key ?? "").trim();
    const kept = stored.find((c) => c.key === key);
    const typed = String(d?.label ?? "").trim();
    const column = { key, label: kept?.label && typed === labelDraft(kept, i18n) ? kept.label : typed, type: d?.type, blank: Boolean(d?.blank) };
    if (column.type === "choice") {
      const text = String(d?.choices ?? "");
      const old = stored.find((c) => c.key === column.key);
      column.choices = old && Array.isArray(old.choices) && choicesText(old) === text.trim() ? [...old.choices] : parseChoices(text);
    }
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
