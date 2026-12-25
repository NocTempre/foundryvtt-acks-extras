/**
 * Treasure-table assembly: the raw Judges Journal reads of the `treasure`
 * document (`table-extractions-treasure.mjs`) become the engine tables
 * `lib/treasure-codecs.mjs` stores as RollTables. The raw tables keep the page's shape, two of
 * the special-treasure lists in two segments; this step joins the segments,
 * and reads each row's band. Beside those it keeps the coin columns' unit
 * (`typeUnits`), each special list's lot unit read off its caption
 * (`specialPer`) and the dice legends above the gem and jewelry value lists
 * (`gemDice`, `jewelryDice`), which a generator needs and a RollTable cannot
 * express. The special list each legend row stands for (`list`) and the one band
 * of a gem or jewelry list that leaves the lot as it was (`keep`) are stated by
 * position in the extraction map, so a consumer pairs and picks by structure
 * and not by order or wording. Nothing ships: every band edge, name and figure
 * is read from the Judge's own copy, and a table whose bands do not tile from 1
 * with no gap or overlap is not assembled, so a lost row never reads as a
 * smaller die.
 */
import { hoardTerms, specialTerms } from "./transforms/hoard-cells.mjs";

/** The registry document the treasure tables are read into. */
export const TREASURE_DOC_ID = "treasure";

/** The special-treasure lists: each kind of lot, and the raw segments it is read from, top to bottom. */
export const SPECIAL_RAW_KEYS = Object.freeze({
  cp: ["specialCpRaw", "specialCpMoreRaw"],
  sp: ["specialSpRaw"],
  ep: ["specialEpRaw"],
  gp: ["specialGpRaw", "specialGpMoreRaw"],
  pp: ["specialPpRaw"],
  ornamental: ["specialOrnamentalRaw"],
  gem: ["specialGemRaw", "specialGemMoreRaw"],
  brilliant: ["specialBrilliantRaw"],
  trinket: ["specialTrinketRaw"],
  jewelry: ["specialJewelryRaw"],
  regalia: ["specialRegaliaRaw"],
});

/** The raw treasure-type grids and the engine table each becomes. */
export const TYPE_RAW_KEYS = Object.freeze({ typeClassicRaw: "typeClassic", typeHeroicRaw: "typeHeroic", typeGrittyRaw: "typeGritty" });

/** The raw band lists whose rows carry a value and a type, and the engine table each becomes. */
export const VALUE_RAW_KEYS = Object.freeze({ gemValueRaw: "gemValue", jewelryValueRaw: "jewelryValue" });

/** The raw unit lines printed under each treasure-type grid's coin columns, and the grid each belongs to. */
export const UNIT_RAW_KEYS = Object.freeze({ typeClassicUnitsRaw: "classic", typeHeroicUnitsRaw: "heroic", typeGrittyUnitsRaw: "gritty" });

/** The raw dice legends printed above the value lists, and the engine table each becomes. */
export const DICE_RAW_KEYS = Object.freeze({ gemDiceRaw: "gemDice", jewelryDiceRaw: "jewelryDice" });

/**
 * The special lists each dice legend's rows stand for, in the page's order: a
 * legend row is tagged with one of these by the extraction map.
 */
export const LEGEND_LISTS = Object.freeze({
  gemDice: Object.freeze(["ornamental", "gem", "brilliant"]),
  jewelryDice: Object.freeze(["trinket", "jewelry", "regalia"]),
});

/** The coin columns a unit line sits under. */
const COIN_KEYS = Object.freeze(["cp", "sp", "ep", "gp", "pp"]);

/**
 * The engine tables this binding assembles, each with the raw table(s) it is
 * read from: the producer list `tools/validate-producers.mjs` checks readers
 * against, and the map `assembledDoc` cites the assembled tables by.
 */
