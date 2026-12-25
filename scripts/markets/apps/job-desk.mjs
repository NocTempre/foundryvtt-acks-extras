// @ts-check
/* global foundry, game, ui */
/**
 * The Trade tab's "Hire by the job": the question of what work is wanted, for
 * whom and how much of it, and the hire (`engine/jobs.mjs`).
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { makeLoc, numOrNull } from "../../lib/util.mjs";
import { jobsNow, performJobs } from "../engine/jobs.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { askMarketForm } from "./market-form.mjs";

/** @typedef {{uuid: string, name: string}} Trader */
/** @typedef {{actor: Trader, render: () => unknown}} Sheet */

const loc = makeLoc(LANG);

/** Whether the pages the jobs' fees stand on are imported. */
export const hiresJobs = () => jobsNow().length > 0;

/**
 * Ask what is to be done, and hire it.
 * @param {Sheet} sheet
 * @param {Trader | null} trader
 */
export async function hireJob(sheet, trader) {
  const { actor: market } = sheet;
  const data = /** @type {{buyerUuid: string, job: string, count: string, days: string, feeGp?: string, about: string} | null} */ (
    await askMarketForm({
      title: loc("jobs.title", { market: market.name }),
      template: `modules/${MODULE_ID}/templates/markets/job-hire.hbs`,
      context: {
        jobs: jobsNow().map(({ job, feeGp, care }) => ({ job, label: loc(care ? "jobs.perPatient" : "jobs.perPage", { name: loc(`jobs.job.${job}`), gp: gpText(feeGp) }) })),
        buyers: /** @type {Trader[]} */ (actingActors()).map(({ uuid, name }) => ({ id: uuid, name, selected: uuid === trader?.uuid })),
        isGM: game.user.isGM,
      },
      label: loc("jobs.hire"),
      icon: "fas fa-feather-pointed",
    })
  );
  if (!data) return;
  const answer = await performJobs(market, "hire", { ...data, count: Number(data.count), days: Number(data.days), feeGp: numOrNull(data.feeGp ?? ""), about: data.about.trim(), resolutionId: foundry.utils.randomID() });
  if (!answer) return;
  if ("error" in answer) {
    const text = refusalText(String(answer.error), answer);
    if (text) notifyGuidance("warn", text);
    return;
  }
  ui.notifications.info(loc("jobs.hired"));
  sheet.render();
}
