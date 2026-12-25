/**
 * What dividing a pot's treasure by shares reads off the pot, Foundry-free: the
 * lots a division shows and counts, who holds a claimed card, the planner's
 * input built from the user's figures, and the plan re-read after a claim
 * failed. The planner is `lib/share-out.mjs`; the relay (`pot-relay.mjs`) runs
 * both and carries the plan out, and the `treasure-finds` contract
 * (`pot.mjs` `findsFor`) shows the same lots to a window.
 *
 * A lot is a turned card the pot lists, a scene has found and no earlier
 * division counted (`divided`). A face-down card is not a lot: it is only
 * counted, so a window can say how many remain.
 */
import { apparentLotWorth, apparentName, isFound, potCards } from "./pot-logic.mjs";

/** A pick that keeps a lot in the pot, as opposed to no pick, which pours a coin stack. */
export const LEAVE = "leave";

const isTurned = (card) => card?.face !== null && card?.face !== undefined;

/** A figure as a non-negative finite number, or null where it is none. */
const figure = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const kindOf = (truth) => (truth.coin ? "coin" : truth.valueGp != null ? "value" : "item");

/**
 * Who holds a claimed card: the member whose actor uuid the claim names, by
 * the uuid its goods go to or the world actor behind it. Null where the claim
 * names no member (another actor, or a place the card was filed at).
 * @param {object|null} claimedBy a truth's `claimedBy`
 * @param {{id: string, uuid: string|null, ownerUuid?: string|null}[]} members
 * @returns {string|null} the member's id
 */
export function holderIdOf(claimedBy, members) {
  const uuid = claimedBy?.actorUuid;
  if (!uuid) return null;
  return (members ?? []).find((m) => m.uuid === uuid || m.ownerUuid === uuid)?.id ?? null;
}

/**
 * The cards a division reads: the turned, found cards no earlier division counted,
 * in the pot's order, and how many found cards are still face down. The one
 * filter behind the lots a window shows and the lots the relay plans.
 */
function divisibleCards(view) {
  const cards = [];
  let faceDown = 0;
  for (const card of potCards(view)) {
    if (!isFound(card) || card.truth.divided) continue;
    if (isTurned(card)) cards.push(card);
    else faceDown++;
  }
  return { cards, faceDown };
}

/** A worth's source as a seat may read it: only a seat that may know a card is magic is told its worth came from a magic figure. */
const sourceFor = (worth, truth, isGM) => (!isGM && (worth.source === "apparent" || worth.source === "arms") && !(truth.magical && truth.detected) ? "cost" : worth.source);

/**
 * The lots a division would show, in the pot's order, and how many found cards
 * are still face down. A seat never reads a name the card's mask hides: a lot is
 * named as a turned card is (`apparentName`), and a worth read from a magic
 * figure is reported as the item's cost to a seat that is not told the card is
 * magic (`isGM` false, the card not detected).
 * @param {{pot: object, cards: object[]}} view a `PotView`
 * @param {{isGM?: boolean}} [seat]
 * @returns {{lots: {cardId: string, name: string, kind: "coin"|"value"|"item", coin: {denom: string, count: number, cpEach: number}|null, worth: {cp: number|null, source: string|null}, weight6: number, claimedBy: {actorUuid: string|null, actorName: string, placeUuid: string|null, placeName: string}|null}[], faceDown: number}}
 */
export function findLots(view, { isGM = false } = {}) {
  const { cards, faceDown } = divisibleCards(view);
  const lots = cards.map(({ id, truth }) => {
    const by = truth.claimedBy;
    const worth = apparentLotWorth(truth);
    return {
      cardId: id,
      name: apparentName(truth),
      kind: kindOf(truth),
      coin: truth.coin ? { denom: truth.coin.name, count: truth.coin.count, cpEach: truth.coin.cv } : null,
      worth: { cp: worth.cp, source: sourceFor(worth, truth, isGM) },
      weight6: truth.weight6,
      claimedBy: by
        ? { actorUuid: by.actorUuid ?? null, actorName: by.actorName ?? "", placeUuid: by.placeUuid ?? null, placeName: by.placeName ?? "" }
        : null,
    };
  });
  return { lots, faceDown };
}

