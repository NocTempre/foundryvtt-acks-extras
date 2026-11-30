/* global game, ui, foundry, ChatMessage, Hooks, Roll */
/**
 * Recruit flow — the Reaction to Hiring Offer (RR 162) for market candidates
 * AND special hires (real actors). When the influence feature hosts the
 * modes (apiVersion 3+) the roll renders as an influence-hosted "hiring" page
 * (consistent UI, auto subject/target detection, core tones hidden);
 * otherwise the module's own ThrowDialog carries it, priced and resolved from
 * the same imported table (rules/hiring-offer.mjs). Every attempt is tracked
 * PER NPC (each refusal counts toward the next offer's penalty;
 * refuse-and-slander blocks the party permanently). Mutations (actor
 * creation, location writes) execute on the GM client. A Hire as Group press
 * rolls the same offer for every head it reaches (`rollGroupHire`).
 */
import { MODULE_ID, HOOKS, SECONDS_PER_DAY } from "../constants.mjs";
import { openThrowDialog } from "./throw-dialog.mjs";
import { collectEffectModifiers, toDialogModifiers, unvaluedDialogModifiers } from "../effects.mjs";
import { signingBonusCost, signingBonusBonuses } from "../rules/wages.mjs";
import { henchmanWage, monthlyWage } from "../rules/wages.mjs";
import { hireHere, updateCandidate, hireExistingActorHere, updateSpecialHire, marketRows, answerRow, claimResolution, hasBribery, slanderEntry, tryAgainContent } from "../engine/hire.mjs";
import { announceGroupHire, hireAsGroup, settleForRoll } from "../engine/hire-group.mjs";
import * as adapter from "../acks-adapter.mjs";
import { executeAsGM, registerHandler, judgeDeclares } from "../../lib/sockets.mjs";
import { escape as esc } from "../../lib/util.mjs";
import { hostsModes, openHiringViaInfluence } from "../integrations/influence.mjs";
import { now, secondsPerMonth } from "../time.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { stackBaseUuids } from "../../lib/group-logic.mjs";
import { getThrowDef } from "../rules/tables.mjs";
import { hiringOffer, hiringOfferComplete } from "../rules/hiring-offer.mjs";
import { HIRING_OUTCOMES, answersByLine, headAnswers, headsOffered, pressHeads, pressOffsets, tallyOutcomes } from "../rules/bulk-offer.mjs";
import { appendMarketLog } from "../../location/data/market-log.mjs";
import { serializeMarketWrite, writerElsewhere, relayToWriter } from "../../markets/engine/market-writes.mjs";

/** Resolve which character is attempting the recruitment. Players offer on
 *  behalf of characters they OWN; GMs may pick any PC. `title` names the
 *  chooser window where the caller is not hiring. */
export async function pickEmployer(preferred, { title = game.i18n.localize("ACKS-HENCHMEN.recruit.pickEmployer") } = {}) {
  if (preferred) return preferred;
  if (game.user.character) return game.user.character;
  const bases = stackBaseUuids();
  const choices = game.actors.filter(
    (a) =>
      a.type === ACTOR_TYPE.character &&
      !bases.has(a.uuid) &&
      !adapter.isInService(a) &&
      (game.user.isGM || a.testUserPermission(game.user, "OWNER"))
  );
  if (!choices.length) return null;
  if (choices.length === 1) return choices[0];
  const options = choices.map((a) => `<option value="${a.id}">${a.name}</option>`).join("");
  const id = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title },
    content: `<select name="employerId">${options}</select>`,
    ok: {
      callback: (_event, button) => button.form.elements.employerId.value,
    },
  }).catch(() => null);
  return id ? game.actors.get(id) : null;
}

/**
 * The monthly wage an offer is priced on: the wage the hireling already
 * states, else, for a henchman, the imported ladder's for their level. A
 * mercenary or specialist with no stated wage has none to price on, and
 * neither does a henchman before the ladder is imported: the answer is 0.
 */
function offerWage(stated, henchman, wageLevel) {
  return Number(stated) || (henchman ? henchmanWage(wageLevel()) : 0);
}

