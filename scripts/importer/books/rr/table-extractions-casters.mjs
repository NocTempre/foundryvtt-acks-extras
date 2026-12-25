// @ts-check
/**
 * The Revised Rulebook's table extraction map for those a market hires by the
 * job, in the `availability` document: the castings for sale with their fees and a caster's
 * day of selling (RR 172), what a healer, a copyist, a translator and a writer
 * charge (RR 170, 172), and a perpetual spell's fees (RR 173). Anchors only:
 * every figure is read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md). A file here never imports another book's folder
 * or `table-extractions.mjs`.
 */

/** The grid's rows: a kind of magic and a spell level, each a label the page prints. */
const SPELL_LEVELS = Array.from("123456", Number);
const SPELL_SERVICE_ROWS = ["divine", "arcane"].flatMap((kind) => SPELL_LEVELS.map((level) => ({ key: `${kind}-${level}`, labelRe: `^${kind}\\s*-\\s*${level}`, set: { kind, level } })));

const price = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });

/** The document's contribution, `{docId: {pages, tables}}`. */
export const castersExtractions = {
  availability: {
    pages: "RR 170, 172-173",
    tables: {
      // The castings a market's spellcasters have for sale a day, and the fee of each.
      spellAvailability: {
        shape: "gridRows",
        printedPage: 172,
        locate: "Spell Availability by",
        column: { xMin: 40, xMax: 560, yMin: 570 },
        labelMaxX: 170,
        leading: [{ key: "costGp", pattern: "int" }],
        marketCells: 6,
        cellPattern: "raw",
        rows: SPELL_SERVICE_ROWS,
        emit: { container: "rows", keyField: "service" },
      },
      // A caster's day of selling: the die and the face that sells, the figure the class and level are taken from, and another faith's fee.
      spellSellingProse: {
        shape: "proseValues",
        printedPage: 172,
        locate: "Selling Spellcasting",
        values: [
          { key: "sellsOn", find: "On a roll", take: "int", span: 8 },
          { key: "dailyMaxFrom", find: "in a day by a caster is", take: "int", span: 8 },
          { key: "saleDie", find: "for each spell he can cast in a day", before: true, take: "dice", span: 8 },
          { key: "otherFaithTimes", find: "opposite alignment, and may charge", take: "times", span: 12 },
        ],
      },
      // What those hired by the job charge for a patient's day or a page, and what a day's care heals.
      careProse: {
        shape: "proseValues",
        printedPage: 170,
        locate: "Copyist (",
        column: { xMin: 296, xMax: 556 },
        values: [
          price("copySp", "copyists charge (\\d+)sp per page"),
          price("healer1Gp", "healer (\\d+)gp\\/day"),
          price("healer2Gp", "physicker (\\d+)gp\\/"),
          price("healer3Gp", "chirurgeon (\\d+)gp\\/day"),
          { key: "careDie", findRe: "regains an extra (\\d+d\\d+)", group: 1, take: "printed" },
        ],
      },
      writerProse: {
        shape: "proseValues",
        printedPage: 172,
        locate: "Selling Spellcasting",
        column: { xMin: 40, xMax: 296 },
        values: [
          price("translateGp", "translators charge (\\d+)gp per page"),
          ...["1", "2", "3", "4"].map((rank) => price(`writer${rank}Gp`, `rank ${rank}, (\\d+)\\s*gp\\/page`)),
        ],
      },
      // What a perpetual spell costs at once and by the month.
      perpetualSpellFees: {
        shape: "gridRows",
        printedPage: 173,
        locate: "Perpetual Spellcasting",
        column: { xMin: 72, xMax: 290, yMin: 296, yMax: 385 },
        labelMaxX: 160,
        cellColumns: [
          { key: "upfrontGp", x: 170, w: 40, row: true, pattern: "int" },
          { key: "monthlyGp", x: 252, w: 35, row: true, pattern: "int" },
        ],
        rows: SPELL_LEVELS.map((level) => ({ key: String(level), labelRe: `^${level}`, set: { level } })),
        emit: { container: "rows", keyField: "id" },
      },
    },
  },
};
