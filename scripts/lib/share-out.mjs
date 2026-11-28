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

/** A figure as whole copper, or null where it is no non-negative finite number. */
const cpOf = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};

/** The coin stack a lot carries as `{denom, count, cpEach}`, or null where it is not a usable stack. */
function stackOf(lot) {
  const count = cpOf(lot?.coin?.count);
  const cpEach = cpOf(lot?.coin?.cpEach);
  return count && cpEach ? { denom: lot.coin.denom ?? null, count, cpEach } : null;
}

/** A lot's worth in whole copper: its stated worth, else its coin stack's, else null. */
function worthOfLot(lot) {
  const stated = cpOf(lot?.worthCp);
  if (stated) return stated;
  const stack = stackOf(lot);
  return stack ? stack.count * stack.cpEach : stated;
}

/**
 * Settle what is left over: a member who is over by exactly what another is
 * short pays that one, then the most-over member pays the member most short
 * (an exact match first). Greedy, so at most one transfer fewer than the
 * members out of balance; the fewest possible is not proven.
 */
function settle(order, balance) {
  const over = new Map();
  const short = new Map();
  for (const id of order) {
    const b = balance.get(id);
    if (b < 0) over.set(id, -b);
    else if (b > 0) short.set(id, b);
  }
  const out = [];
  const move = (from, to, cp) => {
    out.push({ from, to, cp });
    over.set(from, over.get(from) - cp);
    short.set(to, short.get(to) - cp);
    if (!over.get(from)) over.delete(from);
    if (!short.get(to)) short.delete(to);
  };
  const largest = (map) => {
    let best = null;
    for (const [id, cp] of map) if (best === null || cp > map.get(best)) best = id;
    return best;
  };

  for (const [from, cp] of [...over]) {
    const match = [...short].find(([, s]) => s === cp);
    if (match) move(from, match[0], cp);
  }
  while (over.size && short.size) {
    const from = largest(over);
    const exact = [...short].find(([, s]) => s === over.get(from));
    const to = exact ? exact[0] : largest(short);
    move(from, to, Math.min(over.get(from), short.get(to)));
  }
  return out;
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
 * @param {{id: string, share: number|null}[]} input.members
 * @param {object[]} input.lots
 * @param {object[]} [input.coin]
 * @param {Object<string, number>} [input.alsoHolds]
 * @returns {{owed: object, holds: object, after: object, gets: object[], settlements: object[], undivided: object[]}}
 */
export function planShareOut({ members = [], lots = [], coin = [], alsoHolds = {} } = {}) {
  const roster = members.filter((m) => m && m.id != null);
  const order = roster.map((m) => m.id);
  const isMember = new Set(order);
  const scaled = new Map(roster.map((m) => {
    const s = Number(m.share);
    return [m.id, Number.isFinite(s) && s > 0 ? Math.round(s * SHARE_SCALE) : 0];
  }));
  const shareTotal = [...scaled.values()].reduce((a, b) => a + b, 0);

  const undivided = { remainder: [], coinLeft: [], noWorth: [], leftInPot: [], other: [], noShare: [] };
  for (const m of roster) if (m.share == null) undivided.noShare.push({ reason: "noShare", memberId: m.id });

  const holds = Object.fromEntries(order.map((id) => [id, 0]));
  for (const id of order) holds[id] += cpOf(alsoHolds?.[id]) ?? 0;
  for (const id of Object.keys(alsoHolds ?? {})) {
    if (!isMember.has(id) && cpOf(alsoHolds[id])) undivided.other.push({ reason: "outsideHolds", memberId: id, cp: cpOf(alsoHolds[id]) });
  }

  const all = [...lots, ...coin].filter((l) => l && l.id != null);
  const picks = []; // unclaimed lots whole to a member
  const pours = []; // coin stacks to pour
  for (const lot of all) {
    const worth = worthOfLot(lot);
    if (!worth) {
      undivided.noWorth.push({ reason: "noWorth", lotId: lot.id });
      continue;
    }
    if (lot.holderId != null) {
      if (isMember.has(lot.holderId)) holds[lot.holderId] += worth;
      else undivided.other.push({ reason: "outsideHolder", lotId: lot.id, holderId: lot.holderId, worthCp: worth });
      continue;
    }
    if (lot.pick != null && isMember.has(lot.pick)) picks.push({ lot, worth });
    else if (lot.pick == null && stackOf(lot)) pours.push({ lot, stack: stackOf(lot), worth });
    else undivided.leftInPot.push({ reason: "leftInPot", lotId: lot.id, worthCp: worth });
  }

  const owed = Object.fromEntries(order.map((id) => [id, 0]));
  if (!shareTotal) {
    // Nobody shares: nothing is handed over, and every lot that would have been stays.
    for (const { lot, worth } of [...picks, ...pours]) undivided.leftInPot.push({ reason: "leftInPot", lotId: lot.id, worthCp: worth });
    return {
      owed, holds, after: { ...holds }, gets: [], settlements: [],
      undivided: [{ reason: "noShares" }, ...undivided.noShare, ...undivided.noWorth, ...undivided.leftInPot, ...undivided.other],
    };
  }

  const after = { ...holds };
  const gets = [];
  for (const { lot, worth } of picks) {
    after[lot.pick] += worth;
    gets.push({ lotId: lot.id, memberId: lot.pick });
  }

  // Everything counted: what members hold, what is handed whole, and the coin to pour.
  const total = Object.values(holds).reduce((a, b) => a + b, 0)
    + picks.reduce((a, p) => a + p.worth, 0)
    + pours.reduce((a, p) => a + p.worth, 0);
  let given = 0;
  for (const id of order) {
    owed[id] = Number((BigInt(total) * BigInt(scaled.get(id))) / BigInt(shareTotal));
    given += owed[id];
  }
  if (total - given) undivided.remainder.push({ reason: "remainder", cp: total - given });

  const balance = new Map(order.map((id) => [id, owed[id] - after[id]]));
  const larger = [...pours].sort((a, b) => b.stack.cpEach - a.stack.cpEach);
  for (const { lot, stack } of larger) {
    let left = stack.count;
    while (left > 0) {
      let best = null;
      for (const id of order) {
        if (balance.get(id) >= stack.cpEach && (best === null || balance.get(id) > balance.get(best))) best = id;
      }
      if (best === null) break;
      const count = Math.min(left, Math.floor(balance.get(best) / stack.cpEach));
      gets.push({ lotId: lot.id, memberId: best, count });
      balance.set(best, balance.get(best) - count * stack.cpEach);
      after[best] += count * stack.cpEach;
      left -= count;
    }
    if (left > 0) undivided.coinLeft.push({ reason: "coinLeft", lotId: lot.id, count: left, cp: left * stack.cpEach });
  }

  return {
    owed, holds, after, gets,
    settlements: settle(order, balance),
    undivided: [
      ...undivided.remainder, ...undivided.coinLeft, ...undivided.noWorth,
      ...undivided.leftInPot, ...undivided.other, ...undivided.noShare,
    ],
  };
}
