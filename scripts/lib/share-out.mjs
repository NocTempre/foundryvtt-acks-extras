// @ts-check
/**
 * Dividing found treasure among a party by shares (RR ch. 4): the plan that
 * says who is owed what, what each already holds, which unclaimed lots and
 * coins go to whom, and the transfers that square what is left.
 *
 * Foundry-free and total: it reads nothing from the world and writes nothing.
 * Every figure in and out is a whole number of copper, and a share is a
 * multiple of one full share (the caller reads the shares; `shareFor`, kind
 * `"treasure"`, is the one that does). Order is deterministic: ties go to the
 * earlier member, then the earlier lot.
 *
 * The total divided is the worth of every lot that is claimed by a member,
 * picked for a member or poured as unclaimed coin, plus the value each member
 * `alsoHolds` from outside the pot. A lot left in the pot, a lot held by
 * someone who is no member and a lot with no worth are not in it; each is
 * listed as undivided.
 */

/** Precision a share is scaled to before the division, so a decimal share never floors wrongly. */
const SHARE_SCALE = 1e9;

/**
 * A stack of coins a lot carries.
 * @typedef {object} CoinInfo
 * @property {string | null} [denom]
 * @property {unknown} [count]
 * @property {unknown} [cpEach]
 */

/**
 * A counted card in the pot.
 * @typedef {object} Lot
 * @property {string | null | undefined} [id]
 * @property {unknown} [worthCp]
 * @property {string | null | undefined} [holderId]
 * @property {string | null | undefined} [pick]
 * @property {CoinInfo | null | undefined} [coin]
 */

/** @typedef {Lot & {id: string}} IdLot */
/** @typedef {{id: string | null | undefined, share: number | null | undefined}} Member */
/** @typedef {{denom: string | null, count: number, cpEach: number}} Stack */
/** @typedef {Record<string, number>} Ledger  memberId to copper */
/** @typedef {{lotId: string, memberId: string, count?: number}} Get */
/** @typedef {{from: string, to: string, cp: number}} Settlement */
/** @typedef {{reason: string, memberId?: string, lotId?: string, holderId?: string, worthCp?: number, cp?: number, count?: number}} UndividedRow */
/** @typedef {{remainder: UndividedRow[], coinLeft: UndividedRow[], noWorth: UndividedRow[], leftInPot: UndividedRow[], other: UndividedRow[], noShare: UndividedRow[]}} UndividedBook */
/** @typedef {{lot: IdLot, worth: number}} Counted */
/** @typedef {Counted & {memberId: string}} Handed */
/** @typedef {Counted & {stack: Stack}} Pour */

/**
 * What a division works out.
 * @typedef {object} ShareOutPlan
 * @property {Ledger} owed
 * @property {Ledger} holds
 * @property {Ledger} after
 * @property {Get[]} gets
 * @property {Settlement[]} settlements
 * @property {UndividedRow[]} undivided
 */

/**
 * Whether a lot exists and carries an id.
 * @param {Lot | null | undefined} lot
 * @returns {lot is IdLot}
 */
const hasId = (lot) => lot?.id != null;

/**
 * A figure as whole copper, or null where it is no non-negative finite number.
 * @param {unknown} v
 * @returns {number | null}
 */
const cpOf = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};

/**
 * The coin stack a lot carries as `{denom, count, cpEach}`, or null where it is not a usable stack.
 * @param {Lot} lot
 * @returns {Stack | null}
 */
function stackOf(lot) {
  const { coin } = lot;
  const count = cpOf(coin?.count);
  const cpEach = cpOf(coin?.cpEach);
  return count && cpEach ? { denom: coin?.denom ?? null, count, cpEach } : null;
}

/**
 * A lot's worth in whole copper: its stated worth, else its coin stack's, else null.
 * @param {Lot} lot
 * @returns {number | null}
 */
