/* global game, foundry, CONST, RollTable, JournalEntry, Folder, fromUuid */
/**
 * Imported tables ⇄ Foundry documents.
 *
 * Every imported ruledata table can be EXPORTED as a Foundry document
 * (prefilled with the imported default) for audit and tweaking, and such a
 * document can be dropped back to OVERRIDE the table (registry priority 30,
 * above world imports — see `lib/tables.mjs`). Two shapes:
 *
 *  - ROLLABLE tables (a single d-range → entry list) round-trip through a
 *    native RollTable.
 *  - Everything else (grids, ladders, prose values) round-trips through a
 *    JournalEntry page holding pretty-printed JSON in a code block.
 *
 * The documents live on the ACKS library's shelves (the RollTable and
 * JournalEntry packs, `lib/library-target.mjs`); the sidebar is the fallback
 * when no shelf can be opened, and what it holds is retired the first time a
 * shelf opens. Exports read whatever the WORLD imported from the GM's own books.
 * See docs/location/DECISIONS.md, "Materialized tables live on the library's shelves".
 */
import { MODULE_ID } from "./constants.mjs";
import { findLibraryPack, loadLibrary } from "../lib/library.mjs";
import { ensureLibraryPack } from "../lib/library-target.mjs";
import { slug } from "../lib/vocab.mjs";
import { decodeEntities, htmlText } from "../lib/secrets.mjs";
import { codecFor, codecIds, parseTableId, stampedTableId } from "../lib/table-codecs.mjs";
import { whenPublished as classesPublished, publicationIncomplete as classesIncomplete } from "../classes/registry.mjs";

/** The root folder of every imported rules table, as a shelf and as the world's RollTables tab. */
export const FOLDER_NAME = "ACKS Imported Tables";
const JOURNAL_NAME = "ACKS Ruledata (Imported)";

/** Stamped on every document materialized here (folders, the journal) so the
 * remove sweep finds them without trusting names. */
const FLAG_DOCS = "ruledataDocs";
/** A RollTable's entry key — its identity across renames and refiling. */
const FLAG_KEY = "tableKey";

const lib = () => globalThis.acksExtras?.lib;

/**
 * A dropped result's text as its sheet shows it: the description reduced to
 * its words, else — for a result that links a document — that document's
 * name. Foundry's result editor saves edits as paragraphs (`<p>…</p>`).
 */
const resultText = (r) => htmlText(r.description) || String(r.name ?? "").trim();

/** "classPercentages" → "Class Percentages"; digits keep their place. */
const humanize = (s) =>
  String(s)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * The reader-facing name for an entry key. The raw dotted key
 * ("people.classPercentages.level.0") is machine identity and stays in flags
 * and the export-description. A key read this way assumes an undotted table
 * id; entries name themselves from their parts (`partsLabel`), which holds for
 * a dotted one too.
 */
export function entryLabel(key) {
  const [, tableId, ...rest] = String(key).split(".");
  if (!tableId) return humanize(key);
  return partsLabel(tableId, rest.length ? rest.join(".") : null);
}

/** "monsters.hills" + "veryRare" → "Monsters Hills — Very Rare". */
const partsLabel = (tableId, subId) => (subId ? `${humanize(tableId)} — ${humanize(subId)}` : humanize(tableId));

/* ------------------------- generic projections ------------------------- */

/**
 * Tables whose data is a set of COLUMNS, each an ascending band list
 * `[{min, max, <field>}]` read with one die: every column is its own RollTable
 * and its own drop target, and a column dropped back replaces that column
 * alone. `keyed` marks a field holding the engine's own keys (an outcome, a
 * rarity), shown humanized and read back only as a key the table already
 * holds; any other field is the reader's text as printed. `prefix` matches a
 * family of dotted table ids (one per terrain). `ownDie` marks a set whose
 * columns are separate tables on dice of their own, each rolled on its own
 * furthest band rather than the set's.
 */
const COLUMN_GRIDS = [
  { docId: "encounters", tableId: "territory", field: "outcome", keyed: true },
  { docId: "encounters", tableId: "rarity", field: "rarity", keyed: true },
  { docId: "encounters", tableId: "civilized", field: "name" },
  { docId: "encounters", prefix: "monsters.", field: "name" },
  { docId: "encounters", tableId: "terrainSubTables", field: "name", ownDie: true },
  { docId: "treasure", tableId: "gemValue", field: "value", fields: ["value", "type"], legend: "gemDice" },
  { docId: "treasure", tableId: "jewelryValue", field: "value", fields: ["value", "type"], legend: "jewelryDice" },
  // A gem or jewelry list's `keep` band, the one that leaves the lot as it was, is
  // kept across a drop where the band's range still stands.
  { docId: "treasure", tableId: "special", field: "result", ownDie: true, keep: ["keep"] },
  // The magic-item chain. A list's rows may carry a field beyond the ones shown
  // (a hop into another list, a link to an entry, a link to an arms grid), kept
  // across a drop where the row's range still stands. `fieldsBy` names the fields of each list of a set whose lists
  // differ.
  { docId: "magicItemTables", tableId: "classicType", field: "item", keep: ["hop"] },
  { docId: "magicItemTables", tableId: "classic", field: "item", fields: ["item", "cues"], ownDie: true, keep: ["hop", "ref", "arms"] },
  { docId: "magicItemTables", tableId: "heroic", field: "item", ownDie: true, keep: ["hop", "ref", "arms"] },
  { docId: "magicItemTables", tableId: "subtables", field: "item", fields: ["item", "cues"], ownDie: true, keep: ["ref", "arms"] },
  { docId: "magicItemTables", tableId: "scrollLanguages", field: "item" },
  { docId: "magicItemTables", tableId: "scrollSpellLevels", field: "level", ownDie: true },
  {
    docId: "magicItemTables",
    tableId: "treasureMaps",
    field: "place",
    ownDie: true,
    fieldsBy: { contents: ["place", "clues"], clueSpecifics: ["detail", "content", "obscurity"], clueConcealment: ["type", "text"], clueCode: ["type", "text"] },
  },
  { docId: "magicItemTables", tableId: "creatureType", field: "item" },
  // The Tome's weapon-kind list: each row names the kind of weapon a generic weapon row stands for, and keeps its link to the arms grid it picks.
  { docId: "magicItemTables", tableId: "weaponKinds", field: "item", keep: ["arms"] },
  { docId: "magicItemTables", prefix: "arms", field: "type", ownDie: true },
];

/** How a band with several `fields` reads as one result, and splits back. */
const FIELD_JOIN = " — ";

/** How the inner bands of a tail row read as one result, and split back. */
const SUB_JOIN = " · ";

/** The fields a grid's column shows: the first is required, the rest print where the band has them. */
const fieldsOf = (grid, subId) => grid.fieldsBy?.[subId] ?? grid.fields ?? [grid.field];

