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
import { CALENDAR_DOC, CALENDAR_TABLE } from "./world-calendar.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { col, dieOf, inOrder, mainOf, partOf as stampOf, readCols, resultData, tableData, tableName } from "./table-shapes.mjs";

/** The kinds of row, in table order. */
export const CALENDAR_KINDS = Object.freeze(["month", "weekday", "season", "year"]);

const COLUMNS = Object.freeze([col("kind", "choice", CALENDAR_KINDS), col("days", "integer"), col("monthStart", "integer"), col("monthEnd", "integer"), col("firstWeekday", "integer")]);

/** The part of the `place`th (1-based) row of a kind. */
const partOf = (kind, place) => `${kind}${place}`;

/** The kind a stamped part names, or null. */
const kindOf = (part) => CALENDAR_KINDS.find((kind) => new RegExp(`^${kind}\\d+$`).test(part)) ?? null;

/**
 * The kind a row the import did not write names, by its `kind` column, or null.
 * Such a row is read only when it is whole (a month with its name and days, a
 * weekday with its name, a season with its name and both places), so a row a
 * Judge is still filling in does not unmake the calendar; a `year` row is the
 * import's alone.
 */
function addedKindOf(doc, result, read) {
  const kind = read.cell(doc, result, "kind");
  const named = read.text(result) !== "";
  const whole =
    kind === "month" ? named && read.cell(doc, result, "days") !== null
    : kind === "weekday" ? named
    : kind === "season" ? named && read.cell(doc, result, "monthStart") !== null && read.cell(doc, result, "monthEnd") !== null
    : false;
  return whole ? kind : null;
}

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
    for (const result of inOrder(main)) {
      const part = stampOf(result);
      const stamped = part !== null;
      const kind = stamped ? kindOf(String(part)) : addedKindOf(main, result, read);
      if (kind === "month") out.months.push({ name: read.text(result), ...readCols(main, result, read, ["days"]) });
      else if (kind === "weekday") out.weekdays.push({ name: read.text(result) });
      else if (kind === "season") out.seasons.push({ name: read.text(result), ...readCols(main, result, read, ["monthStart", "monthEnd"]) });
      else if (kind === "year" && stamped) Object.assign(out, readCols(main, result, read, ["firstWeekday"]));
    }
    out.daysPerYear = out.months.reduce((n, m) => n + (Number.isInteger(m.days) ? m.days : 0), 0);
    return out;
  },
};

registerCodec(`${CALENDAR_DOC}.${CALENDAR_TABLE}`, calendarCodec);
