/**
 * The rewards window's Treasure section, Foundry-free: the lots and the holder
 * forms, the member rows and the plan behind them, the Divide gate and its
 * reason, the input sent to the pot's `divide`, the settlements' payments and
 * the card a division posts. Every name, count and figure here is this file's
 * own invention, in copper unless a field says gp.
 */
import { LEAVE, buildTreasureView, cpText, divisionCard, gpToCp, parseFigure, payTransfers, transfersOf } from "../scripts/formation/rewards-view.mjs";
import { recoveredFrom, treasureXp } from "../scripts/formation/treasure-xp.mjs";
import { holdsThat as ok, passed as checks, sameAs as eq } from "./suite.mjs";

const PARTY = "party-1";
const person = (id, share = 1, over = {}) => ({ id, name: `Member ${id}`, shareInfo: { share, reason: "full", ...over.info }, reasonText: over.reasonText ?? "a full share" });
const lot = (cardId, over = {}) => ({ cardId, name: `Lot ${cardId}`, kind: "item", coin: null, worth: { cp: null, source: null }, claimedBy: null, holderId: null, ...over });
const coin = (cardId, count, cpEach) => lot(cardId, { kind: "coin", coin: { denom: `d${cpEach}`, count, cpEach }, worth: { cp: count * cpEach, source: "stated" } });
const item = (cardId, cp, source = "stated", over = {}) => lot(cardId, { worth: { cp, source }, ...over });
const claim = (holderId, name = "Someone") => ({ holderId, claimedBy: { actorUuid: `Actor.${holderId ?? "x"}`, actorName: name, placeUuid: null, placeName: "" } });
const pot = (lots, over = {}) => ({ potId: "pot-1", uuid: "Cards.pot-1", name: "A pot", partyId: PARTY, mayDivide: true, faceDown: 0, lots, ...over });
const GM = { isGM: true, gmConnected: true };
const PLAYER = { isGM: false, gmConnected: true };
const view = (over) => buildTreasureView({ formationId: PARTY, seat: GM, ...over });
const row = (v, id) => v.members.find((m) => m.id === id);

/* --- figures --- */
{
  eq([parseFigure("2.5"), parseFigure(" "), parseFigure("-1"), parseFigure("x"), parseFigure(null), parseFigure("0")], [2.5, null, null, null, null, 0], "a figure is a non-negative number or none");
  eq([gpToCp("1.25"), gpToCp("0.29"), gpToCp(""), gpToCp("0")], [125, 29, null, 0], "gp becomes whole copper without floating-point loss");
  eq([cpText(0), cpText(150), cpText(5), cpText(12_000)], ["0", "1.5", "0.05", "120"], "copper reads as gp to the copper");
}

/* --- an even pour: holds + also holds + gets squares to owed --- */
{
  const lots = [coin("g", 4, 100), coin("s", 10, 10), item("sw", 200, "stated", claim("A", "Member A"))];
  const v = view({ members: [person("A"), person("B")], pots: [pot(lots)] });
  eq(v.lots.map((l) => l.cardId), ["g", "s", "sw"], "every lot is a row, in the pot's order");
  eq(v.lots[0].holder.kind, "pick", "an unclaimed coin stack has a holder select");
  eq(v.lots[0].holder.options.map((o) => o.value), ["", "A", "B", LEAVE], "a coin stack pours by default, may go whole to a member, or stay");
  eq(v.lots[0].holder.options.find((o) => o.selected).value, "", "and reads Pour by share until told otherwise");
  eq(v.lots[2].holder, { kind: "taken", name: "Member A", counted: true }, "a card a member took names its taker and counts");
  eq(v.lots[0].worthValue, "4", "a coin stack's worth is its coins");
  for (const m of v.members) {
    eq(m.owedCp, 350, `owed to ${m.id}`);
    eq(m.holdsCp + m.getsCp + m.netCp, m.owedCp, `holds, gets and settlements square to owed for ${m.id}`);
  }
  eq([row(v, "A").holdsCp, row(v, "A").getsCp, row(v, "B").holdsCp, row(v, "B").getsCp], [200, 150, 0, 350], "the taken card is A's hold; the pour fills the rest");
  eq(v.settlements, [], "an exact pour needs no settlement");
  eq(v.divide, { enabled: true, reason: null }, "and Divide is open");
  eq(v.needsPot, true, "a pot with lots goes through the pot's divide");

  // A hand entry is divided with the rest.
  const held = view({ members: [person("A"), person("B")], pots: [pot(lots)], draft: { alsoHolds: { B: "1" } } });
  eq([row(held, "A").owedCp, row(held, "B").owedCp], [400, 400], "also-holds counts in the total");
  for (const m of held.members) eq(m.holdsCp + Number(gpToCp(m.alsoValue) ?? 0) + m.getsCp + m.netCp, m.owedCp, `with also holds, ${m.id} squares`);
}

