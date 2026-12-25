// @ts-check
/**
 * The codecs of the `magicItemTables` document's engine tables as RollTables of
 * the rules compendium (`table-codecs.mjs`), registered when this file is
 * imported, before `init`. Pure: no Foundry import. A page read (`*Raw`) is not
 * an engine table and stays in the setting.
 *
 * Shapes, all built from `table-shapes.mjs`:
 * - a table of lists (`classic`, `heroic`, `subtables`, `scrollSpellLevels`,
 *   `treasureMaps`) is an index that is not rolled and one rolled table per list
 *   on a die of its own, `part` the list's key; a table of one list
 *   (`SINGLE_LIST_TABLES`, the list `bands`) is that list's rolled table itself;
 * - a band's words are its result's description, under the field the list
 *   prints them in (`item`, `level`, `type`, a treasure map list's first field),
 *   its other printed fields string columns, and `hop`, `ref` and `arms` typed
 *   columns: `hop` a choice over every list id any book's map declares, `ref`
 *   the cookbook entry id, `arms` a choice over the arms grids and the two
 *   links `kind` (the weapon-kind list) and `name` (the row's noun names the
 *   arm); `holds` is what a scroll or a map holds, `mask` the list that hides a
 *   clue and `notArcane` a language no arcane scroll is written in;
 * - a tail, the inner bands of a d100 printed under an outer face, is a band
 *   whose result links its own rolled table, `<list>.tail<part>`
 *   (`tailedBandList`), so core's Draw follows the link;
 * - the arms grids (`armsArmor` and the rest) are a grid of the seven setting
 *   columns, each a rolled band table on its own die. `captions` and
 *   `armsSettings` are catalog rows (`rules/catalog/magicItemTables.mjs`).
 *
 * Whether a list hops is not stored. The data holds a `hop` key (null where the
 * row named no list) on every band of a hopping list, and `chain-logic.mjs`
 * reads the key's presence, so `fromDocs` restores it from the list's own
 * declaration: the list stamp's `book` picks the map that declared it
 * (`declarationsOf`), and a list that declaration does not name hops only where
 * a row holds a `hop`. A tail's outer band carries `hop: null` on a hopping
 * list; a band of a non-hopping list of `REF_TABLES` carries `ref`, null where
 * the row linked no entry, and a tail's outer band none. No null is stored.
 *
 * `fromDocs` returns the JSON `magic-items/roll-service.mjs` reads. Where this
 * is stored and why is `docs/lib/DECISIONS.md`, "Magic-item tables are RollTables
 * with derived hops".
 */
import { MAGIC_ITEM_DOC_ID, REF_TABLES, SINGLE_LIST_TABLES, declarationsOf } from "../importer/magic-item-binding.mjs";
import { ARMS_KIND_ID, ARMS_RAW_KEYS } from "../importer/transforms/arms-grids.mjs";
import { MODULE_ID } from "./constants.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { LISTED, bySub, col, gridCodec, indexTable, readIndex, readTailedBandList, subName, tableName, tailListOf, tailedBandList, uuidOf, withBand, withKey, withMember } from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-codecs.mjs").Column} Column */
/** @typedef {import("./table-codecs.mjs").CodecContext} CodecContext */
/** @typedef {import("./table-codecs.mjs").CodecDoc} CodecDoc */
/** @typedef {import("./table-codecs.mjs").Reader} Reader */
/** @typedef {import("./table-shapes.mjs").Band} Band */
/** @typedef {import("./table-shapes.mjs").BandRow} BandRow */
/** @typedef {import("./table-shapes.mjs").BandSpec} BandSpec */
/** @typedef {import("./table-shapes.mjs").DocLike} DocLike */

/**
 * One declaration of a table's lists: `from` the book whose map declared it, null for a shared table.
 * @typedef {{from: string | null, table: string, hops: string | null, whole: boolean, columns: Record<string, unknown>}} ListUnit
 */

/** @type {ListUnit[]} */
const UNITS = declarationsOf().units;

/**
 * A band field's words: a string or a number as text, anything else none.
 * @param {Band} band
 * @param {string} key
 * @returns {string}
 */
function wordsAt(band, key) {
  const words = band?.[key];
  return typeof words === "string" || typeof words === "number" ? String(words) : "";
}

/** Every list id a row may hop to: each list of every book's map, and the shared lists. */
const HOP_IDS = Object.freeze([...new Set(UNITS.flatMap((u) => Object.keys(u.columns).map((column) => `${u.table}.${column}`)))]);

/** The arms grid ids, and the two links a row may carry besides a grid. */
const ARMS_GRIDS = Object.freeze(Object.keys(ARMS_RAW_KEYS));
const ARMS_CODES = Object.freeze([...ARMS_GRIDS, "kind", "name"]);

/** The tables a hopping list can stand in. */
const HOP_TABLES = new Set(UNITS.filter((u) => u.hops).map((u) => u.table));

/** The tables whose rows can link an arms grid: the item lists and the weapon-kind list. */
const ARMS_TABLES = new Set([...REF_TABLES, "weaponKinds"]);

