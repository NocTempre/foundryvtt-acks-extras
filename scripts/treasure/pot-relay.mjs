/**
 * The relay's rules, Foundry-free: every act a player makes on a pot (a flip, a
 * claim, a close) reaches the Judge's client as one request to one handler, which
 * authorizes on the sender Foundry attested (`lib/sockets.mjs` `runRelayed`)
 * and never on what a payload says. `createRelay(deps)` is built over the
 * Foundry half (`pot.mjs`) and over fakes in the tests.
 *
 * One request runs at a time per pot (`exclusive`), so a flip cannot be lost
 * between a claim's read and its write. A request whose key is already in
 * flight is refused `busy`, and the key is claimed before the handler's first
 * await, which is what makes a double press one act. The pile is read fresh
 * inside the queue, so a request judges the pot as the request before it left
 * it.
 *
 * A `grab` plans Quick grab on the Judge's client from the party the roster
 * answers for and the cards the pot holds; nothing a payload says about who
 * takes what is read. A seat other than the Judge starts one only while it
 * owns a member of that party. It carries each assignment out through the same claim
 * (`claimCard`) a Take uses, inside the one queued request, so no flip or claim
 * lands between its read and its writes.
 *
 * A `deal` rolls a pot the Judge offered to the table (`planTableDeal`): the
 * sender must hold LIMITED or better on the pile, read from Foundry when the
 * request arrives, and the pot must be offered in staging, in Table mode. The
 * Judge's client deals it as a Judge's Deal does, opens it and says so under the
 * sender's name.
 *
 * A `dealStaged` and an `openStaged` are the pile's owner's Deal and Open on a pot
 * in staging (`planStagedAct`): the sender must hold OWNER on the pile, read when
 * the request arrives, and the pot's own deal list and lair choice decide the
 * rest; the payload names the pot and nothing else. They share one in-flight key.
 *
 * A `close` is the pile's owner's: the sender must hold OWNER on the pile, and
 * on the place when one is named, each read from Foundry when the request
 * arrives. The close itself (filing, the record, the delete) is the Judge's
 * client's `closePot`, which the handler calls inside the queue.
 *
 * A `divide` shares the pot's turned treasure among the party by shares
 * (`lib/share-out.mjs`). The sender must hold LIMITED or better on the pile and
 * be the Judge or own every member of the party, the roster read on this
 * client; a row whose owner cannot be tested refuses. The payload's `input`
 * carries only the user's figures (`divide-logic.mjs` `planDivision`). The plan
 * is made on the pot as the queue leaves it, and each hand-over goes through the
 * same claim (`claimCard`), never with `anyTarget`, so a seat gives only to
 * actors it owns. It moves no coin between members: the settlements it answers
 * are for the pressing seat to pay.
 */
import { MODE, PHASE, REFUSAL } from "./constants.mjs";
import { dealLines, lairWarning, listDealt, planTableOpen } from "./deal-logic.mjs";
import { landedLots, planDivision } from "./divide-logic.mjs";
import { planGrab } from "./grab-logic.mjs";
import { grabLots, ownsAnyMember, planGrabStart, speedOfRank, valueGpsOf } from "./grab-pot.mjs";
import { planShareOut } from "../lib/share-out.mjs";
import { apparentName, cardInPot, planClaim, planClose, planFlip } from "./pot-logic.mjs";

/** The request kinds a pot answers to. */
export const OPS = Object.freeze(["flip", "claim", "grab", "close", "deal", "divide", "dealStaged", "openStaged"]);

const failure = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/**
 * Whether a sender may press Deal or Open on a pot still in staging: the sender
 * holds OWNER on the pile (`owns`, which Foundry answers and the caller reads
 * when the act arrives, a Judge always) and the pot is in staging. Both read the
 * pot's own deal state and take nothing from the payload. A lair warning that
 * stands blocks every sender but a Judge, whose own press is the confirmation:
 * a seat's payload never confirms it, and the Judge who offered the pot with the
 * lair confirmed has already answered it for a Deal.
 * @param {object|null} view the pot's `PotView`, read fresh
 * @param {{op: "dealStaged"|"openStaged", sender: object, owns: boolean}} ctx
 * @returns {{ok: true, action: "deal"|"open"|"offer"|"offered", lair: boolean}|{ok: false, reason: string}}
 */
