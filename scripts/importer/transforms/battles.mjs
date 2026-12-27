// @ts-check
/**
 * The tables a battle is fought by (RR 461-471), from the staging records of the
 * `battles` document. The order of the rows is the page's and what each stands
 * for is the procedure's (`battle-logic.mjs`); every figure is the page's, and
 * one not read is blank.
 */
import { ATTACK_IDS, MORALE_IDS, MORALE_RESULTS, PEOPLES, PURSUIT_KINDS, TERRAINS, TROOPS } from "../../formation/battle-logic.mjs";

/** The document the tables join. */
export const BATTLES_DOC_ID = "battles";

const FIGURES = Object.freeze(["unitProse", "calamityProse", "abilityProse", "scaleProse", "rangeProse", "moveProse", "officerProse", "strategyProse", "throwProse", "reinforceProse", "heroProse", "groupProse", "breakProse", "steadyProse", "pursuitProse", "casualtyProse", "spoilsProse"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [BATTLES_DOC_ID]: {
    ratings: ["ratingGrid"],
    attack: ["attackGrid", "groundProse"],
    stakes: ["stakeGrid"],
    distances: ["distanceGrid"],
    moraleBands: ["moraleBands"],
    moraleModifiers: ["moraleGrid"],
    pursuit: ["pursuitGrid"],
    figures: [...FIGURES],
  },
});

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const cellsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => /** @type {Cells} */ (raw[id] ?? {});
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/**
 * A cell's figure, signed as printed; null for a dash, a wording or a cell not read. A print can part a decimal from its point.
 * @param {unknown} value
 * @returns {number | null}
 */
function figure(value) {
  if (typeof value === "number") return value;
  const plain = text(value).replaceAll(/[–−]/gu, "-").replaceAll(/\s/gu, "");
  return /^[-+]?\d+(?:\.\d+)?\+?$/u.test(plain) ? Number.parseFloat(plain) : null;
}

/** A printed fraction's worth, null where none is printed. */
function fraction(/** @type {unknown} */ value) {
  const [top, bottom] = /\d+\/\d+/u.exec(text(value))?.[0].split("/") ?? [];
  return top && bottom ? Number(top) / Number(bottom) : null;
}

/** A distance's dice, before the times sign, and the feet each point of them is worth, after it. */
function distance(/** @type {unknown} */ value) {
  const [dice = "", after = ""] = text(value).split("×", 2);
  const feet = /\d+/u.exec(after)?.[0];
  return feet ? { dice: dice.trim(), feet: Number(feet) } : { dice: "", feet: null };
}

/** The bands of the morale roll in the page's order, the first open below and the last open above. */
const bands = (/** @type {Raw} */ raw) => rowsOf(raw, "moraleBands").map((row, i, all) => {
  const [low = null, high = low] = text(row["label"]).match(/\d+/gu) ?? [];
  return { id: MORALE_RESULTS[i] ?? "", name: text(row["result"]), min: i === 0 ? null : figure(low), max: i === all.length - 1 ? null : figure(high) };
});

/** The morale modifiers under both headings; one the page words instead of figuring has no value, and a share of the losses is where it starts. */
const moraleRows = (/** @type {Raw} */ raw) => rowsOf(raw, "moraleGrid").filter((row) => text(row["value"]) !== "").map((row, i) => ({
  id: MORALE_IDS[i] ?? `other${i}`, name: text(row["label"]), value: figure(row["value"]), share: fraction(row["value"]) ?? fraction(row["label"]),
}));

/** What a wavering unit's rating falls to, from the page's own worked figures. */
function steadiness(/** @type {Cells} */ { waverFrom, waverTo }) {
  return typeof waverFrom === "number" && typeof waverTo === "number" ? { waver: waverTo / waverFrom } : {};
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleBattles(raw = {}) {
  const ground = cellsOf(raw, "groundProse")["ground"];
  /** @type {Record<string, object[]>} */
  const rows = {
    ratings: rowsOf(raw, "ratingGrid").map((row, i) => ({ id: TROOPS[i]?.id ?? `other${i}`, name: text(row["label"]), ...Object.fromEntries(PEOPLES.map((key) => [key, figure(row[key])])) })),
    attack: rowsOf(raw, "attackGrid").map((row, i) => ({ id: ATTACK_IDS[i] ?? `other${i}`, name: text(row["label"]), value: figure(row["value"] ?? ground) })),
    stakes: rowsOf(raw, "stakeGrid").map((row) => ({ br: figure(row["label"]), name: text(row["name"]) })),
    distances: rowsOf(raw, "distanceGrid").map((row, i) => {
      const [missile, melee] = [distance(row["missile"]), distance(row["melee"])];
      return { id: Object.keys(TERRAINS)[i] ?? `other${i}`, name: text(row["label"]), missile: missile.dice, missileFeet: missile.feet, melee: melee.dice, meleeFeet: melee.feet };
    }),
    moraleBands: bands(raw),
    moraleModifiers: moraleRows(raw),
    pursuit: rowsOf(raw, "pursuitGrid").map((row, i) => ({ id: PURSUIT_KINDS[i] ?? `other${i}`, name: text(row["label"]), target: figure(row["target"]) })),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const { waverFrom, waverTo, breakShare, winnerOfficer, loserOfficer, ...read } = /** @type {Cells} */ (Object.fromEntries(FIGURES.flatMap((id) => Object.entries(cellsOf(raw, id)))));
  const figures = Object.fromEntries(Object.entries({
    ...read, ...steadiness({ waverFrom, waverTo }), breakShare: fraction(breakShare), winnerOfficer: figure(winnerOfficer), loserOfficer: figure(loserOfficer),
  }).filter(([, value]) => typeof value === "number"));
  return Object.keys(figures).length > 0 ? { ...tables, figures } : tables;
}
