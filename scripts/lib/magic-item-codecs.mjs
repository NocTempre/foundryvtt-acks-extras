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
 *   arm);
 * - a tail, the inner bands of a d100 printed under an outer face, is a band
 *   whose result links its own rolled table, `<list>.tail<part>`
 *   (`tailedBandList`), so core's Draw follows the link;
 * - the arms grids (`armsArmor` and the rest) are a grid of the seven setting
 *   columns, each a rolled band table on its own die; `captions` and
 *   `armsSettings` are keyed rows holding the printed words.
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
import { BOOK_CODE } from "../importer/books/index.mjs";
import { ARMS_KIND_ID, ARMS_RAW_KEYS, MAGIC_ITEM_DOC_ID, REF_TABLES, SINGLE_LIST_TABLES, declarationsOf } from "../importer/magic-item-binding.mjs";
import { MODULE_ID } from "./constants.mjs";
import { registerCodec } from "./table-codecs.mjs";
import { bySub, col, gridCodec, indexTable, readIndex, readTailedBandList, scalarCodec, subName, tableName, tailedBandList, uuidOf } from "./table-shapes.mjs";

const { units: UNITS } = declarationsOf(BOOK_CODE);

/** Every list id a row may hop to: each list of every book's map, and the shared lists. */
const HOP_IDS = Object.freeze([...new Set(UNITS.flatMap((u) => Object.keys(u.columns).map((column) => `${u.table}.${column}`)))]);

/** The arms grid ids, and the two links a row may carry besides a grid. */
const ARMS_GRIDS = Object.freeze(Object.keys(ARMS_RAW_KEYS));
const ARMS_CODES = Object.freeze([...ARMS_GRIDS, "kind", "name"]);

/** The tables a hopping list can stand in. */
const HOP_TABLES = new Set(UNITS.filter((u) => u.hops).map((u) => u.table));

/** The tables whose rows can link an arms grid: the item lists and the weapon-kind list. */
const ARMS_TABLES = new Set([...REF_TABLES, "weaponKinds"]);

/** The field a treasure map list prints its words in; the other fields it prints are columns. */
const MAP_TEXT = Object.freeze({ contents: "place", clueSpecifics: "detail", clueConcealment: "type", clueCode: "type" });

/** The fields beyond a list's words that some list of the table prints. */
const FIELDS = Object.freeze({ classic: ["cues"], subtables: ["cues"], treasureMaps: ["clues", "content", "obscurity", "text"] });

/** The field a list prints its words in. */
function textKeyOf(table, list) {
  if (ARMS_GRIDS.includes(table)) return "type";
  if (table === "scrollSpellLevels") return "level";
  return table === "treasureMaps" ? MAP_TEXT[list] ?? "item" : "item";
}

/** An `arms` link as its column value: the grid id, `kind` or `name`. */
const encodeArms = (arms) => (arms?.grid ? arms.grid : arms?.kind ? "kind" : arms?.name ? "name" : undefined);

/** A column value as the `arms` link the data holds. */
const decodeArms = (code) => (code === "kind" ? { kind: ARMS_KIND_ID } : code === "name" ? { name: true } : { grid: code });

/** The bands with `arms` stored as its column value, inner bands too. */
const encodeBands = (bands) => {
  const one = (b) => (b?.arms ? { ...b, arms: encodeArms(b.arms) } : b);
  return (bands ?? []).map((b) => (Array.isArray(b?.sub) ? { ...one(b), sub: b.sub.map(one) } : one(b)));
};

/** The columns a table's lists store beside their words. */
function columnsOf(table) {
  return [
    ...(FIELDS[table] ?? []).map((key) => col(key, "string")),
    ...(HOP_TABLES.has(table) ? [col("hop", "choice", HOP_IDS)] : []),
    ...(REF_TABLES.includes(table) ? [col("ref", "string")] : []),
    ...(ARMS_TABLES.has(table) ? [col("arms", "choice", ARMS_CODES)] : []),
  ];
}

