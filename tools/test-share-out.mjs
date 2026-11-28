/**
 * Dividing found treasure by shares (Foundry-free): owed value, what is already
 * held, the coin pour, the settlements and what stays undivided. Every name,
 * count and rate here is this file's own invention, in copper.
 */
import assert from "node:assert/strict";
import { planShareOut } from "../scripts/lib/share-out.mjs";

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const ok = (cond, msg) => {
  assert.ok(cond, msg);
  checks++;
};

const mem = (id, share = 1) => ({ id, share });
const lot = (id, worthCp, over = {}) => ({ id, worthCp, holderId: null, pick: null, ...over });
const stack = (id, count, cpEach, over = {}) => lot(id, count * cpEach, { coin: { denom: `d${cpEach}`, count, cpEach }, ...over });

/** Every number anywhere in a plan is an integer. */
const wholes = (v) => (typeof v === "number" ? Number.isInteger(v) : v && typeof v === "object" ? Object.values(v).every(wholes) : true);

/** What each member's balance is once the settlements are applied. */
const squared = (plan, ids) => Object.fromEntries(ids.map((id) => {
  let bal = plan.owed[id] - plan.after[id];
  for (const s of plan.settlements) {
    if (s.from === id) bal += s.cp;
    if (s.to === id) bal -= s.cp;
  }
  return [id, bal];
}));

/* --- an even split: a claimed lot counts against its taker, a pick is handed over --- */
{
  const plan = planShareOut({
    members: [mem("A"), mem("B"), mem("C")],
    lots: [lot("l1", 600, { holderId: "A" }), lot("l2", 300, { holderId: "B" }), lot("l3", 100, { pick: "C" })],
  });
  eq(plan.owed, { A: 333, B: 333, C: 333 }, "a thousand over three shares floors to 333");
  eq(plan.holds, { A: 600, B: 300, C: 0 }, "a claimed lot is held by its taker");
  eq(plan.after, { A: 600, B: 300, C: 100 }, "and an unclaimed lot is held by its pick once handed over");
  eq(plan.gets, [{ lotId: "l3", memberId: "C" }], "the pick is the only lot handed over");
  eq(plan.settlements, [{ from: "A", to: "C", cp: 233 }, { from: "A", to: "B", cp: 33 }], "the most-over member pays the most short first");
  eq(plan.undivided, [{ reason: "remainder", cp: 1 }], "the copper flooring left is undivided");
  ok(wholes(plan), "every figure is whole");
}

/* --- uneven shares --- */
{
  const plan = planShareOut({ members: [mem("A", 1), mem("B", 0.5), mem("C", 0.25)], lots: [lot("l1", 700, { holderId: "A" })] });
  eq(plan.owed, { A: 400, B: 200, C: 100 }, "owed follows the shares");
  eq(plan.settlements, [{ from: "A", to: "B", cp: 200 }, { from: "A", to: "C", cp: 100 }]);
  eq(plan.undivided, [], "nothing is left");
  eq(squared(plan, ["A", "B", "C"]), { A: 0, B: 0, C: 0 }, "the settlements square every balance");
}
{
  // A decimal share never floors a whole figure down: 0.3 of 100 is 30.
  const plan = planShareOut({ members: [mem("A", 0.3), mem("B", 0.7)], lots: [lot("l1", 100, { holderId: "A" })] });
  eq(plan.owed, { A: 30, B: 70 }, "a decimal share is exact");
}

/* --- hand-entered value is divided with the pot --- */
{
  const plan = planShareOut({
    members: [mem("A"), mem("B"), mem("C"), mem("D")],
    lots: [],
    alsoHolds: { A: 250, B: 150, Z: 90 },
  });
  eq(plan.owed, { A: 100, B: 100, C: 100, D: 100 }, "value held outside the pot is in the total");
  eq(plan.holds, { A: 250, B: 150, C: 0, D: 0 });
  eq(plan.settlements, [{ from: "A", to: "C", cp: 100 }, { from: "A", to: "D", cp: 50 }, { from: "B", to: "D", cp: 50 }], "the fewest transfers greedy finds");
  eq(squared(plan, ["A", "B", "C", "D"]), { A: 0, B: 0, C: 0, D: 0 });
  eq(plan.undivided, [{ reason: "outsideHolds", memberId: "Z", cp: 90 }], "a holder who is no member is listed and not counted");
}