/** A result's text split into `fields`: the first parts one each, the last field the rest; an empty part is no field. */
function splitFields(text, fields) {
  const parts = text.split(FIELD_JOIN);
  const head = parts.slice(0, fields.length - 1);
  const rest = parts.slice(fields.length - 1).join(FIELD_JOIN);
  return Object.fromEntries(fields.map((f, i) => [f, i < head.length ? head[i] : i === head.length ? rest : ""]).filter(([, v]) => v !== ""));
}

/**
 * One band's result text. A tail row (`sub`, inner bands under an outer face)
 * reads as its inner bands, each "a-b: fields", so one result stands on the
 * face and the table still has one result per face.
 */
function bandText(b, grid, subId) {
  const fields = fieldsOf(grid, subId);
  const one = (x) => fields.map((f) => x[f]).filter((v) => v != null).join(FIELD_JOIN);
  return Array.isArray(b.sub) ? b.sub.map((s) => `${s.min}-${s.max}: ${one(s)}`).join(SUB_JOIN) : one(b);
}

/** The inverse of `bandText` for one result: a band, or a tail row when the text reads as inner bands. */
function textBand(min, max, text, grid, subId) {
  const fields = fieldsOf(grid, subId);
  const inner = text.split(SUB_JOIN).map((part) => /^(\d+)-(\d+): (.*)$/s.exec(part));
  if (inner.length && inner.every(Boolean)) return { min, max, sub: inner.map(([, a, z, rest]) => ({ min: +a, max: +z, ...splitFields(rest, fields) })) };
  return { min, max, ...splitFields(text, fields) };
}

/** The legend a value list prints above its bands, as one line the RollTable's description carries; null with none imported. */
function legendText(grid, docId) {
  const rows = lib().tables.getTable(docId, grid.legend)?.legend;
  return rows?.length ? rows.map((r) => `${r.dice} ${r.kind} (${r.avg})`).join(SUB_JOIN) : null;
}

/** Tables whose data is a set of LISTS, `{kind: [text, …]}`, each read with one die of its own length. */
const UNIFORM_LISTS = [{ docId: "encounters", tableId: "terrainEncounters" }];

const gridOf = (docId, tableId) =>
  COLUMN_GRIDS.find((g) => g.docId === docId && (g.tableId === tableId || (g.prefix && String(tableId).startsWith(g.prefix)))) ?? null;
const listOf = (docId, tableId) => UNIFORM_LISTS.find((l) => l.docId === docId && l.tableId === tableId) ?? null;

/** A table the column projector can read: an object of band arrays. */
const isColumnSet = (data) =>
  !!data && typeof data === "object" && !Array.isArray(data) && Object.values(data).every((col) => Array.isArray(col));
/** A table the list projector can read: an object of arrays of text. */
const isListSet = (data) =>
  !!data && typeof data === "object" && !Array.isArray(data) && Object.values(data).every((l) => Array.isArray(l) && l.every((x) => typeof x === "string"));

/** Case- and punctuation-blind text, for matching a reader's words to a key. */
const fold = slug;

/** Every key a keyed grid holds in its field, across all its columns. */
const keysOf = (table, field) => [...new Set(Object.values(table ?? {}).flat().map((b) => b?.[field]).filter(Boolean))];

/**
 * The key a result's text stands for, among the keys the table already holds
 * in that field — "Dangerous Terrain" and "dangerousTerrain" alike. Anything
 * else is refused: the engine branches on these keys, and a word it does not
 * know would be read as no outcome at all.
 */
function keyFor(text, keys) {
  const hit = keys.find((k) => fold(k) === fold(text));
  if (hit) return hit;
  throw new Error(game.i18n.format("ACKS-LOCATION.tables.unknownResult", { text, known: keys.map(humanize).join(", ") }));
}

/* ------------------------- entry enumeration ------------------------- */

/**
 * Flatten the registry into browser entries. occupationSubTables expands
 * into one entry per category (each category IS one d100 list). An entry is
 * `readOnly` when the importer's page read of a document names it (nothing the
 * engine reads comes from an override of it), and `readBy` then lists the
 * tables the engine reads instead.
 * @returns {{docId,tableId,subId,key,label,rollable,absent,readOnly,readBy}[]}
 */
export function listEntries() {
  const t = lib()?.tables;
  if (!t) return [];
  const out = [];
  const seen = new Set();
  for (const { id: docId, priority } of t.docInfo()) {
    if (priority !== t.PRIORITY.WORLD) continue; // enumerate what imports provided
    let doc;
    try {
      doc = t.getDoc(docId);
    } catch {
      continue;
    }
    for (const [tableId, data] of Object.entries(doc.tables ?? {})) {
      // Present, whatever shape it projects to: a table listed as sub-entries
      // must not also be listed below as expected-but-absent.
      seen.add(`${docId}.${tableId}`);
      if (gridOf(docId, tableId) && isColumnSet(data)) {
        for (const column of Object.keys(data)) out.push(entryOf(docId, tableId, column));
        continue;
      }
      if (listOf(docId, tableId) && isListSet(data)) {
        for (const [kind, list] of Object.entries(data)) if (list.length) out.push(entryOf(docId, tableId, kind));
        continue;
      }
      if (tableId === "occupationSubTables" && data?.categories) {
        for (const subId of Object.keys(data.categories)) {
          out.push(entryOf(docId, tableId, subId));
        }
        continue;
      }
      if (docId === "people" && tableId === "cultures" && data?.list) {
        // one NAME TABLE per culture per list (male/female/surnames)
        for (const [cultureId, c] of Object.entries(data.list)) {
          for (const field of ["male", "female", "surnames"]) {
            if (Array.isArray(c[field]) && c[field].length) {
              out.push(entryOf(docId, tableId, `${cultureId}.${field}`, { label: `${humanize(tableId)} — ${c.label ?? humanize(cultureId)} ${humanize(field)}` }));
            }
          }
        }
        continue;
      }
      if (docId === "rarity" && tableId === "classDistribution" && Array.isArray(data?.buckets)) {
        // the double-d100: one bucket table + one class table per bucket
        out.push(entryOf(docId, tableId, "buckets"));
        for (const b of data.buckets) out.push(entryOf(docId, tableId, `bucket.${b.id}`));
        continue;
      }
      if (docId === "people" && tableId === "occupationTypes" && Array.isArray(data?.rows)) {
        // one d100 occupant table per building column
        for (const col of OCCUPANT_COLUMNS) out.push(entryOf(docId, tableId, col));
        continue;
      }
      if (docId === "people" && tableId === "classPercentages" && Array.isArray(data?.rows)) {
        // one weighted class table per level row
        for (const r of data.rows) out.push(entryOf(docId, tableId, `level.${r.minLevel}`));
        continue;
      }
      out.push(entryOf(docId, tableId, null));
    }
  }

  // Every table the engine ASKS for but nothing has supplied, so a world that
  // has never run an importer still has a list to work from.
  for (const { docId, tableIds } of t.expectedTables?.() ?? []) {
    for (const tableId of tableIds ?? []) {
      if (seen.has(`${docId}.${tableId}`)) continue;
      seen.add(`${docId}.${tableId}`);
      out.push(entryOf(docId, tableId, null, { absent: true }));
    }
  }

  const pageReads = new Map();
  const readsOf = (docId) => {
    if (!pageReads.has(docId)) pageReads.set(docId, globalThis.acksExtras?.importer?.rawTablesOf?.(docId) ?? {});
    return pageReads.get(docId);
  };
  for (const entry of out) {
    const readBy = readsOf(entry.docId)[entry.tableId];
    entry.readOnly = !entry.absent && Array.isArray(readBy) && readBy.length > 0;
    entry.readBy = entry.readOnly ? [...readBy] : [];
  }

  return out.sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * The reader-facing name of a table id, derived from the id at render
 * ("typeClassic" → "Type Classic"); no printed name is stored.
 * @param {string} tableId
 */
export const tableLabel = (tableId) => humanize(tableId);

/**
 * The browser's groups: one per document, headed by the document's id made
 * readable, with the id kept as the hint. A group lists the tables the engine
 * reads (`entries`) apart from the importer's page reads (`reads`, each
 * `readOnly`), and counts the overridden tables: a table split into columns
 * is one override, whatever its column count.
 *
 * @param {Array<object>} rows `listEntries`' entries, each with `overridden`
 * @returns {Array<{docId: string, label: string, entries: object[], reads: object[], overriddenCount: number}>}
 */
export function groupEntries(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.docId)) groups.set(row.docId, { docId: row.docId, label: humanize(row.docId), entries: [], reads: [], overriddenCount: 0, overriddenTables: new Set() });
    const group = groups.get(row.docId);
    (row.readOnly ? group.reads : group.entries).push(row);
    if (row.overridden) group.overriddenTables.add(row.tableId);
  }
  return [...groups.values()].map(({ overriddenTables, ...group }) => ({ ...group, overriddenCount: overriddenTables.size }));
}

