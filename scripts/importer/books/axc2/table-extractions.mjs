/**
 * The AXIOMS Compendium Vol. 2's table extractions for the `calendar` document:
 * the solar calendar's months, the week, the holidays that open the seasons,
 * and the weekday the first day of the year falls on. Anchors and geometry
 * only. Every name and count is read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `calendar-binding.mjs` assembles the stored
 * rows into the calendar the world may run. Rows are claimed by their place on
 * the page, never by a printed name, and a generic run longer than any table
 * here lets the page decide how many rows there are. A file here never imports
 * another book's folder or `table-extractions.mjs`.
 */

/** Up to `n` rows, each the next one down that carries a label. */
const labelledRun = (n) => Array.from({ length: n }, (_, i) => ({ key: `r${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));

/** Up to `n` rows, each the next one down with an empty label zone and a cell. */
const unlabelledRun = (n) => Array.from({ length: n }, (_, i) => ({ key: `r${i + 1}`, unlabelled: true, optional: true }));

/** The Vol. 2's contribution for `calendar`, `{docId: {pages, tables}}`. */
export const calendarExtractions = {
  calendar: {
    pages: "AXC2 49-50",
    tables: {
      // AXC2 50, the month table: the common name in the label column, the
      // classical name and the month's days beside it, in the year's order.
      // The western equivalents to the right are not read.
      monthsRaw: {
        shape: "gridRows",
        optional: true,
        printedPage: 50,
        locate: "Number of Days",
        locateBare: true,
        column: { xMin: 30, xMax: 375, yMin: 90, yMax: 250 },
        labelMaxX: 165,
        cellColumns: [
          { key: "name", x: 168, w: 130, row: true, pattern: "raw" },
          { key: "days", x: 330, row: true, pattern: "int" },
        ],
        rows: labelledRun(24),
      },
      // AXC2 49, the week: the common name in the label column and the
      // classical name beside it, in the week's printed order. The columns to
      // the right are not read.
      weekdaysRaw: {
        shape: "gridRows",
        optional: true,
        printedPage: 49,
        locate: "DAYS OF THE WEEK",
        column: { xMin: 50, xMax: 245, yMin: 650, yMax: 745 },
        labelMaxX: 150,
        cellColumns: [{ key: "name", x: 152, w: 92, row: true, pattern: "raw" }],
        rows: labelledRun(14),
      },
      // AXC2 49, the holidays table: each festival's date (a month and its
      // days) and its significance, the turn of a season. The festival names
      // in the label column are not read.
      seasonsRaw: {
        shape: "gridRows",
        optional: true,
        printedPage: 49,
        locate: "HOLIDAYS",
        column: { xMin: 420, xMax: 575, yMin: 350, yMax: 425 },
        labelMaxX: 422,
        cellColumns: [
          { key: "date", x: 422, w: 72, row: true, pattern: "raw" },
          { key: "significance", x: 494, w: 80, row: true, pattern: "raw" },
        ],
        rows: unlabelledRun(12),
      },
      // AXC2 50, the first month's lunar table: its header names the
      // weekdays over their columns and its first week row prints the first
      // day under one of them. Only the header and that row are read.
      weekStartRaw: {
        shape: "gridRows",
        optional: true,
        printedPage: 50,
        locate: "Number of Days",
        locateBare: true,
        column: { xMin: 30, xMax: 570, yMin: 258, yMax: 286 },
        labelMaxX: 95,
        headerColumns: { labelRe: "^1\\s*st\\s*month", gap: 10 },
        rows: [{ key: "week1", labelRe: "^1\\s*st\\s*week" }],
      },
    },
  },
};
