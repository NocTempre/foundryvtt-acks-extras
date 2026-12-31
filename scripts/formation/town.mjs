// @ts-check
/* global ChatMessage, Roll */
/**
 * A settlement constructed from its families and its market class (JJ 213-221)
 * and kept on the place: how large it is, who of note lives there, and what it
 * holds. Every figure lands in a field of the place's Buildings tab; the
 * reckoning is `town-logic.mjs`.
 */
import { henchmanWageImported } from "../henchmen/rules/wages.mjs";
import { henchmanWage } from "../lib/henchman-wage.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { currentCalendar, ofMonthOf } from "../lib/world-time.mjs";
import { formationSets } from "./rules.mjs";
import { TOWN_CLASSES, TOWN_FIGURES, figuresOf, rosterOf, sizeOf, totalsOf, wagesOf } from "./town-logic.mjs";

/** @typedef {import("./town-logic.mjs").RosterRow} RosterRow */
/** @typedef {import("./town-logic.mjs").TownClass} TownClass */
/** @typedef {import("./town-logic.mjs").TownFigures} TownFigures */
/** @typedef {import("./town-logic.mjs").TownShape} TownShape */
/** @typedef {import("./town-logic.mjs").TownTables} TownTables */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */
/** @typedef {{families: number | null, marketClass: number | null, shape: TownShape}} TownPlan What a settlement is worked out from; a blank is the place's own market. */
/** @typedef {TownPlan & {roster: RosterRow[], figures: TownFigures}} Town */
/** @typedef {Actor.Stored & {system: {town: Town, marketClass: number | null, market: {urbanFamilies: number | null} | null}}} TownPlace */

export const TOWN_PREFIX = "ACKS-FORMATION.town";
const loc = makeLoc(TOWN_PREFIX);

/** The tables a settlement is worked out from, loaded as a press begins. */
export const townSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["towns"]);

/** @returns {TownTables} */
export function townTables() {
  const rows = (/** @type {string} */ id) => /** @type {{rows?: unknown[]} | null} */ (optTable("towns", id))?.rows ?? [];
  return /** @type {TownTables} */ (/** @type {unknown} */ ({ rosters: rows("rosters"), sizes: rows("sizes"), markets: rows("markets"), figures: optTable("towns", "figures") ?? {} }));
}

/** Whether the pages a settlement is worked out from are read. */
export const canConstruct = () => townTables().rosters.length > 0;

/**
 * What the settlement is worked out from: what its plan says, else its own market.
 * @param {TownPlace} place
 * @param {TownPlan} said
 */
export const basisOf = ({ system }, said) => ({ families: said.families ?? system.market?.urbanFamilies ?? null, marketClass: said.marketClass ?? system.marketClass });

/** @param {TownPlace} place */
const plainTown = (place) => /** @type {{town: Town}} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (place.system)).toObject())).town;

/**
 * Write the place's settlement, each write in its turn, so it changes what the one before it left.
 * @param {TownPlace} place
 * @param {(town: Town) => Partial<Town>} change
 */
export const writeTown = (place, change) => inTurn(place, async () => {
  await place.update(/** @type {never} */ ({ "system.town": change(plainTown(place)) }));
});

/**
 * Throw one die of a hundred for each chance of a lone character, and count who is there.
 * @param {ReturnType<typeof rosterOf>} likely
 * @param {Rolled[]} dice
 * @returns {Promise<RosterRow[]>} the levels anyone is of
 */
async function settleRoster(likely, dice) {
  const chances = likely.flatMap(({ cells }) => cells.filter(({ chance }) => chance > 0));
  /** @type {number[]} */
  let faces = [];
  if (chances.length > 0) {
    const roll = await new Roll(`${chances.length}d100`).evaluate();
    dice.push(roll);
    faces = roll.dice.flatMap((die) => die.results.map(({ result }) => result));
  }
  const here = new Set(chances.filter(({ chance }, i) => (faces[i] ?? Number.POSITIVE_INFINITY) <= chance));
  const rows = likely.map(({ level, cells }) => /** @type {RosterRow} */ ({ level, ...Object.fromEntries(cells.map((cell) => [cell.key, cell.count + (here.has(cell) ? 1 : 0)])) }));
  return rows.filter((row) => TOWN_CLASSES.some((key) => row[key] > 0));
}

