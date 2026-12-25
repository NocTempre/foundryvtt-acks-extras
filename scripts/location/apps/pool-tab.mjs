// @ts-check
/* global game */
/**
 * The draw pool of a place's Contents tab, a Judge's own: the table the place
 * holds with how many are left of each row, how many the place draws when the
 * party first enters, and who it has drawn. A click draws what it still owes; a
 * right click opens the board, where rows are picked by hand.
 */
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, isRollTable, socketView } from "../../lib/document-socket.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { LANG_PREFIX } from "../constants.mjs";
import { bodiesOut, drawForRoom, owed, poolOf, poolPlaceOf, putOneBack, resetPool, rowsLeft } from "../pool.mjs";
import { leftIn } from "../pool-logic.mjs";

/** @typedef {{actor: Place, element: HTMLElement, isEditable: boolean}} Sheet */
/** @typedef {import("../pool.mjs").Answer} Answer */
/** @typedef {import("../pool.mjs").Place} Place */
/** @typedef {{total: number, byHand: Record<string, number>}} Said */

const POOL_PREFIX = `${LANG_PREFIX}.pool`;
const loc = makeLoc(POOL_PREFIX);
const SOCKET = "poolTable";

const whole = (/** @type {string | null} */ text) => Math.max(0, Math.floor(numOrNull(text) ?? 0));

/** @type {(place: Place, change: Record<string, unknown>) => Promise<unknown>} */
const write = (place, change) => place.update({ system: { pool: change } });

/**
 * What the section draws, or null for a seat that is no Judge.
 * @param {Place} place
 */
export async function poolView(place) {
  if (!game.user.isGM) return null;
  const own = poolOf(place);
  const pool = poolPlaceOf(place);
  const rows = pool ? await rowsLeft(pool) : null;
  const drawn = pool ? bodiesOut(pool).filter((one) => one.room === place.uuid) : [];
  const from = pool && rows && pool !== place ? loc("drawsFrom", { place: pool.name, n: leftIn(rows) }) : "";
  return {
    socket: socketView({ key: SOCKET, icon: "fa-table-list", legend: loc("table"), hint: from || loc("dropTable"), uuid: own.tableUuid }),
    rows: own.tableUuid ? (rows ?? []) : [],
    draws: own.draws,
    night: own.night,
    drawn,
    broken: pool && !rows ? loc("refuse.tableGone", { place: pool.name }) : "",
    canDraw: Boolean(pool),
    canReset: own.tableUuid !== "" && own.taken.length > 0,
    open: Boolean(own.tableUuid || own.draws || drawn.length),
  };
}

/** Say why a press did nothing. */
const said = (/** @type {Answer} */ { ok, reason = "" }) => {
  if (!ok) notifyGuidance("warn", reason);
};

/**
 * Wire the section's socket and its number and its tick, which write by their own listeners.
 * @param {Sheet} sheet
 */
export function bindPool({ actor, element }) {
  if (!game.user.isGM) return;
  bindSockets(element, { [SOCKET]: { takes: isRollTable, refusal: loc("dropTable"), write: (uuid) => write(actor, { tableUuid: uuid }) } });
  const box = /** @type {HTMLInputElement | null} */ (element.querySelector("[data-pool-draws]"));
  box?.addEventListener("change", (event) => {
    event.stopPropagation();
    write(actor, { draws: whole(box.value) }).catch(console.error);
  });
  const tick = /** @type {HTMLInputElement | null} */ (element.querySelector("[data-pool-night]"));
  tick?.addEventListener("change", (event) => {
    event.stopPropagation();
    write(actor, { night: tick.checked }).catch(console.error);
  });
}

/**
 * The board: how many bodies in all, and how many of each row by hand.
 * @param {Place} room
 * @returns {Promise<Said | null>}
 */
async function askDraw(room) {
  const pool = poolPlaceOf(room);
  const rows = pool ? await rowsLeft(pool) : null;
  if (!pool || !rows) {
    said({ ok: false, reason: pool ? loc("refuse.tableGone", { place: pool.name }) : loc("refuse.noPool", { room: room.name }) });
    return null;
  }
  const hands = rows.map((row, i) => `<tr><td>${esc(row.name)}${row.note ? `<span class="acks-extras-roll-detail">${esc(row.note)}</span>` : ""}</td><td class="acks-nums">${row.left}</td><td class="acks-nums"><input type="number" min="0" max="${row.left}" step="1" name="hand.${i}" value="0" aria-label="${esc(loc("handOf", { name: row.name }))}"></td></tr>`);
  return askBoard({
    title: loc("boardTitle", { name: room.name }),
    content: `${fieldHtml({ name: "total", label: loc("total"), value: owed(room, poolOf(pool).taken), hint: loc("totalHint") })}<table class="acks-table acks-table--compact"><thead><tr><th scope="col">${esc(loc("row"))}</th><th scope="col" class="acks-nums">${esc(loc("left"))}</th><th scope="col" class="acks-nums">${esc(loc("hand"))}</th></tr></thead><tbody>${hands.join("")}</tbody></table>`,
    once: { icon: "fa-solid fa-dice", label: loc("draw"), class: "acks-btn--roll" },
    read: (valueOf) => ({ total: whole(valueOf("total")), byHand: Object.fromEntries(rows.map((row, i) => [row.id, whole(valueOf(`hand.${i}`))])) }),
    save: async ({ total }) => {
      await write(room, { draws: total });
    },
  });
}

/** What putting everyone back asks: how many, and how many of them no longer stand in their rooms. */
function resetAsk(/** @type {Place} */ place) {
  const out = bodiesOut(place);
  const gone = out.filter(({ stands }) => !stands).length;
  return [loc("resetAsk", { n: out.length, place: place.name }), ...(gone ? [loc("resetGone", { n: gone })] : [])].join(" ");
}

/**
 * A Judge's press; one refused says why.
 * @param {(place: Place, target: HTMLElement, event: Event) => Promise<Answer | null>} act
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const judges = (act) => async function pressed(event, target) {
  if (!game.user.isGM) return;
  const answer = await act(this.actor, target, event);
  if (answer) said(answer);
};

/** The section's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const POOL_ACTIONS = {
  drawPool: rollAction(judges(async (place, _target, event) => {
    if (!asksBoard(event)) return drawForRoom({ roomUuid: place.uuid });
    const asked = await askDraw(place);
    return asked && drawForRoom({ roomUuid: place.uuid, ...asked });
  })),
  putBackPool: judges((place, target) => putOneBack({ roomUuid: place.uuid, takenId: target.dataset["takenId"] ?? "" })),
  resetPool: judges(async (place) => ((await confirmDelete({ text: resetAsk(place) })) ? resetPool({ placeUuid: place.uuid }) : null)),
};