function worthOfLot(lot) {
  const stated = cpOf(lot.worthCp);
  if (stated) return stated;
  const stack = stackOf(lot);
  return stack ? stack.count * stack.cpEach : stated;
}

/**
 * Add copper to one member's line of a ledger.
 * @param {Ledger} ledger
 * @param {string} id
 * @param {number} cp
 */
function credit(ledger, id, cp) {
  ledger[id] = (ledger[id] ?? 0) + cp;
}

/**
 * A ledger with a zero line for each member.
 * @param {string[]} order
 * @returns {Ledger}
 */
const ledgerOf = (order) => Object.fromEntries(order.map((id) => [id, 0]));

/**
 * The entry of a map with the largest figure; the earlier one on a tie.
 * @param {Map<string, number>} map
 * @returns {[string, number] | undefined}
 */
function largest(map) {
  /** @type {[string, number] | undefined} */
  let best;
  for (const entry of map) {
    if (!best || entry[1] > best[1]) best = entry;
  }
  return best;
}

/**
 * Take `cp` off one line of a map of what is owed, dropping the line once it is spent.
 * @param {Map<string, number>} map
 * @param {string} id
 * @param {number} cp
 */
function spend(map, id, cp) {
  const left = (map.get(id) ?? 0) - cp;
  if (left) map.set(id, left);
  else map.delete(id);
}

/**
 * Settle what is left over: a member who is over by exactly what another is
 * short pays that one, then the most-over member pays the member most short
 * (an exact match first). Greedy, so at most one transfer fewer than the
 * members out of balance; the fewest possible is not proven.
 * @param {string[]} order
 * @param {Map<string, number>} balance
 * @returns {Settlement[]}
 */
function settle(order, balance) {
  /** @type {Map<string, number>} */
  const over = new Map();
  /** @type {Map<string, number>} */
  const short = new Map();
  for (const id of order) {
    const b = balance.get(id) ?? 0;
    if (b < 0) over.set(id, -b);
    else if (b > 0) short.set(id, b);
  }
  /** @type {Settlement[]} */
  const out = [];
  /**
   * @param {string} from
   * @param {string} to
   * @param {number} cp
   */
  const move = (from, to, cp) => {
    out.push({ from, to, cp });
    spend(over, from, cp);
    spend(short, to, cp);
  };

  for (const [from, cp] of [...over]) {
    const match = [...short].find(([, s]) => s === cp);
    if (match) move(from, match[0], cp);
  }
  while (over.size && short.size) {
    const top = largest(over);
    const exact = top && [...short].find(([, s]) => s === top[1]);
    const low = exact ?? largest(short);
    if (!top || !low) break;
    move(top[0], low[0], Math.min(top[1], low[1]));
  }
  return out;
}

/**
 * The members that take part, in order, their shares scaled to whole numbers, and the total.
 * @param {(Member | null | undefined)[]} members
 * @returns {{roster: {id: string, share: number | null | undefined}[], order: string[], scaled: Map<string, number>, shareTotal: number}}
 */
function rosterOf(members) {
  const roster = members.flatMap((m) => (m?.id == null ? [] : [{ id: m.id, share: m.share }]));
  const scaled = new Map(roster.map((m) => {
    const s = Number(m.share);
    return [m.id, Number.isFinite(s) && s > 0 ? Math.round(s * SHARE_SCALE) : 0];
  }));
  const shareTotal = [...scaled.values()].reduce((a, b) => a + b, 0);
  return { roster, order: roster.map((m) => m.id), scaled, shareTotal };
}

/**
 * What each member holds outside the pot; a figure for someone who is no member is listed as undivided.
 * @param {string[]} order
 * @param {Record<string, unknown>} alsoHolds
 * @param {UndividedBook} undivided
 * @returns {Ledger}
 */
function outsideHolds(order, alsoHolds, undivided) {
  const holds = ledgerOf(order);
  for (const id of order) credit(holds, id, cpOf(alsoHolds[id]) ?? 0);
  for (const id of Object.keys(alsoHolds)) {
    const cp = cpOf(alsoHolds[id]);
    if (!order.includes(id) && cp) undivided.other.push({ reason: "outsideHolds", memberId: id, cp });
  }
  return holds;
}

