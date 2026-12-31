// @ts-check
/**
 * The table catalog: each rules document's tables as literal data files
 * (`catalog/<docId>.mjs`), turned into the codecs of `table-codecs.mjs` here and
 * registered when this module is imported, before `init`. Pure: no Foundry
 * import. A data file names a table's shape and its columns; a list that comes
 * from code (the size categories, the condition slots) is named by `$name` in
 * its columns or `choices` and resolved from `VOCAB`. A table whose reading is
 * custom keeps its codec in its feature's `*-codecs.mjs`. The tables whose form
 * follows from their extraction are one generated file, `catalog/derived.mjs`.
 */
import { adaptCodec } from "./derived-adapt.mjs";
import { Collected } from "./derived-columns.mjs";
import { ART_BOOKS } from "../book-art.mjs";
import { MONSTER_TERRAINS } from "./table-ids.mjs";
import { PAGES } from "../judge-pages.mjs";
import { ENCOUNTER_COLUMNS, ENCOUNTER_OUTCOMES, RARITIES } from "../encounter-keys.mjs";
import { SIZES } from "../sizes.mjs";
import { CONDITION_SLOTS } from "../conditions.mjs";
import { WEB_BONUS_SIZES } from "../escape.mjs";
import { registerCodec, registerDerivedCodec } from "../table-codecs.mjs";
import {
  bandListCodec,
  col,
  figureCodec,
  gridCodec,
  gridRowsCodec,
  humanize,
  itemColumn,
  jsonListCodec,
  jsonMapCodec,
  ladderCodec,
  linesCodec,
  listsCodec,
  nullRowsCodec,
  recordCodec,
  recordsCodec,
  scalarCodec,
} from "../table-shapes.mjs";
import { ACCESS_COSTS, isOpenVocab, SELECTION_VOCAB_BY_ABILITY } from "../vocab.mjs";
import acksClassBuilder from "./catalog/acks.classBuilder.mjs";
import acksSelectionVocab from "./catalog/acks.selectionVocab.mjs";
import availability from "./catalog/availability.mjs";
import bookArt from "./catalog/bookArt.mjs";
import capacity from "./catalog/capacity.mjs";
import chargen from "./catalog/chargen.mjs";
import cityTravel from "./catalog/cityTravel.mjs";
import conditions from "./catalog/conditions.mjs";
import construction from "./catalog/construction.mjs";
import creations from "./catalog/creations.mjs";
import creatures from "./catalog/creatures.mjs";
import itemDesign from "./catalog/itemDesign.mjs";
import defenses from "./catalog/defenses.mjs";
import delveEncounters from "./catalog/delveEncounters.mjs";
import demand from "./catalog/demand.mjs";
import devotion from "./catalog/devotion.mjs";
import derived from "./catalog/derived.mjs";
import disguise from "./catalog/disguise.mjs";
import domain from "./catalog/domain.mjs";
import encounters from "./catalog/encounters.mjs";
import equipment from "./catalog/equipment.mjs";
import experience from "./catalog/experience.mjs";
import experiments from "./catalog/experiments.mjs";
import flight from "./catalog/flight.mjs";
import followers from "./catalog/followers.mjs";
import foraging from "./catalog/foraging.mjs";
import forays from "./catalog/forays.mjs";
import fortunes from "./catalog/fortunes.mjs";
import npcs from "./catalog/npcs.mjs";
import formation from "./catalog/formation.mjs";
import gearAccess from "./catalog/gearAccess.mjs";
import harvest from "./catalog/harvest.mjs";
import battles from "./catalog/battles.mjs";
import sieges from "./catalog/sieges.mjs";
import campaigns from "./catalog/campaigns.mjs";
import hijinks from "./catalog/hijinks.mjs";
import incursions from "./catalog/incursions.mjs";
import hitPoints from "./catalog/hitPoints.mjs";
import influence from "./catalog/influence.mjs";
import judgeScreen from "./catalog/judgeScreen.mjs";
import light from "./catalog/light.mjs";
import magicItemTables from "./catalog/magicItemTables.mjs";
import mercantile from "./catalog/mercantile.mjs";
import monsters from "./catalog/monsters.mjs";
import morale from "./catalog/morale.mjs";
import people from "./catalog/people.mjs";
import searching from "./catalog/searching.mjs";
import senate from "./catalog/senate.mjs";
import senses from "./catalog/senses.mjs";
import settlement from "./catalog/settlement.mjs";
import skirmish from "./catalog/skirmish.mjs";
import slavery from "./catalog/slavery.mjs";
import buildings from "./catalog/buildings.mjs";
import realms from "./catalog/realms.mjs";
import sites from "./catalog/sites.mjs";
import towns from "./catalog/towns.mjs";
import stocking from "./catalog/stocking.mjs";
import power from "./catalog/power.mjs";
import survival from "./catalog/survival.mjs";
import throws from "./catalog/throws.mjs";
import travel from "./catalog/travel.mjs";
import treasure from "./catalog/treasure.mjs";
import vagaries from "./catalog/vagaries.mjs";
import voyages from "./catalog/voyages.mjs";
import wages from "./catalog/wages.mjs";
import weaponLists from "./catalog/weaponLists.mjs";
import wearSlots from "./catalog/wearSlots.mjs";
import weather from "./catalog/weather.mjs";
import wounds from "./catalog/wounds.mjs";

