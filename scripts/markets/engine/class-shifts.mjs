// @ts-check
/**
 * An event that moves a market's class for some months (JJ p. 112): the button
 * a card offers for it, the shift it writes on the place, and its end when its
 * months are over. Routes between markets are worked out again at both.
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { now } from "../../henchmen/time.mjs";
import { bindCardButtons } from "../../lib/card-buttons.mjs";
import { askBoard, asksBoard } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc } from "../../lib/util.mjs";
import { shiftEnds } from "../../location/class-shifts.mjs";
import { err, logged, marketWriter } from "./caster-market.mjs";
import { postCard } from "./receipt.mjs";
import { afterDemandWrite } from "./trade-routes.mjs";

/**
 * @typedef {import("../../location/class-shifts.mjs").ClassShift} ClassShift
 * @typedef {import("./caster-market.mjs").Market & {system: {marketClass: number | null, market: {classShifts?: ClassShift[]} | null}}} Market
 * @typedef {{steps: number, months: number}} Moved
 */

const SHIFT_PREFIX = `${LANG}.classShift`;
const loc = makeLoc(SHIFT_PREFIX);
const PRESS = "acksExtrasShiftMarket";

/** @type {(steps: number) => string} */
const wayOf = (steps) => loc(steps < 0 ? "smaller" : "larger", { n: Math.abs(steps) });

/** @type {(location: Market) => ClassShift[]} */
const shiftsOf = (location) => location.system.market?.classShifts ?? [];

/**
 * A card's button that moves a market's class: a click moves it as the card says, a right click opens the figures.
 * @param {{uuid: string, name: string}} place
 * @param {Moved & {note: string}} shift
 * @returns {import("../../lib/roll-card.mjs").RollCardAction}
 */
export const shiftButton = ({ uuid, name }, { steps, months, note }) => ({
  action: PRESS, icon: "fas fa-store", label: loc("press", { name, way: wayOf(steps), months }), tooltip: loc("pressTip"), data: { market: uuid, steps, months, note },
});

/**
 * The figures of a shift, asked of the Judge.
 * @param {Moved} shift
 * @returns {Promise<Moved | null>}
 */
function askShift({ steps, months }) {
  const field = (/** @type {keyof Moved} */ name, /** @type {number} */ value) => `<div class="form-group"><label for="shift-${name}">${loc(name)}</label><input type="number" id="shift-${name}" name="${name}" step="1" value="${value}"></div>`;
  return askBoard({
    title: loc("title"),
    content: `<p class="hint">${loc("stepsHint")}</p>${field("steps", steps)}${field("months", months)}`,
    read: (valueOf) => ({ steps: Math.trunc(Number(valueOf("steps"))), months: Math.trunc(Number(valueOf("months"))) }),
    once: { icon: "fas fa-check", label: loc("write") },
  });
}

/**
 * Add a shift that runs from now, the Judge's alone.
 * @param {Market} location
 * @param {Moved & {note: string, requestUserId?: string | null}} shift
 * @returns {Promise<import("./caster-market.mjs").Answer>}
 */
async function writeShift(location, { steps, months, note, requestUserId = null }) {
  if (requestUserId && !game.users.get(requestUserId)?.isGM) return err("gmOnly");
  await location.update({ "system.market.classShifts": [...shiftsOf(location), { id: foundry.utils.randomID(), steps, months, since: now(), note }] });
  await postCard(location, location, `<strong>${loc("begun", { way: wayOf(steps), months })}</strong>`);
  return { ok: true };
}

const write = marketWriter("marketsClassShift", { begin: writeShift });

/**
 * Write a card's shift on its market.
 * @param {HTMLElement} button
 * @param {Event} event
 * @returns {Promise<boolean>} whether the button is used up
 */
async function pressShift({ dataset }, event) {
  const place = /** @type {Market | null} */ (docOf(dataset["market"] ?? ""));
  const said = { steps: Number(dataset["steps"]), months: Number(dataset["months"]) };
  const shift = asksBoard(event) ? await askShift(said) : said;
  if (!place?.system.market || !shift) return false;
  const answer = await write(place, "begin", { ...shift, note: dataset["note"] ?? "" });
  return Boolean(answer && "ok" in answer);
}

/**
 * Drop the shifts whose months are over, run in the market's due-work sweep.
 * @param {Market} location
 * @param {number} t
 * @returns {Promise<number>} how many ended
 */
export async function endShifts(location, t) {
  const rows = shiftsOf(location);
  const over = rows.filter((row) => shiftEnds(row) <= t);
  if (!over.length) return 0;
  await location.update({ "system.market.classShifts": rows.filter((row) => !over.includes(row)), ...logged(location, over.map(({ steps, note }) => ({ time: t, type: "classShiftEnded", note: `${wayOf(steps)}${note ? ` (${note})` : ""}` }))) });
  await postCard(location, location, `<strong>${loc("ended")}</strong>`);
  return over.length;
}

/** Bind the card's press on the Judges' seats, and work the routes out again when a place's shifts change. Called once, at init. */
export function installClassShifts() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    if (game.user.isGM) bindCardButtons(html, { [`[data-action="${PRESS}"]`]: pressShift }, { failed: "a market's class could not be moved", board: true, spent: Boolean });
  });
  Hooks.on("updateActor", (_place, changes, _options, userId) => {
    if (userId !== game.userId || !game.user.isGM || !foundry.utils.hasProperty(changes, "system.market.classShifts")) return;
    afterDemandWrite().catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | trade routes could not be worked out again`, error);
    });
  });
}
