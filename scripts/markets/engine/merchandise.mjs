/* global game, Item, ui, CONFIG */
/**
 * The merchandise catalogue: the goods the markets trade, read from the
 * `acks-extras.merchandise` Items and, where a world holds none, from the
 * imported `mercantile.merchandiseTypes` table.
 *
 * Three layers merge per key, the last winning: the table rows, the library's
 * compendium items, then the world's own Items. A Judge adds or overrides a
 * good by making a world Item with that key. The catalogue is a plain-data
 * snapshot, cached until a merchandise Item is created, changed or deleted
 * (`merchandise-module.mjs` drops it);
 * the compendium half is loaded by `primeMerchandiseCatalog` (at `ready`),
 * because a pack's documents are read asynchronously and the readers here are
 * synchronous.
 */
import { MODULE_ID, LANG, MERCHANDISE_TYPE } from "../constants.mjs";
import { merchandiseLabel } from "../config.mjs";
import { DEMAND_COLUMN_KEYS, MARKET_CLASS_COUNT, MERCHANDISE_KEYS, merchandiseTierOf } from "../merchandise-keys.mjs";
import { isMissingRow, citeOf, optTable } from "../../lib/tables.mjs";
import { loadIds, openPacks } from "../../lib/library.mjs";
import { hasCapability } from "../../lib/capabilities.mjs";
import { demandCategory, demandSource, ownDemand, trueDemand } from "../rules/demand.mjs";
import { marketSets, refuseSay } from "../rules.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

/** The good whose tariff and season follow the printed procedure for staple food. */
const STAPLE_KEY = "grainVegetables";

/** Where a catalogue row was read from. */
export const CATALOG_SOURCE = Object.freeze({ world: "world", compendium: "compendium", table: "table" });

/** A JSON-safe copy: a data model's `toObject()` or a plain object, either way detached. */
const plain = (value) => JSON.parse(JSON.stringify(value?.toObject?.() ?? value ?? null));

const num = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replaceAll(",", ""));
  return Number.isFinite(n) ? n : null;
};

/** The empty demand layer: every column present, none printed. */
const blankEnvironment = () => Object.fromEntries(DEMAND_COLUMN_KEYS.map((column) => [column, null]));

/** The catalogue row of one merchandise Item, or null while its key is blank. */
function rowOfItem(doc, source) {
  const system = plain(doc?.system) ?? {};
  const key = String(system.key ?? "").trim();
  if (!key) return null;
  const random = system.random ?? {};
  return {
    key,
    tier: system.tier || merchandiseTierOf(key) || "common",
    label: doc.name || key,
    container: system.container ?? "",
    pricePerStoneGp: num(system.pricePerStoneGp),
    priceStepGp: num(system.priceStepGp),
    dailyStones: Array.from({ length: MARKET_CLASS_COUNT }, (_, i) => num(system.dailyStones?.[i])),
    scarceIn: Array.from({ length: MARKET_CLASS_COUNT }, (_, i) => system.scarceIn?.[i] === true),
    environment: { ...blankEnvironment(), ...system.environment },
    racial: { ...system.racial },
    random: { table: random.table || null, min: num(random.min), max: num(random.max), special: Boolean(random.special) },
    tariffExempt: Boolean(system.tariffExempt),
    seasonalPrice: Boolean(system.seasonalPrice),
    lootKinds: [...(system.lootKinds ?? [])],
    itemCategories: [...(system.itemCategories ?? [])],
    aliases: [...(system.aliases ?? [])],
    sharesDemandOf: String(system.sharesDemandOf ?? "").trim(),
    requiresPower: String(system.requiresPower ?? "").trim(),
    uuid: doc.uuid ?? null,
    source,
  };
}

/** The catalogue row of one imported `merchandiseTypes` table row. */
function rowOfTable(row) {
  const key = String(row.type ?? "").trim();
  const staple = key === STAPLE_KEY;
  return {
    key,
    tier: row.tier || merchandiseTierOf(key) || "common",
    label: game.i18n.localize(merchandiseLabel(key)),
    container: row.container ?? "",
    pricePerStoneGp: num(row.pricePerStone),
    priceStepGp: num(row.priceStep),
    dailyStones: Array.from({ length: MARKET_CLASS_COUNT }, (_, i) => num(row.byMarketClass?.[i])),
    scarceIn: Array.from({ length: MARKET_CLASS_COUNT }, () => false),
    environment: blankEnvironment(),
    racial: {},
    random: { table: null, min: null, max: null, special: false },
    tariffExempt: staple,
    seasonalPrice: staple,
    lootKinds: [],
    itemCategories: [],
    aliases: [],
    sharesDemandOf: "",
    requiresPower: "",
    uuid: null,
    source: CATALOG_SOURCE.table,
  };
}