/**
 * Signing-bonus tiers priced from the wage and Bribery (RR 162 + screen). Each
 * option's value is the reaction bonus its tier buys (`signingBonusBonuses`),
 * and `tiers` maps that bonus to the gp it costs, so a roll's chosen value
 * finds its price. With no wage to price on, or the bonuses not imported,
 * there are none, only "no bonus". `list` is each priced tier's ordinal,
 * bonus and cost.
 */
function signingSetup(employer, wage) {
  const bribery = hasBribery(employer);
  const options = [{ label: game.i18n.localize("ACKS-HENCHMEN.mod.signingBonusNone"), value: 0 }];
  const tiers = {};
  const list = [];
  const bonuses = signingBonusBonuses();
  if (!(wage > 0) || !bonuses) return { bribery, options, tiers, list };
  for (const tier of [1, 2, 3]) {
    const cost = signingBonusCost(tier, wage, bribery);
    if (!cost) continue;
    tiers[bonuses[tier]] = cost.gp;
    list.push({ tier, bonus: bonuses[tier], gp: cost.gp, wages: cost.wages });
    options.push({
      label: game.i18n.format("ACKS-HENCHMEN.mod.signingBonusTierLabel", {
        gp: cost.gp,
        wages: game.i18n.localize(`ACKS-HENCHMEN.wages.${cost.wages}`),
      }),
      value: bonuses[tier],
    });
  }
  return { bribery, options, tiers, list };
}

/**
 * The signing-bonus choices of a Hire as Group press, whose heads are paid at
 * different wages: each tier names its pay period and the reaction bonus it
 * buys, and the writer prices every head from its own wage (`list` holds no
 * gp). Only "no bonus" where the tiers are not imported.
 */
function pressSigningSetup(employer) {
  const bribery = hasBribery(employer);
  const options = [{ label: game.i18n.localize("ACKS-HENCHMEN.mod.signingBonusNone"), value: 0 }];
  const list = [];
  const bonuses = signingBonusBonuses();
  if (bonuses) {
    for (const tier of [1, 2, 3]) {
      // A wage of 1 is read only for the tier's pay period, never for a price.
      const period = signingBonusCost(tier, 1, bribery)?.wages;
      if (!period) continue;
      const label = game.i18n.format("ACKS-HENCHMEN.group.signingTierLabel", { wages: game.i18n.localize(`ACKS-HENCHMEN.wages.${period}`) });
      list.push({ tier, bonus: bonuses[tier], label });
      options.push({ label, value: bonuses[tier] });
    }
  }
  return { bribery, options, tiers: {}, list };
}

/** Shared launcher for candidates, special hires and a Hire as Group press (`offer.press`, with its `signing` choices). */
async function launchOffer({ location, employer, offer }) {
  const signing = offer.signing ?? signingSetup(employer, offer.wage);
  const slanderCount = location.system.slanderCountFor?.({ employerUuid: employer.uuid, characterUuid: employer.uuid }) ?? 0;

  if (hostsModes()) {
    openHiringViaInfluence({
      employer,
      targetActor: offer.targetActor ?? null,
      targetName: offer.name,
      targetImg: offer.img ?? "",
      signingBonusOptions: signing.options,
      previousRefusals: offer.refusals,
      slanderCount,
      context: {
        locationUuid: location.uuid,
        candidateId: offer.candidateId ?? null,
        specialHireId: offer.specialHireId ?? null,
        employerUuid: employer.uuid,
        signingTiers: signing.tiers,
        heads: offer.heads ?? null,
        press: offer.press ?? null,
      },
    });
    return;
  }

  // Fallback: the module's own throw dialog, which needs every printed figure.
  const printed = hiringOffer();
  if (!hiringOfferComplete(printed)) return;
  const optionLabels = { signingBonus: {} };
  const optionValues = { signingBonus: {} };
  for (const { tier, bonus, gp, wages, label } of signing.list) {
    optionValues.signingBonus[`tier${tier}`] = bonus;
    optionLabels.signingBonus[`tier${tier}`] =
      label ??
      game.i18n.format("ACKS-HENCHMEN.mod.signingBonusTierLabel", {
        gp,
        wages: game.i18n.localize(`ACKS-HENCHMEN.wages.${wages}`),
      });
  }
  openThrowDialog("reactionToHiring", {
    title: `${offer.name} — ${employer.name}`,
    actor: employer,
    derived: {
      chaMod: adapter.getChaMod(employer),
      previousRefusals: offer.refusals,
      slanderCount,
    },
    dynamicModifiers: [...toDialogModifiers(collectEffectModifiers(employer, "hiring")), ...unvaluedDialogModifiers(employer, "hiring")],
    outcomes: printed.outcomes,
    stepValues: { previousRefusals: printed.refusalPenalty, slander: printed.slanderPenalty },
    optionLabels,
    optionValues,
    infoText: game.i18n.format(offer.wage > 0 ? "ACKS-HENCHMEN.recruit.info" : "ACKS-HENCHMEN.recruit.infoNoWage", {
      name: offer.name,
      wage: offer.wage,
      bribery: signing.bribery
        ? game.i18n.localize("ACKS-HENCHMEN.recruit.briberyYes")
        : game.i18n.localize("ACKS-HENCHMEN.recruit.briberyNo"),
    }),
    onResolve: async (result) => {
      const signingTier = result.parts.find((p) => p.id === "signingBonus")?.value ?? 0;
      const signingGp = signingTier > 0 ? (signing.tiers[signingTier] ?? 0) : 0;
      await deliverHiringOutcome({
        locationUuid: location.uuid,
        candidateId: offer.candidateId ?? null,
        specialHireId: offer.specialHireId ?? null,
        employerUuid: employer.uuid,
        result: { outcome: result.outcome, natural: result.natural, total: result.total, parts: result.parts },
        signingGp,
        signingBonus: signingTier,
        heads: offer.heads ?? null,
        press: offer.press ?? null,
        resolutionId: foundry.utils.randomID(), // multi-GM-socket claim key
      });
    },
  });
}

