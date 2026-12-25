// @ts-check
/* global game, ChatMessage, Roll, Hooks */
/**
 * Forays settled by one roll (JJ 275-286), kept on the place they are made into:
 * who goes, what the roll stands on, what it does to the company and what is
 * brought home. Every figure thrown lands in a field of the place's Forays tab.
 * The arithmetic is `foray-logic.mjs`.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { classLevel } from "../lib/actor-read.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { openCoreWindow } from "../lib/core-windows.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import * as services from "../lib/services.mjs";
import { optTable } from "../lib/tables.mjs";
import { rollThrow } from "../lib/throws.mjs";
import { docOf, elementOf, makeLoc } from "../lib/util.mjs";
import { averageMonthDays, dayOfWorldTime, daysPerWeek } from "../lib/world-time.mjs";
import { LOST, dangerOf, facedToday, fallen, figure, homeWith, mostParts, outcomeAt, recovers, restocked, thinned, totalOf, wonBy, workForay, woundsFor } from "./foray-logic.mjs";
import { applyFoes } from "./foes.mjs";
import { getFormations, getMemberActor, realMembers } from "./formation-model.mjs";
import { formationSets } from "./rules.mjs";

/** @typedef {import("./foray-logic.mjs").Foray} Foray */
/** @typedef {import("./foray-logic.mjs").Tables} Tables */
/** @typedef {import("./foray-logic.mjs").Member} Member */
/** @typedef {import("./foray-logic.mjs").Unit} Unit */
/** @typedef {import("./foray-logic.mjs").Outcome} Outcome */
/** @typedef {import("./foray-logic.mjs").Part} Part */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */
/** @typedef {Actor.Stored & {system: {forays: Foray[]}}} Place */
/** @typedef {{strength?: number | null, steps?: number | null, modifier?: number | null, attempt?: number | null, outcome?: string, wounds?: number | null, share?: number | null}} Said What a hand said of one foray; the rest is worked out or thrown. */

export const FORAY_PREFIX = "ACKS-FORMATION.foray";
const loc = makeLoc(FORAY_PREFIX);

/** The tables a foray reads, loaded as a press begins. */
export const foraySet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["forays"]);

const DOC = "forays";
const PERCENT = 100;
const D20 = 20;

/** The most days a dungeon is restocked for in one press. */
const MOST_DAYS = 366;

/** Where a company may set out from, and the figure that stretches its way. */
export const STARTS = Object.freeze({ civilized: "civilizedTimes", borderlands: "borderlandsTimes", outlands: "outlandsTimes" });

/**
 * The imported tables, empty where none are read.
 * @returns {Tables}
 */
export function tablesNow() {
  const rows = (/** @type {string} */ id) => /** @type {{rows?: unknown[]} | null} */ (optTable(DOC, id))?.rows ?? [];
  return /** @type {Tables} */ (/** @type {unknown} */ ({
    ...Object.fromEntries(["steps", "strengths", "sizes", "attempts", "outcomes", "levels", "quotients"].map((id) => [id, rows(id)])),
    figures: optTable(DOC, "figures") ?? {},
  }));
}

/** The day it is now. */
const today = () => /** @type {number} */ (dayOfWorldTime(game.time.worldTime));

/* ------------------------- who goes ------------------------- */

/** The world's parties, by name. */
export const partiesNow = () => Object.values(/** @type {Record<string, {id: string, name: string}>} */ (getFormations()));

/**
 * The characters of a row's party, and whether each goes.
 * @param {Foray} row
 * @returns {(Member & {going: boolean})[]}
 */
export function companyOf({ partyId, out, rear }) {
  const party = partiesNow().find(({ id }) => id === partyId);
  if (!party) return [];
  return realMembers(party).flatMap((/** @type {object} */ member) => {
    const actor = /** @type {Actor.Stored | null} */ (getMemberActor(member));
    if (actor?.type !== "character") return [];
    return [{ uuid: actor.uuid, name: actor.name, level: classLevel(actor), rear: rear.includes(actor.uuid), going: !out.includes(actor.uuid) }];
  });
}

