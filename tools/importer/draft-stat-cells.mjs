/**
 * Proposes a creature's `statCells` (`scripts/importer/text-spans.mjs`): for each
 * Monstrous Manual monster and monster template and the Creature Catalog's
 * monster, it executes the entry over the reference PDF and finds, in each stat
 * cell whose words are read by position, the characters of the tables in
 * `text-spans.mjs` (the vision, battle, young, interval, age and role words
 * and the markers), and writes them as spans.
 *
 * A proposal is a prompt for a reading, never the reading (docs/importer/
 * PIPELINE.md, "Governing principles"): it writes only to the scratch path it is
 * given, never into `register/`, and each span carries the masked shape of what
 * it covers (letters `w`, digit runs `9`) so a reviewer finds it in the staged
 * cell and checks it there. A match that is a part of a longer word or figure
 * gets no span; it is counted with the masked word it sits in and the table word
 * it contains. A slot the proof (`statCellProblems`) refuses is dropped and
 * listed. Nothing printed is written.
 *
 * Usage: node tools/importer/draft-stat-cells.mjs <fromPage>-<toPage> <out.jsonl>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import {
  STAT_CELLS, STAT_MARKERS, VISION_WORDS, BATTLE_WORDS, YOUNG_WORDS, INTERVAL_WORDS, AGE_MARKERS, MIND_WORDS, ROLE_WORDS,
  statCellProblems, descriptionText,
} from "../../scripts/importer/text-spans.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");

const isWord = (ch) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
const isDigit = (ch) => ch !== undefined && ch >= "0" && ch <= "9";

/** A slice's shape with letters as `w` and digit runs as `9`. */
export const maskOf = (s) => String(s).replaceAll(/\p{L}+/gu, "w").replaceAll(/\d+/g, "9");

/** The vision kinds the binder looks for, in its order. */
const VISION_KINDS = ["standard", "night", "lightless", "acute", "blind"];

/** @typedef {[number, number]} Span */
/** @typedef {{[part: string]: Span}} Item one entry of a slot, a span for each part it states */
/** @typedef {{statCells: {[slot: string]: object}, classes: object[], deltas: object[], refused: object[], notes: string[]}} Draft */

/** @type {(re: RegExp, text: string) => RegExpExecArray|null} The reading `exec` finds of `re` (compiled with the `d` flag) in `text`, else null. */
const find = (re, text) => re.exec(text);

/** @type {(text: string, span: Span) => Span|null} Strips commas from both ends of `[a, b)`; null where nothing is left. */
const trimCommas = (text, [a, b]) => {
  while (a < b && text[a] === ",") a++;
  while (b > a && text[b - 1] === ",") b--;
  return a < b ? [a, b] : null;
};

/** The end of the decimal part that follows `b` (a point and its digits), else `b`. */
function withDecimal(text, b) {
  if (text[b] !== "." || !isDigit(text[b + 1])) return b;
  let e = b + 1;
  while (isDigit(text[e])) e++;
  return e;
}

/** What one draft carries: spans proposed, the classes of match left without one, the figures drafted whole where the binder read part of them, and the slots the proof refused. */
function newDraft() {
  return { statCells: {}, classes: [], deltas: [], refused: [], notes: [] };
}

/**
 * The token (run of letters and digits) around `[a, b)`.
 * @param {string} text
 * @param {number} a
 * @param {number} b
 * @returns {Span}
 */
function tokenAround(text, a, b) {
  let s = a;
  let e = b;
  while (isWord(text[s - 1])) s--;
  while (isWord(text[e])) e++;
  return [s, e];
}

/**
 * A span for the token around `[a, b)` as a table word, else null with the match
 * counted: the token is a word when its `printKey` is in `table`; a match inside a
 * token the table lacks is counted with that token's mask, the number of
 * characters it has beyond the match on each side, and the table word it contains.
 * @param {Draft} d
 * @param {string} text
 * @param {Span} at
 * @param {Map<string, string>} table
 * @param {string} slot
 * @param {string} word
 * @returns {Span|null}
 */
function wordSpan(d, text, [a, b], table, slot, word) {
  const [s, e] = tokenAround(text, a, b);
  if (table.has(printKey(text.slice(s, e)))) return [s, e];
  d.classes.push({ slot, token: `${maskOf(text.slice(s, e))} (+${a - s} before, +${e - b} after)`, word: word.toLowerCase() });
  return null;
}