/* --- a pick hands an item whole; the rest settle between members --- */
{
  const lots = [item("idol", 1000)];
  const v = view({ members: [person("A"), person("B")], pots: [pot(lots)], draft: { picks: { idol: "A" } } });
  eq(v.lots[0].holder.options.map((o) => o.value), [LEAVE, "A", "B"], "an item may stay or go whole to a member");
  eq(v.lots[0].holder.options.find((o) => o.selected).value, "A", "the pick shows");
  eq([row(v, "A").holdsCp, row(v, "A").netCp, row(v, "B").netCp], [1000, -500, 500], "the picked item is held and the difference is paid");
  eq(v.settlements.map((s) => [s.from, s.to, s.cp]), [["A", "B", 500]], "one settlement");
  ok(v.settlements[0].text.includes("Member A") && v.settlements[0].text.includes('"gp":"5"'), "and it reads who pays whom and how much");
  eq(v.input.picks, { idol: "A" }, "the pick is sent");
  const none = view({ members: [person("A"), person("B")], pots: [pot(lots)] });
  eq(none.lots[0].holder.options.find((o) => o.selected).value, LEAVE, "an item left alone stays in the pot");
  eq(none.undivided.map((u) => u.code), ["leftInPot"], "and is listed not divided");
  eq(none.divide, { enabled: false, reason: "nothing" }, "with nothing to move, Divide says so");
  eq(none.input.picks, {}, "a lot left alone sends no pick");
  const out = view({ members: [person("A"), person("B", 0)], pots: [pot(lots)], draft: { picks: { idol: "B" } } });
  eq(out.input.picks, { idol: LEAVE }, "a pick of a member out of the plan is sent as leave, as the relay reads it");
  eq(out.plan.gets, [], "and nothing is handed");
}

/* --- shares: typed, imported, none, left out --- */
{
  const members = [
    person("A", 1),
    person("H", 0.5, { info: { from: "record" }, reasonText: "a henchman's share" }),
    person("I", 0.25, { info: { from: "imported", cite: "RR ch. 4 p. 1" } }),
    person("N", null, { reasonText: "a henchman's share" }),
    person("M", 0, { reasonText: "paid in wages" }),
  ];
  const v = view({ members, pots: [pot([item("i", 750)])], draft: { picks: { i: "A" } } });
  eq(v.members.map((m) => m.id), ["A", "H", "I", "N"], "a member with no share to take is not a row");
  eq(v.leftOut.map((o) => o.id), ["M"], "and is listed as left out");
  eq(v.input.shares, { A: 1, H: 0.5, I: 0.25, M: 0 }, "every share shown is sent, a left-out member's as zero, a blank share not at all");
  eq(row(v, "N").shareValue, "", "a henchman with no share set has a blank field");
  ok(row(v, "N").shareTip.includes("tip.shareNone"), "whose tooltip carries the page alone");
  ok(row(v, "H").shareTip.includes("tip.shareRecord"), "a record's share names the record");
  ok(row(v, "I").shareTip.includes("RR ch. 4 p. 1"), "an imported share names its page");
  ok(row(v, "A").shareTip.includes("tip.shareFull"), "a full share says so");
  ok(v.undivided.some((u) => u.code === "noShare" && u.text.includes("Member N")), "a member with no share is listed");
  ok(v.undivided.some((u) => u.code === "leftOut" && u.text.includes("paid in wages")), "and so is a member left out, with why");
  // 750 over shares 1.75: A 428, H 214, I 107.
  eq([row(v, "A").owedCp, row(v, "H").owedCp, row(v, "I").owedCp, row(v, "N").owedCp], [428, 214, 107, 0], "owed follows the shares; a blank share is owed nothing");
  ok(row(v, "A").owedTip.includes("tip.owed"), "owed shows its parts");

  const typed = view({ members, pots: [pot([item("i", 750)])], draft: { shares: { A: "2", H: "0", N: "1" }, picks: { i: "A" } } });
  eq(typed.input.shares, { A: 2, H: 0, I: 0.25, N: 1, M: 0 }, "a typed share is for this division and is sent as typed");
  ok(row(typed, "A").shareTip.includes("tip.shareTyped"), "its tooltip says it is typed");
  eq(typed.leftOut.map((o) => o.id).sort(), ["H", "M"], "a share typed as zero leaves the member out");
  eq(row(typed, "H").owedCp, null, "and owes nothing in the plan");
  const cleared = view({ members, pots: [pot([item("i", 750)])], draft: { shares: { A: "" } } });
  eq(cleared.input.shares.A, undefined, "a cleared share is sent as no share");
}

