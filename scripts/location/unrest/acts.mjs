// @ts-check
/* global Hooks, Roll */
/**
 * What is done in a place that stirs, each with its card to the Judges alone:
 * a noise made and what it wakes, the encounter throw on the table that keeps
 * itself, how a woken group takes to the party, the throw at dawn and the
 * sleeper's doors opened. The cards' buttons are `cards.mjs`.
 */
import { ENCOUNTER_DRAWN } from "../../formation/constants.mjs";
import { getFormations } from "../../formation/formation-model.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { REACTION_ROLL_CONTRACT } from "../../lib/patches/reaction-roll.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import * as services from "../../lib/services.mjs";
import { rowText } from "../../lib/table-walk.mjs";
import { editedThrow } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc } from "../../lib/util.mjs";
import { sceneOfLocation } from "../scene-link.mjs";
import { LAIR } from "./fields.mjs";
import { noiseScene, wayOf } from "./ground.mjs";
import { mindsUp } from "./groups.mjs";
import { chanceAtDawn, outcomeOf, reasonsWorth, restsNext, stirTimes } from "./logic.mjs";
import { UNREST_PREFIX, act, dayOf, keptTable, nameOf, patchLair, rowsOf, storedUnrest, takeOff, whoIn, writeUnrest } from "./store.mjs";

/** @typedef {import("./fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("./fields.mjs").Riser} Riser */
/** @typedef {import("./fields.mjs").Noise} Noise */
/** @typedef {import("./logic.mjs").Heard} Heard */
/** @typedef {import("../../lib/roll-card.mjs").RollCardRow} CardRow */
/** @typedef {import("../../lib/roll-card.mjs").RollCardAction} CardAction */
/** @typedef {import("../../lib/throw-dialog.mjs").ThrowEdits} ThrowEdits */
/** @typedef {{id: string, name: string, sceneId?: string}} Party */
/** @typedef {{open: (creature: null, options: {event: Event, modifiers: {label: string, value: number}[]}) => unknown}} ReactionPage */

const loc = makeLoc(UNREST_PREFIX);

/** The cards' buttons, by what each does. */
export const PRESS = Object.freeze({
  join: "acksExtrasUnrestJoin", meet: "acksExtrasUnrestMeet", scrape: "acksExtrasUnrestScrape", beaten: "acksExtrasUnrestBeaten",
  react: "acksExtrasUnrestReact", dawn: "acksExtrasUnrestDawn",
  clear: "acksExtrasUnrestClear", arrive: "acksExtrasUnrestArrive", pool: "acksExtrasUnrestPool",
});

/** What a throw came to; nothing thrown is 0. */
export const sumOf = (/** @type {Roll | null | undefined} */ roll) => roll?.total ?? 0;

/**
 * A dice formula thrown; null where there is none or it is no formula.
 * @param {string} formula
 * @returns {Promise<Roll | null>}
 */
export async function dice(formula) {
  return formula && Roll.validate(formula) ? new Roll(formula).evaluate() : null;
}

/**
 * A length of time in words: "3 rounds".
 * @param {number | string} n
 * @param {string} unit
 */
export const timeText = (n, unit) => (String(n) === "1" ? loc(`time.one${(unit || "round").replace(/^./u, (first) => first.toUpperCase())}`) : loc(`time.${unit || "round"}`, { n }));

/**
 * Whisper a card to the Judges.
 * @param {UnrestPlace} place
 * @param {Parameters<typeof renderRollCard>[0]} card
 * @param {(Roll | null)[]} rolls
 */
export const tell = (place, card, rolls) => postToJudges({ speaker: { alias: place.name }, rolls: rolls.filter((roll) => roll !== null), content: renderRollCard({ subtitle: place.name, ...card }) });

/**
 * The party on a place's map, null where none stands there.
 * @param {UnrestPlace} place
 * @returns {Party | null}
 */
export function partyIn(place) {
  const scene = noiseScene(place) ?? sceneOfLocation(place);
  return scene ? /** @type {Party[]} */ (Object.values(getFormations())).find(({ sceneId }) => sceneId === scene.id) ?? null : null;
}

