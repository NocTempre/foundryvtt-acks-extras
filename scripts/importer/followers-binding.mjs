/**
 * Followers assembly: the raw RR pp. 334-337 reads → the four engine tables
 * the follower roll reads (`henchmen/rules/followers.mjs`).
 *
 * The extractions (`books/rr/table-extractions-followers.mjs`, document `followers`)
 * read the class grid's cells, each troop page's label and type columns, and
 * the companion level sentence as printed. This binding turns them into
 * tables, reading structure and never naming a row:
 *
 * - `followersByClass`: one row per class, `class` its lowercased label, the
 *   stronghold's name and value, the grants its Followers Gained cell parses
 *   to (`parseGained`), and `troopTables`, the troop groups whose heading
 *   names the class.
 * - `troopTypeTables`: `tables` holds each group's bands under the id
 *   `troops1`, `troops2`… in print order across both pages, `labels` its
 *   heading as printed.
 * - `companionLevel`: the level bands of the companion roll.
 * - `followerLoyalty`: `fanatic.classes`, the classes whose special rules
 *   cell carries the followers' loyalty-and-morale clause.
 *
 * Each table assembles on its own, so a read that drifted costs its table and
 * nothing beside it. A clause or a band that does not fit the grammar is
 * reported with the class or group it sat in and yields nothing; no kind, level
 * or die is defaulted. No value ships: every figure arrives from the Judge's
 * own book.
 */
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { getLayer, PRIORITY } from "../lib/tables.mjs";
import { assembledDoc } from "./produces.mjs";

/** The raw document the extractions read into; the engine tables join it. */
export const FOLLOWERS_DOC_ID = "followers";

/** The engine tables this binding assembles, each with the raw tables it is read from. */
export const PRODUCES = Object.freeze({
  [FOLLOWERS_DOC_ID]: Object.freeze({
    followersByClass: Object.freeze(["classGrid", "troopTypesA", "troopTypesB"]),
    troopTypeTables: Object.freeze(["troopTypesA", "troopTypesB"]),
    companionLevel: "companionProse",
    followerLoyalty: "classGrid",
  }),
});

/** The raw tables that print troop type groups, in page order. */
export const TROOP_PAGES = Object.freeze(["troopTypesA", "troopTypesB"]);

/** The kind a grant's noun names, by the noun's last word; a noun not here is a companion or is unread. */
const KIND_WORDS = Object.freeze({ troops: "troops", mercs: "troops", apprentices: "apprentices" });

