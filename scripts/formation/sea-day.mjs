// @ts-check
/* global Roll, game */
/**
 * A day at sea as End day sails it (RR pp. 318-321): the wind rolled for each
 * watch, the course kept or lost, a gale's hour, and the miles they leave. A
 * click sails it from the At sea tab as it stands and the Judges read one card;
 * a right click opens the board first. The vessel's own damage in a gale is
 * told on the card and applied by hand, and a course that is lost offers the
 * same lost episode a march does.
 */
import { getFormation, getPartyActor, patchFormation } from "./formation-model.mjs";
import { askNight, editableNightRows } from "./night-throws.mjs";
import { calamityButtons, storesRows } from "./sea-stores-card.mjs";
import { inWinter, seaFigure, voyageOf, voyageTravel } from "./sea.mjs";
import { LEVEL_SHARE } from "./provisions.mjs";
import { seaIn, seaSubmitted } from "./sea-record.mjs";
import { compassOptions, headingOptions, paceLine, strengthOptions, windFromName, windName } from "./sea-words.mjs";
import { journeyDayKey } from "./travel.mjs";
import { storedTravelOf } from "./travel-state.mjs";
import { signed } from "../lib/frame-model.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { bracketRow, optTable } from "../lib/tables.mjs";
import { askThrow, askThrowsUnder, asksBoard, editedThrow, isJudge, readEdits, savedChange } from "../lib/throw-dialog.mjs";
import { makeLoc, numOrNull, tenths } from "../lib/util.mjs";
import { castCourse, courseRow } from "../vehicles/sea-throws.mjs";
import { VOYAGES_DOC, windFor, windSpec } from "../vehicles/vehicle-speed.mjs";
import { ROUND_THE_CLOCK_HOURS } from "../vehicles/voyage.mjs";

const LANG_PREFIX = "ACKS-FORMATION.sea";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("./sea.mjs").Voyage} Voyage */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} CardRow */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdits} ThrowEdits */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowRow} ThrowRow */
/** @typedef {import("./sea-stores-card.mjs").Stores} Stores */
/** @typedef {{id: string, name: string}} Party */

/** @typedef {{wind?: string, from?: string, heading?: string, miles?: number, food?: string, water?: string}} SeaSaid What the board's fields put in place of the record's own, a field left alone absent. */

/** @typedef {{edits: ThrowEdits, sea: SeaSaid}} DayWord What a day is closed with: the edits of its throws, and the word on its sailing. */

/** The rows' keys on the day's board. */
const STRENGTH = "sea:strength";
const COURSE = "sea:course";

/** The id a saved change to the wind's strength is kept under on the party. */
const WIND_THROW = "sea-wind";

/** A cell with nothing rolled in it. */
const DASH = "—";

/**
 * What the wind's strength roll is thrown with: what the last wind leaves, and the winter's bonus.
 * @param {Party} formation
 * @returns {ThrowRow}
 */
function strengthRow(formation) {
  const { carry } = seaIn(voyageTravel(formation));
  const winter = inWinter(formation) ? numOrNull(seaFigure("windRolls", "winter")) ?? 0 : 0;
  const source = [carry === 0 ? "" : loc("after", { value: signed(carry) }), winter === 0 ? "" : loc("winter", { value: signed(winter) })].filter(Boolean).join(", ");
  return { key: STRENGTH, name: loc("row.strength"), source, modifier: carry + winter, target: null, holder: getPartyActor(formation), id: WIND_THROW };
}

/** @typedef {{wind: string, from: string, rows: CardRow[]}} Air The wind a watch sails in, and the rows that say how it came. */

/**
 * One line of the wind as it stands or as a hand set it, with nothing rolled.
 * @param {string} name
 * @param {string} outcome
 * @param {boolean} byHand
 * @returns {CardRow}
 */
const standingRow = (name, outcome, byHand) => ({ name, total: DASH, outcome, emphasis: "neutral", detail: loc(byHand ? "byHand" : "asSet") });

/**
 * The dice of one of the wind's rolls, null while they are not imported.
 * @param {string} key
 * @returns {Promise<{total: number, trace: string} | null>}
 */
async function windDice(key) {
  const dice = seaFigure("windRolls", key);
  if (typeof dice !== "string" || !dice) return null;
  const roll = await new Roll(dice).evaluate();
  return { total: roll.total, trace: traceLine(roll) };
}