/**
 * Ask how many of a bulk row the offer reaches: 1 to the row's quantity, the
 * whole row by default. Null when the asker closes the prompt.
 */
async function askHeads(candidate) {
  const max = Math.max(1, Number(candidate.quantity) || 1);
  const label = esc(game.i18n.format("ACKS-HENCHMEN.recruit.headsLabel", { n: max }));
  const value = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: game.i18n.format("ACKS-HENCHMEN.recruit.headsTitle", { name: candidate.name ?? "" }) },
    content: `<label>${label} <input type="number" name="heads" min="1" max="${max}" step="1" value="${max}" autofocus></label>
      <p class="hint">${esc(game.i18n.localize("ACKS-HENCHMEN.recruit.headsHint"))}</p>`,
    ok: { callback: (_event, button) => button.form.elements.heads.value },
  }).catch(() => null);
  return value == null ? null : headsOffered(value, max);
}

/**
 * The answers of every head an offer reached, rolled where the first head's
 * roll was made: each further head throws the hiring dice with the same
 * modifiers, and one card shows those dice and how the heads answered. A press
 * reaches several market rows, so a further head's modifier moves by what its
 * own row's earlier refusals add (`offsets`, one per further head).
 */
async function rollFurtherHeads({ employer, heads, name, result, offsets = [] }) {
  const table = hiringOffer().outcomes;
  const formula = getThrowDef("throws", "reactionToHiring")?.formula ?? "2d6";
  const rolls = [];
  for (let i = 1; i < heads; i++) rolls.push(await new Roll(formula).evaluate());
  const answers = headAnswers(result, rolls.map((r) => r.total), table, offsets);
  if (!rolls.length) return answers;
  const tally = tallyOutcomes(answers);
  const line = HIRING_OUTCOMES.filter((o) => tally[o])
    .map((o) => `${tally[o]} ${game.i18n.localize(`ACKS-HENCHMEN.outcome.${o}`)}`)
    .join(" · ");
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: employer }),
    flavor: game.i18n.format("ACKS-HENCHMEN.recruit.headsCard", { employer: employer.name, n: heads, name, tally: line }),
    rolls,
  });
  return answers;
}

