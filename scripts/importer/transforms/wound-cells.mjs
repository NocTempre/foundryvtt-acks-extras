/**
 * Stage 2 transform: a stored cell of the Mortal Wounds and Tampering with
 * Mortality tables (RR pp. 518-528, `books/rr/table-extractions-wounds.mjs`) to
 * the mechanics it prints. It reads the stored cell and the spans the extraction
 * map carries for it, and nothing else: it opens no book, matches no phrase and
 * guesses no figure.
 *
 * A cell's text is cut into tokens (`woundTokens`): a figure (signed, a
 * fraction, a die or a percentage) or a word, with every mark between them
 * dropped, so a span is the same tokens under any punctuation. A span is
 * `[from, to)` over those tokens. A part is `[kind, flags, spans]`: its kind and
 * the `flags` (`op`, `roll`, `of`, `sign`, `ac`, `prime`, `situational`,
 * `unit`, and a reference's `table`, `band` and `d6`) are structure the map
 * states, and each named span points at the tokens a fact stands in, read by
 * its field's type: a `fig` is a figure or a number word, a `word` is a word
 * of a table keyed by `printKey` (`byPrintKey`), a `text` is the span's tokens
 * as the page prints them. `cover` lists spans of figures a part accounts for
 * without reading them. A cell stated as `"death"` is one of the two bands a
 * character dies in: read, and holding no parts.
 *
 * A cell whose spans do not read as their kinds has problems
 * (`woundCellProblems`) and `woundParts` returns null for it: a figure or word
 * is never read from a misplaced span, and no partial list stands in. The
 * register's check (`tools/importer/test-extraction-content.mjs`) holds the
 * reference printing to the same proof, so a Judge's printing that differs
 * falls to no mechanics at use and never to a shifted figure.
 */
import { ATTRIBUTE_TOKENS, byPrintKey } from "../text-spans.mjs";
import { printKey } from "../printed-name.mjs";
import { matchCondition } from "../../lib/conditions.mjs";

/** The tokens of a cell: a figure first (whole, signed, a fraction, a die or a percentage), else a word (letters with inner apostrophes and hyphens). */
const TOKEN = /(?<![\p{L}\d])[+\-−–]?\d+(?:[.,]\d+)*(?:d\d+)?(?:\/\d+)?%?|\p{L}[\p{L}’']*(?:-\p{L}+)*/gu;

/**
 * A cell's tokens, in order. Whitespace and every mark between tokens is
 * dropped, so the same span reads under any wrapping or punctuation.
 * @param {string} text the stored cell
 * @returns {string[]}
 */
export function woundTokens(text) {
  return String(text ?? "").match(TOKEN) ?? [];
}

const isFigure = (token) => /^[+\-−–]?\d/.test(token);

/** Number words a count is printed as, by `printKey`. */
const NUMBER_WORDS = byPrintKey({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 });

/** A scar tier's words, by `printKey`. One printing prints its own variant of the middle tier's word (`docs/importer/ERRATA.md`, `rr-p522-scar-word`). */
export const SCAR_WORDS = byPrintKey({ minor: "minor", notable: "notable", noticeable: "notable", gruesome: "gruesome" });

/** The kinds of attack a modifier names, by `printKey`. */
const ATTACK_WORDS = byPrintKey({ melee: "melee", missile: "missile", thrown: "thrown" });

/** The range bands a modifier names, by `printKey`. */
const RANGE_WORDS = byPrintKey({ short: "short", medium: "medium", long: "long" });

/** The alignments a modifier is scoped to, by `printKey`. */
const ALIGNMENT_WORDS = byPrintKey({ lawful: "lawful", neutral: "neutral", chaotic: "chaotic" });

/** What a modifier lasts until, by `printKey`. */
const UNTIL_WORDS = byPrintKey({ level: "level" });

/** The connecting words a span of several table words may hold between them. */
const JOINERS = new Set([printKey("and"), printKey("or")]);

/**
 * The number a figure token prints: a whole figure (sign kept, `%` dropped), a
 * fraction as its quotient, a die as its notation; a number word reads through
 * `NUMBER_WORDS`. Null for anything else.
 * @param {unknown} token
 * @returns {string|number|null}
 */
export function readFigure(token) {
  if (typeof token !== "string") return null;
  const t = token.replaceAll(/[−–]/g, "-").replace(/%$/, "").replaceAll(",", "");
  if (/^[+-]?\d+d\d+$/.test(t)) return t.replace(/^\+/, "");
  const frac = /^([+-]?\d+)\/(\d+)$/.exec(t);
  if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(t)) return Number(t);
  return NUMBER_WORDS.get(printKey(token)) ?? null;
}

