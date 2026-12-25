// @ts-check
/* global ChatMessage */
/**
 * The press that pays a project's material cost out of its researcher's purse
 * (RR p. 388): a click pays what is still due, a right click asks how much.
 * What was paid in kind is typed in the box beside it instead.
 */
import { gpText } from "../lib/figure-text.mjs";
import { sinkCoin } from "../lib/money.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { docOf, makeLoc, numOrNull } from "../lib/util.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { materialOwed } from "./research-costs.mjs";

const PAY_PREFIX = `${LANG_PREFIX}.research.pay`;
const loc = makeLoc(PAY_PREFIX);

/** @typedef {{researcher: string, subject: {name: string}, costs: {material: number | null}, paid: {material: number | null}}} Project */

/**
 * The board over how much is paid now.
 * @param {Project} project
 * @param {Actor.Implementation} actor
 * @param {number} owed
 * @returns {Promise<number | null>} null when it was closed
 */
const askPay = (project, actor, owed) => askBoard({
  title: loc("title", { name: project.subject.name }),
  content: fieldHtml({ name: "gp", label: loc("amount", { name: actor.name }), kind: "number", value: owed }),
  read: (/** @type {(name: string) => unknown} */ valueOf) => numOrNull(valueOf("gp")) ?? 0,
  once: { icon: "fa-solid fa-coins", label: loc("label") },
});

/**
 * Pay, and say what was paid.
 * @param {unknown} held the project
 * @param {unknown} event the press
 * @param {(paid: number | null) => Promise<{ok: boolean}>} record writes the project's new paid sum
 * @returns {Promise<boolean>} whether anything was paid
 */
export async function payMaterial(held, event, record) {
  const project = /** @type {Project} */ (held);
  const actor = /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (docOf(project.researcher)));
  const owed = materialOwed(project);
  if (actor === null) return false;
  const gp = asksBoard(event) ? await askPay(project, actor, owed) : owed;
  if (gp === null || gp <= 0) return false;
  // The record is written first: a seat that cannot write it spends no coin.
  const total = (project.paid.material ?? 0) + gp;
  if (!(await record(total)).ok) return false;
  const spent = /** @type {{ok: boolean}} */ (await sinkCoin(/** @type {never} */ (actor), gp));
  if (!spent.ok) {
    await record(project.paid.material);
    notifyGuidance("warn", loc("short", { name: actor.name, gp: gpText(gp) }));
    return false;
  }
  await postInChatMode({
    content: renderRollCard({ title: loc("title", { name: project.subject.name }), subtitle: actor.name, note: loc("done", { gp: gpText(gp) }), lines: [loc("sum", { paid: gpText(total), due: gpText(project.costs.material) })], footnote: loc("cite"), bare: true }),
    speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (actor) }),
  });
  return true;
}
