// @ts-check
/**
 * The Trade tab's Spellcasting section: the castings the market has left today
 * by kind and level, each opening the hire question; a character's day of
 * selling their own; and the perpetual spells the market sustains. The month's
 * castings are rolled when the section is first drawn.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { mayEditThrows } from "../../lib/throw-dialog.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { daysUntil } from "../../lib/world-time.mjs";
import { slotsOfSystem } from "../../magic/repertoire.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { hirePrice, otherFaithTimes, performSpells, sellingFigures, serviceName, serviceRows, servicesAt, servicesDue } from "../engine/spell-services.mjs";
import { marketMonthStart } from "../engine/trade.mjs";
import { typedOver } from "./figures-form.mjs";
import { askMarketForm } from "./market-form.mjs";

const loc = makeLoc(LANG);

/**
 * @typedef {import("../engine/spell-services.mjs").SpellState} SpellState
 * @typedef {{uuid: string, name: string, isOwner: boolean, system: {marketClass: number | null, market: {goods: {spells: SpellState}}}}} Market
 * @typedef {{uuid: string, name: string, isOwner: boolean, system: {spells?: object}}} Trader
 * @typedef {{element: HTMLElement, actor: Market, render: () => unknown, _spellsAsked?: string, _spellBusy?: boolean}} SpellSheet
 * @typedef {ReturnType<typeof servicesAt>[number]} Service
 */

/** The kinds of caster, in the order the section lists them. */
const KINDS = Object.freeze(["divine", "arcane"]);

/** @type {(...parts: Array<string | null>) => string} */
const tip = (...parts) => parts.filter(Boolean).join(" · ");

/**
 * One figure of the grid: the castings left, the fee, and where each came from.
 * @param {Service} service
 * @returns {object}
 */
function cellOf({ service, kind, level, left, total, detail, costGp }) {
  const name = serviceName({ kind, level });
  return {
    service,
    left,
    none: total === 0,
    costGp,
    label: loc("spells.hireAria", { name, left, gp: costGp }),
    tip: tip(loc("spells.countTip", { total, detail }), loc("spells.feeTip", { gp: costGp }), citeOf("availability", "spellAvailability")),
  };
}

/**
 * What the section draws, or null where no services are imported. A player reads the days and spells of the characters they own.
 * @param {SpellSheet} sheet
 * @param {Trader | null} trader the acting trader
 * @param {boolean} isGM
 * @returns {object | null}
 */
export function spellDesk(sheet, trader, isGM) {
  if (!serviceRows().length) return null;
  const { actor: place } = sheet;
  const { days, perpetual } = place.system.market.goods.spells;
  /** @type {(uuid: string) => boolean} */
  const mine = (uuid) => isGM || actingActors().some((actor) => actor.uuid === uuid);
  const services = servicesAt(place);
  const feeCite = citeOf("availability", "perpetualSpellFees");
  return {
    levels: [...new Set(services.map(({ level }) => level))],
    kinds: KINDS.map((kind) => ({ label: loc(`spells.kind.${kind}`), cells: services.filter((row) => row.kind === kind).map(cellOf) })),
    rolled: services.length > 0,
    canRoll: place.isOwner,
    busy: Boolean(sheet._spellBusy),
    canSell: Boolean(trader && sellingFigures() && slotsOfSystem(trader.system.spells) && days.every(({ actorUuid }) => actorUuid !== trader.uuid)),
    sellTip: tip(loc("spells.sellHint"), citeOf("availability", "spellSellingProse")),
    selling: days.filter(({ actorUuid }) => mine(actorUuid)).map(({ actorUuid, kind, resolveTime }) =>
      loc("spells.selling", { name: actorOfUuid(actorUuid)?.name ?? "", kind: loc(`spells.kind.${kind}`), days: Math.max(0, daysUntil(resolveTime)) }),
    ),
    perpetual: perpetual.filter(({ buyerUuid }) => mine(buyerUuid)).map(({ id, buyerUuid, spell, qty, monthlyCp, nextDueTime, owedCp }) => ({
      id,
      spell: qty > 1 ? `${spell} × ${qty}` : spell,
      buyerName: actorOfUuid(buyerUuid)?.name ?? "",
      monthlyGp: monthlyCp / 100,
      monthlyTip: tip(loc("spells.monthlyTip", { qty }), feeCite),
      dueDays: Math.max(0, daysUntil(nextDueTime)),
      owedGp: owedCp / 100,
    })),
  };
}

/**
 * Run a spell write and redraw, showing a refusal's words.
 * @param {SpellSheet} sheet
 * @param {Parameters<typeof performSpells>[1]} write
 * @param {object} [request]
 * @param {string} [done] the line shown when it lands
 */
async function act(sheet, write, request = {}, done = "") {
  const answer = await performSpells(sheet.actor, write, request);
  if (!answer) return;
  if ("error" in answer) {
    const text = refusalText(String(answer.error), answer);
    if (text) notifyGuidance("warn", text);
    return;
  }
  if (done) ui.notifications.info(done);
  sheet.render();
}

/**
 * Roll the month's castings, or roll them again for the place's owner.
 * @param {SpellSheet} sheet
 * @param {{force?: boolean}} [request]
 */
