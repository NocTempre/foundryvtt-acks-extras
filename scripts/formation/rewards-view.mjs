/**
 * What the rewards window's Treasure section shows and sends, Foundry-free: the
 * lots with their worth and holder, each member's share and figures, the plan
 * the figures give, the payload the pot's `divide` takes, and the card and the
 * payments a division ends in.
 *
 * The preview reads the pot the way the relay's own planner does
 * (`treasure/divide-logic.mjs` `planDivision`, which formation never imports),
 * and plans with the shared `lib/share-out.mjs`, so what the window shows is what
 * the Judge's client then does. The rules it mirrors: a share of zero leaves a
 * member out of the plan, a blank share is no share, a card a member holds
 * counts against that member unless its Count is cleared, a coin stack is
 * worth its coins whatever a figure says, a blank worth is the lot's own, and a
 * pick of someone outside the plan leaves the lot in the pot.
 *
 * Every figure the contract carries is whole copper; the window's fields are gp.
 */
import { planShareOut } from "../lib/share-out.mjs";
import { gpText } from "../lib/figure-text.mjs";

/** Copper in a gold piece, the system's own count (`lib/money-logic.mjs`, `coinTotalGC`). */
export const COPPER_PER_GP = 100;

/** The pick that keeps a lot in the pot (the `treasure-finds` contract's). */
export const LEAVE = "leave";

/** A holder id no member carries, for a lot claimed by someone who is no member. */
const OUTSIDE = "outside";

/** The sources a lot's worth is read from; each has a `source.<key>` string. */
export const WORTH_SOURCES = Object.freeze(["stated", "mask", "apparent", "arms", "cost"]);

/** A fake translator for a caller with no i18n: the key, and the figures it was given. */
const bareT = (key, data) => (data ? `${key} ${JSON.stringify(data)}` : key);