/** The tables whose non-hopping lists hold item rows that can link an entry. */
const REF_SET = new Set(/** @type {readonly string[]} */ (REF_TABLES));

/** The tables that are one list. */
const SINGLE_SET = new Set(/** @type {readonly string[]} */ (SINGLE_LIST_TABLES));

/**
 * The field a treasure map list prints its words in; the other fields it prints are columns.
 * @type {Readonly<Record<string, string>>}
 */
const MAP_TEXT = Object.freeze({ contents: "place", clueSpecifics: "detail", clueConcealment: "type", clueCode: "type" });

/**
 * The fields beyond a list's words that some list of the table prints.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const FIELDS = Object.freeze({ classic: ["cues"], subtables: ["cues"], treasureMaps: ["clues", "content", "obscurity", "text"] });

/**
 * An `arms` link as the data holds it.
 * @typedef {{grid?: string, kind?: string, name?: boolean}} Arms
 */

/**
 * The field a list prints its words in.
 * @param {string} table
 * @param {string | null} list
 * @returns {string}
 */
function textKeyOf(table, list) {
  if (ARMS_GRIDS.includes(table)) return "type";
  if (table === "scrollSpellLevels") return "level";
  if (table !== "treasureMaps") return "item";
  return (list === null ? undefined : MAP_TEXT[list]) ?? "item";
}

/**
 * An `arms` link as its column value: the grid id, `kind` or `name`.
 * @param {unknown} arms
 * @returns {unknown}
 */
function encodeArms(arms) {
  if (!isRecord(arms)) return undefined;
  if (arms["grid"]) return arms["grid"];
  if (arms["kind"]) return "kind";
  return arms["name"] ? "name" : undefined;
}

/**
 * A column value as the `arms` link the data holds.
 * @param {string} code
 * @returns {Arms}
 */
function decodeArms(code) {
  if (code === "kind") return { kind: ARMS_KIND_ID };
  return code === "name" ? { name: true } : { grid: code };
}

/**
 * A table member read as a list of bands, or null where it is no list.
 * @param {unknown} held
 * @returns {Band[] | null}
 */
function bandsOf(held) {
  if (!Array.isArray(held)) return null;
  /** @type {unknown[]} */
  const list = held;
  return /** @type {Band[]} */ (list);
}

/**
 * The bands with `arms` stored as its column value, inner bands too.
 * @param {Band[] | null | undefined} bands
 * @returns {Band[]}
 */
const encodeBands = (bands) => {
  /** @param {Band} b */
  const one = (b) => (b?.["arms"] ? { ...b, arms: encodeArms(b["arms"]) } : b);
  return (bands ?? []).map((b) => {
    const sub = bandsOf(b?.["sub"]);
    return sub ? { ...one(b), sub: sub.map(one) } : one(b);
  });
};

/**
 * The columns a table's lists store beside their words.
 * @param {string} table
 * @returns {Column[]}
 */
function columnsOf(table) {
  return [
    ...(FIELDS[table] ?? []).map((key) => col(key, "string")),
    ...(REF_SET.has(table) ? [col("holds", "json")] : []),
    ...(table === "treasureMaps" ? [col("mask", "choice", ["clueCode", "clueConcealment"])] : []),
    ...(table === "scrollLanguages" ? [col("notArcane", "boolean")] : []),
    ...(HOP_TABLES.has(table) ? [col("hop", "choice", [...HOP_IDS])] : []),
    ...(REF_SET.has(table) ? [col("ref", "string")] : []),
    ...(ARMS_TABLES.has(table) ? [col("arms", "choice", [...ARMS_CODES])] : []),
  ];
}

/**
 * How a list's bands are written and read: the words, and the typed fields as row columns.
 * @param {string} table
 * @param {string | null} list
 * @returns {BandSpec & {textKey: string}}
 */
function bandSpec(table, list) {
  const textKey = textKeyOf(table, list);
  const keys = columnsOf(table).map((c) => c.key).filter((key) => key !== textKey);
  return { text: (b) => wordsAt(b, textKey), textKey, cols: keys };
}

/**
 * Whether the list hops: its declaration says so (the map of the book its stamp
 * names, else the shared one), or a row holds a `hop`. With no book to name the
 * declaration only a held `hop` says so.
 * @param {string} table
 * @param {string | null} list
 * @param {string | undefined} book
 * @param {BandRow[]} bands
 * @returns {boolean}
 */
function hopsOf(table, list, book, bands) {
  const units = UNITS.filter((u) => u.table === table && list !== null && list in u.columns);
  const unit = book ? (units.find((u) => u.from === book) ?? units.find((u) => u.from === null)) : null;
  const held = bands.some((b) => b["hop"] != null || (bandsOf(b["sub"]) ?? []).some((s) => s?.["hop"] != null));
  return Boolean(unit?.hops) || held;
}

/**
 * The bands as the data holds them: the empty words of a tail's outer band dropped, `arms` a link, `hop` and `ref` restored where the list's kind keeps them.
 * @param {Band[]} bands
 * @param {{textKey: string, hops: boolean, refs: boolean}} kind
 * @returns {BandRow[]}
 */
