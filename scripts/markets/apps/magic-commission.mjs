// @ts-check
/**
 * The magic item commission's question (JJ 131), opened from a magic good's
 * hammer, and the rows the Trade tab lists its orders by.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { pickOne } from "../../lib/ask.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { mayEditThrows } from "../../lib/throw-dialog.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { daysUntil } from "../../lib/world-time.mjs";
import { enchanterRule, enchantersFor, performEnchanting } from "../engine/magic-commission.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { buildCatalog } from "../engine/trade.mjs";
import { marketSets } from "../rules.mjs";
import { enchantPlan } from "../rules/magic-commission.mjs";
import { askFigures, typedOver } from "./figures-form.mjs";
import { awayRule } from "../engine/why-not.mjs";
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
  const casters = enchantersFor(item, game.user.isGM);
  if (!casters) {
    notifyGuidance("warn", loc("enchanting.noFigures"));
    return;
  }
  if (!casters.length) {
    notifyGuidance("warn", refusalText("noEnchanter"));
    return;
  }
  const costCp = Math.round(item.costGp * 100);
  const options = casters.flatMap((row) => {
    const plan = enchantPlan({ costCp, row, harder: 0, ownComponents: false });
    return plan ? [{ level: row.level, label: loc("enchanting.caster", { level: row.level, days: plan.days, target: plan.target }) }] : [];
  });
  const data = /** @type {{buyerUuid: string, level?: number, harder?: number, ownComponents?: boolean, passes?: boolean} | null} */ (
    await askMarketForm({
      title: loc("enchanting.title", { name: item.name, location: sheet.actor.name }),
      template: `modules/${MODULE_ID}/templates/markets/magic-commission.hbs`,
      context: {
        item,
        buyers: /** @type {Named[]} */ (actingActors()).map(({ uuid, name }) => ({ id: uuid, name, selected: uuid === trader?.uuid })),
        options,
        casterTip: citeOf("magicResearch", "researchLadder"),
        costTip: citeOf("magicItems", "commissionProse"),
      },
      label: loc("enchanting.submit"),
      icon: "fas fa-wand-magic-sparkles",
      disabled: !options.length,
      why: ({ buyerUuid }) => awayRule(sheet.actor, buyerUuid) ?? enchanterRule(sheet.actor),
    })
  );
  if (!data) return;
  const request = { buyerUuid: data.buyerUuid, itemName: item.name, sourceUuid: item.sourceUuid ?? "", level: Number(data.level), harder: Number(data.harder) || 0, ownComponents: Boolean(data.ownComponents), passes: data.passes, resolutionId: foundry.utils.randomID() };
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
      editable: !made && mayEditThrows(game.user),
      level: loc("enchanting.level", { level }),
      target: `${target}+`,
      owedGp: researchCp / 100,
      status: made ? loc("enchanting.waiting") : loc("imports.etaDays", { days: Math.max(0, daysUntil(completionTime)) }),
    }));
}

/**
 * The board over a waiting order's throw, days and price; what was changed is written.
 * @param {Sheet} sheet
 * @param {string} id
 */
async function adjust(sheet, id) {
  const order = sheet.actor.system.market.goods.enchanting.find((row) => row.id === id);
  if (!order) return;
  const worked = { target: order.target, days: Math.max(0, daysUntil(order.completionTime)), researchGp: order.researchCp / 100 };
  const typed = await askFigures({
    title: order.itemName,
    label: loc("enchanting.adjust"),
    icon: "fas fa-floppy-disk",
    hint: loc("enchanting.adjustHint"),
    fields: [
      { name: "target", label: loc("enchanting.throw"), type: "number", min: 0, value: worked.target },
      { name: "days", label: loc("enchanting.daysLeft"), type: "number", min: 0, value: worked.days },
      { name: "researchGp", label: loc("enchanting.stillToPay"), type: "number", min: 0, value: worked.researchGp },
    ],
  });
  if (!typed) return;
  /** @type {Array<[string, number]>} */
  const changed = Object.entries(worked).flatMap(([key, value]) => {
    const now = typedOver(typed[key]);
    return now === null || now === value ? [] : [[key, now]];
  });
  /** @type {Record<string, unknown>} */
  const request = { id, ...Object.fromEntries(changed) };
  if (changed.length) await act(sheet, "adjust", request, () => "");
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
  async marketsAdjustMagic(_event, target) {
    await adjust(this, target.dataset["id"] ?? "");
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