/**
 * The wind's strength for a watch: a hand's word, a roll, or as it stands.
 * @param {Party} formation
 * @param {Voyage} voyage
 * @param {{said: SeaSaid, roll: boolean, edits: ThrowEdits}} by
 * @returns {Promise<{wind: string, row: CardRow}>}
 */
async function strengthOf(formation, voyage, { said, roll, edits }) {
  const name = loc("row.strength");
  if (said.wind) return { wind: said.wind, row: standingRow(name, windName(said.wind), true) };
  const cast = roll ? await windDice("strength") : null;
  if (!cast) return { wind: voyage.wind, row: standingRow(name, windName(voyage.wind), false) };
  const { source, modifier, holder } = strengthRow(formation);
  const thrown = editedThrow({ modifier, target: null }, edits[STRENGTH] ?? null, savedChange(holder, WIND_THROW));
  const total = cast.total + thrown.modifier;
  const wind = String(windFor(total));
  return { wind, row: { name, total, outcome: windName(wind), emphasis: "neutral", trace: cast.trace, changed: thrown.changed, ...(source ? { detail: source } : {}) } };
}

/**
 * Where the wind blows from for a watch: a hand's word, a roll, or as it stands.
 * @param {Voyage} voyage
 * @param {{said: SeaSaid, roll: boolean}} by
 * @returns {Promise<{from: string, row: CardRow}>}
 */
async function directionOf({ sea }, { said, roll }) {
  const name = loc("row.direction");
  if (said.from) return { from: said.from, row: standingRow(name, windFromName(said.from), true) };
  const cast = roll ? await windDice("direction") : null;
  if (!cast) return { from: sea.from, row: standingRow(name, windFromName(sea.from), false) };
  const bands = /** @type {{key: string}[]} */ (optTable(VOYAGES_DOC, "windDirection") ?? []);
  const band = bracketRow(bands, cast.total)?.["key"];
  const key = typeof band === "string" ? band : "";
  const from = key === "usual" ? sea.usual : key;
  return { from, row: { name, total: cast.total, outcome: windFromName(from), emphasis: "neutral", trace: cast.trace, ...(key === "usual" ? { detail: loc("usualWind") } : {}) } };
}

/**
 * What a wind puts on the next strength roll.
 * @param {string} wind
 * @returns {number}
 */
function nextDayOf(wind) {
  /** @type {unknown} */
  const row = windSpec(wind);
  return row !== null && typeof row === "object" ? numOrNull(Reflect.get(row, "nextDay")) ?? 0 : 0;
}

/**
 * The wind a watch sails in, written to the record with what it leaves the next roll.
 * @param {Party} formation
 * @param {Voyage} voyage
 * @param {{said: SeaSaid, roll: boolean, edits: ThrowEdits}} by
 * @returns {Promise<Air>}
 */
async function windOfWatch(formation, voyage, by) {
  const strength = await strengthOf(formation, voyage, by);
  const direction = await directionOf(voyage, by);
  const { wind } = strength;
  const { from } = direction;
  const carry = nextDayOf(wind);
  await patchFormation(formation.id, (/** @type {{travel: object}} */ record) => {
    const t = storedTravelOf(record);
    const rolledOn = journeyDayKey(t);
    record.travel = { ...t, ...seaSubmitted(t, { sea: { wind, from, carry, rolledOn } }) };
  });
  return { wind, from, rows: [strength.row, direction.row] };
}

/**
 * The hours a watch sails once a gale breaks at its hour, the hours before it
 * counted free: lowered sails end the day's sailing, and sail kept on stands
 * the rest of it out. Under oar the hours after are the captain's own throws.
 * @param {number} hours  the watch's hours
 * @param {number} breaks  the hour it breaks
 * @param {boolean} sailsOn
 * @returns {{sailed: number, exposed: number}}
 */
function galeHours(hours, breaks, sailsOn) {
  const free = Math.max(0, Math.min(hours, breaks - 1));
  return sailsOn ? { sailed: hours, exposed: hours - free } : { sailed: free, exposed: 0 };
}

/**
 * A gale's hour over a watch under way, with its row; null with no gale, or with its hour not imported.
 * @param {Voyage} voyage
 * @param {number} hours
 * @returns {Promise<{sailed: number, row: CardRow} | null>}
 */
