// @ts-check
/**
 * A stored cell of the Mortal Wounds and Tampering with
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
import { ATTRIBUTE_TOKENS, byPrintKey, printKey } from "./printed-words.mjs";
import { matchCondition } from "./conditions.mjs";
import { printedText } from "./words.mjs";

/** The tokens of a cell: a figure first (whole, signed, a fraction, a die or a percentage), else a word (letters with inner apostrophes and hyphens). */
const FIGURE = /(?<![\p{L}\d])[+\-−–]?\d+(?:[.,]\d+)*(?:d\d+)?(?:\/\d+)?%?/u;
const WORD = /\p{L}[\p{L}’']*(?:-\p{L}+)*/u;
const TOKEN = new RegExp(`${FIGURE.source}|${WORD.source}`, "gu");

/** @typedef {[number, number]} Span a run of tokens, `[from, to)` */
/** @typedef {string | number | (string | number)[]} Flag */
/** @typedef {{[flag: string]: Flag | undefined}} Flags */
/** @typedef {{[field: string]: Span | undefined} & {cover?: Span[]}} Spans */
/** @typedef {[kind: string, flags?: Flags, spans?: Spans]} StatedPart one part as the extraction map states it */
/** @typedef {{kind: string, [fact: string]: unknown}} WoundPart one part, its spans read */

/**
 * A cell's tokens, in order. Whitespace and every mark between tokens is
 * dropped, so the same span reads under any wrapping or punctuation.
 * @param {unknown} text the stored cell
 * @returns {string[]}
 */
export function woundTokens(text) {
  return printedText(text).match(TOKEN) ?? [];
}

/** @type {(token: string) => boolean} */
const isFigure = (token) => /^[+\-−–]?\d/u.test(token);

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
  const t = token.replaceAll(/[−–]/gu, "-").replace(/%$/u, "").replaceAll(",", "");
  if (/^[+-]?\d+d\d+$/u.test(t)) return t.replace(/^\+/u, "");
  const { over, under } = /^(?<over>[+-]?\d+)\/(?<under>\d+)$/u.exec(t)?.groups ?? {};
  if (under) return Number(under) ? Number(over) / Number(under) : null;
  if (/^[+-]?\d+(?:\.\d+)?$/u.test(t)) return Number(t);
  return NUMBER_WORDS.get(printKey(token)) ?? null;
}

/**
 * @param {unknown} s
 * @returns {s is Span}
 */
const isSpan = (s) => Array.isArray(s) && s.length === 2 && s.every(Number.isInteger);

/**
 * The tokens `[from, to)` of a cell, or null where the span is no range of it.
 * @param {string[]} tokens
 * @param {unknown} span
 * @returns {string[] | null}
 */
function slice(tokens, span) {
  if (!isSpan(span)) return null;
  const [from, to] = span;
  return from >= 0 && from < to && to <= tokens.length ? tokens.slice(from, to) : null;
}

/**
 * Every token of a table-word span reads through `table`, or is a joiner between two that do; the values in order, else null.
 * @param {string[] | null} part
 * @param {Map<string, string>} table
 * @returns {string[] | null}
 */
function readWords(part, table) {
  if (!part) return null;
  /** @type {string[]} */
  const out = [];
  for (const [i, token] of part.entries()) {
    const key = printKey(token);
    const value = table.get(key);
    if (value !== undefined) out.push(value);
    else if (!(JOINERS.has(key) && i > 0 && i < part.length - 1)) return null;
  }
  return out.length ? out : null;
}

/**
 * What the one word of a span stands for in `table`; null for none, or for a span of more.
 * @param {string[] | null} part
 * @param {Map<string, string>} table
 */
const readWord = (part, table) => (part?.length === 1 ? table.get(printKey(part[0])) ?? null : null);

/**
 * The ways a named span is read, by its field's type. Each returns the value, or null where the tokens do not read.
 * @type {Readonly<Record<string, ((part: string[] | null) => unknown) | undefined>>}
 */
const READ = {
  fig: (part) => (part?.length === 1 ? readFigure(part[0]) : null),
  any: (part) => (part?.length ? true : null),
  text: (part) => (part?.length ? part.join(" ") : null),
  attr: (part) => readWord(part, ATTRIBUTE_TOKENS),
  scar: (part) => readWord(part, SCAR_WORDS),
  condition: (part) => (part ? matchCondition(part.join(" ")) : null),
  attacks: (part) => readWords(part, ATTACK_WORDS),
  ranges: (part) => readWords(part, RANGE_WORDS),
  scopes: (part) => readWords(part, ALIGNMENT_WORDS),
  until: (part) => readWord(part, UNTIL_WORDS),
};

/**
 * Each kind's closed shape: `fields` are its named spans by type, `need` the
 * ones that must read, `flags` the structure words it may carry and the values
 * each may hold. A kind or flag outside this table is a problem.
 * @type {Readonly<Record<string, {fields: Record<string, string>, need: string[], flags: Record<string, (string | number)[] | null>} | undefined>>}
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

/** How many bands a table has, and how many faces its second die. */
const BANDS = 8;
const FACES = 6;