export function planStagedAct(view, { op, sender, owns }) {
  if (!view) return failure(REFUSAL.noPot);
  if (!owns) return failure(REFUSAL.notAllowed);
  const { pot } = view;
  if (pot.phase !== PHASE.staging) return failure(REFUSAL.phase);
  if (op === "dealStaged") {
    const lines = dealLines(pot.deal);
    if (!lines.length) return failure(REFUSAL.empty);
    const warning = lairWarning({ letters: lines, metInLair: pot.deal.metInLair });
    if (warning && !(pot.offered && pot.offeredLair) && !sender?.isGM) return failure(REFUSAL.lairUnmet);
    return { ok: true, action: "deal", lair: Boolean(warning) };
  }
  const plan = planTableOpen(pot, { confirmed: Boolean(sender?.isGM) });
  if (plan.action === "warn") return failure(REFUSAL.lairUnmet);
  return { ok: true, action: plan.action, lair: plan.lair === true };
}

/**
 * Whether a sender may deal a pot the Judge offered to the table: the sender
 * holds LIMITED or better on the pile (`seated`, which Foundry answers and the
 * caller reads when the act arrives, a Judge always), and the pot is in staging,
 * in Table mode, offered, with a hoard listed. `lair` is the confirmation of the
 * lair warning the Judge gave at the offer, or a Judge sender's own; a
 * player's payload never supplies it. `resume` says the list was already dealt
 * (a deal landed and its open did not), so the Judge's client opens without
 * dealing again.
 * @param {object|null} view the pot's `PotView`, read fresh
 * @param {{sender: object, seated: boolean, confirmed?: boolean}} ctx `confirmed` is the payload's claim, honoured only for a Judge
 * @returns {{ok: true, lair: boolean, resume: boolean, hoards: number}|{ok: false, reason: string}}
 */
export function planTableDeal(view, { sender, seated, confirmed = false }) {
  if (!view) return failure(REFUSAL.noPot);
  if (!seated) return failure(REFUSAL.notAllowed);
  const { pot } = view;
  if (pot.phase !== PHASE.staging || pot.mode !== MODE.table || !pot.offered) return failure(REFUSAL.notYours);
  const hoards = dealLines(pot.deal).length;
  if (!hoards) return failure(REFUSAL.empty);
  return { ok: true, lair: pot.offeredLair || (Boolean(sender?.isGM) && confirmed === true), resume: listDealt(pot), hoards };
}