/** The tokens `[from, to)` of a cell, or null where the span is no range of it. */
function slice(tokens, span) {
  if (!Array.isArray(span) || span.length !== 2) return null;
  const [from, to] = span;
  return Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from < to && to <= tokens.length ? tokens.slice(from, to) : null;
}

/** Every token of a table-word span reads through `table`, or is a joiner between two that do; the values in order, else null. */
function readWords(part, table) {
  if (!part) return null;
  const out = [];
  for (const [i, token] of part.entries()) {
    const key = printKey(token);
    if (table.has(key)) out.push(table.get(key));
    else if (!(JOINERS.has(key) && i > 0 && i < part.length - 1)) return null;
  }
  return out.length ? out : null;
}

/** The ways a named span is read, by its field's type. Each returns the value, or null where the tokens do not read. */
const READ = {
  fig: (part) => (part?.length === 1 ? readFigure(part[0]) : null),
  any: (part) => (part?.length ? true : null),
  text: (part) => (part?.length ? part.join(" ") : null),
  attr: (part) => (part?.length === 1 ? ATTRIBUTE_TOKENS.get(printKey(part[0])) ?? null : null),
  scar: (part) => (part?.length === 1 ? SCAR_WORDS.get(printKey(part[0])) ?? null : null),
  condition: (part) => (part ? matchCondition(part.join(" ")) : null),
  attacks: (part) => readWords(part, ATTACK_WORDS),
  ranges: (part) => readWords(part, RANGE_WORDS),
  scopes: (part) => readWords(part, ALIGNMENT_WORDS),
  until: (part) => (part?.length === 1 ? UNTIL_WORDS.get(printKey(part[0])) ?? null : null),
};

/**
 * Each kind's closed shape: `fields` are its named spans by type, `need` the
 * ones that must read, `flags` the structure words it may carry and the values
 * each may hold. A kind or flag outside this table is a problem.
 */
const KINDS = {
  condition: { fields: { id: "condition" }, need: ["id"], flags: {} },
  score: { fields: { attr: "attr", fig: "fig", clamp: "fig" }, need: ["fig"], flags: { op: ["add", "set", "scale", "roll"], sign: [-1], ac: [1], prime: [1] } },
  movement: { fields: { fig: "fig" }, need: ["fig"], flags: { op: ["add", "scale"], of: ["base", "expedition"], sign: [-1] } },
  modifier: { fields: { fig: "fig", on: "text", attacks: "attacks", ranges: "ranges", scopes: "scopes", until: "until" }, need: ["fig"], flags: { roll: ["attack", "reaction", "surprise", "initiative", "save", "throw", "xp", "loyalty"], sign: [-1], situational: [1], unit: ["pct"] } },
  load: { fields: { fig: "fig" }, need: ["fig"], flags: { unit: ["stone"] } },
  bar: { fields: { act: "text" }, need: ["act"], flags: {} },
  aid: { fields: { item: "text", count: "fig" }, need: ["item"], flags: {} },
  rest: { fields: { turns: "fig", every: "fig" }, need: ["turns", "every"], flags: {} },
  death: { fields: { every: "text" }, need: ["every"], flags: {} },
  scar: { fields: { tier: "scar", count: "fig" }, need: ["tier"], flags: {} },
  other: { fields: { at: "any" }, need: [], flags: {} },
  restates: { fields: { at: "any" }, need: [], flags: {} },
  ref: { fields: { at: "any" }, need: ["at"], flags: { table: null, band: null, d6: null, scar: null } },
};