/**
 * Sort the pot's lots: a held lot counts against its holder, an unclaimed one
 * goes whole to its pick, a coin stack with no pick is poured, the rest stay.
 * @param {IdLot[]} lots
 * @param {string[]} order
 * @param {Ledger} holds  credited with what members already hold
 * @param {UndividedBook} undivided
 * @returns {{picks: Handed[], pours: Pour[]}}
 */
function sortLots(lots, order, holds, undivided) {
  /** @type {Handed[]} */
  const picks = [];
  /** @type {Pour[]} */
  const pours = [];
  for (const lot of lots) {
    const worth = worthOfLot(lot);
    const stack = stackOf(lot);
    if (!worth) {
      undivided.noWorth.push({ reason: "noWorth", lotId: lot.id });
    } else if (lot.holderId != null) {
      if (order.includes(lot.holderId)) credit(holds, lot.holderId, worth);
      else undivided.other.push({ reason: "outsideHolder", lotId: lot.id, holderId: lot.holderId, worthCp: worth });
    } else if (lot.pick != null && order.includes(lot.pick)) {
      picks.push({ lot, worth, memberId: lot.pick });
    } else if (lot.pick == null && stack) {
      pours.push({ lot, worth, stack });
    } else {
      undivided.leftInPot.push({ reason: "leftInPot", lotId: lot.id, worthCp: worth });
    }
  }
  return { picks, pours };
}

/**
 * Each member's owed value: the total times their share over all shares, floored to whole copper.
 * @param {string[]} order
 * @param {Map<string, number>} scaled
 * @param {number} shareTotal
 * @param {number} total
 * @returns {Ledger}
 */
function owedOf(order, scaled, shareTotal, total) {
  return Object.fromEntries(order.map((id) => [id, Number((BigInt(total) * BigInt(scaled.get(id) ?? 0)) / BigInt(shareTotal))]));
}

/**
 * Pour coin stacks by whole coins, the larger denomination first, each time to
 * the member with the largest balance that still covers one coin.
 * @param {string[]} order
 * @param {Pour[]} pours
 * @param {object} books  the plan's records, written as coin is poured
 * @param {Map<string, number>} books.balance  what each member is still owed
 * @param {Ledger} books.after  credited with the coin poured
 * @param {Get[]} books.gets  appended with each pour
 * @param {UndividedBook} books.undivided
 */
function pourCoin(order, pours, { balance, after, gets, undivided }) {
  const larger = [...pours].sort((a, b) => b.stack.cpEach - a.stack.cpEach);
  for (const { lot, stack } of larger) {
    let left = stack.count;
    while (left > 0) {
      const candidates = new Map(order.flatMap((id) => {
        const cp = balance.get(id) ?? 0;
        return cp >= stack.cpEach ? [[id, cp]] : [];
      }));
      const best = largest(candidates);
      if (!best) break;
      const count = Math.min(left, Math.floor(best[1] / stack.cpEach));
      gets.push({ lotId: lot.id, memberId: best[0], count });
      balance.set(best[0], best[1] - count * stack.cpEach);
      credit(after, best[0], count * stack.cpEach);
      left -= count;
    }
    if (left > 0) undivided.coinLeft.push({ reason: "coinLeft", lotId: lot.id, count: left, cp: left * stack.cpEach });
  }
}