/** Recruit a rolled market candidate. */
export async function openRecruitDialog(location, candidateId, preferredEmployer = null) {
  const candidate = (location.system.candidates ?? []).find((c) => c.id === candidateId);
  if (!candidate) return;
  if (candidate.status === "slandered") {
    ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.recruit.slanderedBlock"));
    return;
  }
  if (candidate.status !== "available") {
    ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.recruit.notAvailable"));
    return;
  }
  const employer = await pickEmployer(preferredEmployer);
  if (!employer) {
    ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.recruit.noEmployer"));
    return;
  }
  // Refused before any roll: `hire` would refuse the accepted offer after it.
  if (candidate.networkFor && candidate.networkFor !== employer.uuid) {
    ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.hire.error.not-yours"));
    return;
  }
  // A bulk row is offered to as many of its heads as the employer names.
  const bulk = (Number(candidate.quantity) || 1) > 1;
  const heads = bulk ? await askHeads(candidate) : null;
  if (bulk && heads == null) return;
  await launchOffer({
    location,
    employer,
    offer: {
      candidateId,
      heads,
      name: bulk ? game.i18n.format("ACKS-HENCHMEN.recruit.headsName", { name: candidate.name, n: heads }) : candidate.name,
      // A candidate is a henchman unless it was rolled as a mercenary or a
      // specialist, as `hire` reads the same kind.
      wage: offerWage(monthlyWage(candidate.wageGp, candidate.wageUnit, secondsPerMonth() / SECONDS_PER_DAY), !["mercenary", "specialist"].includes(candidate.kind), () => candidate.level ?? 0),
      refusals: (candidate.refusals ?? []).length,
    },
  });
}

/** Recruit a special hire (a real actor: GM-placed or found on adventure). */
export async function openRecruitSpecial(location, specialHireId, preferredEmployer = null) {
  const entry = (location.system.specialHires ?? []).find((s) => s.id === specialHireId);
  if (!entry) return;
  if (entry.status !== "available") {
    ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.recruit.notAvailable"));
    return;
  }
  if ((entry.refusals ?? []).some((r) => r.result === "refuseSlander")) {
    ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.recruit.slanderedBlock"));
    return;
  }
  const employer = await pickEmployer(preferredEmployer);
  if (!employer) {
    ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.recruit.noEmployer"));
    return;
  }
  const doc = await fromUuid(entry.actorUuid).catch(() => null);
  const target = doc?.actor ?? doc;
  // The hire keeps the actor's own category, and a monster serves as a
  // henchman (`hireExistingActor`); the offer is priced the same way.
  const henchman = target?.type === ACTOR_TYPE.monster || (target?.system?.retainer?.category ?? "henchman") === "henchman";
  const wage = offerWage(target?.system?.retainer?.wage, henchman, () => adapter.getWageLevel(target ?? {}));
  await launchOffer({
    location,
    employer,
    offer: {
      specialHireId,
      name: entry.name,
      img: entry.img,
      targetActor: target ?? null,
      wage,
      refusals: (entry.refusals ?? []).length,
    },
  });
}

/** The heads a settled press offers to, in the order they answer (`pressHeads` over its troop lines and its market officer). */
const headsOfPress = (settled) => pressHeads(settled.plan.map((line) => ({ row: line.candidate.id, count: line.count })), settled.officerCandidateId);

/**
 * Hire as Group with the Reaction to Hiring Offer (RR 162) rolled for every
 * head the press reaches, each troop line's heads and a market officer's one
 * (`pressHeads`). Every refusal the hire can meet is settled here first, on this
 * seat, and a seat that could not write the hire is refused before the dice are
 * thrown; the roll then opens as one hosted page for the first head, the rest
 * answering when it resolves (`deliverPress`). A press with nothing on the
 * market to answer (a character already hired, alone) hires at once. A hire
 * whose hiring figures are not imported rolls nothing (`hiring-unread`).
 * @param {Actor} location
 * @param {Actor} employer
 * @param {object} picks as `hireAsGroup` takes them
 * @returns {Promise<{rolling: true, stacks: []}|{error: string, stacks: []}|object>} `rolling` once the page is open; otherwise the answer of `hireAsGroup`
 */
export async function rollGroupHire(location, employer, picks) {
  const settled = await settleForRoll(location, employer, picks);
  if (settled.error) return { error: settled.error, stacks: [] };
  const heads = headsOfPress(settled);
  if (!heads.length) return settled.picks.officer ? hireAsGroup(location, employer, settled.picks) : { error: "empty", stacks: [] };
  if (!hiringOfferComplete(hiringOffer())) return { error: "hiring-unread", stacks: [] };
  const first = (location.system.candidates ?? []).find((c) => c.id === heads[0].row);
  const name = game.i18n.localize("ACKS-HENCHMEN.group.pressName");
  await launchOffer({
    location,
    employer,
    offer: {
      name: game.i18n.format("ACKS-HENCHMEN.recruit.headsName", { name, n: heads.length }),
      wage: 0,
      refusals: (first?.refusals ?? []).length,
      signing: pressSigningSetup(employer),
      press: { id: foundry.utils.randomID(), name, picks: settled.picks },
    },
  });
  return { rolling: true, stacks: [] };
}