/** A Followers Gained clause: dice, an optional multiplier, a level or a level range, then the noun. */
const CLAUSE = /^(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*(?:[×x*]\s*(\d+))?\s*(\d+)(?:\s*-\s*(\d+))?\s*level\s+(.+?)\s*$/i;

/** The followers' loyalty-and-morale clause a special rules cell carries; the figure is any signed whole number. */
const LOYALTY_CLAUSE = /\bfollowers\s*[+-]?\s*\d+\s*morale\s*and\s*loyalty\b/i;

/**
 * Text with the page's typography folded: dashes to a hyphen, ordinal suffixes
 * removed wherever they landed (glued to a figure, or a run of their own the
 * text layer set before or after the line), spacing collapsed.
 */
export function plain(text) {
  return String(text ?? "")
    .replace(/[−–—]/g, "-")
    .replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1")
    .replace(/\b(?:st|nd|rd|th)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The forms a word takes in the plural: `s`, `es`, a `y` as `ies`, an `f` or `fe` as `ves`. */
export function pluralForms(word) {
  const forms = new Set([word, `${word}s`, `${word}es`]);
  if (/[^aeiou]y$/.test(word)) forms.add(`${word.slice(0, -1)}ies`);
  if (/fe?$/.test(word)) forms.add(word.replace(/fe?$/, "ves"));
  return forms;
}

/** Text folded to its words: lowercase letters, anything else a single space. */
export function letters(text) {
  return String(text ?? "").toLowerCase().replace(/[^\p{L}]+/gu, " ").trim();
}

/**
 * A row's Followers Gained cell as grants. Clauses start at each dice
 * expression; a clause reads as dice, an optional `×` multiplier, a level or a
 * level range, then a noun. The noun's last word names the kind (`KIND_WORDS`),
 * or is the row's own class word, plural allowed, for a companion. A range
 * sets `levelDie`, a single level sets `level`, and the formula is ready for a
 * roll with its dice bracketed where a multiplier follows. Any other clause
 * is reported and yields no grant.
 *
 * @param {string} cell the raw Followers Gained text
 * @param {string} label the row's class label
 * @returns {{grants: Array<{kind: string, formula: string, level?: number, levelDie?: boolean}>, unread: string[]}}
 */
export function parseGained(cell, label) {
  const own = letters(label).split(" ").at(-1) ?? "";
  const grants = [];
  const unread = [];
  for (const chunk of plain(cell).split(/(?<!\d)(?=\d+d\d+)/i)) {
    const clause = chunk.trim();
    if (!clause) continue;
    const m = CLAUSE.exec(clause);
    if (!m) {
      unread.push(clause);
      continue;
    }
    const noun = letters(m[5]).split(" ").at(-1) ?? "";
    const kind = KIND_WORDS[noun] ?? (own && pluralForms(own).has(noun) ? "companions" : null);
    if (!kind) {
      unread.push(clause);
      continue;
    }
    const dice = m[1].replace(/\s+/g, "");
    const grant = { kind, formula: m[2] ? `(${dice})*${m[2]}` : dice };
    if (m[4] != null) grant.levelDie = true;
    else grant.level = Number(m[3]);
    grants.push(grant);
  }
  return { grants, unread };
}

/** A stronghold cell as its name and its value: `{stronghold, value}`, value null where the cell ends in no figure. */
export function parseStronghold(cell) {
  const text = String(cell ?? "").replace(/\s+/g, " ").trim();
  const m = /^(.*?)\s*(\d[\d,]*)\s*gp$/i.exec(text);
  if (!m) return { stronghold: text || null, value: null };
  return { stronghold: m[1] || null, value: Number(m[2].replace(/,/g, "")) };
}

/** A band label as `{min, max}`: a range, or a lone figure; null for any other text. A top that prints as 00 is a hundred. */
export function parseBand(label) {
  const t = plain(label);
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(t);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    return { min, max: max < min ? max + 100 : max };
  }
  const single = /^\d+$/.exec(t);
  return single ? { min: Number(t), max: Number(t) } : null;
}

/** The raw rows of a grid table in print order, a placeholder row (`__missing`) left out. */
function rowsOf(table) {
  return Object.values(table ?? {}).filter((row) => row && typeof row === "object" && !row.__missing);
}

/**
 * The troop groups both pages print. A row with a band label and a type is a
 * band of the group above it; any other row is a heading, its label and its
 * type cell rejoined because a long heading spills past the label column. A
 * group takes the id `troops<n>` in print order across the pages; a band
 * before any heading is reported, and a heading with no band is dropped.
 *
 * @param {Record<string, Record<string, object>>} raw the raw document's tables
 * @returns {{tables: Record<string, Array<{min: number, max: number, type: string}>>, labels: Record<string, string>, unread: string[]}}
 */
export function assembleTroopTypeTables(raw = {}) {
  const groups = [];
  const unread = [];
  for (const page of TROOP_PAGES) {
    for (const row of rowsOf(raw[page])) {
      const type = String(row.type ?? "").replace(/\s+/g, " ").trim();
      const band = type ? parseBand(row.label) : null;
      if (band) {
        const group = groups.at(-1);
        if (group) group.bands.push({ ...band, type });
        else unread.push(`${page}: a band before any heading`);
      } else {
        const heading = [row.label, type].map((s) => String(s ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
        if (heading) groups.push({ heading, bands: [] });
      }
    }
  }
  const tables = {};
  const labels = {};
  let n = 0;
  for (const { heading, bands } of groups) {
    n++;
    if (!bands.length) {
      unread.push(`troops${n}: a heading with no bands`);
      continue;
    }
    tables[`troops${n}`] = bands;
    labels[`troops${n}`] = heading;
  }
  return { tables, labels, unread };
}

/** The ids of the troop groups whose heading names `label`, the label's last word allowed a plural, matched whole words only. */
export function linkedGroups(label, labels = {}) {
  const words = letters(label).split(" ").filter(Boolean);
  if (!words.length) return [];
  const last = words.pop();
  const lead = words.length ? `${words.join(" ")} ` : "";
  const forms = [...pluralForms(last)].map((f) => `${lead}${f}`);
  return Object.entries(labels)
    .filter(([, heading]) => {
      const folded = ` ${letters(heading)} `;
      return forms.some((form) => folded.includes(` ${form} `));
    })
    .map(([id]) => id);
}

/**
 * The class rows from the grid and the troop groups. A row keeps the
 * lowercased label as `class`, its stronghold's name and value, its parsed
 * grants and the troop groups its troop grants roll on (none for a row with
 * no troop grant).
 *
 * @returns {{rows: Array<object>, unread: string[]}}
 */
export function assembleFollowersByClass(raw = {}, labels = {}) {
  const rows = [];
  const unread = [];
  for (const row of rowsOf(raw.classGrid)) {
    const label = String(row.label ?? "").replace(/\s+/g, " ").trim();
    if (!label) continue;
    const { grants, unread: lost } = parseGained(row.gained, label);
    for (const clause of lost) unread.push(`${label.toLowerCase()}: ${clause}`);
    rows.push({
      class: label.toLowerCase(),
      ...parseStronghold(row.stronghold),
      grants,
      troopTables: grants.some((g) => g.kind === "troops") ? linkedGroups(label, labels) : [],
    });
  }
  return { rows, unread };
}

/**
 * The companion level bands out of the sentence that prints them: each
 * `<range or figure>, <level>` pair after the roll clause, kept while the
 * bands run on from 1 without a gap. Null where none read.
 *
 * @returns {{rows: Array<{min: number, max: number, level: number}>}|null}
 */
export function assembleCompanionLevel(raw = {}) {
  const text = plain(raw.companionProse?.levelRoll);
  const rows = [];
  for (const m of text.matchAll(/(?<![\w.])(\d+)(?:\s*-\s*(\d+))?\s*,\s*(\d+)(?!\d)/g)) {
    const min = Number(m[1]);
    const max = m[2] == null ? min : Number(m[2]);
    if (max < min || min !== (rows.length ? rows.at(-1).max + 1 : 1)) break;
    rows.push({ min, max, level: Number(m[3]) });
  }
  return rows.length ? { rows } : null;
}

/**
 * The classes the grid marks with the followers' loyalty-and-morale clause, as
 * `{fanatic: {classes}}`; null where the grid read no row.
 */
export function assembleFollowerLoyalty(raw = {}) {
  const rows = rowsOf(raw.classGrid).filter((row) => String(row.label ?? "").trim());
  if (!rows.length) return null;
  const classes = rows.filter((row) => LOYALTY_CLAUSE.test(plain(row.special))).map((row) => String(row.label).replace(/\s+/g, " ").trim().toLowerCase());
  return { fanatic: { classes } };
}

/**
 * The engine tables from the raw ones, each by its own reads. Pure; the
 * committed tests feed it invented pages.
 *
 * @returns {{engine: Record<string, object>, unread: string[]}} the tables that assembled, and what the grammar did not fit
 */
export function assembleFollowersTables(raw = {}) {
  const engine = {};
  const unread = [];
  const troops = assembleTroopTypeTables(raw);
  unread.push(...troops.unread);
  if (Object.keys(troops.tables).length) engine.troopTypeTables = { tables: troops.tables, labels: troops.labels };
  const classes = assembleFollowersByClass(raw, troops.labels);
  unread.push(...classes.unread);
  if (classes.rows.length) engine.followersByClass = { rows: classes.rows };
  const companion = assembleCompanionLevel(raw);
  if (companion) engine.companionLevel = companion;
  const loyalty = assembleFollowerLoyalty(raw);
  if (loyalty) engine.followerLoyalty = loyalty;
  return { engine, unread };
}

/** Assemble and register, or report nothing assembled. */
export async function applyFollowersImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(FOLLOWERS_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const { engine, unread } = assembleFollowersTables(doc.tables ?? {});
  if (unread.length) console.warn(`${MODULE_ID} | followers: ${unread.length} clause(s) or band(s) read from the book did not fit and were left out`, unread);
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(assembledDoc(doc, engine, PRODUCES[FOLLOWERS_DOC_ID]), { priority: PRIORITY.WORLD, source: MODULE_ID });
  return { assembled: Object.keys(engine) };
}
