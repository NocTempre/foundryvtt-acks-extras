// @ts-check
/**
 * The shared builders of the table codecs (`encounter-codecs.mjs`,
 * `people-codecs.mjs`): the few shapes an imported table is one of, as pure
 * functions over `table-codecs.mjs`' document data. Foundry-free.
 *
 * - A *band list* is rows with a range (`{min, max, ...}`): a result each, the
 *   edges its `range`, an open end at `OPEN_END`.
 * - *Keyed rows* are one result per key: `part` the key, the range its
 *   ordinal, the figures in typed row columns.
 * - An *index* is a table of document results, one per sub-table, `part` the
 *   sub-table's key. A grid is an index that is not rolled plus a rolled band
 *   table per column.
 * - A *tail* is a band whose result is a document result linking a rolled
 *   table of inner bands, so core's Draw follows the link. Its sub-key is
 *   `<list>.tail<part>` (`tailKeyOf`), the band's place and never a printed
 *   figure.
 *
 * The factories at the foot (`gridCodec`, `listsCodec`, `scalarCodec`,
 * `recordsCodec`, `recordCodec`, `rowListCodec`, `bandListCodec`) build the
 * codecs most tables are.
 *
 * A key the page's own words fold to is never a `part`: such a row's part is
 * `hash36` of what identifies it and the words sit in a `nameKey` column.
 * Whether a blank figure is null or absent in the data is fixed per field by
 * the codec that reads it (`put`); no null is stored in a row.
 *
 * A row the import could not read (`{__missing: true}`, `isMissingRow`) is kept
 * marked, never dropped: it is a result of the row's place whose `missing`
 * column is set (`MISSING_COLUMN`, `missingResult`), outside every die, and it
 * reads back as `{__missing: true}`, so a reader can say which row did not read.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { MISSING_KEY, htmlOf, rangeFor, rangeOf } from "./table-codecs.mjs";

/** @typedef {import("./table-codecs.mjs").Column} Column */
/** @typedef {import("./table-codecs.mjs").ResultData} ResultData */
/** @typedef {import("./table-codecs.mjs").CodecDoc} CodecDoc */
/** @typedef {import("./table-codecs.mjs").CodecContext} CodecContext */
/** @typedef {import("./table-codecs.mjs").Reader} Reader */
/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */

/** @typedef {Record<string, unknown>} Row typed values by column key */

/** @typedef {{name?: string, flags?: unknown, results?: Iterable<ResultData>}} DocLike a table document, or the data of one */

/** @typedef {ResultData & {type: string, name?: string, weight?: number}} ResultOut a result as `resultData` writes it */

/** @typedef {{subKey?: string | null, doc: DocLike}} SubDoc */

/** @typedef {{min?: number | null, max?: number | null} & Record<string, unknown>} BandRow a band of imported table JSON, or one a codec reads back */

/** @typedef {BandRow | null | undefined} Band a band as imported; a missing one is tolerated */

/**
 * What `resultData` writes a result from.
 * @typedef {object} ResultSpec
 * @property {string | number} part
 * @property {string | number | null | undefined} [text]
 * @property {(number | null)[]} range
 * @property {Row | undefined} [row]
 * @property {string | undefined} [name]
 * @property {string | undefined} [link]
 * @property {number | undefined} [weight]
 */

/** The lang root of every codec column's label: `ACKS-LIB.tableColumn.<key>`. */
export const TABLE_COLUMN_PREFIX = `${LANG_PREFIX}.tableColumn`;

/**
 * A codec column whose label is the lang key of its own key.
 * @param {string} key
 * @param {"string"|"integer"|"number"|"boolean"|"choice"|"json"} type
 * @param {string[]} [choices] for a `choice` column
 * @returns {Column}
 */
export const col = (key, type, choices) => ({ key, label: `${TABLE_COLUMN_PREFIX}.${key}`, type, ...(choices ? { choices: [...choices] } : {}), blank: true });

/**
 * "classPercentages" → "Class Percentages"; digits keep their place.
 * @param {unknown} s
 * @returns {string}
 */
export const humanize = (s) =>
  String(s)
    .replaceAll(/(?<before>[a-z0-9])(?<after>[A-Z])/gu, "$<before> $<after>")
    .replaceAll(/[._]+/gu, " ")
    .replaceAll(/\b\w/gu, (c) => c.toUpperCase());

/**
 * A table's name from its id, and a sub-table's from its key: the id made
 * readable, `<table> — <sub>`.
 * @param {string} tableId
 * @param {string|null} [sub]
 * @returns {string}
 */
export const tableName = (tableId, sub = null) => (sub ? `${humanize(tableId)} — ${humanize(sub)}` : humanize(tableId));

/**
 * A sub-table's name under its parent's name.
 * @param {string} parent
 * @param {string} sub
 * @returns {string}
 */
export const subName = (parent, sub) => `${parent} — ${humanize(sub)}`;

/** @returns {{i18n?: {format: (key: string, data?: Record<string, string>) => string}} | null | undefined} the game as a bare runtime has it */
const bareGame = () => (typeof game === "undefined" ? undefined : game);

