/**
 * The codec of the `calendar` document's engine table, `calendarConfig`, as a
 * RollTable of the rules compendium (`table-codecs.mjs`), registered when this
 * file is imported, before `init`. Pure: no Foundry import. The page reads
 * (`monthsRaw` and the rest) are not an engine table and stay in the setting.
 *
 * One table that is not rolled, one result per row in this order: the months,
 * the weekdays, the seasons, then one `year` row. A row's `kind` column says
 * which it is (a label for the sheet; the row's stamped part decides), its
 * words are the result's text:
 * - a month's `days` is the figure of its column;
 * - a season's `monthStart` and `monthEnd` are 1-based month places, the
 *   season running from the first to the last, round the year's end where the
 *   last is the earlier;
 * - the `year` row's `firstWeekday` is the 0-based place of the weekday the
 *   year opens on, and its text is empty.
 *
 * A part is the row's kind and place (`month3`), never the page's words, so a
 * Judge's rename of a month keeps the row. A row a Judge adds has no part and
 * names no key. `daysPerYear` is not stored: the year is as long as its months
 * together, and `fromDocs` sums the months' `days`.
 *
 * `fromDocs` returns the JSON `calendar-binding.mjs` assembles and
 * `world-calendar.mjs` reads. A figure whose column is gone or no longer fits
 * is left out of its record, never guessed, and the calendar that needs it
 * reads as unusable. Where this is stored and why is `docs/lib/DECISIONS.md`,
 * "The world calendar is a rules table, and its projection is cached".
 */
import { CALENDAR_DOC, CALENDAR_TABLE } from "./world-calendar.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { col, dieOf, mainOf, readCols, resultData, stampedIn, tableData, tableName } from "./table-shapes.mjs";

/** The kinds of row, in table order. */
export const CALENDAR_KINDS = Object.freeze(["month", "weekday", "season", "year"]);

const COLUMNS = Object.freeze([col("kind", "choice", CALENDAR_KINDS), col("days", "integer"), col("monthStart", "integer"), col("monthEnd", "integer"), col("firstWeekday", "integer")]);

/** The part of the `place`th (1-based) row of a kind. */
const partOf = (kind, place) => `${kind}${place}`;

/** The kind a stamped part names, or null. */
const kindOf = (part) => CALENDAR_KINDS.find((kind) => new RegExp(`^${kind}\\d+$`).test(part)) ?? null;

const calendarCodec = {
  columns: [...COLUMNS],
  rolled: false,
  toDocs(table) {
    const rows = [
      ...(table?.months ?? []).map((m, i) => ({ kind: "month", place: i + 1, text: m?.name, row: { days: m?.days } })),
      ...(table?.weekdays ?? []).map((d, i) => ({ kind: "weekday", place: i + 1, text: d?.name, row: {} })),
      ...(table?.seasons ?? []).map((s, i) => ({ kind: "season", place: i + 1, text: s?.name, row: { monthStart: s?.monthStart, monthEnd: s?.monthEnd } })),
      { kind: "year", place: 1, text: "", row: { firstWeekday: table?.firstWeekday } },
    ];
    const results = rows.map(({ kind, place, text, row }, i) => resultData({ part: partOf(kind, place), text: text ?? "", range: [i + 1, i + 1], row: { kind, ...row } }));
    return [{ subKey: null, data: tableData({ name: tableName(CALENDAR_TABLE), formula: dieOf(results.length), results, rolled: false }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    const out = { months: [], weekdays: [], seasons: [] };
    for (const { part, result } of stampedIn(main)) {
      const kind = kindOf(part);
      if (kind === "month") out.months.push({ name: read.text(result), ...readCols(main, result, read, ["days"]) });
      else if (kind === "weekday") out.weekdays.push({ name: read.text(result) });
      else if (kind === "season") out.seasons.push({ name: read.text(result), ...readCols(main, result, read, ["monthStart", "monthEnd"]) });
      else if (kind === "year") Object.assign(out, readCols(main, result, read, ["firstWeekday"]));
    }
    out.daysPerYear = out.months.reduce((n, m) => n + (Number.isInteger(m.days) ? m.days : 0), 0);
    return out;
  },
};

registerCodec(`${CALENDAR_DOC}.${CALENDAR_TABLE}`, calendarCodec);
