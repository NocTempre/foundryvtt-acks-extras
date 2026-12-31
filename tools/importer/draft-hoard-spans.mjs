/**
 * Drafts the spans of a treasure-type cell (`transforms/hoard-cells.mjs`) from
 * its text, for an author stating a printing's cells by position and for the
 * suites that build invented rows. A cell is cut into its clauses where the
 * page separates them (a semicolon, a plus, a comma before a figure), a
 * trailing bracketed figure is covered, and each clause is read as an optional
 * chance, then a count and a noun in either order. A clause with no count
 * states none. The draft is only a proposal: `hoardCellProblems` proves it
 * against the text, and the author reads each one against the page.
 *
 * `draftCell(text)` is the draft of one cell and `stateRow(row)` a type row
 * with its `terms` read through the drafts. The map in
 * `table-extractions-treasure-cells.mjs` is the drafts of every cell of the
 * five printed grids, each proven against its page by
 * `check-treasure-tables.mjs`.
 *
 * The same file drafts what the extraction maps state by position: which list a
 * dice legend's row stands for and which band leaves a lot as it was
 * (`draftLots`), and which grid types a row that names an arm by its bonuses
 * alone (`draftArms`). Each is told by the words the page prints, so
 * `check-treasure-tables.mjs` and `check-magic-item-tables.mjs` hold every stated
 * one to its draft on the real page.
 */
import { armsCaptions } from "../../scripts/importer/transforms/arms-grids.mjs";
import { foldLabel, holdsKey, printKey } from "../../scripts/importer/printed-name.mjs";
import { hoardTerms, hoardTokenRuns } from "../../scripts/importer/transforms/hoard-cells.mjs";
import { DICE_RAW_KEYS, SPECIAL_RAW_KEYS, assembleSpecialPer, clean } from "../../scripts/importer/treasure-binding.mjs";
import { LEGEND_LISTS } from "../../scripts/lib/rules/table-ids.mjs";
import { parseDice } from "../../scripts/treasure/hoard-logic.mjs";

const NOTE = /\s*\(\s*(?:[\d,.]+\s+[^\s\d()]+|[\d,.]+(?:[^\s\d(),.][^\s\d()]*)?)\s*\)\s*$/;
const SEPARATOR = /\s*(?:;|,(?=\s+\d)|\s\+\s)\s*/g;
const LABELS = new Set(["category", "avgValue", "terms"]);

/**
 * The draft of one cell's spans, `{read, cover?}`; null for a cell with no tokens.
 * @param {string} cell the cell's text
 */
export function draftCell(cell) {
  const text = String(cell ?? "").replaceAll(/\s+/g, " ").trim();
  const runs = hoardTokenRuns(text);
  if (!runs.length) return null;
  const tokenAt = (/** @type {number | undefined} */ i) => (i === undefined ? undefined : runs[i]?.token) ?? "";
  const note = NOTE.exec(text);
  const bodyEnd = note ? note.index : text.length;
  const parts = [];
  let at = 0;
  for (const m of text.slice(0, bodyEnd).matchAll(SEPARATOR)) {
    parts.push([at, m.index]);
    at = m.index + m[0].length;
  }
  parts.push([at, bodyEnd]);
  const read = [];
  const cover = [];
  const within = (a, b) => runs.map((r, i) => (r.from >= a && r.to <= b ? i : -1)).filter((i) => i >= 0);
  for (const [a, b] of parts) {
    let idx = within(a, b);
    if (!idx.length) continue;
    const clause = {};
    if (/^\d{1,3}%$/.test(tokenAt(idx[0]))) {
      clause.chance = [idx[0], idx[0] + 1];
      const never = Number.parseInt(tokenAt(idx[0]), 10) === 0;
      idx = idx.slice(1);
      if (never) {
        read.push(clause);
        if (idx.length) cover.push([idx[0], idx.at(-1) + 1]);
        continue;
      }
    }
    if (idx.length) {
      const last = idx.at(-1);
      if (parseDice(tokenAt(idx[0]))) {
        clause.count = [idx[0], idx[0] + 1];
        if (idx.length > 1) clause.noun = [idx[1], last + 1];
      } else if (idx.length > 1 && parseDice(tokenAt(last))) {
        clause.count = [last, last + 1];
        clause.noun = [idx[0], idx.at(-2) + 1];
        clause.first = 1;
      } else clause.noun = [idx[0], last + 1];
    }
    read.push(clause);
  }
  if (note) {
    const tail = within(bodyEnd, text.length);
    if (tail.length) cover.push([tail[0], tail.at(-1) + 1]);
  }
  return { read, ...(cover.length ? { cover } : {}) };
}