/* --- worths: the lot's own, typed, blank --- */
{
  const lots = [item("a", 500, "mask"), item("b", null), coin("c", 3, 100)];
  const v = view({ members: [person("A")], pots: [pot(lots)] });
  eq(v.lots.map((l) => l.worthValue), ["5", "", "3"], "a worth is prefilled from the pot, blank where the pot has none");
  ok(v.lots[0].worthTip.includes("tip.worth") && v.lots[0].worthTip.includes("source.mask"), "and its tooltip names the source");
  ok(v.lots[1].worthTip.includes("tip.worthNone"), "a blank worth carries the page reference alone");
  ok(v.undivided.some((u) => u.code === "noWorth"), "a lot with no worth is listed");
  const typed = view({ members: [person("A")], pots: [pot(lots)], draft: { worths: { a: "7.5", b: "2", c: "99" } }, cites: { worth: "P" } });
  eq(typed.input.worths, { a: 750, b: 200 }, "a typed worth is sent in copper; a coin stack's is not");
  ok(typed.lots[0].worthTip.includes("tip.worthTyped"), "a typed worth says what it stands over");
  ok(typed.lots[1].worthTip.includes("tip.worthTypedNone"), "and over nothing");
  eq(typed.lots[2].worthValue, "3", "a coin stack ignores a typed worth");
  const found = recoveredFrom([pot([...lots.slice(1), { ...item("a", 500), weight6: 12 }])], PARTY, { worths: { b: "2" } });
  eq([treasureXp(found, { "pot-1": 100 }, { rate: 3, leastSpPerStone: 1 })?.xp, treasureXp(found, {}, { rate: 3, leastSpPerStone: 30 })?.light, treasureXp(found, {}, { rate: null, leastSpPerStone: 1 })], [27, ["Lot a"], null], "experience from treasure: the worth not paid for yet, without what is too heavy for its worth");
  const blank = view({ members: [person("A")], pots: [pot(lots)], draft: { worths: { a: "" } } });
  eq(blank.input.worths, {}, "a cleared worth is the lot's own and sends nothing");
  eq(blank.lots[0].worthValue, "", "and the field stays blank while the user types");
  eq(blank.lots[0].worthPlaceholder, "5", "with the lot's own as its placeholder");
  const zero = view({ members: [person("A")], pots: [pot([item("z", 900)])], draft: { worths: { z: "0" } } });
  ok(zero.undivided.some((u) => u.code === "noWorth"), "a worth typed as zero is no worth, as the relay reads it");
}

