/**
 * Market profiles from a setting book: the Foundry-free half of binding a
 * printed regional demand grid and its domain records onto location actors.
 *
 * A grid row is one market — keyed `mkt<n>` by the register, never by the
 * name the book prints for it — carrying a demand modifier per ACKS I good
 * and a market class. A domain record, where the book prints one, adds the
 * market's urban families and its own class, and titles the place. The grid
 * speaks the ACKS I goods vocabulary; each column is translated to an ACKS II
 * merchandise key, first through the Judge's own merchandise `aliases`, then
 * through the default map below. A column neither resolves is reported, never
 * dropped and never priced. The runtime half (claiming and writing actors)
 * lives in `importing.mjs` (`cookbookImportMarketProfiles`).
 */
import { MODULE_ID } from "./constants.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import { LOCATION_TYPE } from "../location/constants.mjs";
import { laterBook } from "./books.mjs";
import { bookText, bookTextBlock } from "./prose.mjs";

/**
 * The module's ACKS I → ACKS II goods translation, by the register's column
 * keys. Module vocabulary: which of this module's merchandise keys an older
 * good's column feeds. Columns absent here have no ACKS II counterpart and
 * wait on the Judge's alias.
 */
export const ACKS1_GOODS = Object.freeze({
  grainVegetables: "grainVegetables",
  fishPreserved: "preservedFish",
  woodCommon: "commonWood",
  salt: "salt",
  beerAle: "beerAle",
  oilLamp: "oilsSauces",
  textiles: "textiles",
  cloth: "clothing",
  teaCoffee: "botanicals",
  hidesFurs: "commonFurs",
  metalsCommon: "commonMetal",
  meatsPreserved: "preservedMeat",
  wineSpirits: "wineSpirits",
  pottery: "pottery",
  tools: "tools",
  armorWeapons: "armorWeapons",
  dyePigments: "dyesPigments",
  glassware: "glassware",
  monsterParts: "monsterParts",
  woodRare: "rareWood",
  fursRare: "rareFurs",
  metalsPrecious: "preciousMetals",
  ivory: "ivory",
  spices: "spices",
  porcelainFine: "finePorcelain",
  booksRare: "rareBooksArt",
  silk: "silk",
  semipreciousStones: "semipreciousStones",
  gems: "gems",
});

/** The grid column that holds the market class rather than a good. */
const CLASS_COLUMN = "marketClass";

const ROMAN = Object.freeze({ I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 });

/** A minus sign, en or em dash: the page prints a negative with any of them. */
const MINUSES = /[−–—]/gu;

/** A printed demand modifier: "+1", "1", "-2", "−3", "0" → integer; anything else null. */
export function parseDm(raw) {
  const m = /^([+-]?)(\d+)$/u.exec(String(raw ?? "").replace(MINUSES, "-").replace(/\s+/gu, ""));
  if (!m) return null;
  const n = Number(m[2]);
  return m[1] === "-" ? -n : n;
}

/** A printed market class: "IV" or "4" → 4; null outside I–VI. */
export function parseMarketClass(raw) {
  const text = String(raw ?? "").trim().toUpperCase();
  const n = ROMAN[text] ?? (/^[1-6]$/u.test(text) ? Number(text) : null);
  return n ?? null;
}

/** A printed family count: "2,550" → 2550; null when the cell holds no whole number. */
export function parseFamilies(raw) {
  const text = String(raw ?? "").replace(/[,\s]/gu, "");
  return /^\d+$/u.test(text) ? Number(text) : null;
}

const fold = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "");

/**
 * The column translator for one catalogue: a column key and the header the
 * page printed over it → a merchandise key, or null. A catalogue row whose
 * `aliases` name the column key or the header (folded) wins over the default
 * map, so a Judge's mapping is always the one applied. `resolve.judged` says
 * whether a column is translated by such an alias.
 * @param {Array<{key: string, aliases?: string[]}>} catalog
 * @returns {((column: string, header?: string) => string|null) & {judged: (column: string, header?: string) => boolean}}
 */