/**
 * A type row with its `terms` stated from its cells' drafts, for an invented row
 * in a suite: every column but the labels is a cell, and a cell whose draft
 * does not read is left out of `terms`.
 * @param {object} row the type row's cells
 */
export function stateRow(row) {
  const terms = {};
  for (const column of Object.keys(row ?? {})) {
    if (LABELS.has(column)) continue;
    const text = String(row?.[column] ?? "").replaceAll(/\s+/g, " ").trim();
    const read = hoardTerms(text, draftCell(text));
    if (read) terms[column] = read;
  }
  return { ...row, terms };
}

/** @typedef {{[field: string]: unknown, __missing?: boolean, item?: unknown, text?: unknown, type?: unknown, list?: string, keep?: boolean, arms?: object}} Row a raw table's row */
/** @typedef {Record<string, Row>} RawTable */
/** @typedef {Record<string, string | undefined>} Captions a caption's words, by list or grid id */
/** @typedef {{list: string} | {list?: undefined, why: "no-caption" | "ambiguous" | "position"}} Named */

/**
 * The other number of a folded word that ends as given: the first ending that fits, less `cut` letters, with `add`.
 * @type {readonly {ends: RegExp, cut: number, add: string}[]}
 */
const OTHER_NUMBER = [
  { ends: /ies$/u, cut: "ies".length, add: "y" },
  { ends: /(?:s|x|ch|sh)es$/u, cut: "es".length, add: "" },
  { ends: /s$/u, cut: "s".length, add: "" },
  { ends: /(?:x|ch|sh)$/u, cut: 0, add: "es" },
  { ends: /[^aeiou]y$/u, cut: "y".length, add: "ies" },
  { ends: /$/u, cut: 0, add: "s" },
];

/**
 * The spellings one printed kind goes by, folded: itself and its other number.
 * A legend names a kind in one number and a list's caption or a result may use
 * the other.
 * @param {unknown} kind
 * @returns {string[]}
 */
export function numberForms(kind) {
  const folded = foldLabel(kind);
  const other = OTHER_NUMBER.find(({ ends }) => ends.test(folded));
  return folded && other ? [...new Set([folded, folded.slice(0, folded.length - other.cut) + other.add])] : [];
}

/**
 * The kind each gem or jewelry list's caption names, `{<list>: text}`: what
 * follows "per" in the caption, less the bracketed figure that closes it. A
 * list whose caption was not read is left out.
 * @param {Record<string, RawTable>} [raw]
 * @returns {Record<string, string>}
 */
export function captionKinds(raw = {}) {
  const per = /** @type {Captions} */ (assembleSpecialPer(raw) ?? {});
  /** @type {Record<string, string>} */
  const out = {};
  for (const list of Object.values(LEGEND_LISTS).flat()) {
    const kind = per[list]?.replace(/\s*\([^)]*\)\s*$/u, "").trim();
    if (kind) out[list] = kind;
  }
  return out;
}

/**
 * Which special list one legend row's kind is, by the captions: `{list}`, or
 * `{why}` when none can be named. The kind is matched to the caption of each
 * list of its legend, singular or plural; the match must be the only one and
 * must be the list at the row's own place in the legend. A row that matches
 * none, matches two, or matches a list other than its place's is left
 * untagged: a place alone never names a list.
 *
 * @param {unknown} kind the legend row's printed kind
 * @param {readonly string[]} group the legend's lists, in the page's order
 * @param {number} index the row's place in the legend
 * @param {Captions} captions `captionKinds`
 * @returns {Named}
 */
