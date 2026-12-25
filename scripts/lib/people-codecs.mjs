// @ts-check
/**
 * The codecs of the `rarity` and `people` documents' engine tables as world
 * RollTables (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. A page read (`*Raw`, `*Prose`) is not
 * an engine table and stays in the setting.
 *
 * Shapes are those of `table-shapes.mjs`: keyed rows (`rarityAvailability`,
 * `cultureAppearance`, the age and proficiency rows,
 * `specificQualificationMods`), a rolled band list
 * (`randomHenchmanLevel`, `dwarvenCastes`), and an index with sub-tables where
 * the data nests (`classRarityTables`, `classDistribution`, `classPercentages`,
 * `occupationTypes`, `occupationSubTables`, `cultures`). Where a key is the
 * page's own words folded (`occupationPackages`) the row's part is a hash of
 * it and the words sit in a `nameKey` column. `classRestrictions` and
 * `hirelingAttributes` are catalog rows (`rules/catalog/people.mjs`).
 *
 * `fromDocs` returns the JSON the henchmen, character and vitals readers
 * parse. A name or list entry is the result's `description`; a key the engine
 * branches on is a `choice` column. Where this is stored and why is
 * `docs/lib/DECISIONS.md`, "Encounter, rarity and people tables are RollTables".
 */
import { LANG_PREFIX } from "./constants.mjs";
import { hash36 } from "../importer/printed-name.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { rangeFor, rangeOf, registerCodec } from "./table-codecs.mjs";
import { bandDie } from "./tables.mjs";
import {
  KEYED,
  LISTED,
  assertUniqueParts,
  bandResults,
  bySub,
  col,
  dieOf,
  humanize,
  indexTable,
  inOrder,
  keyedResults,
  mainOf,
  put,
  readBands,
  readCols,
  readIndex,
  recordsCodec,
  resultData,
  rowListCodec,
  say,
  stampedIn,
  subName,
  tableData,
  tableName,
  uuidOf,
  withBand,
  withKey,
  withMember,
} from "./table-shapes.mjs";

/** @typedef {import("./table-codecs.mjs").TableCodec} TableCodec */
/** @typedef {import("./table-shapes.mjs").Row} Row */
/** @typedef {import("./table-shapes.mjs").Band} Band */
/** @typedef {import("./table-shapes.mjs").BandSpec} BandSpec */

/**
 * A member of a table's JSON as a record, empty where it is none.
 * @param {unknown} held
 * @returns {Row}
 */
const recordIn = (held) => (isRecord(held) ? held : {});

/**
 * A member of a table's JSON as a list, empty where it is none.
 * @param {unknown} held
 * @returns {unknown[]}
 */
function listIn(held) {
  /** @type {unknown[]} */
  const list = Array.isArray(held) ? held : [];
  return list;
}

/**
 * A member of a table's JSON as a list of records; a member that is none reads empty.
 * @param {unknown} held
 * @returns {Row[]}
 */
const rowsIn = (held) => listIn(held).map((row) => recordIn(row));

/**
 * A member of a table's JSON as a band list.
 * @param {unknown} held
 * @returns {Band[]}
 */
const bandsIn = (held) => /** @type {Band[]} */ (listIn(held));

/**
 * A band edge: the figure, or null where the table holds none.
 * @param {unknown} edge
 * @returns {number | null}
 */
const edgeOf = (edge) => (typeof edge === "number" ? edge : null);

/**
 * A result's words from a table's JSON: a string or figure as it is, anything else empty.
 * @param {unknown} words
 * @returns {string | number}
 */
const wordsOf = (words) => (typeof words === "string" || typeof words === "number" ? words : "");

/** The lang root of the words a codec writes into a result (`<root>.henchmanLevel`). */
const TABLE_TEXT_PREFIX = `${LANG_PREFIX}.tableText`;

/** The class rarity tiers, best to worst: `RARITY_TIERS` in `henchmen/config.mjs`. */
export const RARITY_KEYS = Object.freeze(["ubiquitous", "common", "uncommon", "rare", "veryRare", "extremelyRare", "legendary"]);

const RARITY_DOC = "rarity";
const PEOPLE_DOC = "people";

/**
 * Cumulative ranges for weights: a positive weight takes its width after the last; a zero weight sits off the die, `[0, 0]`, and never draws.
 * @param {[string, number][]} weighted each part with its weight
 * @returns {{part: string, range: number[], weight: number}[]}
 */
