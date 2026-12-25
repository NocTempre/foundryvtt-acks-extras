// @ts-check
/**
 * What a campaign lets a player do to scores once all of them are rolled (JJ
 * 387): roll bonus dice and add each to a score, swap two scores, and trade
 * points of one score for a key attribute. Each is a world setting, off until
 * the Judge turns it on; its figures are the imported `chargen` table's.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { scoreFigures } from "./chargen-values.mjs";
import { ATTRIBUTES } from "../lib/vocab.mjs";
import { escape as esc, makeLoc, plainRoll } from "../lib/util.mjs";

/** @typedef {Record<string, number | null>} Scores */
/** @typedef {{faces: number[], placed: (string | null)[], undo: {scores: Scores, placed: (string | null)[]}[], a: string, b: string, from: string, to: string, rolling?: boolean}} Adjusting What the page holds of it. */

/** The world settings, by what each allows. `noPackage` is read by the page's package box. */
export const SCORE_RULES = Object.freeze({
  bonus: "chargenBonusDice",
  arrange: "chargenArrangeScores",
  trade: "chargenTradePoints",
  noPackage: "chargenWithoutPackage",
});

/** The class of the box this draws into. */
export const ADJUST = "acks-extras-classes-adjust";

const ADJUST_PREFIX = `${LANG_PREFIX}.chargen.adjust`;
const loc = makeLoc(ADJUST_PREFIX);

/**
 * Whether the campaign plays with one of them.
 * @param {keyof typeof SCORE_RULES} rule
 * @returns {boolean}
 */
export function ruleOn(rule) {
  const settings = /** @type {{get?: (scope: string, key: string) => unknown} | undefined} */ (game.settings);
  return settings?.get?.(MODULE_ID, SCORE_RULES[rule]) === true;
}

/** @returns {Adjusting} */
export const newAdjusting = () => ({ faces: [], placed: [], undo: [], a: "", b: "", from: "", to: "" });

/**
 * The scores with a bonus die added to one, held at the cap.
 * @param {Scores} scores
 * @param {string} key
 * @param {number} face
 * @param {number | null} cap
 * @returns {Scores}
 */
export function withDie(scores, key, face, cap) {
  const held = scores[key] ?? 0;
  return { ...scores, [key]: Math.max(held, Math.min(held + face, cap ?? Infinity)) };
}

/**
 * The scores a trade may lower and raise: any but a key attribute that stays at
 * the floor or above, and a key attribute short of the cap.
 * @param {Scores} scores
 * @param {string[]} keys  the class's key attributes
 * @param {{give: number | null, gain: number | null, floor: number | null, cap: number | null}} figures
 * @returns {{from: string[], to: string[]}}
 */
function tradeOffers(scores, keys, { give, gain, floor, cap }) {
  if (give === null || gain === null || floor === null) return { from: [], to: [] };
  const all = Object.keys(ATTRIBUTES);
  return {
    from: all.filter((key) => !keys.includes(key) && (scores[key] ?? 0) - give >= floor),
    to: all.filter((key) => keys.includes(key) && (scores[key] ?? 0) + gain <= (cap ?? Infinity)),
  };
}

/**
 * Take back a score's dice: a bonus die placed on it is free again, and no step before now can be undone.
 * @param {Adjusting} held  changed in place
 * @param {string} key
 */
export function freeScore(held, key) {
  held.undo = [];
  held.placed = held.placed.map((at) => (at === key ? null : at));
}

/**
 * Two scores exchanged, with the bonus dice placed on them.
 * @param {Adjusting} held  changed in place
 * @param {Scores} scores
 * @returns {Scores | null}
 */
function swapped(held, scores) {
  const { a, b } = held;
  if (!a || !b || a === b) return null;
  /** @type {Record<string, string>} */
  const other = { [a]: b, [b]: a };
  held.placed = held.placed.map((at) => (at ? (other[at] ?? at) : null));
  return { ...scores, [a]: scores[b] ?? null, [b]: scores[a] ?? null };
}

/**
 * The points taken from one score and added to a key attribute.
 * @param {Adjusting} held
 * @param {Scores} scores
 * @param {string[]} keys
 * @returns {Scores | null}
 */
function traded(held, scores, keys) {
  const figures = scoreFigures();
  const { from, to } = tradeOffers(scores, keys, figures);
  if (!from.includes(held.from) || !to.includes(held.to)) return null;
  return { ...scores, [held.from]: (scores[held.from] ?? 0) - (figures.give ?? 0), [held.to]: (scores[held.to] ?? 0) + (figures.gain ?? 0) };
}

/**
 * A bonus die added to the score it was given to.
 * @param {Adjusting} held  changed in place
 * @param {Scores} scores
 * @param {string} act  "die:<n>:<score>"
 * @returns {Scores | null}
 */
function dieAdded(held, scores, act) {
  const [at, key] = act.replace("die:", "").split(":", 2);
  const n = Number(at);
  const face = held.faces[n];
  if (face === undefined || !key || held.placed[n]) return null;
  held.placed[n] = key;
  return withDie(scores, key, face, scoreFigures().cap);
}

/**
 * One press of the box, as the scores it leaves; null where the press changes nothing.
 * @param {string} act  "swap", "trade", "undo", or "die:<n>:<score>"
 * @param {Adjusting} held  changed in place
 * @param {Scores} scores
 * @param {string[]} keys  the class's key attributes
 * @returns {Scores | null}
 */