/**
 * What a row would be rolled on, as it stands.
 * @param {Place} place
 * @param {Foray} row
 * @param {{scouting?: boolean, edits?: Partial<Foray["edits"]>}} [how]
 */
export function forayNow(place, row, how = {}) {
  const day = today();
  const members = companyOf(row).filter(({ going }) => going);
  const faced = facedToday(place.system.forays, row, (at) => dayOfWorldTime(at) === day);
  return { members, ...workForay(tablesNow(), row, { members, today: faced, ...how }) };
}

/** @param {Part[]} parts */
export const partsText = (parts) => parts.map(({ key, value }) => `${loc(`part.${key}`)} ${signed(value)}`).join(", ");

/* ------------------------- the record ------------------------- */

/**
 * The place's rows as plain data, to be written back changed.
 * @param {Place} place
 */
export const plainRows = (place) => /** @type {{forays: Foray[]}} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (place.system)).toObject())).forays;

/**
 * Write the place's rows, each write in its turn, so it changes what the one before it left.
 * @param {Place} place
 * @param {(rows: Foray[]) => Partial<Foray>[]} change a new row states only what is not blank
 */
export const writeRows = (place, change) => inTurn(place, async () => {
  await place.update(/** @type {never} */ ({ "system.forays": change(plainRows(place)) }));
});

/**
 * Write fields of one row; a row no longer listed writes nothing.
 * @param {Place} place
 * @param {string} id
 * @param {Partial<Foray> | ((row: Foray) => Partial<Foray>)} change what is worked out of the row itself is a function of it
 */
export const writeForay = (place, id, change) => writeRows(place, (rows) => rows.map((row) => (row.id === id ? { ...row, ...(typeof change === "function" ? change(row) : change) } : row)));

/**
 * A card only the Judges read, spoken by the place.
 * @param {Place} place
 * @param {{title: string, note?: string, rows: RollCardRow[], hurt?: RollCardRow[], lines?: string[]}} card
 * @param {Rolled[]} rolls
 */
async function postCard(place, { title, note = "", rows, hurt = [], lines = [] }, rolls) {
  const sections = [{ rows }, ...(hurt.length > 0 ? [{ title: loc("card.hurt"), rows: hurt }] : [])];
  const content = renderRollCard({ title, subtitle: place.name, note, sections, lines: lines.filter(Boolean) });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
}

/**
 * @param {string} formula
 * @param {Rolled[]} rolls
 */
async function throwDice(formula, rolls) {
  const roll = await new Roll(formula).evaluate();
  rolls.push(roll);
  return roll.total;
}

/**
 * The row's own words, or what kind of row it is.
 * @param {Foray} row
 */
export const titleOf = (row) => row.name || loc(`kind.${row.kind}`);

/* ------------------------- the foray ------------------------- */

/** @typedef {Member | (Unit & {unit: true})} Fighter */

/**
 * What the fight does to the units that were brought: the wounded lose their share, the rest save or wear down.
 * @param {Foray} row
 * @param {Unit[]} led
 * @param {Fighter[]} hurt
 * @param {Outcome} outcome
 * @param {Rolled[]} rolls
 * @returns {Promise<{units: Unit[], rows: RollCardRow[]}>}
 */