/**
 * Whether a value counts one of `max` things.
 * @param {unknown} v
 * @param {number} max
 */
const isOrdinal = (v, max) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= max;

/**
 * What each flag of a reference may hold: a table id, a band ordinal, a face, and whether it takes its target's scar.
 * @type {Readonly<Record<string, ((v: unknown) => boolean) | undefined>>}
 */
const REF_FLAGS = { table: (v) => typeof v === "string" && v !== "", band: (v) => isOrdinal(v, BANDS), d6: (v) => isOrdinal(v, FACES), scar: (v) => v === 0 || v === 1 };

/**
 * What is wrong with a part's flags, each as the end of a sentence.
 * @param {string} kind
 * @param {Flags} flags
 * @param {Record<string, (string | number)[] | null>} known the flags its kind may carry
 * @returns {string[]}
 */
function flagProblems(kind, flags, known) {
  return Object.entries(flags).flatMap(([flag, value]) => {
    const allowed = known[flag];
    if (allowed === undefined) return [`no flag ${flag} on ${kind}`];
    const held = kind === "ref" ? REF_FLAGS[flag]?.(value) : [value].flat().every((v) => v !== undefined && allowed?.includes(v));
    return held ? [] : [`flag ${flag} holds no value of its kind`];
  });
}

/**
 * What a score or a reference must name besides its spans.
 * @type {Readonly<Record<string, ((spans: Spans, flags: Flags) => string[]) | undefined>>}
 */
const NAMES = {
  score: ({ attr }, { prime }) => (Boolean(attr) === Boolean(prime) ? [attr ? "score names two attributes" : "score names no attribute"] : []),
  ref: (_spans, { band, d6 }) => [...(isOrdinal(band, BANDS) ? [] : ["ref names no band"]), ...(isOrdinal(d6, FACES) ? [] : ["ref names no face"])],
};

/**
 * What is wrong with one part against the cell's tokens, as sentences that name
 * a position and never a word; empty for a sound part.
 * @param {StatedPart} part
 * @param {string[]} tokens
 * @param {number} at the part's place in the cell
 * @returns {string[]}
 */
function partProblems(part, tokens, at) {
  const [kind = "", flags = {}, spans = {}] = Array.isArray(part) ? part : [];
  const shape = KINDS[kind];
  if (!shape) return [`part ${at}: no such kind`];
  const out = flagProblems(kind, flags, shape.flags);
  for (const [name, span] of Object.entries(spans)) {
    if (name === "cover") continue;
    const read = READ[shape.fields[name] ?? ""];
    if (!read) out.push(`no span ${name} on ${kind}`);
    else if (read(slice(tokens, span)) === null) out.push(`span ${name} does not read as its type`);
  }
  for (const name of shape.need) if (!spans[name]) out.push(`${kind} lacks its ${name} span`);
  out.push(...(NAMES[kind]?.(spans, flags) ?? []));
  for (const span of spans.cover ?? []) if (!slice(tokens, span)?.every(isFigure)) out.push("a cover span holds more than figures");
  return out.map((problem) => `part ${at}: ${problem}`);
}

/**
 * The spans a part holds that are ranges, in the order they sit in the cell.
 * @param {StatedPart} part
 * @returns {Span[]}
 */
function spansOf([, , { cover = [], ...named } = {}]) {
  return [...Object.values(named), ...cover].filter(isSpan);
}

/**
 * Everything wrong with a cell's parts against its stored text, as sentences
 * that name a position and never a word; empty for a sound cell. A cell is
 * sound when every part is a closed kind whose spans read as their field types,
 * every span lies inside the cell and none overlaps another, the parts follow
 * each other in the cell, and no figure token stands outside every span. A
 * death-band cell (`"death"`) is sound when it holds no other claim.
 * @param {unknown} text the stored cell
 * @param {unknown} parts the cell's `spans` entry
 * @returns {string[]}
 */
export function woundCellProblems(text, parts) {
  if (parts === "death") return [];
  if (!Array.isArray(parts)) return ["the cell has no stated parts"];
  const stated = /** @type {StatedPart[]} */ (parts);
  const tokens = woundTokens(text);
  const out = stated.flatMap((part, i) => partProblems(part, tokens, i));
  /** @type {Set<number>} */
  const taken = new Set();
  let last = -1;
  for (const [i, part] of stated.entries()) {
    if (!Array.isArray(part)) continue;
    const spans = spansOf(part);
    const first = Math.min(...spans.map(([from]) => from));
    if (first < last) out.push(`part ${i}: out of order`);
    last = Math.max(last, first);
    for (const [from, to] of spans) {
      for (let t = Math.max(from, 0); t < Math.min(to, tokens.length); t++) {
        if (taken.has(t)) out.push(`part ${i}: a span overlaps another`);
        taken.add(t);
      }
    }
  }
  for (const [t, token] of tokens.entries()) if (isFigure(token) && !taken.has(t)) out.push(`a figure at token ${t} is in no span`);
  return [...new Set(out)];
}