/**
 * The coin a temple keeps, thrown in weeks of its members' wages (JJ 220).
 * @param {number | null} wages a month's
 * @param {unknown} weeks the dice the page prints
 * @param {Rolled[]} dice
 */
async function templeCoin(wages, weeks, dice) {
  const week = wages === null ? null : ofMonthOf(wages, "week", currentCalendar());
  if (week === null || typeof weeks !== "string" || !weeks) return null;
  const roll = await new Roll(weeks).evaluate();
  dice.push(roll);
  return week * roll.total;
}

/**
 * The card of a settlement worked out.
 * @param {TownPlace} place
 * @param {{basis: {families: number, marketClass: number}, town: Town, dice: Rolled[]}} done
 */
async function postTown(place, { basis, town, dice }) {
  const size = sizeOf(townTables().sizes, basis.families);
  const levels = town.roster.map(({ level }) => level);
  const people = totalsOf(town.roster).filter(({ total }) => total > 0).map(({ key, total }) => ({
    name: loc(`class.${key}`),
    detail: loc("card.highest", { level: String(Math.max(...town.roster.filter((row) => row[key] > 0).map(({ level }) => level))) }),
    total: gpText(total),
  }));
  const holds = TOWN_FIGURES.filter((key) => town.figures[key] !== null).map((key) => ({ name: loc(`figure.${key}`), total: gpText(town.figures[key] ?? 0) }));
  const content = renderRollCard({
    title: loc("card.title"),
    subtitle: place.name,
    note: [size?.name, loc("card.basis", { families: gpText(basis.families), n: String(basis.marketClass) }), size?.[town.shape]].filter(Boolean).join(". "),
    sections: [{ rows: people }, { rows: holds }].filter(({ rows }) => rows.length > 0),
    lines: [levels.length > 0 ? loc("card.levels", { n: String(Math.max(...levels)) }) : loc("card.nobody"), loc("card.cite")],
  });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls: dice }));
}

/**
 * Work out a settlement: fill what its record leaves blank, or all of it anew.
 * @param {TownPlace} place
 * @param {TownPlan & {anew?: boolean}} said
 * @returns {Promise<"" | "blank" | "noFamilies">} what stood in the way
 */
export async function constructTown(place, { anew = false, ...said }) {
  const tables = townTables();
  if (tables.rosters.length === 0) return "blank";
  const { families, marketClass } = basisOf(place, said);
  if (families === null || marketClass === null) return "noFamilies";
  const basis = { families, marketClass };
  /** @type {Rolled[]} */
  const dice = [];
  const held = plainTown(place);
  const roster = anew || held.roster.length === 0 ? await settleRoster(rosterOf(tables, basis), dice) : held.roster;
  const wages = (/** @type {TownClass} */ key) => (henchmanWageImported() ? wagesOf(roster, key, henchmanWage) : null);
  const templeWages = wages("crusader");
  const throwsCoin = anew || held.figures.templeTreasury === null;
  const treasury = throwsCoin ? await templeCoin(templeWages, tables.figures["treasuryWeeks"], dice) : null;
  const worked = figuresOf(tables, { ...basis, templeWages, towerWages: wages("mage"), treasury });
  const figures = /** @type {TownFigures} */ (Object.fromEntries(TOWN_FIGURES.map((key) => [key, anew ? worked[key] : held.figures[key] ?? worked[key]])));
  /** @type {Town} */
  const town = { ...held, shape: said.shape, roster, figures };
  await writeTown(place, () => ({ shape: said.shape, roster, figures }));
  await postTown(place, { basis, town, dice });
  return "";
}