export function goodsResolver(catalog = []) {
  const byAlias = new Map();
  for (const row of catalog) {
    for (const alias of row?.aliases ?? []) {
      const k = fold(alias);
      if (k && !byAlias.has(k)) byAlias.set(k, row.key);
    }
  }
  const known = new Set(catalog.map((r) => r?.key).filter(Boolean));
  const aliased = (column, header = "") => byAlias.get(fold(column)) ?? byAlias.get(fold(header)) ?? null;
  const resolve = (column, header = "") => {
    const judged = aliased(column, header);
    if (judged) return judged;
    const mapped = ACKS1_GOODS[column] ?? null;
    // An empty catalogue translates by the default map alone; a stocked one
    // only to keys it actually holds.
    return mapped && (!known.size || known.has(mapped)) ? mapped : null;
  };
  resolve.judged = (column, header = "") => !!aliased(column, header);
  return resolve;
}

/** The name a report gives a good: its column's header, else a sideways grid's property label, else the key; never fed to `goodsResolver`. */
export const goodLabel = (grid, column) => String(grid?.header?.[column] ?? grid?.labels?.[column] ?? column);

/**
 * One profile per market row across a book's grids.
 * @param {object} args
 * @param {Array<{rows: Array<{key: string, cells: object}>, header?: object, labels?: object}>} args.grids executed grid
 *   outputs; a sideways grid's `labels` are its goods' printed names, which its column-keyed `header` does not hold
 * @param {Record<string, {families?: string, marketClass?: string, gridClassErratum?: string|null, familiesErratum?: string|null, gateToll?: string|null, treasureTax?: TreasureTaxRow|null}>} [args.records]
 *   domain-record reads by market key; `gridClassErratum` says the grid's class for that row is a
 *   misprint, `familiesErratum` that the record's own family count is one, so none is read from it;
 *   `gateToll` "city" switches the market to its city's own gate toll, and `treasureTax` says the city taxes treasure found under it
 * @param {(column: string, header?: string) => string|null} args.resolve see `goodsResolver`
 * @returns {Array<{market: string, marketClass: number|null, gridClass: number|null, recordClass: number|null,
 *   families: number|null, familiesErratum: string|null, gateToll: "city"|null, treasureTax: TreasureTaxRow|null, demand: Array<{category: string, modifier: number}>,
 *   unmapped: Array<{column: string, header: string}>, duplicates: string[], classConflict: boolean}>}
 */
export function marketProfiles({ grids = [], records = {}, resolve }) {
  const out = [];
  for (const grid of grids) {
    const header = grid?.header ?? {};
    for (const row of grid?.rows ?? []) {
      if (!row?.key) continue;
      const demand = [];
      const unmapped = [];
      const duplicates = [];
      const taken = new Set();
      // Judge-aliased columns first: where two columns feed one good, the
      // aliased one stands and the default-mapped one is the duplicate;
      // otherwise page order decides.
      const judged = (column) => (resolve.judged?.(column, header[column]) ? 0 : 1);
      const columns = Object.entries(row.cells ?? {}).sort(([a], [b]) => judged(a) - judged(b));
      for (const [column, cell] of columns) {
        if (column === CLASS_COLUMN) continue;
        const modifier = parseDm(cell);
        if (modifier === null) continue;
        const category = resolve(column, header[column]);
        if (!category) {
          // The report names the good as printed: the column's header where
          // the grid has one, a sideways grid's property label otherwise. The
          // label never feeds `resolve`, so what maps does not depend on it.
          unmapped.push({ column, header: goodLabel(grid, column) });
          continue;
        }
        // Two columns feeding one good: the first in the order above stands,
        // the other is reported.
        if (taken.has(category)) {
          duplicates.push(column);
          continue;
        }
        taken.add(category);
        demand.push({ category, modifier });
      }
      const record = records[row.key] ?? null;
      const { gateToll = null, treasureTax = null, familiesErratum = null } = record ?? {};
      const gridClass = parseMarketClass(row.cells?.[CLASS_COLUMN]);
      const recordClass = parseMarketClass(record?.marketClass);
      out.push({
        market: row.key,
        // The record's class outranks the grid's (docs/markets/DECISIONS.md,
        // "A setting book's market profile lands as the base").
        marketClass: recordClass ?? gridClass,
        gridClass,
        recordClass,
        // A record that declares its family count a misprint supplies none, so
        // the place keeps whatever count it holds.
        families: familiesErratum ? null : parseFamilies(record?.families),
        familiesErratum,
        gateToll,
        treasureTax,
        demand,
        unmapped,
        duplicates,
        classConflict: gridClass !== null && recordClass !== null && gridClass !== recordClass && !record?.gridClassErratum,
      });
    }
  }
  return out;
}

