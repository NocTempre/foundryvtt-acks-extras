/* global game, ui, foundry, ChatMessage, Hooks, Roll */
/**
 * Recruit flow — the Reaction to Hiring Offer (RR 162) for market candidates
 * AND special hires (real actors). The roll renders as an influence-hosted
 * "hiring" page (consistent UI, auto subject/target detection, core tones
 * hidden), priced and resolved from the imported table
 * (rules/hiring-offer.mjs). Every attempt is tracked
 * PER NPC (each refusal counts toward the next offer's penalty;
 * refuse-and-slander blocks the party permanently). Mutations (actor
 * creation, location writes) execute on the GM client. A Hire as Group press
 * rolls the same offer for every head it reaches (`rollGroupHire`).
 */
import { MODULE_ID, HOOKS } from "../constants.mjs";
import { askOne, pickOne } from "../../lib/ask.mjs";
import { holdOnce } from "../../lib/hold-once.mjs";
import { signingBonusCost, signingBonusBonuses } from "../rules/wages.mjs";
import { henchmanWage, monthlyWage } from "../rules/wages.mjs";
import { hireHere, updateCandidate, hireExistingActorHere, updateSpecialHire, marketRows, answerRow, claimResolution, hasBribery, slanderEntry, slanderSubject, tryAgainContent } from "../engine/hire.mjs";
import { announceGroupHire, hireAsGroup, hireQueuedPress, queuedRows, reasonText, settleForRoll } from "../engine/hire-group.mjs";
import { postInChatMode, postToJudges } from "../../lib/roll-audience.mjs";
import * as adapter from "../acks-adapter.mjs";
import { executeAsGM, registerHandler, judgeDeclares, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { actorAt } from "../../lib/util.mjs";
import { openHiringViaInfluence, slanderSubjectsOf } from "../integrations/influence.mjs";
import { now } from "../time.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { stackBaseUuids } from "../../lib/group-logic.mjs";
import { getThrowDef } from "../rules/tables.mjs";
import { henchmenSets } from "../rules.mjs";
import { hiringOffer, hiringOfferComplete } from "../rules/hiring-offer.mjs";
import { HIRING_OUTCOMES, answersByLine, headAnswers, headsOffered, isHired, pressHeads, pressOffsets, tallyOutcomes } from "../rules/bulk-offer.mjs";
import { noticeCard, renderRollCard } from "../../lib/roll-card.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { appendMarketLog } from "../../location/data/market-log.mjs";
import { serializeMarketWrite } from "../../markets/engine/market-writes.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

/**
 * Resolve which actor is attempting the recruitment: any the seat may act as
 *  (`actingActors`), except a group stack's base, which stands for no one.
 *  `title` and `label` name the chooser window and its select where the caller is not hiring.
 */
export async function pickEmployer(preferred, { title = game.i18n.localize("ACKS-HENCHMEN.recruit.pickEmployer"), label = game.i18n.localize("ACKS-HENCHMEN.posting.employer") } = {}) {
  if (preferred) return preferred;
  if (game.user.character) return game.user.character;
  const bases = stackBaseUuids();
  const choices = actingActors().filter((a) => !bases.has(a.uuid));
  if (!choices.length) return null;
  if (choices.length === 1) return choices[0];
  const id = await pickOne({ title, label, name: "employerId", options: choices.map((a) => ({ value: a.id, uuid: a.uuid, label: a.name })) });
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
 * there are none, only "no bonus".
 */
function signingSetup(employer, wage) {
  const bribery = hasBribery(employer);
  const options = [{ label: game.i18n.localize("ACKS-HENCHMEN.mod.signingBonusNone"), value: 0 }];
  const tiers = {};
  const bonuses = signingBonusBonuses();
  if (!(wage > 0) || !bonuses) return { options, tiers };
  for (const tier of [1, 2, 3]) {
    const cost = signingBonusCost(tier, wage, bribery);
    if (!cost) continue;
    tiers[bonuses[tier]] = cost.gp;
    options.push({
      label: game.i18n.format("ACKS-HENCHMEN.mod.signingBonusTierLabel", {
        gp: cost.gp,
        wages: game.i18n.localize(`ACKS-HENCHMEN.wages.${cost.wages}`),
      }),
      value: bonuses[tier],
    });
  }
  return { options, tiers };
}

/**
 * The signing-bonus choices of a Hire as Group press, whose heads are paid at
 * different wages: each tier names its pay period and the reaction bonus it
 * buys, and the writer prices every head from its own wage (`tiers` holds no
 * gp). Only "no bonus" where the tiers are not imported.
 */
function pressSigningSetup(employer) {
  const bribery = hasBribery(employer);
  const options = [{ label: game.i18n.localize("ACKS-HENCHMEN.mod.signingBonusNone"), value: 0 }];
  const bonuses = signingBonusBonuses();
  if (bonuses) {
    for (const tier of [1, 2, 3]) {
      // A wage of 1 is read only for the tier's pay period, never for a price.
      const period = signingBonusCost(tier, 1, bribery)?.wages;
      if (!period) continue;
      const label = game.i18n.format("ACKS-HENCHMEN.group.signingTierLabel", { wages: game.i18n.localize(`ACKS-HENCHMEN.wages.${period}`) });
      options.push({ label, value: bonuses[tier] });
    }
  }
  return { options, tiers: {} };
}

/** Shared launcher for candidates, special hires and a Hire as Group press (`offer.press`, with its `signing` choices). */
async function launchOffer({ location, employer, offer }) {
  const signing = offer.signing ?? signingSetup(employer, offer.wage);
  const slanderCount = location.system.slanderCountFor?.(slanderSubjectsOf(employer)) ?? 0;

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
}

/**
 * Ask how many of a bulk row the offer reaches: 1 to the row's quantity, the
 * whole row by default. Null when the asker closes the prompt.
 */
async function askHeads(candidate) {
  const max = Math.max(1, Number(candidate.quantity) || 1);
  const value = await askOne({
    title: game.i18n.format("ACKS-HENCHMEN.recruit.headsTitle", { name: candidate.name ?? "" }),
    label: game.i18n.format("ACKS-HENCHMEN.recruit.headsLabel", { n: max }),
    hint: game.i18n.localize("ACKS-HENCHMEN.recruit.headsHint"),
    name: "heads",
    type: "number",
    value: max,
    attrs: { min: 1, max, step: 1 },
  });
  return value == null ? null : headsOffered(value, max);
}

/** A section of the heads card folds to a row per answer past this many heads. */
const HEADS_FOLD_AT = 12;

/**
 * The heads card, on the shared roll card: a section per run of heads
 * (`sections`, each a `count` of consecutive heads under an optional `title`),
 * a row per head numbered across the card, head 1 being the offer's own roll,
 * the answers tallied under each section and the accepted heads counted at the
 * foot. A section of more than `HEADS_FOLD_AT` heads prints a row per answer
 * instead, with every total in that row's tooltip.
 * @param {object} card
 * @param {Actor} card.employer
 * @param {string} card.name what was offered: the press, or the market row
 * @param {string} card.formula the hiring dice
 * @param {{natural: number, total: number, outcome: string}[]} card.answers one per head, the first the offer's
 * @param {(Roll|null)[]} card.rolls one per head, null for the first
 * @param {number[]} card.offsets one per head: the shift its own row's earlier refusals add
 * @param {{title?: string, count: number}[]} card.sections
 * @returns {string}
 */
function headsCardHtml({ employer, name, formula, answers, rolls, offsets, sections }) {
  const outcomeName = (o) => game.i18n.localize(`ACKS-HENCHMEN.outcome.${o}`);
  const emphasis = (o) => (isHired(o) ? "success" : o === "refuse" || o === "refuseSlander" ? "failure" : undefined);
  const modifier = (Number(answers[0].total) || 0) - (Number(answers[0].natural) || 0);
  const totalTip = (i) => {
    const faces = (rolls[i]?.dice ?? []).flatMap((d) => d.results.filter((r) => r.active !== false).map((r) => r.result));
    const parts = [`${formula}${faces.length ? ` ${faces.join(" + ")}` : ""} = ${answers[i].natural}`];
    if (modifier) parts.push(game.i18n.format("ACKS-HENCHMEN.recruit.headsModifierTip", { n: signed(modifier) }));
    if (offsets[i]) parts.push(game.i18n.format("ACKS-HENCHMEN.recruit.headsRefusalTip", { n: signed(offsets[i]) }));
    return parts.join(", ");
  };
  const best = [...HIRING_OUTCOMES].reverse();
  let from = 0;
  let folded = false;
  const cardSections = sections.map(({ title, count }) => {
    const at = Array.from({ length: count }, (_, k) => from + k).filter((i) => i < answers.length);
    from += count;
    const tally = tallyOutcomes(at.map((i) => answers[i]));
    let rows;
    if (at.length > HEADS_FOLD_AT) {
      folded = true;
      rows = best.filter((o) => tally[o]).map((o) => {
        const totals = at.filter((i) => answers[i].outcome === o).map((i) => answers[i].total).sort((a, b) => b - a);
        return {
          name: game.i18n.format("ACKS-HENCHMEN.recruit.headsFold", { n: totals.length }),
          total: `${totals.slice(0, 3).join(", ")}${totals.length > 3 ? "…" : ""}`,
          tooltipText: totals.join(", "),
          outcome: outcomeName(o),
          emphasis: emphasis(o),
        };
      });
    } else {
      rows = at.map((i) => ({
        name: String(i + 1),
        detail: i === 0 ? game.i18n.localize("ACKS-HENCHMEN.recruit.headsFirst") : undefined,
        total: answers[i].total,
        tooltipText: totalTip(i),
        outcome: outcomeName(answers[i].outcome),
        emphasis: emphasis(answers[i].outcome),
      }));
    }
    const hired = best.filter((o) => isHired(o) && tally[o]);
    const chips = [];
    if (hired.length) {
      chips.push({
        label: game.i18n.format("ACKS-HENCHMEN.recruit.headsHired", { n: hired.reduce((n, o) => n + tally[o], 0) }),
        tooltipText: hired.map((o) => `${tally[o]} ${outcomeName(o)}`).join(", "),
      });
    }
    for (const o of best.filter((o) => !isHired(o) && tally[o])) chips.push({ label: `${tally[o]} ${outcomeName(o)}` });
    return { title, rows, chips };
  });
  const hired = answers.filter((a) => isHired(a.outcome)).length;
  return renderRollCard({
    title: game.i18n.localize("ACKS-HENCHMEN.throw.reactionToHiring"),
    subtitle: employer.name,
    note: game.i18n.format("ACKS-HENCHMEN.recruit.headsNote", { name, n: answers.length }),
    sections: cardSections,
    footnote: game.i18n.format("ACKS-HENCHMEN.recruit.headsFoot", { hired, n: answers.length }),
    labels: folded
      ? { name: game.i18n.localize("ACKS-HENCHMEN.recruit.headsColHeads"), total: game.i18n.localize("ACKS-HENCHMEN.recruit.headsColTotals") }
      : { name: game.i18n.localize("ACKS-HENCHMEN.recruit.headsColHead") },
  });
}

/**
 * The answers of every head an offer reached, rolled where the first head's
 * roll was made: each further head throws the hiring dice with the same
 * modifiers, and one card shows every head's total and answer
 * (`headsCardHtml`), with the further heads' dice attached. A press reaches
 * several market rows, so a further head's modifier moves by what its own
 * row's earlier refusals add (`offsets`, one per further head).
 * @param {object} offer
 * @param {Actor} offer.employer
 * @param {string} offer.name what was offered: the press, or the market row
 * @param {object} offer.result the first head's resolved roll
 * @param {{title?: string, count: number}[]} offer.sections the heads in order, a run per card section
 * @param {number[]} [offer.offsets]
 */
async function rollFurtherHeads({ employer, name, result, sections, offsets = [] }) {
  const heads = sections.reduce((n, s) => n + s.count, 0);
  const table = hiringOffer().outcomes;
  const formula = getThrowDef("throws", "reactionToHiring")?.formula ?? "2d6";
  const rolls = [];
  for (let i = 1; i < heads; i++) rolls.push(await new Roll(formula).evaluate());
  const answers = headAnswers(result, rolls.map((r) => r.total), table, offsets);
  if (!rolls.length) return answers;
  // Content with markup of its own keeps core from drawing the dice under it; the rolls stay attached.
  await postInChatMode({
    speaker: ChatMessage.getSpeaker({ actor: employer }),
    content: headsCardHtml({ employer, name, formula, answers, rolls: [null, ...rolls], offsets: [0, ...offsets], sections }),
    rolls,
  });
  return answers;
}

/**
 * The heads card's sections for a press: a run of heads per troop line, titled
 * by its troop type and kind, then the market officer's head.
 * @param {{line: number}[]} heads as `pressHeads` lists them
 * @param {object[]} plan the settled press's troop lines
 * @returns {{title: string, count: number}[]}
 */
function pressSections(heads, plan) {
  const title = (line) => {
    if (line < 0) return game.i18n.localize("ACKS-HENCHMEN.recruit.headsOfficer");
    const { candidate, kind } = plan[line] ?? {};
    const key = `ACKS-HENCHMEN.troop.${candidate?.troopType}`;
    const troop = candidate?.troopType && game.i18n.has(key) ? game.i18n.localize(key) : (candidate?.name ?? "");
    return `${troop} · ${game.i18n.localize(`ACKS-HENCHMEN.group.kind.${kind ?? "regular"}`)}`;
  };
  const sections = [];
  for (const head of heads) {
    const last = sections.at(-1);
    if (last && last.line === head.line) last.count++;
    else sections.push({ line: head.line, count: 1, title: title(head.line) });
  }
  return sections;
}

/** Recruit a rolled market candidate. */
export async function openRecruitDialog(location, candidateId, preferredEmployer = null) {
  await henchmenSets.pay.load();
  const candidate = (location.system.candidates ?? []).find((c) => c.id === candidateId);
  if (!candidate) return;
  if (candidate.status === "slandered") {
    notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.recruit.slanderedBlock"));
    return;
  }
  if (candidate.status !== "available") {
    notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.recruit.notAvailable"));
    return;
  }
  const employer = await pickEmployer(preferredEmployer);
  if (!employer) {
    notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.recruit.noEmployer"));
    return;
  }
  // Refused before any roll: `hire` would refuse the accepted offer after it.
  if (candidate.networkFor && candidate.networkFor !== employer.uuid) {
    notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.hire.error.not-yours"));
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
      wage: offerWage(monthlyWage(candidate.wageGp, candidate.wageUnit), !["mercenary", "specialist"].includes(candidate.kind), () => candidate.level ?? 0),
      refusals: (candidate.refusals ?? []).length,
    },
  });
}

