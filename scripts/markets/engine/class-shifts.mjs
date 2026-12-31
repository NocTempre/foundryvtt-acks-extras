// @ts-check
/**
 * An event that moves a market's class for some months (JJ p. 112): the button
 * a card offers for it, the shift it writes on the place, and its end when its
 * months are over.
 */
import { LANG } from "../constants.mjs";
import { marketRows, rowAdded, rowsRemoved } from "../../henchmen/engine/market-lists.mjs";
import { bindCardButtons } from "../../lib/card-buttons.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { askBoard, asksBoard } from "../../lib/throw-dialog.mjs";
import { makeLoc, wholeDoc } from "../../lib/util.mjs";
import { shiftEnds } from "../../location/class-shifts.mjs";
import { err, pressOf, TRADE, writeInTurn } from "./caster-market.mjs";
import { postCard } from "./receipt.mjs";
import { refusalText } from "./refusal.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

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

/** @type {(shift: {steps: number, note: string}) => string} a shift as the history writes it */
const shiftNote = ({ steps, note }) => `${wayOf(steps)}${note ? ` (${note})` : ""}`;

/**
 * Add a shift that runs from now, the Judge's alone.
 * @param {MarketTurn<Moved & {note: string, requestUserId?: string | null}>} turn
 * @returns {Promise<import("./caster-market.mjs").Answer>}
 */
async function writeShift({ location, request: { steps, months, note, requestUserId = null }, save }) {
  if (requestUserId && !game.users.get(requestUserId)?.isGM) return err("gmOnly");
  await save(rowAdded(location, "classShifts", { steps, months, note }), [{ type: "classShiftBegun", note: shiftNote({ steps, note }) }]);
  await postCard(location, location, `<strong>${loc("begun", { way: wayOf(steps), months })}</strong>`);
  return { ok: true };
}

defineActs({
  "marketsClassShift.begin": { rules: TRADE, run: writeShift },
});

const write = pressOf("marketsClassShift");

/**
 * Write a card's shift on its market.
 * @param {HTMLElement} button
 * @param {Event} event
 * @returns {Promise<boolean>} whether the button is used up
 */
async function pressShift({ dataset }, event) {
  const place = /** @type {Market | null} */ (wholeDoc(dataset["market"] ?? ""));
  const said = { steps: Number(dataset["steps"]), months: Number(dataset["months"]) };
  const shift = asksBoard(event) ? await askShift(said) : said;
  if (!place?.system.market || !shift) return false;
  const answer = await write(place, "begin", { ...shift, note: dataset["note"] ?? "" });
  if (!answer || !("error" in answer)) return Boolean(answer);
  const text = refusalText(String(answer.error), answer);
  if (text) notifyGuidance("warn", text);
  return ["receiptFailed", "wentThrough"].includes(String(answer.error));
}

/**
 * Drop the shifts whose months are over, run in the market's due-work sweep.
 * @param {Market} location
 * @param {number} t
 * @returns {Promise<number>} how many ended
 */
export async function endShifts(location, t) {
  const over = /** @type {ClassShift[]} */ (/** @type {unknown} */ (marketRows(location, "classShifts"))).filter((row) => shiftEnds(row) <= t);
  if (!over.length) return 0;
  await writeInTurn(location, rowsRemoved(location, "classShifts", over.map(({ id }) => id)), over.map(({ steps, note }) => ({ time: t, type: "classShiftEnded", note: shiftNote({ steps, note }) })));
  await postCard(location, location, `<strong>${loc("ended")}</strong>`);
  return over.length;
}

/** Bind the card's press on the Judges' seats. Called once, at init. */
export function installClassShifts() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    if (game.user.isGM) bindCardButtons(html, { [`[data-action="${PRESS}"]`]: pressShift }, { failed: "a market's class could not be moved", board: true, spent: Boolean });
  });
}