async function wearUnits(row, led, hurt, outcome, rolls) {
  const { figures } = tablesNow();
  const after = loc(recovers(outcome.id) ? "card.recovers" : "card.slain", { share: String(figure(figures, "unitRecovers")) });
  /** @type {RollCardRow[]} */
  const rows = [];
  /** @type {Unit[]} */
  const units = [];
  for (const unit of row.units) {
    const wounded = hurt.some((one) => "unit" in one && one.id === unit.id);
    if (led.every(({ id }) => id !== unit.id)) units.push(unit);
    else if (wounded) {
      units.push(thinned(unit, figure(figures, "unitLoss")));
      rows.push({ name: unit.name || loc("unit"), detail: after, total: "—", outcome: loc("card.unitWounded", { share: String(figure(figures, "unitLoss")) }), emphasis: "failure" });
    } else if (unit.save === null) {
      units.push(unit);
      rows.push({ name: unit.name || loc("unit"), detail: loc("card.saveByHand"), total: "—", outcome: loc("card.saveOwed"), emphasis: "neutral" });
    } else {
      const total = await throwDice(`1d${D20}`, rolls);
      const held = total >= unit.save;
      units.push(held ? unit : thinned(unit, figure(figures, "attrition")));
      rows.push({ name: unit.name || loc("unit"), detail: held ? "" : after, total, target: unit.save, outcome: held ? loc("card.saved") : loc("card.unitWounded", { share: String(figure(figures, "attrition")) }), emphasis: held ? "success" : "failure" });
    }
  }
  return { units, rows };
}

/**
 * How many of the company are wounded, by the hand's word or the outcome's die.
 * @param {Foray} row
 * @param {Outcome} outcome
 * @param {{participants: number, said: Said, rolls: Rolled[]}} how
 */
async function countHurt(row, outcome, { participants, said, rolls }) {
  if (typeof said.wounds === "number") return Math.min(participants, Math.max(0, said.wounds));
  if (outcome.id === LOST) return participants;
  const thrown = outcome.wounds && Roll.validate(outcome.wounds) ? await throwDice(outcome.wounds, rolls) : 0;
  return woundsFor(row.kind, thrown, participants, tablesNow().figures);
}

/**
 * The figures a roll is to stand on: the row's, with what was said this once laid over them.
 * @param {Foray} row
 * @param {Said} said
 * @returns {Foray}
 */
const asSaid = ({ edits, ...row }, said) => ({
  ...row,
  ...(said.attempt === undefined ? {} : { attempt: said.attempt }),
  edits: { strength: said.strength ?? edits.strength, steps: said.steps ?? edits.steps, modifier: said.modifier ?? edits.modifier },
});

/**
 * What the row keeps of a foray that was fought.
 * @param {Foray} row
 * @param {ReturnType<typeof wonBy>} won
 * @param {number} count
 * @returns {Partial<Foray>}
 */
function afterFight(row, won, count) {
  const again = sameDay(row.lastAt);
  return {
    attempt: null,
    left: Math.max(0, (row.left ?? 0) - won.cleared), bare: Math.max(0, row.bare - won.bare),
    cleared: row.cleared + won.cleared, xp: row.xp + won.xp, gp: row.gp + won.gp,
    todayTried: (again ? row.todayTried : 0) + count, todayForays: (again ? row.todayForays : 0) + 1, lastAt: game.time.worldTime,
  };
}

/**
 * How a verdict is colored: the whole prize, nothing left alive, or between.
 * @param {Outcome} outcome
 * @returns {"success" | "failure" | "neutral"}
 */
function toneOf({ id, share }) {
  if (id === LOST) return "failure";
  return share !== null && share >= PERCENT ? "success" : "neutral";
}

/**
 * The lines under a foray's card: what was won or learned, and what the Judge still sees to.
 * @param {Foray} row
 * @param {ReturnType<typeof forayNow> & {level: number}} now
 * @param {ReturnType<typeof wonBy> | null} won null for a company that only scouted
 * @param {boolean} lost
 */
function linesOf(row, now, won, lost) {
  const { figures } = tablesNow();
  const wild = row.kind === "wilderness";
  const most = figure(figures, "partyMost");
  return [
    won ? loc("card.won", { cleared: String(won.cleared), xp: String(won.xp), gp: gpText(won.gp) }) : loc("card.learns", { level: String(now.level), left: String(row.left ?? 0) }),
    !wild && most > 0 && now.members.length > most ? loc("card.tooMany", { most: String(most) }) : "",
    now.units.length > 0 && !lost && now.strength ? loc("card.troopXp", { xp: String(Math.round((figure(figures, "troopXp") * now.level) / now.strength)) }) : "",
    loc(wild ? "card.citeWild" : "card.cite"),
  ];
}

