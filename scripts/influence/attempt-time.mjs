// @ts-check
/* global game, Hooks */
/**
 * The game time an attempt to influence takes (RR p. 286). The reaction card
 * carries it as a Judge's button: a click passes the printed time, a right
 * click asks how much. The speaker's party spends it where there is one, so
 * lights burn and a dungeon turn is a dungeon turn; else the world clock moves.
 */
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { getPath } from "../lib/dotted-path.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import * as services from "../lib/services.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { SPAN_UNITS, isSpanUnit, mayAdvanceWorldTime, passageSeconds } from "../lib/world-time.mjs";

const ACTION = "acksExtrasAttemptTime";
const SPENT_FLAG = "attemptTimeSpent";
const LANG_PREFIX = "ACKS-INFLUENCE.attemptTime";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {{count: number, unit: import("../lib/world-time.mjs").SpanUnit}} Span */
/** @typedef {{passTime?: (actorId: string, span: Span) => Promise<{ok: boolean, reason?: string} | null>}} Roster */

/**
 * A row's cell as text, "" for none.
 * @param {unknown} row
 * @param {string} key
 * @returns {string}
 */
function cellText(row, key) {
  const value = getPath(row, key);
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

/**
 * A printed attempt row's time as figures, or null where the row holds none.
 * @param {unknown} row
 * @returns {Span | null}
 */
export function attemptSpan(row) {
  const count = Number(cellText(row, "count"));
  const unit = cellText(row, "unit").toLowerCase().replace(/^work-?/u, "").replace(/s$/u, "");
  return count > 0 && isSpanUnit(unit) ? { count, unit } : null;
}

/**
 * A printed attempt row's time as the page words it; a row imported before the figures were read holds the whole cell.
 * @param {unknown} row
 * @returns {string}
 */
export function spanText(row) {
  const time = cellText(row, "time");
  const count = cellText(row, "count");
  if (!count) return time;
  return `${count} ${cellText(row, "unit")}${time ? ` (${time})` : ""}`;
}

/**
 * What the card's button carries, or null where the page's time is not read.
 * @param {{id: string | null} | null} speaker
 * @param {Span | null | undefined} span
 * @returns {{action: string, actorId: string, count: number, unit: string} | null}
 */
export const timeOffer = (speaker, span) => (speaker?.id && span ? { action: ACTION, actorId: speaker.id, ...span } : null);

/**
 * Ask how much time the attempt took.
 * @param {Span} span
 * @returns {Promise<Span | null>}
 */
async function askSpan(span) {
  return askBoard({
    title: loc("title"),
    content: [
      fieldHtml({ name: "count", label: loc("count"), kind: "number", value: span.count }),
      fieldHtml({ name: "unit", label: loc("unit"), kind: "select", value: span.unit, options: SPAN_UNITS.map((unit) => ({ value: unit, label: loc(`units.${unit}`) })) }),
    ].join(""),
    read: (valueOf) => attemptSpan({ count: valueOf("count"), unit: valueOf("unit") }),
    once: { icon: "fa-solid fa-hourglass-half acks-extras-gi--hourglass", label: loc("pass") },
  });
}

/**
 * Pass the time, through the speaker's party where one holds them.
 * @param {string} actorId
 * @param {Span} span
 * @returns {Promise<boolean>} whether the time passed
 */
async function passTime(actorId, span) {
  const roster = /** @type {Roster | null} */ (/** @type {unknown} */ (services.get("party-roster") ?? null));
  const spent = await roster?.passTime?.(actorId, span);
  if (spent) {
    if (!spent.ok) notifyGuidance("warn", loc("inCombat"));
    return spent.ok;
  }
  const seconds = passageSeconds(span);
  if (!mayAdvanceWorldTime() || seconds === null) {
    notifyGuidance("warn", loc("clockOff"));
    return false;
  }
  await game.time.advance(seconds);
  return true;
}

/** Bind the button, which only a Judge's seat keeps and which one press uses up. */
export function installAttemptTime() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    for (const button of html.querySelectorAll(`[data-action="${ACTION}"]`)) {
      if (!game.user.isGM) button.remove();
      else if (message.getFlag(MODULE_ID, SPENT_FLAG)) button.setAttribute("disabled", "");
    }
    bindCardButtons(html, {
      [`[data-action="${ACTION}"]`]: {
        board: true,
        spent: Boolean,
        run: async (button, event) => {
          const { actorId = "", count, unit } = button.dataset;
          const printed = attemptSpan({ count, unit });
          const span = printed && asksBoard(event) ? await askSpan(printed) : printed;
          if (!span || !(await passTime(actorId, span))) return false;
          await message.setFlag(MODULE_ID, SPENT_FLAG, true);
          return true;
        },
      },
    });
  });
}