/** How a list's bands are written and read: the words, and the typed fields as row columns. */
function bandSpec(table, list) {
  const textKey = textKeyOf(table, list);
  const keys = columnsOf(table).map((c) => c.key).filter((key) => key !== textKey);
  return { text: (b) => b[textKey] ?? "", textKey, cols: keys };
}

/**
 * Whether the list hops: its declaration says so (the map of the book its stamp
 * names, else the shared one), or a row holds a `hop`. With no book to name the
 * declaration only a held `hop` says so.
 */
function hopsOf(table, list, book, bands) {
  const units = UNITS.filter((u) => u.table === table && list in u.columns);
  const unit = book ? (units.find((u) => u.from === book) ?? units.find((u) => u.from === null)) : null;
  const held = bands.some((b) => b.hop != null || (b.sub ?? []).some((s) => s.hop != null));
  return Boolean(unit?.hops) || held;
}

/** The bands as the data holds them: the empty words of a tail's outer band dropped, `arms` a link, `hop` and `ref` restored where the list's kind keeps them. */
function decodeBands(bands, { textKey, hops, refs }) {
  const one = (b, leaf) => {
    const out = { ...b };
    if (out[textKey] === "") delete out[textKey];
    if (out.arms !== undefined) out.arms = decodeArms(out.arms);
    if (hops) out.hop ??= null;
    else if (refs && leaf) out.ref ??= null;
    return out;
  };
  return bands.map((b) => (Array.isArray(b.sub) ? { ...one(b, false), sub: b.sub.map((s) => one(s, true)) } : one(b, true)));
}

/** One list's bands read back from the documents of its table. */
function readList(subs, table, list, read) {
  const spec = bandSpec(table, list);
  const bands = readTailedBandList(subs, list, read, spec, { field: "sub" });
  const book = subs.get(list)?.flags?.[MODULE_ID]?.cookbook?.book;
  const hops = hopsOf(table, list, book, bands);
  return decodeBands(bands, { textKey: spec.textKey, hops, refs: REF_TABLES.includes(table) && !hops });
}

/** The tables of a list's own bands: its tails, then the list. */
function listDocs(name, table, list, bands, ctx) {
  const spec = bandSpec(table, list);
  return tailedBandList({ name, list, bands: encodeBands(bands), band: spec, tailOf: (b) => b.sub, ctx });
}

/**
 * A table of lists or of one list: see the file header.
 * @param {string} tableId
 */
function listsCodec(tableId) {
  const name = tableName(tableId);
  const single = SINGLE_LIST_TABLES.includes(tableId);
  return {
    columns: columnsOf(tableId),
    rolled: true,
    toDocs(table, ctx = {}) {
      if (single) return listDocs(name, tableId, null, table?.bands, ctx);
      const keys = Object.keys(table ?? {}).filter((k) => Array.isArray(table[k]));
      const subs = keys.flatMap((k) => listDocs(subName(name, k), tableId, k, table[k], ctx));
      return [...subs, indexTable({ name, entries: keys.map((key) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
    },
    fromDocs(docs, read) {
      const subs = bySub(docs);
      if (single) return { bands: readList(subs, tableId, null, read) };
      const out = {};
      for (const { part } of readIndex(docs)) out[part] = readList(subs, tableId, part, read);
      return out;
    },
  };
}

const ARMS_BAND = { text: (b) => b.type ?? "", textKey: "type", cols: [] };

const reg = (tableId, codec) => registerCodec(`${MAGIC_ITEM_DOC_ID}.${tableId}`, codec);

for (const tableId of ["classicType", "classic", "heroic", "subtables", "scrollLanguages", "scrollSpellLevels", "treasureMaps", "creatureType", "weaponKinds"]) reg(tableId, listsCodec(tableId));
for (const tableId of ARMS_GRIDS) reg(tableId, gridCodec(tableId, { band: ARMS_BAND, ownDie: true }));
reg("captions", scalarCodec("captions", "string"));
reg("armsSettings", scalarCodec("armsSettings", "string"));