/**
 * The localized words of `key`, or the key itself where nothing localizes (offline).
 * @param {string} key
 * @param {Record<string, string>} [data]
 * @returns {string}
 */
export function say(key, data) {
  const i18n = bareGame()?.i18n;
  return i18n ? i18n.format(key, data) : key;
}

/**
 * `1d<n>`, never below one face.
 * @param {number} n
 * @returns {string}
 */
export const dieOf = (n) => `1d${Math.max(1, Math.trunc(n) || 0)}`;

/**
 * One result's data: its text in `description`, its stamped `part`, the typed
 * `row` values that are set (null and undefined are not stored) and, for a
 * `link` (a document uuid), a document result pointing at it.
 * @param {ResultSpec} spec
 * @returns {ResultOut}
 */
export function resultData({ part, text = "", range, row = {}, name, link, weight }) {
  const values = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined && v !== null));
  return {
    type: link ? "document" : "text",
    range,
    description: htmlOf(text),
    ...(name !== undefined ? { name } : {}),
    ...(link ? { documentUuid: link } : {}),
    ...(weight !== undefined ? { weight } : {}),
    flags: { [MODULE_ID]: { cookbook: { part: String(part) }, ...(Object.keys(values).length ? { row: values } : {}) } },
  };
}

/**
 * One table's data. `rolled` is the document's own switch, which `toDocsOf`
 * keeps; leave it out for the codec's. `description` is plain text.
 * @param {{name: string, formula: string, results: ResultData[], rolled?: boolean | undefined, description?: string}} spec
 * @returns {CodecDoc["data"]}
 */
export const tableData = ({ name, formula, results, rolled, description = "" }) => ({
  name,
  formula,
  description: description ? htmlOf(description) : "",
  results,
  ...(rolled === undefined ? {} : { flags: { [MODULE_ID]: { rolled } } }),
});

/** The column that marks a result as the place of a row the import could not read. */
export const MISSING_COLUMN = col(MISSING_KEY, "boolean");

/**
 * The result that keeps a row the import could not read: its `part` the row's
 * place, no words, the `missing` column set, and a range no die reaches (`[0, 0]`)
 * so a draw never lands on it.
 * @param {string|number} part
 * @returns {ResultOut}
 */
export const missingResult = (part) => resultData({ part, range: [0, 0], row: { missing: true } });

/**
 * Whether a result keeps a missing row; `read` is a reader from `makeReader`, `doc` the table document.
 * @param {DocLike | null | undefined} doc
 * @param {ResultData | null | undefined} result
 * @param {Reader} read
 * @returns {boolean}
 */
export const isMissingResult = (doc, result, read) => read.cell(doc, result, MISSING_KEY) === true;

/**
 * A result's stamped part, or null for a result the import did not write.
 * @param {{flags?: unknown} | null | undefined} result
 * @returns {unknown}
 */
export function partOf(result) {
  const flags = result?.flags;
  const own = isRecord(flags) ? flags[MODULE_ID] : undefined;
  const cookbook = isRecord(own) ? own["cookbook"] : undefined;
  return (isRecord(cookbook) ? cookbook["part"] : undefined) ?? null;
}

/**
 * A result's stamped part as text, or null for a result the import did not write.
 * @param {{flags?: unknown} | null | undefined} result
 * @returns {string | null}
 */
const partKeyOf = (result) => (partOf(result) === null ? null : String(partOf(result)));

/**
 * @param {ResultData} a
 * @param {ResultData} b
 * @returns {number}
 */
const byRange = (a, b) => (a.range?.[0] ?? 0) - (b.range?.[0] ?? 0) || (a.range?.[1] ?? 0) - (b.range?.[1] ?? 0);

/**
 * A document's results in table order: by range, never by the order storage returned them.
 * @param {DocLike | null | undefined} doc
 * @returns {ResultData[]}
 */
export const inOrder = (doc) => [...(doc?.results ?? [])].sort(byRange);

/**
 * A document's stamped results as `{part, result}`, in table order. A result with no part is the Judge's and names no key.
 * @param {DocLike | null | undefined} doc
 * @returns {{part: string, result: ResultData}[]}
 */
export const stampedIn = (doc) =>
  inOrder(doc).flatMap((result) => {
    const part = partKeyOf(result);
    return part === null ? [] : [{ part, result }];
  });

/**
 * The documents of a table by sub-key (`null` for the main).
 * @param {SubDoc[] | null | undefined} docs
 * @returns {Map<string | null, DocLike>}
 */
export function bySub(docs) {
  /** @type {Map<string | null, DocLike>} */
  const subs = new Map();
  for (const { subKey, doc } of docs ?? []) subs.set(subKey ?? null, doc);
  return subs;
}

/**
 * The main document of a table's documents.
 * @param {SubDoc[] | null | undefined} docs
 * @returns {DocLike | undefined}
 */
export const mainOf = (docs) => bySub(docs).get(null);