async function galeOf({ wind, sea }, hours) {
  const dice = seaFigure("gale", "hour");
  if (wind !== "gale" || typeof dice !== "string") return null;
  const roll = await new Roll(dice).evaluate();
  const sailsOn = sea.way === "sail" && sea.gale === "sail";
  const { sailed, exposed } = galeHours(hours, roll.total, sailsOn);
  const damage = seaFigure("gale", "damage");
  let detail = loc("gale.lowered");
  if (sea.way === "oar") detail = loc("gale.oars");
  else if (sailsOn) detail = typeof damage === "string" ? loc("gale.sailedOn", { dice: damage, hours: exposed }) : loc("gale.sailedOnBlank");
  return { sailed, row: { name: loc("row.gale"), total: roll.total, trace: traceLine(roll), outcome: loc("gale.breaks", { hour: roll.total }), emphasis: "failure", note: detail } };
}

/**
 * The course-keeping throw's row, null where she lies still or no target is imported.
 * @param {Voyage} voyage
 * @param {ThrowEdits} edits
 * @returns {Promise<{lost: boolean, row: CardRow} | null>}
 */
async function courseOf({ ship, courseSky }, edits) {
  const cast = await castCourse(ship, { sky: courseSky, edit: edits[COURSE] ?? null });
  if (!cast) return null;
  const { total, target, success, source, trace, decided, changed } = cast;
  return {
    lost: !success,
    row: { name: loc("row.course"), detail: source, trace, changed, ...(decided ? { decided } : {}), total, target, outcome: loc(success ? "course.kept" : "course.lost"), emphasis: success ? "success" : "failure" },
  };
}

/** @typedef {{miles: number | null, lost: boolean, stopped: boolean, title: string, rows: CardRow[]}} Watch `miles` null where nothing prices them; `stopped` once a gale has ended the sailing. */

/**
 * Sail one watch.
 * @param {string} id  the formation's
 * @param {{night: boolean, said: SeaSaid, edits: ThrowEdits, roll: boolean}} by
 * @returns {Promise<Watch | null>}
 */
async function sailWatch(id, { night, said, edits, roll }) {
  /** @type {unknown} */
  const record = getFormation(id);
  const formation = /** @type {Party} */ (record);
  const before = voyageOf(formation, said);
  if (!before) return null;
  const air = await windOfWatch(formation, before, { said, roll, edits });
  const voyage = voyageOf(getFormation(id), { ...said, wind: air.wind, from: air.from });
  if (!voyage) return null;
  const pace = night ? voyage.nightPace : voyage.pace;
  const title = loc(night ? "byNightWatch" : "byDay");
  const rows = [...air.rows];
  if (pace.milesPerHour === 0 || pace.milesPerHour === null || pace.hours === null) {
    rows.push(milesRow(voyage, pace, pace.milesPerHour));
    return { miles: pace.milesPerHour, lost: false, stopped: false, title, rows };
  }
  const hours = night ? ROUND_THE_CLOCK_HOURS - pace.hours : pace.hours;
  const course = await courseOf(voyage, edits);
  const gale = await galeOf(voyage, hours);
  if (course) rows.push(course.row);
  if (gale) rows.push(gale.row);
  const sailed = gale?.sailed ?? hours;
  const miles = pace.milesPerHour * sailed;
  rows.push(milesRow(voyage, pace, miles));
  return { miles, lost: course?.lost ?? false, stopped: sailed < hours, title, rows };
}

/**
 * The miles of a watch with everything that made them.
 * @param {Voyage} voyage
 * @param {import("../vehicles/sea-pace.mjs").SeaPace} pace
 * @param {number | null} miles
 * @returns {CardRow}
 */
function milesRow({ sea }, pace, miles) {
  const made = miles === null ? DASH : tenths(miles);
  return { name: loc("row.miles"), total: made, outcome: loc(`way.${sea.way}`), emphasis: "neutral", ...(pace.steps.length > 0 ? { note: paceLine(pace) } : {}) };
}

/**
 * Sail the closing day: the day's watch, then the night's where she sails on and
 * nothing bars it by its figures. A wind already rolled for the day stands.
 * @param {Party} formation
 * @param {{said?: SeaSaid, edits?: ThrowEdits}} [by]
 * @returns {Promise<{miles: number | null, tell: (stores: Stores | null) => Promise<void>} | null>}
 *   the miles the day is logged with and the step that posts its card once everyone has eaten, null for a party not at sea
 */