/** Recruit a special hire (a real actor: GM-placed or found on adventure). */
export async function openRecruitSpecial(location, specialHireId, preferredEmployer = null) {
  await henchmenSets.pay.load();
  const entry = (location.system.specialHires ?? []).find((s) => s.id === specialHireId);
  if (!entry) return;
  if (entry.status !== "available") {
    notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.recruit.notAvailable"));
    return;
  }
  if ((entry.refusals ?? []).some((r) => r.result === "refuseSlander")) {
    notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.recruit.slanderedBlock"));
    return;
  }
  const employer = await pickEmployer(preferredEmployer);
  if (!employer) {
    notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.recruit.noEmployer"));
    return;
  }
  const target = await actorAt(entry.actorUuid);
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
 * seat, and a seat that could neither write the hire nor queue it on a place it
 * owns is refused before the dice are thrown; the roll then opens as one
 * hosted page for the first head, the rest answering when it resolves
 * (`deliverPress`). A press with nothing on the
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
  const [location, employer] = await Promise.all([actorAt(payload.locationUuid), actorAt(payload.employerUuid)]);
  if (!location || !employer) return null;
  const { press } = payload;
  const settled = await settleForRoll(location, employer, press.picks);
  const heads = settled.error ? [] : headsOfPress(settled);
  if (!heads.length) return announceGroupHire(location, { error: settled.error ?? "empty", stacks: [] });
  const earlier = Object.fromEntries((location.system.candidates ?? []).map((c) => [c.id, (c.refusals ?? []).length]));
  const offsets = pressOffsets(heads, earlier, hiringOffer().refusalPenalty);
  const answers = await rollFurtherHeads({ employer, name: press.name, result: payload.result, sections: pressSections(heads, settled.plan), offsets: offsets.slice(1) });
  const split = answersByLine(heads, answers, settled.plan.length);
  const picks = {
    ...settled.picks,
    troops: settled.picks.troops.map((line, index) => {
      const at = settled.plan.findIndex((planned) => planned.index === index);
      return at === -1 ? { ...line, answers: [] } : { ...line, quantity: settled.plan[at].count, answers: split.lines[at] };
    }),
    officer: settled.officerCandidateId ? { candidateId: settled.officerCandidateId, answer: split.officer } : settled.picks.officer,
    signingBonus: Number(payload.signingBonus) || 0,
    resolutionId: payload.resolutionId ?? null,
  };
  // A write that throws part-way is told on this seat: the hook that runs this logs and swallows what it is handed.
  let result;
  try {
    result = await hireAsGroup(location, employer, picks);
  } catch (error) {
    console.error(`${MODULE_ID} | group hire`, error);
    result = { error: "stopped", stacks: [] };
  }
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
  await holdOnce(inFlightOutcomes, key, undefined, async () => {
    const [location, employer] = await Promise.all([actorAt(payload.locationUuid), actorAt(payload.employerUuid)]);
    if (!location || !employer) return;
    if (!senderOwns(payload.requestUserId, employer)) return;
    if (!(await claimResolution(location, payload))) return;
    await handleOutcome({
      location,
      candidateId: payload.candidateId,
      specialHireId: payload.specialHireId,
      employer,
      result: payload.result,
      signingGp: payload.signingGp,
      answers: Array.isArray(payload.answers) ? payload.answers : null,
      // The Judge's own seat only, never a relayed player's request.
      judge: judgeDeclares(payload.requestUserId),
    });
  });
}

