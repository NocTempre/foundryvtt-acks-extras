// @ts-check
/**
 * The arithmetic behind the market floor: a price taken apart into what moved
 * it, what the month's trading came to, and when a day's work answers.
 * Foundry-free. Prices are in coppers, "steps" are the good's price steps.
 */

/** What a month's price record says of its roll: the dice, every step together, and the season it was rolled in. */
export function rolledSteps(/** @type {any} */ detail) {
  const m = /:\s*([+-]?\d+)\s*→\s*([+-]?\d+)\s*steps(?:,\s*(\w+))?/u.exec(String(detail ?? "").replaceAll("−", "-"));
  return m ? { roll: Number(m[1]), total: Number(m[2]), season: m[3] ?? null } : null;
}

/** The steps a market's size moves every price by. */
export function sizeSteps(/** @type {any} */ marketClass, /** @type {any} */ shifts) {
  if (!shifts || marketClass == null) return 0;
  return (marketClass <= shifts.largeClassEdge ? Number(shifts.largeClassShift) || 0 : 0) - (marketClass >= shifts.smallClassEdge ? Number(shifts.smallClassShift) || 0 : 0);
}

/** The steps the season moves a price by: only grain has seasons. */
export function seasonSteps(/** @type {any} */ category, /** @type {any} */ season, /** @type {any} */ shifts) {
  if (!shifts || category !== "grainVegetables") return 0;
  if (season === "spring") return Number(shifts.sowingShift) || 0;
  return season === "fall" ? -(Number(shifts.harvestShift) || 0) : 0;
}

/**
 * A good's price taken apart, in the order it is built. The first group is the
 * market's own and lasts (static), the second is this month's, the third is
 * what this trader made of it.
 * @param {object} o
 * @param {string} o.category
 * @param {number} o.baseCp        the book's price a stone
 * @param {number} o.stepCp        one price step
 * @param {{own: number, routes: number, pin: number | null}} o.demand  the market's demand, by layer
 * @param {number | null} o.marketClass
 * @param {any | null} o.shifts the printed shifts (`priceShifts()`)
 * @param {{priceCp: number, detail: string} | null} o.price  this month's price, or null while nobody has asked
 * @param {string | null} o.season the season now, used while the month is not rolled
 * @param {number} o.haggled       steps an agreement moved the price (negative for a buyer)
 * @param {number} o.favour        steps a trade route or charter gives, for the trader both ways
 */
export function priceLadder({ category, baseCp, stepCp, demand, marketClass, shifts, price, season, haggled = 0, favour = 0 }) {
  const now = demand.pin ?? demand.own + demand.routes;
  const size = sizeSteps(marketClass, shifts);
  const roll = price ? rolledSteps(price.detail) : null;
  const seasonal = seasonSteps(category, roll ? roll.season : season, shifts);
  // The demand the price was rolled at, which the Judge may have moved since.
  const atRoll = roll ? roll.total - roll.roll - size - seasonal : now;
  const lasting = Math.max(stepCp, Math.round(baseCp + (now + size) * stepCp));
  const opening = roll ? Math.max(stepCp, Math.round(baseCp + roll.total * stepCp)) : null;
  const marketCp = price ? price.priceCp : null;
  const since = opening == null || marketCp == null ? 0 : Math.round(((marketCp - opening) / stepCp) * 100) / 100;
  const spot = marketCp == null ? null : haggled ? Math.max(stepCp, marketCp + haggled * stepCp) : marketCp;
  const way = (/** @type {any} */ steps) => (spot == null ? null : steps ? Math.max(stepCp, spot + steps * stepCp) : spot);
  return {
    baseCp, stepCp,
    demand: { ...demand, now, atRoll, moved: roll ? now - atRoll : 0 },
    size, seasonal, roll: roll?.roll ?? null, since, lastingCp: lasting, openingCp: opening, marketCp,
    haggled, favour,
    buyCp: way(-favour), sellCp: way(favour),
  };
}

