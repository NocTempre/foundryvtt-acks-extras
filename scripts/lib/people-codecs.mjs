/**
 * The codecs of the `rarity` and `people` documents' engine tables as world
 * RollTables (`table-codecs.mjs`), registered when this file is imported,
 * before `init`. Pure: no Foundry import. A page read (`*Raw`, `*Prose`) is not
 * an engine table and stays in the setting.
 *
 * Shapes are those of `table-shapes.mjs`: keyed rows (`rarityAvailability`,
 * `classRestrictions`, `cultureAppearance`, the age and proficiency rows,
 * `hirelingAttributes`, `specificQualificationMods`), a rolled band list
 * (`randomHenchmanLevel`, `dwarvenCastes`), and an index with sub-tables where
 * the data nests (`classRarityTables`, `classDistribution`, `classPercentages`,
 * `occupationTypes`, `occupationSubTables`, `cultures`). Where a key is the
 * page's own words folded (`occupationPackages`) the row's part is a hash of
 * it and the words sit in a `nameKey` column.
 *
 * `fromDocs` returns the JSON the henchmen, character and vitals readers
 * parse. A name or list entry is the result's `description`; a key the engine
 * branches on is a `choice` column. Where this is stored and why is
 * `docs/lib/DECISIONS.md`, "Encounter, rarity and people tables are RollTables".
 */
import { LANG_PREFIX } from "./constants.mjs";
import { hash36 } from "../importer/printed-name.mjs";
import { rangeFor, rangeOf, registerCodec } from "./table-codecs.mjs";
import { bandDie } from "./tables.mjs";
import {
  assertUniqueParts, bandResults, bySub, col, dieOf, humanize, indexTable, inOrder, keyedResults, mainOf, put, readBands, readCols,
  readIndex, recordsCodec, resultData, rowListCodec, say, scalarCodec, stampedIn, subName, tableData, tableName, uuidOf,
} from "./table-shapes.mjs";

/** The lang root of the words a codec writes into a result (`<root>.henchmanLevel`). */
const TABLE_TEXT_PREFIX = `${LANG_PREFIX}.tableText`;

/** The class rarity tiers, best to worst: `RARITY_TIERS` in `henchmen/config.mjs`. */
export const RARITY_KEYS = Object.freeze(["ubiquitous", "common", "uncommon", "rare", "veryRare", "extremelyRare", "legendary"]);

const RARITY_DOC = "rarity";
const PEOPLE_DOC = "people";

/** Cumulative ranges for weights: a positive weight takes its width after the last; a zero weight sits off the die, `[0, 0]`, and never draws. */
function cumulative(weights) {
  let at = 0;
  return weights.map((w) => {
    if (!(w > 0)) return { range: [0, 0], weight: 1 };
    const range = [at + 1, at + w];
    at += w;
    return { range, weight: w };
  });
}

/** A weight read back from a result: its own where the range is on the die, zero where it is off it. */
const weightOf = (result) => ((result.range?.[0] ?? 0) < 1 ? 0 : Number(result.weight) || 0);

/* ------------------------- rarity ------------------------- */