export function adjusted(act, held, scores, keys) {
  if (act === "undo") {
    const last = held.undo.pop();
    if (last) held.placed = last.placed;
    return last?.scores ?? null;
  }
  const before = { scores: { ...scores }, placed: [...held.placed] };
  /** @type {Record<string, () => Scores | null>} */
  const steps = { swap: () => swapped(held, scores), trade: () => traded(held, scores, keys) };
  const next = steps[act] ? steps[act]() : dieAdded(held, scores, act);
  if (next) held.undo.push(before);
  return next;
}

/**
 * Throw the imported bonus dice, once for the page.
 * @param {Adjusting} held  changed in place
 * @param {Actor.Stored} actor
 * @returns {Promise<void>}
 */
export async function rollBonus(held, actor) {
  const formula = scoreFigures().pool;
  if (!formula || held.faces.length || held.rolling) return;
  held.rolling = true;
  try {
    const roll = /** @type {{dice: {results: {result: number}[]}[]}} */ (await plainRoll(actor, formula, {}, loc("bonusRoll")));
    held.faces = roll.dice.flatMap((die) => die.results.map((r) => r.result));
  } finally {
    held.rolling = false;
  }
}

/**
 * A menu of scores, opening on `chosen` or on nothing.
 * @param {string} name
 * @param {string} label
 * @param {string[]} keys
 * @param {string} chosen
 * @returns {string}
 */
function scoreMenu(name, label, keys, chosen) {
  const options = keys.map((key) => `<option value="${esc(key)}"${key === chosen ? " selected" : ""}>${esc(labelOf(key))}</option>`);
  return `<select name="${esc(name)}" aria-label="${esc(label)}"><option value="">${esc(label)}</option>${options.join("")}</select>`;
}

/**
 * An attribute's own name.
 * @param {string} key
 * @returns {string}
 */
const labelOf = (key) => /** @type {Record<string, {label?: string}>} */ (ATTRIBUTES)[key]?.label ?? key;

/**
 * One row of the box: its name with its page, and its controls or a line in place of them.
 * @param {string} rule
 * @param {string} controls
 * @param {string} [hint]
 * @returns {string}
 */
const row = (rule, controls, hint = "") =>
  `<div class="form-group"><label data-tooltip="${esc(loc("cite"))}">${esc(loc(rule))}</label>${controls ? `<div class="form-fields">${controls}</div>` : ""}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;

/**
 * The box's markup: a row for each thing the campaign allows, and one that takes the last step back.
 * @param {Adjusting} held
 * @param {Scores} scores
 * @param {string[]} keys  the class's key attributes
 * @returns {string} empty where the campaign allows none
 */
export function adjustHtml(held, scores, keys) {
  const all = Object.keys(ATTRIBUTES);
  const rules = /** @type {const} */ (["bonus", "arrange", "trade"]).filter(ruleOn);
  if (!rules.length) return "";
  if (all.some((key) => !Number.isFinite(scores[key] ?? Number.NaN))) return `<p class="hint">${esc(loc("rollFirst"))}</p>`;
  const figures = scoreFigures();
  /** @type {Record<string, () => string>} */
  const rows = {
    bonus: () => {
      if (!held.faces.length) {
        return figures.pool ? row("bonus", `<button type="button" class="acks-btn--roll" data-adjust="roll"><i class="fa-solid fa-dice" aria-hidden="true"></i> ${esc(loc("roll", { formula: figures.pool }))}</button>`) : row("bonus", "", loc("import"));
      }
      return row("bonus", held.faces.map((face, n) => {
        const placed = held.placed[n];
        return placed ? `<span class="acks-extras-frame__chip">${esc(loc("placed", { face, score: labelOf(placed) }))}</span>` : scoreMenu(`acks-adjust-die:${n}`, loc("place", { face }), all, "");
      }).join(""));
    },
    arrange: () => row("arrange", `${scoreMenu("acks-adjust-a", loc("score"), all, held.a)}${scoreMenu("acks-adjust-b", loc("score"), all, held.b)}<button type="button" data-adjust="swap"${held.a && held.b && held.a !== held.b ? "" : " disabled"}>${esc(loc("swap"))}</button>`),
    trade: () => {
      if (figures.give === null || figures.gain === null || figures.floor === null) return row("trade", "", loc("import"));
      if (!keys.length) return row("trade", "", loc("pickClass"));
      const { from, to } = tradeOffers(scores, keys, figures);
      if (!from.length || !to.length) return row("trade", "", loc("noTrade"));
      const ready = from.includes(held.from) && to.includes(held.to);
      return row("trade", `${scoreMenu("acks-adjust-from", loc("from", { n: figures.give }), from, held.from)}${scoreMenu("acks-adjust-to", loc("to", { n: figures.gain }), to, held.to)}<button type="button" data-adjust="trade"${ready ? "" : " disabled"}>${esc(loc("tradeButton"))}</button>`);
    },
  };
  const undo = held.undo.length ? `<div class="form-group"><div class="form-fields"><button type="button" data-adjust="undo">${esc(loc("undo"))}</button></div></div>` : "";
  return `${rules.map((rule) => rows[rule]?.() ?? "").join("")}${undo}`;
}