/**
 * @param {object} deps
 * @param {(id: string) => ({id: string, isGM: boolean}|null)} deps.user  a user by id
 * @param {() => ({id: string|null, isGM: boolean}|null)} deps.self  the executing user, for a request with no attested sender
 * @param {(potId: string) => (object|null)} deps.readPot  the pot's `PotView`, read fresh
 * @param {(potId: string, update: object) => Promise<void>} deps.writeFlip  writes one card's flip update
 * @param {(potId: string, user: object) => boolean} deps.seated  whether the user holds LIMITED or better on the pot's pile, read when the act arrives
 * @param {(potId: string, user: object) => boolean} deps.ownsPot  whether the user holds OWNER on the pot's pile, read when the act arrives
 * @param {(potId: string, placeUuid: string|null) => Promise<{ok: boolean, reason?: string, filed?: number}>} deps.closePot  closes the pot, filing what is unclaimed at the place when one is named
 * @param {(potId: string, sender: object, how: {lair: boolean, resume: boolean}) => Promise<{ok: boolean, reason?: string, hoards?: number}>} [deps.dealOffered]
 *   deals the offered pot (unless `resume`), opens it and says so under `sender`'s name; `lair` carries the Judge's confirmation of the lair warning
 * @param {(potId: string, sender: object, how: {action: "deal", lair: boolean}) => Promise<{ok: boolean, reason?: string, rows?: number}>} [deps.dealStaged]
 *   deals the staged pot's list as the Judge's own Deal does, and answers how many hoards staged cards
 * @param {(potId: string, sender: object, how: {action: "open"|"offer", lair: boolean}) => Promise<{ok: boolean, reason?: string}>} [deps.openStaged]
 *   opens the staged pot, or offers it to the table where its mode leaves the list for a seat to deal
 * @param {(user: object, actorUuid: string) => boolean} deps.owns  whether the user owns the actor
 * @param {(actorUuid: string) => boolean} deps.hasActor  whether the uuid names an actor
 * @param {(actorUuid: string) => boolean} deps.ownedByTable  whether any seat at the table owns the actor
 * @param {(truth: object, actorUuid: string) => Promise<{ok: boolean, name?: string, reason?: string}>} deps.deliver  puts a card's goods on an actor
 * @param {(potId: string, cardId: string, claim: object|null) => Promise<void>} deps.setClaim  marks a card claimed, or clears the mark
 * @param {(potId: string) => ({partyId?: string, members: {id: string, uuid: string|null, ownerUuid?: string|null, name: string, capacity6: number|null, load6: number|null, casualty: boolean, hasDocument: boolean}[], paceWith: (memberId: string, adding6: number) => number|null}|null)} deps.party
 *   the party the pot answers to, read on this client: each member's actor uuid (null where it carries no goods), `ownerUuid` (the world actor ownership is tested on, null where there is none), figures, and the rank they would pace at bearing `adding6` more
 * @param {(potId: string, cardIds: string[]) => Promise<void>} [deps.markDivided]  marks cards as counted in a division, so a later division does not count them again
 * @param {(potId: string, cardId: string, count: number) => Promise<string|null>} deps.splitCard  moves `count` coins of a coin card onto a new turned card in the pot and answers its id, or null
 * @param {(potId: string, grab: {leftover: {cardId: string, count: number|null, code: string}[]}) => Promise<void>} deps.setGrab  stores what the last grab left
 * @param {(gps: number[]) => (Map<number, number|null>|Promise<Map<number, number|null>>)} [deps.valueWeights6]
 *   what the coin each worth would be delivered as weighs; a worth mapped to null, or no such dep, leaves a value card its own weight
 */