/**
 * A figure with the sign its part's words give it.
 * @param {unknown} figure
 * @param {boolean} less
 */
function signedFigure(figure, less) {
  if (!less) return figure;
  if (typeof figure === "number") return figure * -1;
  return typeof figure === "string" ? `-${figure}`.replace(/^--/u, "") : figure;
}

/**
 * The fields of `fields` that hold something, a figure of nought or an empty word being nothing.
 * @param {Record<string, unknown>} fields
 */
const held = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => Boolean(value)));

/** The sixths a stone is counted in. */
const SIXTHS = 6;

/**
 * What each kind of part gives, from its spans as read and its flags, any subtraction already in `figure`.
 * @type {Readonly<Record<string, ((got: Record<string, unknown>, flags: Flags, figure: unknown) => object | object[]) | undefined>>}
 */
const GIVES = {
  condition: ({ id }) => ({ id }),
  score: ({ attr, clamp }, flags, figure) => ({ attr: flags["prime"] ? "prime" : attr, op: flags["op"] ?? "add", figure, purpose: flags["ac"] ? "ac" : null, ...(clamp === undefined ? {} : { clamp }) }),
  movement: (_got, flags, figure) => ({ op: flags["op"] ?? "add", figure, of: flags["of"] ?? "base" }),
  modifier: ({ on, attacks, ranges, scopes, until }, { roll, unit, situational }, figure) =>
    [roll].flat().map((one) => ({ roll: one, figure, ...held({ on, unit, attackKinds: attacks, rangeBands: ranges, scope: scopes, until, situational: Boolean(situational) }) })),
  load: ({ fig }, flags) => ({ sixths: flags["unit"] === "stone" ? Math.round(Number(fig) * SIXTHS) : fig }),
  bar: ({ act }) => ({ activity: act }),
  aid: ({ item, count = 1 }) => ({ item, count }),
  rest: ({ turns, every }) => ({ turns, every }),
  death: ({ every }) => ({ every }),
  scar: ({ tier, count = 1 }) => ({ tier, count }),
  ref: (_got, flags) => ({ table: flags["table"] ?? null, band: flags["band"], d6: flags["d6"], scar: flags["scar"] === 1 }),
};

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
 * @param {unknown} text the stored cell
 * @param {unknown} parts the cell's `spans` entry
 * @returns {WoundPart[]|null}
 */
export function woundParts(text, parts) {
  if (woundCellProblems(text, parts).length > 0) return null;
  if (parts === "death") return [];
  const tokens = woundTokens(text);
  return /** @type {StatedPart[]} */ (parts).flatMap(([kind, flags = {}, spans = {}]) => {
    const fields = KINDS[kind]?.fields ?? {};
    /** @type {Record<string, unknown>} */
    const got = Object.fromEntries(Object.entries(spans).flatMap(([name, span]) => (name === "cover" ? [] : [[name, READ[fields[name] ?? ""]?.(slice(tokens, span))]])));
    const gives = GIVES[kind]?.(got, flags, signedFigure(got["fig"], flags["sign"] === -1)) ?? {};
    return [gives].flat().map((facts) => ({ kind, ...facts }));
  });
}

/**
 * The d20 range a band's printed label states, `{min, max}` with `null` for an
 * open end: "<n>+" is open above and "<a> - <b>" a closed range. A label that
 * holds one figure and no other is an open end by the band's place, never by
 * its words: the table's first band is open below and its last open above.
 * Null for any other label.
 * @param {unknown} label the band's stored label
 * @param {{first?: boolean, last?: boolean}} [place] whether the band is the table's first or last
 * @returns {{min: number|null, max: number|null}|null}
 */
export function woundBand(label, { first = false, last = false } = {}) {
  const t = printedText(label).replaceAll(/[−–—]/gu, "-").replaceAll(/\s+/gu, " ").trim();
  const { from, to } = /^(?<from>-?\d+) ?- ?(?<to>-?\d+)$/u.exec(t)?.groups ?? {};
  if (to && Number(from) <= Number(to)) return { min: Number(from), max: Number(to) };
  const { above } = /^(?<above>-?\d+)\s*\+$/u.exec(t)?.groups ?? {};
  if (above) return { min: Number(above), max: null };
  const { alone } = /^(?<alone>-?\d+)\D*$/u.exec(t)?.groups ?? {};
  if (alone && first) return { min: null, max: Number(alone) };
  return alone && last ? { min: Number(alone), max: null } : null;
}

/** The face keys a stored wound table holds, as the page's headers print them. */
export const WOUND_FACES = Object.freeze(["d1", "d2", "d3", "d4", "d5", "d6"]);