/** The imported table's rows that hold a key, placeholders for unread rows dropped. */
const tableRows = (table = optTable("mercantile", "merchandiseTypes")) => (table?.rows ?? []).filter((r) => r && !isMissingRow(r) && r.type);

/** The compendium items' rows, set by `primeMerchandiseCatalog`; null until then. */
let compendiumRows = null;
let cache = null;
/** Counts primes; a prime that is no longer the latest when its read ends was overtaken. */
let primeGeneration = 0;

/** Forget the merged snapshot (and the compendium half when `pack` is set). */
export function invalidateMerchandiseCatalog({ pack = false } = {}) {
  cache = null;
  if (pack) compendiumRows = null;
}

/**
 * Load the compendium half of the catalogue: every merchandise Item in every
 * Item pack, picked off the pack's startup index by type and loaded with one id
 * query per pack (`loadIds`), so no other document is fetched. A pack whose load
 * fails is warned about once and skipped; the others answer. Safe to call again;
 * it replaces the compendium snapshot, and a prime still reading when a later one
 * starts never writes: the latest call's read is the snapshot.
 * @returns {Promise<number>} how many compendium goods were read
 */
export async function primeMerchandiseCatalog() {
  const mine = ++primeGeneration;
  const rows = [];
  for (const pack of openPacks("Item")) {
    const ids = [...(pack.index ?? [])].filter((entry) => entry.type === MERCHANDISE_TYPE).map((entry) => entry._id ?? entry.id);
    if (!ids.length) continue;
    try {
      for (const doc of await loadIds(pack, ids)) {
        const row = rowOfItem(doc, CATALOG_SOURCE.compendium);
        if (row) rows.push(row);
      }
    } catch (error) {
      console.warn(`${MODULE_ID} | merchandise: ${pack.collection} could not be read`, error);
    }
  }
  if (mine !== primeGeneration) return rows.length;
  compendiumRows = rows;
  cache = null;
  return rows.length;
}

/** Catalogue order: the table's own order for known keys, then the rest by label. */
function ordered(rows) {
  const rank = new Map(MERCHANDISE_KEYS.map((row, i) => [row.key, i]));
  return rows.sort((a, b) => {
    const ra = rank.get(a.key) ?? Infinity;
    const rb = rank.get(b.key) ?? Infinity;
    return ra === rb ? String(a.label).localeCompare(String(b.label)) : ra - rb;
  });
}

/**
 * Every good the markets can trade, one row per key, as plain data.
 *
 * A row: `{key, tier, label, container, pricePerStoneGp, priceStepGp,
 * dailyStones (six, class I first), environment (a modifier or null per demand
 * column), racial ({raceKey: modifier}), random {table, min, max, special},
 * tariffExempt, seasonalPrice, lootKinds, itemCategories, aliases,
 * sharesDemandOf (a key or blank), requiresPower (a cookbook id or blank), uuid,
 * source}`, `source` being "world", "compendium" or "table". A world Item wins
 * over a compendium Item of the same key, which wins over the imported table.
 * The returned array is the cached snapshot: read it, never write it.
 * @returns {object[]}
 */
export function merchandiseCatalog() {
  const table = optTable("mercantile", "merchandiseTypes");
  if (cache && cache.table === (table?.rows ?? null)) return cache.rows;
  const byKey = new Map();
  for (const row of tableRows(table)) byKey.set(String(row.type).trim(), rowOfTable(row));
  for (const row of compendiumRows ?? []) byKey.set(row.key, row);
  for (const doc of [...(game.items ?? [])]) {
    if (doc.type !== MERCHANDISE_TYPE) continue;
    const row = rowOfItem(doc, CATALOG_SOURCE.world);
    if (row) byKey.set(row.key, row);
  }
  const rows = ordered([...byKey.values()]);
  cache = { rows, table: table?.rows ?? null };
  return rows;
}