/**
 * Apply a resolved press roll on the seat that rolled it: the heads are listed
 * again from the market as it stands now, the first head's answer is the
 * page's, each further head answers in turn (`rollFurtherHeads`, a head of
 * another row moving by that row's own earlier refusals), and the answers go
 * with the picks to `hireAsGroup`, which hires the heads that said yes
 * and relays to the market's writer where a GM holds it. The answer of the hire is shown on this seat.
 */
async function deliverPress(payload) {
  const [locationDoc, employerDoc] = await Promise.all([fromUuid(payload.locationUuid).catch(() => null), fromUuid(payload.employerUuid).catch(() => null)]);
  const location = locationDoc?.actor ?? locationDoc;
  const employer = employerDoc?.actor ?? employerDoc;
  if (!location || !employer) return null;
  const { press } = payload;
  const settled = await settleForRoll(location, employer, press.picks);
  const heads = settled.error ? [] : headsOfPress(settled);
  if (!heads.length) return announceGroupHire(location, { error: settled.error ?? "empty", stacks: [] });
  const earlier = Object.fromEntries((location.system.candidates ?? []).map((c) => [c.id, (c.refusals ?? []).length]));
  const offsets = pressOffsets(heads, earlier, hiringOffer().refusalPenalty);
  const answers = await rollFurtherHeads({ employer, heads: heads.length, name: press.name, result: payload.result, offsets: offsets.slice(1) });
  const split = answersByLine(heads, answers, settled.plan.length);
  const picks = {
    ...settled.picks,
    troops: settled.picks.troops.map((line, index) => {
      const at = settled.plan.findIndex((planned) => planned.index === index);
      return at < 0 ? { ...line, answers: [] } : { ...line, quantity: settled.plan[at].count, answers: split.lines[at] };
    }),
    officer: settled.officerCandidateId ? { candidateId: settled.officerCandidateId, answer: split.officer } : settled.picks.officer,
    signingBonus: Number(payload.signingBonus) || 0,
    resolutionId: payload.resolutionId ?? null,
  };
  const result = await hireAsGroup(location, employer, picks);
  announceGroupHire(location, result);
  return result;
}

/**
 * GM-side executor for a resolved hiring throw (socket action + hook).
 * Exactly-once under duplicate socket delivery: an in-flight key plus a
 * persisted resolutionId claim. See docs/henchmen/DECISIONS.md,
 * "Exactly-once hiring under duplicate socket delivery"; the persisted claim is
 * `claimResolution` (engine/hire.mjs).
 */
const inFlightOutcomes = new Set();

/**
 * Applies a resolved hiring roll once. Concurrent deliveries for one
 * candidate collapse, a replayed resolution is refused (`claimResolution`),
 * and a relayed call (`requestUserId`, set by `lib/sockets.mjs`) applies only
 * for a sender who owns the employer.
 */
export async function handleHiringOutcomePayload(payload) {
  const key = `${payload.locationUuid}:${payload.candidateId ?? payload.specialHireId ?? ""}`;
  if (inFlightOutcomes.has(key)) return;
  inFlightOutcomes.add(key);
  try {
    const location = await fromUuid(payload.locationUuid);
    const employer = await fromUuid(payload.employerUuid);
    if (!location || !employer) return;
    if (payload.requestUserId) {
      const user = game.users.get(payload.requestUserId);
      if (!user || !(employer.actor ?? employer).testUserPermission(user, "OWNER")) return;
    }
    if (!(await claimResolution(location.actor ?? location, payload))) return;
    await handleOutcome({
      location,
      candidateId: payload.candidateId,
      specialHireId: payload.specialHireId,
      employer: employer.actor ?? employer,
      result: payload.result,
      signingGp: payload.signingGp,
      answers: Array.isArray(payload.answers) ? payload.answers : null,
      // The Judge's own seat only, never a relayed player's request.
      judge: judgeDeclares(payload.requestUserId),
    });
  } finally {
    inFlightOutcomes.delete(key);
  }
}