/**
 * A place's name from its record heading: a trailing parenthetical (a
 * heading that also says what kind of record follows) is not part of the
 * place's name and is dropped.
 */
export const placeName = (title) => String(title ?? "").replace(/\s*\([^()]*\)\s*$/u, "").trim();

/** @typedef {{page: number, crop: object, fenceRefuses?: "lawful"}} TreasureTaxRow A record's word that its city taxes treasure: the city's picture, and whom its fence turns away. */

/**
 * What a record's treasure tax switches on in a market's goods: nothing where a Judge has said, unless forced.
 * @param {{goods?: {treasureTax?: {on?: boolean | null}}} | null} market
 * @param {{treasureTax?: TreasureTaxRow | null}} profile
 * @param {boolean} forced
 * @returns {Record<string, Record<string, boolean>>}
 */
function treasureWrites(market, { treasureTax }, forced) {
  if (!treasureTax || (!forced && typeof market?.goods?.treasureTax?.on === "boolean")) return {};
  return { treasureTax: { on: true }, ...(treasureTax.fenceRefuses === "lawful" ? { treasureFence: { refusesLawful: true } } : {}) };
}

/** The cookbook id a market row is claimed under. */
export const marketEntryId = (book, market) => `${book}.${market}`;

/** The ordinal a market key carries: "mkt12" → 12. */
export const marketOrdinal = (market) => Number(/(\d+)$/u.exec(String(market ?? ""))?.[1] ?? 0);

/**
 * Whether a place's base demand may be written by a book import: it is empty,
 * it already came from this same source, or it came from a book `laterBook`
 * ranks earlier than this one. A base from a later book, from a book `laterBook`
 * cannot order against this one, and a base the Judge generated or typed (no
 * source) are left standing.
 */
export function baseIsImportable(goods, source) {
  if (!(goods?.demand ?? []).length) return true;
  const held = goods?.dmProfile?.source;
  if (!held) return false;
  if (sameSource(held, source)) return true;
  return laterBook(held.book, source.book) === source.book;
}

const sameSource = (held, source) => !!held && held.book === source.book && held.page === source.page;

/**
 * Whether a forced repair may write a place's base demand: every base except
 * one a later printing wrote, which a book's repair never replaces with an
 * earlier book's figures. A base the Judge typed or generated (no source) and
 * a tie are written.
 */
export function baseIsForceable(goods, source) {
  const held = goods?.dmProfile?.source;
  if (!held?.book || sameSource(held, source)) return true;
  return laterBook(held.book, source.book) !== held.book;
}

/**
 * The update that lands a profile on a place. Class and families are written
 * only where the place holds none; the base demand only where
 * `baseIsImportable`. The gate toll a record switches to (`profile.gateToll`) is
 * written only where the place holds none, so a Judge's explicit choice stands;
 * its tax on treasure (`profile.treasureTax`) the same.
 * A place with no market yet gains the whole subtree. A
 * `corrected` market (one a grid's errata names) whose base this same page
 * stocked takes the class with the base: an earlier import wrote both from the
 * band the erratum moves it off.
 * @param {object|null} market the place's current `system.market`
 * @param {object} profile one `marketProfiles` row
 * @param {{book: string, page: string}} source
 * @param {{corrected?: boolean, force?: boolean|{marketClass?: boolean, families?: boolean, demand?: boolean, gateToll?: boolean, treasureTax?: boolean}}} [options]
 *   `force` writes the class, families, gate toll and treasure tax over what the place holds,
 *   and the base unless a later printing wrote it (`baseIsForceable`): `true`
 *   for all of them, or per field
 * @returns {{update: object, wrote: {marketClass: boolean, families: boolean, demand: boolean, gateToll: boolean, treasureTax: boolean}}}
 */