export const PRODUCES = Object.freeze({
  [TREASURE_DOC_ID]: {
    ...Object.fromEntries(Object.entries(TYPE_RAW_KEYS).map(([raw, key]) => [key, raw])),
    ...Object.fromEntries(Object.entries(VALUE_RAW_KEYS).map(([raw, key]) => [key, raw])),
    ...Object.fromEntries(Object.entries(DICE_RAW_KEYS).map(([raw, key]) => [key, raw])),
    special: Object.values(SPECIAL_RAW_KEYS).flat(),
    specialPer: Object.values(SPECIAL_RAW_KEYS).map((keys) => keys[0]),
    typeUnits: Object.keys(UNIT_RAW_KEYS),
  },
});

/**
 * The lists of an engine table that each cite the pages of their own raw
 * tables: `special`'s lists, each read from the segments `SPECIAL_RAW_KEYS`
 * names. `assembledDoc` writes them as `subCites.special[<list>]`.
 */
export const SUB_PRODUCES = Object.freeze({
  [TREASURE_DOC_ID]: Object.freeze({ special: SPECIAL_RAW_KEYS }),
});

/** A cell's text, whitespace folded; null when nothing is left. */
export const clean = (cell) => String(cell ?? "").replace(/\s+/g, " ").trim() || null;

/**
 * A band list's text: the small-caps initial a drop cap leaves lower-case rises,
 * and nothing else is changed.
 */
export const sentence = (cell) => {
  const s = clean(cell);
  return s && s.replace(/^./, (c) => c.toUpperCase());
};

/** Whether ascending bands start at 1 and meet with no gap and no overlap. */
export const tiles = (bands) => bands.length > 0 && bands[0].min === 1 && bands.every((b, i) => b.min <= b.max && (i === 0 || b.min === bands[i - 1].max + 1));

/**
 * The bands of one or more raw segments, ascending, each carrying the fields
 * `read` makes of its row. Null unless the bands tile from 1.
 *
 * @param {object[]} segments raw tables, in the order the page sets them
 * @param {(row: object) => object|null} read a row's fields; null drops the row
 */
export function assembleBands(segments, read) {
  const bands = [];
  for (const raw of segments) {
    for (const row of Object.values(raw ?? {})) {
      if (!row || !Number.isFinite(row.min) || !Number.isFinite(row.max)) continue;
      const fields = read(row);
      if (fields) bands.push({ min: row.min, max: row.max, ...fields });
    }
  }
  bands.sort((a, b) => a.min - b.min);
  return tiles(bands) ? bands : null;
}

/**
 * One raw treasure-type grid → `{<letter>: {category, avgValue, cp, sp, ep,
 * gp, pp, gems, jewelry, magic, terms}}`, each cell the page's text. The
 * letters are the rows the grid holds: the extraction map names each row it
 * reads, and a row the page did not yield is left out; null when none was.
 * `terms` is by column the clauses the cell prints, read through the spans the
 * raw row carries (`table-extractions-treasure-cells.mjs`,
 * `transforms/hoard-cells.mjs` `hoardTerms`); a column whose spans do not read
 * is left out of it.
 * @returns {Record<string, {category: string | null, avgValue: string | null, terms: Record<string, object[]>, [column: string]: unknown}> | null}
 */
export function assembleTypes(raw) {
  const out = {};
  for (const [letter, row] of Object.entries(raw ?? {})) {
    // A row an older import read holds its first cell whole: its table is left standing.
    if (!row || typeof row !== "object" || row.__missing || "head" in row) continue;
    const { category, avgValue, spans, ...cells } = row;
    const text = { category: clean(category), avgValue: clean(avgValue)?.replaceAll(" ", "") ?? null, ...Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, clean(v)])) };
    const terms = {};
    for (const column of Object.keys(cells)) {
      const read = hoardTerms(text[column] ?? "", spans?.[column]);
      if (read) terms[column] = read;
    }
    out[letter] = { ...text, terms };
  }
  return Object.keys(out).length ? out : null;
}

