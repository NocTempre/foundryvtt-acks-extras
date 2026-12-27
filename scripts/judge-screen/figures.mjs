// @ts-check
/**
 * The figures a printed cell holds, read once at import so a press works from
 * numbers a Judge can edit and never from words: the die band, the throw, the
 * modifier and the dice. Pure.
 */

/**
 * A cell of a page. `min` with no `max` is also a throw that succeeds at that
 * figure or more; `either` marks a modifier printed as both a bonus and a penalty.
 * @typedef {object} Cell
 * @property {string} text
 * @property {number | null} [min]
 * @property {number | null} [max]
 * @property {string | null} [dice] formulas parted by commas
 * @property {string | null} [targets] the throws of a cell that prints several, parted by commas; one alone is its `min`
 * @property {number | null} [figure]
 * @property {boolean | null} [either]
 * @property {number | null} [cp] a price, in copper pieces
 */

/** The top face of percentile dice, printed "00". */
const PERCENTILE = 100;

/**
 * A page's dashes and signs as plain ones.
 * @param {string} text
 * @returns {string}
 */
export const plain = (text) => text.replaceAll(/[\u{2010}-\u{2015}\u{2212}]/gu, "-").replaceAll("\u{D7}", "x").replaceAll(/\s+/gu, " ").trim();

/**
 * The die band a cell opens with: `a-b`, `a, b, c`, `n or less`, `n-`, `n+`, or one face; the last three also under zero.
 * @param {string} text plain text
 * @param {boolean} whole whether the band must be all the cell holds
 * @returns {{min?: number, max?: number} | null}
 */
function bandOf(text, whole) {
  const end = whole ? "$" : "(?=\\s|$)";
  const range = new RegExp(`^(\\d+) ?- ?(\\d+)${end}`, "u").exec(text);
  if (range) {
    const top = Number(range[2]);
    return { min: Number(range[1]), max: top === 0 ? PERCENTILE : top };
  }
  const list = new RegExp(`^(\\d+)(?:, ?\\d+)*, ?(\\d+)${end}`, "u").exec(text);
  if (list && !/^\d{1,3}(?:,\d{3})+$/u.test(text)) return { min: Number(list[1]), max: Number(list[2]) };
  const low = new RegExp(`^(-?\\d+)(?: or (?:less|lower|fewer)|-)${end}`, "u").exec(text);
  if (low) return { max: Number(low[1]) };
  const high = new RegExp(`^(-?\\d+)(?: or (?:more|higher)|\\+)${end}`, "u").exec(text);
  if (high) return { min: Number(high[1]) };
  const face = new RegExp(`^(-?\\d+)${end}`, "u").exec(text);
  return face ? { min: Number(face[1]), max: Number(face[1]) } : null;
}

/**
 * The dice a cell prints, parted by commas; a lone "d20" is one die.
 * @param {string} text plain text
 * @returns {string | null}
 */
function diceOf(text) {
  const found = [...text.matchAll(/(?<![\w.])(?<count>\d*)d(?<faces>\d+)(?: ?(?<sign>[+x-]) ?(?<by>\d[\d,]*)(?![d\d]))?/giu)].map(({ groups = {} }) => {
    const { count, faces, sign, by = "" } = groups;
    const more = sign ? `${sign === "x" ? "*" : sign}${by.replaceAll(",", "")}` : "";
    return `${count === "" ? 1 : count}d${faces}${more}`;
  });
  return found.length > 0 ? [...new Set(found)].join(", ") : null;
}

/**
 * The modifier a cell opens with, or the only one in it.
 * @param {string} text plain text
 * @returns {{figure: number, either?: boolean} | null}
 */
function modifierOf(text) {
  if (text === "0") return { figure: 0 };
  const either = /^(?:\+\/ ?-|-\/ ?\+) ?(?<figure>\d+)/u.exec(text);
  if (either) return { figure: Number(either.groups?.["figure"]), either: true };
  const all = [...text.matchAll(/(?<![^\s(])(?<figure>[+-]\d+)(?:(?![\dd/’'])|(?=\/[a-z]))/gu)];
  const [first] = all;
  if (!first || (first.index > 0 && all.length > 1)) return null;
  return { figure: Number(first.groups?.["figure"]) };
}

/** What a coin is worth in copper. */
const COPPER = Object.freeze(/** @type {Record<string, number>} */ ({ cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 }));

/**
 * The price a cell is, in copper: one or more amounts and nothing else.
 * @param {string} text plain text
 * @returns {{cp: number} | null}
 */
function priceOf(text) {
  const amounts = /(?<![\d,.])(?<count>\d[\d,.]*) ?(?<coin>[csegp]p)/gu;
  const parts = [...text.matchAll(amounts)];
  if (parts.length === 0 || /[^ ,]/u.test(text.replaceAll(amounts, ""))) return null;
  return { cp: Math.round(parts.reduce((sum, { groups }) => sum + Number(groups?.["count"]?.replaceAll(",", "")) * (COPPER[groups?.["coin"] ?? ""] ?? 0), 0)) };
}

/**
 * A cell with the figures its words print. A modifier is read only where the
 * table lists them (`modifiers`): elsewhere a signed figure is part of a sentence.
 * A price is read where the table is a price list (`prices`).
 * @param {string} words
 * @param {{modifiers?: boolean, prices?: boolean}} [how]
 * @returns {Cell}
 */
export function readCell(words, { modifiers = false, prices = false } = {}) {
  const text = words.replaceAll(/[^\S\n]+/gu, " ").replaceAll(/ ?\n ?/gu, "\n").trim();
  const flat = plain(text);
  const dice = diceOf(flat);
  const throws = [...flat.matchAll(/(?<![\w+,-])(?<target>-?\d+)\+(?!\d)/gu)];
  const band = bandOf(flat, true) ?? (throws.length === 1 ? { min: Number(throws[0]?.groups?.["target"]) } : null);
  const targets = throws.length > 1 ? { targets: throws.map(({ groups }) => groups?.["target"]).join(", ") } : {};
  return { text, ...band, ...targets, ...(dice ? { dice } : {}), ...(modifiers ? modifierOf(flat) : {}), ...(prices ? priceOf(flat) : {}) };
}