/**
 * Send the company in, or have it scout: one roll, the wounded, what is won and the row as it stands after.
 * @param {Place} place
 * @param {Foray} row
 * @param {Said} [said]
 * @param {{scouting?: boolean}} [how]
 */
export async function goForay(place, row, said = {}, { scouting = false } = {}) {
  const tables = tablesNow();
  const foray = asSaid(row, said);
  const now = forayNow(place, foray, { scouting });
  const { level, modifier, count } = now;
  const formula = String(tables.figures["dice"] ?? "");
  if (modifier === null || level === null || count < 1 || !Roll.validate(formula)) return false;
  const thrown = await rollThrow({ formula, parts: [], asked: { value: modifier, label: loc("part.modifier") } });
  const rolls = [thrown.roll];
  const outcome = tables.outcomes.find(({ id }) => id === said.outcome) ?? outcomeAt(tables.outcomes, thrown.total);
  if (!outcome) return false;
  /** @type {Fighter[]} */
  const company = [...now.members, ...now.units.map((unit) => ({ ...unit, unit: /** @type {const} */ (true) }))];
  const hurt = fallen(company, await countHurt(foray, outcome, { participants: company.length, said, rolls }), () => CONFIG.Dice.randomUniform());
  const worn = await wearUnits(foray, now.units, hurt, outcome, rolls);
  const people = hurt.flatMap((one) => ("unit" in one ? [] : [one]));
  const won = scouting ? null : wonBy(tables, foray, { level, count, outcome, share: said.share ?? null });
  await writeForay(place, row.id, { units: worn.units, out: [...new Set([...row.out, ...people.map(({ uuid }) => uuid)])], ...(won ? afterFight(row, won, count) : {}) });
  const lost = outcome.id === LOST;
  await postCard(place, {
    title: loc(scouting ? "card.scoutTitle" : "card.title"),
    note: loc(row.kind === "wilderness" ? "card.noteWild" : "card.note", { count: String(count), level: String(level), strength: String(now.strength) }),
    rows: [{ name: partiesNow().find(({ id }) => id === row.partyId)?.name ?? titleOf(row), detail: basisText(now), trace: traceLine(thrown.roll), total: thrown.total, outcome: outcome.name, emphasis: toneOf(outcome) }],
    hurt: [...people.map((one) => hurtRow(one, lost)), ...worn.rows],
    lines: linesOf(row, { ...now, level }, won, lost),
  }, rolls);
  return true;
}

/**
 * Whether a time falls on the day it is now.
 * @param {number | null} at
 */
const sameDay = (at) => at !== null && dayOfWorldTime(at) === today();

/**
 * One of the wounded, with the way to the table their wound is thrown on.
 * @param {Member} member
 * @param {boolean} lost
 * @returns {RollCardRow}
 */
const hurtRow = ({ name, level, uuid }, lost) => ({
  name, detail: loc("card.level", { level: String(level) }), total: "—", outcome: loc(lost ? "card.dead" : "card.mortal"), emphasis: "failure",
  ...(lost ? {} : { actions: [{ action: "acks-extras-foray-wound", label: loc("card.wound"), icon: "fa-solid fa-heart-crack", data: { uuid }, tooltip: loc("card.woundTip") }] }),
});

/**
 * What a roll's modifier is made of, in words.
 * @param {ReturnType<typeof forayNow>} now
 */
export function basisText({ base, difficulty, moved, parts, shift, modifier }) {
  if (!base || !difficulty) return loc("basisNone");
  const steps = shift === 0 ? "" : loc(shift === totalOf(moved) ? "steps" : "stepsTyped", { steps: signed(shift), parts: partsText(moved), name: difficulty.name });
  const typed = modifier === totalOf(parts) ? "" : loc("typed", { modifier: signed(modifier ?? 0) });
  return [`${base.name}.`, steps, loc("rolls", { parts: partsText(parts) }), typed].filter(Boolean).join(" ");
}