function decodeBands(bands, { textKey, hops, refs }) {
  /**
   * @param {Band} b
   * @param {boolean} leaf
   * @returns {BandRow}
   */
  const one = (b, leaf) => {
    const { [textKey]: words, ...rest } = b ?? {};
    /** @type {BandRow} */
    const out = words === "" ? rest : { ...b };
    const arms = out["arms"];
    if (typeof arms === "string") out["arms"] = decodeArms(arms);
    if (hops) out["hop"] ??= null;
    else if (refs && leaf) out["ref"] ??= null;
    return out;
  };
  return bands.map((b) => {
    const sub = bandsOf(b?.["sub"]);
    return sub ? { ...one(b, false), sub: sub.map((s) => one(s, true)) } : one(b, true);
  });
}

/**
 * The cookbook book a list's table document is stamped with.
 * @param {DocLike | undefined} doc
 * @returns {string | undefined}
 */
function bookOf(doc) {
  const flags = doc?.flags;
  const scope = isRecord(flags) ? flags[MODULE_ID] : null;
  const cookbook = isRecord(scope) ? scope["cookbook"] : null;
  const book = isRecord(cookbook) ? cookbook["book"] : null;
  return typeof book === "string" ? book : undefined;
}

/**
 * One list's bands read back from the documents of its table.
 * @param {Map<string | null, DocLike>} subs
 * @param {string} table
 * @param {string | null} list
 * @param {Reader} read
 * @returns {BandRow[]}
 */
function readList(subs, table, list, read) {
  const spec = bandSpec(table, list);
  const bands = readTailedBandList(subs, list, read, spec, { field: "sub" });
  const hops = hopsOf(table, list, bookOf(subs.get(list)), bands);
  return decodeBands(bands, { textKey: spec.textKey, hops, refs: REF_SET.has(table) && !hops });
}

/**
 * The tables of a list's own bands: its tails, then the list.
 * @param {string} name
 * @param {string} table
 * @param {string | null} list
 * @param {Band[] | null | undefined} bands
 * @param {CodecContext} ctx
 * @returns {CodecDoc[]}
 */
function listDocs(name, table, list, bands, ctx) {
  const spec = bandSpec(table, list);
  return tailedBandList({ name, list, bands: encodeBands(bands), band: spec, tailOf: (b) => bandsOf(b?.["sub"]), ctx });
}

/**
 * A table of lists or of one list: see the file header.
 * @param {string} tableId
 * @returns {TableCodec}
 */
function listsCodec(tableId) {
  const name = tableName(tableId);
  const single = SINGLE_SET.has(tableId);
  return {
    columns: columnsOf(tableId),
    rolled: true,
    later: ["holds", "mask", "notArcane"],
    /**
     * @param {unknown} table
     * @param {CodecContext} [ctx]
     */
    toDocs(table, ctx = {}) {
      const held = isRecord(table) ? table : {};
      if (single) return listDocs(name, tableId, null, bandsOf(held["bands"]), ctx);
      const keys = Object.keys(held).filter((k) => Array.isArray(held[k]));
      const subs = keys.flatMap((k) => listDocs(subName(name, k), tableId, k, bandsOf(held[k]), ctx));
      return [...subs, indexTable({ name, entries: keys.map((key) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
    },
    fromDocs(docs, read) {
      const subs = bySub(docs);
      if (single) return { bands: readList(subs, tableId, null, read) };
      /** @type {Record<string, BandRow[]>} */
      const out = {};
      for (const { part } of readIndex(docs)) out[part] = readList(subs, tableId, part, read);
      return out;
    },
    // A tail under a band grows by core's own row, which the band reader takes.
    grows(sub) {
      if (sub === null) return single ? LISTED : { keyed: true, keys: [...new Set(UNITS.filter((u) => u.table === tableId).flatMap((u) => Object.keys(u.columns)))] };
      return single || tailListOf(sub) !== null ? null : LISTED;
    },
    grow(table, key, sub) {
      const held = isRecord(table) ? table : {};
      const more = (/** @type {string | null} */ list) => withBand(held[list ?? "bands"], { [textKeyOf(tableId, list)]: "" });
      if (single) return { ...held, bands: more(null) };
      return sub === null ? withKey(held, key, []) : withMember(held, sub, more(sub));
    },
  };
}

/** @type {BandSpec} */
const ARMS_BAND = { text: (b) => wordsAt(b, "type"), textKey: "type", cols: [] };

/**
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const reg = (tableId, codec) => {
  registerCodec(`${MAGIC_ITEM_DOC_ID}.${tableId}`, codec);
};

for (const tableId of ["classicType", "classic", "heroic", "subtables", "scrollLanguages", "scrollSpellLevels", "treasureMaps", "creatureType", "weaponKinds"]) reg(tableId, listsCodec(tableId));
for (const tableId of ARMS_GRIDS) reg(tableId, gridCodec(tableId, { band: ARMS_BAND, ownDie: true }));