const isOrdinal = (v, max) => Number.isInteger(v) && v >= 1 && v <= max;

/** What each flag of a reference may hold: a table id, a band ordinal, a face, and whether it takes its target's scar. */
const REF_FLAGS = { table: (v) => typeof v === "string" && v !== "", band: (v) => isOrdinal(v, 8), d6: (v) => isOrdinal(v, 6), scar: (v) => v === 0 || v === 1 };

/**
 * What is wrong with one part against the cell's tokens, as sentences that name
 * a position and never a word; empty for a sound part.
 */
function partProblems(part, tokens, at) {
  const out = [];
  const [kind, flags = {}, spans = {}] = Array.isArray(part) ? part : [];
  const shape = KINDS[kind];
  if (!shape) return [`part ${at}: no such kind`];
  for (const [flag, value] of Object.entries(flags)) {
    const allowed = shape.flags[flag];
    if (allowed === undefined) out.push(`part ${at}: no flag ${flag} on ${kind}`);
    else if (kind === "ref" ? !REF_FLAGS[flag](value) : !(Array.isArray(value) ? value.every((v) => allowed.includes(v)) : allowed.includes(value))) out.push(`part ${at}: flag ${flag} holds no value of its kind`);
  }
  for (const [name, span] of Object.entries(spans)) {
    if (name === "cover") continue;
    const type = shape.fields[name];
    if (!type) out.push(`part ${at}: no span ${name} on ${kind}`);
    else if (READ[type](slice(tokens, span)) === null) out.push(`part ${at}: span ${name} does not read as its type`);
  }
  for (const name of shape.need) if (!spans[name]) out.push(`part ${at}: ${kind} lacks its ${name} span`);
  if (kind === "score" && !spans.attr && !flags.prime) out.push(`part ${at}: score names no attribute`);
  if (kind === "score" && spans.attr && flags.prime) out.push(`part ${at}: score names two attributes`);
  if (kind === "ref" && !isOrdinal(flags.band, 8)) out.push(`part ${at}: ref names no band`);
  if (kind === "ref" && !isOrdinal(flags.d6, 6)) out.push(`part ${at}: ref names no face`);
  for (const span of spans.cover ?? []) {
    const part2 = slice(tokens, span);
    if (!part2 || !part2.every(isFigure)) out.push(`part ${at}: a cover span holds more than figures`);
  }
  return out;
}

/** The spans a part holds, flattened, in the order they sit in the cell. */
function spansOf(part) {
  const spans = part[2] ?? {};
  return [...Object.entries(spans).filter(([k]) => k !== "cover").map(([, s]) => s), ...(spans.cover ?? [])];
}

/**
 * Everything wrong with a cell's parts against its stored text, as sentences
 * that name a position and never a word; empty for a sound cell. A cell is
 * sound when every part is a closed kind whose spans read as their field types,
 * every span lies inside the cell and none overlaps another, the parts follow
 * each other in the cell, and no figure token stands outside every span. A
 * death-band cell (`"death"`) is sound when it holds no other claim.
 * @param {string} text the stored cell
 * @param {Array|string} parts the cell's `spans` entry
 * @returns {string[]}
 */
export function woundCellProblems(text, parts) {
  if (parts === "death") return [];
  if (!Array.isArray(parts)) return ["the cell has no stated parts"];
  const tokens = woundTokens(text);
  const out = parts.flatMap((part, i) => partProblems(part, tokens, i));
  const taken = new Array(tokens.length).fill(false);
  let last = -1;
  parts.forEach((part, i) => {
    if (!Array.isArray(part)) return;
    const spans = spansOf(part).filter((s) => Array.isArray(s) && s.length === 2 && Number.isInteger(s[0]) && Number.isInteger(s[1]));
    const first = Math.min(...spans.map((s) => s[0]), Infinity);
    if (first < last) out.push(`part ${i}: out of order`);
    last = Math.max(last, first);
    for (const [from, to] of spans) {
      for (let t = Math.max(from, 0); t < Math.min(to, tokens.length); t++) {
        if (taken[t]) out.push(`part ${i}: a span overlaps another`);
        taken[t] = true;
      }
    }
  });
  tokens.forEach((token, t) => { if (isFigure(token) && !taken[t]) out.push(`a figure at token ${t} is in no span`); });
  return [...new Set(out)];
}

