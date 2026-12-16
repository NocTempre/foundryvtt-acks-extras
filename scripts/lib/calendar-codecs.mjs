// @ts-check
/**
 * The codec of the `calendar` document's engine table, `calendarConfig`, as a
 * RollTable of the rules compendium (`table-codecs.mjs`), registered when this
 * file is imported, before `init`. Pure: no Foundry import. The page reads
 * (`monthsRaw` and the rest) are not an engine table and stay in the setting.
 *
 * One table that is not rolled, one result per row in this order: the months,
 * the weekdays, the seasons, then one `year` row. A row's `kind` column says
 * which it is (for a row with a stamped part, a label for the sheet and the
 * part decides; for a row without one, the column decides), its words are the
 * result's text:
 * - a month's `days` is the figure of its column;
 * - a season's `monthStart` and `monthEnd` are 1-based month places, the
 *   season running from the first to the last, round the year's end where the
 *   last is the earlier;
 * - the `year` row's `firstWeekday` is the 0-based place of the weekday the
 *   year opens on, and its text is empty.
 *
 * A part is the row's kind and place (`month3`), never the page's words, so a
 * Judge's rename of a month keeps the row. A row a Judge adds has no part and
 * names no key; it is read by its `kind` column once whole (`addedKindOf`), in
 * table order among its kind. `daysPerYear` is not stored: the year is as long
 * as its months together, and `fromDocs` sums the months' `days`.
 *
 * `fromDocs` returns the JSON `calendar-binding.mjs` assembles and
 * `world-calendar.mjs` reads. A figure whose column is gone or no longer fits
 * is left out of its record, never guessed, and the calendar that needs it
 * reads as unusable. Where this is stored and why is `docs/lib/DECISIONS.md`,
 * "The world calendar is a rules table, and its projection is cached".
 */
import { isRecord } from "./sheet-rows.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { col, dieOf, inOrder, mainOf, partOf as stampOf, readCols, resultData, tableData, tableName } from "./table-shapes.mjs";
import { CALENDAR_DOC, CALENDAR_TABLE } from "./world-calendar.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-codecs.mjs").ResultData} ResultData */
/** @typedef {import("./table-codecs.mjs").Reader} Reader */
/** @typedef {import("./table-shapes.mjs").DocLike} DocLike */
/** @typedef {import("./table-shapes.mjs").Row} Row */

/** @typedef {{kind: string, place: number, text: unknown, row: Row}} CalendarRow one result to write: its kind, its 1-based place among that kind, its words and its figures */

/** The kinds of row, in table order. */
export const CALENDAR_KINDS = Object.freeze(["month", "weekday", "season", "year"]);

const COLUMNS = Object.freeze([col("kind", "choice", [...CALENDAR_KINDS]), col("days", "integer"), col("monthStart", "integer"), col("monthEnd", "integer"), col("firstWeekday", "integer")]);

/**
 * The part of the `place`th (1-based) row of a kind.
 * @param {string} kind
 * @param {number} place
 * @returns {string}
 */
const partOf = (kind, place) => `${kind}${place}`;

/**
 * The kind a stamped part names, or null.
 * @param {string} part
 * @returns {string | null}
 */
const kindOf = (part) => CALENDAR_KINDS.find((kind) => new RegExp(`^${kind}\\d+$`, "u").test(part)) ?? null;

/**
 * A member of the table's JSON as a record, empty where it is none.
 * @param {unknown} held
 * @returns {Row}
 */
const entryOf = (held) => (isRecord(held) ? held : {});

/**
 * The members of the table's JSON under `key`, each as a record.
 * @param {Row} table
 * @param {string} key
 * @returns {Row[]}
 */
const entriesOf = (table, key) => {
  const held = table[key];
  return Array.isArray(held) ? held.map(entryOf) : [];
};

/** @type {Map<string, string[]>} the figures, besides its name, a row of each kind needs to be read */
const ADDED_NEEDS = new Map([["month", ["days"]], ["weekday", []], ["season", ["monthStart", "monthEnd"]]]);

/**
 * The kind a row the import did not write names, by its `kind` column, or null.
 * Such a row is read only when it is whole (a month with its name and days, a
 * weekday with its name, a season with its name and both places), so a row a
 * Judge is still filling in does not unmake the calendar; a `year` row is the
 * import's alone.
 * @param {DocLike | undefined} doc
 * @param {ResultData} result
 * @param {Reader} read
 * @returns {string | null}
 */
function addedKindOf(doc, result, read) {
  const kind = read.cell(doc, result, "kind");
  if (typeof kind !== "string") return null;
  const needs = ADDED_NEEDS.get(kind);
  return needs && read.text(result) !== "" && needs.every((key) => read.cell(doc, result, key) !== null) ? kind : null;
}

/**
 * The results to write, in table order, from the calendar's JSON.
 * @param {unknown} table
 * @returns {CalendarRow[]}
 */
function rowsOf(table) {
  const data = entryOf(table);
  return [
    ...entriesOf(data, "months").map((m, i) => ({ kind: "month", place: i + 1, text: m["name"], row: { days: m["days"] } })),
    ...entriesOf(data, "weekdays").map((d, i) => ({ kind: "weekday", place: i + 1, text: d["name"], row: {} })),
    ...entriesOf(data, "seasons").map((s, i) => ({ kind: "season", place: i + 1, text: s["name"], row: { monthStart: s["monthStart"], monthEnd: s["monthEnd"] } })),
    { kind: "year", place: 1, text: "", row: { firstWeekday: data["firstWeekday"] } },
  ];
}

/**
 * A result's words from a name as imported: text or a number, else none.
 * @param {unknown} name
 * @returns {string | number}
 */
const wordsOf = (name) => (typeof name === "string" || typeof name === "number" ? name : "");

/** @type {TableCodec} */
const calendarCodec = {
  columns: [...COLUMNS],
  rolled: false,
  /** @param {unknown} table */
  toDocs(table) {
    const results = rowsOf(table).map(({ kind, place, text, row }, i) => resultData({ part: partOf(kind, place), text: wordsOf(text), range: [i + 1, i + 1], row: { kind, ...row } }));
    return [{ subKey: null, data: tableData({ name: tableName(CALENDAR_TABLE), formula: dieOf(results.length), results, rolled: false }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    /** @type {{months: Row[], weekdays: Row[], seasons: Row[]} & Row} */
    const out = { months: [], weekdays: [], seasons: [] };
    for (const result of inOrder(main)) {
      const part = stampOf(result);
      const stamped = part !== null;
      const kind = stamped ? kindOf(typeof part === "string" ? part : "") : addedKindOf(main, result, read);
      if (kind === "month") out.months.push({ name: read.text(result), ...readCols(main, result, read, ["days"]) });
      else if (kind === "weekday") out.weekdays.push({ name: read.text(result) });
      else if (kind === "season") out.seasons.push({ name: read.text(result), ...readCols(main, result, read, ["monthStart", "monthEnd"]) });
      else if (kind === "year" && stamped) Object.assign(out, readCols(main, result, read, ["firstWeekday"]));
    }
    out["daysPerYear"] = out.months.reduce((n, m) => n + (typeof m["days"] === "number" && Number.isInteger(m["days"]) ? m["days"] : 0), 0);
    return out;
  },
};

registerCodec(`${CALENDAR_DOC}.${CALENDAR_TABLE}`, calendarCodec);