/** How a price stands against the book's: two steps either way is worth remarking on. */
export function priceMood(/** @type {any} */ cp, /** @type {any} */ baseCp, /** @type {any} */ stepCp) {
  if (cp == null) return "";
  const steps = (cp - baseCp) / stepCp;
  return steps >= 2 ? "dear" : steps <= -2 ? "cheap" : "fair";
}

/** How a demand modifier reads to a trader. */
export const demandMood = (/** @type {any} */ dm) => (dm == null ? "" : dm >= 1 ? "wanted" : dm <= -1 ? "plentiful" : "steady");

const round2 = (/** @type {any} */ n) => Math.round(n * 100) / 100;

/**
 * What a trader's month at a market came to, from its ledger.
 * `profit` is what the goods sold brought above what they cost, with freight and fares, less fees; `purse` is
 * every coin in and out, goods still in the hold included.
 * @param {any[]} rows  the market's ledger
 * @param {{actorUuid: string, since: number}} o
 */
export function monthMoney(rows, { actorUuid, since }) {
  /** @type {any} */
  const out = { bought: 0, sold: 0, cost: 0, profit: 0, fees: 0, carried: 0, purse: 0, boughtStones: 0, soldStones: 0, trades: [] };
  for (const row of rows ?? []) {
    if (row.actorUuid !== actorUuid || !(Number(row.time) >= since)) continue;
    const gp = Number(row.gp) || 0;
    const type = String(row.type ?? "");
    if (type === "ventureTrade") {
      const stones = Math.abs(Number(row.stones) || 0);
      const selling = Number(row.stones) > 0;
      const cost = selling && row.costGp != null ? Number(row.costGp) || 0 : null;
      if (selling) {
        out.sold += gp;
        out.soldStones += stones;
        out.cost += cost ?? 0;
      } else {
        out.bought -= gp;
        out.boughtStones += stones;
      }
      out.trades.push({ category: row.category, selling, stones, gp: Math.abs(gp), unitGp: stones ? round2(Math.abs(gp) / stones) : 0, profit: cost == null ? null : round2(gp - cost), time: Number(row.time) });
    } else if (/^(?:venture|stay|warehouse)/iu.test(type)) out.fees -= gp;
    else if (type.startsWith("carriage")) out.carried += gp;
    else continue;
    out.purse += gp;
  }
  for (const key of ["bought", "sold", "cost", "fees", "carried", "purse"]) out[key] = round2(out[key]) + 0;
  out.profit = round2(out.sold + out.carried - out.cost - out.fees) + 0;
  out.trades.reverse();
  return out;
}

/**
 * When a day's work answers, as a key and what goes in it.
 * @param {number} due
 * @param {number} now
 * @param {{hour: number, day: number, sunset: boolean, days: number}} o  `days` the calendar days from today to the one it falls on
 */
export function answersWhen(due, now, { hour, day, sunset, days }) {
  const left = due - now;
  if (left <= 0) return { key: "soon" };
  if (sunset && days < 1) return { key: "sunset" };
  if (sunset && days === 1) return { key: "sunsetTomorrow" };
  if (left < day) return { key: "hours", n: Math.max(1, Math.round(left / hour)) };
  return days === 1 ? { key: "tomorrow" } : { key: "days", n: days };
}

/** Which of the four steps of a venture is the one to take now. */
export function stageOf(/** @type {any} */ { entered, entering, open, knows }) {
  if (!entered) return entering ? "entering" : "enter";
  return open || knows ? "trade" : "learn";
}

/** What moving so many stones out of several stacks asks of each: whole stacks go without a count. */
export function moveSpec(/** @type {any} */ stacks, /** @type {any} */ drawn) {
  const held = new Map(stacks.map((/** @type {any} */ s) => [s.id, s.qty]));
  return [...drawn.deletes.map((/** @type {any} */ id) => ({ id })), ...drawn.updates.map((/** @type {any} */ { id, qty }) => ({ id, quantity: held.get(id) - qty }))];
}