/* --- counted and uncounted claims --- */
{
  const lots = [item("m", 400, "stated", claim("A", "Member A")), item("o", 300, "stated", claim(null, "Stranger"))];
  const v = view({ members: [person("A"), person("B")], pots: [pot(lots)], draft: {} });
  eq(v.lots[1].holder, { kind: "outside", name: "Stranger" }, "a card held by no member is listed with its holder");
  ok(v.undivided.some((u) => u.code === "outsideHolder" && u.text.includes("Stranger")), "and is not divided");
  eq([row(v, "A").holdsCp, row(v, "B").holdsCp], [400, 0], "a member's taken card counts against the taker");
  eq(v.divide.enabled, true, "a taken card alone is a division: it is marked and settled");
  eq(v.settlements.map((s) => [s.from, s.to, s.cp]), [["A", "B", 200]], "the taker pays the difference");
  const off = view({ members: [person("A"), person("B")], pots: [pot(lots)], draft: { counts: { m: false } } });
  eq(off.lots[0].holder.counted, false, "Count cleared shows");
  eq([row(off, "A").holdsCp, off.settlements], [0, []], "and the card is not counted");
  eq(off.input.counts, { m: false }, "and is sent");
  eq(off.divide, { enabled: false, reason: "nothing" }, "leaving nothing to do");
  const gone = view({ members: [person("A"), person("B", 0)], pots: [pot([item("m", 400, "stated", claim("B", "Member B"))])] });
  eq(gone.lots[0].holder.kind, "outside", "a card held by a member left out is listed, not counted");
  eq(gone.lots[0].holder.name, "Member B", "under the member's own name");
}

/* --- the gate --- */
{
  const lots = [coin("g", 2, 100)];
  const members = [person("A"), person("B")];
  eq(view({ members, pots: [pot(lots)], seat: PLAYER }).divide, { enabled: true, reason: null }, "a player with a Judge connected may divide");
  eq(view({ members, pots: [pot(lots)], seat: { isGM: false, gmConnected: false } }).divide, { enabled: false, reason: "noGm" }, "a player with no Judge connected cannot move cards");
  eq(view({ members, pots: [pot(lots)], seat: { isGM: true, gmConnected: false } }).divide.enabled, true, "a Judge is the Judge's client");
  eq(view({ members, pots: [pot(lots, { mayDivide: false })], seat: GM }).divide, { enabled: false, reason: "notAuthorized" }, "a pot the seat may not divide is refused with the reason");
  eq(view({ members: [person("A", null), person("B", null)], pots: [pot(lots)] }).divide, { enabled: false, reason: "noShares" }, "with no shares set, nothing divides");

  // No pot: a division on hand entries alone needs no Judge.
  const none = view({ members, pots: [], draft: { alsoHolds: { A: "10" } }, seat: { isGM: false, gmConnected: false } });
  eq([none.needsPot, none.hasPots, none.pot], [false, false, null], "no pot is hand entries only");
  eq(none.divide, { enabled: true, reason: null }, "and a player may settle them with no Judge");
  eq(none.settlements.map((s) => [s.from, s.to, s.cp]), [["A", "B", 500]], "A holds 10 gp by hand, so pays B half");
  const chosen = view({ members, pots: [pot(lots)], draft: { potId: "", alsoHolds: { A: "10" } }, seat: { isGM: false, gmConnected: false } });
  eq([chosen.needsPot, chosen.pot, chosen.divide.enabled], [false, null, true], "None chosen ignores the pot though it is there");
  const empty = view({ members, pots: [pot([])], draft: { alsoHolds: { A: "10" } }, seat: { isGM: false, gmConnected: false } });
  eq([empty.needsPot, empty.divide.enabled], [false, true], "a pot with no lots needs no Judge either");

  // Only the party's own pot is offered.
  const other = pot(lots, { potId: "pot-2", partyId: "party-2", name: "Other" });
  const both = view({ members, pots: [other, pot(lots)] });
  eq(both.pots, [{ id: "pot-1", uuid: "Cards.pot-1", name: "A pot", selected: true }], "another party's pot is not offered, and the party's is preselected");
  eq(view({ members, pots: [other] }).hasPots, false, "a world whose only pot is another party's has none");
  eq(view({ members, pots: [pot(lots, { potId: "pot-3" }), pot(lots)], draft: { potId: "pot-3" } }).pot.id, "pot-3", "a chosen pot stands");
  ok(view({ members, pots: [pot(lots, { faceDown: 2 })] }).undivided.some((u) => u.code === "faceDown"), "face-down cards are counted as a number");
}

