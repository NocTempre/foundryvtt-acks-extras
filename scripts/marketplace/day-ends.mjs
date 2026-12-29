// @ts-check
/**
 * A day's work ends with the working day, and may take no game time at all.
 *
 * The module posts a day's work with an end 24 hours on, and settles it when
 * the clock passes that. This gives each day, as it is written, the end
 * `day-end-logic.mjs` works out: sunset under Calendaria, else eight hours on.
 * The world's setting may instead end a day as it is posted, and settle it at
 * once, or leave the whole day as it is.
 *
 * The end is set in the `preUpdateActor` hook, which runs on the one client
 * that writes the market, before the row leaves it: the module's own sweep,
 * desk and party clocks then read it like any other.
 */
import { automated } from "../lib/automations.mjs";
import { LANG, MODULE_ID } from "./constants.mjs";
import * as season from "../formation/season.mjs";
import * as util from "../lib/util.mjs";
import { processImports } from "../markets/engine/imports.mjs";
import * as known from "../markets/engine/known-market.mjs";
import { serializeMarketWrite } from "../markets/engine/market-writes.mjs";
import * as merch from "../markets/engine/merchandise.mjs";
import * as printed from "../markets/engine/printed.mjs";
import * as receipt from "../markets/engine/receipt.mjs";
import * as terms from "../markets/engine/trade-terms.mjs";
import * as trade from "../markets/engine/trade.mjs";
import * as arbitrage from "../markets/rules/arbitrage.mjs";
import { isMarket, marketReady } from "./places.mjs";
import { askRoll, asksWindow, situational } from "./roll-window.mjs";
import { SWITCHES, getSetting } from "./settings.mjs";
import { misfiledSolicits, shiftedPrice, stampDays, sunsetFinder } from "./day-end-logic.mjs";

const plain = (/** @type {any} */ rows) => (rows ?? []).map((/** @type {any} */ r) => r?.toObject?.() ?? foundry.utils.deepClone(r));
const now = () => Math.floor(game.time.worldTime);
const report = (/** @type {any} */ what) => (/** @type {any} */ err) => { console.error(`${MODULE_ID} | ${what}`, err); };

/** Whether a day's work ends as the markets feature has it, a day on: this file then leaves it alone. */
const wholeDays = () => getSetting(SWITCHES.workTime) === "off";
/** Whether market work waits for the clock. */
const workWaits = () => getSetting(SWITCHES.workTime) !== "now";

/** The seconds the calendar counts in. */
function units() {
  const d = game.time.calendar?.days;
  const minute = Number(d?.secondsPerMinute) || 60;
  const hour = minute * (Number(d?.minutesPerHour) || 60);
  return { minute, hour, day: hour * (Number(d?.hoursPerDay) || 24) };
}

/** Whether Calendaria keeps this world's calendar, and so knows when the sun sets. */
export const knowsSunset = () => Boolean(game.modules.get("calendaria")?.active) && typeof (/** @type {any} */ (game.time.calendar)?.sunset) === "function";

/** The clock `day-end-logic.mjs` reads. */
function workClock() {
  const { minute, hour, day } = units();
  /** @type {any} */
  const clock = { day, hour, dawn: 0, sunsetAfter: null };
  if (!knowsSunset()) return clock;
  try {
    /** @type {any} */
    const calendar = game.time.calendar;
    const componentsOf = (/** @type {any} */ t) => calendar.timeToComponents(t);
    const t = now();
    const c = componentsOf(t);
    clock.dawn = (((t - (c.hour * hour + c.minute * minute + (c.second ?? 0))) % day) + day) % day;
    // The sun as the scene's climate zone has it today, carried to the days ahead.
    const today = Number(/** @type {any} */ (globalThis).CALENDARIA?.api?.getSunset?.());
    const drift = Number.isFinite(today) ? today - Number(calendar.sunset(c)) : 0;
    clock.sunsetAfter = sunsetFinder({ componentsOf, sunsetOf: (/** @type {any} */ one) => Number(calendar.sunset(one)) + (Number.isFinite(drift) ? drift : 0), hour, minute, day });
  } catch (error) {
    report("reading the calendar's sunset")(error);
  }
  return clock;
}