/* --- coin is poured to the largest balance, splitting a stack --- */
{
  const plan = planShareOut({ members: [mem("A", 3), mem("B", 1)], lots: [stack("c1", 10, 100)] });
  eq(plan.owed, { A: 750, B: 250 });
  eq(plan.gets, [{ lotId: "c1", memberId: "A", count: 7 }, { lotId: "c1", memberId: "B", count: 2 }], "the stack is split by whole coins");
  eq(plan.undivided, [{ reason: "coinLeft", lotId: "c1", count: 1, cp: 100 }], "the coin no balance still covers stays");
  eq(plan.after, { A: 700, B: 200 });
  eq(plan.settlements, [], "nothing is over");
}
{
  const plan = planShareOut({ members: [mem("A"), mem("B")], lots: [stack("c1", 10, 100)] });
  eq(plan.gets, [{ lotId: "c1", memberId: "A", count: 5 }, { lotId: "c1", memberId: "B", count: 5 }], "an even stack splits evenly, the first member first on a tie");
  eq(plan.undivided, []);
}
{
  // A card already held counts against its taker, and the pour fills the other balance.
  const plan = planShareOut({ members: [mem("A"), mem("B")], lots: [lot("l1", 500, { holderId: "B" }), stack("c1", 10, 100)] });
  eq(plan.owed, { A: 750, B: 750 }, "the held card is in the total");
  eq(plan.gets, [{ lotId: "c1", memberId: "A", count: 7 }, { lotId: "c1", memberId: "B", count: 2 }], "the member who holds less is poured first");
  eq(plan.holds, { A: 0, B: 500 });
  eq(plan.undivided, [{ reason: "coinLeft", lotId: "c1", count: 1, cp: 100 }]);
}
{
  // The larger denomination pours first, then the small coin fills what is left.
  const plan = planShareOut({ members: [mem("A"), mem("B")], lots: [stack("small", 30, 1), stack("big", 3, 100)] });
  eq(plan.owed, { A: 165, B: 165 });
  eq(plan.gets, [
    { lotId: "big", memberId: "A", count: 1 }, { lotId: "big", memberId: "B", count: 1 },
    { lotId: "small", memberId: "A", count: 30 },
  ], "big coin first, then the small");
  eq(plan.undivided, [{ reason: "coinLeft", lotId: "big", count: 1, cp: 100 }]);
  eq(plan.after, { A: 130, B: 100 });
}
{
  // A coin stack nothing can take stays whole in the pot.
  const plan = planShareOut({ members: [mem("A"), mem("B")], lots: [lot("l1", 100, { holderId: "A" }), stack("c1", 1, 100)] });
  eq(plan.gets, [{ lotId: "c1", memberId: "B", count: 1 }]);
  const none = planShareOut({ members: [mem("A"), mem("B")], lots: [stack("c1", 1, 100)] });
  eq(none.owed, { A: 50, B: 50 });
  eq(none.gets, [], "one coin worth more than any share goes to nobody");
  eq(none.undivided, [{ reason: "coinLeft", lotId: "c1", count: 1, cp: 100 }]);
}
{
  const plan = planShareOut({ members: [mem("A")], lots: [], coin: [stack("loose", 4, 10)] });
  eq(plan.gets, [{ lotId: "loose", memberId: "A", count: 4 }], "the loose coin list is poured like a stack lot");
}
{
  // A stack with a pick goes whole to it, never poured.
  const plan = planShareOut({ members: [mem("A"), mem("B")], lots: [stack("c1", 10, 100, { pick: "B" })] });
  eq(plan.gets, [{ lotId: "c1", memberId: "B" }]);
  eq(plan.settlements, [{ from: "B", to: "A", cp: 500 }], "and the one who took it pays the other");
}

