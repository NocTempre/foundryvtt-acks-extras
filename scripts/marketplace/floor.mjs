// @ts-check
/**
 * The market floor: what the Ventures tab shows of a trader's visit.
 *
 * The module runs the venture; this lays it out as a market floor: four
 * numbered steps, the visit's figures, a card for every good on the table with
 * its price, its cargo and what a trade would bring, and the market's other
 * goods as tiles. The Judge has the same page, and each price taken apart into
 * what lasts, what this month brought and what the trader made of it.
 *
 * Buying, selling, soliciting and haggling are the module's own actions,
 * named in `data-action` with the fields they read (`data-good`, `data-offer`).
 */
import { notifyGuidance } from "../lib/notify.mjs";
import { MODULE_ID, LANG } from "./constants.mjs";
import { cargoOf, moveCargo } from "./cargo.mjs";
import { answersWhen, demandMood, monthMoney, priceLadder, priceMood, stageOf } from "./floor-logic.mjs";
import { dmText } from "./market-map-logic.mjs";
import { MAP_FLAG, chooseFromMap, mapOf, revealDemand } from "./market-map.mjs";
import { openReveal } from "./reveal.mjs";
import { standingFor } from "./standing.mjs";
import { knowsSunset, rollMonthPrice } from "./day-ends.mjs";

/** @type {(key: string, data?: any) => string} */
const loc = (key, data) => (data ? game.i18n.format(`${LANG}.floor.${key}`, data) : game.i18n.localize(`${LANG}.floor.${key}`));
const now = () => Math.floor(game.time.worldTime);

