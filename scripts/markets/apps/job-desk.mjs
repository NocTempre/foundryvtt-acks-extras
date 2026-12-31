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
import { actorOfUuid, makeLoc, numOrNull } from "../../lib/util.mjs";
import { serviceGp } from "../engine/bargain.mjs";
import { jobsNow, performJobs } from "../engine/jobs.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { followBuyer } from "./buyer-follow.mjs";
import { awayRule } from "../engine/why-not.mjs";
import { askMarketForm } from "./market-form.mjs";

/** @typedef {{uuid: string, name: string}} Trader */
/** @typedef {{actor: Trader, render: () => unknown}} Sheet */

const loc = makeLoc(LANG);

/** Whether the pages the jobs' fees stand on are imported. */
export const hiresJobs = () => jobsNow().length > 0;

/**
 * A job's name and the fee this buyer pays for one.
 * @param {ReturnType<typeof jobsNow>[number]} job
 * @param {Trader | null} buyer
 */
const labelOf = ({ job, feeGp, care }, buyer) => loc(care ? "jobs.perPatient" : "jobs.perPage", { name: loc(`jobs.job.${job}`), gp: gpText(serviceGp(buyer, feeGp)) });

/**
 * Keep the works' fees, and the fee a Judge may type over, on the buyer and the work picked.
 * @param {HTMLElement} root
 */
function followFee(root) {
  const fee = /** @type {HTMLInputElement | null} */ (root.querySelector('[name="feeGp"]'));
  const work = /** @type {HTMLSelectElement | null} */ (root.querySelector('[name="job"]'));
  /** @type {Trader | null} */
  let payer = null;
  let shown = fee?.value ?? "";
  const fill = () => {
    if (!fee || (fee.value !== shown && fee.value !== "")) return;
    const job = jobsNow().find((known) => known.job === work?.value);
    shown = job ? gpText(serviceGp(payer, job.feeGp)) : "";
    fee.value = shown;
  };
  followBuyer(root, (buyer) => {
    payer = buyer;
    for (const job of jobsNow()) {
      const option = root.querySelector(`[name="job"] option[value="${job.job}"]`);
      if (option) option.textContent = labelOf(job, buyer);
    }
    if (document.activeElement !== fee) fill();
  });
  for (const control of [work, fee]) control?.addEventListener("change", fill);
}

/**
 * Ask what is to be done, and hire it.
 * @param {Sheet} sheet
 * @param {Trader | null} trader
 */
export async function hireJob(sheet, trader) {
  const { actor: market } = sheet;
  const data = /** @type {{buyerUuid: string, job: string, count: string, days: string, feeGp?: string, about: string, passes?: boolean} | null} */ (
    await askMarketForm({
      title: loc("jobs.title", { market: market.name }),
      template: `modules/${MODULE_ID}/templates/markets/job-hire.hbs`,
      context: {
        jobs: jobsNow().map((job) => ({ job: job.job, label: labelOf(job, trader) })),
        buyers: /** @type {Trader[]} */ (actingActors()).map(({ uuid, name }) => ({ id: uuid, name, selected: uuid === trader?.uuid })),
        isGM: game.user.isGM,
      },
      label: loc("jobs.hire"),
      icon: "fas fa-feather-pointed",
      wire: (root) => {
        followFee(root);
      },
      why: ({ buyerUuid }) => awayRule(market, buyerUuid),
    })
  );
  if (!data) return;
  const hired = jobsNow().find(({ job }) => job === data.job);
  const worked = hired ? gpText(serviceGp(actorOfUuid(data.buyerUuid), hired.feeGp)) : "";
  const feeGp = numOrNull(data.feeGp ?? "");
  const answer = await performJobs(market, "hire", { ...data, count: Number(data.count), days: Number(data.days), feeGp: feeGp === null || gpText(feeGp) === worked ? null : feeGp, about: data.about.trim(), resolutionId: foundry.utils.randomID() });
  if (!answer) return;
  if ("error" in answer) {
    const text = refusalText(String(answer.error), answer);
    if (text) notifyGuidance("warn", text);
    return;
  }
  ui.notifications.info(loc("jobs.hired"));
  sheet.render();
}