/** `classRarityTables`: a table per variant (description its label), a keyed row per tier holding its classes, none rolled. */
const classRarityTablesCodec = {
  columns: [col("classes", "json")],
  rolled: false,
  toDocs(table, ctx = {}) {
    const name = tableName("classRarityTables");
    const variants = Object.entries(table?.variants ?? {});
    const subs = variants.map(([key, v]) => ({
      subKey: key,
      data: tableData({
        name: subName(name, key),
        formula: dieOf(Object.keys(v?.tiers ?? {}).length),
        description: typeof v?.label === "string" ? v.label : "",
        results: keyedResults(Object.entries(v?.tiers ?? {}).map(([tier, classes]) => ({ key: tier, row: { classes } }))),
      }),
    }));
    return [...subs, indexTable({ name, entries: variants.map(([key]) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
  },
  fromDocs(docs, read) {
    const variants = {};
    for (const { part, sub } of readIndex(docs)) {
      const tiers = {};
      for (const { part: tier, result } of stampedIn(sub)) tiers[tier] = read.cell(sub, result, "classes") ?? [];
      const label = read.text({ description: sub.description });
      variants[part] = { tiers, ...(label ? { label } : {}) };
    }
    return { variants };
  },
};

/** `rarityAvailability`: a keyed row per rarity holding its availability by market class. */
const rarityAvailabilityCodec = {
  columns: [col("rarity", "choice", RARITY_KEYS), col("byMarketClass", "json")],
  rolled: false,
  toDocs(table) {
    const entries = (table?.rows ?? []).map((r) => ({ key: String(r?.rarity), row: { rarity: r?.rarity, byMarketClass: r?.byMarketClass } }));
    const results = keyedResults(entries);
    assertUniqueParts("rarity.rarityAvailability", results);
    return [{ subKey: null, data: tableData({ name: tableName("rarityAvailability"), formula: dieOf(entries.length), results }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    return { rows: stampedIn(main).map(({ result }) => readCols(main, result, read, ["rarity", "byMarketClass"])) };
  },
};

/** `specificQualificationMods`: keyed rows of mixed figures; a string is `text`, any other value `value`. */
const specificQualificationModsCodec = {
  columns: [col("text", "string"), col("value", "json")],
  rolled: false,
  toDocs(table) {
    const entries = Object.entries(table ?? {}).map(([key, v]) => ({ key, row: typeof v === "string" ? { text: v } : { value: v } }));
    return [{ subKey: null, data: tableData({ name: tableName("specificQualificationMods"), formula: dieOf(entries.length), results: keyedResults(entries) }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    const out = {};
    for (const { part, result } of stampedIn(main)) out[part] = read.cell(main, result, "text") ?? read.cell(main, result, "value");
    return out;
  },
};

/** `randomHenchmanLevel`: a rolled band list, the level each band gives; a band open below stays open (no `min`). */
const HENCHMAN_LEVEL = { cols: ["level"] };
const randomHenchmanLevelCodec = {
  columns: [col("level", "integer")],
  rolled: true,
  toDocs(table) {
    const rows = table?.rows ?? [];
    const results = rows.map((r, i) => resultData({ part: i + 1, text: say(`${TABLE_TEXT_PREFIX}.henchmanLevel`, { n: r?.level }), range: rangeFor(r?.min, r?.max), row: { level: r?.level } }));
    return [{ subKey: null, data: tableData({ name: tableName("randomHenchmanLevel"), formula: bandDie(rows) ?? dieOf(1), results }) }];
  },
  fromDocs: (docs, read) => ({ rows: readBands(mainOf(docs), read, HENCHMAN_LEVEL) }),
};

/** `classDistribution`: a rolled main whose bands link one rolled table per bucket, each a band list of classes. */
const BUCKET_ROWS = { cols: ["class"], text: (b) => humanize(b.class) };
const classDistributionCodec = {
  columns: [col("class", "string")],
  rolled: true,
  toDocs(table, ctx = {}) {
    const name = tableName("classDistribution");
    const buckets = table?.buckets ?? [];
    const subs = buckets.map((b) => ({ subKey: String(b.id), data: tableData({ name: subName(name, b.id), formula: "1d100", results: bandResults(b.rows, BUCKET_ROWS) }) }));
    const entries = buckets.map((b) => ({ key: String(b.id), range: rangeFor(b.min, b.max) }));
    return [...subs, indexTable({ name, entries, uuidFor: (key) => uuidOf(ctx, key), rolled: true, formula: "1d100" })];
  },
  fromDocs(docs, read) {
    return {
      buckets: readIndex(docs).map(({ part, result, sub }) => {
        const { min, max } = rangeOf(result);
        const bucket = { id: part };
        put(bucket, "min", min);
        put(bucket, "max", max);
        bucket.rows = readBands(sub, read, BUCKET_ROWS);
        return bucket;
      }),
    };
  },
};

/* ------------------------- people ------------------------- */

/** `classPercentages`: a rolled table per level row, a result per class weighted by its percentage, under an index of the rows. */
const classPercentagesCodec = {
  columns: [col("minLevel", "integer"), col("maxLevel", "integer")],
  rolled: true,
  toDocs(table, ctx = {}) {
    const name = tableName("classPercentages");
    const rows = table?.rows ?? [];
    const subs = rows.map((r) => {
      const classes = Object.entries(r?.weights ?? {});
      const spans = cumulative(classes.map(([, w]) => w));
      const total = classes.reduce((sum, [, w]) => sum + (w > 0 ? w : 0), 0);
      const results = classes.map(([cls], i) => resultData({ part: cls, text: humanize(cls), range: spans[i].range, weight: spans[i].weight }));
      return { subKey: `level.${r.minLevel}`, data: tableData({ name: subName(name, `level.${r.minLevel}`), formula: dieOf(total), results }) };
    });
    const entries = rows.map((r) => ({ key: `level.${r.minLevel}`, row: { minLevel: r.minLevel, maxLevel: r.maxLevel } }));
    return [...subs, indexTable({ name, entries, uuidFor: (key) => uuidOf(ctx, key) })];
  },
  fromDocs(docs, read) {
    return {
      rows: readIndex(docs).map(({ result, sub, main }) => {
        const weights = {};
        for (const { part, result: r } of stampedIn(sub)) weights[part] = weightOf(r);
        return { weights, ...readCols(main, result, read, ["minLevel", "maxLevel"]) };
      }),
    };
  },
};

/** The building columns an occupation type's bands name, in the order they first appear. */
const buildingsOf = (rows) => [...new Set(rows.flatMap((r) => Object.keys(r?.bands ?? {})))];

/** `occupationTypes`: a keyed row per type, not rolled, and one rolled d100 table per building column holding the types that have a band there. */
const occupationTypesCodec = {
  columns: [col("type", "string"), col("resolve", "string"), col("special", "string")],
  rolled: true,
  toDocs(table) {
    const name = tableName("occupationTypes");
    const rows = table?.rows ?? [];
    const main = keyedResults(rows.map((r, i) => ({ key: String(i + 1), text: humanize(r?.type ?? ""), row: { type: r?.type, resolve: r?.resolve, special: r?.special } })));
    const subs = buildingsOf(rows).map((building) => {
      const results = rows.flatMap((r, i) => {
        const band = r?.bands?.[building];
        return band ? [resultData({ part: i + 1, text: humanize(r?.type ?? ""), range: rangeFor(band.min, band.max) })] : [];
      });
      return { subKey: building, data: tableData({ name: subName(name, building), formula: "1d100", results }) };
    });
    return [...subs, { subKey: null, data: tableData({ name, formula: dieOf(rows.length), results: main, rolled: false }) }];
  },
  fromDocs(docs, read) {
    const subs = bySub(docs);
    const main = subs.get(null);
    const rows = [];
    const byPart = new Map();
    for (const { part, result } of stampedIn(main)) {
      const row = readCols(main, result, read, ["type", "resolve"]);
      put(row, "special", read.cell(main, result, "special"), true);
      row.bands = {};
      rows.push(row);
      byPart.set(part, row);
    }
    for (const [building, doc] of subs) {
      if (building === null) continue;
      for (const { part, result } of stampedIn(doc)) {
        const { min, max } = rangeOf(result);
        if (byPart.has(part)) byPart.get(part).bands[building] = { min, max };
      }
    }
    return { rows };
  },
};

/** `occupationSubTables`: a rolled d100 table per category, a result per occupation, under an index. */
const OCCUPATION_ROWS = { cols: ["occupation", "special"], text: (b) => (b.special ? `${b.occupation} — ${b.special}` : String(b.occupation ?? "")) };
const occupationSubTablesCodec = {
  columns: [col("occupation", "string"), col("special", "string")],
  rolled: true,
  toDocs(table, ctx = {}) {
    const name = tableName("occupationSubTables");
    const categories = Object.entries(table?.categories ?? {});
    const subs = categories.map(([key, c]) => ({ subKey: key, data: tableData({ name: subName(name, key), formula: "1d100", results: bandResults(c?.rows, OCCUPATION_ROWS) }) }));
    return [...subs, indexTable({ name, entries: categories.map(([key]) => ({ key })), uuidFor: (key) => uuidOf(ctx, key) })];
  },
  fromDocs(docs, read) {
    const categories = {};
    for (const { part, sub } of readIndex(docs)) categories[part] = { rows: readBands(sub, read, { cols: ["occupation", "special"] }) };
    return { categories };
  },
};

/** `occupationPackages`: a row per key; the key is the page's own folded words, so it is the `nameKey` column and the part is its hash. */
const occupationPackagesCodec = {
  columns: [col("nameKey", "string"), col("items", "json")],
  rolled: false,
  toDocs(table) {
    const results = Object.entries(table ?? {}).map(([nameKey, items], i) => resultData({ part: hash36(nameKey), range: [i + 1, i + 1], row: { nameKey, items } }));
    assertUniqueParts("people.occupationPackages", results);
    return [{ subKey: null, data: tableData({ name: tableName("occupationPackages"), formula: dieOf(results.length), results }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    const out = {};
    for (const { result } of stampedIn(main)) {
      const nameKey = read.cell(main, result, "nameKey");
      if (nameKey !== null) out[nameKey] = read.cell(main, result, "items") ?? [];
    }
    return out;
  },
};

/** `cultureAppearance`: a keyed row per culture holding the lists it has and its patronym words. */
const cultureAppearanceCodec = recordsCodec("cultureAppearance", {
  columns: [col("hair", "json"), col("eyes", "json"), col("patronymMale", "string"), col("patronymFemale", "string")],
  wrap: "cultures",
  encode: (v) => ({ hair: v.hair, eyes: v.eyes, patronymMale: v.patronym?.male, patronymFemale: v.patronym?.female }),
  decode(cells) {
    const { patronymMale, patronymFemale, ...rest } = cells;
    const patronym = {};
    put(patronym, "male", patronymMale ?? null);
    put(patronym, "female", patronymFemale ?? null);
    return { ...rest, ...(Object.keys(patronym).length ? { patronym } : {}) };
  },
});

const NAME_LISTS = Object.freeze(["male", "female", "surnames"]);

/** `cultures`: a keyed row per culture, not rolled, and a rolled table per culture per name list, a result per name. */
const culturesCodec = {
  columns: [col("label", "string"), col("languageKey", "string"), col("race", "string"), col("alsoRaces", "json")],
  rolled: true,
  toDocs(table) {
    const name = tableName("cultures");
    const list = Object.entries(table?.list ?? {});
    const out = [];
    for (const [id, culture] of list) {
      for (const field of NAME_LISTS) {
        const names = culture?.[field];
        if (!Array.isArray(names)) continue;
        const results = names.map((text, i) => resultData({ part: i + 1, text, range: [i + 1, i + 1] }));
        out.push({ subKey: `${id}.${field}`, data: tableData({ name: subName(name, `${id}.${field}`), formula: dieOf(names.length), results }) });
      }
    }
    const main = keyedResults(list.map(([key, c]) => ({ key, row: { label: c?.label, languageKey: c?.languageKey, race: c?.race, alsoRaces: c?.alsoRaces } })));
    return [...out, { subKey: null, data: tableData({ name, formula: dieOf(list.length), results: main, rolled: false }) }];
  },
  fromDocs(docs, read) {
    const subs = bySub(docs);
    const main = subs.get(null);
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
};

/** `dwarvenCastes`: a rolled d100 table, a result per caste in `order` holding its percentage (blank for the remainder). */
const dwarvenCastesCodec = {
  columns: [col("pct", "integer")],
  rolled: true,
  toDocs(table) {
    const order = table?.order ?? [];
    const known = order.map((id) => table[`${id}Pct`]).filter((v) => typeof v === "number");
    const remainder = Math.max(0, 100 - known.reduce((a, b) => a + b, 0));
    let at = 0;
    const results = order.map((id) => {
      const pct = table[`${id}Pct`];
      const w = Math.max(1, typeof pct === "number" ? pct : remainder);
      const range = [at + 1, at + w];
      at += w;
      return resultData({ part: id, text: table[`${id}Label`] ?? "", range, row: { pct } });
    });
    return [{ subKey: null, data: tableData({ name: tableName("dwarvenCastes"), formula: "1d100", results }) }];
  },
  fromDocs(docs, read) {
    const main = mainOf(docs);
    const out = { order: [] };
    for (const { part, result } of stampedIn(main)) {
      out.order.push(part);
      out[`${part}Pct`] = read.cell(main, result, "pct");
      out[`${part}Label`] = read.text(result);
    }
    return out;
  },
};

/* ------------------------- registration ------------------------- */

const rarity = (tableId, codec) => registerCodec(`${RARITY_DOC}.${tableId}`, codec);
const people = (tableId, codec) => registerCodec(`${PEOPLE_DOC}.${tableId}`, codec);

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
people("classRestrictions", recordsCodec("classRestrictions", { columns: [col("sex", "string")], wrap: "classes" }));
people("cultures", culturesCodec);
people("hirelingAttributes", scalarCodec("hirelingAttributes", "string"));
people("ageByClass", rowListCodec("ageByClass", {
  columns: ["level", "noble", "magistrate", "commoner", "crusader", "mage", "thief"].map((k) => col(k, "integer")),
  nullBlank: true,
}));
people("proficienciesByAge", rowListCodec("proficienciesByAge", { columns: [col("count", "integer"), ...["human", "dwarf", "elf", "people1", "people2"].map((k) => col(k, "json"))] }));
people("hd0", rowListCodec("hd0", { columns: ["race", "noncombatant", "commoner", "militia", "fighter1"].map((k) => col(k, "string")) }));
people("dwarvenCastes", dwarvenCastesCodec);
