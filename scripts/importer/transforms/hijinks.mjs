// @ts-check
/**
 * The tables of a syndicate's hijinks (RR 360-369), from the staging records of
 * the `hijinks` document. Which hijinks are planned first, which pay coin and by
 * whose level is the procedure; every name, die, sum and band is the page's. A
 * row the page was not read for is left out, and a figure not read is blank.
 */

import { KINDS, sameCrime } from "../../factions/hijinks-logic.mjs";

/** The document the tables join. */
export const HIJINKS_DOC_ID = "hijinks";

const SEVERITIES = Object.freeze(["1", "2", "3", "4", "5", "6", "7"]);
const PUNISHMENTS = Array.from({ length: 11 }, (_, i) => `punishment${i + 1}`);

/** The staging records that hold a hijink's own paragraphs. */
const PROSE = Object.freeze(["arsonSkills", "arsonCharges", "carousingHasty", "spyingCharges", "sabotagingCharge", ...KINDS.map(({ id }) => id).filter((id) => id !== "arson")]);

/** @type {Readonly<Record<string, string[]>>} */
const SOURCES = Object.freeze({
  hideouts: ["hideoutGrid"],
  kinds: ["outcomeGrid", "outcomePayGrid", "outcomeShareGrid", ...PROSE],
  memberTribute: ["tributeGrid"],
  times: ["timesGrid", "plainProse"],
  crimes: ["waitGrid", "trialProse", ...PUNISHMENTS],
  verdicts: ["verdictGrid"],
  management: ["managementGrid"],
  figures: ["caughtProse", "plainProse", "feeProse", "trialProse", "bribeProse", "hasteProse", "crewProse", "ruffianProse", "chargeProse", "takeoverProse"],
});

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [HIJINKS_DOC_ID]: SOURCES });

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, Cells>} Grid */
/** @typedef {Record<string, unknown>} Raw */

const ROMAN = Object.freeze(["I", "II", "III", "IV", "V", "VI"]);
const DICE = /\d+d\d+(?:\s*\+\s*\d+)?/u;

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const number = (/** @type {unknown} */ value) => {
  if (typeof value === "number") return value;
  const found = /[\d,]+/u.exec(text(value))?.[0].replaceAll(",", "");
  return found ? Number(found) : null;
};
const dice = (/** @type {unknown} */ value) => (DICE.exec(text(value))?.[0] ?? "").replaceAll(/\s+/gu, "");
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Grid | undefined} */ (raw[id]) ?? {});
const cellsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => /** @type {Cells} */ (raw[id] ?? {});
/** The names a table's own cell lists, a comma between them. */
const listed = (/** @type {unknown} */ value) => text(value).toLowerCase().split(/[,;]/u).map((part) => part.trim()).filter(Boolean);
/** The names a sentence lists, parted as the page was read. */
const namesOf = (/** @type {unknown} */ value) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

/**
 * A 2d6 table's bands in the page's order, the first open below and the last open above.
 * @param {Raw} raw
 * @param {string} id
 */
const bandsOf = (raw, id) => rowsOf(raw, id).map((row, i, all) => {
  const [low = null, high = low] = text(row["label"]).match(/\d+/gu) ?? [];
  return { name: text(row["result"]), min: i === 0 ? null : number(low), max: i === all.length - 1 ? null : number(high) };
});

/**
 * One hijink's row.
 * @param {Raw} raw
 * @param {{id: string, skill: string, per: string}} kind
 * @param {number} at its place in the table of outcomes
 */
function kindRow(raw, { id, skill, per }, at) {
  const row = rowsOf(raw, "outcomeGrid")[at];
  if (!row) return [];
  const outcome = text(row["outcome"]);
  const own = Object.fromEntries([id, `${id}Skills`, `${id}Charges`, `${id}Charge`].flatMap((key) => Object.entries(cellsOf(raw, key))));
  const hasty = cellsOf(raw, `${id}Hasty`);
  const { first, times } = per === "none" ? {} : rowsOf(raw, "outcomePayGrid")[at] ?? {};
  const always = text(own["charge"]);
  return [{
    id,
    name: text(row["label"]).replace("*", ""),
    skill,
    outcome,
    planned: text(row["label"]).endsWith("*"),
    per,
    payDice: times ? dice(first) : "",
    payGp: number(times ?? first),
    payZeroGp: number(own["payZeroGp"]),
    payShare: number(rowsOf(raw, "outcomeShareGrid")[at]?.["share"]) ?? 100,
    hasty: hasty["chance"] !== undefined || own["hastyGp"] !== undefined || own["hastyDice"] !== undefined,
    hastyDice: text(own["hastyDice"]),
    hastyGp: number(own["hastyGp"]),
    hastyChance: number(hasty["chance"]),
    againstAc: number(own["againstAc"]),
    victimPenalty: number(own["victimPenalty"]),
    aids: text(own["aids"]),
    aidBonus: number(own["aidBonus"]),
    particular: number(own["particular"]),
    extraPenalty: number(own["extraPenalty"]),
    charge1: text(own["charge1"]) || always,
    charge2: text(own["charge2"]) || always,
    charge3: text(own["charge3"]) || always,
  }];
}