export function legendListOf(kind, group, index, captions) {
  const mine = new Set(numberForms(kind));
  const [hit, ...more] = group.filter((list) => numberForms(captions[list]).some((form) => mine.has(form)));
  if (!hit) return { why: "no-caption" };
  if (more.length) return { why: "ambiguous" };
  return group[index] === hit ? { list: hit } : { why: "position" };
}

/**
 * The foldings of every kind name a gem or jewelry list goes by: the legend row tagged with it and its caption, both numbers.
 * @param {string} list
 * @param {readonly {kind: unknown, list?: string | undefined}[]} legendRows
 * @param {Captions} captions `captionKinds`
 */
export function kindFormsOf(list, legendRows, captions) {
  const row = legendRows.find((r) => r.list === list);
  return row ? [...new Set([...numberForms(row.kind), ...numberForms(captions[list])])] : [];
}

/**
 * The bands of a gem or jewelry list whose result is a lot of one of the
 * list's own kind, which leaves the lot as it was. Such a result opens on a
 * bare count of one (not a dice expression) and holds the kind, in either
 * number, as a word of its own, any bracketed note aside. Nothing is matched
 * when no kind is known.
 *
 * @template {{result: unknown}} T
 * @param {readonly T[]} bands the list's bands
 * @param {readonly string[]} forms `kindFormsOf`
 */
export function keepCandidates(bands, forms) {
  const keys = forms.map((form) => printKey(form)).filter(Boolean);
  return bands.filter(({ result }) => {
    const text = clean(clean(result)?.replaceAll(/\([^)]*\)/gu, " ")) ?? "";
    const rest = /^1\s(?<rest>\S.*)$/u.exec(text)?.groups?.["rest"];
    return rest !== undefined && keys.some((key) => holdsKey(rest, key));
  });
}

/**
 * The raw treasure tables with the list each dice legend's row stands for and the band of each gem or jewelry list
 * that is a lot of the list's own kind, as the page's words tell them; what the tables already state is dropped first.
 * @param {Record<string, RawTable>} raw the raw tables, by key
 */
export function draftLots(raw) {
  /** @type {Record<string, RawTable>} */
  const bare = {};
  for (const [key, table] of Object.entries(raw)) bare[key] = Object.fromEntries(Object.entries(table).map(([id, { list, keep, ...row }]) => [id, row]));
  const captions = captionKinds(raw);
  /** @type {{kind: unknown, list: string}[]} */
  const legendRows = [];
  for (const [rawKey, key] of Object.entries(DICE_RAW_KEYS)) {
    const rows = Object.values(bare[rawKey] ?? {});
    for (const [i, row] of rows.entries()) {
      const { list } = legendListOf(row.type, LEGEND_LISTS[key], i, captions);
      if (!list) continue;
      row.list = list;
      legendRows.push({ kind: row.type, list });
    }
  }
  /** @type {Record<string, readonly string[]>} */
  const segments = SPECIAL_RAW_KEYS;
  for (const list of Object.values(LEGEND_LISTS).flat()) {
    const rows = (segments[list] ?? []).flatMap((key) => Object.values(bare[key] ?? {})).map((row) => ({ row, result: row.text }));
    const [first, ...more] = keepCandidates(rows, kindFormsOf(list, legendRows, captions));
    if (first && !more.length) first.row.keep = true;
  }
  return bare;
}

/**
 * The rows, `<raw key> <row>`, whose stated list or keep is not what the page's words say.
 * @param {Record<string, RawTable>} raw the raw treasure tables, by key
 */
export function lotDrift(raw) {
  return Object.entries(draftLots(raw)).flatMap(([key, table]) =>
    Object.entries(table)
      .filter(([id, row]) => row.list !== raw[key]?.[id]?.list || row.keep !== raw[key]?.[id]?.keep)
      .map(([id]) => `${key} ${id}`),
  );
}

/** The grid of ammunition, which prints a per-projectile figure of its own and is never typed. */
const AMMO_GRID = "armsAmmo";

/**
 * A text's words, each folded to its letters and digits; a mark that folds to nothing is no word.
 * @param {string} text
 */