/**
 * The parts a stored cell prints, each `{kind, ...}`: a `condition` `{id}`; a
 * `score` `{attr, op, figure, purpose, clamp}` (`attr` `"prime"` where the
 * class's prime requisite is meant; a subtraction's figure already negative);
 * a `movement` `{op, figure, of}`; a `modifier` `{roll, figure, on, attackKinds,
 * rangeBands, scope, until, situational}` (one for each roll its `roll` flag lists); a `load` `{sixths}`; a `bar`
 * `{activity}`; an `aid` `{item, count}`; a `rest` `{turns, every}`; a `death`
 * `{every}`; a `scar` `{tier, count}`; `other` and `restates` `{}`; a `ref`
 * (`woundCell` expands it, taking its target's scar only where `scar` is true). Null for a cell whose parts have
 * problems; `[]` for a death-band cell. Never a part from a span that did not read.
 * @param {string} text the stored cell
 * @param {Array|string} parts the cell's `spans` entry
 * @returns {object[]|null}
 */
export function woundParts(text, parts) {
  if (woundCellProblems(text, parts).length) return null;
  if (parts === "death") return [];
  const tokens = woundTokens(text);
  return parts.flatMap(([kind, flags = {}, spans = {}]) => {
    const got = {};
    for (const [name, span] of Object.entries(spans)) if (name !== "cover") got[name] = READ[KINDS[kind].fields[name]](slice(tokens, span));
    const sign = flags.sign === -1 ? -1 : 1;
    const signed = (n) => (typeof n === "number" ? n * sign : sign < 0 && typeof n === "string" ? (n.startsWith("-") ? n.slice(1) : `-${n}`) : n);
    switch (kind) {
      case "condition": return { kind, id: got.id };
      case "score": return { kind, attr: flags.prime ? "prime" : got.attr, op: flags.op ?? "add", figure: signed(got.fig), purpose: flags.ac ? "ac" : null, ...(got.clamp != null ? { clamp: got.clamp } : {}) };
      case "movement": return { kind, op: flags.op ?? "add", figure: signed(got.fig), of: flags.of ?? "base" };
      case "modifier": return [].concat(flags.roll).map((roll) => ({ kind, roll, figure: signed(got.fig), ...(got.on ? { on: got.on } : {}), ...(flags.unit ? { unit: flags.unit } : {}), ...(got.attacks ? { attackKinds: got.attacks } : {}), ...(got.ranges ? { rangeBands: got.ranges } : {}), ...(got.scopes ? { scope: got.scopes } : {}), ...(got.until ? { until: got.until } : {}), ...(flags.situational ? { situational: true } : {}) }));
      case "load": return { kind, sixths: flags.unit === "stone" ? Math.round(got.fig * 6) : got.fig };
      case "bar": return { kind, activity: got.act };
      case "aid": return { kind, item: got.item, count: got.count ?? 1 };
      case "rest": return { kind, turns: got.turns, every: got.every };
      case "death": return { kind, every: got.every };
      case "scar": return { kind, tier: got.tier, count: got.count ?? 1 };
      case "ref": return { kind, table: flags.table ?? null, band: flags.band, d6: flags.d6, scar: flags.scar === 1 };
      default: return { kind };
    }
  });
}

/**
 * The d20 range a band's printed label states, `{min, max}` with `null` for an
 * open end: "<n>+" is open above and "<a> - <b>" a closed range. A label that
 * holds one figure and no other is an open end by the band's place, never by
 * its words: the table's first band is open below and its last open above.
 * Null for any other label.
 * @param {string} label the band's stored label
 * @param {{first?: boolean, last?: boolean}} [place] whether the band is the table's first or last
 * @returns {{min: number|null, max: number|null}|null}
 */