/**
 * One lair's throw: whether it wakes, how long its way out takes, and its row on the card.
 * @param {UnrestPlace} place
 * @param {Noise} noise
 * @param {Heard} heard
 * @param {import("../../lib/throw-dialog.mjs").ThrowEdit | null} edit
 */
async function throwForLair(place, noise, { lair, feet, needs }, edit) {
  const { modifier, target, changed } = editedThrow({ target: needs }, edit);
  const roll = await new Roll("1d20").evaluate();
  const total = sumOf(roll) + modifier;
  const wakes = target !== null && total >= target;
  const way = wakes ? wayOf(lair, noise, noiseScene(place)) : null;
  const out = way ? await dice(way.time) : null;
  const detail = [
    whoIn(lair) || loc("somebody"),
    feet === null ? "" : loc("feetOff", { feet }),
    modifier ? loc("die", { roll: sumOf(roll), by: signed(modifier) }) : "",
    way ? wayText(way, out) : "",
  ].filter(Boolean).join(", ");
  /** @type {CardRow} */
  const row = {
    name: lair.name || loc("aLair"), total, ...(target === null ? {} : { target }), changed, detail,
    outcome: loc(wakes ? "woken" : "asleep"), emphasis: wakes ? "failure" : "muted", ...(wakes ? { actions: wokenButtons(place, lair.id) } : {}),
  };
  return { id: lair.id, wakes, row, rolls: [roll, out] };
}

/**
 * How the woken get out, in words.
 * @param {import("./fields.mjs").Way} way
 * @param {Roll | null} out
 */
const wayText = ({ name, unit }, out) => (out ? loc("outIn", { way: name, time: timeText(sumOf(out), unit) }) : loc("outAtOnce"));

/**
 * Throw for every lair a noise may wake, start the woken on their way out and tell the Judges.
 * @param {UnrestPlace} place
 * @param {Heard[]} heard those a throw is made for
 * @param {{edits?: ThrowEdits}} [how] figures a hand changed for this press
 */
export const makeNoise = (place, heard, { edits = {} } = {}) => act(place, async ({ noise }) => {
  const thrown = [];
  for (const one of heard) thrown.push(await throwForLair(place, noise, one, edits[one.lair.id] ?? null));
  const woken = new Set(thrown.filter(({ wakes }) => wakes).map(({ id }) => id));
  if (woken.size) await writeUnrest(place, { noise: { lairs: noise.lairs.map((lair) => (woken.has(lair.id) ? { ...lair, state: LAIR.stirring } : lair)) } });
  await tell(place, {
    title: loc("noiseTitle", { level: noise.levels.find(({ id }) => id === noise.level)?.name ?? "" }), labels: { total: loc("rolled"), target: loc("needs") }, bare: true,
    sections: thrown.length ? [{ rows: thrown.map(({ row }) => row) }] : [], lines: thrown.length ? [] : [loc("nobodyHears")],
    buttons: woken.size ? [{ action: PRESS.scrape, label: loc("scrape"), icon: "fa-solid fa-ear-listen", rolls: true, data: { place: place.uuid } }] : [],
  }, thrown.flatMap(({ rolls }) => rolls));
});

/**
 * @param {UnrestPlace} place
 * @param {string} lair
 * @returns {CardAction[]}
 */
const wokenButtons = (place, lair) => [
  { action: PRESS.join, label: loc("join"), icon: "fa-solid fa-list-ol", data: { place: place.uuid, lair } },
  { action: PRESS.meet, label: loc("atDoor"), icon: "fa-solid fa-door-open", data: { place: place.uuid, lair } },
];

/** @typedef {{rounds: number | null, results: import("./store.mjs").ResultLike[]}} Met what came of an encounter throw: the rounds until they arrive, and the row met */

/**
 * The encounter throw on a place's own table: the row its die lands on, or nobody where that row is empty.
 * @param {UnrestPlace} place
 * @param {{why?: string, die?: string, arrive?: string}} [how] `why` is the card's second heading; the dice stand in place of the kept ones for this throw
 * @returns {Promise<Met>}
 */