/* ------------------------- the place ------------------------- */

/**
 * The entry of a random table a d100 falls on.
 * @template {{rollMin: number | null, rollMax: number | null}} T
 * @param {readonly T[]} rows
 * @param {Rolled[]} rolls
 */
async function drawFrom(rows, rolls) {
  if (rows.every(({ rollMin }) => rollMin === null)) return null;
  const total = await throwDice(`1d${PERCENT}`, rolls);
  return rows.find(({ rollMin, rollMax }) => rollMin !== null && total >= rollMin && total <= (rollMax ?? rollMin)) ?? null;
}

/**
 * The days to a dungeon of a size, null where nobody said from where.
 * @param {string} from
 * @param {Tables["sizes"][number]} size
 * @param {Tables["figures"]} figures
 * @param {Rolled[]} rolls
 */
async function travelTo(from, { travel, unit }, figures, rolls) {
  const times = figure(figures, /** @type {Record<string, string>} */ (STARTS)[from] ?? "");
  if (times <= 0 || !Roll.validate(travel)) return null;
  const units = /** @type {Record<string, number>} */ ({ days: 1, weeks: daysPerWeek(), months: averageMonthDays() });
  return Math.round((await throwDice(travel, rolls)) * (units[unit] ?? 1) * times);
}

/**
 * Roll what a dungeon's row leaves blank: its size, its level, its encounters and the way there.
 * @param {Place} place
 * @param {Foray} row
 */
export async function rollDungeon(place, row) {
  const { sizes, levels, figures } = tablesNow();
  /** @type {Rolled[]} */
  const rolls = [];
  const size = sizes.find(({ id }) => id === row.size) ?? (await drawFrom(sizes, rolls));
  const level = row.level ?? (await drawFrom(levels, rolls))?.level ?? null;
  const total = row.total ?? (size && Roll.validate(size.encounters) ? await throwDice(size.encounters, rolls) : null);
  const travel = row.travel ?? (size ? await travelTo(row.from, size, figures, rolls) : null);
  if (rolls.length === 0) return false;
  await writeForay(place, row.id, { size: size?.id ?? "", level, total, left: row.left ?? total, travel });
  await postCard(place, {
    title: loc("card.rollTitle"),
    rows: [
      { name: loc("field.size"), total: size?.name ?? "—" },
      { name: loc("field.level"), total: level ?? "—" },
      { name: loc("field.total"), total: total ?? "—" },
      ...(travel === null ? [] : [{ name: loc("field.travel"), total: travel }]),
    ],
    lines: [loc("card.rollCite")],
  }, rolls);
  return true;
}

/**
 * Whole days since anyone went in, none where nobody has.
 * @param {Foray} row
 */
export const daysSince = ({ lastAt }) => (lastAt === null ? 0 : Math.min(MOST_DAYS, Math.max(0, today() - (dayOfWorldTime(lastAt) ?? 0))));

/**
 * Let monsters come back to a dungeon, a throw for each day.
 * @param {Place} place
 * @param {Foray} row
 * @param {number} [days]
 */
export async function restock(place, row, days = daysSince(row)) {
  const size = tablesNow().sizes.find(({ id }) => id === row.size);
  if (!size || days < 1 || !Roll.validate(size.restock)) return false;
  /** @type {Rolled[]} */
  const rolls = [];
  /** @type {number[]} */
  const thrown = [];
  for (let day = 0; day < Math.min(days, MOST_DAYS); day += 1) thrown.push(await throwDice(size.restock, rolls));
  const { left, bare, came } = restocked(row, thrown);
  await writeForay(place, row.id, { left, bare, lastAt: game.time.worldTime, todayTried: 0, todayForays: 0 });
  await postCard(place, {
    title: loc("card.restockTitle"),
    rows: [{ name: titleOf(row), detail: loc("card.restockDetail", { days: String(days), dice: size.restock, rolls: thrown.join(", ") }), total: came, outcome: loc("card.restockLeft", { left: String(left), total: String(row.total ?? 0) }), emphasis: "neutral" }],
    lines: [came > 0 ? loc("card.restockBare") : "", loc("card.restockCite")],
  }, rolls);
  return true;
}