/**
 * Which groups open and where the window scrolls for a focus: the named
 * groups open and the rest collapse, and the first named group the window holds
 * is scrolled to. Without a focus, or when no group answers to one, every group
 * stays open, so a focus never leaves the window showing nothing.
 *
 * @param {Array<{docId: string}>} groups
 * @param {string[]} [focus] document ids, most wanted first
 * @returns {{open: Record<string, boolean>, scrollTo: string|null}}
 */
export function focusPlan(groups, focus) {
  const held = new Set(groups.map((g) => g.docId));
  const named = (Array.isArray(focus) ? focus : []).filter((id) => held.has(id));
  if (!named.length) return { open: Object.fromEntries(groups.map((g) => [g.docId, true])), scrollTo: null };
  return { open: Object.fromEntries(groups.map((g) => [g.docId, named.includes(g.docId)])), scrollTo: named[0] };
}

const OCCUPANT_COLUMNS = ["smallCot", "mediumCot", "mediumTownhouse", "largeTownhouse", "generalStreet"];

function entryOf(docId, tableId, subId, { absent = false, label = null } = {}) {
  const key = subId ? `${docId}.${tableId}.${subId}` : `${docId}.${tableId}`;
  return {
    docId, tableId, subId, key, label: label ?? partsLabel(tableId, subId),
    rollable: isRollable(docId, tableId, subId),
    /** True when the engine asks for this table and nothing has supplied it. */
    absent,
  };
}

/**
 * The page an entry's table was read from (lib `citeOf`): null for an absent
 * table, or one a Judge's override or a module sample supplies.
 */
export const entryCite = ({ docId, tableId }) => lib()?.tables?.citeOf?.(docId, tableId) ?? null;

/** Current EFFECTIVE data for an entry (override layer included). */
export function entryData({ docId, tableId, subId }) {
  const data = lib().tables.getTable(docId, tableId);
  if (subId == null) return data;
  // One column's bands, or one list: the slice its RollTable shows.
  if (gridOf(docId, tableId) || listOf(docId, tableId)) return data?.[subId] ?? null;
  if (tableId === "occupationSubTables") return data?.categories?.[subId];
  if (tableId === "cultures") {
    const [cultureId, field] = subId.split(".");
    return { names: data?.list?.[cultureId]?.[field] ?? [] };
  }
  if (tableId === "classDistribution") {
    if (subId === "buckets") return { buckets: (data?.buckets ?? []).map(({ id, min, max }) => ({ id, min, max })) };
    return (data?.buckets ?? []).find((b) => b.id === subId.split(".")[1]) ?? null;
  }
  if (tableId === "occupationTypes") return { column: subId, rows: data?.rows ?? [] };
  if (tableId === "classPercentages") return (data?.rows ?? []).find((r) => String(r.minLevel) === subId.split(".")[1]) ?? null;
  return data;
}

/* ------------------------- rollable kinds ------------------------- */

/**
 * A table is rollable when its data is one (range|weight) → text list:
 *  - occupationSubTables categories: d100 rows {min,max,occupation,special?}
 *  - cultures name lists: uniform draws (one table per culture per list)
 *  - classDistribution: bucket d100 bands + per-bucket class d100s
 *  - occupationTypes: one d100 occupant table per building column
 *  - classPercentages: weighted class table per level
 *  - dwarvenCastes: `order` lists ordinal caste ids; each id holds a percentage
 *    weight (`<id>Pct`, the remainder caste's is null) and the page's word for it (`<id>Label`)
 *  - randomHenchmanLevel: one die's bands {min,max,level}
 *  - a COLUMN_GRIDS column, or a UNIFORM_LISTS list
 */
export function isRollable(docId, tableId, subId) {
  if (subId != null)
    return (
      ["occupationSubTables", "cultures", "classDistribution", "occupationTypes", "classPercentages"].includes(tableId) ||
      !!gridOf(docId, tableId) ||
      !!listOf(docId, tableId)
    );
  return (docId === "people" && tableId === "dwarvenCastes") || (docId === "rarity" && tableId === "randomHenchmanLevel");
}