/* --- flooring --- */
{
  const plan = planShareOut({ members: [mem("A"), mem("B"), mem("C")], lots: [lot("l1", 1000, { holderId: "A" })] });
  eq(plan.owed, { A: 333, B: 333, C: 333 });
  eq(plan.undivided, [{ reason: "remainder", cp: 1 }], "the copper left by flooring");
  eq(plan.settlements, [{ from: "A", to: "B", cp: 333 }, { from: "A", to: "C", cp: 333 }]);
}

/* --- a member with no share --- */
{
  const plan = planShareOut({ members: [mem("A"), mem("B", null), mem("C")], lots: [lot("l1", 400, { holderId: "B" })] });
  eq(plan.owed, { A: 200, B: 0, C: 200 }, "a null share is owed nothing");
  eq(plan.settlements, [{ from: "B", to: "A", cp: 200 }, { from: "B", to: "C", cp: 200 }], "and hands back what it holds");
  eq(plan.undivided, [{ reason: "noShare", memberId: "B" }], "and is listed");
  const zero = planShareOut({ members: [mem("A"), mem("B", 0)], lots: [lot("l1", 100, { holderId: "A" })] });
  eq(zero.undivided, [], "a zero share is a share, and is not listed");
  eq(zero.owed, { A: 100, B: 0 });
}
{
  const plan = planShareOut({ members: [mem("A", null), mem("B", null)], lots: [lot("l1", 100, { holderId: "A" }), lot("l2", 50, { pick: "B" })] });
  eq(plan.gets, [], "with nobody sharing nothing is handed over");
  eq(plan.settlements, []);
  eq(plan.undivided, [
    { reason: "noShares" }, { reason: "noShare", memberId: "A" }, { reason: "noShare", memberId: "B" },
    { reason: "leftInPot", lotId: "l2", worthCp: 50 },
  ], "with nobody sharing, a pick stays in the pot and the reason is named");
  eq(planShareOut({ members: [], lots: [lot("l1", 100)] }).owed, {}, "no members, no owing");
}

/* --- lots with no worth, lots left in the pot, lots held by outsiders --- */
{
  const plan = planShareOut({
    members: [mem("A"), mem("B")],
    lots: [
      lot("l1", 200, { holderId: "A" }),
      lot("blank", null, { pick: "B" }),
      lot("zero", 0, { holderId: "A" }),
      lot("left", 90),
      lot("stray", 70, { pick: "Z" }),
      lot("away", 60, { holderId: "Z" }),
    ],
  });
  eq(plan.owed, { A: 100, B: 100 }, "only what is divided is counted");
  eq(plan.gets, [], "a lot with no worth, one left in the pot and one picked for a stranger are not handed over");
  eq(plan.undivided, [
    { reason: "noWorth", lotId: "blank" },
    { reason: "noWorth", lotId: "zero" },
    { reason: "leftInPot", lotId: "left", worthCp: 90 },
    { reason: "leftInPot", lotId: "stray", worthCp: 70 },
    { reason: "outsideHolder", lotId: "away", holderId: "Z", worthCp: 60 },
  ]);
  eq(plan.settlements, [{ from: "A", to: "B", cp: 100 }]);
}

