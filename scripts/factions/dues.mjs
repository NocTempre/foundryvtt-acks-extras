// @ts-check
/* global ChatMessage, game */
/**
 * The press that pays a member's dues: a click takes what is owed out of the
 * member's purse, a right click asks how much, or marks them worked off. The
 * organisation is the Judge's to write, so a player's press asks the Judge's seat.
 */
import { gpText } from "../lib/figure-text.mjs";
import { sinkCoin } from "../lib/money.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { registerHandler, relayToGM, senderOwns } from "../lib/sockets.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { makeLoc, numOrNull, wholeDoc } from "../lib/util.mjs";
import { FACTION_TYPE, LANG_PREFIX } from "./constants.mjs";
import { belongs, duesOwed } from "./terms.mjs";

const DUES_PREFIX = `${LANG_PREFIX}.dues`;
const loc = makeLoc(DUES_PREFIX);
const HANDLER = "factionDues";

/** @typedef {import("./terms.mjs").Order} Order */
/** @typedef {{orderUuid: string, memberUuid: string, at: number | null, requestUserId?: string | null}} Mark */

/**
 * Mark until when a member has paid; a null takes the mark away.
 * @param {Mark} mark
 * @returns {Promise<{ok: boolean}>}
 */
async function markHere({ orderUuid, memberUuid, at, requestUserId = null }) {
  const order = /** @type {(Order & {type: string}) | null} */ (/** @type {unknown} */ (wholeDoc(orderUuid)));
  const member = /** @type {Parameters<typeof senderOwns>[1] | null} */ (/** @type {unknown} */ (wholeDoc(memberUuid)));
  if (order?.type !== FACTION_TYPE || !member || !belongs(order, memberUuid) || !senderOwns(requestUserId, member)) return { ok: false };
  const rest = order.system.duesPaid.filter((row) => row.uuid !== memberUuid);
  await order.update({ "system.duesPaid": at === null ? rest : [...rest, { uuid: memberUuid, at: Math.min(at, game.time.worldTime) }] });
  return { ok: true };
}

const mark = async (/** @type {Mark} */ ask) => /** @type {{ok: boolean}} */ (await relayToGM(HANDLER, ask, /** @type {never} */ (markHere)));

/**
 * The board over what is paid, and whether it was worked off.
 * @param {Order} order
 * @param {string} name
 * @param {number} owed
 * @returns {Promise<{gp: number, worked: boolean} | null>}
 */
const askDues = (order, name, owed) => askBoard({
  title: loc("title", { order: order.name }),
  content: fieldHtml({ name: "gp", label: loc("amount", { name }), kind: "number", value: owed, hint: loc("amountHint") }) + fieldHtml({ name: "worked", label: loc("worked"), kind: "checkbox" }),
  read: (valueOf) => ({ gp: Math.max(0, numOrNull(valueOf("gp")) ?? 0), worked: valueOf("worked") === "1" }),
  once: { icon: "fa-solid fa-coins", label: loc("pay") },
});

/**
 * Pay a member's dues, and say what was paid.
 * @param {Order} order
 * @param {string} memberUuid
 * @param {unknown} event the press
 */
export async function payDues(order, memberUuid, event) {
  const actor = /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (wholeDoc(memberUuid)));
  if (!actor) return;
  const now = game.time.worldTime;
  const { gp: owed, at } = duesOwed(order.system, memberUuid, now);
  const said = asksBoard(event) ? await askDues(order, actor.name, owed) : { gp: owed, worked: false };
  if (!said || (!said.worked && said.gp <= 0)) return;
  // The record is written first: a seat that cannot write it spends no coin.
  const about = { orderUuid: order.uuid, memberUuid };
  if (!(await mark({ ...about, at: now })).ok) return;
  const gp = said.worked ? 0 : said.gp;
  if (gp > 0 && !(await sinkCoin(/** @type {never} */ (actor), gp)).ok) {
    await mark({ ...about, at });
    notifyGuidance("warn", loc("short", { name: actor.name, gp: gpText(gp) }));
    return;
  }
  await postInChatMode({
    content: renderRollCard({ title: loc("title", { order: order.name }), subtitle: actor.name, note: said.worked ? loc("workedOff") : loc("done", { gp: gpText(gp) }), lines: [loc("sum", { gp: gpText(order.system.terms.dues), owed: gpText(owed) })], bare: true }),
    speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (actor) }),
  });
}

registerHandler(HANDLER, (ask) => markHere(/** @type {Mark} */ (ask)));
