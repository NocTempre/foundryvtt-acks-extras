/**
 * The codecs of the `wounds` document (RR pp. 517-528): its eleven wound tables
 * and its scarring table as RollTables of the rules compendium (`table-codecs.mjs`), registered
 * when this file is imported, before `init`. Pure: no Foundry import; a name is
 * localized through `game.i18n` when a codec writes and is the key offline.
 *
 * A wound table is one parent RollTable (`1d20`) and eight band RollTables
 * (`1d6`). The parent's eight results are document results, one per band, each
 * linking its band table; the result's range is the band's d20 edges as
 * `woundBand` reads them from the band's printed label, an open end at
 * `OPEN_END`, and its text is that label, with the band's condition cell in the
 * row column `cond`. A band table's six results are its faces, `part` the face's
 * digit, each holding the cell's text and, in the row column `spans`, the
 * parts the cell states by position (`transforms/wound-cells.mjs`), or, on the
 * two death bands, `death` true where the cell is the death sentinel (a bare
 * string does not fit a `json` column). A band the read marked missing is a
 * parent result with the `missing` column set, no band table and no edges. Scarring is
 * one table that is not rolled: a row for each of its five figures, `part` the
 * figure's key, the figure in the row column `value`.
 *
 * `fromDocs` returns the JSON `lib/wounds.mjs` parses: `head.cells.d1..d6`,
 * `band<n>.{label, cells, spans, min, max}` (`min` and `max` the band's finite
 * edges, null for an open end) and the scarring keys. A band, face or figure
 * whose result or column is gone is absent or blank, never guessed. Where this
 * is stored and why is `docs/lib/DECISIONS.md`, "Wound tables are RollTables,
 * read through their codecs".
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { htmlOf, rangeFor, rangeOf, registerCodec } from "./table-codecs.mjs";
import { MISSING_COLUMN, col, isMissingResult, missingResult, uuidOf } from "./table-shapes.mjs";
import { SCARRING_TABLE, WOUNDS_DOC, WOUND_TABLES } from "./wounds.mjs";
import { WOUND_FACES, woundBand } from "../importer/transforms/wound-cells.mjs";

/** The lang root of the wound tables' names and the scarring rows' labels. */
const WOUND_LANG_PREFIX = `${LANG_PREFIX}.wounds`;

/** The five figures of the scarring table, in the order its rows stand. */
export const SCARRING_KEYS = Object.freeze(["minorsPerNotable", "notablesPerGruesome", "notableImpersonation", "gruesomeIntimidation", "gruesomeOtherReactions"]);

/** What a death band's cell states in place of parts (`transforms/wound-cells.mjs`). */
const DEATH = "death";

/** The bands of a wound table. */
const BANDS = 8;

/** The columns of a wound table: the band's condition cell, a face's stated parts and whether the face is the death sentinel. */
const WOUND_COLUMNS = Object.freeze([col("cond", "string"), col("spans", "json"), col("death", "boolean"), MISSING_COLUMN]);

/** The columns of the scarring table. */
const SCARRING_COLUMNS = Object.freeze([col("value", "integer")]);

/** The localized words of `key`, or the key itself where nothing localizes (offline). */
function say(key, data) {
  const i18n = globalThis.game?.i18n;
  return i18n ? i18n.format(key, data) : key;
}

/** A result's stamped part, or null for a row the import did not write. */
const partOf = (result) => result?.flags?.[MODULE_ID]?.cookbook?.part ?? null;

/** The part as a whole number from 1 to `max`, or null. */
function ordinalOf(result, max) {
  const n = Number(partOf(result));
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}

/** A result's data: its text in `description`, a stamped `part` and the typed `row` values that are present. */
function resultData({ part, text, range, row = {}, extra = {} }) {
  const values = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined && v !== null));
  return { type: "text", range, description: htmlOf(text), ...extra, flags: { [MODULE_ID]: { cookbook: { part }, ...(Object.keys(values).length ? { row: values } : {}) } } };
}

/** A face's stated parts as its row columns: the death sentinel is the `death` flag, anything else the `spans` structure. */
const spansRow = (spans) => (spans === DEATH ? { death: true } : { spans });