function rollTableSpec(entry, data) {
  const { docId, tableId } = entry;
  const grid = entry.subId != null ? gridOf(docId, tableId) : null;
  if (grid) {
    // The table's own die, read off its furthest band across every column: a
    // column whose last rows print nothing still rolls the die the table does.
    const table = lib().tables.getTable(docId, tableId) ?? {};
    const bands = grid.ownDie ? (data ?? []) : Object.values(table).flat();
    const top = Math.max(1, ...bands.map((b) => Number(b?.max ?? b?.min) || 0));
    const first = fieldsOf(grid, entry.subId)[0];
    const legend = grid.legend ? legendText(grid, docId) : null;
    return {
      formula: `1d${top}`,
      ...(legend ? { description: legend } : {}),
      results: (data ?? [])
        .filter((b) => b?.min != null && (Array.isArray(b.sub) || b[first] != null))
        .map((b) => ({
          range: [b.min, b.max ?? b.min],
          description: grid.keyed ? humanize(b[grid.field]) : bandText(b, grid, entry.subId),
        })),
    };
  }
  if (entry.subId != null && listOf(docId, tableId)) {
    const list = data ?? [];
    return {
      formula: `1d${Math.max(1, list.length)}`,
      results: list.map((text, i) => ({ range: [i + 1, i + 1], description: text })),
    };
  }
  if (entry.subId && tableId === "occupationSubTables") {
    const rows = data?.rows ?? [];
    return {
      formula: "1d100",
      results: rows.map((r) => ({
        range: [r.min ?? 1, r.max ?? r.min ?? 100],
        description: r.special ? `${r.occupation} — ${r.special}` : r.occupation,
      })),
    };
  }
  if (entry.subId && tableId === "cultures") {
    const names = data?.names ?? [];
    return {
      formula: `1d${Math.max(1, names.length)}`,
      results: names.map((n, i) => ({ range: [i + 1, i + 1], description: n })),
    };
  }
  if (entry.subId && tableId === "classDistribution") {
    if (entry.subId === "buckets") {
      return {
        formula: "1d100",
        results: (data?.buckets ?? []).map((b) => ({ range: [b.min ?? 1, b.max ?? b.min ?? 100], description: b.id })),
      };
    }
    return {
      formula: "1d100",
      results: (data?.rows ?? []).map((r) => ({ range: [r.min ?? 1, r.max ?? r.min ?? 100], description: r.class })),
    };
  }
  if (entry.subId && tableId === "occupationTypes") {
    const col = data?.column;
    const results = [];
    for (const r of data?.rows ?? []) {
      const b = r.bands?.[col];
      if (!b || b.min == null) continue;
      const label = r.type.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (c) => c.toUpperCase());
      results.push({ range: [b.min, b.max ?? b.min], description: r.special ? `${label} — ${r.special}` : label });
    }
    return { formula: "1d100", results: results.sort((a, b) => a.range[0] - b.range[0]) };
  }
  if (entry.subId && tableId === "classPercentages") {
    const weights = data?.weights ?? {};
    let at = 0;
    const results = [];
    for (const [cls, w] of Object.entries(weights)) {
      if (!(w > 0)) continue;
      results.push({ range: [at + 1, at + w], description: cls, weight: w });
      at += w;
    }
    return { formula: `1d${Math.max(1, at)}`, results };
  }
  if (docId === "people" && tableId === "dwarvenCastes") {
    const order = data.order ?? [];
    const known = order.map((id) => data[`${id}Pct`]).filter((v) => typeof v === "number");
    const remainder = Math.max(0, 100 - known.reduce((a, b) => a + b, 0));
    let at = 0;
    return {
      formula: "1d100",
      results: order.map((id) => {
        const w = typeof data[`${id}Pct`] === "number" ? data[`${id}Pct`] : remainder;
        const range = [at + 1, at + Math.max(1, w)];
        at += Math.max(1, w);
        return { range, description: data[`${id}Label`] ?? "" };
      }),
    };
  }
  if (docId === "rarity" && tableId === "randomHenchmanLevel") {
    // The die is the table's own, read off its bands: a band open below starts
    // at the die's first face.
    const formula = lib().tables.bandDie(data.rows);
    if (!formula) return null;
    return {
      formula,
      results: (data.rows ?? []).map((r) => ({
        range: [r.min ?? 1, r.max ?? r.min],
        description: `Level ${r.level}`,
      })),
    };
  }
  return null;
}

/** Parse a RollTable back into the entry's ruledata shape. */
function parseRollTable(entry, table) {
  const results = [...table.results].sort((a, b) => (a.range?.[0] ?? 0) - (b.range?.[0] ?? 0));
  // Decoded, because the rules data this rebuilds holds the words themselves.
  const textOf = resultText;
  const grid = entry.subId != null ? gridOf(entry.docId, entry.tableId) : null;
  if (grid) {
    // Rewrite ONE column; the others are kept as they read now.
    const current = foundry.utils.deepClone(lib().tables.getTable(entry.docId, entry.tableId) ?? {});
    const keys = grid.keyed ? keysOf(current, grid.field) : null;
    current[entry.subId] = results
      .filter((r) => textOf(r))
      .map((r) => {
        const [min, max] = r.range ?? [1, 1];
        if (grid.keyed) return { min, max, [grid.field]: keyFor(textOf(r), keys) };
        const band = textBand(min, max, textOf(r), grid, entry.subId);
        // A field the row carried that no result shows (a hop) is kept where the
        // same range stood before.
        const before = (grid.keep ?? []).length ? (current[entry.subId] ?? []).find((b) => b.min === min && b.max === max) : null;
        for (const f of grid.keep ?? []) if (before && before[f] !== undefined) band[f] = before[f];
        // A tail's inner bands keep the same fields where the same face and inner range stood.
        for (const inner of band.sub ?? []) {
          const was = (before?.sub ?? []).find((s) => s.min === inner.min && s.max === inner.max);
          for (const f of grid.keep ?? []) if (was && was[f] !== undefined) inner[f] = was[f];
        }
        return band;
      });
    return current;
  }
  if (entry.subId != null && listOf(entry.docId, entry.tableId)) {
    // A list is its entries in table order; ranges carry no weight in it.
    const current = foundry.utils.deepClone(lib().tables.getTable(entry.docId, entry.tableId) ?? {});
    current[entry.subId] = results.map(textOf).filter(Boolean);
    return current;
  }
  if (entry.subId && entry.tableId === "occupationSubTables") {
    const rows = results.map((r) => {
      const [min, max] = r.range ?? [1, 100];
      const [occupation, ...rest] = textOf(r).split(" — ");
      const row = { min, max, occupation: occupation.trim() };
      if (rest.length) row.special = rest.join(" — ").trim();
      return row;
    });
    // whole-table override: replace this category, keep the others as-is
    const current = lib().tables.getTable(entry.docId, entry.tableId);
    return { categories: { ...(current?.categories ?? {}), [entry.subId]: { rows } } };
  }
  if (entry.subId && entry.tableId === "cultures") {
    // names in table order — the drop rewrites ONE culture's ONE list
    const [cultureId, field] = entry.subId.split(".");
    const current = foundry.utils.deepClone(lib().tables.getTable(entry.docId, entry.tableId));
    const names = results.map(textOf).filter(Boolean);
    current.list = { ...(current.list ?? {}) };
    current.list[cultureId] = { ...(current.list[cultureId] ?? {}), [field]: names };
    return current;
  }
  if (entry.subId && entry.tableId === "classDistribution") {
    const current = foundry.utils.deepClone(lib().tables.getTable(entry.docId, entry.tableId));
    if (entry.subId === "buckets") {
      const byId = Object.fromEntries((current.buckets ?? []).map((b) => [b.id, b]));
      current.buckets = results.map((r) => {
        const [min, max] = r.range ?? [1, 100];
        const id = textOf(r);
        return { ...(byId[id] ?? { id, rows: [] }), id, min, max };
      });
      return current;
    }
    const bucketId = entry.subId.split(".")[1];
    const bucket = (current.buckets ?? []).find((b) => b.id === bucketId);
    if (!bucket) throw new Error(`unknown bucket: ${bucketId}`);
    bucket.rows = results.map((r) => {
      const [min, max] = r.range ?? [1, 100];
      return { min, max, class: textOf(r) };
    });
    return current;
  }
  if (entry.subId && entry.tableId === "occupationTypes") {
    // rewrite ONE building column's bands; row identity matches by type label
    const col = entry.subId;
    const current = foundry.utils.deepClone(lib().tables.getTable(entry.docId, entry.tableId));
    const byType = Object.fromEntries((current.rows ?? []).map((r) => [slug(r.type), r]));
    for (const r of current.rows ?? []) if (r.bands) delete r.bands[col];
    for (const res of results) {
      const label = textOf(res).split(" — ")[0];
      const row = byType[slug(label)];
      if (!row) continue;
      const [min, max] = res.range ?? [1, 100];
      row.bands = { ...(row.bands ?? {}), [col]: { min, max } };
    }
    return current;
  }
  if (entry.subId && entry.tableId === "classPercentages") {
    const level = Number(entry.subId.split(".")[1]);
    const current = foundry.utils.deepClone(lib().tables.getTable(entry.docId, entry.tableId));
    const row = (current.rows ?? []).find((r) => r.minLevel === level);
    if (!row) throw new Error(`unknown level row: ${level}`);
    const weights = {};
    for (const r of results) {
      const [min, max] = r.range ?? [0, 0];
      const w = Number(r.weight) || Math.max(0, max - min + 1);
      if (w > 0) weights[textOf(r)] = w;
    }
    row.weights = weights;
    return current;
  }
  if (entry.docId === "people" && entry.tableId === "dwarvenCastes") {
    // The i-th result is the table's i-th caste by its ordinal id; a label is
    // only ever stored as a label, never made into an id.
    const current = lib().tables.getTable(entry.docId, entry.tableId) ?? {};
    const out = { ...current };
    const order = [];
    let total = 0;
    for (const r of results) {
      const [min, max] = r.range ?? [0, 0];
      total += Math.max(0, max - min + 1);
    }
    results.forEach((r, i) => {
      const id = current.order?.[i] ?? `caste${i + 1}`;
      const [min, max] = r.range ?? [0, 0];
      const w = Math.max(0, max - min + 1);
      out[`${id}Pct`] = total > 0 ? Math.round((w * 100) / total) : 0;
      out[`${id}Label`] = textOf(r);
      order.push(id);
    });
    out.order = order;
    return out;
  }
  if (entry.docId === "rarity" && entry.tableId === "randomHenchmanLevel") {
    const rows = results.map((r) => {
      const [min, max] = r.range ?? [];
      const level = Number(textOf(r).match(/\d+/)?.[0] ?? 0);
      return { min, max, level };
    });
    return { rows };
  }
  throw new Error(`not a rollable entry: ${entry.key}`);
}