/** @typedef {import("../table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("../table-codecs.mjs").Column} Column */
/** @typedef {import("../table-shapes.mjs").BandSpec} BandSpec */

/** @typedef {"string" | "integer" | "number" | "boolean" | "json" | "choice" | "list"} ColumnType */

/** @typedef {`${string}:${ColumnType}` | `${string}`} ColumnSpec a column as `key:type` (the key blank for the one item column of a list of plain values), or `$name` for the columns a code list yields */

/**
 * How a band list's bands are written: `text` the band field whose string is the result's words, `humanText` one whose key is made readable, `textKey` the field the words are read back into.
 * @typedef {{text?: string, humanText?: string, textKey?: string, cols?: string[], nullOpen?: boolean}} BandRow
 */

/** @typedef {{choices?: Record<string, string | string[]>, items?: Record<string, ColumnSpec[]>, pairs?: string[], later?: string[], each?: string}} RowBase `choices` per choice column: its keys, or `$name` for a code list; `items` per list column: the columns each item holds; `pairs` the fields of a record row whose value is `[low, high]`, held as the integer columns `<field>_min` and `<field>_max`; `each` names a code list the `*` of the table id takes in turn */

/** @typedef {RowBase & {shape: "figure", type: "string" | "integer" | "number"}} FigureRow */
/** @typedef {RowBase & {shape: "scalar", type: "string" | "integer" | "number" | "list"}} ScalarRow */
/** @typedef {RowBase & {shape: "record", columns: ColumnSpec[], nullBlank?: boolean}} RecordRow */
/** @typedef {RowBase & {shape: "records", columns: ColumnSpec[], wrap?: string, nullBlank?: boolean, bare?: string}} RecordsRow */
/** @typedef {RowBase & {shape: "rows", columns: ColumnSpec[], optional?: string[]}} RowsRow */
/** @typedef {RowBase & {shape: "gridRows", keyField: string, columns: ColumnSpec[], nullKeys?: string[]}} GridRowsRow */
/** @typedef {RowBase & {shape: "bands", band: BandRow, columns?: ColumnSpec[], wrap?: string, dice?: boolean}} BandsRow `dice` the table holds what the list is rolled with, which is not one die to its last band */
/** @typedef {RowBase & {shape: "grid", band: BandRow, columns?: ColumnSpec[], ownDie?: boolean, leads?: string, indexes?: "rarityByTerrain"}} GridRow `leads` names where its rows lead (`LEADS`), `indexes` the indexes beside it (`INDEXES`) */
/** @typedef {RowBase & {shape: "lines", columns: ColumnSpec[]}} LinesRow */
/** @typedef {RowBase & {shape: "ladder", columns: ColumnSpec[], optional?: string[]}} LadderRow */
/** @typedef {RowBase & {shape: "lists"}} ListsRow */
/** @typedef {RowBase & {shape: "jsonMap"}} JsonMapRow */
/** @typedef {RowBase & {shape: "jsonList"}} JsonListRow */