/** Give each day about to be written its end. */
function stampChanges(/** @type {any} */ market, /** @type {any} */ changes, /** @type {any} */ options) {
  if (options.acksExtrasMarketplaceBookmark || wholeDays() || !isMarket(market)) return;
  const goods = changes.system?.market?.goods;
  if (!goods) return;
  const old = market.system.market.goods;
  const spellRows = Array.isArray(goods.spells?.days) ? goods.spells.days : null;
  const rows = Array.isArray(goods.actions) ? goods.actions : null;
  const wait = workWaits();
  // Goods still being carried to and fro hold nobody at the quay, either.
  if (!wait && Array.isArray(goods.ventures)) for (const v of goods.ventures) if (v.loadedDay != null) v.loadedDay = null;
  if (!rows && !spellRows) return;
  const o = { now: now(), clock: workClock(), wait };
  let moved = false;
  if (rows) moved = stampDays(old.actions, rows, { ...o, others: spellRows ?? old.spells?.days ?? [] }) || moved;
  if (spellRows) moved = stampDays(old.spells?.days, spellRows, { ...o, others: rows ?? old.actions ?? [] }) || moved;
  if (moved && !wait) options.acksExtrasMarketplaceSettle = true;
}

/** One good's price this month, rolled as the module rolls it, with the Judge's modifier on the die. */
async function rollPrice(/** @type {any} */ location, /** @type {any} */ category, /** @type {any} */ month, bonus = 0) {
  const goods = location.system.market.goods;
  const marketClass = location.system.marketClass;
  /** @type {any} */
  const shifts = printed.priceShifts();
  /** @type {any} */
  const good = merch.merchandiseFor(category);
  if (marketClass == null || !shifts || !good) return null;
  const grain = category === "grainVegetables";
  const sown = grain ? (season.worldSeason()?.key ?? null) : null;
  const roll = await new Roll(shifts.stepDie).evaluate();
  const rolled = roll.total + bonus;
  const { priceCp, steps } = arbitrage.merchMarketPriceCp(/** @type {any} */ ({
    basePriceCp: Math.round((Number(good.pricePerStoneGp) || 0) * 100), stepCp: Math.max(1, Math.round((Number(good.priceStepGp) || 0) * 100)),
    rolled, dm: merch.demandFor(goods, category), marketClass, grain, season: sown, ...shifts,
  }));
  const extra = bonus ? ` ${bonus > 0 ? "+" : "-"} ${Math.abs(bonus)}` : "";
  const row = { category, monthStartTime: month, priceCp, detail: `${shifts.stepDie} - ${shifts.stepLess}${extra}: ${rolled - shifts.stepLess} → ${steps >= 0 ? "+" : ""}${steps} steps${sown ? `, ${sown}` : ""}` };
  return { row, roll, good };
}

/**
 * The Judge rolls a good's price for the month ahead of any trader's asking, or
 * after a right click changes what was rolled.
 * @returns {Promise<boolean>} whether the price changed
 */
export async function rollMonthPrice(/** @type {any} */ location, /** @type {any} */ category, /** @type {any} */ event) {
  if (!game.user.isGM) return false;
  /** @type {any} */
  const good = merch.merchandiseFor(category);
  /** @type {any} */
  const shifts = printed.priceShifts();
  const month = trade.marketMonthStart(now());
  const stands = () => plain(location.system.market.goods.merchPrices).find((/** @type {any} */ p) => p.category === category && Number(p.monthStartTime) === month);
  const before = stands();
  // A month's roll stands: only a right click changes it.
  if (!good || !shifts || (before && !asksWindow(event))) return false;
  /** @type {(key: string, data?: any) => string} */
  const loc = (key, data) => game.i18n.format(`${LANG}.dayEnds.${key}`, data ?? {});
  const title = loc("priceTitle", { good: good.label, market: location.name });
  const asked = await askRoll({
    title, formula: before ? before.detail : `${shifts.stepDie} - ${shifts.stepLess}`, hint: loc(before ? "priceChangeHint" : "priceHint"), messageMode: "gm",
    ...(before ? { okLabel: loc("priceChange") } : {}),
  }, event);
  if (!asked) return false;
  const bonus = situational(asked.bonus);
  if (before && !bonus) return false;
  const made = await serializeMarketWrite(location, async () => {
    const standing = stands();
    const priced = standing ? { row: shiftedPrice(standing, bonus, Math.max(1, Math.round((Number(good.priceStepGp) || 0) * 100))) } : await rollPrice(location, category, month, bonus);
    if (!priced) return null;
    const rows = plain(location.system.market.goods.merchPrices).filter((/** @type {any} */ p) => !(p.category === category && Number(p.monthStartTime) === month));
    await location.update({ "system.market.goods.merchPrices": [...rows, priced.row] });
    return priced;
  });
  if (!made) return false;
  await made.roll?.toMessage({ speaker: { alias: location.name }, flavor: foundry.utils.escapeHTML(`${title}: ${made.row.detail} · ${made.row.priceCp / 100}gp`) }, { messageMode: asked.messageMode });
  return true;
}

