/**
 * The Revised Rulebook's table extraction map for the `followers` document: the
 * Followers by Class grid (RR p. 334), the two pages of troop type tables
 * (RR pp. 336-337) and the companion level sentence (RR p. 335). Geometry and
 * anchors only: each extraction holds the column positions and the few words it
 * locates on, never a class, a heading or a figure, and
 * `scripts/importer/followers-binding.mjs` assembles the engine tables the
 * follower roll reads. A file here never imports another book's folder or
 * `table-extractions.mjs`. What each cell holds is stated by position in
 * `table-extractions-followers-cells.mjs`, copied into each stored row
 * (`set`) and into the stored window (`emit.merge`).
 */
import { CLASS_SPANS, COMPANION_SPANS, TROOP_SPANS } from "./table-extractions-followers-cells.mjs";

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text, so the page's own rows fix how many are read.
 * Spec `i` carries the `i`th entry of `spans`, which the extractor copies into the stored row.
 */
const labelRun = (prefix, count, spans = []) =>
  Array.from({ length: count }, (_, i) => ({ key: `${prefix}${i + 1}`, labelRe: "\\S", optional: true, ...(spans[i] ? { set: { spans: spans[i] } } : {}) }));

/**
 * The Revised Rulebook's contribution for `followers`, `{docId: {pages, tables}}`;
 * the shared document already reads the arrival level and the platoon size.
 *
 * - `classGrid` keeps each row's class label whole (`keyByLabel`), the
 *   stronghold cell, the followers gained cell and the special rules cell. A
 *   row is centred on its label and its cells wrap over several lines
 *   (`wrapRows.centered`); a class named in small capitals is read whole
 *   (`smallCaps`, `labelGap`).
 * - `troopTypesA` and `troopTypesB` read one page each, because the page
 *   origins differ: every label-zone row is claimed in print order, a group's
 *   heading as a row with no cell and a band's roll range as a row with its
 *   type cell. The map's entry for each row says which it is.
 * - `companionProse` reads the sentence that prints the companion level roll,
 *   as one window after the clause that opens it, the die left to the bands.
 */
export const followersExtractions = {
  followers: {
    pages: "RR 336-337",
    tables: {
      classGrid: {
        shape: "gridRows",
        printedPage: 334,
        locate: "Followers by Class",
        locateBare: true,
        column: { xMin: 40, xMax: 592, yMin: 200 },
        startAfter: "Gained",
        labelMaxX: 140,
        smallCaps: 2,
        labelGap: 1,
        joinGap: 1,
        keyByLabel: true,
        wrapRows: { centered: true, tol: 30 },
        rows: labelRun("class", 40, CLASS_SPANS),
        cellColumns: [
          { key: "stronghold", x: 140, w: 70, pattern: "raw", row: true },
          { key: "gained", x: 210, w: 126, pattern: "raw", row: true },
          { key: "special", x: 338, w: 250, pattern: "raw", row: true },
        ],
      },
      troopTypesA: {
        shape: "gridRows",
        printedPage: 336,
        locate: "ype and Equipment",
        locateBare: true,
        column: { xMin: 40, xMax: 592, yMin: 112 },
        labelMaxX: 110,
        smallCaps: 2,
        labelGap: 1,
        joinGap: 1,
        rows: labelRun("row", 90, TROOP_SPANS.troopTypesA).map((spec) => ({ ...spec, labelPattern: "labelText" })),
        cellColumns: [{ key: "type", x: 112, w: 470, pattern: "raw", row: true }],
      },
      troopTypesB: {
        shape: "gridRows",
        printedPage: 337,
        locate: "ype and Equipment",
        locateBare: true,
        column: { xMin: 40, xMax: 592, yMin: 100, yMax: 310 },
        labelMaxX: 136,
        smallCaps: 2,
        labelGap: 1,
        joinGap: 1,
        rows: labelRun("row", 40, TROOP_SPANS.troopTypesB).map((spec) => ({ ...spec, labelPattern: "labelText" })),
        cellColumns: [{ key: "type", x: 138, w: 440, pattern: "raw", row: true }],
      },
      companionProse: {
        shape: "proseValues",
        printedPage: 335,
        locate: "Apprentices and companions function",
        locateBare: true,
        column: { xMin: 40, xMax: 325 },
        values: [{ key: "levelRoll", findRe: "for\\s*each\\s*companion\\s*to\\s*determine", take: "window", span: 130 }],
        emit: { path: [], merge: { spans: COMPANION_SPANS } },
      },
    },
  },
};
