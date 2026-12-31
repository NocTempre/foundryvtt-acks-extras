// @ts-check
/**
 * The market's short questions, all in one form: what begins a holding, and the
 * board a right click opens over a day's or a trade's figures, each field
 * filled in with what was worked out.
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { mayEditThrows } from "../../lib/throw-dialog.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { dayOfWorldTime } from "../../lib/world-time.mjs";
import { standingFor, tripsOf } from "../engine/carriage.mjs";
import { marketKnownTo } from "../engine/known-market.mjs";
import { merchandiseFor } from "../engine/merchandise.mjs";
import { solicitDay } from "../engine/trade-terms.mjs";
import { ventureFor } from "../engine/ventures.mjs";
import { stayOwed, stayStart } from "../rules/stay.mjs";
import { askMarketForm } from "./market-form.mjs";

const loc = makeLoc(LANG);
const CP_PER_GP = 100;

/**
 * @typedef {{name: string, label: string, type?: string, value?: string | number, tip?: string, min?: number | string, options?: Array<{value: string | number, label: string}>, check?: boolean}} Field
 * @typedef {Record<string, string | number | boolean | null | undefined>} Answers
 * @typedef {{title: string, fields: Field[], hint: string, label: string, icon: string, why?: (values: Record<string, unknown>) => {error: string} | null}} Question
 * @typedef {import("./carriage-desk.mjs").Place} Place
 * @typedef {import("./venture-entry.mjs").Holder} Holder
 * @typedef {{cls: number, imp: number}} Standing
 */

/**
 * Ask a few figures in one form.
 * @param {Question} question
 * @returns {Promise<Answers | null>}
 */
export async function askFigures({ title, fields, hint, label, icon, why }) {
  return /** @type {Answers | null} */ (await askMarketForm({ title, template: `modules/${MODULE_ID}/templates/markets/figures-form.hbs`, context: { fields, hint }, label, icon, ...(why && { why }) }));
}

/**
 * A figure typed over a worked one, or null where the field was left blank.
 * @param {unknown} value
 * @returns {number | null}
 */
export const typedOver = (value) => (value === null || value === undefined || value === "" ? null : Number(value));

/**
 * Where a day of soliciting, or of asking for a trip, would stand as things are, null where that cannot be worked out.
 * @param {Place} place
 * @param {Holder} trader
 * @param {{category?: string, tripId?: string}} day
 * @returns {Standing | null}
 */
function standingOf(place, trader, { category = "", tripId = "" }) {
  const [location, actor] = [/** @type {never} */ (place), /** @type {never} */ (trader)];
  /** @type {unknown} */
  const venture = ventureFor(location, actor);
  if (!venture) return null;
  const known = marketKnownTo(location, actor);
  const trip = tripsOf(place).find(({ id }) => id === tripId);
  if (trip) return standingFor(location, trip, { actor, venture: /** @type {never} */ (venture), known });
  const good = merchandiseFor(category);
  return good ? solicitDay(location, actor, { good: /** @type {never} */ (good), venture: /** @type {never} */ (venture), known }).at : null;
}

/**
 * The board over a day of work in the market: the class and impact it is asked at.
 * @param {Place} place
 * @param {Holder} trader
 * @param {{category?: string, tripId?: string}} day
 * @returns {Promise<{useClass?: number, useImpact?: number} | null>} what a hand changed, or null when the day is not to be posted
 */
export async function askDay(place, trader, day) {
  const at = standingOf(place, trader, day);
  if (!at || !mayEditThrows(game.user)) return {};
  const page = citeOf("mercantile", day.tripId ? "carriageImpactProse" : "impactProse") ?? "";
  const answers = await askFigures({
    title: loc("board.day"), label: loc("board.post"), icon: "fas fa-bullhorn", hint: [loc("board.dayHint"), page].filter(Boolean).join(" · "),
    fields: [
      { name: "useImpact", label: loc("ventures.desk.impact"), type: "number", min: 0, value: at.imp },
      { name: "useClass", label: loc("trade.marketClass"), type: "number", min: 1, value: at.cls },
    ],
  });
  if (!answers) return null;
  const [useImpact, useClass] = [typedOver(answers["useImpact"]), typedOver(answers["useClass"])];
  return { ...(useImpact === null || useImpact === at.imp ? {} : { useImpact }), ...(useClass === null || useClass === at.cls ? {} : { useClass }) };
}

/**
 * The board over a trade: the price a stone.
 * @param {number} workedCp
 * @returns {Promise<{unitGp?: number} | null>} what a hand changed, or null when nothing is to be traded
 */
export async function askTrade(workedCp) {
  if (!mayEditThrows(game.user)) return {};
  const worked = workedCp / CP_PER_GP;
  const answers = await askFigures({
    title: loc("board.trade"), label: loc("board.tradeNow"), icon: "fas fa-scale-balanced", hint: loc("board.tradeHint", { gp: gpLabel(worked) }),
    fields: [{ name: "unitGp", label: loc("goods.col.price"), type: "number", min: 0, value: worked }],
  });
  if (!answers) return null;
  const typed = typedOver(answers["unitGp"]);
  return typed === null || typed === worked ? {} : { unitGp: typed };
}

/**
 * The board over leaving a market: what the stay costs.
 * @param {Place} place
 * @param {Holder} trader
 * @returns {Promise<{stayGp?: number} | null>} what a hand changed, or null when the party stays
 */
export async function askStay(place, trader) {
  /** @type {unknown} */
  const found = ventureFor(/** @type {never} */ (place), /** @type {never} */ (trader));
  const visit = /** @type {{stayCpPerDay: number, staySettled: boolean, enteredTime: number, stayFromTime?: number | null} | undefined} */ (found);
  if (!visit || visit.staySettled || !mayEditThrows(game.user)) return {};
  const owed = stayOwed({ cpPerDay: visit.stayCpPerDay, arrivalDay: dayOfWorldTime(stayStart(visit)), departureDay: dayOfWorldTime(game.time.worldTime) });
  const worked = owed.cp / CP_PER_GP;
  const answers = await askFigures({
    title: loc("ventures.leave"), label: loc("ventures.leave"), icon: "fas fa-door-closed", hint: loc("ventures.leaveHintStay", { gp: gpLabel(worked), days: owed.days }),
    fields: [{ name: "stayGp", label: loc("ventures.stayGp"), type: "number", min: 0, value: worked }],
  });
  if (!answers) return null;
  const typed = typedOver(answers["stayGp"]);
  return typed === null || typed === worked ? {} : { stayGp: typed };
}