async function roll(sheet, request) {
  if (sheet._spellBusy) return;
  sheet._spellBusy = true;
  try {
    await act(sheet, "stock", request);
  } finally {
    sheet._spellBusy = false;
  }
}

/** @type {(trader: Trader | null) => Array<{id: string, name: string, selected: boolean}>} */
const buyersFor = (trader) => /** @type {Trader[]} */ (actingActors()).map(({ uuid, name }) => ({ id: uuid, name, selected: uuid === trader?.uuid }));

/**
 * Ask who hires a service, for which spell and how it is paid, and hire it.
 * @param {SpellSheet} sheet
 * @param {Service} service
 * @param {Trader | null} trader
 */
async function hire(sheet, service, trader) {
  const once = hirePrice(service, { times: 1, perpetual: false });
  const lasting = hirePrice(service, { times: 1, perpetual: true });
  const name = serviceName(service);
  const data = /** @type {{buyerUuid: string, spell?: string, qty?: number, pay?: string, doubled?: boolean, onceGp?: unknown, upfrontGp?: unknown, monthlyGp?: unknown} | null} */ (
    await askMarketForm({
      title: loc("spells.hireTitle", { market: sheet.actor.name }),
      template: `modules/${MODULE_ID}/templates/markets/spell-hire.hbs`,
      context: { name, editable: mayEditThrows(game.user), left: service.left, once, lasting, faith: service.kind === "divine" && otherFaithTimes() > 1 ? loc("spells.otherFaith", { times: otherFaithTimes() }) : "", buyers: buyersFor(trader), feeTip: citeOf("availability", "spellAvailability"), lastingTip: citeOf("availability", "perpetualSpellFees") },
      label: loc("spells.hire"),
      icon: "fas fa-wand-magic-sparkles",
    })
  );
  if (!data) return;
  const spell = data.spell?.trim() ?? "";
  const perpetual = data.pay === "perpetual";
  /** @type {(value: unknown, worked: number | undefined) => number | null} */
  const changed = (value, worked) => {
    const typed = typedOver(value);
    return typed !== null && typed !== worked ? typed : null;
  };
  const fees = perpetual ? { feeGp: changed(data.upfrontGp, lasting?.totalGp), monthlyGp: changed(data.monthlyGp, lasting?.monthlyGp) } : { feeGp: changed(data.onceGp, once?.totalGp) };
  const request = { ...fees, buyerUuid: data.buyerUuid, service: service.service, spell, qty: Number(data.qty) || 1, perpetual, doubled: Boolean(data.doubled), resolutionId: foundry.utils.randomID() };
  await act(sheet, "hire", request, loc("spells.hired", { name: spell || name }));
}

/**
 * Ask which kind of spells the trader sells, and post their day.
 * @param {SpellSheet} sheet
 * @param {Trader} trader
 */
async function sell(sheet, trader) {
  const { name, uuid } = trader;
  const data = /** @type {{kind?: string} | null} */ (
    await askMarketForm({
      title: loc("spells.sellTitle", { name, market: sheet.actor.name }),
      template: `modules/${MODULE_ID}/templates/markets/spell-sell.hbs`,
      context: { kinds: KINDS.map((id) => ({ id, label: loc(`spells.kind.${id}`) })) },
      label: loc("spells.sell"),
      icon: "fas fa-hand-sparkles",
    })
  );
  if (data?.kind) await act(sheet, "sell", { actorUuid: uuid, kind: data.kind, resolutionId: foundry.utils.randomID() }, loc("ventures.posted"));
}

/**
 * Wire the section after a render, and roll the month's castings once they are due, asked for once a month and market class.
 * @param {SpellSheet} sheet
 * @param {Trader | null} trader
 */
export function bindSpellDesk(sheet, trader) {
  const { actor: place, element } = sheet;
  /** @type {(work: Promise<unknown>) => void} */
  const run = (work) => {
    work.catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a market's spell services failed`, error);
    });
  };
  const desk = element.querySelector("[data-spell-desk]");
  if (!desk) return;
  const asked = `${marketMonthStart()} ${place.system.marketClass}`;
  if (sheet._spellsAsked !== asked && servicesDue(place)) {
    sheet._spellsAsked = asked;
    run(roll(sheet));
  }
  /** @type {(selector: string, act: (data: DOMStringMap) => Promise<unknown> | undefined) => void} */
  const on = (selector, press) => {
    for (const button of /** @type {NodeListOf<HTMLElement>} */ (desk.querySelectorAll(selector))) {
      button.addEventListener("click", () => {
        const work = press(button.dataset);
        if (work) run(work);
      });
    }
  };
  on("[data-spell-hire]", ({ spellHire }) => {
    const service = servicesAt(place).find((row) => row.service === spellHire);
    return service && hire(sheet, service, trader);
  });
  on("[data-spell-roll]", () => roll(sheet, { force: true }));
  on("[data-spell-sell]", () => (trader ? sell(sheet, trader) : undefined));
  on("[data-spell-pay]", ({ spellPay }) => act(sheet, "sustain", { id: spellPay, act: "pay" }));
  on("[data-spell-end]", ({ spellEnd }) => act(sheet, "sustain", { id: spellEnd, act: "end" }));
}
