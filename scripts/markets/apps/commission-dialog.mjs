/* global game, ui, foundry */
/**
 * The commission question — have an item built (RR §IV.11): pick the buyer, the
 * quantity, and the worker; the plan (days and wages) previews live from
 * the imported Wage and Construction Rates row.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { performCommission } from "../engine/imports.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { commissionPlan } from "../rules/commissions.mjs";
import { toGp } from "../rules/pricing.mjs";
import { isMissingRow, optTable } from "../../lib/tables.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { marketSets } from "../rules.mjs";
import { askMarketForm } from "./market-form.mjs";
import { awayRule } from "../engine/why-not.mjs";
import { passedBy } from "../../lib/greyed.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

/** What the commission template renders: the item, the listed buyers and the workers with their plans. */
function commissionContext(item, buyer) {
  const buyers = actingActors().map((a) => ({ id: a.uuid, name: a.name, selected: a.uuid === buyer?.uuid }));
  if (buyers.every((b) => !b.selected) && buyers[0]) buyers[0].selected = true;
  const workers = (optTable("construction", "wageAndConstructionRates")?.rows ?? []).filter((r) => !isMissingRow(r)).map((row) => {
    const plan = commissionPlan({ costCp: Math.round(item.costGp * 100), rateRow: row });
    return {
      id: row.worker,
      label: game.i18n.localize(`${LANG}.commissions.worker.${row.worker}`),
      planLine: plan
        ? plan.wagesCp == null
          ? game.i18n.format(`${LANG}.commissions.planLineNoWages`, { days: plan.days })
          : game.i18n.format(`${LANG}.commissions.planLine`, { days: plan.days, wages: toGp(plan.wagesCp) })
        : "",
    };
  });
  return { item, buyers, workers, noRates: !workers.length };
}

/**
 * Ask which worker builds the catalog row `item` at `location`, for `buyer` (the
 * acting trader, or null, which leaves the first listed buyer), and place the
 * commission on the answer.
 */
export async function openCommissionDialog(location, item, buyer = null) {
  await marketSets.commission.load();
  const context = commissionContext(item, buyer);
  const data = await askMarketForm({
    title: game.i18n.format(`${LANG}.commissions.title`, { name: item.name, location: location.name }),
    template: `modules/${MODULE_ID}/templates/markets/commission-dialog.hbs`,
    context,
    label: game.i18n.localize(`${LANG}.commissions.submit`),
    icon: "fas fa-hammer",
    disabled: context.noRates,
    why: ({ buyerUuid }) => awayRule(location, buyerUuid),
  });
  if (!data) return;
  const result = await performCommission(location, {
    buyerUuid: data.buyerUuid,
    itemName: item.name,
    sourceUuid: item.sourceUuid ?? "",
    qty: Number(data.qty) || 1,
    worker: data.worker,
    ...passedBy(data),
    resolutionId: foundry.utils.randomID(),
  });
  if (result?.error) {
    const text = refusalText(result.error, result);
    if (text) notifyGuidance("warn", text);
    return;
  }
  if (result?.ok) {
    ui.notifications.info(
      game.i18n.format(`${LANG}.commissions.placed`, { name: item.name, days: result.days, wages: result.wagesGp }),
    );
  }
}
