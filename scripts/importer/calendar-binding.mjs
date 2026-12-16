/**
 * Calendar assembly: the raw reads of a book's calendar pages (the months, the
 * week, the holidays that open the seasons and the weekday the year opens on)
 * → the engine-shaped `calendarConfig` table `lib/world-calendar.mjs` turns
 * into a world calendar.
 *
 * Every name and count is the reader's own book's. What this file decides is
 * structure: a month's place in the year is its row's place on the page, the
 * year is as long as its months together, the weekday a year opens on is the
 * one printed over the first day of the first month's lunar table, and a
 * season runs from the month its holiday falls in to the month before the next
 * season's. A season's name is the first word of its holiday's significance,
 * the season the festival turns to. The page prints no leap rule, so none is
 * written. No value ships.
 */
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { getLayer, isMissingRow, PRIORITY } from "../lib/tables.mjs";
import { CALENDAR_DOC, CALENDAR_TABLE, refreshImportedCalendar } from "../lib/world-calendar.mjs";
import { slugLabel } from "./table-extract.mjs";
import { assembledDoc } from "./produces.mjs";

/** The document the raw reads and the assembled table share. */
export const CALENDAR_DOC_ID = CALENDAR_DOC;

/**
 * The engine table this binding assembles, with the raw tables it is read
 * from: the producer list `tools/validate-producers.mjs` checks readers
 * against, and the map `assembledDoc` cites the table by.
 * @public
 */
export const PRODUCES = Object.freeze({
  [CALENDAR_DOC_ID]: { [CALENDAR_TABLE]: ["monthsRaw", "weekdaysRaw", "weekStartRaw", "seasonsRaw"] },
});

/** A raw table's read rows in page order, the placeholders an import leaves for a missing row dropped. */
const rowsOf = (table) => Object.values(table ?? {}).filter((r) => r && typeof r === "object" && !isMissingRow(r));

/** A printed name as text: collapsed whitespace, null when nothing is left. */
const nameOf = (v) => {
  const s = String(v ?? "").replaceAll(/\s+/g, " ").trim();
  return s || null;
};

/**
 * The index of the weekday the first day of the year falls on: the column of
 * the lunar table's first week row whose cell opens with day 1, matched to the
 * week by the column's key, which the table heads with either of a weekday's
 * two printed names. Null when the row or the match is not there.
 */
export function firstWeekdayOf(weekRow, weekdays) {
  if (!weekRow || typeof weekRow !== "object" || isMissingRow(weekRow)) return null;
  const key = Object.entries(weekRow).find(([, cell]) => /^1(?!\d)/.test(String(cell ?? "").trim()))?.[0];
  if (!key) return null;
  const index = weekdays.findIndex((d) => [d.name, d.label].some((n) => n && slugLabel(n) === key));
  return index !== -1 ? index : null;
}

/**
 * The seasons, each from the month its holiday's date names to the month
 * before the next season's (the last wrapping round to the first), as
 * 1-based month ordinals. Empty where any holiday's month is not one of the
 * calendar's or its significance has no word: a season set read in part
 * would misplace the rest.
 */
export function seasonsOf(rows, months) {
  const fold = (s) => String(s ?? "").toLocaleLowerCase();
  const read = [];
  for (const row of rows) {
    const month = nameOf(String(row.date ?? "").replace(/\s*\d.*$/, ""));
    const word = /\p{L}+/u.exec(String(row.significance ?? ""))?.[0];
    const at = month ? months.findIndex((m) => fold(m.name) === fold(month)) : -1;
    if (at < 0 || !word) return [];
    read.push({ name: word, monthStart: at + 1 });
  }
  read.sort((a, b) => a.monthStart - b.monthStart);
  if (new Set(read.map((s) => s.monthStart)).size !== read.length) return [];
  return read.map((s, i) => {
    const next = read[(i + 1) % read.length].monthStart;
    return { ...s, monthEnd: next - 1 >= 1 ? next - 1 : months.length };
  });
}

/**
 * The engine table from the raw ones: `calendarConfig` as `{months: [{name,
 * days}], weekdays: [{name}], firstWeekday, daysPerYear, seasons: [{name,
 * monthStart, monthEnd}]}`, each `name` the classical one the book's own dates
 * are written in; the plain name printed beside it is not kept. Empty
 * when the months, the week or the year's first weekday did not read, or any
 * month or weekday read in part, since such a calendar cannot count a day.
 * Pure.
 */
export function assembleCalendarTables(raw = {}) {
  const months = rowsOf(raw.monthsRaw).map((r) => ({ name: nameOf(r.name), days: r.days }));
  const read = rowsOf(raw.weekdaysRaw).map((r) => ({ name: nameOf(r.name), label: nameOf(r.label) }));
  // A row read in part refuses the whole calendar: without it the year is
  // short, every later month sits one place early and the week's count is off.
  if (!months.length || months.some((m) => !m.name || !Number.isInteger(m.days) || m.days <= 0)) return {};
  if (!read.length || read.some((d) => !d.name)) return {};
  const firstWeekday = firstWeekdayOf(raw.weekStartRaw?.week1, read);
  const weekdays = read.map(({ name }) => ({ name }));
  if (firstWeekday === null) return {};
  const daysPerYear = months.reduce((n, m) => n + m.days, 0);
  const seasons = seasonsOf(rowsOf(raw.seasonsRaw), months);
  return { [CALENDAR_TABLE]: { months, weekdays, firstWeekday, daysPerYear, seasons } };
}

/**
 * Assemble and register, or report nothing assembled. The world's cached
 * projection of the table (`lib/world-calendar.mjs`) is rebuilt after the write,
 * since a re-import that changes nothing raises no write signal.
 */
export async function applyCalendarImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(CALENDAR_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const engine = assembleCalendarTables(doc.tables ?? {});
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(
    assembledDoc(doc, engine, PRODUCES[CALENDAR_DOC_ID]),
    { priority: PRIORITY.WORLD, source: MODULE_ID },
  );
  await refreshImportedCalendar();
  return { assembled: Object.keys(engine) };
}
