// @ts-check
/**
 * The tables of dungeons and wilderness encounters settled by one roll (JJ
 * 275-286), from the staging records of the `forays` document. The order of the
 * difficulties and of the outcomes is the procedure; every band, die, share and
 * step is the page's. A figure not read is blank.
 */
import { slug } from "../../lib/vocab.mjs";

/** The document the tables join. */
export const FORAYS_DOC_ID = "forays";

/** The staging records whose sentences give the lone figures. */
const SENTENCES = ["partyProse", "offProse", "sizeProse", "resolutionProse", "earnedProse", "hirelingProse", "againProse", "situationalProse", "travelProse", "unknownProse", "expeditionProse", "quotientProse", "armyProse", "wearyProse", "scalingProse", "spoilsProse", "rearProse", "laterProse", "splitProse"];

/** @type {Readonly<Record<string, string[]>>} */
const SOURCES = Object.freeze({
  steps: ["baseGrid"],
  strengths: ["baseGrid"],
  sizes: ["sizeGrid", "restockGrid", "randomSizeGrid", "travelGrid"],
  attempts: ["attemptGrid"],
  outcomes: ["resolutionGrid", "resolutionProse"],
  levels: ["worthGrid", "magicGrid", "randomLevelGrid", "monsterGrid"],
  quotients: ["quotientGrid"],
  figures: ["attemptGrid", ...SENTENCES],
});

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [FORAYS_DOC_ID]: SOURCES });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

/** What each band of the resolution table stands for, worst first. */
const OUTCOMES = Object.freeze(["catastrophic", "dreadful", "unsatisfactory", "indifferent", "satisfactory", "excellent", "stupendous"]);

/** The columns of the difficulty table, hardest first, as the grid names them. */
const STEPS = Object.freeze(["1", "2", "3", "4", "5", "6", "7"]);

/** The figures a sentence gives that are dice. */
const DICE = new Set(["dice", "splitDice"]);

const FIGURES = Object.freeze([
  "partyMin", "partyMost", "offTable", "someFrom", "someBonus", "manyFrom", "manyBonus", "partialShare", "hirelingXp", "hirelingGp", "againPenalty", "roleMissing", "rolesAll", "wellPrepared", "poorlyPrepared",
  "civilizedTimes", "borderlandsTimes", "outlandsTimes", "unknownMost", "scoutShare", "scoutMost", "expeditionBy", "quotientBy", "quotientTimes",
  "leaderLevel", "humanLevel", "armyBy", "armyMost", "wearyPenalty", "scalingBy", "unitLoss", "unitRecovers", "recoverWeeks", "attrition", "unitRound", "troopXp", "lairTimes",
  "rearLevels", "laterPenalty", "splitFrom", "splitChance", "splitLeast", "splitPenalty", "dice", "splitDice",
]);

const text = (/** @type {unknown} */ value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
/** Every number a cell prints, thousands separators read past. */
const numbers = (/** @type {unknown} */ value) => (text(value).replaceAll(",", "").match(/\d+(?:\.\d+)?/gu) ?? []).map(Number);
const signed = (/** @type {unknown} */ value) => (numbers(value)[0] ?? 0) * (text(value).includes("-") ? -1 : 1);
const dice = (/** @type {unknown} */ value) => text(value).replaceAll(/\s+/gu, "");
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});
/** The row of a grid whose label opens with a level or names a size. */
const rowOf = (/** @type {Raw} */ raw, /** @type {string} */ id, /** @type {string} */ label) => rowsOf(raw, id).find((row) => slug(text(row["label"])) === label);
/** A printed band's two ends, a lone figure standing for both. */
const bandOf = (/** @type {unknown} */ value) => {
  const [min = null, max = min] = numbers(value);
  return { min, max };
};

