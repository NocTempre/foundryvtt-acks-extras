/**
 * The treasure relay's guards, over a fake pot store: the attested sender, the
 * phase, ownership of the target, the in-flight key, one request at a time, a
 * Card planted outside `order`. Every name here is this file's own invention.
 */
import assert from "node:assert/strict";
import { PHASE, REFUSAL } from "../scripts/treasure/constants.mjs";
import { normalizePot, normalizeTruth } from "../scripts/treasure/pot-logic.mjs";
import { createRelay } from "../scripts/treasure/pot-relay.mjs";
import * as relayRules from "../scripts/treasure/pot-relay.mjs";
import { splitCoin } from "../scripts/treasure/grab-pot.mjs";
import { findLots } from "../scripts/treasure/divide-logic.mjs";

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const ok = (c, msg) => {
  assert.ok(c, msg);
  checks++;
};

const users = {
  gm: { id: "gm", isGM: true },
  anna: { id: "anna", isGM: false },
  ben: { id: "ben", isGM: false },
  out: { id: "out", isGM: false },
  pat: { id: "pat", isGM: false },
};
const owners = { "Actor.cleo": ["anna", "pat"], "Actor.dina": ["ben", "pat"], "Actor.eli": ["pat"], "Actor.npc": [] };

/**
 * Foundry's ownership levels as the fake pile answers them: a seat is seated
 * at LIMITED or better, and a Judge always. The table is read at each act, so a
 * test changes a seat's level between two requests.
 */
const NONE = 0;
const LIMITED = 1;
const OBSERVER = 2;
const OWNER = 3;

/** A relay over one fake pot, with a log of every write and every delivery. */
function world({ pot = {}, cards, deliver, setClaimDelay = 0, dealDelay = 0, party, levels = { anna: LIMITED, ben: LIMITED } } = {}) {
  const store = {
    pot: normalizePot({ phase: PHASE.open, audience: ["anna", "ben"], order: ["a", "b"], ...pot }),
    cards: cards ?? [
      { id: "a", face: null, value: 0, truth: normalizeTruth({ label: "Spoon" }) },
      { id: "b", face: 0, value: 0, truth: normalizeTruth({ label: "Ladle" }) },
      { id: "planted", face: 0, value: 0, truth: normalizeTruth({ label: "Plant" }) },
    ],
  };
  const log = { flips: [], claims: [], delivered: [], closes: [], deals: [], splits: [], marked: [] };
  const relay = createRelay({
    user: (id) => users[id] ?? null,
    self: () => users.gm,
    readPot: (id) => (id === "pot1" ? { id, pot: store.pot, cards: store.cards } : null),
    writeFlip: async (_id, update) => {
      log.flips.push(update);
      const c = store.cards.find((x) => x.id === update._id);
      c.face = update.face;
    },
    seated: (_id, user) => user.isGM || (levels[user.id] ?? NONE) >= LIMITED,
    ownsPot: (_id, user) => user.isGM || (levels[user.id] ?? NONE) >= OWNER,
    closePot: async (_id, placeUuid) => {
      log.closes.push(placeUuid);
      return { ok: true, filed: placeUuid ? 1 : 0 };
    },
    dealOffered: async (_id, sender, how) => {
      log.deals.push([sender.id, how]);
      if (dealDelay) await new Promise((r) => setTimeout(r, dealDelay));
      store.pot = normalizePot({ ...store.pot, phase: PHASE.open, offered: false, offeredLair: false });
      return { ok: true, hoards: 2 };
    },
    party: party ?? (() => ({ members: [{ id: "m1", uuid: "Actor.cleo", ownerUuid: "Actor.cleo", name: "Cleo", capacity6: null, load6: null, casualty: false, hasDocument: true }], paceWith: () => 0 })),
    splitCard: async (_id, cardId, count) => {
      const card = store.cards.find((x) => x.id === cardId);
      const split = splitCoin(card.truth, count);
      if (!split) return null;
      const id = `s${log.splits.length + 1}`;
      log.splits.push([cardId, count, id]);
      store.cards.splice(store.cards.indexOf(card) + 1, 0, { id, face: 0, value: 0, truth: split.taken });
      card.truth = split.rest;
      const order = [...store.pot.order];
      order.splice(order.indexOf(cardId) + 1, 0, id);
      store.pot = normalizePot({ ...store.pot, order });
      return id;
    },
    markDivided: async (_id, ids) => {
      for (const id of ids) store.cards.find((x) => x.id === id).truth.divided = true;
      log.marked.push(...ids);
    },
    owns: (user, uuid) => user.isGM || (owners[uuid] ?? []).includes(user.id),
    hasActor: (uuid) => uuid in owners,
    ownedByTable: (uuid) => (owners[uuid] ?? []).length > 0,
    deliver: deliver ?? (async (truth, uuid) => {
      log.delivered.push([truth.label, uuid]);
      return { ok: true, name: `Name of ${uuid}` };
    }),
    setClaim: async (_id, cardId, claim) => {
      if (setClaimDelay) await new Promise((r) => setTimeout(r, setClaimDelay));
      log.claims.push([cardId, claim]);
      store.cards.find((x) => x.id === cardId).truth.claimedBy = claim;
    },
  });
  return { relay, store, log, levels };
}
const send = (w, payload) => w.relay.handle({ potId: "pot1", ...payload });