/**
 * Whether monsters met in the wilds can be taken piecemeal, and in how many parts.
 * @param {Place} place
 * @param {Foray} row
 */
export async function splitForay(place, row) {
  const tables = tablesNow();
  const { challenge } = dangerOf(tables, row);
  const most = mostParts(challenge, tables.figures);
  const chance = figure(tables.figures, "splitChance");
  const formula = String(tables.figures["splitDice"] ?? "");
  if (most < 2 || !Roll.validate(formula)) return false;
  /** @type {Rolled[]} */
  const rolls = [];
  const total = await throwDice(`1d${PERCENT}`, rolls);
  const parts = total <= chance ? Math.min(most, await throwDice(formula, rolls)) : 1;
  await writeForay(place, row.id, { split: parts });
  await postCard(place, {
    title: loc("card.splitTitle"),
    rows: [{ name: titleOf(row), detail: loc("card.splitDetail", { challenge: signed(challenge ?? 0), most: String(most) }), total, target: chance, targetSuffix: "-", outcome: loc(parts > 1 ? "card.splitInto" : "card.splitNone", { parts: String(parts) }), emphasis: "neutral" }],
    lines: [loc("card.splitCite")],
  }, rolls);
  return true;
}

/**
 * Close a row: its experience joins what the party has overcome, and its treasure is staged in a pot.
 * @param {Place} place
 * @param {Foray} row
 */
export async function takeHome(place, row) {
  if (row.done) return false;
  const home = homeWith(tablesNow(), row);
  await writeForay(place, row.id, { done: true });
  if (row.partyId && home.xp > 0) await applyFoes(row.partyId, { op: "add", foes: [{ name: `${place.name}: ${titleOf(row)}`, met: 1, down: 1, uuid: place.uuid, facts: { stated: home.xp } }] });
  const finds = /** @type {{stage?: (found: {name: string, gp: number, letter: string, times: number}) => Promise<unknown>} | null} */ (services.get("treasure-finds"));
  const staged = home.kept > 0 || home.rolls > 0 ? Boolean(await finds?.stage?.({ name: `${place.name}: ${titleOf(row)}`, gp: home.kept, letter: home.letter, times: home.rolls })) : false;
  await postCard(place, {
    title: loc("card.homeTitle"),
    note: loc(home.whole ? "card.homeWhole" : "card.homePart"),
    rows: [
      { name: loc("card.homeXp"), detail: row.hired ? loc("card.homeHired", { xp: String(row.xp) }) : "", total: home.xp },
      { name: loc("card.homeGp"), detail: home.sent > 0 ? loc("card.homeSent", { gp: gpText(home.sent) }) : "", total: gpText(home.kept) },
      ...(home.rolls > 0 ? [{ name: loc("card.homeMagic"), detail: loc("card.homeMagicEach", { gp: gpText(home.magicGp ?? 0) }), total: `${home.rolls} × ${home.letter}` }] : []),
    ],
    lines: [row.partyId && home.xp > 0 ? loc("card.homeNext") : "", staged ? loc("card.homePot") : "", loc("card.homeCite")],
  }, []);
  return true;
}

/** Bind Mortal Wounds on a foray's card; the card is the Judges' own. Called once. */
export function installForayActions() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    const root = elementOf(html);
    if (!root || !game.user.isGM) return;
    bindCardButtons(root, {
      '[data-action="acks-extras-foray-wound"]': (button) => {
        const actor = /** @type {Actor | null} */ (/** @type {unknown} */ (docOf(button.dataset["uuid"] ?? "")));
        return actor ? openCoreWindow("mortalWounds", actor) : null;
      },
    }, { failed: `${MODULE_ID}: Mortal Wounds could not be opened` });
  });
}