export function marketProfileUpdate(market, profile, source, { corrected = false, force = false } = {}) {
  const forces = (field) => force === true || !!force?.[field];
  const restocked = corrected && sameSource(market?.goods?.dmProfile?.source, source);
  const writeClass = profile.marketClass !== null && (forces("marketClass") || !market?.marketClassOverride || restocked);
  const writeFamilies = profile.families !== null && (forces("families") || (market?.urbanFamilies ?? null) === null);
  const writeDemand = profile.demand.length > 0 && (forces("demand") ? baseIsForceable(market?.goods, source) : baseIsImportable(market?.goods, source));
  const writeGateToll = (profile.gateToll ?? null) !== null && (forces("gateToll") || (market?.goods?.gateToll ?? null) === null);
  const treasure = treasureWrites(market, profile, forces("treasureTax"));
  const wrote = { marketClass: writeClass, families: writeFamilies, demand: writeDemand, gateToll: writeGateToll, treasureTax: Object.keys(treasure).length > 0 };
  if (!market) {
    return {
      wrote,
      update: {
        "system.market": {
          ...(writeClass ? { marketClassOverride: profile.marketClass } : {}),
          ...(writeFamilies ? { urbanFamilies: profile.families } : {}),
          goods: {
            ...(writeDemand ? { demand: profile.demand, dmProfile: { source } } : {}),
            ...(writeGateToll ? { gateToll: profile.gateToll } : {}),
            ...treasure,
          },
        },
      },
    };
  }
  const update = {};
  if (writeClass) update["system.market.marketClassOverride"] = profile.marketClass;
  if (writeFamilies) update["system.market.urbanFamilies"] = profile.families;
  if (writeDemand) {
    update["system.market.goods.demand"] = profile.demand;
    update["system.market.goods.dmProfile.source"] = source;
  }
  if (writeGateToll) update["system.market.goods.gateToll"] = profile.gateToll;
  for (const [group, terms] of Object.entries(treasure)) for (const [key, value] of Object.entries(terms)) update[`system.market.goods.${group}.${key}`] = value;
  return { update, wrote };
}

/**
 * The update for a market a grid's errata names but no band of the book
 * holds: an earlier import stocked it from the band the erratum moves off, so
 * a base and class that page wrote are cleared. A base from anywhere else, or
 * one the Judge set, stays, and so does the class beside it. Empty when
 * nothing is owed.
 * @param {object|null} market the place's current `system.market`
 * @param {{book: string, page: string}} source the grid that declares the erratum
 */
export function unprintedMarketUpdate(market, source) {
  if (!sameSource(market?.goods?.dmProfile?.source, source)) return {};
  return {
    "system.market.goods.demand": [],
    "system.market.goods.dmProfile.source": null,
    "system.market.marketClassOverride": null,
  };
}

/** The stamp of the note a corrected market's place carries: its id's erratum section. */
export const erratumStamp = (entryId) => `${entryId}#erratum`;

/**
 * A place's notes with the erratum note appended: one sentence and the
 * citation that opens the page the correction is read off, stamped so a second
 * run finds it. `null` when the notes already hold it.
 * @param {string} notes the place's current notes
 * @param {{entryId: string, text: string, cite: string, book: string, page: number}} note
 */
export function withErratumNote(notes, { entryId, text, cite, book, page }) {
  const id = erratumStamp(entryId);
  if (bookTextBlock(notes, id)) return null;
  return `${notes ?? ""}${bookText([text], cite, { id, book, page })}`;
}

/**
 * The erratum notes a place holds under any of its ids, and its notes without
 * them: a place whose notes are nothing else holds no text of its own.
 * @param {string} notes
 * @param {string[]} ids every id the place answers for
 * @returns {{blocks: string[], rest: string}}
 */
export function heldErratumNotes(notes, ids) {
  const blocks = ids.map((id) => bookTextBlock(notes, erratumStamp(id))).filter(Boolean);
  const rest = blocks.reduce((text, block) => text.replace(block, ""), String(notes ?? ""));
  return { blocks, rest };
}

/**
 * Actor data for a market the book gives no other place for. `printed` keeps
 * the name it was built under, so a later printing that takes the place over
 * renames it only while the Judge has not (`takeoverPatch`). `printedBy` is
 * stamped only when given: "" marks `printed` as a neutral label, and a place
 * without it reads as named by its own id (`nameOwner`).
 */
export function marketActorData({ name, entryId, book, bookLabel = "", folderId = null, printedBy }) {
  return {
    name,
    type: LOCATION_TYPE,
    img: "icons/svg/city.svg",
    folder: folderId,
    system: { region: bookLabel, notes: "", parentUuid: "" },
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id: entryId, book, kind: "kind.marketRecord", printed: name, ...(printedBy === undefined ? {} : { printedBy }) }, { run: false, require: ["id", "book", "kind"] }),
      },
    },
  };
}