export async function sailDay(formation, { said = {}, edits = {} } = {}) {
  const opened = voyageOf(formation);
  if (!opened) return null;
  const { auto, night } = opened.sea;
  const { id } = formation;
  const watches = [await sailWatch(id, { night: false, said, edits, roll: rollsWind(formation, opened.sea) })].filter((watch) => watch !== null);
  if (night === "sail" && watches.every(({ stopped, miles }) => !stopped && miles !== null) && opened.sea.way === "sail") {
    const second = await sailWatch(id, { night: true, said: said.heading ? { heading: said.heading } : {}, edits: {}, roll: auto });
    if (second) watches.push(second);
  }
  const made = watches.reduce((/** @type {number | null} */ sum, { miles }) => (sum === null || miles === null ? null : sum + miles), 0);
  const dragged = voyageTravel(formation).day.miles ?? 0;
  const miles = said.miles ?? (dragged > 0 ? dragged : made);
  const notes = dayNotes(watches, { typed: said.miles !== undefined, dragged: dragged > 0 });
  return { miles, tell: (stores) => postDay(formation, opened, { watches, miles, notes, stores }) };
}

/**
 * The lines under the day's rows: where the miles came from, and what is left to the Judge.
 * @param {Watch[]} watches
 * @param {{typed: boolean, dragged: boolean}} by
 * @returns {string[]}
 */
function dayNotes(watches, { typed, dragged }) {
  const lines = [];
  if (typed) lines.push(loc("milesTyped"));
  else if (dragged) lines.push(loc("milesDragged"));
  if (watches.some(({ lost }) => lost)) lines.push(loc("lostNote"));
  return lines;
}

/**
 * Whisper the day's card to the Judges.
 * @param {Party} formation
 * @param {Voyage} voyage  as the day opened
 * @param {{watches: Watch[], miles: number | null, notes: string[], stores: Stores | null}} day
 */
async function postDay(formation, { ship, dayKey }, { watches, miles, notes, stores }) {
  const lost = watches.some((watch) => watch.lost);
  const buttons = [
    ...(lost ? [{ action: "acks-extras-nav-begin", icon: "fa-solid fa-compass-drafting", label: game.i18n.localize("ACKS-FORMATION.nav.begin"), data: { formationId: formation.id } }] : []),
    ...calamityButtons(formation, stores),
  ];
  await postToJudges({
    speaker: { alias: loc("speaker") },
    content: renderRollCard({
      title: loc("day.title"),
      subtitle: loc("judgeOnly"),
      note: loc(miles === null ? "day.noteBlank" : "day.note", { ship: ship.name, day: dayKey + 1, miles: miles === null ? "" : tenths(miles) }),
      sections: [...watches.map(({ title, rows }) => ({ title, rows })), ...(stores ? [{ title: loc("section.stores"), rows: storesRows(stores) }] : [])],
      lines: notes,
      buttons,
    }),
  });
}

/**
 * The Roll wind press: roll it now and whisper it. End day keeps it for the day it was rolled on.
 * @param {unknown} formation
 * @param {unknown} args  the press's arguments
 * @param {unknown} user  who pressed; only a Judge's press rolls
 * @returns {Promise<boolean>} false for a party not at sea, or with the wind's dice not imported
 */
export async function pressWind(formation, args, user) {
  const voyage = isJudge(/** @type {never} */ (user)) ? voyageOf(formation) : null;
  if (!voyage || !seaFigure("windRolls", "strength")) return false;
  const { rows } = await windOfWatch(/** @type {Party} */ (formation), voyage, { said: {}, roll: true, edits: readEdits(argOf(args, "edits"), (key) => key === STRENGTH) });
  await postToJudges({ speaker: { alias: loc("speaker") }, content: renderRollCard({ title: loc("wind.title"), subtitle: loc("judgeOnly"), sections: [{ rows }] }) });
  return true;
}

/**
 * The Roll wind press's override board.
 * @param {Party} formation
 * @param {unknown} event
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<ThrowEdits | null>} null when the board was closed or saved
 */
export async function askWind(formation, event, swap) {
  const row = strengthRow(formation);
  const edit = await askThrow({ ...row, title: loc("wind.title"), tables: { keys: ["voyages.windStrength"], swap }, event });
  return edit ? { [STRENGTH]: edit } : null;
}

/** Whether End day rolls the wind of the closing day: it is left to, and none was rolled for that day yet. */
const rollsWind = (/** @type {Party} */ formation, /** @type {Voyage["sea"]} */ { auto, rolledOn }) => auto && rolledOn !== journeyDayKey(voyageTravel(formation));

/** @typedef {{edits: ThrowEdits, sea?: SeaSaid}} DayPress What an End day press is sent with. */