/** @typedef {FigureRow | ScalarRow | RecordRow | RecordsRow | RowsRow | GridRowsRow | BandsRow | GridRow | LinesRow | LadderRow | ListsRow | JsonMapRow | JsonListRow} TableRow one table of a catalog file */

/** @typedef {{doc: string, tables: Record<string, TableRow>}} DocCatalog a catalog file's default export */

/**
 * Where the rows of a grid lead: the encounter tables of one rules document,
 * joined into the order the encounter procedure reads them in.
 * @type {Record<string, BandSpec["leads"]>}
 */
const LEADS = {
  monsterLevel: ({ level }) => (Number(level) > 0 ? { tableId: "wandering", sub: String(Number(level)) } : null),
  outcome: ({ outcome }, column) => {
    const next = ENCOUNTER_COLUMNS[ENCOUNTER_COLUMNS.indexOf(column) + 1];
    if (outcome === "columnShift") return next ? { tableId: "territory", sub: next } : null;
    if (outcome === "civilized" || outcome === "monster") return { tableId: outcome === "monster" ? "rarity" : "civilized", sub: "" };
    const kind = Object.entries(ENCOUNTER_OUTCOMES).find(([key]) => key === outcome)?.[1];
    return kind && "terrainKind" in kind ? { tableId: "terrainEncounters", sub: kind.terrainKind } : null;
  },
  rarity: ({ rarity }) => (typeof rarity === "string" && rarity ? { tableId: "rarity", sub: byRarity(rarity) } : null),
};

/** The sub-key of the index that splits one rarity by terrain. */
const byRarity = (/** @type {string} */ rarity) => `by${rarity.charAt(0).toUpperCase()}${rarity.slice(1)}`;

/** The indexes written beside a grid, by the name its row gives them. */
const INDEXES = {
  rarityByTerrain: () => Object.fromEntries(RARITIES.map((rarity) => [byRarity(rarity), MONSTER_TERRAINS.map((key) => ({ key, leads: { tableId: `monsters.${key}`, sub: rarity } }))])),
};

/** The slots of a condition's row that are whole numbers, not shares or deltas. */
const WHOLE_SLOTS = new Set(["failDie", "failEdge", "missedDays", "missedWithin"]);

/** The code lists a catalog file names with `$name`, by where it uses them. */
const VOCAB = {
  /** @type {Record<string, () => string[]>} */
  columns: {
    sizeColumns: () => Object.keys(SIZES).map((key) => `${key}:string`),
    conditionSlots: () => [...new Set(Object.values(CONDITION_SLOTS).flat())].map((slot) => `${slot}:${WHOLE_SLOTS.has(slot) ? "integer" : "number"}`),
    webBonusSizes: () => WEB_BONUS_SIZES.map((size) => `sizeBonus${size.charAt(0).toUpperCase()}${size.slice(1)}:integer`),
  },
  /** @type {Record<string, () => string[]>} */
  lists: {
    accessCosts: () => Object.keys(ACCESS_COSTS),
    openFamilies: () => Object.entries(SELECTION_VOCAB_BY_ABILITY).filter(([, vocab]) => isOpenVocab(vocab)).map(([family]) => family),
    monsterTerrains: () => [...MONSTER_TERRAINS],
    bookArtBooks: () => [...ART_BOOKS],
    judgeScreenPages: () => PAGES.map((page) => `p${page}`),
  },
};

/**
 * A code list by name.
 * @param {Record<string, () => string[]>} lists
 * @param {string} name
 * @returns {string[]}
 */
function listNamed(lists, name) {
  const make = lists[name.replace(/^\$/u, "")];
  if (!make) throw new Error(`catalog: no code list "${name}"`);
  return make();
}

/**
 * The columns of a table's `ColumnSpec`s, a `$name` expanded in place.
 * @param {string[] | undefined} specs
 * @param {Record<string, string | string[]> | undefined} choices
 * @param {Record<string, ColumnSpec[]> | undefined} [items] the item columns of each list column
 * @returns {Column[]}
 */
