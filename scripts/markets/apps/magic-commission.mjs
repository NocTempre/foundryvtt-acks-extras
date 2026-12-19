// @ts-check
/**
 * The magic item commission's question (JJ 131), opened from a magic good's
 * hammer, and the rows the Trade tab lists its orders by.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { pickOne } from "../../lib/ask.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { daysUntil } from "../../lib/world-time.mjs";
import { enchantersFor, enchantFigures, performEnchanting } from "../engine/magic-commission.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { buildCatalog } from "../engine/trade.mjs";
import { marketSets } from "../rules.mjs";
import { enchantPlan } from "../rules/magic-commission.mjs";
import { askMarketForm } from "./market-form.mjs";

const loc = makeLoc(LANG);

/**
 * @typedef {{uuid: string, name: string}} Named
 * @typedef {Named & {system: {market: {goods: {enchanting: import("../engine/magic-commission.mjs").Enchanting[]}}}}} Market
 * @typedef {{name: string, img: string, costGp: number, sourceUuid?: string, type?: string, flags?: object}} GoodRow
 * @typedef {{actor: Market, render: () => unknown}} Sheet
 */

/**
 * Run a commission's write and redraw, showing a refusal's words.
 * @param {Sheet} sheet
 * @param {string} write
 * @param {object} request
 * @param {(answer: Record<string, unknown>) => string} done the line shown when it lands
 */
async function act(sheet, write, request, done) {
  const answer = await performEnchanting(sheet.actor, write, request);
  if (!answer) return;
  if ("error" in answer) {
    const text = refusalText(String(answer.error), answer);
    if (text) notifyGuidance("warn", text);
    return;
  }
  const line = done(answer);
  if (line) ui.notifications.info(line);
  sheet.render();
}

/**
 * Ask who commissions the good, from which caster, and order it.
 * @param {Sheet} sheet
 * @param {GoodRow} item the catalogue's row
 * @param {Named | null} trader the acting trader
 */
export async function openMagicCommission(sheet, item, trader) {
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["commission"]).load();
  const figures = enchantFigures();
  const casters = enchantersFor(sheet.actor, item, game.user.isGM);
  if (!casters || !figures) {
    notifyGuidance("warn", loc("enchanting.noFigures"));
    return;
  }
  if (!casters.length) {
    notifyGuidance("warn", refusalText("noEnchanter"));
    return;
  }
  const costCp = Math.round(item.costGp * 100);
  const options = casters.flatMap((row) => {
    const plan = enchantPlan({ costCp, row, rateCapGp: figures.rateCapGp, harder: 0, ownComponents: false });
    return plan ? [{ level: row.level, label: loc("enchanting.caster", { level: row.level, days: plan.days, target: plan.target }) }] : [];
  });
  const data = /** @type {{buyerUuid: string, level?: number, harder?: number, ownComponents?: boolean} | null} */ (
    await askMarketForm({
      title: loc("enchanting.title", { name: item.name, location: sheet.actor.name }),
      template: `modules/${MODULE_ID}/templates/markets/magic-commission.hbs`,
      context: {
        item,
        buyers: /** @type {Named[]} */ (actingActors()).map(({ uuid, name }) => ({ id: uuid, name, selected: uuid === trader?.uuid })),
        options,
        casterTip: citeOf("construction", "researchByLevel"),
        costTip: citeOf("magicItems", "commissionProse"),
      },
      label: loc("enchanting.submit"),
      icon: "fas fa-wand-magic-sparkles",
      disabled: !options.length,
    })
  );
  if (!data) return;
  const request = { buyerUuid: data.buyerUuid, itemName: item.name, sourceUuid: item.sourceUuid ?? "", level: Number(data.level), harder: Number(data.harder) || 0, ownComponents: Boolean(data.ownComponents), resolutionId: foundry.utils.randomID() };
  await act(sheet, "order", request, ({ days, gp }) => loc("enchanting.placed", { name: item.name, days: String(days), gp: String(gp) }));
}

/**
 * Pick a magic item this world knows and commission it, where the shop lists only the items the market holds.
 * @param {Sheet} sheet
 * @param {Named | null} trader
 */
export async function pickMagicCommission(sheet, trader) {
  const catalogue = /** @type {Array<GoodRow & {magic: boolean, held?: boolean}>} */ (await buildCatalog(/** @type {never} */ (sheet.actor)));
  const goods = catalogue.filter(({ magic, held }) => magic && !held);
  const picked = await pickOne({
    title: loc("enchanting.pick"),
    label: loc("trade.item"),
    options: goods.map(({ name, costGp }, index) => ({ value: String(index), label: `${name} (${costGp}gp)` })),
    okLabel: loc("enchanting.submit"),
  });
  const good = picked === null ? undefined : goods[Number(picked)];
  if (good) await openMagicCommission(sheet, good, trader);
}

/**
 * The orders as the Trade tab lists them: a Judge reads every one, a player those of the characters they own.
 * @param {Market} place
 * @param {boolean} isGM
 * @returns {object[]}
 */
export function enchantingRows(place, isGM) {
  const own = new Set(/** @type {Named[]} */ (actingActors()).map(({ uuid }) => uuid));
  return place.system.market.goods.enchanting
    .filter(({ buyerUuid }) => isGM || own.has(buyerUuid))
    .map(({ id, buyerUuid, itemName, level, target, researchCp, completionTime, made }) => ({
      id,
      itemName,
      buyerName: /** @type {Named | null} */ (actorOfUuid(buyerUuid))?.name ?? "",
      made,
      level: loc("enchanting.level", { level }),
      target: `${target}+`,
      owedGp: researchCp / 100,
      status: made ? loc("enchanting.waiting") : loc("imports.etaDays", { days: Math.max(0, daysUntil(completionTime)) }),
    }));
}

/** The Trade tab's actions on an order, invoked with the sheet as `this`. */
export const ENCHANTING_ACTIONS = {
  /**
   * @this {Sheet}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  async marketsCollectMagic(_event, target) {
    await act(this, "collect", { id: target.dataset["id"] }, () => "");
  },
  /**
   * @this {Sheet}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  async marketsDropMagic(_event, target) {
    await act(this, "drop", { id: target.dataset["id"] }, () => "");
  },
};