/* --- coin by pick, and a left-in stack --- */
{
  const lots = [coin("g", 2, 100)];
  const members = [person("A"), person("B")];
  const toA = view({ members, pots: [pot(lots)], draft: { picks: { g: "A" } } });
  eq([row(toA, "A").holdsCp, toA.input.picks], [200, { g: "A" }], "a stack picked for a member goes whole");
  const left = view({ members, pots: [pot(lots)], draft: { picks: { g: LEAVE } } });
  eq([left.input.picks, left.divide.reason], [{ g: LEAVE }, "nothing"], "a stack left in the pot stays");
  eq(left.lots[0].holder.options.find((o) => o.selected).value, LEAVE, "and the select says so");
  const small = view({ members, pots: [pot([coin("c", 1, 1000)])], draft: {} });
  ok(small.undivided.some((u) => u.code === "coinLeft"), "a coin larger than any balance is listed left");
}

/* --- payments --- */
{
  const names = new Map([["A", { name: "Member A" }], ["B", { name: "Member B" }]]);
  const transfers = transfersOf([{ from: "A", to: "B", cp: 250 }, { from: "A", to: "Z", cp: 10 }, { from: "B", to: "A", cp: 0 }], names);
  eq(transfers, [{ from: "A", to: "B", fromName: "Member A", toName: "Member B", cp: 250, gp: 2.5 }], "a settlement becomes a transfer in gp; one with no known payee is dropped");

  const calls = [];
  const script = [{ ok: true }];
  let r = await payTransfers(transfers, async (t, o) => { calls.push(o); return script.shift(); });
  eq([r.paid.length, r.owed.length, calls], [1, 0, [{}]], "a payment that lands is paid");

  calls.length = 0;
  const steps = [{ ok: false, reason: "noChange" }, { ok: true, paidCp: 200, arrearsCp: 50 }];
  r = await payTransfers(transfers, async (t, o) => { calls.push(o); return steps.shift(); });
  eq(calls, [{}, { upTo: true }], "no change is retried for the coin that is there");
  eq([r.paid.map((p) => p.cp), r.owed.map((o) => [o.cp, o.why])], [[200], [[50, "noChange"]]], "what was paid and what is owed");

  const none = await payTransfers(transfers, async (t, o) => (o.upTo ? { ok: false, reason: "insufficient" } : { ok: false, reason: "noChange" }));
  eq([none.paid, none.owed.map((o) => [o.cp, o.why])], [[], [[250, "insufficient"]]], "a retry that fails lists the whole transfer owed");

  const refused = await payTransfers(transfers, async () => ({ ok: false, reason: "notTogether" }));
  eq(refused.owed.map((o) => [o.fromName, o.toName, o.cp, o.why]), [["Member A", "Member B", 250, "notTogether"]], "a refusal out of reach lists the debt");
  const thrown = await payTransfers(transfers, async () => undefined);
  eq(thrown.owed[0].why, "failed", "an answer with nothing in it is a failure");
  const full = await payTransfers(transfers, async (t, o) => (o.upTo ? { ok: true, paidCp: 0, arrearsCp: 250 } : { ok: false, reason: "noChange" }));
  eq([full.paid, full.owed.map((o) => o.cp)], [[], [250]], "a retry that pays nothing lists it all owed, and no payment");
}

/* --- the card --- */
{
  const result = {
    members: [{ id: "A", name: "Member A" }, { id: "B", name: "Member B" }],
    holds: { A: 200, B: 0 },
    after: { A: 350, B: 350 },
  };
  const card = divisionCard({
    potName: "A pot",
    result,
    paid: [{ fromName: "Member A", toName: "Member B", cp: 500 }],
    owed: [{ fromName: "Member B", toName: "Member A", cp: 30 }],
    undivided: ["Lot x: no worth"],
  });
  eq(card.lines.map((l) => l.kind), ["got", "got", "paid", "owed", "undivided"], "what each got, what was paid, what is owed, what was not divided");
  ok(card.lines[0].text.includes("1.5"), "a member's take is their gain over what they held");
  ok(card.title.includes("A pot"), "the title names the pot");
  eq(divisionCard({ result: null, paid: [] }).lines, [], "a division that moved nothing says nothing");
  ok(divisionCard({ potName: "", paid: [] }).title.includes("card.titleBare"), "a settlement on hand entries names no pot");
}

console.log(`test-rewards-view: OK (${checks} checks: figures, the pour and its squares, picks, shares, worths, claims, the gate, payments, the card)`);