/**
 * Settle the solicitations of a month's first day that the module would call
 * lost (`misfiledSolicits`), as it settles any other: the month's price rolled
 * where it is not yet, the stones opened, the log and the card. Runs inside the
 * market's write lane, ahead of the module's own sweep.
 */
async function settleFirstDay(/** @type {any} */ location) {
  const t = now();
  const { day } = units();
  const monthOf = (/** @type {any} */ time) => trade.marketMonthStart(time);
  const found = misfiledSolicits(location.system.market?.goods?.actions, { now: t, day, monthOf });
  if (!found.length) return 0;
  const goods = location.system.market.goods;
  const actions = plain(goods.actions);
  const merchPrices = plain(goods.merchPrices);
  const solicitations = plain(goods.solicitations);
  const log = plain(location.system.market.marketLog);
  const month = monthOf(t);
  /** @type {any} */
  const cards = [];
  let settled = 0;
  for (const { id } of found) {
    const action = actions.find((/** @type {any} */ a) => a.id === id);
    /** @type {any} */
    const actor = await util.actorAt(action.actorUuid);
    /** @type {any} */
    const good = merch.merchandiseFor(action.category);
    const key = { partyId: action.partyId, entrantUuid: action.entrantUuid ?? "" };
    const venture = plain(goods.ventures).find((/** @type {any} */ v) => v.partyId === key.partyId && (v.entrantUuid ?? "") === key.entrantUuid && v.monthStartTime === month);
    if (!actor || !good || !venture?.entered) continue;
    let price = merchPrices.find((/** @type {any} */ p) => p.category === action.category && Number(p.monthStartTime) === month);
    if (!price) {
      price = (await rollPrice(location, action.category, month))?.row;
      if (!price) continue;
      merchPrices.push(price);
    }
    action.status = "done";
    const use = { cls: action.useClass ?? null, imp: action.useImpact ?? null };
    const opened = terms.solicitDay(location, actor, { good, venture, known: known.marketKnownTo(location, actor, { at: action.postedTime }), use });
    const row = arbitrage.gatherDay({ solicitations, key, category: action.category, monthStart: month, opened });
    const gp = price.priceCp / 100;
    log.push({ time: t, type: "ventureSolicited", note: `${actor.name}: solicited ${action.category} (+${opened.gained} st @ ${gp}gp/st${opened.used === "base" ? "" : `; network: ${opened.used}`})`, actorUuid: actor.uuid, gp: 0 });
    const line = game.i18n.format("ACKS-MARKETS.ventures.solicitedLine", { name: actor.name, label: String(good.label) });
    const detail = game.i18n.format(`ACKS-MARKETS.ventures.${row.stones < 1 ? "solicitedPart" : "solicitedDetail"}`, { stones: String(row.stones), price: String(gp) });
    cards.push([actor, `<strong>${line}</strong><br>${detail}${opened.lines}`]);
    settled++;
  }
  if (!settled) return 0;
  await location.update({ "system.market.goods.actions": actions, "system.market.goods.merchPrices": merchPrices, "system.market.goods.solicitations": solicitations, "system.market.marketLog": log });
  for (const [actor, html] of cards) await receipt.postCard(location, actor, html);
  return settled;
}