/* ------------------------- journal round-trip ------------------------- */

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function jsonPageContent(data) {
  return `<pre><code>${esc(JSON.stringify(data, null, 2))}</code></pre>`;
}

/** The JSON a journal page's `<code>` block holds, parsed (entities and tags stripped). */
export function parseJsonContent(html) {
  const m = String(html).match(/<code[^>]*>([\s\S]*?)<\/code>/);
  const raw = decodeEntities((m ? m[1] : String(html)).replace(/<[^>]+>/g, ""));
  return JSON.parse(raw.trim());
}

/* ------------------------- shelves ------------------------- */

/**
 * One of the library's shelves, opened and loaded, or null when no pack can
 * be opened — a seat that may not create one. The sidebar is the target then.
 * Loaded, because the reads are synchronous over `pack.contents`.
 */
async function openShelf(type) {
  const pack = await ensureLibraryPack(type);
  if (pack) await loadLibrary([type]);
  return pack;
}

/** The create/update/delete options that aim a write at a shelf. */
const packOpts = (pack) => (pack ? { pack: pack.collection } : {});

/** RollTable folders on the shelf, else the sidebar's. */
const folderDocs = (pack) => [...(pack ? pack.folders : game.folders)];
/** Every RollTable a pass may adopt: the shelf's, else the sidebar's. */
const tableDocs = (pack) => [...(pack ? pack.contents : game.tables)];
/** Every JournalEntry a pass may adopt: the shelf's, else the sidebar's. */
const journalDocs = (pack) => [...(pack ? pack.contents : game.journal)];

/**
 * What materialization owns among the given documents: the flagged tables and
 * every table filed in the flagged folder tree, the tree itself, and the
 * flagged journal. Identity is the flag, never the name. A table with a codec
 * (stamped `table.…`) is its own document, written by the provider and not
 * a projection: it, and every folder above it, are left out, so a legacy
 * root of the same name adopted for them is never swept.
 */
function materializedIn({ tables, folders, journals }) {
  const folderIds = new Set(
    folders.filter((f) => f.type === "RollTable" && f.getFlag(MODULE_ID, FLAG_DOCS)).map((f) => f.id),
  );
  for (const f of folders) {
    if (f.type === "RollTable" && f.folder && folderIds.has(f.folder.id)) folderIds.add(f.id);
  }
  const own = tables.filter((t) => stampedTableId(t));
  for (const t of own) for (let f = t.folder; f; f = f.folder) folderIds.delete(f.id);
  return {
    tables: tables.filter((t) => !stampedTableId(t) && (t.getFlag(MODULE_ID, FLAG_KEY) || (t.folder && folderIds.has(t.folder.id)))),
    folders: folders.filter((f) => folderIds.has(f.id)),
    journals: journals.filter((j) => j.getFlag(MODULE_ID, FLAG_DOCS)),
  };
}

/** Materialized documents the SIDEBAR holds — what the fallback wrote when no shelf could be opened. */
const sidebarMaterialized = () =>
  materializedIn({ tables: [...game.tables], folders: [...game.folders], journals: [...game.journal] });

/** Materialized documents on the shelves, read without opening them. */
function shelfMaterialized() {
  const tables = findLibraryPack("RollTable");
  const journals = findLibraryPack("JournalEntry");
  return materializedIn({
    tables: [...(tables?.contents ?? [])],
    folders: [...(tables?.folders ?? [])],
    journals: [...(journals?.contents ?? [])],
  });
}

/**
 * The RollTable shelf, with the sidebar's tables and folder tree retired the
 * moment it is open; the pass that follows rebuilds them on the shelf from
 * the registry. Tables before folders: a folder deleted first orphans its
 * contents to the sidebar root, where the tree filter no longer finds them.
 */
async function openTableShelf() {
  const pack = await openShelf("RollTable");
  if (!pack) return null;
  const { tables, folders } = sidebarMaterialized();
  if (tables.length) await RollTable.deleteDocuments(tables.map((t) => t.id));
  if (folders.length) await Folder.deleteDocuments(folders.map((f) => f.id));
  return pack;
}