export async function throwEncounter(place, { why = "", die = "", arrive = "" } = {}) {
  const table = keptTable(place);
  const roll = await dice(die || (table?.formula ?? ""));
  if (!table || !roll) {
    await tell(place, { title: loc("encounterTitle"), bare: true, lines: [loc("noTable")] }, []);
    return { rounds: null, results: [] };
  }
  const total = sumOf(roll);
  const row = rowsOf(table).find(({ from, to }) => total >= from && total <= to);
  const met = row?.groups.length ? row : null;
  const come = met ? await dice(arrive || storedUnrest(place).kept.arrive) : null;
  await tell(place, {
    title: loc("encounterTitle"), ...(why ? { subtitle: why } : {}), labels: { total: loc("rolled") }, buttons: met ? metButtons(place, met.groups) : [],
    sections: [{ rows: [{
      ...rowMet(total, met?.groups ?? []), total,
      detail: come ? loc("hereIn", { die: roll.formula, formula: come.formula, time: timeText(sumOf(come), "round") }) : roll.formula,
    }] }],
  }, [roll, come]);
  return { rounds: come && sumOf(come), results: [...table.results].filter(({ range }) => range[0] === met?.from) };
}

/**
 * What the card says of the row a throw landed on.
 * @param {number} n
 * @param {import("./logic.mjs").Group[]} groups
 * @returns {Pick<CardRow, "name" | "outcome" | "emphasis">}
 */
const rowMet = (n, groups) => (groups.length ? { name: loc("rowMet", { n, who: groups.map(({ text }) => text).join(", ") }), outcome: loc("met"), emphasis: "failure" } : { name: loc("rowEmpty", { n }), outcome: loc("nobody"), emphasis: "muted" });

/**
 * What the card of a group met offers.
 * @param {UnrestPlace} place
 * @param {import("./logic.mjs").Group[]} groups
 * @returns {CardAction[]}
 */
const metButtons = (place, groups) => [
  ...groups.slice(0, 1).map(({ id }) => ({ action: PRESS.meet, label: loc("meet"), icon: "fa-solid fa-comments", data: { place: place.uuid, group: id } })),
  { action: PRESS.beaten, label: loc("beaten"), icon: "fa-solid fa-xmark", data: { place: place.uuid, groups: groups.map(({ id }) => id).join(" ") } },
];

/**
 * The encounter throw a Judge presses, or that follows a noise; the party on the map meets what it draws.
 * @param {UnrestPlace} place
 * @param {Parameters<typeof throwEncounter>[1]} [how]
 */
export async function encounterNow(place, how) {
  const formation = partyIn(place);
  const { results } = await throwEncounter(place, how);
  if (formation && results.length) /** @type {{callAll: (name: string, data: object) => unknown}} */ (/** @type {unknown} */ (Hooks)).callAll(ENCOUNTER_DRAWN, { formation, results, distance: null, base: "" });
}

/** @typedef {{who: string, thinks: boolean, picked: Set<string>, other: number}} Meeting */

/**
 * The rows the reaction roll takes from what speaks for the party, "" worth left out.
 * @param {{worth: number, shift?: number, how?: string}} from
 */
export const reactionRows = ({ worth, shift = 0, how = "" }) => [...(worth ? [{ label: loc("forParty"), value: worth }] : []), ...(shift ? [{ label: how, value: shift }] : [])];

/**
 * Hand rows to the reaction roll the module already has.
 * @param {{label: string, value: number}[]} rows
 * @param {Event} event
 */
export function rollReaction(rows, event) {
  const page = /** @type {ReactionPage | null} */ (/** @type {unknown} */ (services.get(REACTION_ROLL_CONTRACT) ?? null));
  return page?.open(null, { event, modifiers: rows });
}