/** Queue the first-day solicitations of a market on its write lane, where it has any. */
async function queueFirstDay(/** @type {any} */ location) {
  const waiting = (location.system.market?.goods?.actions ?? []).some((/** @type {any} */ a) => a.kind === "solicit" && a.status === "pending");
  if (!waiting && !location.getFlag(MODULE_ID, "parked")?.actions?.length) return;
  await marketReady(location);
  await serializeMarketWrite(location, () => settleFirstDay(location));
}

/** Settle everything due at a market now. */
async function settleNow(/** @type {any} */ location) {
  await queueFirstDay(location);
  await processImports(location);
}

const pendingLater = (/** @type {any} */ location) => {
  const goods = location.system.market?.goods;
  return [...(goods?.actions ?? []).filter((/** @type {any} */ a) => a.status === "pending"), ...(goods?.spells?.days ?? [])].some((r) => Number(r.resolveTime) > now());
};

/** With the clock's hold off, end every day still waiting at a market and settle it. */
async function release(/** @type {any} */ location) {
  if (!pendingLater(location)) return;
  await serializeMarketWrite(location, async () => {
    const goods = location.system.market.goods;
    const end = (/** @type {any} */ r) => ({ ...r, resolveTime: Math.min(Number(r.resolveTime), now()) });
    /** @type {any} */
    const update = { "system.market.goods.actions": plain(goods.actions).map((/** @type {any} */ r) => (r.status === "pending" ? end(r) : r)) };
    if (goods.spells?.days?.length) update["system.market.goods.spells.days"] = plain(goods.spells.days).map(end);
    await location.update(update);
  });
  await settleNow(location);
}

const markets = () => game.actors.filter(isMarket);
const primary = () => util.isPrimaryGM();

/** The setting changed: turned off, whatever waits is over. */
export async function onWorkTimeChanged(/** @type {any} */ value) {
  if (value !== "now" || !primary()) return;
  for (const location of markets()) await release(location).catch(report(`releasing ${location.name}`));
}

/** Registered at init, after the month bookmarks: the world-time listener runs behind theirs and ahead of the module's. */
export function registerDayEnds() {
  // the module says a day's work resolves a day of game time on, which it no longer does.
  Hooks.once("i18nInit", () => {
    if (wholeDays()) return;
    for (const [key, ours] of [["ACKS-MARKETS.ventures.posted", "dayEnds.posted"], ["ACKS-MARKETS.ventures.entry.dayHint", "dayEnds.dayHint"]]) {
      foundry.utils.setProperty(game.i18n.translations, String(key), game.i18n.localize(`${LANG}.${ours}`));
    }
  });
  Hooks.on("preUpdateActor", automated("marketplaceWorkTime", (/** @type {any} */ actor, /** @type {any} */ changes, /** @type {any} */ options) => {
    try {
      stampChanges(actor, changes, options);
    } catch (error) {
      report("a day's end")(error);
    }
  }));
  Hooks.on("updateActor", automated("marketplaceWorkTime", (/** @type {any} */ actor, /** @type {any} */ _changes, /** @type {any} */ options, /** @type {any} */ userId) => {
    if (userId !== game.user.id || !isMarket(actor)) return;
    if (options.acksExtrasMarketplaceSettle) settleNow(actor).catch(report(`settling ${actor.name}`));
    else if (options.acksExtrasMarketplaceBookmark && !workWaits()) release(actor).catch(report(`releasing ${actor.name}`));
  }));
  Hooks.on("updateWorldTime", automated("marketplaceWorkTime", (/** @type {any} */ _t, /** @type {any} */ dt) => {
    if (!(dt > 0) || wholeDays() || !util.isPrimaryGM()) return;
    for (const location of /** @type {any[]} */ (markets())) {
      const goods = location.system.market.goods;
      const waiting = (goods?.actions ?? []).some((/** @type {any} */ a) => a.kind === "solicit" && a.status === "pending") || location.getFlag(MODULE_ID, "parked")?.actions?.length;
      // Queued now, not after a wait: the lane keeps it ahead of the module's sweep of the same moment.
      if (waiting) serializeMarketWrite(location, async () => { await marketReady(location); return settleFirstDay(location); }).catch(report(`the first day's work at ${location.name}`));
    }
  }));
}