/** Coppers as gold, without idle decimals. */
const gp = (/** @type {any} */ cp) => (cp == null ? "—" : (Math.round(cp) / 100).toLocaleString(game.i18n.lang, { maximumFractionDigits: 2 }));
const gold = (/** @type {any} */ n) => (Math.round(n * 100) / 100).toLocaleString(game.i18n.lang, { maximumFractionDigits: 2 });
const signedGold = (/** @type {any} */ n) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${gold(Math.abs(n))}`;
const tone = (/** @type {any} */ n) => (n > 0 ? "is-up" : n < 0 ? "is-down" : "");

/* -------------------------------- the visit -------------------------------- */

function dayUnits(/** @type {any} */ x) {
  const day = x.worldTime.secondsPerDay();
  const hours = Number(game.time.calendar?.days?.hoursPerDay) || 24;
  return { day, hour: day / hours };
}

/** When a queued day answers, in words. */
function whenText(/** @type {any} */ x, /** @type {any} */ due) {
  const units = dayUnits(x);
  const t = now();
  const { key, n } = answersWhen(due, t, { ...units, sunset: knowsSunset(), days: x.worldTime.dayOfWorldTime(due) - x.worldTime.dayOfWorldTime(t) });
  return loc(`when.${key}`, { n: n ?? 0 });
}

/** The trader's venture here this month. */
function visitOf(/** @type {any} */ x, /** @type {any} */ location, /** @type {any} */ trader) {
  const goods = location.system.market.goods;
  const month = x.trade.marketMonthStart();
  const key = x.arbitrage.ventureKey(goods, { partyId: String(x.parties.partyOf(trader).id), actorUuid: trader.uuid, monthStart: month });
  const venture = x.ventures.ventureFor(location, trader) ?? null;
  const pending = (goods.actions ?? []).filter((/** @type {any} */ a) => a.status === "pending" && a.partyId === key.partyId && (a.entrantUuid ?? "") === key.entrantUuid);
  return { goods, month, key, venture, entered: Boolean(venture?.entered), pending };
}

const KINDS = { enter: "fa-door-open", assess: "fa-magnifying-glass-chart", solicit: "fa-bullhorn", rumors: "fa-comments" };

function pendingRows(/** @type {any} */ x, /** @type {any} */ visit) {
  return visit.pending
    .map((/** @type {any} */ a) => ({
      id: a.id,
      icon: /** @type {Record<string, string>} */ (KINDS)[a.kind] ?? "fa-hourglass-half",
      label: loc(a.kind in KINDS ? `day.${a.kind}` : "day.other", { good: x.merchandise.merchandiseFor(a.category)?.label ?? a.category }),
      who: fromUuidSync(a.actorUuid)?.name ?? "",
      when: whenText(x, a.resolveTime),
      due: a.resolveTime,
    }))
    .sort((/** @type {any} */ a, /** @type {any} */ b) => a.due - b.due);
}

/** The four steps, each done, now, or to come. */
function stagesOf(/** @type {any} */ { stage, visit, known, open, canAssess }) {
  const at = /** @type {Record<string, number>} */ ({ enter: 0, entering: 0, learn: 1, trade: 2 })[stage];
  const state = (/** @type {any} */ i) => (i === at ? "is-now" : i < Number(at) ? "is-done" : visit.entered ? "is-open" : "is-later");
  return [
    { n: 1, state: state(0), title: loc("stage.enter"), text: loc(visit.entered ? "stage.entered" : stage === "entering" ? "stage.entering" : "stage.enterText") },
    { n: 2, state: known && at !== 1 ? "is-done" : state(1), title: loc("stage.learn"), text: known ? loc("stage.known", { n: known }) : loc("stage.learnText"), assess: canAssess },
    { n: 3, state: state(2), title: loc("stage.trade"), text: open ? loc("stage.open", { n: open }) : loc("stage.tradeText") },
    { n: 4, state: visit.entered ? "is-open" : "is-later", title: loc("stage.leave"), text: loc("stage.leaveText"), leave: visit.entered },
  ];
}

/* --------------------------------- the goods -------------------------------- */

/** What the trader's other market maps say of a good: the market that wants it most, where that beats here. */
function wantedElsewhere(/** @type {any} */ trader, /** @type {any} */ location, /** @type {any} */ key) {
  /** @type {any} */
  let best = null;
  for (const item of trader.items) {
    const map = item.getFlag(MODULE_ID, MAP_FLAG);
    const dm = map?.entries?.[key]?.dm;
    if (!map || map.marketUuid === location.uuid || !(dm > 0)) continue;
    if (!best || dm > best.dm) best = { market: map.marketName, dm };
  }
  return best;
}

function haggleShown(/** @type {any} */ row) {
  if (!row) return null;
  const steps = row.state === "agreed" ? row.steps : 0;
  return { state: row.state, steps, text: loc(`haggle.${row.state}`, { steps: steps > 0 ? `+${steps}` : `−${Math.abs(steps)}` }), tone: /** @type {Record<string, string>} */ ({ agreed: "is-gold", grudging: "is-warn", outraged: "is-bad", refused: "is-plain" })[row.state] ?? "is-plain" };
}

/** Everything the page says of one good. */
function goodOf(/** @type {any} */ x, /** @type {any} */ m, /** @type {any} */ o) {
  const { location, trader, visit, map, cargo, isGM, s, shifts, season, labour } = o;
  const { goods, month, key, venture, entered } = visit;
  const entry = map.entries?.[m.key] ?? null;
  const { stones: gathered, asked } = entered ? x.arbitrage.openedStones(goods.solicitations, key, { category: m.key, monthStart: month }) : { stones: 0, asked: false };
  const open = Math.floor(gathered);
  const price = goods.merchPrices.find((/** @type {any} */ p) => p.category === m.key && Number(p.monthStartTime) === month) ?? null;
  const row = x.haggle.haggleOf(goods.haggles, { actorUuid: trader.uuid, category: m.key, monthStart: month });
  const terms = x.terms.tradeFavour(location, trader, m);
  const demand = { own: x.demandRules.ownDemand(goods, m.key), routes: x.demandRules.demandShift(goods, m.key), pin: null };
  if (x.demandRules.demandSource(goods, m.key) === "override") demand.pin = x.merchandise.demandFor(goods, m.key);
  // A good that takes its demand from another has no layers of its own.
  else if (demand.own == null && !demand.routes) demand.own = x.merchandise.demandFor(goods, m.key);
  demand.own ??= 0;
  const baseCp = Math.round((Number(m.pricePerStoneGp) || 0) * 100);
  const stepCp = Math.max(1, Math.round((Number(m.priceStepGp) || 0) * 100));
  const ladder = priceLadder({ category: m.key, baseCp, stepCp, demand, marketClass: location.system.marketClass, shifts, price, season, haggled: row?.state === "agreed" ? row.steps : 0, favour: terms.favour });
  const nativeCp = (/** @type {any} */ direction) => x.haggle.tradedCp({ priceCp: price?.priceCp ?? 0, stepCp, row, direction, favour: terms.favour });
  const priced = price != null && (asked || isGM);
  const loads = cargo.loads.filter((/** @type {any} */ l) => l.key === m.key);
  const held = loads.reduce((/** @type {any} */ n, /** @type {any} */ l) => n + l.stones, 0);
  const costCp = held ? loads.reduce((/** @type {any} */ n, /** @type {any} */ l) => n + l.stones * l.costCp, 0) / held : null;
  const queued = visit.pending.find((/** @type {any} */ a) => a.kind === "solicit" && a.category === m.key) ?? null;
  const elsewhere = held || open ? wantedElsewhere(trader, location, m.key) : null;
  const standing = entered ? standingFor(location, trader, m.key, venture) : null;
  const cls = standing?.cls ?? venture?.effectiveClass ?? location.system.marketClass;
  const scarce = m.scarceIn?.[cls - 1] === true;
  const known = entry ? { dm: entry.dm, text: dmText(entry.dm), mood: demandMood(entry.dm), moodText: loc(`mood.${demandMood(entry.dm)}`), tone: tone(entry.dm), tip: loc("knownTip", { name: trader.name, days: Math.max(0, Math.floor((now() - entry.time) / o.day)) }), falsified: isGM && entry.falsified } : null;
  const spread = priced && ladder.buyCp !== ladder.sellCp;
  const mood = priced ? priceMood(ladder.marketCp, baseCp, stepCp) : "";
  /** @type {any} */
  const good = {
    key: m.key, label: m.label, container: m.container ?? "", glyph: x.glyphs.goodGlyph(m.key), tier: m.tier === "precious" ? "precious" : "common",
    base: gp(baseCp), step: gp(stepCp), known, route: terms.route, charter: terms.charter, scarce,
    // How many stones a day's asking would open; what an uncommon good would is the Judge's to know.
    perDay: standing && (!scarce || isGM) ? Math.floor(standing.stones * 10) / 10 : null,
    entered, open, gathered: gathered > 0 && open < 1, held, queued: queued ? { id: queued.id, when: whenText(x, queued.resolveTime) } : null,
    priced, mood, moodText: mood ? loc(`price.${mood}`) : "", haggle: haggleShown(row), ladder,
    buy: gp(ladder.buyCp), sell: gp(ladder.sellCp), spread, was: priced && (ladder.haggled || spread) ? gp(ladder.marketCp) : "",
    cost: costCp == null ? "" : gp(costCp), elsewhere: elsewhere ? loc("elsewhere", { market: elsewhere.market, dm: dmText(elsewhere.dm) }) : "",
    choosable: !entry && map.picks > 0,
    truth: isGM ? { text: dmText(ladder.demand.now), tone: tone(ladder.demand.now) } : null,
  };
  good.canSeek = entered && !queued;
  good.onTable = open > 0 || held > 0 || Boolean(queued) || good.gathered;
  if (priced && held) {
    const each = Number(ladder.sellCp) - Number(costCp);
    good.paper = { text: signedGold((each * held) / 100), tone: tone(Math.round(each)) };
  }
  if (open > 0 && priced) good.offer = offerOf(good, { x, o, m, row, ladder, nativeCp, loads, s, labour });
  return good;
}

/** The trade itself: which way, how much, out of or into what. */
function offerOf(/** @type {any} */ good, /** @type {any} */ { x, o, m, row, ladder, nativeCp, loads, s, labour }) {
  const { location, trader, visit, cargo, isGM } = o;
  const entered = new Set(visit.venture?.vehicleUuids);
  const kept = (s.offers ??= {})[m.key] ?? {};
  const mayLoad = cargo.holders.filter((/** @type {any} */ h) => h.uuid === trader.uuid || entered.has(h.uuid) || h.kind === "store");
  const holds = mayLoad.map((/** @type {any} */ h) => {
    const load = loads.find((/** @type {any} */ l) => l.holderUuid === h.uuid);
    return { uuid: h.uuid, name: h.kind === "packs" ? loc("hold.packs", { name: h.name }) : h.kind === "store" ? loc("hold.store") : h.name, free: h.free, held: load?.stones ?? 0, costCp: Math.round(load?.costCp ?? ladder.baseCp) };
  });
  const sellable = holds.some((/** @type {any} */ h) => h.held > 0);
  // Goods that would sell at a loss are offered to buy more of, not to sell.
  const pays = holds.some((/** @type {any} */ h) => h.held > 0 && ladder.sellCp >= h.costCp);
  const way = kept.way ?? (pays ? "sell" : "buy");
  const best = way === "sell" ? [...holds].sort((a, b) => b.held - a.held)[0] : (holds.find((/** @type {any} */ h) => entered.has(h.uuid) && h.free !== 0) ?? holds[0]);
  const hold = holds.find((/** @type {any} */ h) => h.uuid === kept.hold) ?? best;
  for (const h of holds) h.selected = h === hold;
  const max = Math.max(1, Math.min(good.open, way === "sell" ? hold?.held || good.open : (hold?.free ?? good.open)));
  // A purchase starts at what the trader can pay for; they may still ask for more.
  const afford = way === "buy" && o.purseCp != null && ladder.buyCp > 0 ? Math.max(1, Math.floor(o.purseCp / ladder.buyCp)) : Infinity;
  return {
    purse: o.purseCp ?? "",
    way, buying: way === "buy", selling: way === "sell", sellable, holds, max,
    stones: Math.min(Math.max(1, kept.stones ?? Math.min(max, afford)), good.open), open: good.open,
    // the module's own button reads its own price; the page shows the trader's.
    buyCp: nativeCp("buy"), sellCp: nativeCp("sell"), payCp: ladder.buyCp, getCp: ladder.sellCp,
    labour: labour ?? "", place: location.uuid,
    canHaggle: x.haggle.canHaggle(row), again: row?.state === "continue", asked: row?.state === "grudging",
    askedGp: row?.state === "grudging" ? gp(x.haggle.tradedCp({ priceCp: ladder.marketCp, stepCp: ladder.stepCp, row: { ...row, state: "agreed" }, direction: "", favour: 0 })) : "",
    locked: row?.state === "outraged" && !isGM, canClear: isGM && row != null,
  };
}

const steps = (/** @type {any} */ n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

/** One line of the Judge's workings for a good. */
function workingOf(/** @type {any} */ good, /** @type {any} */ location) {
  const l = good.ladder;
  const part = (/** @type {any} */ n) => ({ text: n == null ? "·" : steps(n), tone: tone(n) });
  const demand = l.demand;
  return {
    key: good.key, label: good.label, glyph: good.glyph, tier: good.tier, base: good.base, step: good.step,
    pinned: demand.pin != null, demand: part(demand.now),
    demandTip: demand.pin != null ? loc("work.pinTip") : loc("work.demandTip", { own: steps(demand.own), routes: steps(demand.routes) }),
    routes: demand.pin == null && demand.routes ? steps(demand.routes) : "",
    size: part(l.size + l.seasonal), sizeTip: loc("work.sizeTip", { size: steps(l.size), cls: location.system.marketClass ?? "—", season: steps(l.seasonal) }),
    lasting: gp(l.lastingCp),
    roll: part(l.roll), rollTip: l.marketCp == null ? `${loc("work.unrolled")}. ${loc("work.rollPress")}` : `${loc("work.rollTip")}. ${loc("work.rollChange")}`,
    since: part(l.marketCp == null ? null : l.since), sinceTip: loc("work.sinceTip"), moved: demand.moved ? loc("work.moved", { was: steps(demand.atRoll) }) : "",
    market: l.marketCp == null ? "" : gp(l.marketCp), mood: good.mood,
    haggled: part(l.haggled || null), favour: part(l.favour || null),
    final: l.marketCp == null ? "" : good.spread ? `${good.buy} / ${good.sell}` : good.sell, known: good.known,
  };
}

/* ---------------------------------- the page --------------------------------- */

/** What both halves of the page draw. */
export function floorContext(/** @type {any} */ x, /** @type {any} */ sheet, /** @type {any} */ trader, /** @type {any} */ s, /** @type {any} */ isGM) {
  const location = sheet.document;
  const visit = visitOf(x, location, trader);
  const map = mapOf(trader, location);
  const cargo = cargoOf(x, location, trader, visit.venture);
  const catalog = isGM ? x.merchandise.merchandiseCatalog() : x.merchandise.goodsFor(trader);
  const listed = [...catalog];
  for (const { key } of cargo.loads) if (listed.every((m) => !(m.key === key))) listed.push(x.merchandise.merchandiseFor(key));
  /** @type {any} */
  const o = {
    location, trader, visit, map, cargo, s, isGM, shifts: x.printed.priceShifts(), season: x.season.worldSeason()?.key ?? null,
    labour: x.printedTrade.cargoHandling()?.stonesPerGp ?? null, day: x.worldTime.secondsPerDay(),
  };
  /** @type {any} */
  let purse = null;
  try {
    purse = x.money.getGold(trader, { within: location });
  } catch {
    // A purse that cannot be read is left out.
  }
  o.purseCp = Number.isFinite(purse) ? Math.floor(purse * 100) : null;
  const goods = listed.map((m) => goodOf(x, m, o));
  const table = goods.filter((g) => g.onTable).sort((a, b) => Number(b.open > 0) - Number(a.open > 0) || Number(Boolean(b.queued)) - Number(Boolean(a.queued)) || a.label.localeCompare(b.label));
  const others = goods.filter((g) => !g.onTable).sort((a, b) => Math.abs(b.known?.dm ?? 0) - Math.abs(a.known?.dm ?? 0) || a.label.localeCompare(b.label));
  const pending = pendingRows(x, visit);
  const known = Object.keys(map.entries ?? {}).length;
  const open = goods.filter((g) => g.open > 0).length;
  const stage = stageOf({ entered: visit.entered, entering: visit.pending.some((/** @type {any} */ a) => a.kind === "enter"), open: table.length > 0, knows: known });
  const money = monthMoney(x.marketLog.marketLedger(location), { actorUuid: trader.uuid, since: visit.month });
  const holderName = (/** @type {any} */ uuid) => {
    const h = cargo.holders.find((one) => one.uuid === uuid);
    return h?.kind === "store" ? loc("hold.store") : (h?.name ?? "");
  };
  return {
    isGM, traderName: trader.name, marketName: location.name, entered: visit.entered, stage,
    waitingEntry: stage === "enter",
    stages: stagesOf({ stage, visit, known, open, canAssess: visit.entered && visit.pending.every((/** @type {any} */ a) => !(a.kind === "assess")) }),
    pending, settleAt: isGM && pending.length ? pending.at(-1).due : null, endHint: loc(knowsSunset() ? "toSunset" : "toDayEnd"),
    purse: Number.isFinite(purse) ? gold(purse) : null,
    picks: map.picks ?? 0, picksFalse: isGM && Boolean(map.picksFalse), choices: map.picks ? goods.filter((g) => g.choosable).map((g) => ({ key: g.key, label: g.label, glyph: g.glyph })) : [],
    table, others, find: s.find ?? "", filter: s.filter ?? "all",
    filters: ["all", "common", "precious", "known"].map((value) => ({ value, label: loc(`filter.${value}`), on: (s.filter ?? "all") === value })),
    workings: isGM && s.workings ? goods.map((g) => workingOf(g, location)) : null, showWorkings: isGM && Boolean(s.workings),
    cargo: cargo.loads.map((l) => {
      const g = goods.find((one) => one.key === l.key);
      const worth = g?.priced ? g.ladder.sellCp : null;
      const profit = worth == null ? null : ((worth - l.costCp) * l.stones) / 100;
      return {
        ...l, glyph: g?.glyph, where: holderName(l.holderUuid), cost: gp(l.costCp), paid: gold((l.costCp * l.stones) / 100), worth: worth == null ? "" : gp(worth), profit: profit == null ? "" : signedGold(profit), tone: tone(profit ?? 0), elsewhere: g?.elsewhere ?? "",
        targets: cargo.holders.filter((h) => h.uuid !== l.holderUuid && h.free !== 0).map((h) => ({ uuid: h.uuid, name: holderName(h.uuid) + (h.free == null ? "" : ` (${loc("hold.free", { n: h.free })})`) })),
      };
    }),
    cargoStones: cargo.loads.reduce((n, l) => n + l.stones, 0),
    money: {
      any: money.trades.length > 0 || money.fees > 0 || money.carried > 0,
      bought: gold(money.bought), sold: gold(money.sold), cost: gold(money.cost), fees: gold(money.fees), carried: money.carried ? gold(money.carried) : "",
      profit: signedGold(money.profit), profitTone: tone(money.profit), purse: signedGold(money.purse), purseTone: tone(money.purse),
      trades: money.trades.slice(0, 8).map((/** @type {any} */ t) => ({ ...t, label: x.merchandise.merchandiseFor(t.category)?.label ?? t.category, gp: gold(t.gp), unit: gold(t.unitGp), profitText: t.profit == null ? "" : signedGold(t.profit), tone: tone(t.profit ?? 0) })),
      more: Math.max(0, money.trades.length - 8),
    },
  };
}

/* ------------------------------- on the page ------------------------------- */

const num = (/** @type {any} */ v) => Number(v) || 0;

/** Say what the trade on a card would come to, as its fields stand. */
function retell(/** @type {any} */ card, /** @type {any} */ s) {
  const field = (/** @type {any} */ name) => card.querySelector(`[data-offer="${name}"]`);
  const stonesField = field("stones");
  const hold = field("hold")?.selectedOptions?.[0];
  if (!stonesField || !hold) return;
  const way = card.querySelector('[data-offer-way][aria-pressed="true"]')?.value ?? "buy";
  const selling = way === "sell";
  const open = num(card.dataset.open);
  const room = selling ? num(hold.dataset.held) : hold.dataset.free === "" ? open : num(hold.dataset.free);
  const max = Math.min(open, room);
  const stones = Math.max(1, Math.floor(num(stonesField.value)) || 1);
  const slider = card.querySelector("[data-marketplace-slide]");
  slider.max = String(Math.max(1, max));
  slider.value = String(stones);
  const stored = hold.value === card.dataset.place;
  const labour = stored && num(card.dataset.labour) ? Math.round((stones / num(card.dataset.labour)) * 100) : 0;
  const unit = num(card.dataset[selling ? "getCp" : "payCp"]);
  const total = selling ? Math.max(0, unit * stones - labour) : unit * stones + labour;
  const write = (/** @type {any} */ name, /** @type {any} */ text) => {
    const el = card.querySelector(`[data-marketplace-say="${name}"]`);
    if (el) el.textContent = text;
    return el;
  };
  const short = stones > max;
  write("act", loc(selling ? "act.sell" : "act.buy", { n: stones, gp: gp(total) }));
  write("hold", loc(selling ? "outOf" : "into"));
  const profit = selling ? total - num(hold.dataset.cost) * stones : null;
  const dearer = !selling && card.dataset.purse !== "" && total > num(card.dataset.purse);
  const note = write("note", short ? loc(stones > open ? "note.open" : selling ? "note.held" : "note.room", { n: max }) : dearer ? loc("note.purse", { gp: gp(num(card.dataset.purse)) }) : selling ? loc("note.profit", { gp: signedGold(Number(profit) / 100), cost: gp(num(hold.dataset.cost)) }) : loc("note.weight", { n: stones }) + (labour ? ` ${loc("note.labour", { gp: gp(labour) })}` : ""));
  if (note) note.className = `acks-marketplace-offer-note ${short || dearer ? "is-down" : selling ? tone(Math.round(Number(profit))) : ""}`;
  const act = card.querySelector('[data-action="ventureTrade"]');
  if (act) act.disabled = short;
  card.classList.toggle("is-selling", selling);
  (s.offers ??= {})[card.dataset.good] = { way, stones, hold: hold.value };
}

/** Show the goods the search box and the filter leave. */
function sift(/** @type {any} */ root, /** @type {any} */ s) {
  const words = (s.find ?? "").trim().toLowerCase();
  const filter = s.filter ?? "all";
  let shown = 0;
  for (const tile of root.querySelectorAll("[data-marketplace-tile]")) {
    const fits = (!words || tile.dataset.label.toLowerCase().includes(words)) && (filter === "all" || tile.dataset.tier === filter || (filter === "known" && tile.dataset.known === "true"));
    tile.hidden = !fits;
    if (fits) shown++;
  }
  const none = root.querySelector("[data-marketplace-none]");
  if (none) none.hidden = shown > 0;
}

/** Draw the icons, and set the page to its fields. */
export function wireFloor(/** @type {any} */ root, /** @type {any} */ s) {
  for (const glyph of root.querySelectorAll("[data-glyph]")) glyph.style.maskImage = `url("${glyph.dataset.glyph}")`;
  for (const card of root.querySelectorAll("[data-good][data-open]")) retell(card, s);
  sift(root, s);
}

/** A field that changes the page without drawing it again. Returns whether it was one. */
export function floorInput(/** @type {any} */ root, /** @type {any} */ el, /** @type {any} */ s) {
  const card = el.closest("[data-good][data-open]");
  if (card && el.matches("[data-marketplace-slide]")) {
    card.querySelector('[data-offer="stones"]').value = el.value;
    retell(card, s);
    return true;
  }
  if (card && el.matches("[data-offer]")) {
    retell(card, s);
    return true;
  }
  if (el.dataset.marketplaceField === "find") {
    s.find = el.value;
    sift(root, s);
    return true;
  }
  return false;
}

/**
 * The page's own buttons: `(sheet, x, trader, s, target, root)`. One that
 * answers `false` has changed nothing that needs drawing again.
 */
export const FLOOR_ACTIONS = {
  way(/** @type {any} */ _sheet, /** @type {any} */ _x, /** @type {any} */ _trader, /** @type {any} */ s, /** @type {any} */ target) {
    const card = target.closest("[data-good]");
    for (const other of card.querySelectorAll("[data-offer-way]")) other.setAttribute("aria-pressed", String(other === target));
    const hold = card.querySelector('[data-offer="hold"]');
    const selling = target.value === "sell";
    // Turning to a sale looks to where the goods are; turning to a purchase, to where there is room.
    if (selling && !num(hold.selectedOptions[0]?.dataset.held)) {
      const best = [...hold.options].sort((a, b) => num(b.dataset.held) - num(a.dataset.held))[0];
      if (num(best?.dataset.held)) hold.value = best.value;
    }
    retell(card, s);
    FLOOR_ACTIONS.max(_sheet, _x, _trader, s, target);
    return false;
  },
  max(/** @type {any} */ _sheet, /** @type {any} */ _x, /** @type {any} */ _trader, /** @type {any} */ s, /** @type {any} */ target) {
    const card = target.closest("[data-good]");
    const buying = card.querySelector('[data-offer-way][aria-pressed="true"]')?.value !== "sell";
    const unit = num(card.dataset.payCp);
    const afford = buying && card.dataset.purse !== "" && unit ? Math.max(1, Math.floor(num(card.dataset.purse) / unit)) : Infinity;
    card.querySelector('[data-offer="stones"]').value = String(Math.min(num(card.querySelector("[data-marketplace-slide]").max), afford));
    retell(card, s);
    return false;
  },
  filter(/** @type {any} */ _sheet, /** @type {any} */ _x, /** @type {any} */ _trader, /** @type {any} */ s, /** @type {any} */ target, /** @type {any} */ root) {
    s.filter = target.value;
    for (const other of root.querySelectorAll('[data-marketplace-action="filter"]')) other.setAttribute("aria-pressed", String(other === target));
    sift(root, s);
    return false;
  },
  askLeave(/** @type {any} */ _sheet, /** @type {any} */ _x, /** @type {any} */ _trader, /** @type {any} */ _s, /** @type {any} */ _target, /** @type {any} */ root) {
    const ask = root.querySelector("[data-marketplace-leave]");
    ask.hidden = !ask.hidden;
    return false;
  },
  workings(/** @type {any} */ _sheet, /** @type {any} */ _x, /** @type {any} */ _trader, /** @type {any} */ s) {
    s.workings = !s.workings;
  },
  /** The Judge rolls a good's month, or changes what was rolled. */
  async rollMonth(/** @type {any} */ sheet, /** @type {any} */ _x, /** @type {any} */ _trader, /** @type {any} */ _s, /** @type {any} */ target, /** @type {any} */ _root, /** @type {any} */ event) {
    return rollMonthPrice(sheet.document, target.dataset.category, event);
  },
  async reveal(/** @type {any} */ sheet, /** @type {any} */ _x, /** @type {any} */ trader) {
    await openReveal(sheet.document, trader);
  },
  async revealOne(/** @type {any} */ sheet, /** @type {any} */ x, /** @type {any} */ trader, /** @type {any} */ _s, /** @type {any} */ target) {
    if (await revealDemand(x, sheet.document, [target.dataset.category], trader)) ui.notifications.info(loc("revealed", { name: trader.name, good: x.merchandise.merchandiseFor(target.dataset.category)?.label ?? "" }));
  },
  /** The Judge lets the day's work finish: the clock goes on to the last of it. */
  async endDay(/** @type {any} */ _sheet, /** @type {any} */ _x, /** @type {any} */ _trader, /** @type {any} */ _s, /** @type {any} */ target) {
    const by = num(target.dataset.due) - now();
    if (game.user.isGM && by > 0) await game.time.advance(by);
  },
  /** @returns {Promise<any>} */
  async cancelDay(/** @type {any} */ sheet, /** @type {any} */ x, /** @type {any} */ _trader, /** @type {any} */ _s, /** @type {any} */ target) {
    const sure = await foundry.applications.api.DialogV2.confirm({ classes: ["acks-ui", "acks-extras", "acks-extras-scroll"], window: { title: game.i18n.localize("ACKS-MARKETS.ventures.cancel") }, content: `<p>${loc("cancelBody")}</p>`, rejectClose: false });
    if (!sure) return false;
    const result = await x.ventures.performVentureCancel(sheet.document, { actionId: target.dataset.id });
    if (result?.error) notifyGuidance("warn", loc("cancelFailed"));
  },
  /** @returns {Promise<any>} */
  async learn(/** @type {any} */ sheet, /** @type {any} */ x, /** @type {any} */ trader, /** @type {any} */ _s, /** @type {any} */ _target, /** @type {any} */ root) {
    const chosen = [...root.querySelectorAll("input[data-marketplace-choose]:checked")].map((el) => el.value);
    if (!chosen.length) return false;
    await chooseFromMap(x, trader, sheet.document, chosen);
  },
  /** @returns {Promise<any>} */
  async move(/** @type {any} */ sheet, /** @type {any} */ x, /** @type {any} */ trader, /** @type {any} */ _s, /** @type {any} */ target) {
    const row = target.closest("[data-marketplace-load]");
    const stones = Math.floor(num(row.querySelector('[data-marketplace-move="stones"]').value));
    const to = fromUuidSync(row.querySelector('[data-marketplace-move="to"]').value);
    const from = fromUuidSync(row.dataset.holder);
    if (!to || stones < 1) return false;
    const result = await moveCargo(x, { from, to, category: row.dataset.marketplaceLoad, stones, trader, location: sheet.document });
    if (result.ok) ui.notifications.info(loc("moved", { n: stones, good: row.dataset.label, name: to === sheet.document ? loc("hold.store") : to.name }));
    else if (result.reason === "noRoom") notifyGuidance("warn", loc("noRoom", { n: result.free, name: result.name }));
    else if (result.reason === "short") notifyGuidance("warn", loc("short", { n: result.held }));
  },
};