/* --- flip --- */
{
  const w = world();
  const r = await send(w, { op: "flip", cardId: "a", requestUserId: "anna" });
  ok(r.ok, "a seated player flips");
  eq(w.log.flips.length, 1);
  eq(Object.keys(w.log.flips[0]).sort(), ["_id", "face", "faces"], "faces and face are written in one update");
  eq((await send(w, { op: "flip", cardId: "a", requestUserId: "anna" })).reason, REFUSAL.alreadyUp, "no second turn");
  eq(w.log.flips.length, 1);
}
{
  const w = world();
  eq((await send(w, { op: "flip", cardId: "planted", requestUserId: "anna" })).reason, REFUSAL.notInPot, "a planted Card is ignored");
  eq((await send(w, { op: "flip", cardId: "a", requestUserId: "out" })).reason, REFUSAL.notAllowed, "a seat with no level on the pile");
  eq((await send(world({ pot: { flippers: ["ben"] } }), { op: "flip", cardId: "a", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "a seat not in flippers");
  eq((await send(w, { op: "flip", cardId: "a", requestUserId: "nobody" })).reason, REFUSAL.noUser, "an unknown sender");
  eq((await send(w, { op: "flip", cardId: "a", requestUserId: "anna", potId: "other" })).reason, REFUSAL.noPot, "an unknown pot");
  eq((await send(w, { op: "burn", cardId: "a", requestUserId: "anna" })).reason, REFUSAL.bad, "an unknown op");
  eq(w.log.flips.length, 0, "nothing was written by any refusal");
  for (const phase of [PHASE.staging, PHASE.closed]) {
    const x = world({ pot: { phase } });
    eq((await send(x, { op: "flip", cardId: "a", requestUserId: "anna" })).reason, REFUSAL.phase, `no flip while ${phase}`);
    eq((await send(x, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.phase, `no claim while ${phase}`);
    eq(x.log.flips.length + x.log.claims.length, 0);
  }
}

/* --- claim --- */
{
  const w = world();
  const r = await send(w, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" });
  ok(r.ok && !r.warn, "a player claims onto an actor they own");
  eq(w.log.delivered, [["Ladle", "Actor.cleo"]]);
  eq(w.store.cards[1].truth.claimedBy, { userId: "anna", actorUuid: "Actor.cleo", actorName: "Name of Actor.cleo" }, "the card is marked with who took it");
  eq((await send(w, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.claimed, "an already-claimed card");
  eq(w.log.delivered.length, 1, "no second delivery");
}
{
  const w = world();
  eq((await send(w, { op: "claim", cardId: "b", actorUuid: "Actor.dina", requestUserId: "anna" })).reason, REFUSAL.notOwner, "an actor the sender does not own");
  eq((await send(w, { op: "claim", cardId: "b", actorUuid: "Actor.nowhere", requestUserId: "anna" })).reason, REFUSAL.noTarget);
  eq((await send(w, { op: "claim", cardId: "b", requestUserId: "anna" })).reason, REFUSAL.noTarget, "a payload with no actor");
  eq((await send(w, { op: "claim", cardId: "a", actorUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.faceDown, "a face-down card");
  eq((await send(w, { op: "claim", cardId: "planted", actorUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.notInPot, "a planted Card");
  eq(w.log.delivered.length + w.log.claims.length, 0, "nothing was delivered or marked by any refusal");
  const judge = await send(w, { op: "claim", cardId: "b", actorUuid: "Actor.npc" });
  ok(judge.ok && judge.warn, "a Judge's own call (no attested sender) gives to any actor, with a warning");
}
{
  const w = world({ deliver: async () => ({ ok: false, reason: REFUSAL.keepsNoGoods }) });
  eq((await send(w, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.keepsNoGoods);
  eq(w.store.cards[1].truth.claimedBy, null, "a delivery that fails leaves the card unclaimed");
  const t = world({ deliver: async () => { throw new Error("boom"); } });
  eq((await send(t, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.failed, "a throwing delivery is a refusal");
  eq(t.store.cards[1].truth.claimedBy, null);
}

/* --- in flight: one at a time --- */
{
  const w = world({ setClaimDelay: 5 });
  const first = send(w, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" });
  const second = send(w, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" });
  eq((await second).reason, REFUSAL.busy, "a duplicate request is refused while the first is in flight");
  ok((await first).ok);
  eq(w.log.delivered.length, 1, "one delivery");
  ok(w.relay.busy.size === 0, "the key is released");
  eq((await send(w, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.claimed, "after the first settles the card is simply claimed");
}
{
  // Two seats claim the same card at once: the key is the pot, the act and the
  // card, so the second is refused whoever sent it.
  const w = world({ setClaimDelay: 5 });
  const a = send(w, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" });
  const b = send(w, { op: "claim", cardId: "b", actorUuid: "Actor.dina", requestUserId: "ben" });
  const results = [await a, await b];
  eq(results.filter((r) => r.ok).length, 1, "only one of two simultaneous claims lands");
  eq(w.log.delivered.length, 1);
}

/* --- a seat is its level on the pile, read when it acts --- */
{
  // LIMITED on the pile admits a seat the audience copy never named, on flip and claim.
  const w = world({ levels: { anna: LIMITED, ben: LIMITED, out: LIMITED } });
  ok((await send(w, { op: "flip", cardId: "a", requestUserId: "out" })).ok, "a seat holding LIMITED that is not in the audience copy flips");
  ok((await send(w, { op: "claim", cardId: "b", actorUuid: "Actor.npc", requestUserId: "out" })).reason === REFUSAL.notOwner, "and reaches the next guard on a claim");

  // NONE on the pile refuses a seat the audience copy still names, on every op.
  const n = world({ levels: { anna: NONE, ben: LIMITED } });
  eq((await send(n, { op: "flip", cardId: "a", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "a seat in the audience copy whose level is NONE is refused a flip");
  eq((await send(n, { op: "claim", cardId: "b", actorUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "and a claim");
  eq((await send(n, { op: "grab", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "and a Quick grab");
  eq(n.log.flips.length + n.log.claims.length + n.log.delivered.length, 0, "nothing was written");

  // The level is read at each act: a seat set to None after one turn is refused the next.
  const m = world();
  ok((await send(m, { op: "flip", cardId: "a", requestUserId: "ben" })).ok, "a seated seat flips");
  m.levels.ben = NONE;
  eq((await send(m, { op: "claim", cardId: "b", actorUuid: "Actor.dina", requestUserId: "ben" })).reason, REFUSAL.notAllowed, "the same seat set to None afterwards is refused");
  m.levels.ben = OBSERVER;
  ok((await send(m, { op: "claim", cardId: "b", actorUuid: "Actor.dina", requestUserId: "ben" })).ok, "and admitted again at a higher level");

  // A Judge is seated on every pile, and a Judge's own call (no attested sender) too.
  const g = world({ levels: {} });
  ok((await send(g, { op: "flip", cardId: "a", requestUserId: "gm" })).ok, "a Judge flips with no level in the table");
  ok((await send(g, { op: "claim", cardId: "b", actorUuid: "Actor.npc" })).ok, "a Judge's own call claims");
}

/* --- close: the pile's owner's, and the named place's --- */
{
  const w = world({ levels: { anna: OWNER, ben: LIMITED } });
  const r = await send(w, { op: "close", placeUuid: "Actor.cleo", requestUserId: "anna" });
  ok(r.ok && r.filed === 1, "an owner of the pile who owns the place closes and files there");
  eq(w.log.closes, ["Actor.cleo"], "the place reached the close");
  const bare = world({ levels: { anna: OWNER } });
  ok((await send(bare, { op: "close", requestUserId: "anna" })).ok, "an owner closes with no place named");
  eq(bare.log.closes, [null], "no place is passed on as null");
  const blank = world({ levels: { anna: OWNER } });
  ok((await send(blank, { op: "close", placeUuid: "", requestUserId: "anna" })).ok, "an empty place is no place");
  eq(blank.log.closes, [null]);
}
{
  // A seat holding LIMITED, even one that owns the place, is not the pile's owner.
  const w = world({ levels: { anna: LIMITED, ben: OBSERVER } });
  eq((await send(w, { op: "close", placeUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "a seat with LIMITED on the pile that owns the place is refused");
  eq((await send(w, { op: "close", requestUserId: "ben" })).reason, REFUSAL.notAllowed, "and OBSERVER is not enough");
  eq((await send(w, { op: "close", requestUserId: "out" })).reason, REFUSAL.notAllowed, "a seat with no level is refused");
  eq(w.log.closes.length, 0, "no close ran");
}
{
  // The pile's owner needs the named place too: a place another seat owns, and one nobody at the table owns.
  const w = world({ levels: { anna: OWNER } });
  eq((await send(w, { op: "close", placeUuid: "Actor.dina", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "an owner of the pile is refused a place another seat owns");
  eq((await send(w, { op: "close", placeUuid: "Actor.npc", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "and a place no seat owns");
  eq(w.log.closes.length, 0, "no close ran");
  eq((await send(w, { op: "close", placeUuid: "Actor.nowhere", requestUserId: "anna" })).ok, true, "a uuid that names no actor reaches the close, which answers for it");
  eq(w.log.closes, ["Actor.nowhere"]);
}
{
  // The phase and the pot: an owner who owns everything is still refused a closed pot or an unknown one.
  const w = world({ pot: { phase: PHASE.closed }, levels: { anna: OWNER } });
  eq((await send(w, { op: "close", placeUuid: "Actor.cleo", requestUserId: "anna" })).reason, REFUSAL.phase, "a closed pot is refused by phase");
  eq((await send(w, { op: "close", placeUuid: "Actor.cleo", requestUserId: "gm" })).reason, REFUSAL.phase, "a Judge is refused the same");
  eq(w.log.closes.length, 0, "no close ran");
  const x = world({ levels: { anna: OWNER } });
  eq((await send(x, { op: "close", requestUserId: "anna", potId: "other" })).reason, REFUSAL.noPot, "an unknown pot");
  eq((await send(x, { op: "close", requestUserId: "nobody" })).reason, REFUSAL.noUser, "an unknown sender");
  eq(x.log.closes.length, 0);
  // Staging is the Judge's surface: an owner who is not a Judge is refused a staging pot, and a Judge closes it.
  const s = world({ pot: { phase: PHASE.staging }, levels: { anna: OWNER } });
  eq((await send(s, { op: "close", requestUserId: "anna" })).reason, REFUSAL.phase, "an owner who is not a Judge is refused a staging pot");
  eq(s.log.closes.length, 0, "no close ran");
  ok((await send(s, { op: "close", requestUserId: "gm" })).ok, "a Judge closes a staging pot");
}
{
  // A Judge passes on the attested id and on its own call, with no level in the table and any place.
  const g = world({ levels: {} });
  ok((await send(g, { op: "close", placeUuid: "Actor.dina", requestUserId: "gm" })).ok, "a Judge closes with a place a player owns");
  ok((await send(g, { op: "close", placeUuid: "Actor.npc" })).ok, "a Judge's own call closes at a place nobody owns");
  eq(g.log.closes, ["Actor.dina", "Actor.npc"]);
  // The level is read at each act: a seat dropped to LIMITED after being OWNER is refused its next close.
  const m = world({ levels: { anna: OWNER } });
  m.levels.anna = LIMITED;
  eq((await send(m, { op: "close", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "an owner whose level was lowered is refused");
  m.levels.anna = OWNER;
  ok((await send(m, { op: "close", requestUserId: "anna" })).ok, "and admitted again at OWNER");
}
{
  // One close at a time per pot: a second in flight is busy, and the first settles.
  let release;
  const gate = new Promise((r) => { release = r; });
  const w = world({ levels: { anna: OWNER } });
  const slow = createRelay({
    user: (id) => users[id] ?? null,
    self: () => users.gm,
    readPot: () => ({ id: "pot1", pot: w.store.pot, cards: w.store.cards }),
    seated: () => true,
    ownsPot: () => true,
    closePot: async () => { await gate; return { ok: true, filed: 0 }; },
    owns: () => true,
    hasActor: () => true,
  });
  const first = slow.handle({ potId: "pot1", op: "close", requestUserId: "anna" });
  eq((await slow.handle({ potId: "pot1", op: "close", requestUserId: "anna" })).reason, REFUSAL.busy, "a second close while one is in flight is refused busy");
  release();
  ok((await first).ok, "the first settles");
}

/* --- deal: the table rolls an offered pot --- */
const offeredPot = (over = {}) => ({ phase: PHASE.staging, mode: "table", offered: true, order: [], deal: { hand: [{ letter: "Q", hoards: 2 }] }, ...over });
{
  const w = world({ pot: offeredPot() });
  const r = await send(w, { op: "deal", requestUserId: "anna" });
  ok(r.ok, "a seat with LIMITED on an offered pot deals it");
  eq(w.log.deals, [["anna", { lair: false, resume: false }]], "the Judge's client deals once, for the sender Foundry attested");
  const again = await send(w, { op: "deal", requestUserId: "ben" });
  eq(again.reason, REFUSAL.notYours, "the pot is no longer offered once dealt: a second press is refused");
  eq(w.log.deals.length, 1, "and deals nothing");
}
{
  const w = world({ pot: offeredPot() });
  eq((await send(w, { op: "deal", requestUserId: "out" })).reason, REFUSAL.notAllowed, "a seat with no level on the pile is refused");
  eq((await send(w, { op: "deal", requestUserId: "nobody" })).reason, REFUSAL.noUser, "an unknown sender");
  eq((await send(w, { op: "deal", requestUserId: "anna", potId: "other" })).reason, REFUSAL.noPot, "an unknown pot");
  eq(w.log.deals.length, 0, "no refusal dealt");
  w.levels.anna = NONE;
  eq((await send(w, { op: "deal", requestUserId: "anna" })).reason, REFUSAL.notAllowed, "the level is read when the act arrives");
  w.levels.anna = LIMITED;
  ok((await send(w, { op: "deal", requestUserId: "anna" })).ok, "and admitted again at LIMITED");
}
{
  for (const [what, pot] of [
    ["a pot never offered", offeredPot({ offered: false })],
    ["a pot whose mode is Judge", offeredPot({ mode: "judge" })],
    ["an open pot", offeredPot({ phase: PHASE.open, offered: false })],
    ["a closed pot", offeredPot({ phase: PHASE.closed })],
  ]) {
    const w = world({ pot });
    eq((await send(w, { op: "deal", requestUserId: "anna" })).reason, REFUSAL.notYours, `${what} is not the seat's to deal`);
    eq(w.log.deals.length, 0, `${what}: nothing dealt`);
  }
  const empty = world({ pot: offeredPot({ deal: {} }) });
  eq((await send(empty, { op: "deal", requestUserId: "anna" })).reason, REFUSAL.empty, "an offered pot with no hoard listed refuses empty");
  eq(empty.log.deals.length, 0);
}
{
  // The lair confirmation is the Judge's, stored at the offer; a player's payload never supplies it.
  const lair = world({ pot: offeredPot({ offeredLair: true }) });
  await send(lair, { op: "deal", requestUserId: "anna" });
  eq(lair.log.deals[0][1].lair, true, "a lair confirmed at the offer is carried to the deal");
  const claim = world({ pot: offeredPot() });
  await send(claim, { op: "deal", requestUserId: "anna", lair: true });
  eq(claim.log.deals[0][1].lair, false, "a player's payload cannot confirm the lair");
  const judge = world({ pot: offeredPot() });
  await send(judge, { op: "deal", requestUserId: "gm", lair: true });
  eq(judge.log.deals[0][1].lair, true, "a Judge's own confirmation is honoured");
  const own = world({ pot: offeredPot() });
  ok((await send(own, { op: "deal" })).ok, "a Judge's own call (no attested sender) deals an offered pot");
  eq(own.log.deals[0][0], "gm");
}
{
  // A deal that landed and an open that failed leaves the list dealt: the next press opens and deals nothing again.
  const w = world({ pot: offeredPot({ dealt: "QQ" }) });
  await send(w, { op: "deal", requestUserId: "anna" });
  eq(w.log.deals[0][1].resume, true, "a list already dealt is not dealt again");
  const stale = world({ pot: offeredPot({ dealt: "QR" }) });
  await send(stale, { op: "deal", requestUserId: "anna" });
  eq(stale.log.deals[0][1].resume, false, "a marker for a list since edited is stale");
}
{
  // One press at a time: the second is busy, and once the first settles the pot is no longer offered.
  const w = world({ pot: offeredPot(), dealDelay: 10 });
  const first = send(w, { op: "deal", requestUserId: "anna" });
  eq((await send(w, { op: "deal", requestUserId: "anna" })).reason, REFUSAL.busy, "a second press while one runs is refused busy");
  ok((await first).ok, "the first settles");
  eq(w.log.deals.length, 1, "one deal");
  const bank = world({ pot: offeredPot(), dealDelay: 10 });
  const [ra, rb] = await Promise.all([send(bank, { op: "deal", requestUserId: "anna" }), send(bank, { op: "deal", requestUserId: "ben" })]);
  eq([ra.ok, rb.ok, bank.log.deals.length], [true, false, 1], "two seats pressing at once make one deal; the second re-reads the pot and finds it dealt");
}
{
  const view = { id: "pot1", pot: normalizePot(offeredPot()), cards: [] };
  const plan = relayRules.planTableDeal(view, { sender: users.anna, seated: true });
  eq([plan.ok, plan.lair, plan.resume], [true, false, false], "the rule is a pure function of the pot, the sender and the seat");
  eq(relayRules.planTableDeal(view, { sender: users.anna, seated: false }).reason, REFUSAL.notAllowed);
  eq(relayRules.planTableDeal(null, { sender: users.anna, seated: true }).reason, REFUSAL.noPot);
}

/* --- divide: the pot's treasure shared by shares --- */
const row = (id, name, over = {}) => ({ id, uuid: `Actor.${name}`, ownerUuid: `Actor.${name}`, name: name[0].toUpperCase() + name.slice(1), capacity6: null, load6: null, casualty: false, hasDocument: true, ...over });
const trio = () => ({ partyId: "party1", members: [row("m1", "cleo"), row("m2", "dina"), row("m3", "eli")], paceWith: () => 0 });
const SEATED = { anna: LIMITED, ben: LIMITED, pat: LIMITED };
const claimedBy = (name) => ({ userId: "anna", actorUuid: `Actor.${name}`, actorName: name });
/** A coin stack, a value card to pick, a card Cleo already holds, a face-down card and one an outsider holds. */
const spread = () => [
  { id: "gold", face: 0, value: 0, truth: normalizeTruth({ label: "100 Gold", pool: "coins", coin: { name: "Gold", cv: 100, count: 100 } }) },
  { id: "gem", face: 0, value: 0, truth: normalizeTruth({ label: "Gem", valueGp: 20 }) },
  { id: "ring", face: 0, value: 0, truth: normalizeTruth({ label: "Ring", source: { data: { system: { cost: 30 } } }, claimedBy: claimedBy("cleo") }) },
  { id: "down", face: null, value: 0, truth: normalizeTruth({ label: "Hidden", valueGp: 99 }) },
  { id: "relic", face: 0, value: 0, truth: normalizeTruth({ label: "Relic", valueGp: 5, claimedBy: claimedBy("npc") }) },
];
const divided = (over = {}) => world({ party: trio, cards: spread(), pot: { order: ["gold", "gem", "ring", "down", "relic"] }, levels: SEATED, ...over });
const FIGURES = { shares: { m1: 1, m2: 1, m3: 0.5 }, picks: { gem: "m2" } };
const divide = (w, who = "pat", input = FIGURES, extra = {}) => send(w, { op: "divide", input, ...(who ? { requestUserId: who } : {}), ...extra });
{
  const w = divided();
  const r = await divide(w);
  ok(r.ok, "a seat holding LIMITED that owns every member divides");
  eq(r.partyId, "party1");
  eq(r.owed, { m1: 6000, m2: 6000, m3: 3000 }, "owed is each share of everything counted: the held ring, the picked gem, the poured gold");
  eq(r.holds, { m1: 3000, m2: 0, m3: 0 }, "a card a member already holds counts against that member");
  eq(r.after, { m1: 6000, m2: 6000, m3: 3000 });
  eq(r.settlements, [], "a pour that squares every balance leaves nothing to settle");
  eq(w.log.delivered, [["Gem", "Actor.dina"], ["40 Gold", "Actor.dina"], ["30 Gold", "Actor.cleo"], ["30 Gold", "Actor.eli"]], "items whole, coin poured by whole coins to the largest balance");
  eq(w.log.splits, [["gold", 40, "s1"], ["gold", 30, "s2"]], "a stack splits only for the part that is not the last");
  eq(r.claims.map((c) => [c.lotId, c.memberId, c.count ?? null, c.cardId, c.ok]), [["gem", "m2", null, "gem", true], ["gold", "m2", 40, "s1", true], ["gold", "m1", 30, "s2", true], ["gold", "m3", 30, "gold", true]]);
  eq(r.marked, ["gem", "s1", "s2", "gold", "ring"], "every card counted is marked divided, a split card by its own id, a held card last");
  eq(w.log.marked, r.marked);
  eq(w.store.cards.find((c) => c.id === "relic").truth.divided, false, "a card an outsider holds is listed and not counted");
  eq(r.undivided, [{ reason: "outsideHolder", lotId: "relic", holderId: "Actor.npc", worthCp: 500 }]);
  eq(r.faceDown, 1, "a face-down card is not counted, only told");
  eq(w.store.cards.find((c) => c.id === "down").truth.claimedBy, null, "and not moved");
  eq(r.members.map((m) => [m.id, m.share, m.status]), [["m1", 1, "counted"], ["m2", 1, "counted"], ["m3", 0.5, "counted"]]);
  eq(r.replanned, false);

  const again = await divide(w);
  ok(again.ok && again.claims.length === 0 && again.marked.length === 0, "a second division moves nothing");
  eq(w.log.delivered.length, 4, "no second delivery");
  eq(again.faceDown, 1);
  eq(again.undivided.map((u) => u.lotId), ["relic"], "only what no division counted is left to show");
  ok(w.relay.busy.size === 0, "the key is released");
}
{
  // A figure the user overrides: a lot's worth, and a claimed card kept out of the count.
  const w = divided();
  const r = await divide(w, "pat", { ...FIGURES, worths: { gem: 4000, gold: 1 }, counts: { ring: false } });
  eq(r.owed, { m1: 5600, m2: 5600, m3: 2800 }, "the gem counts at its override, the coin stack ignores one, the uncounted ring is out of the total");
  eq(r.holds, { m1: 0, m2: 0, m3: 0 });
  ok(!r.marked.includes("ring") && w.store.cards.find((c) => c.id === "ring").truth.divided === false, "a card kept out of the count is not marked");
  const mercenary = await divide(divided(), "pat", { shares: { m1: 1, m2: 1, m3: 0 }, picks: { gem: "m3" } });
  eq(mercenary.members.map((m) => m.status), ["counted", "counted", "leftOut"], "a share of zero leaves a member out");
  ok(mercenary.undivided.some((u) => u.reason === "leftInPot" && u.lotId === "gem"), "a pick that names a member left out leaves the lot in the pot");
}
{
  // A member whose sheet lists no goods is planned with no share and is poured nothing.
  const w = divided({ party: () => ({ partyId: "party1", members: [row("m1", "cleo"), row("m2", "dina"), row("m3", "eli", { uuid: null })], paceWith: () => 0 }) });
  const r = await divide(w, "pat", { ...FIGURES, picks: { gem: "m3" } });
  ok(r.ok);
  eq(r.members.map((m) => m.status), ["counted", "counted", "noGoods"]);
  ok(w.log.delivered.every(([, uuid]) => uuid !== "Actor.eli"), "nothing is handed to it");
  ok(r.undivided.some((u) => u.reason === "leftInPot" && u.lotId === "gem") && r.undivided.some((u) => u.reason === "noShare" && u.memberId === "m3"), "its pick stays in the pot and its missing share is listed");
}
{
  // Who may divide: LIMITED on the pile, and the Judge or the owner of every member.
  const w = divided();
  eq((await divide(w, "anna")).reason, REFUSAL.notAuthorized, "a seat missing one member is refused");
  eq((await divide(w, "ben")).reason, REFUSAL.notAuthorized);
  eq((await divide(w, "out")).reason, REFUSAL.notAllowed, "a seat with no level on the pile is refused first");
  eq(w.log.delivered.length + w.log.marked.length + w.log.splits.length, 0, "nothing moved by any refusal");
  ok((await divide(w, "gm")).ok, "a Judge divides");
  const own = divided();
  ok((await divide(own, null)).ok, "a Judge's own call divides");
  const owner = divided({ levels: { pat: NONE } });
  eq((await divide(owner, "pat")).reason, REFUSAL.notAllowed, "owning every member is not enough without LIMITED on the pile");
  owner.levels.pat = LIMITED;
  ok((await divide(owner, "pat")).ok, "and the level is read when the act arrives");
}
{
  const blind = { partyId: "party1", members: [row("m1", "cleo"), row("m2", "dina", { ownerUuid: null })], paceWith: () => 0 };
  const w = divided({ party: () => blind });
  eq((await divide(w, "pat")).reason, REFUSAL.notAuthorized, "a member whose owner cannot be tested refuses a player");
  ok((await divide(w, "gm")).ok, "and not a Judge");
  eq((await divide(divided({ party: () => null }), "gm")).reason, REFUSAL.noParty, "a pot with no party");
  eq((await divide(divided({ party: () => ({ members: [], paceWith: () => 0 }) }), "gm")).reason, REFUSAL.noParty, "a party with no member");
  eq((await divide(divided({ pot: { phase: PHASE.closed, order: [] } }), "gm")).reason, REFUSAL.phase, "a pot that is not open");
  eq((await divide(divided(), "nobody")).reason, REFUSAL.noUser);
  eq((await divide(divided(), "gm", FIGURES, { potId: "other" })).reason, REFUSAL.noPot);
}
{
  // A hand-over that fails: the card stays in the pot unmarked, and the settlements are planned over what landed.
  const w = divided({ deliver: async (truth, uuid) => { w.log.delivered.push([truth.label, uuid]); return uuid === "Actor.dina" ? { ok: false, reason: REFUSAL.keepsNoGoods } : { ok: true, name: uuid }; } });
  const r = await divide(w);
  ok(r.ok && r.replanned, "the division goes on and says it planned again");
  eq(r.claims.filter((c) => !c.ok).map((c) => [c.lotId, c.memberId, c.reason]), [["gem", "m2", REFUSAL.keepsNoGoods], ["gold", "m2", REFUSAL.keepsNoGoods]]);
  eq(r.marked, ["s2", "gold", "ring"], "only what landed is marked");
  eq(w.store.cards.find((c) => c.id === "gem").truth.claimedBy, null, "a failed card is left unclaimed");
  eq(w.store.cards.find((c) => c.id === "s1").truth.divided, false, "and a split card whose claim failed is left in the pot");
  eq(r.owed, { m1: 3600, m2: 3600, m3: 1800 }, "owed is of what landed");
  eq(r.settlements, [{ from: "m1", to: "m2", cp: 2400 }, { from: "m3", to: "m2", cp: 1200 }], "the member who got nothing is paid by the others");
  ok(r.undivided.some((u) => u.reason === "claimFailed" && u.lotId === "gem" && u.why === REFUSAL.keepsNoGoods), "a failed claim is listed");
  ok(r.undivided.some((u) => u.reason === "leftInPot" && u.lotId === "gem") && r.undivided.some((u) => u.reason === "leftInPot" && u.lotId === "gold"), "and its lot is left in the pot");
}
{
  // One division at a time per pot: the key carries no card, so a payload naming one is the same request.
  const w = divided({ setClaimDelay: 5 });
  const first = divide(w);
  eq((await divide(w, "pat", FIGURES, { cardId: "gem" })).reason, REFUSAL.busy, "a second press while one runs is refused busy, whatever card it names");
  eq((await divide(w, "gm")).reason, REFUSAL.busy, "from any seat");
  ok((await first).ok, "the first settles");
  eq(w.log.delivered.length, 4, "one division");
  ok(w.relay.busy.size === 0);
  eq(await w.relay.handle({ potId: "pot1", op: "divide", requestUserId: "pat", input: FIGURES, cardId: "gem" }).then((r) => r.claims.length), 0, "after it settles the same press finds nothing left to divide");
}

{
  // A hand-over is a Take: a seat owning the roster row's actor but not the document the goods go to is refused.
  const split = () => ({ partyId: "party1", members: [row("m1", "cleo"), row("m2", "dina"), row("m3", "eli", { uuid: "Actor.npc" })], paceWith: () => 0 });
  const w = divided({ party: split });
  const r = await divide(w);
  ok(r.ok && r.replanned, "the division goes on past a hand-over the seat may not make");
  const mine = r.claims.filter((c) => c.memberId === "m3");
  ok(mine.length > 0 && mine.every((c) => !c.ok && c.reason === REFUSAL.notOwner), "every hand-over to a document the seat does not own is refused notOwner");
  ok(w.log.delivered.every(([, uuid]) => uuid !== "Actor.npc"), "and nothing is delivered there");
  const judge = divided({ party: split });
  const j = await divide(judge, "gm");
  ok(j.ok && !j.replanned, "a Judge gives to any actor");
  ok(j.claims.filter((c) => c.memberId === "m3").every((c) => c.ok && c.warn === true), "and is warned that no seat at the table owns it");
}
{
  // A held card with no worth is not counted, so it is not marked and stays to be given a figure.
  const cards = spread().map((c) => (c.id === "ring" ? { ...c, truth: normalizeTruth({ label: "Trinket", claimedBy: claimedBy("cleo") }) } : c));
  const w = divided({ cards });
  const r = await divide(w);
  ok(!r.marked.includes("ring") && w.store.cards.find((c) => c.id === "ring").truth.divided === false, "a held card the plan dropped as worthless is left unmarked");
  ok(r.undivided.some((u) => u.reason === "noWorth" && u.lotId === "ring"));
  const priced = await divide(divided({ cards }), "pat", { ...FIGURES, worths: { ring: 3000 } });
  ok(priced.marked.includes("ring"), "and is counted and marked once the user gives it a figure");
  // A member with no share is still a member: what they hold outside the pot is counted.
  const hold = await divide(divided(), "pat", { shares: { m1: 1, m2: 1 }, picks: { gem: "m2" }, alsoHolds: { m3: 1000 } });
  eq(hold.holds.m3, 1000);
}
{
  // What a seat is shown of a lot: a worth read from a magic figure is told as the item's cost until the card shows as magic.
  const apparent = { source: { data: { flags: { "acks-extras": { markets: { apparentValueGp: 50 } } } } }, magical: true };
  const view = (truth) => ({ id: "pot1", pot: normalizePot({ phase: PHASE.open, order: ["x"] }), cards: [{ id: "x", face: 0, value: 0, truth: normalizeTruth({ label: "Sword", ...truth }) }] });
  const lot = (truth, seat) => findLots(view(truth), seat).lots[0].worth;
  eq(lot({ ...apparent, detected: false }, { isGM: true }), { cp: 5000, source: "apparent" }, "a Judge reads the source");
  eq(lot({ ...apparent, detected: false }, { isGM: false }), { cp: 5000, source: "cost" }, "a player is not told the figure came from a magic item");
  eq(lot({ ...apparent, detected: true }, { isGM: false }), { cp: 5000, source: "apparent" }, "unless the card shows as magic");
  const down = { id: "pot1", pot: normalizePot({ phase: PHASE.open, order: ["x", "y"] }), cards: [{ id: "x", face: null, value: 0, truth: normalizeTruth({}) }, { id: "y", face: 0, value: 0, truth: normalizeTruth({ divided: true }) }] };
  eq(findLots(down), { lots: [], faceDown: 1 }, "a face-down card is counted, a divided one is not shown");
}

console.log(`test-treasure-relay: ${checks} checks passed`);