/**
 * The planner's input for one division, from the pot as it stands and the user's
 * figures. `input` is `{shares, worths, picks, counts, alsoHolds}`, each an
 * object keyed by member id or card id, every key optional:
 * `shares` (a multiple of one full share; absent or invalid is no share and a
 * zero leaves the member out of the division altogether), `worths` (copper,
 * overriding a lot's own; ignored on a coin stack, whose worth is its coins),
 * `picks` (an unclaimed lot's member id, or `"leave"`), `counts` (`false` keeps
 * a claimed card out of the count) and `alsoHolds` (copper a member holds
 * outside the pot).
 *
 * A member with no actor to receive goods (`uuid` null) is planned with no
 * share, so nothing is poured at them, and a pick that names one, or one left
 * out, becomes a lot left in the pot. A card held by a member who is left out is
 * listed and not counted. `counted` is every card whose worth the plan counts as
 * held by a member, which the caller marks divided.
 * @param {{pot: object, cards: object[]}} view a `PotView`
 * @param {{members: {id: string, uuid: string|null, ownerUuid?: string|null, name?: string}[], input?: object}} ctx
 * @returns {{members: object[], lots: object[], alsoHolds: object, faceDown: number, held: string[], status: {id: string, name: string, share: number|null, status: string}[]}}
 */
export function planDivision(view, { members = [], input = {} } = {}) {
  const shares = input?.shares ?? {};
  const status = [];
  const planned = [];
  for (const m of members) {
    const share = figure(shares[m.id]);
    if (share === 0) {
      status.push({ id: m.id, name: m.name ?? "", share: 0, status: "leftOut" });
    } else if (!m.uuid) {
      status.push({ id: m.id, name: m.name ?? "", share, status: "noGoods" });
      planned.push({ id: m.id, share: null });
    } else {
      status.push({ id: m.id, name: m.name ?? "", share, status: share == null ? "noShare" : "counted" });
      planned.push({ id: m.id, share });
    }
  }
  const inPlan = new Set(planned.map((m) => m.id));

  const { cards, faceDown } = divisibleCards(view);
  const lots = [];
  const held = [];
  for (const card of cards) {
    const { truth } = card;
    const by = truth.claimedBy;
    if (by && input?.counts?.[card.id] === false) continue;
    const coin = truth.coin ? { denom: truth.coin.name, count: truth.coin.count, cpEach: truth.coin.cv } : null;
    const override = figure(input?.worths?.[card.id]);
    const lot = { id: card.id, worthCp: coin ? null : override != null ? Math.floor(override) : apparentLotWorth(truth).cp, holderId: null, pick: null, coin };
    if (by) {
      lot.holderId = holderIdOf(by, members) ?? by.actorUuid ?? by.placeUuid ?? "place";
      // Only a card the plan counts is marked: a worthless one is dropped by the planner and stays to be given a figure.
      const worth = coin ? coin.count * coin.cpEach : lot.worthCp;
      if (inPlan.has(lot.holderId) && worth >= 1) held.push(card.id);
    } else {
      const pick = input?.picks?.[card.id];
      if (typeof pick === "string" && pick) lot.pick = pick !== LEAVE && inPlan.has(pick) && members.find((m) => m.id === pick)?.uuid ? pick : LEAVE;
    }
    lots.push(lot);
  }

  const alsoHolds = {};
  for (const [id, cp] of Object.entries(input?.alsoHolds ?? {})) {
    const n = figure(cp);
    if (n != null && inPlan.has(id)) alsoHolds[id] = Math.floor(n);
  }
  return { members: planned, lots, alsoHolds, faceDown, held, status };
}

/**
 * The lots as they stand once the plan's hand-overs were tried, for a division in
 * which a claim failed: a lot handed over is now held by its member (a poured
 * stack as one held lot per member), a lot whose claim failed, and the coins of
 * a stack that were not handed over, are left in the pot. Planning these gives
 * the figures and settlements of what actually landed.
 * @param {object[]} lots `planDivision`'s lots
 * @param {{lotId: string, memberId: string, count?: number, ok: boolean}[]} results one per hand-over tried
 * @returns {object[]}
 */
export function landedLots(lots, results) {
  const out = [];
  for (const lot of lots) {
    const rows = results.filter((r) => r.lotId === lot.id);
    if (!rows.length) {
      out.push(lot);
    } else if (rows[0].count == null) {
      out.push(rows[0].ok ? { ...lot, pick: null, holderId: rows[0].memberId } : { ...lot, pick: LEAVE });
    } else {
      let left = lot.coin.count;
      rows.forEach((r, i) => {
        if (!r.ok) return;
        left -= r.count;
        out.push({ id: `${lot.id}>${r.memberId}>${i}`, worthCp: null, holderId: r.memberId, pick: null, coin: { ...lot.coin, count: r.count } });
      });
      if (left > 0) out.push({ ...lot, pick: LEAVE, coin: { ...lot.coin, count: left } });
    }
  }
  return out;
}