/** The JournalEntry shelf, with the sidebar's ruledata journal retired the moment it is open. */
async function openJournalShelf() {
  const pack = await openShelf("JournalEntry");
  if (!pack) return null;
  for (const journal of sidebarMaterialized().journals) await journal.delete();
  return pack;
}

/* ------------------------- export ------------------------- */

/**
 * The root folder plus one child per ruledata doc ("People", "Rarity", …), so
 * the shelf groups tables the way the registry does. Both are flagged,
 * and the root is found by its flag.
 *
 * Every missing child is created in ONE call; folders must exist before the
 * tables that name them.
 *
 * @param {string[]} docIds  ruledata doc ids needing a folder
 * @param {object|null} pack  the RollTable shelf, or null for the sidebar
 * @returns {Promise<Map<string, Folder>>} docId → the folder its tables go in
 */
async function ensureFolders(docIds, pack) {
  const out = new Map();
  if (!docIds.length) return out;
  const isRoot = (f) => f.type === "RollTable" && !f.folder;
  let root = folderDocs(pack).find((f) => isRoot(f) && f.getFlag(MODULE_ID, FLAG_DOCS));
  if (!root) {
    root = await Folder.create(
      { name: FOLDER_NAME, type: "RollTable", flags: { [MODULE_ID]: { [FLAG_DOCS]: true } } },
      packOpts(pack),
    );
  }
  const children = new Map(
    folderDocs(pack)
      .filter((f) => f.type === "RollTable" && f.folder?.id === root.id)
      .map((f) => [f.name, f]),
  );
  const missing = [];
  for (const docId of docIds) {
    const name = humanize(docId);
    const child = children.get(name);
    if (child) out.set(docId, child);
    else if (!missing.some((m) => m.name === name)) missing.push({ docId, name });
  }
  if (missing.length) {
    const created = await Folder.createDocuments(
      missing.map(({ name }) => ({
        name,
        type: "RollTable",
        folder: root.id,
        sorting: "a",
        flags: { [MODULE_ID]: { [FLAG_DOCS]: true } },
      })),
      packOpts(pack),
    );
    // Core promises no order for the documents a batch returns, so each is matched by its name.
    const byName = new Map(created.map((folder) => [folder.name, folder]));
    for (const { docId, name } of missing) if (byName.has(name)) out.set(docId, byName.get(name));
  }
  return out;
}

/** One doc's folder — the single-entry path (the browser's Export button). */
const ensureFolder = async (docId, pack) => (await ensureFolders([docId], pack)).get(docId);

/** The ruledata journal on the shelf (else in the sidebar), or null. */
const findJournal = (pack) => journalDocs(pack).find((j) => j.getFlag(MODULE_ID, FLAG_DOCS)) ?? null;

async function ensureJournal(pack) {
  let journal = findJournal(pack);
  if (!journal) {
    journal = await JournalEntry.create(
      { name: JOURNAL_NAME, flags: { [MODULE_ID]: { [FLAG_DOCS]: true } } },
      packOpts(pack),
    );
  }
  return journal;
}

/** The table that IS this entry, found by its flagged key (never its name), or null. */
const findTable = (key, pack) => tableDocs(pack).find((t) => t.getFlag(MODULE_ID, FLAG_KEY) === key) ?? null;

/**
 * Does this table already hold exactly these results? Compared as a MULTISET,
 * never by position (an embedded collection reads back in some other order),
 * with entities decoded: a result's description is an HTML field whose storage
 * normalizes a bare `&` to `&amp;` (RR p. 374, JJ p. 202), and decoding is for
 * comparing only, since what is STORED is unchanged.
 * See docs/location/DECISIONS.md, "Result sets compare as a multiset, because storage reorders them".
 */
function resultsMatch(table, results) {
  const current = [...table.results];
  if (current.length !== results.length) return false;
  const norm = (r) => `${r.range?.[0]}|${r.range?.[1]}|${r.weight ?? 1}|${decodeEntities(r.description)}`;
  const stored = current.map(norm).sort();
  const wanted = results.map(norm).sort();
  return stored.every((row, i) => row === wanted[i]);
}

/**
 * The description a table carries: the legend the entry's source prints when
 * its dice cannot be one formula, else the note saying where it was exported
 * from. The legend is the Judge's own imported text, shown as text.
 */
const descriptionOf = (entry, spec) =>
  spec.description ? `<p>${esc(spec.description)}</p>` : game.i18n.format("ACKS-LOCATION.tables.exportedFrom", { key: entry.key });

/** The creation data for one entry's RollTable. */
const tableCreateData = (entry, spec, folderId) => ({
  name: entry.label,
  folder: folderId,
  formula: spec.formula,
  description: descriptionOf(entry, spec),
  results: spec.results,
  flags: { [MODULE_ID]: { [FLAG_KEY]: entry.key } },
});

/** The document-level update for an entry's existing RollTable (not results). */
const tableUpdateData = (entry, spec, folderId, id) => ({
  _id: id,
  name: entry.label,
  folder: folderId,
  formula: spec.formula,
  ...(spec.description ? { description: descriptionOf(entry, spec) } : {}),
  [`flags.${MODULE_ID}.${FLAG_KEY}`]: entry.key,
});

/**
 * Does the table already say what this entry would write? Checked so an
 * unchanged pass writes NOTHING (an update stamps `_stats.modifiedTime`).
 */
const tableIsCurrent = (table, entry, spec, folderId) =>
  table.name === entry.label &&
  (table.folder?.id ?? null) === folderId &&
  table.formula === spec.formula &&
  (!spec.description || table.description === descriptionOf(entry, spec)) &&
  table.getFlag(MODULE_ID, FLAG_KEY) === entry.key;

/** The starting page for a table nobody has supplied: a hint and an empty object. */
function placeholderContent() {
  return `<p><em>${game.i18n.localize("ACKS-LOCATION.tables.placeholderHint")}</em></p><pre><code>{}</code></pre>`;
}

/**
 * Materialize an entry as a document PREFILLED with its current effective
 * data, on the shelf its kind lives on. Re-export updates the same document.
 *
 * The single-entry path, for the browser's per-row Export button;
 * `materializeAll` batches the same decisions.
 * @returns {{uuid: string, kind: "rolltable"|"journal"}}
 */