/**
 * Route a resolved hiring roll to whoever can APPLY it, so no GM client is
 * required: a seat that can write the location (a GM, or a player on an
 * OWNER-default bulletin board) applies locally; otherwise the GM socket relay
 * carries it.
 */
export async function deliverHiringOutcome(payload) {
  if (payload.press) return deliverPress(payload);
  const doc = await fromUuid(payload.locationUuid).catch(() => null);
  const location = doc?.actor ?? doc;
  // An offer to a bulk row: the further heads answer here, on the seat whose
  // roll answered for the first.
  if (payload.candidateId && Number(payload.heads) >= 1 && !payload.answers) {
    const row = (location?.system?.candidates ?? []).find((c) => c.id === payload.candidateId);
    const employerDoc = await fromUuid(payload.employerUuid).catch(() => null);
    if (row && (Number(row.quantity) || 1) > 1) {
      const heads = headsOffered(payload.heads, row.quantity);
      payload.answers = await rollFurtherHeads({ employer: employerDoc?.actor ?? employerDoc, heads, name: row.name, result: payload.result });
    }
  }
  // With a GM connected on another client, the outcome applies there: every list it writes is that client's chain's.
  if (location && writerElsewhere()) return relayToWriter("hiringOutcome", payload);
  const canLocal = game.user.isGM || (location?.testUserPermission?.(game.user, "OWNER") ?? false);
  if (canLocal) return handleHiringOutcomePayload(payload);
  return executeAsGM("hiringOutcome", payload);
}

/**
 * Materialize hires accepted while no seat could create actors (queued on
 * the location). Runs on GM clients: at ready and after due processing.
 */
export async function materializePendingHires(location) {
  if (!game.user.isGM) return;
  const pending = (location.system.pendingHires ?? []).map((p) => p.toObject?.() ?? foundry.utils.deepClone(p));
  if (!pending.length) return;
  const settled = new Set();
  for (const entry of pending) {
    const employerDoc = await fromUuid(entry.employerUuid).catch(() => null);
    const employer = employerDoc?.actor ?? employerDoc;
    if (!employer) {
      settled.add(entry.id); // employer gone — drop the queue entry
      continue;
    }
    const opts = { elan: entry.result?.outcome === "acceptElan", signingBonusGp: entry.signingGp, origin: "market", fromQueue: true };
    const hired = entry.specialHireId
      ? await hireExistingActorHere(location, entry.specialHireId, employer, opts)
      : await hireHere(location, entry.candidateId, employer, opts);
    if (hired?.error && hired.error !== "not-available") {
      console.warn(`${MODULE_ID} | queued hire failed (${hired.error}) — keeping in queue`, entry);
    } else {
      settled.add(entry.id);
    }
  }
  // The hires above awaited, so the queue is re-read here and only the settled entries leave it: an entry queued meanwhile stays.
  await serializeMarketWrite(location, () => {
    const queue = (location.system.pendingHires ?? []).map((p) => p.toObject?.() ?? foundry.utils.deepClone(p));
    return location.update({ "system.market.pendingHires": queue.filter((p) => !settled.has(p.id)) });
  });
}

registerHandler("hiringOutcome", handleHiringOutcomePayload);

/**
 * Hire an accepted candidate or special hire; when this seat cannot create the
 * actor, reserve the candidate and queue the hire for the next GM connect.
 */