/* --- settlements are minimal and balance --- */
{
  const ids = ["A", "B", "C", "D", "E"];
  const plan = planShareOut({
    members: ids.map((id) => mem(id)),
    lots: [lot("l1", 700, { holderId: "A" }), lot("l2", 200, { holderId: "B" }), lot("l3", 100, { holderId: "C" })],
  });
  eq(plan.owed, { A: 200, B: 200, C: 200, D: 200, E: 200 });
  eq(plan.settlements, [{ from: "A", to: "D", cp: 200 }, { from: "A", to: "E", cp: 200 }, { from: "A", to: "C", cp: 100 }], "the most-over member pays the most short, the earlier on a tie");
  eq(squared(plan, ids), { A: 0, B: 0, C: 0, D: 0, E: 0 }, "every balance is squared");
  ok(plan.settlements.length < ids.length, "never more transfers than members");
}
{
  // A holds exactly its share; B is over by 100 and C short by 100.
  const plan = planShareOut({ members: [mem("A"), mem("B"), mem("C")], lots: [lot("l1", 100, { holderId: "A" }), lot("l2", 200, { holderId: "B" })] });
  eq(plan.settlements, [{ from: "B", to: "C", cp: 100 }], "one transfer settles it, and the member in balance is left out");
}
{
  // No payer is over by what a receiver is short: greedy, and the last two transfers close D exactly.
  const plan = planShareOut({
    members: [mem("A"), mem("B"), mem("C"), mem("D")],
    lots: [lot("l1", 300, { holderId: "A" }), lot("l2", 200, { holderId: "B" })],
  });
  eq(plan.owed, { A: 125, B: 125, C: 125, D: 125 });
  eq(plan.settlements, [{ from: "A", to: "C", cp: 125 }, { from: "B", to: "D", cp: 75 }, { from: "A", to: "D", cp: 50 }], "greedy where no exact match exists");
  eq(squared(plan, ["A", "B", "C", "D"]), { A: 0, B: 0, C: 0, D: 0 });
}

/* --- determinism --- */
{
  const input = () => ({
    members: [mem("A", 2), mem("B", 1), mem("C", 1)],
    lots: [stack("c1", 7, 10), stack("c2", 5, 10), lot("l1", 55, { holderId: "C" }), lot("l2", 40, { pick: "B" })],
    alsoHolds: { A: 12 },
  });
  const first = planShareOut(input());
  eq(planShareOut(input()), first, "the same input gives the same plan");
  eq(JSON.stringify(planShareOut(input())), JSON.stringify(first), "in the same key order");
  ok(wholes(first), "and every figure is whole");

  // Equal balances: the earlier member takes the coin, and swapping members swaps who that is.
  const one = (members) => planShareOut({ members, lots: [stack("c1", 1, 10), lot("l1", 10, { holderId: "Z" })] }).gets;
  const withZ = (members) => [...members, mem("Z", 0)];
  eq(one(withZ([mem("A", 1), mem("B", 1)])), [{ lotId: "c1", memberId: "A", count: 1 }], "ties go to the earlier member");
  eq(one(withZ([mem("B", 1), mem("A", 1)])), [{ lotId: "c1", memberId: "B", count: 1 }]);
  // Two stacks of one rate pour in lot order.
  const two = planShareOut({ members: [mem("A"), mem("B")], lots: [stack("x", 1, 10), stack("y", 1, 10)] }).gets;
  eq(two, [{ lotId: "x", memberId: "A", count: 1 }, { lotId: "y", memberId: "B", count: 1 }], "ties go to the earlier lot");
}

/* --- inputs that are no figure --- */
{
  const plan = planShareOut({ members: [mem("A"), mem("B")], lots: [lot("l1", 10.9, { holderId: "A" }), lot("l2", -5, { holderId: "A" }), lot("l3", "x", { holderId: "A" })], alsoHolds: { B: 2.5 } });
  eq(plan.holds, { A: 10, B: 2 }, "a fraction of a copper is floored; a negative or non-number is no worth");
  ok(wholes(plan), "no float leaves");
  eq(planShareOut().owed, {}, "no input is an empty plan");
}

console.log(`test-share-out: OK (${checks} checks: split, uneven shares, held and picked lots, coin pour and split, remainder, null share, no worth, left in pot, settlements, determinism)`);