/** A typed figure as a non-negative finite number, or null where it is blank, negative or unreadable. */
export function parseFigure(text) {
  if (text == null || String(text).trim() === "") return null;
  const n = Number(String(text).trim());
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** A typed gp figure as whole copper, or null where it is none. */
export function gpToCp(text) {
  const gp = parseFigure(text);
  return gp == null ? null : Math.round(gp * COPPER_PER_GP);
}

/** Whole copper as the gp figure a cell shows: to the copper, trailing zeros dropped. */
export const cpText = (cp) => gpText((Number(cp) || 0) / COPPER_PER_GP);

/** A lot's worth in whole copper, as the planner reads it: its figure, else its coins'. */
export function lotCp(lot) {
  if (Number.isFinite(lot.worthCp) && lot.worthCp >= 1) return Math.floor(lot.worthCp);
  const { count, cpEach } = lot.coin ?? {};
  return count > 0 && cpEach > 0 ? count * cpEach : 0;
}

/**
 * The pot this window opens on: the one typed in the draft, else the party's own, else none.
 * @template {{potId: string}} T
 * @param {T[]} pots
 * @param {{potId?: string} | null | undefined} draft
 * @returns {T | null}
 */
export function chosenPot(pots, draft) {
  if (draft?.potId === "") return null;
  return pots.find((p) => p.potId === draft?.potId) ?? pots[0] ?? null;
}

/** A member's share in force: the typed figure where one was typed, else the record's, imported or full one (null where none). */
function effectiveShare(member, draft) {
  const typed = draft?.shares?.[member.id];
  return typed === undefined ? member.shareInfo?.share ?? null : parseFigure(typed);
}

/** A member row's Share tooltip: where the figure came from, and the page. */
function shareTip(member, draft, t, cites) {
  const info = member.shareInfo ?? {};
  const reason = member.reasonText ?? "";
  if (draft?.shares?.[member.id] !== undefined) return t("tip.shareTyped", { page: cites.share });
  if (info.from === "record") return t("tip.shareRecord", { reason, page: cites.share });
  if (info.from === "imported") return t("tip.shareImported", { reason, page: info.cite ?? cites.share });
  if (info.share == null) return t("tip.shareNone", { page: cites.share });
  return t("tip.shareFull", { reason, page: cites.share });
}

/** A lot's Worth tooltip: its source and figure, what a typed figure stands over, or the page alone. */
function worthTip(lot, typedCp, t, cites) {
  const own = lot.worth?.cp ?? null;
  const source = lot.worth?.source ? t(`source.${lot.worth.source}`) : "";
  if (lot.coin) return t("tip.coinWorth", { count: lot.coin.count, denom: lot.coin.denom ?? "", gp: cpText(lot.coin.count * lot.coin.cpEach) });
  if (typedCp != null && typedCp !== own) {
    return own == null ? t("tip.worthTypedNone", { page: cites.worth }) : t("tip.worthTyped", { gp: cpText(own), source });
  }
  if (own == null) return t("tip.worthNone", { page: cites.worth });
  return t("tip.worth", { source, gp: cpText(own) });
}

/**
 * The Treasure section's view and the payload a Divide press sends.
 *
 * `members` are every member of the party in marching order, `{id, name,
 * shareInfo: {share, reason, from?, cite?}, reasonText}`, `id` being the roster
 * row's `actorId`. `pots` are the `treasure-finds` rows; only the party's own
 * (`partyId` equal to `formationId`) are offered, since the relay divides among
 * the pot's own party. `draft` holds what the user typed: `potId`, `shares`,
 * `worths` (gp text by card id), `picks`, `counts`, `alsoHolds` (gp text by
 * member id). `seat` is `{isGM, gmConnected}`. `cites` carries the page
 * references (`share`, `worth`).
 *
 * `divide.reason` is a code: `notAuthorized` (the pot is not this seat's to
 * divide), `noGm` (cards to move and no Judge's client to move them),
 * `noShares` or `nothing`; null where Divide may be pressed. `needsPot` says
 * whether the division goes through the pot's `divide` or settles on the typed
 * figures alone.
 */
export function buildTreasureView({ formationId = null, members = [], pots = [], draft = {}, seat = {}, t = bareT, cites = {} } = {}) {
  const ownPots = pots.filter((p) => p.partyId === formationId);
  const pot = chosenPot(ownPots, draft);
  const names = new Map(members.map((m) => [m.id, m.name]));

  const leftOut = [];
  const shown = [];
  for (const m of members) {
    const typed = draft.shares?.[m.id] !== undefined;
    if (m.shareInfo?.share === 0 && !typed) leftOut.push({ id: m.id, name: m.name, reason: m.reasonText ?? "" });
    else shown.push(m);
  }
  const shares = new Map(shown.map((m) => [m.id, effectiveShare(m, draft)]));
  for (const m of shown) if (shares.get(m.id) === 0) leftOut.push({ id: m.id, name: m.name, reason: t("shareNone"), typed: true });
  const planMembers = shown.filter((m) => shares.get(m.id) !== 0).map((m) => ({ id: m.id, share: shares.get(m.id) }));
  const inPlan = new Set(planMembers.map((m) => m.id));

  // Lots: what the plan reads, and what each row shows.
  const planLots = [];
  const lotRows = [];
  const heldWorthy = [];
  for (const lot of pot?.lots ?? []) {
    const claimed = Boolean(lot.claimedBy);
    const holderIn = claimed && lot.holderId != null && inPlan.has(lot.holderId);
    const typed = draft.worths?.[lot.cardId];
    const typedCp = typed === undefined ? null : gpToCp(typed);
    const counted = !holderIn || draft.counts?.[lot.cardId] !== false;
    const row = {
      cardId: lot.cardId,
      name: lot.name,
      kind: lot.kind,
      isCoin: Boolean(lot.coin),
      coinText: lot.coin ? `${lot.coin.count} ${lot.coin.denom ?? ""}`.trim() : "",
      worthTip: worthTip(lot, typedCp, t, cites),
      worthValue: lot.coin ? cpText(lot.coin.count * lot.coin.cpEach) : typed !== undefined ? String(typed) : lot.worth?.cp != null ? cpText(lot.worth.cp) : "",
      worthPlaceholder: lot.worth?.cp != null ? cpText(lot.worth.cp) : "",
      holder: null,
    };
    if (claimed) {
      const outsideName = lot.claimedBy.actorName || lot.claimedBy.placeName || "";
      row.holder = holderIn
        ? { kind: "taken", name: names.get(lot.holderId) ?? lot.claimedBy.actorName, counted }
        : { kind: "outside", name: (lot.holderId != null ? names.get(lot.holderId) : null) ?? outsideName };
    }
    if (!counted) {
      lotRows.push(row);
      continue;
    }
    const worthCp = lot.coin ? null : typedCp ?? lot.worth?.cp ?? null;
    const planned = { id: lot.cardId, worthCp, holderId: claimed ? lot.holderId ?? OUTSIDE : null, pick: null, coin: lot.coin ?? null };
    if (!claimed) {
      const pick = draft.picks?.[lot.cardId];
      if (pick === LEAVE) planned.pick = LEAVE;
      else if (typeof pick === "string" && pick) planned.pick = inPlan.has(pick) ? pick : LEAVE;
      row.holder = {
        kind: "pick",
        value: pick && (pick === LEAVE || inPlan.has(pick)) ? pick : lot.coin ? "" : LEAVE,
        options: [
          ...(lot.coin ? [{ value: "", label: t("holderPour") }] : []),
          ...(lot.coin ? [] : [{ value: LEAVE, label: t("holderLeave") }]),
          ...planMembers.map((m) => ({ value: m.id, label: names.get(m.id) })),
          ...(lot.coin ? [{ value: LEAVE, label: t("holderLeave") }] : []),
        ],
      };
    } else if (holderIn && lotCp(planned) >= 1) {
      heldWorthy.push(lot.cardId);
    }
    planLots.push(planned);
    lotRows.push(row);
  }
  for (const row of lotRows) if (row.holder?.kind === "pick") for (const o of row.holder.options) o.selected = o.value === row.holder.value;

  const alsoHolds = {};
  for (const m of planMembers) {
    const cp = gpToCp(draft.alsoHolds?.[m.id]);
    if (cp) alsoHolds[m.id] = cp;
  }
  const plan = planShareOut({ members: planMembers, lots: planLots, alsoHolds });

  // Each member's figures, so that holds + also holds + gets + receives - pays is what they are owed.
  const worthOf = new Map(planLots.map((l) => [l.id, lotCp(l)]));
  const coinOf = new Map(planLots.map((l) => [l.id, l.coin]));
  const picked = {};
  const poured = {};
  for (const g of plan.gets) {
    if (g.count != null) poured[g.memberId] = (poured[g.memberId] ?? 0) + g.count * (coinOf.get(g.lotId)?.cpEach ?? 0);
    else picked[g.memberId] = (picked[g.memberId] ?? 0) + (worthOf.get(g.lotId) ?? 0);
  }
  const net = {};
  const settlements = plan.settlements.map((s) => {
    net[s.from] = (net[s.from] ?? 0) - s.cp;
    net[s.to] = (net[s.to] ?? 0) + s.cp;
    return { ...s, fromName: names.get(s.from) ?? "", toName: names.get(s.to) ?? "" };
  });
  const remainder = plan.undivided.find((u) => u.reason === "remainder")?.cp ?? 0;
  const totalCp = Object.values(plan.owed).reduce((a, b) => a + b, 0) + remainder;
  const shareTotal = planMembers.reduce((a, m) => a + (m.share > 0 ? m.share : 0), 0);

  const memberRows = shown.map((m) => {
    const share = shares.get(m.id);
    const inThePlan = inPlan.has(m.id);
    const also = alsoHolds[m.id] ?? 0;
    const claimedCp = inThePlan ? (plan.holds[m.id] ?? 0) - also : 0;
    const holdsCp = claimedCp + (picked[m.id] ?? 0);
    const netCp = net[m.id] ?? 0;
    const typed = draft.shares?.[m.id];
    return {
      id: m.id,
      name: m.name,
      shareValue: typed !== undefined ? String(typed) : share == null ? "" : String(share),
      shareTip: shareTip(m, draft, t, cites),
      inPlan: inThePlan,
      owedCp: inThePlan ? plan.owed[m.id] ?? 0 : null,
      owedTip: inThePlan && shareTotal > 0 ? t("tip.owed", { total: cpText(totalCp), share: String(share ?? 0), shares: String(Math.round(shareTotal * 1e6) / 1e6) }) : "",
      holdsCp,
      holdsTip: t("tip.holds", { claimed: cpText(claimedCp), picked: cpText(picked[m.id] ?? 0) }),
      alsoValue: draft.alsoHolds?.[m.id] ?? "",
      alsoTip: t("tip.also"),
      getsCp: poured[m.id] ?? 0,
      getsTip: t("tip.gets"),
      netCp,
      netTip: t("tip.net"),
    };
  });

  const nameOfLot = new Map((pot?.lots ?? []).map((l) => [l.cardId, l.name]));
  const lotHolder = new Map(lotRows.map((r) => [r.cardId, r.holder?.name ?? ""]));
  const undivided = undividedLines(plan.undivided, { t, names, nameOfLot, lotHolder });
  for (const o of leftOut) undivided.push({ text: t("undivided.leftOut", { name: o.name, reason: o.reason }), code: "leftOut" });
  if (pot?.faceDown) undivided.push({ text: t("faceDown", { count: pot.faceDown }), code: "faceDown" });

  // What the press does.
  const needsPot = Boolean(pot) && planLots.length > 0;
  const noShares = plan.undivided.some((u) => u.reason === "noShares");
  const effects = plan.gets.length + plan.settlements.length + heldWorthy.length;
  let reason = null;
  if (pot && !pot.mayDivide) reason = "notAuthorized";
  else if (needsPot && !seat.isGM && !seat.gmConnected) reason = "noGm";
  else if (noShares) reason = "noShares";
  else if (!effects) reason = "nothing";

  return {
    pots: ownPots.map((/** @type {{potId: string, uuid: string, name: string}} */ p) => ({ id: p.potId, uuid: p.uuid, name: p.name, selected: p.potId === pot?.potId })),
    hasPots: ownPots.length > 0,
    pot: pot ? { id: pot.potId, name: pot.name, faceDown: pot.faceDown ?? 0 } : null,
    lots: lotRows,
    members: memberRows,
    leftOut,
    settlements: settlements.map((s) => ({ ...s, text: t("settle", { from: s.fromName, to: s.toName, gp: cpText(s.cp) }) })),
    undivided,
    plan,
    names,
    nameOfLot,
    lotHolder,
    needsPot,
    divide: { enabled: reason === null, reason },
    input: divideInput({ members, shown, shares, pot, planLots, draft, inPlan }),
  };
}

/**
 * The Not-divided lines for a plan's (or the pot's) `undivided` rows, each
 * `{code, text}`. `nameOfLot` maps a card id to its name, `names` a member id
 * to a name, `lotHolder` a card id to who holds it, and `whyOf` turns a
 * refusal code into words.
 */
export function undividedLines(rows, { t = bareT, names = new Map(), nameOfLot = new Map(), lotHolder = new Map(), whyOf = (code) => code } = {}) {
  return (rows ?? []).map((u) => undividedLine(u, { t, names, nameOfLot, lotHolder, whyOf }));
}

/** One Not-divided line from a row. */
function undividedLine(u, { t, names, nameOfLot, lotHolder, whyOf }) {
  const lot = nameOfLot.get(u.lotId) ?? "";
  const member = names.get(u.memberId) ?? "";
  switch (u.reason) {
    case "claimFailed": return { code: u.reason, text: t("undivided.claimFailed", { lot, name: member, why: whyOf(u.why) }) };
    case "remainder": return { code: u.reason, text: t("undivided.remainder", { gp: cpText(u.cp) }) };
    case "coinLeft": return { code: u.reason, text: t("undivided.coinLeft", { lot, count: u.count, gp: cpText(u.cp) }) };
    case "noWorth": return { code: u.reason, text: t("undivided.noWorth", { lot }) };
    case "leftInPot": return { code: u.reason, text: t("undivided.leftInPot", { lot }) };
    case "outsideHolder": return { code: u.reason, text: t("undivided.outsideHolder", { lot, holder: lotHolder.get(u.lotId) ?? "" }) };
    case "noShare": return { code: u.reason, text: t("undivided.noShare", { name: member }) };
    case "noShares": return { code: u.reason, text: t("undivided.noShares") };
    default: return { code: u.reason, text: t("undivided.other", { reason: String(u.reason) }) };
  }
}

/**
 * The input `divide(potId, input)` takes. Every share the window shows is
 * sent (an absent share is no share), a left-out member's as zero; only the
 * figures the user typed or chose travel for worths, picks and counts.
 */
function divideInput({ members, shown, shares, pot, planLots, draft, inPlan }) {
  const shownIds = new Set(shown.map((m) => m.id));
  const out = { shares: {}, worths: {}, picks: {}, counts: {}, alsoHolds: {} };
  for (const m of members) {
    if (!shownIds.has(m.id)) out.shares[m.id] = 0;
    else if (shares.get(m.id) != null) out.shares[m.id] = shares.get(m.id);
  }
  const planned = new Set(planLots.map((l) => l.id));
  for (const lot of pot?.lots ?? []) {
    const claimed = Boolean(lot.claimedBy);
    if (claimed && draft.counts?.[lot.cardId] === false) out.counts[lot.cardId] = false;
    if (!planned.has(lot.cardId)) continue;
    const cp = lot.coin ? null : gpToCp(draft.worths?.[lot.cardId]);
    if (cp != null) out.worths[lot.cardId] = cp;
    const pick = draft.picks?.[lot.cardId];
    if (!claimed && typeof pick === "string" && pick) out.picks[lot.cardId] = pick === LEAVE || !inPlan.has(pick) ? LEAVE : pick;
  }
  for (const id of inPlan) {
    const cp = gpToCp(draft.alsoHolds?.[id]);
    if (cp) out.alsoHolds[id] = cp;
  }
  return out;
}

/**
 * The transfers a result's settlements are: who pays whom, in whole copper
 * with the gp the money API takes, dropping a settlement with a member it
 * cannot name.
 * @param {{from: string, to: string, cp: number}[]} settlements
 * @param {Map<string, {name: string}>} byId
 */
export function transfersOf(settlements, byId) {
  return (settlements ?? [])
    .filter((s) => s?.cp > 0 && byId.has(s.from) && byId.has(s.to))
    .map((s) => ({ from: s.from, to: s.to, fromName: byId.get(s.from).name, toName: byId.get(s.to).name, cp: s.cp, gp: s.cp / COPPER_PER_GP }));
}

/**
 * Pay each transfer in turn through `pay(transfer, {upTo})`, the money API's
 * `transferCoin` as the caller wraps it. A payment that cannot make change is
 * tried again for the coin that is there, and what remains is listed owed; any
 * other refusal (out of reach for a player, too little coin) lists the whole
 * transfer owed with the reason.
 * @returns {Promise<{paid: object[], owed: object[]}>}
 */
export async function payTransfers(transfers, pay) {
  const paid = [];
  const owed = [];
  for (const transfer of transfers) {
    let result = await pay(transfer, {});
    if (result?.ok) {
      paid.push(transfer);
      continue;
    }
    if (result?.reason === "noChange") {
      const partial = await pay(transfer, { upTo: true });
      if (partial?.ok) {
        const arrears = Math.max(0, Math.round(Number(partial.arrearsCp) || 0));
        const paidCp = Math.max(0, transfer.cp - arrears);
        if (paidCp > 0) paid.push({ ...transfer, cp: paidCp, gp: paidCp / COPPER_PER_GP });
        if (arrears > 0) owed.push({ ...transfer, cp: arrears, gp: arrears / COPPER_PER_GP, why: "noChange" });
        continue;
      }
      result = partial;
    }
    owed.push({ ...transfer, why: result?.reason ?? "failed" });
  }
  return { paid, owed };
}

/**
 * The card a division posts: a title, then lines, each `{kind, text}`, for what each member got from
 * the pot, the settlements paid, what is still owed and what was not divided.
 * `result` is the pot's answer (or null for a division on the typed figures
 * alone), `names` maps a member id to a name.
 */
export function divisionCard({ potName = "", result = null, paid = [], owed = [], undivided = [], names = new Map(), t = bareT } = {}) {
  const lines = [];
  for (const m of result?.members ?? []) {
    const got = (result.after?.[m.id] ?? 0) - (result.holds?.[m.id] ?? 0);
    if (got > 0) lines.push({ kind: "got", text: t("card.got", { name: m.name ?? names.get(m.id) ?? "", gp: cpText(got) }) });
  }
  for (const p of paid) lines.push({ kind: "paid", text: t("card.paid", { from: p.fromName, to: p.toName, gp: cpText(p.cp) }) });
  for (const o of owed) lines.push({ kind: "owed", text: t("card.owes", { from: o.fromName, to: o.toName, gp: cpText(o.cp) }) });
  if (undivided.length) lines.push({ kind: "undivided", text: t("card.undivided", { list: undivided.join("; ") }) });
  return { title: potName ? t("card.title", { pot: potName }) : t("card.titleBare"), lines };
}