export function createRelay(deps) {
  const busy = new Set();
  const tails = new Map();

  /** Run `fn` after every request queued before it on this pot has settled. */
  function exclusive(potId, fn) {
    const before = tails.get(potId) ?? Promise.resolve();
    const run = before.then(fn, fn);
    const tail = run.catch(() => {});
    tails.set(potId, tail);
    tail.then(() => {
      if (tails.get(potId) === tail) tails.delete(potId);
    });
    return run;
  }

  /**
   * Put one card on one actor. `anyTarget` is a grab's: its targets come from
   * the roster read on this client, so the sender need not own them.
   */
  async function claimCard(potId, cardId, sender, actorUuid, { anyTarget = false } = {}) {
    const hasTarget = Boolean(actorUuid) && deps.hasActor(actorUuid);
    const plan = planClaim(deps.readPot(potId), cardId, {
      sender,
      seated: Boolean(deps.seated(potId, sender)),
      hasTarget,
      owns: hasTarget && (anyTarget || deps.owns(sender, actorUuid)),
      ownedByTable: hasTarget && (anyTarget || deps.ownedByTable(actorUuid)),
    });
    if (!plan.ok) return failure(plan.reason);
    // The card is marked before its goods move, so a second claim that slips
    // past the queue finds it taken; a delivery that fails clears the mark.
    await deps.setClaim(potId, cardId, { userId: sender.id ?? "", actorUuid });
    let done;
    try {
      done = await deps.deliver(plan.card.truth, actorUuid);
    } catch {
      done = null;
    }
    if (!done?.ok) {
      await deps.setClaim(potId, cardId, null);
      return failure(done?.reason ?? REFUSAL.failed);
    }
    await deps.setClaim(potId, cardId, { userId: sender.id ?? "", actorUuid, actorName: done.name ?? "" });
    return { ok: true, cardId, warn: plan.warn };
  }

  /**
   * Plan Quick grab over the party and the pot's turned, unclaimed cards, then
   * carry the plan out. A coin share smaller than its card's stack is split
   * off onto a card of its own first; whatever is still turned and unclaimed
   * afterwards is the leftover, whether the plan left it or its delivery
   * failed, and is stored for the window.
   */
  async function grab(potId, sender) {
    const party = deps.party(potId);
    const members = party?.members ?? [];
    const ownsMember = ownsAnyMember(members, (uuid) => deps.owns(sender, uuid));
    // A value card weighs as the coin it is delivered as; a worth the lookup
    // cannot weigh, or a lookup that throws, leaves the card's own weight.
    const gps = valueGpsOf(deps.readPot(potId));
    let weighed = null;
    if (gps.length && deps.valueWeights6) weighed = await Promise.resolve(deps.valueWeights6(gps)).catch(() => null);
    const start = planGrabStart(deps.readPot(potId), { sender, ownsMember, seated: Boolean(deps.seated(potId, sender)), valueWeight6: (gp) => weighed?.get(gp) ?? null });
    if (!start.ok) return failure(start.reason);
    if (!members.length) return failure(REFUSAL.noParty);
    const byId = new Map(members.map((m) => [m.id, m]));
    const plan = planGrab({
      members: members.map(({ id, capacity6, load6, casualty, hasDocument }) => ({ id, capacity6, load6, casualty, hasDocument })),
      lots: start.lots,
      paceWith: party.paceWith,
    });
    let placed = 0;
    for (const a of plan.assignments) {
      // One assignment failing leaves its card in the pot as leftover and the rest go on.
      try {
        const member = byId.get(a.memberId);
        let cardId = a.lotId;
        if (a.count != null) {
          const have = cardInPot(deps.readPot(potId), a.lotId)?.truth.coin?.count ?? 0;
          if (a.count < have) cardId = await deps.splitCard(potId, a.lotId, a.count);
        }
        if (cardId && (await claimCard(potId, cardId, sender, member.uuid, { anyTarget: true })).ok) placed++;
      } catch {
        // the card stays unclaimed and is read back as leftover below
      }
    }
    const noted = new Map(plan.notes.filter((n) => n.lotId).map((n) => [n.lotId, n.code]));
    const view = deps.readPot(potId);
    const leftover = grabLots(view).map((lot) => ({
      cardId: lot.id,
      count: lot.coin?.count ?? null,
      code: noted.get(lot.id) ?? REFUSAL.failed,
    }));
    await deps.setGrab(potId, { leftover });
    return {
      ok: true,
      placed,
      speed: speedOfRank(plan.pace),
      leftover: leftover.map((l) => ({ ...l, name: apparentName(cardInPot(view, l.cardId).truth) })),
      excluded: plan.notes.filter((n) => n.memberId).map((n) => ({ memberId: n.memberId, name: byId.get(n.memberId)?.name ?? "", why: n.why })),
    };
  }

  /**
   * Divide the pot's turned treasure among the party for a sender who holds
   * LIMITED on the pile and is the Judge or owns every member. Plans over the
   * roster and the pot as they stand now, hands each lot to its member through
   * `claimCard`, and marks what landed (and every card a member already held)
   * divided. When a hand-over failed, the figures and settlements are planned
   * again over what landed, so they never assume a lot that did not move.
   * @returns {Promise<object>} `{ok, partyId, members, owed, holds, after, settlements, undivided, claims, faceDown, marked, replanned}`; each `claims` row is `{lotId, memberId, count?, cardId?, ok, reason?, warn?}`
   */
  async function divide(potId, sender, payload) {
    const view = deps.readPot(potId);
    if (!view) return failure(REFUSAL.noPot);
    if (view.pot.phase !== PHASE.open) return failure(REFUSAL.phase);
    if (!deps.seated(potId, sender)) return failure(REFUSAL.notAllowed);
    const party = deps.party(potId);
    const roster = party?.members ?? [];
    if (!roster.length) return failure(REFUSAL.noParty);
    // An owner that cannot be tested is not an owner: a row with no actor refuses.
    if (!sender?.isGM && roster.some((m) => !(Boolean(m.ownerUuid) && deps.owns(sender, m.ownerUuid)))) return failure(REFUSAL.notAuthorized);
    if (typeof deps.markDivided !== "function") return failure(REFUSAL.failed);

    const input = payload?.input && typeof payload.input === "object" ? payload.input : {};
    const division = planDivision(view, { members: roster, input });
    const ask = { members: division.members, alsoHolds: division.alsoHolds };
    const plan = planShareOut({ ...ask, lots: division.lots });
    const byId = new Map(roster.map((m) => [m.id, m]));

    const claims = [];
    const marked = [];
    const mark = async (ids) => {
      if (!ids.length) return;
      await deps.markDivided(potId, ids);
      marked.push(...ids);
    };
    for (const g of plan.gets) {
      const row = { lotId: g.lotId, memberId: g.memberId, ...(g.count != null ? { count: g.count } : {}), ok: false };
      claims.push(row);
      try {
        let cardId = g.lotId;
        if (g.count != null) {
          const have = cardInPot(deps.readPot(potId), g.lotId)?.truth.coin?.count ?? 0;
          cardId = g.count < have ? await deps.splitCard(potId, g.lotId, g.count) : g.count === have ? g.lotId : null;
        }
        if (!cardId) {
          row.reason = REFUSAL.failed;
          continue;
        }
        row.cardId = cardId;
        const done = await claimCard(potId, cardId, sender, byId.get(g.memberId)?.uuid ?? "");
        if (!done.ok) {
          row.reason = done.reason;
          continue;
        }
        row.ok = true;
        if (done.warn) row.warn = true;
        // Marked as each claim lands: a split card delivered and left unmarked would be counted again.
        await mark([cardId]);
      } catch {
        if (!row.ok) row.reason = REFUSAL.failed;
      }
    }
    // The claims above have landed: a failure to mark the held cards must not lose the result.
    await mark(division.held).catch(() => {});

    const failed = claims.filter((c) => !c.ok);
    const final = failed.length ? planShareOut({ ...ask, lots: landedLots(division.lots, claims) }) : plan;
    const undivided = [
      ...final.undivided,
      ...failed.map((c) => ({ reason: "claimFailed", lotId: c.lotId, memberId: c.memberId, why: c.reason, ...(c.count != null ? { count: c.count } : {}) })),
    ];
    return {
      ok: true,
      partyId: party.partyId ?? null,
      members: division.status,
      owed: final.owed,
      holds: final.holds,
      after: final.after,
      settlements: final.settlements,
      undivided,
      claims,
      faceDown: division.faceDown,
      marked,
      replanned: failed.length > 0,
    };
  }

  /**
   * Close the pot for a sender who owns its pile. A place that names an actor
   * must be one the sender owns; a uuid that names no actor reaches `closePot`,
   * which answers `noTarget`.
   */
  async function close(potId, sender, payload) {
    const view = deps.readPot(potId);
    if (!view) return failure(REFUSAL.noPot);
    if (!deps.ownsPot(potId, sender)) return failure(REFUSAL.notAllowed);
    const plan = planClose(view);
    if (!plan.ok) return failure(plan.reason);
    // Staging is the Judge's surface: an owner who is not a Judge closes an open pot only.
    if (!sender?.isGM && view.pot.phase !== PHASE.open) return failure(REFUSAL.phase);
    const placeUuid = typeof payload.placeUuid === "string" && payload.placeUuid ? payload.placeUuid : null;
    if (placeUuid && deps.hasActor(placeUuid) && !deps.owns(sender, placeUuid)) return failure(REFUSAL.notAllowed);
    return deps.closePot(potId, placeUuid);
  }

  /**
   * Deal a pot the Judge offered, for the sender. The pot is read fresh inside
   * the queue, so a press that finds it already dealt is refused `notYours`.
   * The deal, the open and the line said under the sender's name are the
   * Judge's client's (`deps.dealOffered`).
   */
  async function dealOffered(potId, sender, payload) {
    const plan = planTableDeal(deps.readPot(potId), { sender, seated: Boolean(deps.seated(potId, sender)), confirmed: payload.lair === true });
    if (!plan.ok) return failure(plan.reason);
    if (typeof deps.dealOffered !== "function") return failure(REFUSAL.failed);
    const done = await deps.dealOffered(potId, sender, { lair: plan.lair, resume: plan.resume });
    if (done?.ok) return { ok: true, hoards: done.hoards ?? plan.hoards };
    // A reason the window has no words for (the deal's own lair refusals) is a plain failure to the seat.
    return failure(Object.values(REFUSAL).includes(done?.reason) ? done.reason : REFUSAL.failed);
  }

  /**
   * Deal or open a pot still in staging, for its owner. The plan reads the pot as
   * the queue leaves it (`planStagedAct`); the deal and the open are the Judge's
   * client's (`deps.dealStaged`, `deps.openStaged`). The answer carries counts and
   * a reason only, never a letter, a card or an audit row.
   */
  async function staged(potId, op, sender) {
    const plan = planStagedAct(deps.readPot(potId), { op, sender, owns: Boolean(deps.ownsPot(potId, sender)) });
    if (!plan.ok) return failure(plan.reason);
    if (plan.action === "offered") return { ok: true, offered: true };
    const run = plan.action === "deal" ? deps.dealStaged : deps.openStaged;
    if (typeof run !== "function") return failure(REFUSAL.failed);
    const done = await run(potId, sender, { action: plan.action, lair: plan.lair });
    if (done?.ok) return { ok: true, ...(done.rows != null ? { rows: done.rows } : {}) };
    return failure(Object.values(REFUSAL).includes(done?.reason) ? done.reason : REFUSAL.failed);
  }

  async function act(potId, op, sender, payload) {
    if (op === "dealStaged" || op === "openStaged") return staged(potId, op, sender);
    if (op === "grab") return grab(potId, sender);
    if (op === "divide") return divide(potId, sender, payload);
    if (op === "deal") return dealOffered(potId, sender, payload);
    if (op === "close") return close(potId, sender, payload);
    if (op === "flip") {
      const plan = planFlip(deps.readPot(potId), payload.cardId, { sender, seated: Boolean(deps.seated(potId, sender)) });
      if (!plan.ok) return failure(plan.reason);
      await deps.writeFlip(potId, plan.update);
      return { ok: true, cardId: payload.cardId };
    }
    const actorUuid = typeof payload.actorUuid === "string" ? payload.actorUuid : "";
    return claimCard(potId, payload.cardId, sender, actorUuid);
  }

  /**
   * The handler. `requestUserId` is the attested sender, null for a Judge's own
   * call; everything else in the payload is a claim and is checked.
   * @returns {Promise<{ok: boolean, reason?: string}>}
   */
  function handle(payload = {}) {
    const { potId, op, requestUserId = null } = payload ?? {};
    const sender = requestUserId ? deps.user(requestUserId) : deps.self();
    if (!sender) return Promise.resolve(failure(REFUSAL.noUser));
    if (typeof potId !== "string" || !OPS.includes(op)) return Promise.resolve(failure(REFUSAL.bad));
    const staging = op === "dealStaged" || op === "openStaged";
    const key = `${potId}:${staging ? "staged" : op}:${op === "divide" || staging ? "" : (payload.cardId ?? "")}`;
    // Claimed before the first await: a second press of the same act is refused.
    if (busy.has(key)) return Promise.resolve(failure(REFUSAL.busy));
    busy.add(key);
    return exclusive(potId, () => act(potId, op, sender, payload))
      .catch(() => failure(REFUSAL.failed))
      .finally(() => busy.delete(key));
  }

  return { handle, exclusive, busy };
}