/**
 * What an End day press is sent with: nothing on a click, and on a right click
 * the night's own board (`askNight`), or for a Judge at sea one with the wind,
 * the course and the miles over it. A field left as it opened answers nothing.
 * @param {Party} formation
 * @param {unknown} event
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<DayPress | null>} null when the board was closed or saved
 */
export async function askEndDay(formation, event, swap) {
  const voyage = asksBoard(event) && isJudge(game.user) ? voyageOf(formation) : null;
  if (voyage) return askSailing(formation, voyage, swap);
  const edits = await askNight(formation, event);
  return edits ? { edits } : null;
}

/** What a ration may be cut to, whatever the stores hold as the blank first choice. */
const rationOptions = () => [{ value: "", label: loc("ration.asHeld") }, ...Object.keys(LEVEL_SHARE).map((value) => ({ value, label: loc(`ration.${value}`) }))];

/**
 * The board of a day at sea.
 * @param {Party} formation
 * @param {Voyage} voyage
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<DayPress | null>}
 */
async function askSailing(formation, { ship, sea, courseSky }, swap) {
  const rolls = rollsWind(formation, sea);
  const blank = loc(rolls ? "rollIt" : "asSet");
  // A night sailed on rolls a wind of its own, whatever stands for the day.
  const reads = rolls || (sea.auto && sea.night === "sail");
  const made = await askThrowsUnder({
    title: loc("day.boardTitle", { ship: ship.name }),
    hint: loc("day.boardHint"),
    tables: reads ? { keys: ["voyages.windStrength", "voyages.windDirection"], swap } : null,
    fields: [
      { name: "wind", label: loc("field.strength"), kind: "select", value: "", options: [{ value: "", label: blank }, ...strengthOptions()] },
      { name: "from", label: loc("field.from"), kind: "select", value: "", options: compassOptions(blank) },
      { name: "heading", label: loc("field.heading"), kind: "select", value: sea.heading, options: headingOptions() },
      { name: "miles", label: loc("field.miles"), kind: "number", value: "", hint: loc("field.milesHint") },
      { name: "food", label: loc("field.food"), kind: "select", value: "", options: rationOptions() },
      { name: "water", label: loc("field.water"), kind: "select", value: "", options: rationOptions() },
    ],
    rows: [strengthRow(formation), { ...courseRow(ship, courseSky), key: COURSE }, ...(await editableNightRows(formation))],
    keep: (said) => patchFormation(formation.id, (/** @type {{travel: object}} */ record) => {
      const t = storedTravelOf(record);
      const { miles: _miles, food: _food, water: _water, ...kept } = readSeaSaid(said);
      record.travel = { ...t, ...seaSubmitted(t, { sea: kept }) };
    }),
  });
  return made ? { edits: made.edits, sea: readSeaSaid(made.said) } : null;
}

/**
 * What the board's fields say, a blank one left out.
 * @param {unknown} said
 * @returns {SeaSaid}
 */
function readSeaSaid(said) {
  if (said === null || typeof said !== "object") return {};
  const { wind, from, heading, miles, food, water } = /** @type {Record<string, unknown>} */ (said);
  const word = (/** @type {string} */ key, /** @type {unknown} */ value) => (typeof value === "string" && value ? { [key]: value } : {});
  const typed = numOrNull(miles);
  return { ...word("wind", wind), ...word("from", from), ...word("heading", heading), ...word("food", food), ...word("water", water), ...(typed !== null && typed >= 0 ? { miles: typed } : {}) };
}

/**
 * One argument of a press as it was sent.
 * @param {unknown} args
 * @param {string} key
 * @returns {unknown}
 */
const argOf = (args, key) => (args !== null && typeof args === "object" ? /** @type {unknown} */ (Reflect.get(args, key)) : undefined);

/**
 * What an End day press closes the day with: the night's edits its sender may
 * make, and a Judge's word on the sailing.
 * @param {unknown} args  the press's arguments
 * @param {unknown} user
 * @param {(key: string) => boolean} mayNight  `mayEditNight`'s answer for the sender
 * @returns {DayWord}
 */
export function endDayArgs(args, user, mayNight) {
  const judge = isJudge(/** @type {never} */ (user));
  const edits = readEdits(argOf(args, "edits"), (key) => (key === STRENGTH || key === COURSE ? judge : mayNight(key)));
  return { edits, sea: judge ? readSeaSaid(argOf(args, "sea")) : {} };
}