/**
 * The span of a figure the binder read from `[a, b)`: its commas trimmed and a
 * decimal part after it taken in. Where the binder read only the digits after a
 * point as the whole figure, the span is the printed decimal and the figure is
 * counted in `deltas`.
 * @param {Draft} d
 * @param {string} text
 * @param {Span} at
 * @param {string} slot
 * @param {{decimal?: boolean, sign?: boolean}} [reading]
 * @returns {Span|null}
 */
function figureSpan(d, text, at, slot, { decimal = true, sign = false } = {}) {
  let [a, b] = at;
  if (!sign && text[a] === "-") a++;
  const span = trimCommas(text, [a, b]);
  if (!span) return null;
  [a, b] = span;
  if (text[a - 1] === ".") {
    let from = a - 1;
    while (isDigit(text[from - 1]) || (text[from - 1] === "," && isDigit(text[from - 2]) && isDigit(text[from]))) from--;
    d.deltas.push({ slot, kind: "figure read from after its point" });
    a = from;
  }
  if (decimal) b = withDecimal(text, b);
  if (sign && text[a - 1] === "+" && !isWord(text[a - 2])) a--;
  return [a, b];
}

/** @type {(stats: {[key: string]: string}|undefined, key: string) => string|null} A cell's text when the staged stats hold it as a non-empty string, else null. */
const cell = (stats, key) => (typeof stats?.[key] === "string" && stats[key].trim() ? stats[key] : null);

/** A treasure type's letter, standing alone. */
const TREASURE_TYPE = /(?<![\p{L}\p{N}])[A-R](?![\p{L}\p{N}])/dgiu;

/** @type {(text: string, at: number) => boolean} Whether a bracket opened before `at` is still open there. */
const isBracketed = (text, at) => text.lastIndexOf("(", at - 1) > text.lastIndexOf(")", at - 1);

/** @type {(span: Span, by: number) => Span} A span moved along its text. */
const moved = ([from, to], by) => [from + by, to + by];

/**
 * What follows a treasure type's letter: its multiplier or divisor, then its bracket.
 * @param {string} text
 * @param {number} from
 * @returns {Item}
 */
function treasureTail(text, from) {
  /** @type {Item} */
  const item = {};
  const share = /^\s*(?:[×x]\s*(?<times>\d+)|\/\s*(?<over>\d+))/du.exec(text.slice(from));
  const times = share?.indices.groups.times;
  const over = share?.indices.groups.over;
  if (times) item.times = moved(times, from);
  if (over) item.over = moved(over, from);
  const after = from + (share?.[0].length ?? 0);
  const words = /^\s*\((?<words>[^(),]+(?:,[^()]*)?)(?=\)|$|,)/du.exec(text.slice(after))?.indices.groups.words;
  if (!words) return item;
  const [start, end] = moved(words, after);
  const per = /^per\s+/iu.exec(text.slice(start, end));
  item[per ? "per" : "note"] = [start + (per?.[0].length ?? 0), end];
  return item;
}

/**
 * @param {Draft} d
 * @param {{[key: string]: string}} stats
 */
function draftTreasure(d, stats) {
  const t = cell(stats, "treasureType");
  if (t === null) return;
  const m = find(/^none/di, t);
  if (m) {
    const span = wordSpan(d, t, m.indices[0], STAT_MARKERS, "treasureType", "none");
    if (span) d.statCells.treasureType = { marker: span };
    return;
  }
  // A letter with its multiplier or divisor and the bracket after it; a bracket opening on "per" is what the hoards are for, any other its note.
  /** @type {Item[]} */
  const items = [];
  for (const { index, indices } of t.matchAll(TREASURE_TYPE)) {
    if (!isBracketed(t, index)) items.push({ type: indices[0], ...treasureTail(t, indices[0][1]) });
  }
  const special = items.length ? find(/(?:\+|and)\s+(?<special>special)\s*$/diu, t) : null;
  if (special && !items[0].note) items[0].note = special.indices.groups.special;
  if (items.length && t.trim().length > 1) d.statCells.treasureType = items;
}

/**
 * @param {Draft} d
 * @param {{[key: string]: string}} stats
 */