/**
 * How a woken group takes to the party. With one who thinks, the table of how they woke is thrown
 * and its result goes to the reaction roll; with none, they pass by on the number stated.
 * @param {UnrestPlace} place
 * @param {Meeting} meeting
 * @param {{by?: number, passAt?: number | null}} [edit]
 */
export async function meetWoken(place, meeting, { by = 0, passAt = null } = {}) {
  const { waking } = storedUnrest(place);
  const worth = reasonsWorth(waking, meeting);
  if (meeting.thinks) await throwHowWoke(place, meeting.who, waking, { worth, by });
  else await throwPassing(place, meeting.who, passAt ?? waking.passAt, { worth, by });
}

/** @typedef {{worth: number, by: number}} Added what speaks for the party, and what a hand adds */

/**
 * @param {UnrestPlace} place
 * @param {string} who
 * @param {number | null} target
 * @param {Added} added
 */
async function throwPassing(place, who, target, { worth, by }) {
  const roll = await new Roll("2d6").evaluate();
  const total = sumOf(roll) + worth + by;
  const passes = target !== null && total >= target;
  /** @type {CardRow} */
  const row = { name: loc("reaction"), total, detail: loc("reactionParts", { roll: sumOf(roll), party: signed(worth), by: signed(by) }) };
  if (target !== null) Object.assign(row, { target, outcome: loc(passes ? "passBy" : "attack"), emphasis: passes ? "success" : "failure" });
  await tell(place, { title: loc("wokenTitle"), subtitle: who, labels: { total: loc("rolled"), target: loc("needs") }, sections: [{ rows: [row] }] }, [roll]);
}

/**
 * @param {UnrestPlace} place
 * @param {string} who
 * @param {import("./fields.mjs").Waking} waking
 * @param {Added} added
 */
async function throwHowWoke(place, who, waking, { worth, by }) {
  const title = loc("wokenTitle");
  const table = /** @type {import("./store.mjs").TableLike | null} */ (/** @type {unknown} */ (docOf(waking.uuid)));
  const drawn = await table?.roll();
  if (!drawn) {
    await tell(place, { title, subtitle: who, bare: true, lines: [loc("noWaking")] }, []);
    return;
  }
  const { roll, results: [result] } = drawn;
  const how = result ? wordOf(result) : "";
  const does = outcomeOf(waking.results, result?.range[0] ?? sumOf(roll));
  const fights = Boolean(does?.fights);
  const rows = reactionRows({ worth, shift: (does?.shift ?? 0) + by, how });
  const parts = rows.map(({ label, value }) => loc("part", { label, value: signed(value) })).join(", ");
  await tell(place, {
    title, subtitle: who, labels: { total: loc("rolled") },
    sections: [{ rows: [
      { name: loc("howWoke", { formula: roll.formula }), total: sumOf(roll), outcome: how, emphasis: "neutral" },
      ...(fights ? [] : [{ name: loc("toReaction"), total: signed(rows.reduce((sum, { value }) => sum + value, 0)), detail: parts }]),
    ] }],
    lines: fights ? [loc("fights")] : [],
    buttons: fights ? [] : [{ action: PRESS.react, label: loc("rollReaction"), rolls: true, data: { rows: JSON.stringify(rows) } }],
  }, [roll]);
}

/**
 * The heading of a result: its name, else the first words it holds, once where the page prints them as heading and as text.
 * @param {import("./store.mjs").ResultLike} result
 */
export const wordOf = (result) => {
  if (result.name) return result.name;
  const words = (rowText(/** @type {never} */ (result)).split(/[:.]/u, 1)[0] ?? "").trim().split(/\s+/u);
  const half = words.slice(0, words.length / 2).join(" ");
  return half && half === words.slice(words.length / 2).join(" ") ? half : words.join(" ");
};

/**
 * The rows of a list of risers, each time thrown.
 * @param {Riser[]} risers
 */