/**
 * One special-treasure band's fields: the result as printed, and its terms where its stated places read it.
 * `keep` marks the band that leaves the lot as it was.
 * @param {{text?: string, keep?: boolean, spans?: import("./transforms/hoard-cells.mjs").SpecialPlaces}} row
 */
function specialBand({ text, keep, spans }) {
  const printed = clean(text);
  if (!printed) return null;
  const terms = specialTerms(printed, spans);
  return { result: sentence(printed), ...(terms ? { terms } : {}), ...(keep ? { keep: true } : {}) };
}

/**
 * The treasure tables from the raw ones. Pure. Each table assembles
 * independently, so a partial import still yields what its pages held.
 */
export function assembleTreasureTables(raw = {}) {
  const out = {};
  for (const [rawKey, key] of Object.entries(TYPE_RAW_KEYS)) {
    const table = assembleTypes(raw[rawKey]);
    if (table) out[key] = table;
  }
  for (const [rawKey, key] of Object.entries(VALUE_RAW_KEYS)) {
    const bands = assembleBands([raw[rawKey]], (r) => (clean(r.value) && clean(r.type) ? { value: clean(r.value), type: sentence(r.type) } : null));
    if (bands) out[key] = { bands };
  }
  const special = {};
  for (const [kind, rawKeys] of Object.entries(SPECIAL_RAW_KEYS)) {
    const bands = assembleBands(rawKeys.map((k) => raw[k]), specialBand);
    if (bands) special[kind] = bands;
  }
  if (Object.keys(special).length) out.special = special;
  const per = assembleSpecialPer(raw);
  if (per) out.specialPer = per;
  const units = assembleTypeUnits(raw);
  if (units) out.typeUnits = units;
  for (const [rawKey, key] of Object.entries(DICE_RAW_KEYS)) {
    const legend = assembleLegend(raw[rawKey]);
    if (legend) out[key] = { legend };
  }
  return out;
}

/**
 * The lot unit each special-treasure list is rolled per, `{<kind>: text}`, as its
 * caption prints it from the word the extraction states (`lotAt`). A list whose caption was not read
 * is left out; null when none was.
 */
export function assembleSpecialPer(raw = {}) {
  const out = {};
  for (const [kind, rawKeys] of Object.entries(SPECIAL_RAW_KEYS)) {
    const { label, lotAt } = raw[rawKeys[0]]?.caption ?? {};
    const per = lotAt ? clean(clean(label)?.split(" ").slice(lotAt).join(" ")) : null;
    if (per) out[kind] = per;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The unit printed under the coin columns of each treasure-type grid,
 * `{classic|heroic|gritty: {cp, sp, ep, gp, pp}}`, each cell as printed. A grid whose
 * unit line was not read is left out; null when none was.
 */
export function assembleTypeUnits(raw = {}) {
  const out = {};
  for (const [rawKey, grid] of Object.entries(UNIT_RAW_KEYS)) {
    const row = raw[rawKey]?.units;
    if (!row || row.__missing) continue;
    const cells = Object.fromEntries(COIN_KEYS.map((c) => [c, clean(row[c])]).filter(([, v]) => v));
    if (Object.keys(cells).length) out[grid] = cells;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * A value list's dice legend, `[{dice, avg, kind, list?}]` in the page's order:
 * the dice each kind of lot is rolled on, the average it comes to and the kind,
 * as printed, and `list`, the special list the extraction states the row stands
 * for. Null when no row was read.
 *
 * @param {object} raw the raw legend table
 */
export function assembleLegend(raw) {
  const rows = Object.values(raw ?? {})
    .filter((r) => r && !r.__missing && clean(r.label) && clean(r.type))
    .map((r) => ({ dice: clean(r.label), avg: clean(r.avg), kind: clean(r.type), ...(r.list ? { list: r.list } : {}) }));
  return rows.length ? rows : null;
}