/**
 * Plan the division of a pot's counted treasure.
 *
 * `members` are `{id, share}`; a null share, like a zero one, takes nothing and
 * is listed. `lots` are the pot's counted cards, `{id, worthCp, holderId, pick,
 * coin?}` with `coin` `{denom, count, cpEach}` on a stack of coins: a lot a
 * member already holds counts against that member; an unclaimed lot goes whole
 * to its `pick`; an unclaimed coin stack with no pick is poured; any other lot
 * with no pick stays in the pot. `coin` is a list of further unclaimed coin
 * stacks of the same lot shape, poured with them. `alsoHolds` is `{memberId:
 * cp}`, value a member holds outside the pot, which is divided with the rest.
 *
 * A member's owed value is the total times their share over all shares, floored
 * to whole copper. Coin is poured by whole coins, the larger denomination first,
 * each time to the member with the largest balance, if it still covers one
 * coin, splitting a stack across members where it must. The settlements square
 * what is left once the pour is done.
 *
 * `owed`, `holds` (before the plan's `gets`) and `after` (after them) are
 * `{memberId: cp}`. A `gets` row is a whole lot (`{lotId, memberId}`) or a
 * count of a stack's coins (`{lotId, memberId, count}`). `undivided` rows
 * carry a `reason`: `remainder` (the copper flooring left), `coinLeft` (coins
 * no member's balance still covers), `noWorth`, `leftInPot`, `outsideHolder`,
 * `outsideHolds`, `noShare` or `noShares`.
 *
 * @param {object} input
 * @param {(Member | null | undefined)[] | undefined} [input.members]
 * @param {(Lot | null | undefined)[] | undefined} [input.lots]
 * @param {(Lot | null | undefined)[] | undefined} [input.coin]
 * @param {Record<string, unknown> | null | undefined} [input.alsoHolds]
 * @returns {ShareOutPlan}
 */
export function planShareOut({ members = [], lots = [], coin = [], alsoHolds = {} } = {}) {
  const { roster, order, scaled, shareTotal } = rosterOf(members);
  /** @type {UndividedBook} */
  const undivided = { remainder: [], coinLeft: [], noWorth: [], leftInPot: [], other: [], noShare: [] };
  for (const m of roster) {
    if (m.share == null) undivided.noShare.push({ reason: "noShare", memberId: m.id });
  }

  const holds = outsideHolds(order, alsoHolds ?? {}, undivided);
  const { picks, pours } = sortLots([...lots, ...coin].filter(hasId), order, holds, undivided);

  if (!shareTotal) {
    // Nobody shares: nothing is handed over, and every lot that would have been stays.
    for (const { lot, worth } of [...picks, ...pours]) {
      undivided.leftInPot.push({ reason: "leftInPot", lotId: lot.id, worthCp: worth });
    }
    return {
      owed: ledgerOf(order),
      holds,
      after: { ...holds },
      gets: [],
      settlements: [],
      undivided: [{ reason: "noShares" }, ...undivided.noShare, ...undivided.noWorth, ...undivided.leftInPot, ...undivided.other],
    };
  }

  const after = { ...holds };
  /** @type {Get[]} */
  const gets = [];
  for (const { lot, worth, memberId } of picks) {
    credit(after, memberId, worth);
    gets.push({ lotId: lot.id, memberId });
  }

  // Everything counted: what members hold, what is handed whole, and the coin to pour.
  const total = Object.values(holds).reduce((a, b) => a + b, 0)
    + picks.reduce((a, p) => a + p.worth, 0)
    + pours.reduce((a, p) => a + p.worth, 0);
  const owed = owedOf(order, scaled, shareTotal, total);
  const given = order.reduce((a, id) => a + (owed[id] ?? 0), 0);
  if (total - given) undivided.remainder.push({ reason: "remainder", cp: total - given });

  const balance = new Map(order.map((id) => [id, (owed[id] ?? 0) - (after[id] ?? 0)]));
  pourCoin(order, pours, { balance, after, gets, undivided });

  return {
    owed,
    holds,
    after,
    gets,
    settlements: settle(order, balance),
    undivided: [
      ...undivided.remainder,
      ...undivided.coinLeft,
      ...undivided.noWorth,
      ...undivided.leftInPot,
      ...undivided.other,
      ...undivided.noShare,
    ],
  };
}