function draftVision(d, stats) {
  const t = cell(stats, "vision");
  if (t === null) return;
  const low = t.toLowerCase();
  if (low.length !== t.length) return void d.notes.push("vision: lower-casing changes the cell's length");
  const kinds = [];
  for (const k of VISION_KINDS) {
    let at = low.indexOf(k);
    if (at < 0) continue;
    let span = null;
    const first = at;
    while (at >= 0 && !span) {
      if (!isWord(t[at - 1]) && !isWord(t[at + k.length]) && VISION_WORDS.has(printKey(t.slice(at, at + k.length)))) span = [at, at + k.length];
      at = low.indexOf(k, at + 1);
    }
    if (span) kinds.push(span);
    else wordSpan(d, t, [first, first + k.length], VISION_WORDS, "vision", k);
  }
  kinds.sort((x, y) => x[0] - y[0]);
  const vision = { kinds };
  const m = find(/lightless[^(]*\((\d+)/d, low);
  if (m) {
    const lightless = kinds.find((s) => low.slice(s[0], s[1]) === "lightless");
    if (lightless) vision.lightless = m.indices[1];
    else d.classes.push({ slot: "vision", token: "range without its word", word: "lightless" });
  }
  d.statCells.vision = vision;
}

/**
 * @param {Draft} d
 * @param {{[key: string]: string}} stats
 */
function draftSupply(d, stats) {
  const t = cell(stats, STAT_CELLS.supplyCost);
  if (t === null) return;
  const none = /\d/u.test(t) ? null : find(/^none/di, t);
  if (none) {
    const span = wordSpan(d, t, none.indices[0], STAT_MARKERS, "supplyCost", "none");
    if (span) d.statCells.supplyCost = { marker: span };
    return;
  }
  const m = find(/(-?[\d,]+)/d, t);
  const gp = m && figureSpan(d, t, m.indices[1], "supplyCost");
  if (gp) d.statCells.supplyCost = { gp };
}

/**
 * @param {Draft} d
 * @param {{[key: string]: string}} stats
 */
function draftTraining(d, stats) {
  const period = cell(stats, STAT_CELLS.trainingPeriod);
  if (period !== null) {
    const word = find(/untrainable/di, period);
    if (word) {
      const span = wordSpan(d, period, word.indices[0], STAT_MARKERS, "trainingPeriod", "untrainable");
      if (span) d.statCells.trainingPeriod = { marker: span };
    } else {
      const m = find(/(-?[\d,]+)/d, period);
      const months = m && figureSpan(d, period, m.indices[1], "trainingPeriod");
      if (months) d.statCells.trainingPeriod = { months };
    }
  }
  const mod = cell(stats, STAT_CELLS.trainingModifier);
  if (mod !== null) {
    const word = find(/untrainable/di, mod);
    if (word) {
      const span = wordSpan(d, mod, word.indices[0], STAT_MARKERS, "trainingModifier", "untrainable");
      if (span) d.statCells.trainingModifier = { marker: span };
    } else {
      const m = find(/(-?[\d,]+)/d, mod);
      const modifier = m && figureSpan(d, mod, m.indices[1], "trainingModifier", { decimal: false, sign: true });
      if (modifier) d.statCells.trainingModifier = { modifier };
    }
    const mind = find(/(?:semi-)?sapien(?:t|ce)/di, mod);
    if (mind && MIND_WORDS.has(printKey(mind[0]))) d.statCells.trainingModifier = { ...d.statCells.trainingModifier, mind: mind.indices[0] };
  }
}

/**
 * A figure the binder read as `[\d.]+`, with trailing points trimmed; null where nothing is left.
 * @param {Span} span
 * @param {string} text
 * @returns {Span|null}
 */
function dottedSpan([a, b], text) {
  while (b > a && text[b - 1] === ".") b--;
  return a < b ? [a, b] : null;
}

/**
 * @param {Draft} d
 * @param {{[key: string]: string}} stats
 */
function draftBattle(d, stats) {
  const t = cell(stats, STAT_CELLS.battleRating);
  if (t === null) return;
  /** @type {Item[]} */
  const items = [];
  // Each bracket rates the figures before it: the first the low end, the last the high.
  for (const m of t.matchAll(/([^()]*)\(([^()]*)\)?/dgu)) {
    const figures = [...m[1].matchAll(/\d*\.?\d+/dgu)].map((f) => moved(f.indices[0], m.indices[1][0]));
    if (!figures.length) continue;
    /** @type {Item} */
    const item = { figure: figures[0] };
    if (figures.length > 1) item.to = figures.at(-1);
    const words = [...m[2].matchAll(/[^/]+/dgu)].flatMap((w) => {
      const from = m.indices[2][0] + w.index + w[0].length - w[0].trimStart().length;
      /** @type {Span} */
      const span = [from, from + w[0].trim().replace(/\.$/u, "").length];
      return BATTLE_WORDS.has(printKey(t.slice(...span))) ? [span] : [];
    });
    if (words[0]) item.as = words[0];
    if (words[1]) item.and = words[1];
    items.push(item);
  }
  if (!items.length) {
    const lead = t.length - t.trimStart().length;
    const m = find(/^([\d.]+)\s*$/d, t.trim());
    const figure = m && dottedSpan([m.indices[1][0] + lead, m.indices[1][1] + lead], t);
    if (figure) items.push({ figure });
  }
  items.sort((x, y) => x.figure[0] - y.figure[0]);
  if (items.length) d.statCells.battleRating = items;
}

/**
 * @param {Draft} d
 * @param {{[key: string]: string}} stats
 */
function draftReproduction(d, stats) {
  const t = cell(stats, STAT_CELLS.reproduction);
  if (t === null) return;
  const none = find(/^none/di, t);
  if (none) {
    const span = wordSpan(d, t, none.indices[0], STAT_MARKERS, "reproduction", "none");
    if (span) d.statCells.reproduction = { marker: span };
    return;
  }
  /** @type {Item} */
  const row = {};
  const dice = find(/^\d+d\d+(?:[+-]\d+)?/d, t);
  const whole = dice ? null : find(/(-?[\d,]+)/d, t);
  const count = dice ? dice.indices[0] : whole ? figureSpan(d, t, whole.indices[1], "reproduction", { decimal: false }) : null;
  if (count && !dice && (t[count[1]] === "." && isDigit(t[count[1] + 1]))) d.classes.push({ slot: "reproduction", token: "count before a point", word: "decimal" });
  else if (count) row.count = count;
  const times = row.count ? find(/^\s*×\s*([\d,]+)/d, t.slice(row.count[1])) : null;
  if (times) row.times = moved(times.indices[1], row.count[1]);
  for (const re of [/egg|hatchling|clutch/dgi, /litter/dgi, /spawn/dgi, /infant|baby|child/dgi, /foal|calf|pup|kit|cub|whelp|joey|kid|lamb|piglet|fawn|snakelet|scorpling|live/dgi, /juvenile/dgi]) {
    // The first branch with a match decides the type; any word of it standing whole reads it, and a branch with none counts its first match.
    const hits = [...t.matchAll(re)];
    if (!hits.length) continue;
    const clean = hits.find((m) => YOUNG_WORDS.has(printKey(t.slice(...tokenAround(t, ...m.indices[0])))));
    const span = wordSpan(d, t, (clean ?? hits[0]).indices[0], YOUNG_WORDS, "reproduction", (clean ?? hits[0])[0]);
    if (span) row.young = span;
    break;
  }
  const iv = find(/(?:every|per)\s+(?:(\d+(?:\.\d+)?)\s*)?(year|month|week|day|lifetime|century)/di, t);
  if (iv) {
    const unit = wordSpan(d, t, iv.indices[2], INTERVAL_WORDS, "reproduction", t.slice(...iv.indices[2]));
    if (unit) {
      row.unit = unit;
      if (iv.indices[1]) row.every = iv.indices[1];
    }
  }
  const intervalFigure = iv?.indices[1];
  if (row.count && intervalFigure && row.count[0] < intervalFigure[1] && intervalFigure[0] < row.count[1]) {
    d.classes.push({ slot: "reproduction", token: "count is the interval's figure", word: "every" });
    delete row.count;
  }
  if (Object.keys(row).length) d.statCells.reproduction = row;
}

/**
 * @param {Draft} d
 * @param {{[key: string]: string}} stats
 */
function draftUntrained(d, stats) {
  const t = cell(stats, STAT_CELLS.untrainedValue);
  if (t === null || find(/^none/i, t)) return;
  /** @type {object[]} */
  const items = [];
  // The three ages are printed in one order, a dash in an empty place; a place whose bracket names no age, or one already read, is stated by its order.
  const ages = ["adult", "juvenile", "baby"];
  const places = [...t.matchAll(/[^/]+/dgu)];
  const seen = new Set();
  places.forEach((place, i) => {
    const m = find(/\d[\d,]*(?:\.\d+)?|\.\d+/du, place[0]);
    if (!m || places.length > ages.length) return;
    const [from, to] = m.indices[0];
    const marker = /^[^()]*\(\s*(?<age>[a-z]+)\s*\)/diu.exec(place[0].slice(to));
    const gp = moved([from, to], place.index);
    const age = marker && moved(moved(marker.indices.groups.age, to), place.index);
    const kind = marker ? AGE_MARKERS.get(printKey(marker.groups.age)) : undefined;
    const known = kind !== undefined && !seen.has(kind);
    seen.add(known ? kind : ages[i]);
    items.push(known ? { gp, age } : { gp, for: ages[i] });
  });
  items.sort((x, y) => x.gp[0] - y.gp[0]);
  if (items.length) d.statCells.untrainedValue = items;
}

/**
 * What follows a trained value's figure, and where it ends: the role or the note in its bracket, or the words that add to it.
 * @param {string} text
 * @param {number} from
 * @returns {{read: Item, end: number}}
 */
function trainedTail(text, from) {
  const m = /^\s*(?:[gp]{1,2}\s*)?(?:\((?<label>[^)]+)\)|(?<more>(?:\+|or more).*))/du.exec(text.slice(from));
  if (!m) return { read: {}, end: from };
  const { label, more } = m.groups;
  const words = (label ?? more).trim();
  const start = from + m.indices.groups[label === undefined ? "more" : "label"][0] + (label ?? more).search(/\S/u);
  const role = ROLE_WORDS.has(printKey(words)) ? "role" : "note";
  return { read: words ? { [label === undefined ? "more" : role]: [start, start + words.length] } : {}, end: from + m[0].length };
}

/**
 * @param {Draft} d
 * @param {{[key: string]: string}} stats
 */
function draftTrained(d, stats) {
  const t = cell(stats, STAT_CELLS.trainedValue);
  if (t === null) return;
  const none = find(/^none/di, t);
  if (none) {
    const span = wordSpan(d, t, none.indices[0], STAT_MARKERS, "trainedValue", "none");
    if (span) d.statCells.trainedValue = { marker: span };
    return;
  }
  /** @type {Item[]} */
  const items = [];
  const figures = /[\d,]*\.?\d+/dgu;
  for (let m = figures.exec(t); m; m = figures.exec(t)) {
    const gp = figureSpan(d, t, m.indices[0], "trainedValue", { decimal: false });
    const { read, end } = trainedTail(t, figures.lastIndex);
    figures.lastIndex = end;
    if (gp) items.push({ gp, ...read });
  }
  if (items.length) d.statCells.trainedValue = items;
}

function draftSpellcasting(d, text) {
  let norm = "";
  const at = [];
  let spaced = false;
  for (let i = 0; i < text.length; i++) {
    const ws = text[i].trim() === "";
    if (ws && spaced) continue;
    at.push(i);
    norm += ws ? " " : text[i];
    spaced = ws;
  }
  const m = find(/(?:casts? spells(?: and uses magic items)? as|spellcasting abilities of) (?:an? )?(\d+)(?:st|nd|rd|th)?[- ]?level ([a-z]+)/di, norm);
  if (!m) return;
  const back = ([a, b]) => [at[a], at[b - 1] + 1];
  d.statCells.spellcasting = { class: back(m.indices[2]), level: back(m.indices[1]) };
}

/**
 * The spans the binders' patterns matched in a creature's staged cells.
 * @param {object} stats the executed `fields.stats`
 * @param {string} text `descriptionText` of the executed `fields.description`
 * @returns {{statCells: object, classes: Array<{slot: string, token: string, word: string}>, deltas: Array<{slot: string, kind: string}>, refused: Array<{slot: string, problems: string[]}>, notes: string[]}}
 *   `classes` the matches left without a span, `deltas` the figures drafted as printed where the binder read part of them, `refused` the slots the proof dropped
 */
export function draft(stats, text) {
  const d = newDraft();
  for (const step of [draftTreasure, draftVision, draftSupply, draftTraining, draftBattle, draftReproduction, draftUntrained, draftTrained]) step(d, stats);
  draftSpellcasting(d, text);
  for (const slot of Object.keys(d.statCells)) {
    const problems = statCellProblems({ [slot]: d.statCells[slot] }, stats, text);
    if (problems.length) {
      d.refused.push({ slot, problems });
      delete d.statCells[slot];
    }
  }
  return d;
}

/** A proposal's spans replaced by the masked shape of what each covers. */
export function shapesOf(statCells, stats, text) {
  const walk = (slot, v) => {
    if (Array.isArray(v) && v.length === 2 && v.every(Number.isInteger)) {
      const source = slot === "spellcasting" ? text : stats[STAT_CELLS[slot]];
      return maskOf(String(source).slice(v[0], v[1]));
    }
    if (Array.isArray(v)) return v.map((x) => walk(slot, x));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(slot, x)]));
    return v;
  };
  return Object.fromEntries(Object.entries(statCells).map(([slot, v]) => [slot, walk(slot, v)]));
}

