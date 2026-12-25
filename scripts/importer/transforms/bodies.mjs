// @ts-check
/**
 * What a fallen creature's body is worth (MM 366-373), from the staging
 * records of the `harvest` document: which creatures have horns, feathers, fur
 * or an armored hide of note, what skinning and butchering yield, what a pelt
 * can be made into, and the figures its sentences print. Every name and figure
 * is the page's, and one not read is blank.
 */
import { SIXTHS_PER_STONE } from "../../lib/figure-text.mjs";
import { HARVEST_DOC } from "../../lib/harvest.mjs";

/** The document the tables join; the same id `harvest-binding.mjs` writes. */
export const BODIES_DOC_ID = HARVEST_DOC;

const SCORES = Object.freeze(["youngProse", "weakProse"]);
const RULES = Object.freeze(["hornProse", "clawProse", "featherProse", "peltProse", "damagedProse", "youngProse", "specialProse", "greatProse", "weakestProse"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [BODIES_DOC_ID]: { horns: ["hornGrid"], feathers: ["featherGrid"], furs: ["furGrid"], hides: ["hideGrid"], dressing: ["dressGrid"], goods: ["goodsGrid"], peltScores: [...SCORES], bodyRules: [...RULES] },
});

/** @typedef {Record<string, unknown>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const number = (/** @type {unknown} */ value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const cellsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => /** @type {Cells} */ (raw[id] ?? {});
/** A creature's name without the mark of its footnote. */
const nameOf = (/** @type {Cells} */ row) => text(row["label"]).replace(/\s*\*$/u, "");

/**
 * The rows of a grid, each with its place on the page for a key.
 * @template T
 * @param {Raw} raw
 * @param {string} id
 * @param {(row: Cells) => T} read
 * @returns {(T & {id: string, name: string})[]}
 */
const rowsOf = (raw, id, read) => Object.values(/** @type {Record<string, Cells>} */ (raw[id] ?? {})).filter((row) => nameOf(row)).map((row, i) => ({ id: String(i + 1), name: nameOf(row), ...read(row) }));

/** The last figure of a cell, its thousands joined. */
const lastFigure = (/** @type {unknown} */ value) => {
  const found = text(value).replaceAll(",", "").match(/\d+/gu)?.at(-1);
  return found === undefined ? null : Number(found);
};

/** A weight in stone and sixths, as sixths. */
function sixthsOf(/** @type {unknown} */ value) {
  const [first = "", second = ""] = text(value).split(/\s+/u, 2);
  const inSixths = (/** @type {string} */ one) => (one.endsWith("/6") ? Number(one.slice(0, -"/6".length)) : Number(one) * SIXTHS_PER_STONE);
  const sixths = first ? inSixths(first) + (second ? inSixths(second) : 0) : Number.NaN;
  return Number.isFinite(sixths) ? sixths : null;
}

/** The dice a worth opens with, as Foundry rolls them: a printed "×" multiplies all that stands before it. */
function diceOf(/** @type {unknown} */ value) {
  const [printed = ""] = /^[\dd+\-−–×\s]+/u.exec(text(value).replaceAll(",", "")) ?? [];
  const [dice = "", ...times] = printed.replaceAll(/[−–]/gu, "-").replaceAll(/\s/gu, "").split("×").filter(Boolean);
  if (!dice) return "";
  return [times.length > 0 && /[+-]/u.test(dice) ? `(${dice})` : dice, ...times].join(" * ");
}

/** The coins a worth may be counted in; one that names none is in gold. */
const COINS = Object.freeze({ sp: "silver", gp: "gold" });

/** Whether a worth is counted in silver: the letters after its last digit are the coin. */
const inSilver = (/** @type {unknown} */ value) => {
  const unit = (text(value).split(/\d/u).at(-1) ?? "").replaceAll(/[^a-z]/giu, "").toLowerCase();
  return /** @type {Record<string, string>} */ (COINS)[unit] === COINS.sp;
};

const furRow = (/** @type {Cells} */ row) => ({ sixths: sixthsOf(row["stone"]), gp: number(row["worth"]) });

/** A figure that may stand on the pelt's own (a multiple of its weight, a share of one): the figure, and whether the pelt's enters it. */
const onPelt = (/** @type {unknown} */ value) => ({ figure: lastFigure(value) ?? 1, byPelt: /[a-z]/iu.test(text(value)) });

/** One thing a pelt is made into. */
function goodRow(/** @type {Cells} */ row) {
  const [weight, pelts] = [onPelt(row["weight"]), onPelt(row["pelts"])];
  return { dice: diceOf(row["worth"]), weight: weight.figure, weightByPelt: weight.byPelt, pelts: pelts.figure, peltsByWeight: pelts.byPelt };
}

/** The steps of the scores' bands, by the names their figures are kept under. */
const STEPS = Object.freeze({ low: ["lowest", "lower", "low"], high: ["high", "higher", "highest"] });
const BAND_KEYS = new Set([...STEPS.low, ...STEPS.high].flatMap((step) => [`${step}From`, `${step}To`, `${step}Pct`]));

/** The bands of the scores that raise or lower a pelt's worth, the lowest first. */
function scoreBands(/** @type {Raw} */ raw) {
  const [high, low] = [cellsOf(raw, "youngProse"), cellsOf(raw, "weakProse")];
  const band = (/** @type {Cells} */ from, /** @type {string} */ key, sign = 1) => ({ from: number(from[`${key}From`]), to: number(from[`${key}To`]), pct: (number(from[`${key}Pct`]) ?? 0) * sign });
  const bands = [...STEPS.low.map((step) => band(low, step, -1)), ...STEPS.high.map((step) => band(high, step))];
  return bands.filter(({ pct }) => pct !== 0).map((one, i) => ({ id: String(i + 1), ...one }));
}

/** The sentences' figures as one record. The bands of `scoreBands` stay out of it. */
function rulesOf(/** @type {Raw} */ raw) {
  const read = Object.fromEntries(RULES.flatMap((id) => Object.entries(cellsOf(raw, id))).filter(([key]) => !BAND_KEYS.has(key)));
  const [over = Number.NaN, under = Number.NaN] = text(read["weakestHitDice"]).split("/").map(Number);
  return { ...read, weakestHitDice: Number.isFinite(over / under) ? over / under : null };
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleBodies(raw = {}) {
  /** @type {Record<string, object[]>} */
  const rows = {
    horns: rowsOf(raw, "hornGrid", (row) => ({ count: Number.parseInt(text(row["count"]), 10) || null, part: text(row["count"]).replace(/^\d+\s*/u, ""), stoneGp: lastFigure(row["rate"]), dice: diceOf(row["worth"]), silver: inSilver(row["worth"]) })),
    feathers: rowsOf(raw, "featherGrid", (row) => ({ countDice: diceOf(row["count"]), perStone: number(row["perStone"]), dice: diceOf(row["worth"]), silver: inSilver(row["worth"]) })),
    furs: rowsOf(raw, "furGrid", furRow),
    hides: rowsOf(raw, "hideGrid", furRow),
    dressing: rowsOf(raw, "dressGrid", (row) => ({ poundsPerTurn: number(row["poundsPerTurn"]), stonePerPound: number(row["stonePerPound"]), gpPerStone: number(row["gpPerStone"]) })),
    goods: rowsOf(raw, "goodsGrid", goodRow),
    peltScores: scoreBands(raw),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  return RULES.some((id) => Object.keys(cellsOf(raw, id)).length > 0) ? { ...tables, bodyRules: rulesOf(raw) } : tables;
}