/**
 * The uuid a result links a sub-table by, from the codec context; offline, a world RollTable id made of the sub-table's key.
 * @param {CodecContext | null | undefined} ctx
 * @param {string} key
 * @returns {string}
 */
export const uuidOf = (ctx, key) => ctx?.uuidFor?.(key) ?? `RollTable.${ctx?.idFor?.(key) ?? key}`;

/**
 * Sets `out[key]` to a read value: a null read leaves the key absent, or sets null where `nullBlank`.
 * @param {Row} out
 * @param {string} key
 * @param {unknown} value
 * @param {boolean} [nullBlank]
 * @returns {Row}
 */
export function put(out, key, value, nullBlank = false) {
  if (value !== null && value !== undefined) out[key] = value;
  else if (nullBlank) out[key] = null;
  return out;
}

/**
 * The values of `keys` read from a result through the document's own columns, as `put` stores them.
 * @param {DocLike | null | undefined} doc
 * @param {ResultData | null | undefined} result
 * @param {Reader} read
 * @param {string[]} keys
 * @param {boolean} [nullBlank]
 * @returns {Row}
 */
export function readCols(doc, result, read, keys, nullBlank = false) {
  /** @type {Row} */
  const out = {};
  for (const key of keys) put(out, key, read.cell(doc, result, key), nullBlank);
  return out;
}

/**
 * The values of `keys` taken from a data object.
 * @param {Row | null | undefined} data
 * @param {string[]} keys
 * @returns {Row}
 */
export const pick = (data, keys) => Object.fromEntries(keys.map((k) => [k, data?.[k]]));

/**
 * Throws when two parts of one table are the same: a re-import matches rows by part, and one would be lost.
 * @param {string} tableId
 * @param {ResultData[]} results
 */
export function assertUniqueParts(tableId, results) {
  const seen = new Set();
  for (const r of results) {
    const part = String(partOf(r));
    if (seen.has(part)) throw new Error(`${tableId}: two rows share the part "${part}"`);
    seen.add(part);
  }
}

/* ------------------------- band lists ------------------------- */

/**
 * How a band list's rows are written and read.
 * @typedef {object} BandSpec
 * @property {(band: Band) => string} [text] a band's words, its `description`
 * @property {string} [textKey] the band field `read.text` fills
 * @property {string[]} [cols] the band's typed fields, each a row column
 * @property {boolean} [nullOpen] an open end is `null` in the data, not absent
 * @property {boolean} [nullCols] a blank typed field is `null` in the data, not absent
 */

/**
 * The results of a band list: one each, `part` its place in the list.
 * @param {Band[] | null | undefined} bands
 * @param {BandSpec} spec
 * @returns {ResultOut[]}
 */
export const bandResults = (bands, spec) =>
  (bands ?? []).map((b, i) => resultData({ part: i + 1, text: spec.text ? spec.text(b) : "", range: rangeFor(b?.min, b?.max), row: pick(b, spec.cols ?? []) }));

/**
 * The band list a document holds, in table order.
 * @param {DocLike | null | undefined} doc
 * @param {Reader} read
 * @param {BandSpec} spec
 * @returns {BandRow[]}
 */
export function readBands(doc, read, spec) {
  return inOrder(doc).map((result) => {
    const { min, max } = rangeOf(result);
    /** @type {BandRow} */
    const band = {};
    if (min !== null || spec.nullOpen) band.min = min;
    if (max !== null || spec.nullOpen) band.max = max;
    if (spec.textKey) band[spec.textKey] = read.text(result);
    return { ...band, ...readCols(doc, result, read, spec.cols ?? [], spec.nullCols) };
  });
}

/**
 * The face a band list is rolled on: its furthest finite edge.
 * @param {Band[] | null | undefined} bands
 * @returns {number}
 */
export const topOf = (bands) => Math.max(1, ...(bands ?? []).map((b) => Number(b?.max ?? b?.min) || 0));

/* ------------------------- tails ------------------------- */

/**
 * The sub-key of the tail the band at `part` links: `<list>.tail<part>`, or `tail<part>` where the list is the table's only one.
 * @param {string | null | undefined} list
 * @param {string | number} part
 * @returns {string}
 */
export const tailKeyOf = (list, part) => `${list ? `${list}.` : ""}tail${part}`;

/**
 * The list a tail sub-key belongs to (`<list>.tail<part>`), or null for a key that is no tail or a tail of the table's only list.
 * @param {string | null | undefined} subKey
 * @returns {string | null}
 */
export const tailListOf = (subKey) => /^(?<list>.+)\.tail\d+$/u.exec(subKey ?? "")?.groups?.["list"] ?? null;

