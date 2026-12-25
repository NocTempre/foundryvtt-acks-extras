// @ts-check
/* global foundry, game, Hooks */
/**
 * The buttons of the unrest cards, on a Judge's seat, and the clock's word at
 * dawn: where somebody may wake or rooms are cleared, a dawn that passes posts
 * a card with the throw, and a pool's quiet ends when its time is up.
 */
import { runTool } from "../../judge-screen/tools.mjs";
import { automated, unswitched } from "../../lib/automations.mjs";
import { bindCardButtons } from "../../lib/card-buttons.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { docOf, isPrimaryGM, makeLoc } from "../../lib/util.mjs";
import { clockReading, dawnWithin, onWorldTimeAdvanced, secondsPerDay } from "../../lib/world-time.mjs";
import { openMeeting } from "../apps/unrest-meet.mjs";
import { pressClear, pressDawn } from "../apps/unrest-boards.mjs";
import { LOCATION_TYPE } from "../constants.mjs";
import { PRESS, metAtDoor, rollReaction, tellDawn } from "./acts.mjs";
import { springPool, wakePools } from "./altars.mjs";
import { letJoin, tellClearing } from "./clearing.mjs";
import { joinTable, mindsUp } from "./groups.mjs";
import { chanceAtDawn } from "./logic.mjs";
import { UNREST_PREFIX, keptTable, ownsTable, settleTable, storedUnrest, takeOff } from "./store.mjs";

/** @typedef {import("./fields.mjs").UnrestPlace} UnrestPlace */

const loc = makeLoc(UNREST_PREFIX);

/** @param {HTMLElement} button */
const placeOf = ({ dataset }) => /** @type {UnrestPlace | null} */ (/** @type {unknown} */ (docOf(dataset["place"] ?? "")));

/**
 * A press on a place's card; one whose place is gone does nothing.
 * @param {(place: UnrestPlace, button: HTMLElement, event: Event) => unknown} work
 */
const onPlace = (work) => (/** @type {HTMLElement} */ button, /** @type {Event} */ event) => {
  const place = placeOf(button);
  return place ? work(place, button, event) : undefined;
};

/**
 * Send a woken lair to the table, and say so where there is none.
 * @param {UnrestPlace} place
 * @param {HTMLElement} button
 */
async function join(place, button) {
  const row = await joinTable(place, button.dataset["lair"] ?? "");
  if (row === null) notifyGuidance("warn", loc(keptTable(place) ? "walksAlready" : "noTable"));
  else notifyGuidance("info", loc("joined", { row }));
}

/**
 * Meet a lair at its door, or a group of the table.
 * @param {UnrestPlace} place
 * @param {HTMLElement} button
 */
async function meet(place, { dataset }) {
  const { lair = "", group = "" } = dataset;
  if (lair) await metAtDoor(place, lair);
  openMeeting(place, { lair, group });
}

/**
 * The rows a card's button hands to the reaction roll.
 * @param {HTMLElement} button
 */
function rowsOn({ dataset }) {
  /** @type {unknown} */
  const rows = JSON.parse(dataset["rows"] ?? "[]");
  return /** @type {{label: string, value: number}[]} */ (rows);
}

/** Every button by its selector. */
const PRESSES = {
  [PRESS.join]: { run: onPlace(join) },
  [PRESS.meet]: { run: onPlace(meet) },
  [PRESS.scrape]: { board: true, run: onPlace((_place, _button, event) => runTool("listen", /** @type {never} */ ({ spot: {}, event }))) },
  [PRESS.beaten]: { run: onPlace((place, button) => takeOff(place, (button.dataset["groups"] ?? "").split(" "))), spent: Boolean },
  [PRESS.react]: { board: true, run: (/** @type {HTMLElement} */ button, /** @type {Event} */ event) => rollReaction(rowsOn(button), event) },
  [PRESS.dawn]: { board: true, run: onPlace((place, _button, event) => pressDawn(place, event)) },
  [PRESS.clear]: { board: true, run: onPlace((place, _button, event) => pressClear(place, event)) },
  [PRESS.arrive]: { run: onPlace((place) => letJoin(place)) },
  [PRESS.pool]: { run: onPlace((place, { dataset: { pool = "", givers = "" } }) => springPool(place, pool, givers.split(" ").filter(Boolean))) },
};

/** @param {{type: string}} actor */
const isPlace = ({ type }) => type === LOCATION_TYPE;
const places = () => /** @type {UnrestPlace[]} */ (/** @type {unknown} */ (game.actors.filter(isPlace)));

/** The places where somebody may wake at the next dawn. */
const mayWake = () => places().filter((place) => {
  const { sleeper } = storedUnrest(place);
  return !sleeper.up && (sleeper.uuid || sleeper.wakes.length) && Boolean(chanceAtDawn(sleeper, mindsUp(place)));
});

/** How many dawns a step of the clock passed. */
const dawnsIn = (/** @type {number} */ dt) => (dawnWithin(clockReading(), dt) ? Math.max(1, Math.floor(dt / secondsPerDay())) : 0);

/**
 * Tell the Judges of the dawns a step of the clock passed.
 * @param {number} _time
 * @param {number} dt
 */
function atDawn(_time, dt) {
  const dawns = dawnsIn(dt);
  if (dawns) for (const place of mayWake()) tellDawn(place, dawns).catch(console.error);
}

/**
 * Offer the day's clearing at a dawn, and the newcomers due.
 * @param {number} _time
 * @param {number} dt
 */
function clearAtDawn(_time, dt) {
  const dawns = dawnsIn(dt);
  if (dawns) for (const place of places()) tellClearing(place, dawns)?.catch(console.error);
}

/** End the quiet of the pools whose time is up. */
function poolsWake() {
  for (const place of places()) if (storedUnrest(place).altars.list.some(({ until }) => until !== null)) wakePools(place).catch(console.error);
}

/** Give every place that names a table it does not own a copy of its own. */
function settleAll() {
  if (isPrimaryGM()) for (const place of places()) if (!ownsTable(place)) settleTable(place).catch(console.error);
}

/**
 * A place handed a table, or put on a map, settles the two.
 * @param {Actor.Stored} actor
 * @param {object} change
 */
function settleChanged(actor, change) {
  if (!isPrimaryGM() || !isPlace(actor)) return;
  if (["system.unrest.kept.uuid", "system.sceneUuid"].some((path) => foundry.utils.hasProperty(change, path))) settleTable(/** @type {UnrestPlace} */ (/** @type {unknown} */ (actor))).catch(console.error);
}

/** Bind the cards, the clock and the tables handed to places. Called once. */
export function installUnrest() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    if (!game.user.isGM) return;
    bindCardButtons(html, Object.fromEntries(Object.entries(PRESSES).map(([action, press]) => [`[data-action="${action}"]`, press])));
  });
  Hooks.on("updateActor", unswitched((actor, change) => {
    settleChanged(/** @type {Actor.Stored} */ (actor), change);
  }));
  Hooks.once("ready", unswitched(settleAll));
  Hooks.on("importAdventure", unswitched(settleAll));
  onWorldTimeAdvanced(automated("automateDawn", atDawn));
  onWorldTimeAdvanced(automated("automateClearing", clearAtDawn));
  onWorldTimeAdvanced(automated("automateAltars", poolsWake));
}