function cumulative(weighted) {
  let at = 0;
  return weighted.map(([part, w]) => {
    if (!(w > 0)) return { part, range: [0, 0], weight: 1 };
    const range = [at + 1, at + w];
    at += w;
    return { part, range, weight: w };
  });
}

/**
 * A weight read back from a result: its own where the range is on the die, zero where it is off it.
 * @param {{range?: (number | null)[], weight?: unknown}} result
 * @returns {number}
 */
const weightOf = (result) => ((result.range?.[0] ?? 0) < 1 ? 0 : Number(result.weight) || 0);

/* ------------------------- rarity ------------------------- */

/**
 * `classRarityTables`: a table per variant (description its label), a keyed row per tier holding its classes, none rolled.
 * @type {TableCodec}
 */
const classRarityTablesCodec = {
  columns: [col("classes", "json")],
  rolled: false,
  toDocs(table, ctx = {}) {
    const name = tableName("classRarityTables");
    const variants = Object.entries(recordIn(recordIn(table)["variants"]));
    const subs = variants.map(([key, v]) => {
      const variant = recordIn(v);
      const tiers = Object.entries(recordIn(variant["tiers"]));
      const label = variant["label"];
      return {
        subKey: key,
        data: tableData({
          name: subName(name, key),
          formula: dieOf(tiers.length),
          description: typeof label === "string" ? label : "",
          results: keyedResults(tiers.map(([tier, classes]) => ({ key: tier, row: { classes } }))),
        }),
      };
    });
    return [...subs, indexTable({ name, entries: variants.map(([key]) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
  },
  fromDocs(docs, read) {
    /** @type {Record<string, unknown>} */
    const variants = {};
    for (const { part, sub } of readIndex(docs)) {
      /** @type {Row} */
      const tiers = {};
      for (const { part: tier, result } of stampedIn(sub)) tiers[tier] = read.cell(sub, result, "classes") ?? [];
      const description = sub && "description" in sub && typeof sub.description === "string" ? sub.description : "";
      const label = read.text({ description });
      variants[part] = { tiers, ...(label ? { label } : {}) };
    }
    return { variants };
  },
  grows: (sub) => (sub === null ? KEYED : { keyed: true, keys: [...RARITY_KEYS] }),
  grow(table, key, sub) {
    const variants = recordIn(recordIn(table)["variants"]);
    if (sub === null) return withMember(table, "variants", withKey(variants, key, { tiers: {} }));
    const variant = recordIn(variants[sub]);
    return withMember(table, "variants", withMember(variants, sub, withMember(variant, "tiers", withKey(variant["tiers"], key, []))));
  },
};

/**
 * `rarityAvailability`: a keyed row per rarity holding its availability by market class.
 * @type {TableCodec}
 */
const rarityAvailabilityCodec = {
  columns: [col("rarity", "choice", [...RARITY_KEYS]), col("byMarketClass", "json")],
  rolled: false,
  toDocs(table) {
    const entries = rowsIn(recordIn(table)["rows"]).map((r) => ({ key: String(r["rarity"]), row: { rarity: r["rarity"], byMarketClass: r["byMarketClass"] } }));
    const results = keyedResults(entries);
    assertUniqueParts("rarity.rarityAvailability", results);
    return [{ subKey: null, data: tableData({ name: tableName("rarityAvailability"), formula: dieOf(entries.length), results }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    return { rows: stampedIn(main).map(({ result }) => readCols(main, result, read, ["rarity", "byMarketClass"])) };
  },
  grows: () => ({ keyed: true, keys: [...RARITY_KEYS] }),
  grow(table, key) {
    const rows = rowsIn(recordIn(table)["rows"]);
    return !RARITY_KEYS.includes(key) || rows.some((r) => r["rarity"] === key) ? null : withMember(table, "rows", [...rows, { rarity: key }]);
  },
};

/**
 * `specificQualificationMods`: keyed rows of mixed figures; a string is `text`, any other value `value`.
 * @type {TableCodec}
 */
const specificQualificationModsCodec = {
  columns: [col("text", "string"), col("value", "json")],
  rolled: false,
  toDocs(table) {
    const entries = Object.entries(recordIn(table)).map(([key, v]) => ({ key, row: typeof v === "string" ? { text: v } : { value: v } }));
    return [{ subKey: null, data: tableData({ name: tableName("specificQualificationMods"), formula: dieOf(entries.length), results: keyedResults(entries) }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    /** @type {Row} */
    const out = {};
    for (const { part, result } of stampedIn(main)) out[part] = read.cell(main, result, "text") ?? read.cell(main, result, "value");
    return out;
  },
  grows: () => KEYED,
  grow: (table, key) => withKey(table, key, null),
};

/** @type {BandSpec} */
const HENCHMAN_LEVEL = { cols: ["level"] };

/** @param {unknown} level a band's level, unset on a blank row */
function levelText(level) {
  if (level === undefined) return "";
  const n = /** @type {number | string} */ (level);
  return say(`${TABLE_TEXT_PREFIX}.henchmanLevel`, { n: String(n) });
}

/**
 * `randomHenchmanLevel`: a rolled band list, the level each band gives; a band open below stays open (no `min`).
 * @type {TableCodec}
 */
const randomHenchmanLevelCodec = {
  columns: [col("level", "integer")],
  rolled: true,
  toDocs(table) {
    const rows = rowsIn(recordIn(table)["rows"]);
    const results = rows.map((r, i) => resultData({
      part: i + 1,
      text: levelText(r["level"]),
      range: rangeFor(edgeOf(r["min"]), edgeOf(r["max"])),
      row: { level: r["level"] },
    }));
    return [{ subKey: null, data: tableData({ name: tableName("randomHenchmanLevel"), formula: bandDie(rows) ?? dieOf(1), results }) }];
  },
  fromDocs: (docs, read) => ({ rows: readBands(mainOf(docs), read, HENCHMAN_LEVEL) }),
  grows: () => LISTED,
  grow: (table) => withMember(table, "rows", withBand(recordIn(table)["rows"])),
};

/** @type {BandSpec} */
const BUCKET_ROWS = { cols: ["class"], text: (b) => humanize(b?.["class"]) };
/**
 * `classDistribution`: a rolled main whose bands link one rolled table per bucket, each a band list of classes.
 * @type {TableCodec}
 */
const classDistributionCodec = {
  columns: [col("class", "string")],
  rolled: true,
  toDocs(table, ctx = {}) {
    const name = tableName("classDistribution");
    const buckets = rowsIn(recordIn(table)["buckets"]);
    const subs = buckets.map((b) => ({
      subKey: String(b["id"]),
      data: tableData({ name: subName(name, String(b["id"])), formula: "1d100", results: bandResults(bandsIn(b["rows"]), BUCKET_ROWS) }),
    }));
    const entries = buckets.map((b) => ({ key: String(b["id"]), range: rangeFor(edgeOf(b["min"]), edgeOf(b["max"])) }));
    return [...subs, indexTable({ name, entries, uuidFor: (key) => uuidOf(ctx, key), rolled: true, formula: "1d100" })];
  },
  fromDocs(docs, read) {
    return {
      buckets: readIndex(docs).map(({ part, result, sub }) => {
        const { min, max } = rangeOf(result);
        /** @type {Row} */
        const bucket = { id: part };
        put(bucket, "min", min);
        put(bucket, "max", max);
        bucket["rows"] = readBands(sub, read, BUCKET_ROWS);
        return bucket;
      }),
    };
  },
  grows: (sub) => (sub === null ? KEYED : LISTED),
  grow(table, key, sub) {
    const buckets = rowsIn(recordIn(table)["buckets"]);
    if (sub !== null) return withMember(table, "buckets", buckets.map((b) => (String(b["id"]) === sub ? { ...b, rows: withBand(b["rows"]) } : b)));
    return buckets.some((b) => String(b["id"]) === key) ? null : withMember(table, "buckets", withBand(buckets, { id: key, rows: [] }));
  },
};

/* ------------------------- people ------------------------- */

/**
 * `classPercentages`: a rolled table per level row, a result per class weighted by its percentage, under an index of the rows.
 * @type {TableCodec}
 */
const classPercentagesCodec = {
  columns: [col("minLevel", "integer"), col("maxLevel", "integer")],
  rolled: true,
  toDocs(table, ctx = {}) {
    const name = tableName("classPercentages");
    const rows = rowsIn(recordIn(table)["rows"]);
    const subs = rows.map((r) => {
      /** @type {[string, number][]} */
      const classes = Object.entries(recordIn(r["weights"])).map(([cls, w]) => [cls, typeof w === "number" ? w : 0]);
      const total = classes.reduce((sum, [, w]) => sum + (w > 0 ? w : 0), 0);
      const results = cumulative(classes).map(({ part, range, weight }) => resultData({ part, text: humanize(part), range, weight }));
      const key = `level.${String(r["minLevel"])}`;
      return { subKey: key, data: tableData({ name: subName(name, key), formula: dieOf(total), results }) };
    });
    const entries = rows.map((r) => ({ key: `level.${String(r["minLevel"])}`, row: { minLevel: r["minLevel"], maxLevel: r["maxLevel"] } }));
    return [...subs, indexTable({ name, entries, uuidFor: (key) => uuidOf(ctx, key) })];
  },
  fromDocs(docs, read) {
    return {
      rows: readIndex(docs).map(({ result, sub, main }) => {
        /** @type {Row} */
        const weights = {};
        for (const { part, result: r } of stampedIn(sub)) weights[part] = weightOf(r);
        return { weights, ...readCols(main, result, read, ["minLevel", "maxLevel"]) };
      }),
    };
  },
  grows: () => KEYED,
  grow(table, key, sub) {
    const rows = rowsIn(recordIn(table)["rows"]);
    if (sub === null) {
      const level = Number(key);
      return !Number.isInteger(level) || rows.some((r) => r["minLevel"] === level) ? null : withMember(table, "rows", [...rows, { minLevel: level, weights: {} }]);
    }
    const at = rows.findIndex((r) => `level.${String(r["minLevel"])}` === sub);
    const weights = withKey(rows[at]?.["weights"], key, 0);
    return at === -1 || weights === null ? null : withMember(table, "rows", rows.map((r, i) => (i === at ? { ...r, weights } : r)));
  },
};

/**
 * The building columns an occupation type's bands name, in the order they first appear.
 * @param {Row[]} rows
 * @returns {string[]}
 */
const buildingsOf = (rows) => [...new Set(rows.flatMap((r) => Object.keys(recordIn(r["bands"]))))];

/**
 * `occupationTypes`: a keyed row per type, not rolled, and one rolled d100 table per building column holding the types that have a band there.
 * @type {TableCodec}
 */
const occupationTypesCodec = {
  columns: [col("type", "string"), col("resolve", "string"), col("special", "string")],
  rolled: true,
  toDocs(table) {
    const name = tableName("occupationTypes");
    const rows = rowsIn(recordIn(table)["rows"]);
    const main = keyedResults(rows.map((r, i) => ({ key: String(i + 1), text: humanize(r["type"] ?? ""), row: { type: r["type"], resolve: r["resolve"], special: r["special"] } })));
    const subs = buildingsOf(rows).map((building) => {
      const results = rows.flatMap((r, i) => {
        const band = recordIn(r["bands"])[building];
        return isRecord(band) ? [resultData({ part: i + 1, text: humanize(r["type"] ?? ""), range: rangeFor(edgeOf(band["min"]), edgeOf(band["max"])) })] : [];
      });
      return { subKey: building, data: tableData({ name: subName(name, building), formula: "1d100", results }) };
    });
    return [...subs, { subKey: null, data: tableData({ name, formula: dieOf(rows.length), results: main, rolled: false }) }];
  },
  fromDocs(docs, read) {
    const subs = bySub(docs);
    const main = subs.get(null);
    /** @type {Row[]} */
    const rows = [];
    /** @type {Map<string, Row>} each row's bands by its part */
    const bandsByPart = new Map();
    for (const { part, result } of stampedIn(main)) {
      const row = readCols(main, result, read, ["type", "resolve"]);
      put(row, "special", read.cell(main, result, "special"), true);
      /** @type {Row} */
      const bands = {};
      row["bands"] = bands;
      rows.push(row);
      bandsByPart.set(part, bands);
    }
    for (const [building, doc] of subs) {
      if (building === null) continue;
      for (const { part, result } of stampedIn(doc)) {
        const { min, max } = rangeOf(result);
        const bands = bandsByPart.get(part);
        if (bands) bands[building] = { min, max };
      }
    }
    return { rows };
  },
  grows: (sub) => (sub === null ? LISTED : null),
  grow: (table) => withMember(table, "rows", [...rowsIn(recordIn(table)["rows"]), { bands: {} }]),
};

/** @type {BandSpec} */
const OCCUPATION_ROWS = {
  cols: ["occupation", "special"],
  text(b) {
    const occupation = String(wordsOf(b?.["occupation"]));
    const special = String(wordsOf(b?.["special"]));
    return special ? `${occupation} — ${special}` : occupation;
  },
};
/**
 * `occupationSubTables`: a rolled d100 table per category, a result per occupation, under an index.
 * @type {TableCodec}
 */
const occupationSubTablesCodec = {
  columns: [col("occupation", "string"), col("special", "string")],
  rolled: true,
  toDocs(table, ctx = {}) {
    const name = tableName("occupationSubTables");
    const categories = Object.entries(recordIn(recordIn(table)["categories"]));
    const subs = categories.map(([key, c]) => ({
      subKey: key,
      data: tableData({ name: subName(name, key), formula: "1d100", results: bandResults(bandsIn(recordIn(c)["rows"]), OCCUPATION_ROWS) }),
    }));
    return [...subs, indexTable({ name, entries: categories.map(([key]) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
  },
  fromDocs(docs, read) {
    /** @type {Record<string, unknown>} */
    const categories = {};
    for (const { part, sub } of readIndex(docs)) categories[part] = { rows: readBands(sub, read, { cols: ["occupation", "special"] }) };
    return { categories };
  },
  grows: (sub) => (sub === null ? KEYED : LISTED),
  grow(table, key, sub) {
    const categories = recordIn(recordIn(table)["categories"]);
    if (sub === null) return withMember(table, "categories", withKey(categories, key, { rows: [] }));
    return withMember(table, "categories", withMember(categories, sub, { rows: withBand(recordIn(categories[sub])["rows"]) }));
  },
};

/**
 * `occupationPackages`: a row per key; the key is the page's own folded words, so it is the `nameKey` column and the part is its hash.
 * @type {TableCodec}
 */
const occupationPackagesCodec = {
  columns: [col("nameKey", "string"), col("items", "json")],
  rolled: false,
  toDocs(table) {
    const results = Object.entries(recordIn(table)).map(([nameKey, items], i) => resultData({ part: hash36(nameKey), range: [i + 1, i + 1], row: { nameKey, items } }));
    assertUniqueParts("people.occupationPackages", results);
    return [{ subKey: null, data: tableData({ name: tableName("occupationPackages"), formula: dieOf(results.length), results }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    /** @type {Row} */
    const out = {};
    for (const { result } of stampedIn(main)) {
      const nameKey = read.cell(main, result, "nameKey");
      if (typeof nameKey === "string") out[nameKey] = read.cell(main, result, "items") ?? [];
    }
    return out;
  },
  grows: () => KEYED,
  grow: (table, key) => withKey(table, key, []),
};

/** `cultureAppearance`: a keyed row per culture holding the lists it has and its patronym words. */
const cultureAppearanceCodec = recordsCodec("cultureAppearance", {
  columns: [col("hair", "json"), col("eyes", "json"), col("patronymMale", "string"), col("patronymFemale", "string")],
  wrap: "cultures",
  encode(stored) {
    const culture = recordIn(stored);
    const patronym = recordIn(culture["patronym"]);
    return { hair: culture["hair"], eyes: culture["eyes"], patronymMale: patronym["male"], patronymFemale: patronym["female"] };
  },
  decode(cells) {
    const { patronymMale, patronymFemale, ...rest } = cells;
    /** @type {Row} */
    const patronym = {};
    put(patronym, "male", patronymMale ?? null);
    put(patronym, "female", patronymFemale ?? null);
    return { ...rest, ...(Object.keys(patronym).length ? { patronym } : {}) };
  },
});

const NAME_LISTS = Object.freeze(["male", "female", "surnames"]);

/**
 * `cultures`: a keyed row per culture, not rolled, and a rolled table per culture per name list, a result per name.
 * @type {TableCodec}
 */
const culturesCodec = {
  columns: [col("label", "string"), col("languageKey", "string"), col("race", "string"), col("alsoRaces", "json")],
  rolled: true,
  toDocs(table) {
    const name = tableName("cultures");
    const list = Object.entries(recordIn(recordIn(table)["list"]));
    /** @type {NonNullable<ReturnType<TableCodec["toDocs"]>>} */
    const out = [];
    for (const [id, culture] of list) {
      for (const field of NAME_LISTS) {
        const names = recordIn(culture)[field];
        if (!Array.isArray(names)) continue;
        const results = listIn(names).map((text, i) => resultData({ part: i + 1, text: wordsOf(text), range: [i + 1, i + 1] }));
        out.push({ subKey: `${id}.${field}`, data: tableData({ name: subName(name, `${id}.${field}`), formula: dieOf(results.length), results }) });
      }
    }
    const main = keyedResults(
      list.map(([key, c]) => {
        const culture = recordIn(c);
        return { key, row: { label: culture["label"], languageKey: culture["languageKey"], race: culture["race"], alsoRaces: culture["alsoRaces"] } };
      }),
    );
    return [...out, { subKey: null, data: tableData({ name, formula: dieOf(list.length), results: main, rolled: false }) }];
  },
  fromDocs(docs, read) {
    const subs = bySub(docs);
    const main = subs.get(null);
    /** @type {Record<string, Row>} */
    const list = {};
    for (const { part, result } of stampedIn(main)) {
      const culture = readCols(main, result, read, ["label", "languageKey", "race", "alsoRaces"]);
      for (const field of NAME_LISTS) {
        const doc = subs.get(`${part}.${field}`);
        if (doc) culture[field] = inOrder(doc).map((r) => read.text(r));
      }
      list[part] = culture;
    }
    return { list };
  },
  grows: (sub) => (sub === null ? KEYED : LISTED),
  grow(table, key, sub) {
    const list = recordIn(recordIn(table)["list"]);
    if (sub === null) return withMember(table, "list", withKey(list, key, Object.fromEntries(NAME_LISTS.map((field) => [field, []]))));
    const field = NAME_LISTS.find((name) => sub.endsWith(`.${name}`));
    if (!field) return null;
    const id = sub.slice(0, -field.length - 1);
    const culture = recordIn(list[id]);
    return withMember(table, "list", withMember(list, id, { ...culture, [field]: [...listIn(culture[field]), ""] }));
  },
};

/**
 * `dwarvenCastes`: a rolled d100 table, a result per caste in `order` holding its percentage (blank for the remainder).
 * @type {TableCodec}
 */
const dwarvenCastesCodec = {
  columns: [col("pct", "integer")],
  rolled: true,
  toDocs(table) {
    const caste = recordIn(table);
    const order = listIn(caste["order"]).map((id) => String(id));
    const known = order.map((id) => caste[`${id}Pct`]).filter((v) => typeof v === "number");
    const remainder = Math.max(0, 100 - known.reduce((a, b) => a + b, 0));
    let at = 0;
    const results = order.map((id) => {
      const pct = caste[`${id}Pct`];
      const w = Math.max(1, typeof pct === "number" ? pct : remainder);
      const range = [at + 1, at + w];
      at += w;
      return resultData({ part: id, text: wordsOf(caste[`${id}Label`]), range, row: { pct } });
    });
    return [{ subKey: null, data: tableData({ name: tableName("dwarvenCastes"), formula: "1d100", results }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    /** @type {string[]} */
    const order = [];
    /** @type {Row} */
    const out = { order };
    for (const { part, result } of stampedIn(main)) {
      order.push(part);
      out[`${part}Pct`] = read.cell(main, result, "pct");
      out[`${part}Label`] = read.text(result);
    }
    return out;
  },
  grows: () => KEYED,
  grow(table, key) {
    const caste = recordIn(table);
    const order = listIn(caste["order"]).map((id) => String(id));
    return order.includes(key) ? null : { ...caste, order: [...order, key] };
  },
};

/* ------------------------- registration ------------------------- */

/**
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const rarity = (tableId, codec) => {
  registerCodec(`${RARITY_DOC}.${tableId}`, codec);
};

/**
 * @param {string} tableId
 * @param {TableCodec} codec
 */
const people = (tableId, codec) => {
  registerCodec(`${PEOPLE_DOC}.${tableId}`, codec);
};

rarity("classRarityTables", classRarityTablesCodec);
rarity("rarityAvailability", rarityAvailabilityCodec);
rarity("specificQualificationMods", specificQualificationModsCodec);
rarity("randomHenchmanLevel", randomHenchmanLevelCodec);
rarity("classDistribution", classDistributionCodec);

people("classPercentages", classPercentagesCodec);
people("occupationTypes", occupationTypesCodec);
people("occupationSubTables", occupationSubTablesCodec);
people("occupationPackages", occupationPackagesCodec);
people("cultureAppearance", cultureAppearanceCodec);
people("cultures", culturesCodec);
people("ageByClass", rowListCodec("ageByClass", {
  columns: ["level", "noble", "magistrate", "commoner", "crusader", "mage", "thief"].map((k) => col(k, "integer")),
  nullBlank: true,
}));
people("proficienciesByAge", rowListCodec("proficienciesByAge", { columns: [col("count", "integer"), ...["human", "dwarf", "elf", "people1", "people2"].map((k) => col(k, "json"))] }));
people("hd0", rowListCodec("hd0", { columns: ["race", "noncombatant", "commoner", "militia", "fighter1"].map((k) => col(k, "string")) }));
people("dwarvenCastes", dwarvenCastesCodec);
