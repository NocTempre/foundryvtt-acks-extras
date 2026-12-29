// @ts-check
/**
 * Month bookmarks, parked days and party clocks: the arithmetic, Foundry-free.
 *
 * The module keeps one timeline that only moves forward: its shop's monthly
 * rows are pruned to the current month on every write, the recruitment pool
 * is replaced when the clock passes its month, and a day posted in one month
 * but settled in another is filed under the other. A Judge running several
 * parties on one calendar moves the clock back and forth; these rules keep
 * each month's market and each party's work intact across the jumps.
 */

/** The shop's monthly row lists acks-extras prunes to the current month (`system.market.goods.*`). */
export const MONTHLY_GOODS = Object.freeze(["ledger", "existenceRolls", "totals", "partyMonths"]);

/** The recruitment fields a month's roll replaces (`system.*` and `system.market.*`). */
export const RECRUIT_FIELDS = Object.freeze(["candidates", "marketRolls", "networkRolls", "directedRolls"]);

/**
 * Lists of standing agreements, each row one character's (`actorUuid`), that
 * acks-extras bills or pays whenever the clock passes `nextDueTime`.
 */
export const STANDING_GOODS = Object.freeze(["loans", "investments", "guildhouses", "warehouses"]);

const monthOfRow = (/** @type {any} */ r) => Number(r?.monthStartTime);

/**
 * The shop's rows of one month, from the live lists.
 * @param {any} goods  `system.market.goods`
 * @param {number} month  a month's first second
 */
export function goodsOfMonth(goods, month) {
  return Object.fromEntries(MONTHLY_GOODS.map((/** @type {string} */ k) => [k, (goods?.[k] ?? []).filter((/** @type {any} */ r) => monthOfRow(r) === month)]));
}

/**
 * The live lists on arriving in `month`: the rows already of that month,
 * joined by the month's bookmarked rows (a bookmarked row the live list also
 * holds is not doubled). Rows of other months leave: they are bookmarked.
 */
export function goodsOnArrival(/** @type {any} */ goods, /** @type {any} */ month, /** @type {any} */ bookmarked = {}) {
  /** @type {any} */
  const out = {};
  for (const k of MONTHLY_GOODS) {
    const live = (goods?.[k] ?? []).filter((/** @type {any} */ r) => monthOfRow(r) === month);
    const seen = new Set(live.map((/** @type {any} */ r) => JSON.stringify(r)));
    out[k] = [...live, ...(bookmarked[k] ?? []).filter((/** @type {any} */ r) => monthOfRow(r) === month && !seen.has(JSON.stringify(r)))];
  }
  return out;
}

const haggleKey = (/** @type {any} */ r) => JSON.stringify([r?.actorUuid, r?.category, monthOfRow(r)]);

/** The haggling rows of one month (the module drops every other month's when anyone haggles). */
export const hagglesOfMonth = (/** @type {any} */ goods, /** @type {any} */ month) => (goods?.haggles ?? []).filter((/** @type {any} */ r) => monthOfRow(r) === month);

/**
 * The haggling rows on arriving in `month`: everything still live, joined by
 * the month's bookmarked rows it has lost. A live row is the later word.
 */
export function hagglesOnArrival(/** @type {any} */ goods, /** @type {any} */ month, /** @type {any} */ bookmarked = []) {
  const live = [...(goods?.haggles ?? [])];
  const seen = new Set(live.map(haggleKey));
  return [...live, ...(bookmarked ?? []).filter((/** @type {any} */ r) => monthOfRow(r) === month && !seen.has(haggleKey(r)))];
}

/**
 * Which posted days wait while the clock is elsewhere: with a party running,
 * every other party's; without one, every day posted in another month.
 * @param {any[]} actions  `system.market.goods.actions`
 * @param {{activePartyId: string|null, month: number, monthOf: (t: number) => number}} o
 * @returns {{live: any[], parked: any[]}}
 */
export function partitionActions(actions, { activePartyId, month, monthOf }) {
  /** @type {any} */
  /** @type {any[]} */
  const live = [];
  /** @type {any} */
  /** @type {any[]} */
  const parked = [];
  for (const a of actions ?? []) {
    const away = a.status === "pending" && (activePartyId ? a.partyId !== activePartyId : monthOf(Number(a.postedTime)) !== month);
    (away ? parked : live).push(a);
  }
  return { live, parked };
}