async function risen(risers) {
  /** @type {(Roll | null)[]} */
  const rolls = [];
  for (const { roll } of risers) rolls.push(await dice(roll));
  const times = stirTimes(risers.map(({ unit, after }, i) => ({ n: sumOf(rolls[i] ?? null), unit, timed: Boolean(rolls[i]), after })));
  /** @type {CardRow[]} */
  const rows = risers.map(({ uuid, name, note }, i) => {
    const { at = 0, unit = "", later = false } = times[i] ?? {};
    return { name: name || nameOf(uuid), detail: note, total: at > 0 ? loc(later ? "later" : "at", { time: timeText(at, unit) }) : loc("atOnce") };
  });
  return { rows, rolls };
}

/**
 * The throw at dawn: the sleeper wakes, or the longest awake lie down again.
 * @param {UnrestPlace} place
 * @param {{chance?: number | null}} [edit]
 */
export const rollDawn = (place, { chance: typed = null } = {}) => act(place, async (unrest) => {
  const { sleeper } = unrest;
  const rows = rowsOf(keptTable(place));
  const counted = mindsUp(place);
  const chance = typed ?? chanceAtDawn(sleeper, counted);
  if (chance === null || sleeper.up) return;
  const roll = await new Roll("1d100").evaluate();
  const wakes = sumOf(roll) <= chance;
  const up = wakes ? await risen(sleeper.wakes) : { rows: [], rolls: [] };
  const down = wakes ? [] : await takeOff(place, restsNext(rows, sleeper).map(({ id }) => id), true);
  await writeUnrest(place, { sleeper: { up: wakes, picked: false, rests: [] } });
  await tell(place, {
    title: loc("dawnTitle", { day: dayOf(unrest) }), labels: { total: loc("rolled"), target: loc("chance") },
    sections: [
      { rows: [{ name: sleeperName(sleeper.uuid), total: sumOf(roll), target: chance, targetSuffix: "-", detail: typed === null && sleeper.chance === null ? loc("dawnParts", { n: sleeper.awake ?? counted, each: sleeper.perMind ?? 0 }) : loc("byHand"), outcome: loc(wakes ? "wakes" : "sleepsOn"), emphasis: wakes ? "failure" : "muted" }] },
      ...(up.rows.length ? [{ title: loc("wakesHead"), rows: up.rows, labels: { total: loc("when") } }] : []),
    ],
    lines: down.length ? [loc("lieDown", { who: down.map(({ text, from }) => (from ? loc("whoFrom", { who: text, from }) : text)).join("; ") })] : [],
  }, [roll, ...up.rolls]);
});

/**
 * The sleeper's doors opened: when each on that list stirs.
 * @param {UnrestPlace} place
 */
export const openDoors = (place) => act(place, async ({ sleeper }) => {
  const { rows, rolls } = await risen(sleeper.doors);
  await writeUnrest(place, { sleeper: { up: true } });
  await tell(place, { title: loc("doorsTitle"), labels: { total: loc("when") }, sections: rows.length ? [{ rows }] : [], bare: true, lines: rows.length ? [] : [loc("noDoors")] }, rolls);
});

/** The name of who sleeps here. */
const sleeperName = (/** @type {string} */ uuid) => nameOf(uuid) || loc("sleeper");

/**
 * Tell the Judges a dawn passed where somebody may wake, with the throw's button.
 * @param {UnrestPlace} place
 * @param {number} dawns
 */
export function tellDawn(place, dawns) {
  const unrest = storedUnrest(place);
  const chance = chanceAtDawn(unrest.sleeper, mindsUp(place)) ?? 0;
  return tell(place, {
    title: loc("dawnTitle", { day: dayOf(unrest) }), bare: true, lines: [loc(dawns > 1 ? "dawnsPassed" : "dawnPassed", { n: dawns, name: sleeperName(unrest.sleeper.uuid), chance })],
    buttons: [{ action: PRESS.dawn, label: loc("rollDawn"), rolls: true, data: { place: place.uuid } }],
  }, []);
}

/**
 * Mark a lair's sleepers as met at their door; they join no table.
 * @param {UnrestPlace} place
 * @param {string} lair
 */
export const metAtDoor = (place, lair) => act(place, async () => {
  await patchLair(place, lair, { state: LAIR.met });
});