async function main() {
  const [range, outPath] = process.argv.slice(2);
  const pages = /^(\d+)-(\d+)$/.exec(range ?? "");
  if (!pages || !outPath) {
    console.error("usage: node tools/importer/draft-stat-cells.mjs <fromPage>-<toPage> <out.jsonl>");
    process.exit(2);
  }
  const out = path.resolve(outPath);
  const inside = path.relative(ROOT, out);
  if (inside && !inside.startsWith("..") && !path.isAbsolute(inside)) {
    console.error("refused: the output path is inside the repository; write proposals to a scratch path");
    process.exit(2);
  }
  const [from, to] = [Number(pages[1]), Number(pages[2])];
  const noop = () => {};
  globalThis.game = { i18n: { localize: (k) => k, format: (k) => k }, packs: [], items: [], actors: [] };
  globalThis.foundry = { utils: { deepClone: (x) => structuredClone(x) } };
  globalThis.ui = { notifications: { warn: noop, info: noop } };
  const { executeEntry } = await import("../../scripts/importer/executor.mjs");
  const { openBook } = await import("../../scripts/importer/extract.mjs");
  const { FILES, COMMUNITY_FILES } = await import("./reference-lib.mjs");
  const registers = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", "registers.json"), "utf8"));
  const lines = [];
  const tally = {};
  for (const [book, kinds] of [["mm", ["kind.monster", "kind.monsterTemplate"]], ["cat", ["kind.monster"]]]) {
    const cb = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", `${book}.json`), "utf8"));
    const file = FILES[book] ?? COMMUNITY_FILES[book];
    if (!file || !fs.existsSync(file)) {
      console.error(`skip ${book}: reference PDF not found`);
      continue;
    }
    const { doc } = await openBook(fs.readFileSync(file), { book });
    const pageCache = new Map();
    for (const [id, e] of Object.entries(cb.entries)) {
      if (!kinds.includes(e.kind) || e.pages[0] < from || e.pages[0] > to) continue;
      const node = await executeEntry(doc, cb, registers, id, { pageCache, skipOps: ["art"] });
      if (!node.ok) {
        lines.push(JSON.stringify({ id, failed: node.reason ?? "not-ok" }));
        continue;
      }
      const stats = node.fields.stats ?? {};
      const text = descriptionText(node.fields.description);
      const d = draft(stats, text);
      for (const c of d.classes) {
        const k = `${c.slot} | ${c.token} | ${c.word}`;
        tally[k] = (tally[k] ?? 0) + 1;
      }
      lines.push(JSON.stringify({ id, statCells: d.statCells, shapes: shapesOf(d.statCells, stats, text), classes: d.classes, deltas: d.deltas, refused: d.refused, notes: d.notes }));
    }
  }
  fs.writeFileSync(out, `${lines.join("\n")}\n`);
  console.log(`${lines.length} proposal(s) written`);
  for (const [k, n] of Object.entries(tally).sort()) console.log(`${n}\t${k}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
