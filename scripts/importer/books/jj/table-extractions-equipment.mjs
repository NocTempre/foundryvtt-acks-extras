/**
 * The Judges Journal's table extraction for the `equipment` document that reads
 * the shield usage grid (JJ p. 408): one row per shield form, and for each
 * carry position (equipped dismounted, equipped mounted, strapped on the back,
 * strapped on the front) a cell of lines, plus the Defend action column. Geometry
 * and anchors only; the raw cells stay text, and `importer/transforms/shield-variants.mjs`
 * assembles the typed `shieldVariants` table `scripts/equipment/overlays/shield-variants.mjs`
 * reads. A file here never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * The form keys, in the grid's row order. A key is the generic word for the
 * shape of a shield and is the `shieldVariant` flag's value
 * (`importing/equipment.mjs`); the label that claims its row is the same word.
 */
export const SHIELD_FORM_KEYS = Object.freeze(["auxiliary", "buckler", "crescent", "heater", "kite", "phalanx"]);

/** A carry position's cell: the lines of one wrapped block, joined with spaces. */
const cell = (key, x, w) => ({ key, x, w, row: true, pattern: "raw", joinGap: 1.2 });

/** The counts a sentence may spell out. */
const COUNT_WORDS = Object.freeze({
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
});

/**
 * The Judges Journal's contribution for `equipment`, `{docId: {pages, tables}}`.
 * `shieldVariantsRaw` stores, per form key, the cell text of each carry position
 * (`dismounted`, `mounted`, `back`, `front`) and of the Defend column
 * (`defend`). A row's lines are centred on its label, so the wrapped block is
 * split between neighbours by `wrapRows.centered`.
 */
export const equipmentExtractions = {
  equipment: {
    pages: "JJ 93, 408",
    tables: {
      shieldVariantsRaw: {
        shape: "gridRows",
        printedPage: 408,
        locate: "Shield Usage",
        column: { xMin: 40, xMax: 590, yMin: 118, yMax: 300 },
        labelMaxX: 85,
        rowTol: 3,
        wrapRows: { centered: true, tol: 12 },
        cellColumns: [
          cell("dismounted", 92, 88),
          cell("mounted", 182, 116),
          cell("back", 300, 100),
          cell("front", 402, 96),
          cell("defend", 500, 60),
        ],
        rows: SHIELD_FORM_KEYS.map((key) => ({ key, labelRe: `^${key}$` })),
      },
      // What a dose treats, and what a coat's second and third day do to it.
      poisonUse: {
        shape: "proseValues",
        printedPage: 93,
        locate: "Use of Poison",
        values: [
          { key: "missiles", findRe: "treat\\s+([a-z]+)\\s+arrows", group: 1, words: COUNT_WORDS },
          { key: "darts", findRe: "([a-z]+)\\s+darts\\s*,", group: 1, words: COUNT_WORDS },
          { key: "secondSave", findRe: "second\\s+day\\s*,", take: "signed", span: 60 },
          { key: "secondShare", findRe: "second\\s+day\\s*,", take: "fractionWord", span: 200 },
          { key: "thirdSave", findRe: "third\\s+day\\s*,", take: "signed", span: 60 },
        ],
      },
    },
  },
};