/**
 * What a crime waits for, weighs and costs, a row for each crime any of the page's lists names.
 * @param {Raw} raw
 */
function crimeRows(raw) {
  /** @type {Record<string, string | number | null>[]} */
  const crimes = [];
  const of = (/** @type {string} */ name) => {
    const known = crimes.find((row) => sameCrime(String(row["name"]), name));
    if (known) return known;
    const row = { id: name.replaceAll(" ", "-"), name: name.charAt(0).toUpperCase() + name.slice(1), waitDice: "", waitUnit: "days", severity: null, punitive: "", punitiveGp: null, standard: "", standardGp: null, lesser: "", lesserGp: null };
    crimes.push(row);
    return row;
  };
  for (const row of rowsOf(raw, "waitGrid")) {
    for (const name of listed(row["label"])) Object.assign(of(name), { waitDice: dice(row["time"]), waitUnit: `${text(row["unit"]) || "day"}s` });
  }
  for (const id of PUNISHMENTS) {
    const lines = rowsOf(raw, id);
    const joined = (/** @type {string} */ key) => lines.flatMap((line) => [text(line[key]), text(line[`${key}Fine`])]).filter(Boolean).join(" ");
    /** @type {Record<string, string | number | null>} */
    const cells = {};
    for (const key of ["punitive", "standard", "lesser"]) Object.assign(cells, { [key]: joined(key), [`${key}Gp`]: lines.map((line) => number(line[`${key}Fine`])).find((gp) => gp !== null) ?? null });
    for (const name of listed(lines.map((line) => text(line["label"])).join(" "))) Object.assign(of(name), cells);
  }
  const trial = cellsOf(raw, "trialProse");
  for (const n of SEVERITIES) for (const name of namesOf(trial[`crimes${n}`])) Object.assign(of(name), { severity: number(trial[`weight${n}`]) });
  return crimes;
}

/**
 * The times by the level each row opens at.
 * @param {Raw} raw
 */
function timeRows(raw) {
  const hasty = cellsOf(raw, "plainProse");
  return rowsOf(raw, "timesGrid").map((row, i) => ({ level: number(row["label"]) ?? 0, plan: dice(row["plan"]), perform: dice(row["ongoing"]), layLow: dice(row["low"]), hasty: dice(hasty[["hastyLow", "hastyMid", "hastyHigh"][i] ?? ""]) }));
}

/** The figures that stand alone, by the staging record each is read from. */
const FIGURES = Object.freeze({
  plainProse: ["caughtBy", "caughtLow"],
  caughtProse: ["hotBy", "hotLow"],
  feeProse: ["feeZeroGp"],
  trialProse: ["lawyer1Gp", "lawyer2Gp", "lawyer3Gp", "branded", "maimed", "proscribed"],
  hasteProse: ["dayPenalty"],
  crewProse: ["crewPenalty"],
  ruffianProse: ["ruffianLevel1", "ruffianBonus1", "ruffianLevel2", "ruffianBonus2"],
  chargeProse: ["chargeLow", "chargeMid"],
  bribeProse: ["dayGp", "weekGp", "monthGp", "yearGp", "briberCaughtLow", "briberDay", "briberWeek", "briberMonth", "bribeWeek", "bribeMonth", "bribeYear"],
  takeoverProse: ["levelEach"],
});

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleHijinks(raw = {}) {
  const trial = cellsOf(raw, "trialProse");
  /** @type {Record<string, object[]>} */
  const rows = {
    hideouts: rowsOf(raw, "hideoutGrid").map((row) => ({ marketClass: ROMAN.indexOf(text(row["label"]).split(" ").at(-1) ?? "") + 1, members: number(row["members"]), valueGp: number(row["valueGp"]), level: number(row["level"]) })),
    kinds: KINDS.flatMap((kind, i) => kindRow(raw, kind, i)),
    memberTribute: rowsOf(raw, "tributeGrid").map((row) => ({ level: number(row["label"]), gp: number(row["gp"]) })),
    times: timeRows(raw),
    crimes: crimeRows(raw),
    verdicts: bandsOf(raw, "verdictGrid").map((band, i) => ({ ...band, punishment: ["punitive", "standard", "lesser", "none", "damages"][i] ?? "none" })),
    management: bandsOf(raw, "managementGrid"),
  };
  const single = Object.fromEntries(Object.entries(FIGURES).flatMap(([id, keys]) => keys.map((key) => [key, number(cellsOf(raw, id)[key])])));
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  return Object.values(single).some((n) => n !== null) ? { ...tables, figures: { ...single, evidenceFor: dice(trial["evidenceFor"]), evidenceAgainst: dice(trial["evidenceAgainst"]), chargeDie: dice(cellsOf(raw, "chargeProse")["chargeDie"]) } } : tables;
}