function columnsOf(specs, choices, items) {
  /** @type {Column[]} */
  const out = [];
  for (const spec of specs ?? []) {
    if (spec.startsWith("$")) {
      const make = VOCAB.columns[spec.slice(1)];
      if (!make) throw new Error(`catalog: no column list "${spec}"`);
      out.push(...columnsOf(make(), choices, items));
      continue;
    }
    const [key = "", type = ""] = spec.split(":", 2);
    const kept = choices?.[key];
    const keys = typeof kept === "string" ? listNamed(VOCAB.lists, kept) : kept;
    out.push(col(key, /** @type {ColumnType} */ (type), type === "choice" ? keys : undefined, type === "list" ? itemColumnsOf(items?.[key]) : undefined));
  }
  return out;
}

/**
 * The item columns of a list column.
 * @param {ColumnSpec[] | undefined} specs
 * @returns {Column[]}
 */
function itemColumnsOf(specs) {
  return (specs ?? []).map((spec) => {
    const [key = "", type = ""] = spec.split(":", 2);
    return itemColumn(key, /** @type {ColumnType} */ (type));
  });
}

/**
 * A band list's `BandSpec` from its data.
 * @param {BandRow} band
 * @returns {BandSpec}
 */
function bandOf({ text, humanText, textKey, cols, nullOpen }) {
  /** @type {BandSpec} */
  const spec = {};
  if (text !== undefined) {
    spec.text = (b) => {
      const words = b?.[text];
      return typeof words === "string" ? words : "";
    };
  }
  if (humanText !== undefined) spec.text = (b) => humanize(b?.[humanText]);
  if (textKey !== undefined) spec.textKey = textKey;
  if (cols !== undefined) spec.cols = cols;
  if (nullOpen !== undefined) spec.nullOpen = nullOpen;
  return spec;
}

/**
 * The record a `bare` figure is wrapped as, and read back from.
 * @param {string | undefined} key
 * @returns {{encode?: (value: unknown) => Record<string, unknown>, decode?: (cells: Record<string, unknown>) => unknown, blank?: null}}
 */
const bareOf = (key) => (key === undefined ? {} : { encode: (value) => ({ [key]: value }), decode: (cells) => cells[key], blank: null });

/**
 * Builds the codec of one table from its row.
 * @type {{[S in TableRow["shape"]]: (id: string, row: Extract<TableRow, {shape: S}>) => TableCodec}}
 */
const SHAPES = {
  figure: (id, row) => figureCodec(id, row.type),
  scalar: (id, row) => scalarCodec(id, row.type, row.type === "list" ? itemColumnsOf(row.items?.["value"]) : undefined),
  record: (id, row) => recordCodec(id, { columns: columnsOf(row.columns, row.choices, row.items), nullBlank: row.nullBlank ?? false }),
  records: (id, row) => recordsCodec(id, { columns: columnsOf(row.columns, row.choices, row.items), wrap: row.wrap ?? null, nullBlank: row.nullBlank ?? false, ...bareOf(row.bare) }),
  rows: (id, row) => nullRowsCodec(id, columnsOf(row.columns, row.choices, row.items), row.optional),
  gridRows: (id, row) => gridRowsCodec(id, row.keyField, columnsOf(row.columns, row.choices, row.items), row.nullKeys),
  bands: (id, row) => bandListCodec(id, { band: bandOf(row.band), columns: columnsOf(row.columns, row.choices, row.items), wrap: row.wrap ?? null, dice: row.dice }),
  grid: (id, row) => {
    const leads = row.leads === undefined ? undefined : LEADS[row.leads];
    return gridCodec(id, {
      band: { ...bandOf(row.band), ...(leads ? { leads } : {}) },
      columns: columnsOf(row.columns, row.choices, row.items),
      ownDie: row.ownDie ?? false,
      indexes: row.indexes ? INDEXES[row.indexes]() : {},
    });
  },
  lines: (id, row) => linesCodec(id, columnsOf(row.columns, row.choices, row.items)),
  ladder: (id, row) => ladderCodec(id, columnsOf(row.columns, row.choices, row.items), row.optional),
  lists: (id) => listsCodec(id),
  jsonMap: (id) => jsonMapCodec(id),
  jsonList: (id) => jsonListCodec(id),
};

/**
 * `base` reading and writing each of the row's `pairs` as `[low, high]` over its two integer columns, by the derived tables' own rebuild.
 * @param {string} id
 * @param {TableCodec} base
 * @param {TableRow} row
 * @returns {TableCodec}
 */