/** The sizes, each with its dice, its place on the random table and its way there. */
const sizesOf = (/** @type {Raw} */ raw) => rowsOf(raw, "sizeGrid").map((row) => {
  const name = text(row["label"]);
  const id = slug(name);
  const roll = bandOf(rowOf(raw, "randomSizeGrid", id)?.["roll"]);
  const [travel = "", unit = ""] = text(rowOf(raw, "travelGrid", id)?.["time"]).split(/\s+/u, 2);
  return { id, name, encounters: dice(row["count"]), restock: dice(rowOf(raw, "restockGrid", id)?.["count"]), rollMin: roll.min, rollMax: roll.max, travel, unit };
});

/** The levels, each with what an encounter is worth, how magic is found and which monsters stand at it. */
const levelsOf = (/** @type {Raw} */ raw) => rowsOf(raw, "worthGrid").map((row) => {
  const level = text(row["label"]);
  const magic = rowOf(raw, "magicGrid", level);
  const roll = bandOf(rowOf(raw, "randomLevelGrid", level)?.["roll"]);
  const monster = rowsOf(raw, "monsterGrid").find((line) => text(line["level"]) === level);
  const one = (/** @type {unknown} */ value) => numbers(value)[0] ?? null;
  return { level: Number(level), xp: one(row["xp"]), gp: one(row["gp"]), magicGp: one(magic?.["gp"]), letter: text(magic?.["letter"]).toUpperCase(), rollMin: roll.min, rollMax: roll.max, monsterMin: one(monster?.["label"]), divisor: one(monster?.["xp"]) };
});

/** The outcomes of the resolution roll, the first open below and the last open above. */
const outcomesOf = (/** @type {Raw} */ raw) => rowsOf(raw, "resolutionGrid").map((row, i, all) => {
  const id = OUTCOMES[i] ?? "";
  const { min, max } = bandOf(row["label"]);
  const said = /** @type {Raw} */ (raw["resolutionProse"] ?? {});
  const share = said[`${id}Share`];
  return { id, name: text(row["result"]), min: i === 0 ? null : min, max: i === all.length - 1 ? null : max, wounds: dice(said[`${id}Wounds`]), share: typeof share === "number" ? share : null };
});

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleForays(raw = {}) {
  const [modifiers = {}, names = {}, ...strengths] = rowsOf(raw, "baseGrid");
  const tried = rowsOf(raw, "attemptGrid");
  const attempts = tried.slice(0, -1);
  const more = tried.at(-1);
  /** @type {Record<string, object[]>} */
  const rows = {
    steps: STEPS.filter((n) => text(names[`c${n}`])).map((n) => ({ id: `s${n}`, name: text(names[`c${n}`]), modifier: signed(modifiers[`c${n}`]) })),
    strengths: strengths.map((row) => ({ level: Number(text(row["label"])), ...Object.fromEntries(STEPS.map((n) => [`s${n}`, numbers(row[`c${n}`]).length > 0 ? text(row[`c${n}`]) : ""])) })),
    sizes: sizesOf(raw),
    attempts: attempts.map((row) => ({ id: text(row["label"]), ...bandOf(row["label"]), step: signed(row["value"]) })),
    outcomes: outcomesOf(raw),
    levels: levelsOf(raw),
    quotients: rowsOf(raw, "quotientGrid").map((row) => ({ id: text(row["label"]), max: numbers(row["label"]).at(-1) ?? 0, step: signed(row["value"]) })),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  const found = /** @type {Raw} */ (Object.fromEntries(SENTENCES.flatMap((id) => Object.entries(raw[id] ?? {}))));
  if (Object.keys(found).length === 0) return tables;
  const figure = (/** @type {string} */ key) => (typeof found[key] === "number" ? found[key] : null);
  const figures = Object.fromEntries(FIGURES.map((key) => [key, DICE.has(key) ? dice(found[key]) : figure(key)]));
  return { ...tables, figures: { ...figures, moreEvery: numbers(more?.["label"])[0] ?? null, moreStep: more ? signed(more["value"]) : null } };
}