const wordsOf = (text) => text.split(/\s+/u).map((word) => foldLabel(word)).filter(Boolean);

/**
 * Whether a noun leads a caption: its words are the caption's first words, the
 * last of them in either number. The caption may run on past the noun.
 *
 * @param {string} noun the words before a row's bonuses
 * @param {string} caption a grid's caption
 */
export function leadsCaption(noun, caption) {
  const mine = wordsOf(noun);
  const theirs = wordsOf(caption).slice(0, mine.length);
  const last = mine.pop();
  const facing = theirs[mine.length];
  return last !== undefined && facing !== undefined && mine.every((word, i) => word === theirs[i]) && numberForms(last).includes(facing);
}

/** A signed figure: a plus or a minus (the sign marks the page sets) and a digit. */
const SIGNED = /^[+\-−–]\s*\d/u;

/**
 * The noun of a row whose words after it are bonuses only, else null: the text
 * before its first signed figure, where every comma part of the rest opens on a
 * signed figure. A part that opens on a word (a name, a note) disqualifies the
 * row, since the row then prints a figure of its own.
 *
 * @param {unknown} text an item list row's text
 */
export function bonusNoun(text) {
  const line = clean(text) ?? "";
  const at = line.search(/\s[+\-−–]\s*\d/u);
  return at > 0 && line.slice(at).split(",").every((part) => SIGNED.test(part.trim())) ? line.slice(0, at) : null;
}

/**
 * What a bonus-only row's noun links to, taking the first rule that applies:
 * a noun that leads exactly one grid caption links `{grid: id}` (never the
 * ammunition grid, which is refused by its key); a noun of a weapons list
 * links `{kind: true}`, the list of kinds that picks the grid; any other noun
 * links `{name: true}`, the noun itself then naming the arm. Null where no rule
 * gives a link, a noun that leads two captions included.
 *
 * @param {string} noun `bonusNoun`'s
 * @param {{captions: Record<string, string>, weapons: boolean}} by `captions` the grids' (`armsCaptions`); `weapons` whether the row is of a weapons list
 */
export function armsLinkOf(noun, { captions, weapons }) {
  const [hit, ...more] = Object.entries(captions).filter(([, caption]) => leadsCaption(noun, caption));
  if (hit) return more.length || hit[0] === AMMO_GRID ? null : { grid: hit[0] };
  return weapons ? { kind: true } : { name: true };
}

/**
 * One raw list's rows with the `arms` their words give; what they already state is dropped first. Rows of the list of
 * weapon kinds are named by their whole text and link a grid alone, any other list's by the noun before its bonuses.
 * @param {RawTable} table the raw list
 * @param {Record<string, RawTable>} raw every raw table, for the grids' captions
 * @param {{weapons?: boolean, kinds?: boolean}} [of] whether it is a weapons list, or the list of kinds
 * @returns {RawTable}
 */
export function draftArms(table, raw, { weapons = false, kinds = false } = {}) {
  const captions = armsCaptions(raw);
  return Object.fromEntries(
    Object.entries(table).map(([key, { arms, ...row }]) => {
      const noun = kinds ? clean(row.item) : bonusNoun(row.item);
      const link = noun ? armsLinkOf(noun, { captions, weapons }) : null;
      return [key, link && (!kinds || link.grid) ? { ...row, arms: link } : row];
    }),
  );
}

/**
 * The rows of one raw list whose stated arms link is not the one their words give, by key.
 * @param {Record<string, RawTable>} raw every raw table
 * @param {string} key the raw list's key
 * @param {{table: string, column: string}} of the item table the list is read into, and its column there
 */
export function armsDrift(raw, key, { table: into, column }) {
  const table = raw[key] ?? {};
  const weapons = (into === "classic" && column === "weapons") || (into === "subtables" && /^weapons\d+$/u.test(column));
  const drafts = draftArms(table, raw, { weapons, kinds: into === "weaponKinds" });
  return Object.keys(table).filter((id) => JSON.stringify(table[id]?.arms) !== JSON.stringify(drafts[id]?.arms));
}