async function hireOrQueue({ location, candidateId, specialHireId, employer, outcome, result, signingGp, judge = false }) {
  const opts = { elan: outcome === "acceptElan", signingBonusGp: signingGp, origin: "market", judge };
  const hired = specialHireId
    ? await hireExistingActorHere(location, specialHireId, employer, opts)
    : await hireHere(location, candidateId, employer, opts);
  if (hired.error === "actor-create-denied") {
    const entry = {
      id: foundry.utils.randomID(),
      candidateId: candidateId ?? "",
      specialHireId: specialHireId ?? "",
      employerUuid: employer.uuid,
      signingGp: signingGp ?? 0,
      time: now(),
      result: { outcome, natural: result.natural ?? 0, total: result.total ?? 0 },
    };
    const reserved = { time: now(), type: "reserve", note: `queued hire for ${employer.name}`, actorUuid: employer.uuid };
    // The queue and the log are replaced whole, so both reads sit inside the market's write chain.
    await serializeMarketWrite(location, async () => {
      const queue = [...(location.system.pendingHires ?? []).map((p) => p.toObject?.() ?? p), entry];
      const log = appendMarketLog((location.system.marketLog ?? []).map((l) => l.toObject?.() ?? l), reserved);
      await location.update({ "system.market.pendingHires": queue, "system.market.marketLog": log });
    });
    if (candidateId) await updateCandidate(location, candidateId, { status: "reserved" });
    ChatMessage.create({
      content: game.i18n.format("ACKS-HENCHMEN.hire.queuedChat", { employer: employer.name }),
      speaker: ChatMessage.getSpeaker({ actor: employer }),
    });
  } else if (hired.error) {
    ui.notifications.error(game.i18n.localize(`ACKS-HENCHMEN.hire.error.${hired.error}`));
  }
}

/**
 * Apply an offer to a bulk row: the row splits by how its heads answered
 * (`splitBulkRow`), each head that refused and slandered speaks against the
 * party as one NPC does, and the heads who accepted are hired together, those
 * with élan apart from the rest. A signing bonus is paid per head hired.
 */
async function handleBulkOutcome({ location, candidateId, employer, result, signingGp, answers, judge = false }) {
  const applied = await answerRow(location, employer, candidateId, answers);
  if (!applied) return;
  const { tally, split } = applied;
  if (tally.tryAgain) {
    ChatMessage.create({
      content: tryAgainContent(employer),
      speaker: ChatMessage.getSpeaker({ actor: employer }),
    });
  }
  for (const h of split.hires) {
    await hireOrQueue({
      location,
      candidateId: h.id,
      employer,
      outcome: h.elan ? "acceptElan" : "accept",
      result,
      signingGp: (Number(signingGp) || 0) * h.quantity,
      judge,
    });
  }
}

async function handleOutcome({ location, candidateId, specialHireId, employer, result, signingGp, answers = null, judge = false }) {
  const outcome = result.outcome;
  Hooks.callAll(HOOKS.HIRING_OUTCOME, { location, candidateId, specialHireId, employer, result, answers });
  if (candidateId && answers?.length) {
    const row = (location.system.candidates ?? []).find((c) => c.id === candidateId);
    if ((Number(row?.quantity) || 1) > 1) return handleBulkOutcome({ location, candidateId, employer, result, signingGp, answers, judge });
  }

  const pushRefusal = async (kind) => {
    const refusal = { employerUuid: employer.uuid, time: now(), result: kind };
    // The refusals are appended to the record as the chained write finds it.
    const append = (record) => ({ refusals: [...(record.refusals ?? []), refusal] });
    if (specialHireId) await updateSpecialHire(location, specialHireId, append);
    else if (candidateId) await updateCandidate(location, candidateId, append);
  };

  switch (outcome) {
    case "acceptElan":
    case "accept": {
      await hireOrQueue({ location, candidateId, specialHireId, employer, outcome, result, signingGp, judge });
      break;
    }
    case "tryAgain": {
      await pushRefusal("tryAgain");
      ChatMessage.create({
        content: tryAgainContent(employer),
        speaker: ChatMessage.getSpeaker({ actor: employer }),
      });
      break;
    }
    case "refuse": {
      await pushRefusal("refuse");
      break;
    }
    case "refuseSlander": {
      await pushRefusal("refuseSlander");
      let npcName = "";
      if (candidateId) {
        const candidate = (location.system.candidates ?? []).find((c) => c.id === candidateId);
        npcName = candidate?.name ?? "";
        await updateCandidate(location, candidateId, { status: "slandered" });
      } else if (specialHireId) {
        npcName = (location.system.specialHires ?? []).find((s) => s.id === specialHireId)?.name ?? "";
      }
      // The list is replaced whole, so its read sits inside the market's write chain.
      await serializeMarketWrite(location, () => {
        const slander = [...marketRows(location, "slander"), slanderEntry(employer, npcName)];
        return location.update({ "system.market.slander": slander });
      });
      Hooks.callAll(HOOKS.SLANDER_CHANGED, { location, subject: { scope: "party", uuid: employer.uuid } });
      break;
    }
  }
}