/**
 * A band list whose bands may carry a tail: each band `tailOf` answers an array
 * for is a document result linking its own rolled sub-table of the inner bands
 * (`uuidOf(ctx, tailKeyOf(list, part))`), `part` the band's place; the rest are
 * text results as in `bandResults`. Tails come first, as a codec's sub-tables do.
 * @param {object} args
 * @param {string} args.name the list table's name
 * @param {string|null} [args.list] the list's sub-key; null where the list is the codec's main table
 * @param {Band[] | null | undefined} args.bands
 * @param {BandSpec} args.band how an outer band is written
 * @param {(band: Band) => Band[]|null|undefined} args.tailOf a band's inner bands, or none
 * @param {BandSpec | undefined} [args.tailBand] how an inner band is written; defaults to `band`
 * @param {CodecContext} [args.ctx] the codec context (`uuidFor`, `idFor`)
 * @returns {CodecDoc[]} each tail, then the list's own table
 */
export function tailedBandList({ name, list = null, bands, band, tailOf, tailBand = band, ctx = {} }) {
  /** @type {CodecDoc[]} */
  const tails = [];
  const results = (bands ?? []).map((b, i) => {
    const part = i + 1;
    const spec = { part, text: band.text ? band.text(b) : "", range: rangeFor(b?.min, b?.max), row: pick(b, band.cols ?? []) };
    const inner = tailOf(b);
    if (!Array.isArray(inner)) return resultData(spec);
    const subKey = tailKeyOf(list, part);
    const tailName = subName(name, `tail ${part}`);
    tails.push({ subKey, data: tableData({ name: tailName, formula: dieOf(topOf(inner)), results: bandResults(inner, tailBand) }) });
    return resultData({ ...spec, name: spec.text || tailName, link: uuidOf(ctx, subKey) });
  });
  return [...tails, { subKey: list, data: tableData({ name, formula: dieOf(topOf(bands)), results }) }];
}

/**
 * Reads a list `tailedBandList` wrote: its bands in table order, each band
 * whose result links a tail table of its place carrying that tail's bands under
 * `field`. A result the import did not write, or one that no longer links, names
 * no tail, so a tail table left behind by a re-import is not read.
 * @param {Map<string|null, DocLike>} subs the codec's documents by sub-key (`bySub(docs)`)
 * @param {string|null|undefined} list the list's sub-key
 * @param {Reader} read a reader from `makeReader`
 * @param {BandSpec} band
 * @param {{tailBand?: BandSpec | undefined, field?: string | undefined}} [options]
 * @returns {BandRow[]}
 */
export function readTailedBandList(subs, list, read, band, { tailBand = band, field = "tail" } = {}) {
  const doc = subs.get(list ?? null);
  const results = inOrder(doc);
  return readBands(doc, read, band).map((b, i) => {
    const part = partKeyOf(results[i]);
    const tail = part === null || !results[i]?.documentUuid ? undefined : subs.get(tailKeyOf(list, part));
    return tail ? { ...b, [field]: readBands(tail, read, tailBand) } : b;
  });
}

/* ------------------------- indexes ------------------------- */

/**
 * The index of a set of sub-tables: one document result per entry, `part` the
 * entry's key, linking the sub-table `uuidFor` names for it. Not rolled unless
 * `rolled` says so.
 * @param {object} args
 * @param {string} args.name
 * @param {{key: string, text?: string, range?: number[], row?: Row}[]} args.entries
 * @param {(key: string) => string} args.uuidFor
 * @param {boolean} [args.rolled]
 * @param {string} [args.formula]
 * @returns {CodecDoc}
 */
export function indexTable({ name, entries, uuidFor, rolled = false, formula }) {
  const results = entries.map((e, i) => {
    const text = e.text ?? humanize(e.key);
    return resultData({ part: e.key, text, range: e.range ?? [i + 1, i + 1], row: e.row, name: text, link: uuidFor(e.key) });
  });
  return { subKey: null, data: tableData({ name, formula: formula ?? dieOf(entries.length), results, rolled }) };
}

/**
 * Reads an index: its stamped entries in table order, each with the sub-table
 * document it links by key. An entry whose sub-table is gone is left out.
 * @param {SubDoc[] | null | undefined} docs
 * @returns {{part: string, result: ResultData, sub: DocLike | undefined, main: DocLike | undefined}[]}
 */
export function readIndex(docs) {
  const subs = bySub(docs);
  const main = subs.get(null);
  return stampedIn(main).flatMap(({ part, result }) => (subs.has(part) ? [{ part, result, sub: subs.get(part), main }] : []));
}

/* ------------------------- keyed rows ------------------------- */

/**
 * Keyed rows: one result per entry, `part` its key, the range its ordinal, the
 * text the key made readable unless the entry gives its own.
 * @param {{key: string, text?: string, row?: Row}[]} entries
 * @returns {ResultOut[]}
 */
export const keyedResults = (entries) => entries.map((e, i) => resultData({ part: e.key, text: e.text ?? humanize(e.key), range: [i + 1, i + 1], row: e.row }));

/* ------------------------- codec factories ------------------------- */

/**
 * A table's JSON read by key: an object itself, an array by its indexes, anything else empty.
 * @param {unknown} table
 * @returns {Record<string, unknown>}
 */
function keyedOf(table) {
  if (isRecord(table)) return table;
  if (!Array.isArray(table)) return {};
  /** @type {unknown[]} */
  const members = table;
  return Object.fromEntries(members.entries());
}