/**
 * Route a resolved hiring roll to whoever can APPLY it, so no GM client is
 * required: a seat that can write the location (a GM, or a player on an
 * OWNER-default bulletin board) applies locally; otherwise the GM socket relay
 * carries it.
 */
export async function deliverHiringOutcome(payload) {
  if (payload.press) return deliverPress(payload);
  const location = await actorAt(payload.locationUuid);
  // An offer to a bulk row: the further heads answer here, on the seat whose
  // roll answered for the first.
  if (payload.candidateId && Number(payload.heads) >= 1 && !payload.answers) {
    const row = (location?.system?.candidates ?? []).find((c) => c.id === payload.candidateId);
    const employer = await actorAt(payload.employerUuid);
    if (row && (Number(row.quantity) || 1) > 1) {
      const heads = headsOffered(payload.heads, row.quantity);
      payload.answers = await rollFurtherHeads({ employer, name: row.name, result: payload.result, sections: [{ count: heads }] });
    }
  }
  // With a GM connected on another client, the outcome applies there: every list it writes is that client's chain's.
  if (location && writerElsewhere()) return executeAsGM("hiringOutcome", payload);
  const canLocal = game.user.isGM || Boolean(location?.isOwner);
  if (canLocal) return handleHiringOutcomePayload(payload);
  return executeAsGM("hiringOutcome", payload);
}

