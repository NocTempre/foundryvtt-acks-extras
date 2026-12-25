// @ts-check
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
import { LISTED, MISSING_COLUMN, bySub, col, isMissingResult, missingResult, partOf, say, uuidOf } from "./table-shapes.mjs";
import { SCARRING_TABLE, WOUNDS_DOC, WOUND_TABLES } from "./wounds.mjs";
import { WOUND_FACES, woundBand } from "../importer/transforms/wound-cells.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-codecs.mjs").ResultData} ResultData */
/** @typedef {import("./table-shapes.mjs").SubDoc} SubDoc */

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

/**
 * The part as a whole number from 1 to `max`, or null.
 * @param {{flags?: unknown} | null | undefined} result
 * @param {number} max
 * @returns {number | null}
 */
function ordinalOf(result, max) {
  const n = Number(partOf(result));
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}

/**
 * A result's data: its text in `description`, a stamped `part` and the typed `row` values that are present.
 * @param {{part: string, text: string, range: number[], row?: Record<string, unknown>, extra?: {name?: string}}} spec
 * @returns {ResultData & {type: string, description: string, name?: string}}
 */
function resultData({ part, text, range, row = {}, extra = {} }) {
  const values = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined && v !== null));
  return { type: "text", range, description: htmlOf(text), ...extra, flags: { [MODULE_ID]: { cookbook: { part }, ...(Object.keys(values).length ? { row: values } : {}) } } };
}

/**
 * A face's stated parts as its row columns: the death sentinel is the `death` flag, anything else the `spans` structure.
 * @param {unknown} spans
 * @returns {Record<string, unknown>}
 */
const spansRow = (spans) => (spans === DEATH ? { death: true } : { spans });

/**
 * A stored object's member, or undefined where the value is not one.
 * @param {unknown} value
 * @param {string} key
 * @returns {unknown}
 */
const member = (value, key) => (typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined);

/**
 * A stored member as text: a string or a number as written, anything else blank.
 * @param {unknown} value
 * @param {string} key
 * @returns {string}
 */
function textMember(value, key) {
  const text = member(value, key);
  return typeof text === "string" || typeof text === "number" ? String(text) : "";
}

/**
 * The codec of one wound table (`tableId` a `WOUND_TABLES` value).
 * @param {string} tableId
 * @returns {TableCodec}
 */
function woundCodec(tableId) {
  const nameOf = () => say(`${WOUND_LANG_PREFIX}.table.${tableId}`);
  return {
    columns: [...WOUND_COLUMNS],
    rolled: true,
    toDocs(table, ctx = {}) {
      const name = nameOf();
      const out = [];
      const parent = [];
      for (let i = 1; i <= BANDS; i++) {
        const row = member(table, `band${i}`);
        if (!row || typeof row !== "object") continue;
        if (member(row, "__missing")) {
          parent.push(missingResult(String(i)));
          continue;
        }
        const label = textMember(row, "label");
        const kept = () => (member(row, "min") === undefined ? null : { min: /** @type {number | null} */ (member(row, "min")), max: /** @type {number | null} */ (member(row, "max")) });
        const edges = woundBand(label, { first: i === 1, last: i === BANDS }) ?? kept();
        if (!edges) throw new Error(`${WOUNDS_DOC}.${tableId} band ${i}: the label does not read as a d20 range`);
        const results = [];
        for (const face of WOUND_FACES) {
          const text = member(member(row, "cells"), face);
          if (typeof text !== "string") continue;
          const k = Number(face.slice(1));
          results.push(resultData({ part: String(k), text, range: [k, k], row: spansRow(member(member(row, "spans"), face)) }));
        }
        out.push({ subKey: `band${i}`, data: { name: say(`${WOUND_LANG_PREFIX}.bandName`, { table: name, n: String(i) }), formula: `1d${WOUND_FACES.length}`, description: htmlOf(label), results } });
        const cond = member(member(row, "cells"), "cond");
        parent.push({
          ...resultData({ part: String(i), text: label, range: rangeFor(edges.min, edges.max), row: { cond: typeof cond === "string" ? cond : null }, extra: { name: label } }),
          type: "document",
          documentUuid: uuidOf(ctx, `band${i}`),
        });
      }
      out.push({ subKey: null, data: { name, formula: "1d20", description: "", results: parent } });
      return out;
    },
    /** @param {SubDoc[]} docs */
    fromDocs(docs, read) {
      const subs = bySub(docs);
      const main = subs.get(null);
      /** @type {Record<string, unknown>} */
      const table = {};
      /** @type {Set<number>} */
      const faces = new Set();
      for (const result of main?.results ?? []) {
        const i = ordinalOf(result, BANDS);
        if (i === null) continue;
        if (isMissingResult(main, result, read)) {
          table[`band${i}`] = { __missing: true };
          continue;
        }
        const band = subs.get(`band${i}`);
        /** @type {Record<string, unknown>} */
        const cells = {};
        /** @type {Record<string, unknown>} */
        const spans = {};
        const cond = read.cell(main, result, "cond");
        if (cond !== null) cells["cond"] = cond;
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
    grows: (sub) => (sub === null ? LISTED : null),
    // The new band's range is its own place, for the Judge to retype: a band with no readable range cannot be stored.
    grow(table) {
      const held = typeof table === "object" && table !== null ? table : {};
      for (let i = 1; i <= BANDS; i++) {
        if (member(held, `band${i}`)) continue;
        const cells = Object.fromEntries(WOUND_FACES.map((face) => [face, ""]));
        return { ...held, [`band${i}`]: { label: `${i}-${i}`, cells, spans: {} } };
      }
      return null;
    },
  };
}

/**
 * The codec of the scarring table.
 * @type {TableCodec}
 */
const scarringCodec = {
  columns: [...SCARRING_COLUMNS],
  rolled: false,
  toDocs(table) {
    const results = SCARRING_KEYS.map((key, i) => resultData({ part: key, text: say(`${WOUND_LANG_PREFIX}.scar.${key}`), range: [i + 1, i + 1], row: { value: typeof member(table, key) === "number" ? member(table, key) : null } }));
    return [{ subKey: null, data: { name: say(`${WOUND_LANG_PREFIX}.scarringName`), formula: `1d${SCARRING_KEYS.length}`, description: "", results } }];
  },
  /** @param {SubDoc[]} docs */
  fromDocs(docs, read) {
    const doc = docs.find((d) => (d.subKey ?? null) === null)?.doc;
    /** @type {Record<string, unknown>} */
    const table = {};
    for (const result of doc?.results ?? []) {
      const key = partOf(result);
      if (typeof key !== "string" || !SCARRING_KEYS.includes(key)) continue;
      const value = read.cell(doc, result, "value");
      if (value !== null) table[key] = value;
    }
    return table;
  },
};

for (const tableId of Object.values(WOUND_TABLES)) registerCodec(`${WOUNDS_DOC}.${tableId}`, woundCodec(tableId));
registerCodec(`${WOUNDS_DOC}.${SCARRING_TABLE}`, scarringCodec);