/**
 * The catalogue row for one key, or null when the key names no good.
 * @param {string} key
 * @returns {object|null}
 */
export const merchandiseFor = (key) => merchandiseCatalog().find((row) => row.key === key) ?? null;

/**
 * The key a good takes its demand from, or null when it has demand of its own.
 * The `sharesOf` argument of `trueDemand`.
 * @param {string} category
 * @returns {string|null}
 */
export const demandSharesOf = (category) => merchandiseFor(category)?.sharesDemandOf || null;

/**
 * A market's true demand for a good, following the good it shares demand with.
 * @param {object} goods  A market's `system.market.goods`.
 * @param {string} category
 * @returns {number}
 */
export const demandFor = (goods, category) => trueDemand(goods, category, demandSharesOf);

/** @type {(goods: object, category: string) => number | null} the part of that demand no trade route moved, null for a good that is pinned or has no figure of its own. */
export const ownDemandFor = (goods, category) => {
  const read = demandCategory(goods, category, demandSharesOf);
  return demandSource(goods, read) === "override" ? null : ownDemand(goods, read);
};

/**
 * Whether a trader may trade a good: it names no required power, or the
 * trader holds that power (matched by its cookbook id).
 * @param {Actor|null} actor
 * @param {{requiresPower?: string}|null} good  A catalogue row.
 * @returns {boolean}
 */
export const mayTrade = (actor, good) => !good?.requiresPower || hasCapability(actor, good.requiresPower);

/**
 * The catalogue goods one trader may trade, for a Judge's trader or a player's.
 * @param {Actor|null} actor
 * @returns {object[]}
 */
export const goodsFor = (actor) => merchandiseCatalog().filter((row) => mayTrade(actor, row));

/**
 * Make a world merchandise Item for every good the imported table
 * holds that no Item stands for yet, so the Judge can edit them and the
 * catalogue reads them as world goods. Needs the seat's Create Items
 * permission, the one Foundry asks for the write. Idempotent by key: a key
 * that a world or compendium Item already answers for is skipped. Reports
 * what it made and what it skipped in one notification.
 * @returns {Promise<{made: string[], skipped: string[]}>}
 */
export const buildMerchandiseFromTables = marketSets.catalogue.command(async () => {
  if (!game.user?.can("ITEM_CREATE")) {
    notifyGuidance("warn", game.i18n.localize(`${LANG}.merchandise.migrate.noCreate`));
    return { made: [], skipped: [] };
  }
  if (!CONFIG.Item?.dataModels?.[MERCHANDISE_TYPE]) {
    notifyGuidance("warn", game.i18n.localize(`${LANG}.merchandise.migrate.noType`));
    return { made: [], skipped: [] };
  }
  const rows = tableRows();
  if (!rows.length) return { made: [], skipped: [] };
  await primeMerchandiseCatalog();
  const present = new Set(merchandiseCatalog().filter((row) => row.source !== CATALOG_SOURCE.table).map((row) => row.key));
  const page = citeOf("mercantile", "merchandiseTypes") ?? "";
  const made = [];
  const skipped = [];
  for (const row of rows) {
    const key = String(row.type).trim();
    if (present.has(key)) {
      skipped.push(key);
      continue;
    }
    const base = rowOfTable(row);
    const doc = await Item.create({
      name: base.label,
      type: MERCHANDISE_TYPE,
      system: {
        key,
        tier: base.tier,
        container: base.container,
        pricePerStoneGp: base.pricePerStoneGp,
        priceStepGp: base.priceStepGp,
        dailyStones: base.dailyStones,
        scarceIn: base.scarceIn,
        tariffExempt: base.tariffExempt,
        seasonalPrice: base.seasonalPrice,
        source: { book: "rr", page },
      },
    });
    if (doc) made.push(key);
    else skipped.push(key);
  }
  invalidateMerchandiseCatalog();
  ui.notifications?.info(game.i18n.format(`${LANG}.merchandise.migrate.done`, { made: made.length, skipped: skipped.length }));
  return { made, skipped };
}, {
  refuse() {
    refuseSay();
    return { made: [], skipped: [] };
  },
});