export async function exportEntry(entry) {
  // A table the engine wants but nothing has supplied exports as a BLANK page
  // to author into — decided BEFORE the data is read, because reading an
  // absent table throws rather than answering null.
  let data = null;
  try {
    data = entry.absent ? null : entryData(entry);
  } catch {
    data = null;
  }
  if (entry.absent || data == null) {
    const journal = await ensureJournal(await openJournalShelf());
    const content = placeholderContent();
    const page = journal.pages.find((p) => p.name === entry.key);
    if (page) return { uuid: page.uuid, kind: "journal" };
    const [made] = await journal.createEmbeddedDocuments("JournalEntryPage", [
      { name: entry.key, type: "text", text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1 } },
    ]);
    return { uuid: made.uuid, kind: "journal", blank: true };
  }

  if (entry.rollable) {
    const spec = rollTableSpec(entry, data);
    const pack = await openTableShelf();
    const folder = await ensureFolder(entry.docId, pack);
    const existing = findTable(entry.key, pack);
    if (existing) {
      if (!resultsMatch(existing, spec.results)) {
        await existing.deleteEmbeddedDocuments("TableResult", existing.results.map((r) => r.id));
        await existing.createEmbeddedDocuments("TableResult", spec.results);
      }
      await existing.update(tableUpdateData(entry, spec, folder.id, existing.id));
      return { uuid: existing.uuid, kind: "rolltable" };
    }
    const table = await RollTable.create(tableCreateData(entry, spec, folder.id), packOpts(pack));
    return { uuid: table.uuid, kind: "rolltable" };
  }
  const journal = await ensureJournal(await openJournalShelf());
  const content = jsonPageContent(data);
  const page = journal.pages.find((p) => p.name === entry.key);
  if (page) {
    await page.update({ "text.content": content });
    return { uuid: page.uuid, kind: "journal" };
  }
  const [created] = await journal.createEmbeddedDocuments("JournalEntryPage", [
    { name: entry.key, type: "text", text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1 } },
  ]);
  return { uuid: created.uuid, kind: "journal" };
}

/* ------------------------- bulk materialization ------------------------- */

/**
 * Materialize EVERY imported table as a Foundry document. Prefilled exports
 * reuse/update matching existing documents; tables that consumers EXPECT
 * (lib's `tables.expectedTables`) but that no import provided get an EMPTY
 * placeholder, which the GM can fill by hand or replace by drag-drop.
 *
 * Writes are BATCHED (each kind collected and issued once); result sets, which
 * cannot be batched across documents, are compared first and rebuilt only
 * where they differ, so a pass that changes nothing writes nothing.
 *
 * Ordering is load-bearing: folders exist before the tables that name them,
 * and the stale-page sweep runs after the page writes have landed. The pass
 * waits for the classes registry's first publication before it reads any
 * entry, so the entry list, the writes and the sweep share one reading of it.
 *
 * A shelf is opened only when the pass has something for it, or when the
 * sidebar holds materialized documents to rebuild there; an empty registry
 * gains no empty JournalEntry pack.
 * See docs/location/DECISIONS.md, "Materializing tables batches its writes, and stops saying `text`".
 * @returns {{exported: number, placeholders: number}}
 */
