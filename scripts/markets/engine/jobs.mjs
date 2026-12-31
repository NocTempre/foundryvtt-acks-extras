// @ts-check
/* global Roll, foundry, game */
/**
 * Those a market hires by the job (RR 170, 172): a healer by the patient and
 * the day, a copyist, a translator or a writer by the page. The fee leaves the
 * hirer's purse on the market's one writer; what a healer's care heals is
 * thrown on the card and given by hand.
 */
import { LANG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { optTable } from "../../lib/tables.mjs";
import { serviceGp } from "./bargain.mjs";
import { err, personHere, pressOf, TRADE } from "./caster-market.mjs";
import { printedError } from "./printed.mjs";
import { postCard } from "./receipt.mjs";
import { traderIn } from "./trade.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

/** @typedef {import("./caster-market.mjs").Market} Market */
/** @typedef {import("./caster-market.mjs").Answer} Answer */
/** @typedef {{job: string, table: string, figure: string, silver?: boolean, care?: boolean}} Job `figure` is the fee's own in its table, in gold unless `silver`; `care` is paid for each patient's day. */
/** @typedef {import("./caster-market.mjs").Request & {buyerUuid: string, job: string, count: number, days?: number, feeGp?: number | null, about?: string}} JobRequest `feeGp` is a Judge's own. */

/** Silver pieces in a gold piece. */
const SILVER_PER_GP = 10;

const RANKS = Object.freeze(["1", "2", "3"]);
/** @type {readonly Job[]} */
const JOBS = Object.freeze([
  { job: "copy", table: "careProse", figure: "copySp", silver: true },
  { job: "translate", table: "writerProse", figure: "translateGp" },
  ...[...RANKS, "4"].map((rank) => ({ job: `writer${rank}`, table: "writerProse", figure: `writer${rank}Gp` })),
  ...RANKS.map((rank) => ({ job: `healer${rank}`, table: "careProse", figure: `healer${rank}Gp`, care: true })),
]);

/** @type {(key: string, data?: Record<string, string>) => string} */
const say = (key, data = {}) => game.i18n.format(`${LANG}.jobs.${key}`, data);
const printed = (/** @type {string} */ table) => /** @type {Record<string, unknown> | null} */ (optTable("availability", table));

/**
 * The jobs a market can be asked for, each with its fee; none where the pages are not imported.
 * @returns {(Job & {feeGp: number})[]}
 */
export const jobsNow = () => JOBS.flatMap((job) => {
  const { [job.figure]: fee } = printed(job.table) ?? {};
  return typeof fee === "number" ? [{ ...job, feeGp: job.silver ? fee / SILVER_PER_GP : fee }] : [];
});

const whole = (/** @type {unknown} */ typed) => Math.max(1, Math.floor(Number(typed)) || 1);

/**
 * Hire a job: take the fee, and post what it buys.
 * @param {MarketTurn<JobRequest>} turn
 * @returns {Promise<Answer>}
 */
async function writeHire({ location, request: { buyerUuid, job, count: asked, days: long, feeGp = null, about = "", requestUserId = null, resolutionId = "" }, save }) {
  const { person: buyer, refusal } = await personHere(location, buyerUuid, requestUserId);
  if (!buyer) return refusal;
  if (resolutionId && location.system.market?.marketLog.some(({ ref }) => ref === resolutionId)) return err("duplicate");
  const row = jobsNow().find((known) => known.job === job);
  if (!row) return printedError("careProse");
  const judge = judgeDeclares(requestUserId);
  const [count, days] = [whole(asked), row.care ? whole(long) : 1];
  const fee = judge && feeGp !== null && feeGp >= 0 ? feeGp : serviceGp(buyer, row.feeGp);
  const totalGp = Math.round(fee * count * days * 100) / 100;
  const name = say(`job.${job}`);
  const paid = await adapter.spendGold(/** @type {never} */ (buyer), totalGp, name, /** @type {never} */ ({ to: location, at: location, within: location, judge }));
  if (!paid) return err("insufficientGold");
  const work = say(row.care ? "careWork" : "pageWork", { n: String(count), days: String(days), fee: gpText(fee) });
  await save({}, [{ type: "job", note: `${buyer.name}: ${name}, ${work} = ${gpText(totalGp)}gp`, actorUuid: buyer.uuid, gp: -totalGp }]);
  const esc = foundry.utils.escapeHTML;
  const lines = [`<strong>${say("line", { buyer: esc(buyer.name), name, total: gpText(totalGp) })}</strong>`, `${work}${about ? `: ${esc(about)}` : ""}`];
  const { careDie } = printed("careProse") ?? {};
  if (row.care && typeof careDie === "string") {
    const roll = await new Roll(`${days}${careDie.slice(careDie.indexOf("d"))}`).evaluate();
    lines.push(say("heals", { dice: roll.formula, total: String(roll.total) }));
  }
  await postCard(location, buyer, lines.join("<br>"));
  return { ok: true, totalGp };
}

defineActs({
  "marketsJobs.hire": { rules: TRADE, writes: traderIn("buyerUuid"), run: writeHire },
});

/** Ask for a job's act (`hire`) from any seat. */
export const performJobs = pressOf("marketsJobs");