/**
 * The members of a table's JSON that are lists, by key.
 * @param {unknown} table
 * @returns {[string, unknown[]][]}
 */
function listMembers(table) {
  /** @type {[string, unknown[]][]} */
  const found = [];
  for (const [key, held] of Object.entries(keyedOf(table))) if (Array.isArray(held)) found.push([key, held]);
  return found;
}

/**
 * The list a table's JSON holds, or none where it holds no list.
 * @param {unknown} held
 * @returns {unknown[]}
 */
const listOf = (held) => (Array.isArray(held) ? held : []);

/**
 * A record of a table's JSON, or null where the member is no record.
 * @param {unknown} held
 * @returns {Row | null}
 */
const recordOf = (held) => (isRecord(held) ? held : null);

/**
 * A grid: an index that is not rolled, one document result per column, and one
 * rolled band table per column. `band` reads each column's rows; the die is the
 * set's furthest band over every column, or the column's own with `ownDie`.
 * @param {string} tableId
 * @param {{band: BandSpec, columns?: Column[], ownDie?: boolean}} args
 * @returns {TableCodec}
 */
export function gridCodec(tableId, { band, columns = [], ownDie = false }) {
  const name = tableName(tableId);
  return {
    columns,
    rolled: true,
    /**
     * @param {unknown} table
     * @param {CodecContext} [ctx]
     */
    toDocs(table, ctx = {}) {
      const lists = listMembers(table).map(([key, list]) => ({ key, bands: /** @type {Band[]} */ (list) }));
      const top = topOf(lists.flatMap(({ bands }) => bands));
      const subs = lists.map(({ key, bands }) => ({ subKey: key, data: tableData({ name: subName(name, key), formula: dieOf(ownDie ? topOf(bands) : top), results: bandResults(bands, band) }) }));
      return [...subs, indexTable({ name, entries: lists.map(({ key }) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
    },
    fromDocs(docs, read) {
      /** @type {Record<string, Row[]>} */
      const out = {};
      for (const { part, sub } of readIndex(docs)) out[part] = readBands(sub, read, band);
      return out;
    },
  };
}

/**
 * A set of lists of text: an index that is not rolled and one rolled table per
 * list on a die of its own length, a result per entry by ordinal.
 * @param {string} tableId
 * @returns {TableCodec}
 */
export function listsCodec(tableId) {
  const name = tableName(tableId);
  return {
    columns: [],
    rolled: true,
    /**
     * @param {unknown} table
     * @param {CodecContext} [ctx]
     */
    toDocs(table, ctx = {}) {
      const lists = listMembers(table).map(([key, list]) => ({ key, texts: /** @type {(string | number | null | undefined)[]} */ (list) }));
      const subs = lists.map(({ key, texts }) => ({
        subKey: key,
        data: tableData({ name: subName(name, key), formula: dieOf(texts.length), results: texts.map((text, i) => resultData({ part: i + 1, text, range: [i + 1, i + 1] })) }),
      }));
      return [...subs, indexTable({ name, entries: lists.map(({ key }) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
    },
    fromDocs(docs, read) {
      /** @type {Record<string, string[]>} */
      const out = {};
      for (const { part, sub } of readIndex(docs)) out[part] = inOrder(sub).map((r) => read.text(r));
      return out;
    },
  };
}

/**
 * Keyed rows holding one figure each, in the column `value`; not rolled.
 * @param {string} tableId
 * @param {"string"|"integer"|"number"} type
 * @returns {TableCodec}
 */
export function scalarCodec(tableId, type) {
  const name = tableName(tableId);
  return {
    columns: [col("value", type)],
    rolled: false,
    /** @param {unknown} table */
    toDocs(table) {
      const entries = Object.entries(keyedOf(table)).map(([key, value]) => ({ key, row: { value } }));
      return [{ subKey: null, data: tableData({ name, formula: dieOf(entries.length), results: keyedResults(entries) }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      /** @type {Row} */
      const out = {};
      for (const { part, result } of stampedIn(main)) out[part] = read.cell(main, result, "value");
      return out;
    },
  };
}

/**
 * Keyed rows holding several typed figures each; not rolled. `wrap` names the
 * key the keyed object sits under in the table JSON; `encode` turns a record
 * into the row's figures and `decode` the read figures into a record.
 * @param {string} tableId
 * @param {object} args
 * @param {Column[]} args.columns
 * @param {string | null} [args.wrap]
 * @param {boolean} [args.nullBlank] a blank figure is null in the data, not absent
 * @param {(record: unknown) => Row} [args.encode] given the record as the table JSON holds it: a fee or a wage is a bare figure
 * @param {(cells: Row) => unknown} [args.decode]
 * @returns {TableCodec}
 */
export function recordsCodec(tableId, { columns, wrap = null, nullBlank = false, encode, decode = (cells) => cells }) {
  const name = tableName(tableId);
  const keys = columns.map((c) => c.key);
  const toRow = encode ?? ((record) => pick(recordOf(record), keys));
  return {
    columns,
    rolled: false,
    /** @param {unknown} table */
    toDocs(table) {
      const data = wrap ? keyedOf(table)[wrap] : table;
      const entries = Object.entries(keyedOf(data)).map(([key, record]) => ({ key, row: toRow(record ?? {}) }));
      return [{ subKey: null, data: tableData({ name, formula: dieOf(entries.length), results: keyedResults(entries), rolled: false }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      /** @type {Row} */
      const out = {};
      for (const { part, result } of stampedIn(main)) out[part] = decode(readCols(main, result, read, keys, nullBlank));
      return wrap ? { [wrap]: out } : out;
    },
  };
}

/**
 * One row of typed figures, the table JSON the record itself (`{dice, avg}`);
 * not rolled. A figure that is blank reads absent, or null with `nullBlank`.
 * @param {string} tableId
 * @param {{columns: Column[], nullBlank?: boolean}} args
 * @returns {TableCodec}
 */
export function recordCodec(tableId, { columns, nullBlank = false }) {
  const name = tableName(tableId);
  const keys = columns.map((c) => c.key);
  return {
    columns,
    rolled: false,
    /** @param {unknown} table */
    toDocs(table) {
      return [{ subKey: null, data: tableData({ name, formula: dieOf(1), results: keyedResults([{ key: "1", text: "", row: pick(keyedOf(table), keys) }]) }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      const first = stampedIn(main)[0];
      return first ? readCols(main, first.result, read, keys, nullBlank) : {};
    },
  };
}

/**
 * A list of typed rows, `{<key>: [...]}`, one result each by ordinal; not
 * rolled. The order of the rows is the table's.
 * @param {string} tableId
 * @param {object} args
 * @param {Column[]} args.columns
 * @param {string} [args.key] the key the list sits under in the table JSON; `rows` by default
 * @param {boolean} [args.nullBlank]
 * @returns {TableCodec}
 */
export function rowListCodec(tableId, { columns, key = "rows", nullBlank = false }) {
  const name = tableName(tableId);
  const keys = columns.map((c) => c.key);
  return {
    columns,
    rolled: false,
    /** @param {unknown} table */
    toDocs(table) {
      const entries = listOf(keyedOf(table)[key]).map((record, i) => ({ key: String(i + 1), text: "", row: pick(recordOf(record), keys) }));
      return [{ subKey: null, data: tableData({ name, formula: dieOf(entries.length), results: keyedResults(entries) }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      return { [key]: stampedIn(main).map(({ result }) => readCols(main, result, read, keys, nullBlank)) };
    },
  };
}

/**
 * One rolled band list. `wrap` names the key the bands sit under in the table
 * JSON (the bare array where absent). With `tail`, a band it names an inner
 * list for is a link to that list's own table (`tailedBandList`), and the read
 * puts the inner bands back under `tail.field`.
 * @param {string} tableId
 * @param {object} args
 * @param {BandSpec} args.band
 * @param {Column[]} [args.columns]
 * @param {string | null} [args.wrap]
 * @param {{of: (band: Band) => Band[]|null|undefined, band?: BandSpec | undefined, field?: string | undefined} | null} [args.tail]
 * @returns {TableCodec}
 */
export function bandListCodec(tableId, { band, columns = [], wrap = null, tail = null }) {
  const name = tableName(tableId);
  return {
    columns,
    rolled: true,
    /**
     * @param {unknown} table
     * @param {CodecContext} [ctx]
     */
    toDocs(table, ctx = {}) {
      const bands = /** @type {Band[]} */ (listOf(wrap ? keyedOf(table)[wrap] : table));
      if (tail) return tailedBandList({ name, bands, band, tailOf: tail.of, tailBand: tail.band, ctx });
      return [{ subKey: null, data: tableData({ name, formula: dieOf(topOf(bands)), results: bandResults(bands, band) }) }];
    },
    fromDocs(docs, read) {
      const bands = tail ? readTailedBandList(bySub(docs), null, read, band, { tailBand: tail.band, field: tail.field }) : readBands(mainOf(docs), read, band);
      return wrap ? { [wrap]: bands } : bands;
    },
  };
}

/* ------------------------- shapes the catalog names ------------------------- */

/**
 * One row holding one figure; the table data is the bare figure, 0 included, and a blanked cell reads null.
 * @param {string} tableId
 * @param {"string"|"integer"|"number"} type
 * @returns {TableCodec}
 */
export function figureCodec(tableId, type) {
  const row = recordCodec(tableId, { columns: [col("value", type)] });
  return {
    ...row,
    /** @param {unknown} figure */
    toDocs: (figure, ctx) => row.toDocs({ value: figure }, ctx),
    fromDocs(docs, read) {
      const cells = row.fromDocs(docs, read);
      return (isRecord(cells) ? cells["value"] : undefined) ?? null;
    },
  };
}

/** The columns of an entry that is anything JSON holds: a figure, a record or a list under `value`, a bare string under `text` (a `json` column never holds a bare string). */
const ENTRY_COLUMNS = [col("value", "json"), col("text", "string")];

/**
 * The cells of one entry.
 * @param {unknown} entry
 * @returns {Row}
 */
const entryRow = (entry) => (typeof entry === "string" ? { text: entry } : { value: entry });

/**
 * The entry a row's cells hold.
 * @param {Row} cells
 * @returns {unknown}
 */
const entryOf = (cells) => cells["text"] ?? cells["value"];

/**
 * The rows list a row-list codec read back.
 * @param {unknown} read
 * @returns {unknown[]}
 */
const rowsOfRead = (read) => {
  const rows = isRecord(read) ? read["rows"] : undefined;
  return Array.isArray(rows) ? rows : [];
};

/**
 * A keyed map whose values are anything JSON holds: a row per key, the value in `value` or, as a string, in `text`.
 * @param {string} tableId
 * @returns {TableCodec}
 */
export const jsonMapCodec = (tableId) => recordsCodec(tableId, { columns: ENTRY_COLUMNS, encode: entryRow, decode: entryOf });

/**
 * A list of anything JSON holds: a row per entry in order, the entry in `value` or, as a string, in `text`.
 * @param {string} tableId
 * @returns {TableCodec}
 */
export function jsonListCodec(tableId) {
  const rows = rowListCodec(tableId, { columns: ENTRY_COLUMNS });
  return {
    ...rows,
    /** @param {unknown} list */
    toDocs: (list, ctx) => rows.toDocs({ rows: (Array.isArray(list) ? list : []).map(entryRow) }, ctx),
    fromDocs: (docs, read) => rowsOfRead(rows.fromDocs(docs, read)).map((cells) => entryOf(isRecord(cells) ? cells : {})),
  };
}

/**
 * A bare list of typed rows (the table data is the array itself), a row per entry; blank cells read null, absent where `optional` names the key.
 * @param {string} tableId
 * @param {Column[]} columns
 * @param {string[]} [optional]
 * @returns {TableCodec}
 */
export function ladderCodec(tableId, columns, optional = []) {
  const rows = nullRowsCodec(tableId, columns, optional);
  return {
    ...rows,
    /** @param {unknown} list */
    toDocs: (list, ctx) => rows.toDocs({ rows: Array.isArray(list) ? list : [] }, ctx),
    fromDocs: (docs, read) => rowsOfRead(rows.fromDocs(docs, read)),
  };
}

/**
 * `{rows: [...]}` with null cells; a key the page marked on some rows only (`optional`) reads absent where it is blank.
 * @param {string} tableId
 * @param {Column[]} columns
 * @param {string[]} [optional]
 * @returns {TableCodec}
 */
export function nullRowsCodec(tableId, columns, optional = []) {
  const rows = rowListCodec(tableId, { columns, nullBlank: true });
  if (optional.length === 0) return rows;
  return {
    ...rows,
    fromDocs(docs, read) {
      const out = rows.fromDocs(docs, read);
      const held = rowsOfRead(out);
      if (!isRecord(out) || !Array.isArray(out["rows"])) return out;
      return { ...out, rows: held.map((row) => (isRecord(row) ? Object.fromEntries(Object.entries(row).filter(([key, value]) => !(optional.includes(key) && value === null))) : row)) };
    },
  };
}

/**
 * `{rows: [...]}`, a row per line in the page's order, each keyed by `keyField`.
 * A key the extraction left null is null in the data only where `nullKeys`
 * names it, and absent elsewhere; a missing line carries its key alone.
 * @param {string} tableId
 * @param {string} keyField
 * @param {Column[]} columns
 * @param {string[]} [nullKeys]
 * @returns {TableCodec}
 */
export function gridRowsCodec(tableId, keyField, columns, nullKeys = []) {
  const keys = new Set(columns.map((c) => c.key));
  const base = rowListCodec(tableId, { columns: [...columns, col(MISSING_KEY, "boolean")], nullBlank: true });
  return {
    ...base,
    /**
     * @param {unknown} table
     * @param {CodecContext} ctx
     */
    toDocs: (table, ctx) => base.toDocs({ rows: rowsOfRead(table).map((row) => (isRecord(row) && row["__missing"] ? { [keyField]: row[keyField], missing: true } : row)) }, ctx),
    fromDocs(docs, read) {
      return {
        rows: rowsOfRead(base.fromDocs(docs, read)).filter(isRecord).map(({ missing, ...cells }) => {
          if (missing) return { [keyField]: cells[keyField], __missing: true };
          return Object.fromEntries(Object.entries(cells).filter(([key, value]) => !(value === null && keys.has(key) && !nullKeys.includes(key))));
        }),
      };
    },
  };
}

/**
 * Keyed rows, a row per line of the table, a missing line marked: `{__missing: true}` is a row with the `missing` column set and nothing else.
 * @param {string} tableId
 * @param {Column[]} columns
 * @returns {TableCodec}
 */
export function linesCodec(tableId, columns) {
  const keys = columns.map((c) => c.key);
  return recordsCodec(tableId, {
    columns: [...columns, col(MISSING_KEY, "boolean")],
    encode: (record) => {
      const held = isRecord(record) ? record : {};
      return held["__missing"] ? { missing: true } : Object.fromEntries(keys.map((k) => [k, held[k]]));
    },
    decode: ({ missing, ...cells }) => (missing ? { __missing: true } : cells),
  });
}

/**
 * A row key as the text of a part: a string or a figure as it is.
 * @param {unknown} key
 * @returns {string}
 */
const keyText = (key) => (typeof key === "string" || typeof key === "number" ? String(key) : "");

/**
 * A grid kept one result per printed cell, the key of its row and the key of
 * its column in typed columns of the result, so no column word is a codec's own.
 * The `columns` are the row key's, the column key's, then the cell's: one column
 * of a `value`, the positions of a `tuple`, the keys of a `record`; a `label`
 * column, where the row has one, holds the row's label. The table JSON is
 * `{rows: [{<row key column>: key, <column key>: cell, ...}]}`, or with `keyed`
 * `{<row key>: {label, <column key>: cell}}`. A blank cell is still a result,
 * so every column is on every row; a row the import could not read is one
 * result with `missing` set. A result with no key in its columns (a row an older
 * shape held, or one the Judge added) is not read.
 * @param {string} tableId
 * @param {object} args
 * @param {Column[]} args.columns
 * @param {"value" | "tuple" | "record"} [args.form]
 * @param {boolean} [args.keyed]
 * @param {string[]} [args.nullKeys] a `record` key that reads null, not absent, where blank
 * @returns {TableCodec}
 */
export function cellsCodec(tableId, { columns, form = "value", keyed = false, nullKeys = [] }) {
  const name = tableName(tableId);
  const [rowColumn, colColumn, ...rest] = columns;
  if (!rowColumn || !colColumn) throw new Error(`cells ${tableId}: a row key column and a column key column are needed`);
  const rowField = rowColumn.key;
  const colField = colColumn.key;
  const labelled = rest.some((c) => c.key === "label");
  const cellKeys = rest.map((c) => c.key).filter((key) => key !== "label");
  /**
   * @param {unknown} cell
   * @returns {Row}
   */
  const cellRow = (cell) => {
    if (form === "value") return { [cellKeys[0] ?? "value"]: cell };
    const list = listOf(cell);
    const held = recordOf(cell) ?? {};
    return Object.fromEntries(cellKeys.map((key, i) => [key, form === "tuple" ? list[i] : held[key]]));
  };
  /**
   * @param {Row} cells
   * @returns {unknown}
   */
  const cellOf = (cells) => {
    const values = cellKeys.map((key) => cells[key]);
    if (form === "value") return values[0] ?? null;
    if (values.every((v) => v === undefined)) return null;
    if (form === "tuple") return values.map((v) => v ?? null);
    return Object.fromEntries(cellKeys.flatMap((key, i) => {
      if (values[i] !== undefined) return [[key, values[i]]];
      return nullKeys.includes(key) ? [[key, null]] : [];
    }));
  };
  return {
    columns: [...columns, MISSING_COLUMN],
    rolled: false,
    /** @param {unknown} table */
    toDocs(table) {
      const held = keyedOf(table);
      /** @type {[unknown, Row][]} */
      const lines = keyed
        ? Object.entries(held).map(([key, line]) => [key, recordOf(line) ?? {}])
        : listOf(held["rows"]).map((line) => [recordOf(line)?.[rowField], recordOf(line) ?? {}]);
      const entries = lines.flatMap(([key, line]) => {
        if (key === undefined || key === null) return [];
        const id = keyText(key);
        const base = { [rowField]: key, ...(labelled ? { label: line["label"] } : {}) };
        if (line["__missing"]) return [{ key: id, row: { ...base, missing: true } }];
        return Object.entries(line)
          .filter(([field]) => field !== rowField && field !== "label" && field !== "__missing")
          .map(([field, cell]) => ({ key: `${id}.${field}`, row: { ...base, [colField]: field, ...cellRow(cell) } }));
      });
      const results = keyedResults(entries);
      assertUniqueParts(tableId, results);
      return [{ subKey: null, data: tableData({ name, formula: dieOf(entries.length), results, rolled: false }) }];
    },
    fromDocs(docs, read) {
      const main = mainOf(docs);
      /** @type {Map<string, Row>} */
      const rows = new Map();
      for (const { result } of stampedIn(main)) {
        const key = read.cell(main, result, rowField);
        if (key === null || key === undefined || key === "") continue;
        const id = keyText(key);
        if (isMissingResult(main, result, read)) {
          rows.set(id, keyed ? { __missing: true } : { [rowField]: key, __missing: true });
          continue;
        }
        const field = read.cell(main, result, colField);
        if (typeof field !== "string" || field === "") continue;
        const row = rows.get(id) ?? (keyed ? {} : { [rowField]: key });
        if (labelled) put(row, "label", read.cell(main, result, "label"));
        row[field] = cellOf(readCols(main, result, read, cellKeys));
        rows.set(id, row);
      }
      return keyed ? Object.fromEntries(rows) : { rows: [...rows.values()] };
    },
  };
}