/** The codec of one wound table (`tableId` a `WOUND_TABLES` value). */
function woundCodec(tableId) {
  const nameOf = () => say(`${WOUND_LANG_PREFIX}.table.${tableId}`);
  return {
    columns: WOUND_COLUMNS,
    rolled: true,
    toDocs(table, ctx = {}) {
      const name = nameOf();
      const out = [];
      const parent = [];
      for (let i = 1; i <= BANDS; i++) {
        const row = table?.[`band${i}`];
        if (!row || typeof row !== "object") continue;
        if (row.__missing) {
          parent.push(missingResult(String(i)));
          continue;
        }
        const label = String(row.label ?? "");
        const edges = woundBand(label, { first: i === 1, last: i === BANDS });
        if (!edges) throw new Error(`${WOUNDS_DOC}.${tableId} band ${i}: the label does not read as a d20 range`);
        const results = [];
        for (const face of WOUND_FACES) {
          const text = row.cells?.[face];
          if (typeof text !== "string") continue;
          const k = Number(face.slice(1));
          results.push(resultData({ part: String(k), text, range: [k, k], row: spansRow(row.spans?.[face]) }));
        }
        out.push({ subKey: `band${i}`, data: { name: say(`${WOUND_LANG_PREFIX}.bandName`, { table: name, n: i }), formula: "1d6", description: htmlOf(label), results } });
        parent.push({
          ...resultData({ part: String(i), text: label, range: rangeFor(edges.min, edges.max), row: { cond: typeof row.cells?.cond === "string" ? row.cells.cond : null }, extra: { name: label } }),
          type: "document",
          documentUuid: uuidOf(ctx, `band${i}`),
        });
      }
      out.push({ subKey: null, data: { name, formula: "1d20", description: "", results: parent } });
      return out;
    },
    fromDocs(docs, read) {
      const bySub = new Map(docs.map(({ subKey, doc }) => [subKey ?? null, doc]));
      const main = bySub.get(null);
      const table = {};
      const faces = new Set();
      for (const result of main?.results ?? []) {
        const i = ordinalOf(result, BANDS);
        if (i === null) continue;
        if (isMissingResult(main, result, read)) {
          table[`band${i}`] = { __missing: true };
          continue;
        }
        const band = bySub.get(`band${i}`);
        const cells = {};
        const spans = {};
        const cond = read.cell(main, result, "cond");
        if (cond !== null) cells.cond = cond;
        for (const face of band?.results ?? []) {
          const k = ordinalOf(face, WOUND_FACES.length);
          if (k === null) continue;
          faces.add(k);
          cells[`d${k}`] = read.text(face);
          const stated = read.cell(band, face, "death") === true ? DEATH : read.cell(band, face, "spans");
          if (stated !== null) spans[`d${k}`] = stated;
        }
        const { min, max } = rangeOf(result);
        table[`band${i}`] = { label: read.text(result), cells, spans, min, max };
      }
      return { head: { cells: Object.fromEntries([...faces].sort().map((k) => [`d${k}`, String(k)])) }, ...table };
    },
  };
}

/** The codec of the scarring table. */
const scarringCodec = {
  columns: SCARRING_COLUMNS,
  rolled: false,
  toDocs(table) {
    const results = SCARRING_KEYS.map((key, i) => resultData({ part: key, text: say(`${WOUND_LANG_PREFIX}.scar.${key}`), range: [i + 1, i + 1], row: { value: typeof table?.[key] === "number" ? table[key] : null } }));
    return [{ subKey: null, data: { name: say(`${WOUND_LANG_PREFIX}.scarringName`), formula: `1d${SCARRING_KEYS.length}`, description: "", results } }];
  },
  fromDocs(docs, read) {
    const doc = docs.find((d) => (d.subKey ?? null) === null)?.doc;
    const table = {};
    for (const result of doc?.results ?? []) {
      const key = partOf(result);
      if (!SCARRING_KEYS.includes(key)) continue;
      const value = read.cell(doc, result, "value");
      if (value !== null) table[key] = value;
    }
    return table;
  },
};

for (const tableId of Object.values(WOUND_TABLES)) registerCodec(`${WOUNDS_DOC}.${tableId}`, woundCodec(tableId));
registerCodec(`${WOUNDS_DOC}.${SCARRING_TABLE}`, scarringCodec);
