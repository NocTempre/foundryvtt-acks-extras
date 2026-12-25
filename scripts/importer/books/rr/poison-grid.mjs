// @ts-check
/**
 * The poisons lists' extraction map (RR p. 131): where `grid-press.mjs` looks
 * for them, the column bands it reads, and how a cell that is not one figure is
 * read. The generic words of a unit and a condition are here; no name or figure is.
 */
/** @typedef {import("../../../equipment/poison-logic.mjs").Span} Span */
/** @typedef {import("../../../equipment/poison-logic.mjs").PoisonEffect} PoisonEffect */
/** @typedef {{injury: Span|null, ingestion: Span|null, second: Span|null}} Onsets The ways in, and the second effect's own onset. */

/**
 * The effect kind each printed word names.
 * @type {Readonly<Record<string, string>>}
 */
const KINDS = Object.freeze({
  paralysis: "paralyzed", paralyzed: "paralyzed", incapacitation: "incapacitated", incapacitated: "incapacitated",
  madness: "mad", mad: "mad", queasiness: "queasy", queasy: "queasy", death: "dead", dead: "dead", dies: "dead", damage: "damage",
});

/**
 * The unit each printed word names.
 * @type {Readonly<Record<string, string>>}
 */
const UNITS = Object.freeze({
  instant: "instant", instantaneous: "instant", round: "round", rounds: "round", turn: "turn", turns: "turn",
  hour: "hour", hours: "hour", day: "day", days: "day",
});

/** The words of the way in that is not a wound's, and the marks between two effects. */
const SWALLOWED = Object.freeze(["ingestion", "ingested"]);
const BETWEEN = Object.freeze(["/", "+", "and"]);

/** What a cell's tokens are: dice with their own modifier, whole counts, words and the two marks. */
const DICE = /\d*d\d+(?:\s*[+-]\s*\d+(?![\dd]))?/u;
const TOKEN = new RegExp([DICE.source, String.raw`\d+`, "[a-z]+", "[/+]"].join("|"), "gu");

/**
 * A cell's tokens, in order.
 * @param {string} text
 * @returns {string[]}
 */
const tokensOf = (text) => text.toLowerCase().match(TOKEN) ?? [];

/**
 * A cell's tokens split at the marks between its parts.
 * @param {string} text
 * @param {readonly string[]} marks
 * @returns {string[][]}
 */
function partsOf(text, marks) {
  /** @type {string[][]} */
  const parts = [[]];
  for (const token of tokensOf(text)) {
    if (marks.includes(token)) parts.push([]);
    else parts.at(-1)?.push(token);
  }
  return parts.filter((part) => part.length > 0);
}

/**
 * The count or dice a part prints, or blank.
 * @param {string[]} part
 */
const amountOf = (part) => part.find((token) => /\d/u.test(token))?.replaceAll(/\s+/gu, "") ?? "";

/**
 * The length a part prints, or null where it states none.
 * @param {string[]} part
 * @returns {Span|null}
 */
function spanOf(part) {
  const unit = UNITS[part.find((token) => token in UNITS) ?? ""];
  const time = amountOf(part);
  if (unit === "instant") return { time: "", unit };
  return unit && time ? { time, unit } : null;
}

/**
 * The effects a cell prints, in order; null where any part of it is not read,
 * so a row is never imported with an effect missing.
 * @param {string} text
 * @returns {PoisonEffect[]|null}
 */
function readEffects(text) {
  /** @type {PoisonEffect[]} */
  const effects = [];
  for (const part of partsOf(text, BETWEEN)) {
    const kind = KINDS[part.find((token) => token in KINDS) ?? ""];
    const amount = amountOf(part);
    const span = spanOf(part);
    if (!kind || (kind === "damage" && !amount)) return null;
    effects.push(kind === "damage" ? { kind, amount, unit: "", after: null } : { kind, amount: span?.time ?? "", unit: span?.unit ?? "", after: null });
  }
  return effects.length > 0 ? effects : null;
}

/**
 * The ways in a cell prints, one a line. A line that names no way is a wound's.
 * Two lengths a slash joins are the two effects' own, the first being the way's.
 * @param {string[]} lines
 * @returns {Onsets}
 */
function readOnsets(lines) {
  /** @type {Onsets} */
  const out = { injury: null, ingestion: null, second: null };
  for (const line of lines) {
    const [first = [], second = []] = partsOf(line, ["/"]);
    const span = spanOf(first);
    if (!span) continue;
    out[tokensOf(line).some((token) => SWALLOWED.includes(token)) ? "ingestion" : "injury"] = span;
    if (second.length > 0) out.second = spanOf(second);
  }
  return out;
}

/**
 * The figure a cell prints, with its sign, or null.
 * @param {string} text
 */
function figureOf(text) {
  const found = /[+−–-]?\s*\d+/u.exec(text)?.[0].replaceAll(/\s+/gu, "").replace(/[−–]/u, "-");
  return found ? Number(found) : null;
}

/** The lists' recipe: `read` turns a band's cell, its lines apart by a newline, into the value its record holds. */
export const POISON_GRID = Object.freeze({
  book: "rr",
  grid: "poisons",
  page: 133, // the PDF page, where `grid-press.mjs` centres its search
  rowTol: 3,
  bands: Object.freeze({
    name: { from: 60, to: 186 }, forage: { from: 186, to: 215 }, onset: { from: 215, to: 310 },
    save: { from: 310, to: 344 }, effect: { from: 344, to: 500 }, cost: { from: 500, to: 560 },
  }),
  fit: Object.freeze({ label: "letters", onset: "span", save: "digit", effect: "letters", cost: "price" }),
  read: Object.freeze({
    forage: figureOf,
    save: figureOf,
    onset: (/** @type {string} */ text) => readOnsets(text.split("\n")),
    effect: (/** @type {string} */ text) => readEffects(text.replaceAll("\n", " ")),
  }),
});