export async function materializeAll() {
  await classesPublished();
  // A registry published from a read that missed a shelf names fewer classes than exist; nothing is written or swept from it (the registry has said so on the console).
  if (classesIncomplete()) return { exported: 0, placeholders: 0 };
  const entries = listEntries();
  const t = lib()?.tables;
  let exported = 0;
  let placeholders = 0;
  const onSidebar = sidebarMaterialized();

  /* --- RollTables: one folder pass, one create, one update, rebuilds only
     where the results actually moved. --- */
  const isCodec = (e) => !!codecFor(`${e.docId}.${e.tableId}`);
  const rollable = entries.filter((e) => e.rollable && !isCodec(e));
  const tablePack = rollable.length || onSidebar.tables.length || onSidebar.folders.length ? await openTableShelf() : null;
  const folders = await ensureFolders([...new Set(rollable.map((e) => e.docId))], tablePack);
  // A table that has a codec is its own document: an earlier pass's projection of it is deleted.
  if (codecIds().length) {
    const projection = (t) => !stampedTableId(t) && parseTableId(t.getFlag(MODULE_ID, FLAG_KEY) ?? "");
    const shelf = tablePack ?? (findLibraryPack("RollTable") ? await openTableShelf() : null);
    for (const pack of new Set([shelf, null])) {
      const ids = tableDocs(pack).filter(projection).map((t) => t.id);
      if (ids.length) await RollTable.deleteDocuments(ids, packOpts(pack));
    }
  }
  const creates = [];
  const updates = [];
  const rebuilds = [];
  for (const entry of rollable) {
    try {
      const spec = rollTableSpec(entry, entryData(entry));
      if (!spec) throw new Error("no rollable spec");
      const folderId = folders.get(entry.docId)?.id ?? null;
      const existing = findTable(entry.key, tablePack);
      if (existing) {
        if (!tableIsCurrent(existing, entry, spec, folderId)) updates.push(tableUpdateData(entry, spec, folderId, existing.id));
        if (!resultsMatch(existing, spec.results)) rebuilds.push({ table: existing, results: spec.results });
      } else {
        creates.push(tableCreateData(entry, spec, folderId));
      }
      exported++;
    } catch (err) {
      console.warn(`${MODULE_ID} | materialize failed for ${entry.key}`, err);
    }
  }
  if (creates.length) await RollTable.createDocuments(creates, packOpts(tablePack));
  if (updates.length) await RollTable.updateDocuments(updates, packOpts(tablePack));
  // Per table, necessarily: embedded documents batch only within one parent.
  // Read the ids before deleting — `table.results` is live.
  for (const { table, results } of rebuilds) {
    try {
      await table.deleteEmbeddedDocuments("TableResult", [...table.results].map((r) => r.id));
      await table.createEmbeddedDocuments("TableResult", results);
    } catch (err) {
      console.warn(`${MODULE_ID} | rebuilding results for "${table.name}" failed`, err);
    }
  }

  /* --- Journal pages: every create in one call, every changed page in
     another, and only then the stale sweep. --- */
  // An ABSENT entry is the placeholder loop's business, not the export loop's.
  const pageEntries = entries.filter((e) => !e.rollable && !e.absent && !isCodec(e));
  const have = new Set(entries.filter((e) => !e.absent).map((e) => `${e.docId}.${e.tableId}`));
  const expected = [];
  for (const { docId, tableIds } of t?.expectedTables?.() ?? []) {
    for (const tableId of tableIds) {
      const key = `${docId}.${tableId}`;
      if (!have.has(key)) expected.push(key);
    }
  }
  // Only CREATE the journal if there is something to put in it. An existing
  // one is still picked up when there is nothing to write, so the sweep below
  // retires its stale pages; a sidebar journal is retired outright.
  const wantJournal = pageEntries.length > 0 || expected.length > 0;
  const journalPack =
    wantJournal || onSidebar.journals.length || findLibraryPack("JournalEntry") ? await openJournalShelf() : null;
  const journal = wantJournal ? await ensureJournal(journalPack) : findJournal(journalPack);
  if (journal) {
    const pageCreates = [];
    const pageUpdates = [];
    const queued = new Set();
    const pageOf = (name) => journal.pages.find((p) => p.name === name);
    const textPage = (name, content) => ({
      name,
      type: "text",
      text: { content, format: CONST.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1 },
    });
    for (const entry of pageEntries) {
      try {
        const content = jsonPageContent(entryData(entry));
        const page = pageOf(entry.key);
        // Same content, same page: writing it back would only churn _stats.
        if (page) {
          if (page.text?.content !== content) pageUpdates.push({ _id: page.id, "text.content": content });
        } else if (!queued.has(entry.key)) {
          pageCreates.push(textPage(entry.key, content));
          queued.add(entry.key);
        }
        exported++;
      } catch (err) {
        console.warn(`${MODULE_ID} | materialize failed for ${entry.key}`, err);
      }
    }
    for (const key of expected) {
      if (pageOf(key) || queued.has(key)) continue; // reuse the existing one
      pageCreates.push(textPage(key, placeholderContent()));
      queued.add(key);
      placeholders++;
    }
    if (pageCreates.length) await journal.createEmbeddedDocuments("JournalEntryPage", pageCreates);
    if (pageUpdates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", pageUpdates);

    // Retire stale journal pages: those matching no current entry key and no
    // expected placeholder (e.g. a whole-table page of a table that now
    // materializes as RollTables).
    const valid = new Set([...pageEntries.map((e) => e.key), ...expected]);
    const stale = [...journal.pages].filter((p) => !valid.has(p.name)).map((p) => p.id);
    if (stale.length) await journal.deleteEmbeddedDocuments("JournalEntryPage", stale);
  }
  return { exported, placeholders };
}

/* ------------------------- removal ------------------------- */

/**
 * Everything materialization has put in this world, on the shelves and in
 * the sidebar both: the flagged RollTables, the folder tree, and the JSON
 * journal (`materializedIn` for what counts).
 *
 * @param {object} [options]
 * @param {boolean} [options.sidebar] only what the SIDEBAR holds — for a
 *   caller that is deleting the shelves whole and wants what is left over
 * @returns {{tables: object[], folders: object[], journals: object[]}}
 */
export function listMaterializedDocs({ sidebar = false } = {}) {
  const own = sidebarMaterialized();
  if (sidebar) return own;
  const shelved = shelfMaterialized();
  return {
    tables: [...shelved.tables, ...own.tables],
    folders: [...shelved.folders, ...own.folders],
    journals: [...shelved.journals, ...own.journals],
  };
}

/** How many documents removeMaterializedDocs would delete; `sidebar` as `listMaterializedDocs`. */
export function countMaterializedDocs(options = {}) {
  const { tables, folders, journals } = listMaterializedDocs(options);
  return tables.length + folders.length + journals.length;
}

/**
 * Delete every materialized document. DOCUMENTS only: the imported table DATA
 * in the world store stays registered, so automation keeps its values and the
 * next materialize rebuilds the documents from them. Deleted per collection —
 * a shelf's documents go through their pack, the sidebar's through the world.
 * The shelves are loaded first, since the listing reads only the documents a
 * shelf holds, and no read loads a shelf.
 */
export async function removeMaterializedDocs() {
  const shelved = ["RollTable", "JournalEntry"].filter((type) => findLibraryPack(type));
  if (shelved.length) await loadLibrary(shelved);
  const { tables, folders, journals } = listMaterializedDocs();
  const total = tables.length + folders.length + journals.length;
  const perCollection = (docs) => {
    const groups = new Map();
    for (const doc of docs) {
      const key = doc.pack ?? "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(doc.id);
    }
    return [...groups].map(([pack, ids]) => [pack ? { pack } : {}, ids]);
  };
  // Tables before folders: a folder deleted first would orphan its contents
  // to the root, where the tree filter no longer finds them.
  for (const [opts, ids] of perCollection(tables)) await RollTable.deleteDocuments(ids, opts);
  for (const journal of journals) await journal.delete();
  for (const [opts, ids] of perCollection(folders)) await Folder.deleteDocuments(ids, opts);
  return total;
}

/* ------------------------- override via drop ------------------------- */

/**
 * Parse a dropped document into the entry's ruledata shape.
 * Accepts a RollTable (rollable entries) or a JournalEntry/Page whose code
 * block carries JSON (any entry).
 */
export async function parseDrop(entry, dropData) {
  const doc = await fromUuid(dropData?.uuid ?? "");
  if (!doc) throw new Error("drop: document not found");
  const type = doc.documentName;
  if (type === "RollTable") {
    if (!entry.rollable) throw new Error(game.i18n.localize("ACKS-LOCATION.tables.notRollable"));
    return { data: parseRollTable(entry, doc), sourceUuid: doc.uuid, sourceName: doc.name };
  }
  if (type === "JournalEntryPage") {
    return { data: reshapeJson(entry, parseJsonContent(doc.text?.content ?? "")), sourceUuid: doc.uuid, sourceName: doc.name };
  }
  if (type === "JournalEntry") {
    const page = doc.pages.find((p) => p.name === entry.key) ?? doc.pages.find((p) => p.type === "text");
    if (!page) throw new Error("drop: journal has no text page");
    return { data: reshapeJson(entry, parseJsonContent(page.text?.content ?? "")), sourceUuid: page.uuid, sourceName: page.name };
  }
  throw new Error(game.i18n.format("ACKS-LOCATION.tables.badDropType", { type }));
}

/**
 * The whole table a JSON drop or an edit onto an entry stands for — what the
 * override replaces, since an override holds whole tables. An occupation
 * category, a grid column or a list may arrive as that slice alone (what the
 * browser's edit shows) and is merged into the table as it reads now.
 */
export function reshapeJson(entry, parsed) {
  if (!entry.subId) return parsed;
  if (entry.tableId === "occupationSubTables") {
    const current = lib().tables.getTable(entry.docId, entry.tableId);
    const category = parsed?.categories ? parsed.categories[entry.subId] : parsed;
    return { categories: { ...(current?.categories ?? {}), [entry.subId]: category } };
  }
  const grid = gridOf(entry.docId, entry.tableId);
  if ((grid || listOf(entry.docId, entry.tableId)) && Array.isArray(parsed)) {
    const current = foundry.utils.deepClone(lib().tables.getTable(entry.docId, entry.tableId) ?? {});
    const keys = grid?.keyed ? keysOf(current, grid.field) : null;
    current[entry.subId] = keys ? parsed.map((b) => ({ ...b, [grid.field]: keyFor(b?.[grid.field], keys) })) : parsed;
    return current;
  }
  // Other sub-entries (culture lists, distribution buckets, occupant
  // columns, level weights): a JSON drop must carry the WHOLE table's shape
  // — partial JSON merges are ambiguous; use a RollTable drop for one slice.
  return parsed;
}

/** Sub-entries whose slice `reshapeJson` merges back into the table. */
const sliceMerges = (entry) =>
  entry.tableId === "occupationSubTables" || !!gridOf(entry.docId, entry.tableId) || !!listOf(entry.docId, entry.tableId);

/**
 * What the browser's Edit shows for an entry: the slice where a saved slice
 * merges back (`reshapeJson`), else the whole table. An override holds whole
 * tables, so any other slice, saved, would stand in for the entire table.
 */
export function editableData(entry) {
  if (entry.subId == null || sliceMerges(entry)) return entryData(entry);
  return lib().tables.getTable(entry.docId, entry.tableId);
}