/**
 * Materialize hires accepted while no seat could create actors (queued on
 * the location): a single hire's row or special hire, or a Hire as Group press
 * (`press`, hired by `hireQueuedPress`). Runs on GM clients: at ready and after
 * due processing. A single hire the hire refuses stays queued and is tried
 * again. A press stays queued only while groups are not loaded, which is
 * refused before its claim is written. Refused for any other cause, a write
 * that threw included, or with its employer gone, it leaves the queue, the
 * rows it still holds reserved go back on offer, and the refusal is whispered
 * to the Judges: once its claim is written a later sweep finds it `resolved`,
 * so a retry would hire nothing and hold its heads off the market for good.
 */
export async function materializePendingHires(location) {
  if (!game.user.isGM) return;
  const pending = (location.system.pendingHires ?? []).map((p) => p.toObject?.() ?? foundry.utils.deepClone(p));
  if (!pending.length) return;
  const settled = new Set();
  const released = new Set();
  const drop = (entry) => {
    settled.add(entry.id);
    for (const id of queuedRows(entry.press)) released.add(id);
  };
  for (const entry of pending) {
    const employer = await actorAt(entry.employerUuid);
    if (!employer) {
      drop(entry); // employer gone — drop the queue entry
      continue;
    }
    if (entry.press?.target) {
      let hired;
      try {
        hired = await hireQueuedPress(location, employer, entry);
      } catch (error) {
        console.error(`${MODULE_ID} | queued group hire`, error);
        hired = { error: "stopped" };
      }
      if (!hired.error || hired.error === "resolved") settled.add(entry.id);
      else if (hired.error === "no-lib-groups") console.warn(`${MODULE_ID} | queued group hire failed (${hired.error}) — keeping in queue`, entry);
      else {
        drop(entry);
        void postToJudges({
          content: game.i18n.format("ACKS-HENCHMEN.group.queuedRefused", { employer: employer.name, reason: reasonText(hired.error) }),
          speaker: ChatMessage.getSpeaker({ actor: employer }),
        });
      }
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
    const update = { "system.market.pendingHires": queue.filter((p) => !settled.has(p.id)) };
    if (released.size) {
      update["system.market.candidates"] = (location.system.candidates ?? []).map((c) => {
        const row = c.toObject?.() ?? foundry.utils.deepClone(c);
        return released.has(row.id) && row.status === "reserved" ? { ...row, status: "available" } : row;
      });
    }
    return location.update(update);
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
      const log = appendMarketLog((location.system.market?.marketLog ?? []).map((l) => l.toObject?.() ?? l), reserved);
      await location.update({ "system.market.pendingHires": queue, "system.market.marketLog": log });
    });
    if (candidateId) await updateCandidate(location, candidateId, { status: "reserved" });
    void ChatMessage.create({
      content: noticeCard("reserved", `<p>${game.i18n.format("ACKS-HENCHMEN.hire.queuedChat", { employer: employer.name })}</p>`),
      speaker: ChatMessage.getSpeaker({ actor: employer }),
    });
  } else if (hired.error) {
    notifyGuidance("error", game.i18n.localize(`ACKS-HENCHMEN.hire.error.${hired.error}`));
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
    void ChatMessage.create({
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
      void ChatMessage.create({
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
      Hooks.callAll(HOOKS.SLANDER_CHANGED, { location, subject: slanderSubject(employer) });
      break;
    }
  }
}