function pairedCodec(id, base, row) {
  const into = new Collected();
  for (const field of row.pairs ?? []) into.add([field], "pair");
  const held = new Set(base.columns.map((column) => column.key));
  for (const key of into.columns.keys()) if (!held.has(key)) throw new Error(`catalog: ${id} declares a pair but has no column "${key}"`);
  return adaptCodec(base, { row, adapt: { nest: into.nest, pairs: into.pairs, keyField: null } });
}

/**
 * The codec one catalog row builds for the table `id`.
 * @param {string} id
 * @param {TableRow} row
 * @returns {TableCodec}
 */
export function codecOfRow(id, row) {
  const build = /** @type {((id: string, row: TableRow) => TableCodec) | undefined} */ (SHAPES[row.shape]);
  if (!build) throw new Error(`catalog: ${id} has no shape "${row.shape}"`);
  const base = build(id, row);
  return { ...(row.pairs ? pairedCodec(id, base, row) : base), ...(row.later ? { later: [...row.later] } : {}) };
}

/**
 * Turns catalog files into registered codecs, and answers what they hold.
 */
export class TableCatalog {
  /** @type {Map<string, DocCatalog>} */
  #docs = new Map();

  /**
   * Registers the codec of every table of a catalog file.
   * @param {DocCatalog} catalog
   */
  add(catalog) {
    this.#docs.set(catalog.doc, catalog);
    for (const [key, row] of Object.entries(catalog.tables)) {
      for (const id of idsOf(key, row.each)) registerCodec(`${catalog.doc}.${id}`, codecOfRow(id, row), catalog.doc);
    }
  }

  /** Every document id a catalog file was added for. */
  docIds() {
    return [...this.#docs.keys()];
  }

  /**
   * The ids of the document's tables the catalog registers, `each` expanded.
   * @param {string} docId
   * @returns {string[]}
   */
  tableIds(docId) {
    return Object.entries(this.#docs.get(docId)?.tables ?? {}).flatMap(([key, row]) => idsOf(key, row.each));
  }
}

/**
 * The table ids a catalog key stands for: itself, or one per item of the code list `each` names.
 * @param {string} key
 * @param {string | undefined} each
 * @returns {string[]}
 */
function idsOf(key, each) {
  return each === undefined ? [key] : listNamed(VOCAB.lists, each).map((item) => key.replace("*", item));
}

/** The catalog of this module's rules documents. */
export const tableCatalog = new TableCatalog();

for (const file of [acksClassBuilder, acksSelectionVocab, availability, battles, sieges, bookArt, buildings, capacity, realms, sites, towns, chargen, cityTravel, conditions, construction, creations, creatures, defenses, delveEncounters, demand, devotion, disguise, domain, encounters, equipment, experience, experiments, flight, followers, foraging, forays, fortunes, formation, gearAccess, harvest, campaigns, hijinks, incursions, hitPoints, influence, itemDesign, judgeScreen, light, magicItemTables, mercantile, monsters, morale, npcs, people, power, searching, senate, senses, settlement, skirmish, slavery, stocking, survival, throws, travel, treasure, vagaries, voyages, wages, weaponLists, wearSlots, weather, wounds]) {
  tableCatalog.add(file);
}

/** @typedef {Omit<import("./derived-adapt.mjs").Adapt, "nest"> & {nest: string[][]}} ListedAdapt an `Adapt` as a data file states it: each nested column a list of its record, itself and its path there */

/**
 * The columns a data file lists as nested, by record then column.
 * @param {string[][]} listed
 * @returns {import("./derived-adapt.mjs").Adapt["nest"]}
 */
function nestOf(listed) {
  /** @type {import("./derived-adapt.mjs").Adapt["nest"]} */
  const nest = {};
  for (const [head = "", flat = "", ...path] of listed) nest[head] = { ...nest[head], [flat]: path };
  return nest;
}

for (const [docId, tables] of Object.entries(derived)) {
  for (const [tableId, { row, adapt: { nest, ...held } = { nest: [], pairs: [], keyField: null } }] of Object.entries(tables)) {
    registerDerivedCodec(`${docId}.${tableId}`, adaptCodec(codecOfRow(tableId, row), { row, adapt: { ...held, nest: nestOf(nest) } }), docId);
  }
}