/**
 * Which parked days come back: the running party's, or (without one) those
 * posted in the month arrived in.
 */
export function returningActions(/** @type {any} */ parked, /** @type {any} */ { activePartyId, month, monthOf }) {
  /** @type {any} */
  /** @type {any[]} */
  const back = [];
  /** @type {any} */
  /** @type {any[]} */
  const stay = [];
  for (const a of parked ?? []) {
    const home = activePartyId ? a.partyId === activePartyId : monthOf(Number(a.postedTime)) === month;
    (home ? back : stay).push(a);
  }
  return { back, stay };
}

/**
 * Visits of parties not running. Their daily fee is set aside, so the month-end
 * settlement leaves them alone, and so is who pays: the module carries a visit
 * still standing at a month's end into the next month for a payer it can find,
 * and this party has not lived through that month's end yet. Both come back
 * when their party runs again. The visit itself stays in the market's list.
 * Only with a party running; returns the venture rows to write and what is set aside.
 * @param {any[]} ventures
 * @param {string|null} activePartyId
 * @param {Record<string, {fee: number, payer: string}>} setAside  what is already set aside, by venture key
 */
export function parkStays(ventures, activePartyId, setAside = {}) {
  const next = { ...setAside };
  const rows = (ventures ?? []).map((v) => {
    const key = ventureKey(v);
    const was = next[key];
    const held = was ?? { fee: 0, payer: "" };
    if (activePartyId && v.entered && v.partyId !== activePartyId) {
      const fee = v.staySettled ? 0 : Number(v.stayCpPerDay) || 0;
      const payer = v.payerUuid ?? "";
      if (!fee && !payer) return v;
      next[key] = { fee: fee || held.fee, payer: payer || held.payer };
      return { ...v, ...(fee ? { stayCpPerDay: 0 } : {}), ...(payer ? { payerUuid: "" } : {}) };
    }
    if (was != null && (!activePartyId || v.partyId === activePartyId)) {
      delete next[key];
      return { ...v, ...(held.fee ? { stayCpPerDay: held.fee } : {}), ...(held.payer ? { payerUuid: held.payer } : {}) };
    }
    return v;
  });
  return { rows, setAside: next };
}

/** A venture row's identity: its party, entrant and month. */
const ventureKey = (/** @type {any} */ v) => `${v.partyId}|${v.entrantUuid ?? ""}|${v.monthStartTime}`;

/**
 * The months worth keeping bookmarks for: every month a party clock stands
 * in, and the month just left; with no clocks, the `keep` latest.
 * @param {number[]} bookmarked  months bookmarked
 * @param {{clockMonths: number[], left: number|null, keep?: number}} o
 */
export function monthsToKeep(bookmarked, { clockMonths = [], left = null, keep = 3 }) {
  if (clockMonths.length) return [...new Set([...clockMonths, ...(left != null ? [left] : [])])].filter((m) => bookmarked.includes(m));
  return [...bookmarked].sort((a, b) => b - a).slice(0, keep);
}

/**
 * Switching parties: the clocks after the running party's time is kept and
 * the next one runs. A party with no clock yet starts at the current time.
 * @param {{active: string|null, clocks: Record<string, {time: number}>}} state
 * @param {string} to  the party to run
 * @param {number} now  the world time
 * @returns {{state: any, time: number}}  the new state, and the time to set
 */
export function switchParty(state, to, now) {
  const clocks = { ...state?.clocks };
  if (state?.active) clocks[state.active] = { ...clocks[state.active], time: now };
  const time = Number.isFinite(Number(clocks[to]?.time)) ? Number(clocks[to]?.time) : now;
  clocks[to] = { ...clocks[to], time };
  return { state: { active: to, clocks }, time };
}

/** Keep native due work with its owning party when their calendars diverge. */
export function partitionPartyWork(/** @type {any} */ current, /** @type {any} */ parked, /** @type {any} */ active, /** @type {any} */ partyOf) {
  const rows = new Map((parked ?? []).map((/** @type {any} */ row) => [row.id, row]));
  for (const row of current ?? []) rows.set(row.id, row);
  /** @type {any} */
  /** @type {any[]} */
  const live = [];
  /** @type {any} */
  /** @type {any[]} */
  const away = [];
  for (const row of rows.values()) {
    const party = partyOf(row);
    (active && party && party !== active ? away : live).push(row);
  }
  return { live, away };
}