export function woundBand(label, { first = false, last = false } = {}) {
  const t = String(label ?? "").replaceAll(/[−–—]/g, "-").replaceAll(/\s+/g, " ").trim();
  let m = /^(-?\d+)\s*\+$/.exec(t);
  if (m) return { min: Number(m[1]), max: null };
  m = /^(-?\d+) ?- ?(-?\d+)$/.exec(t);
  if (m && Number(m[1]) <= Number(m[2])) return { min: Number(m[1]), max: Number(m[2]) };
  m = /^(-?\d+)\D*$/.exec(t);
  if (m && first) return { min: null, max: Number(m[1]) };
  if (m && last) return { min: Number(m[1]), max: null };
  return null;
}

/** The face keys a stored wound table holds, as the page's headers print them. */
export const WOUND_FACES = Object.freeze(["d1", "d2", "d3", "d4", "d5", "d6"]);

/** Whether a stored cell's parts hold a part of `kind`. */
const holds = (parts, kind) => Array.isArray(parts) && parts.some((p) => Array.isArray(p) && p[0] === kind);

/**
 * Everything wrong with a stored wound table, as sentences that name a band,
 * face or position and never a word; empty for a sound table. A table is
 * sound when: its header row stores each face's own digit under that face's
 * key; it has eight bands whose labels read as d20 ranges (`woundBand`),
 * ascending and contiguous, the first open below and the last open above; each
 * band has a condition cell and six face cells; the first two bands are the
 * ones a character dies in and no other is; every other cell's parts read
 * (`woundCellProblems`); and every reference names a cell that exists, holds no
 * reference of its own, and where it carries a scar, says whether the reference
 * takes it.
 * @param {object} table the stored table (`head`, `band1`..`band8`)
 * @param {(tableId: string) => object|undefined} [other] the stored table another table id names, for a cross-table reference
 * @returns {string[]}
 */
export function woundTableProblems(table, other = () => undefined) {
  const out = [];
  for (const face of WOUND_FACES) if (table?.head?.cells?.[face] !== face.slice(1)) out.push(`head: ${face} is not under its own digit`);
  const bands = [];
  for (let i = 1; i <= 8; i++) {
    const row = table?.[`band${i}`];
    if (!row || row.__missing) { out.push(`band${i}: missing`); continue; }
    bands.push(woundBand(row.label, { first: i === 1, last: i === 8 }));
    if (!bands[i - 1]) out.push(`band${i}: the label does not read as a d20 range`);
    if (typeof row.cells?.cond !== "string" || !row.cells.cond.trim()) out.push(`band${i}: no condition cell`);
    for (const face of WOUND_FACES) {
      const text = row.cells?.[face];
      const spans = row.spans?.[face];
      if (typeof text !== "string" || !text.trim()) { out.push(`band${i} ${face}: empty`); continue; }
      if ((spans === "death") !== (i <= 2)) out.push(`band${i} ${face}: ${i <= 2 ? "a death band without its sentinel" : "a death sentinel outside the first two bands"}`);
      for (const problem of woundCellProblems(text, spans)) out.push(`band${i} ${face}: ${problem}`);
      for (const part of Array.isArray(spans) ? spans : []) {
        if (part[0] !== "ref") continue;
        const { table: tid, band, d6 } = part[1] ?? {};
        const there = tid ? other(tid) : table;
        const target = there?.[`band${band}`]?.spans?.[`d${d6}`];
        if (!Array.isArray(target)) out.push(`band${i} ${face}: a reference names no cell`);
        else if (holds(target, "ref")) out.push(`band${i} ${face}: a reference names a cell that holds a reference`);
        else if (holds(target, "scar") && ![0, 1].includes(part[1]?.scar)) out.push(`band${i} ${face}: a reference does not say whether it takes its target's scar`);
      }
    }
  }
  bands.forEach((b, i) => {
    if (!b) return;
    if (i === 0 && b.min !== null) out.push("band1: not open below");
    if (i === bands.length - 1 && b.max !== null) out.push(`band${i + 1}: not open above`);
    const prev = bands[i - 1];
    if (prev && !(prev.max !== null && b.min === prev.max + 1)) out.push(`band${i + 1}: does not follow band${i}`);
  });
  return out;
}
