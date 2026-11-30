/**
 * The Revised Rulebook's table extraction for the `wages` document that reads the
 * mercenary officers' own grid (RR p. 171, its Officer Characteristics table).
 * Anchors and columns only: the extraction holds the grid's heading, its column
 * positions and the four titles a row opens with, never a figure, and
 * `scripts/henchmen/rules/wages.mjs` reads the stored rows. A file here never
 * imports another book's folder or `table-extractions.mjs`.
 */

/**
 * The Revised Rulebook's contribution for `wages`, `{docId: {tables}}`; the
 * shared `wages` document already cites the page. `mercenaryOfficers` holds one
 * row per title, of which the level and the morale modifier are read. The row
 * keys are the four titles the specialist types name (`officerTitle`),
 * lowercased as the readers find them; the grid's other columns have no reader.
 * A level's ordinal suffix is a run of its own set above the line, and the
 * nearest-run rule leaves it out.
 */
export const henchmenExtractions = {
  wages: {
    tables: {
      mercenaryOfficers: {
        shape: "gridRows",
        printedPage: 171,
        locate: "Mercenary Officer Characteristics",
        column: { yMin: 650 },
        labelMaxX: 150,
        cellColumns: [
          { key: "level", x: 175, row: true, pattern: "intDash" },
          { key: "moraleModifier", x: 379, row: true, pattern: "intDash" },
        ],
        rows: [
          { key: "lieutenant", labelRe: "^lieutenant" },
          { key: "captain", labelRe: "^captain" },
          { key: "colonel", labelRe: "^colonel" },
          { key: "general", labelRe: "^general" },
        ],
        emit: { container: "rows", keyField: "title" },
      },
    },
  },
};
