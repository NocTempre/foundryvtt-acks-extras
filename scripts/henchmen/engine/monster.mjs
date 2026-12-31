/* global game, ui, Hooks, ChatMessage */
/**
 * Monstrous henchmen (MM 351). Core `addHenchman` accepts only `character`
 * actors, so a monster hireling is held by its `retainer.managerid` alone
 * (`lib/actor-read.mjs` `monstersOf`) and is merged into the roster by
 * RosterApp / checkHenchmanLimit. Monsters carry the shared `retainer` schema,
 * so wage, loyalty and manager fields apply.
 */
import { MODULE_ID, HOOKS, FLAG_RECORD } from "../constants.mjs";
import HenchmanRecord from "../data/henchman-record.mjs";
import { henchmanWage } from "../rules/wages.mjs";
import { startingLoyalty, effectiveLoyalty, hireStart } from "../rules/loyalty.mjs";
import { collectStringFlags, sumEffectModifiers, toDialogModifiers, collectEffectModifiers, unvaluedDialogModifiers } from "../effects.mjs";
import { hiringOffer } from "../rules/hiring-offer.mjs";
import { irrefusableStart } from "../rules/irrefusable.mjs";
import { elanFigure, originText } from "./events.mjs";
import * as adapter from "../acks-adapter.mjs";
import { settleHirelingWage } from "../wage-figure.mjs";
import { noticeCard } from "../../lib/roll-card.mjs";
import { creatureKinds } from "../../lib/actor-read.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { openThrowDialog } from "../apps/throw-dialog.mjs";
import { ownActorOf } from "./monster-own-actor.mjs";
import { checkHenchmanLimit, limitReachedMessage } from "./hire-limits.mjs";
import { now } from "../time.mjs";
import { henchmenSets, refuseAnswer, refuseSay } from "../rules.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

/**
 * MM 351 validation: HD must be LESS than employer level; an animal asks for an
 * unlocked recruit kind (Beast Friendship / Friends of Birds and Beasts).
 * @returns {{ok: boolean, warnings: string[], errors: string[]}}
 */
export function validateMonsterRecruit(monster, employer) {
  const errors = [];
  const warnings = [];
  const hd = adapter.getWageLevel(monster);
  const level = adapter.getLevel(employer);
  if (hd >= level) {
    errors.push(game.i18n.format("ACKS-HENCHMEN.monster.hdCap", { hd, level }));
  }
  const kinds = collectStringFlags(employer, "recruitKinds");
  // The Judge may have another reason to allow it, so this only warns.
  if (creatureKinds(monster).has("animal") && !kinds.has("animal")) {
    warnings.push(game.i18n.localize("ACKS-HENCHMEN.monster.animalGate"));
  }
  const limit = checkHenchmanLimit(employer);
  if (!limit.ok) warnings.push(limitReachedMessage(employer, limit));
  return { ok: errors.length === 0, warnings, errors };
}

/**
 * Open the recruitment throw for a monster: the standard Reaction to Hiring
 * Offer (this feature's own throw dialog) when found peacefully/in a market,
 * or the influence-hosted Irrefusable Offer page when the monster was
 * defeated and captured (MM 351).
 */
export const recruitMonster = henchmenSets.pay.command(async (monster, employer, { captured = false } = {}) => {
  // The limit warning, the wage in the dialog's note and the roll's start read the wage tables.
  const check = validateMonsterRecruit(monster, employer);
  for (const w of check.warnings) notifyGuidance("warn", w);
  if (!check.ok) {
    for (const e of check.errors) notifyGuidance("error", e);
    return;
  }

  // The captured-monster offer is an influence-hosted page; its completion
  // hires through `applyIrrefusableResult`.
  if (captured) {
    globalThis.acksExtras.henchmen.integrations.influence.openIrrefusableViaInfluence({
      employer,
      monster,
      context: { actorUuid: monster.uuid, employerUuid: employer.uuid },
    });
    return;
  }

  // The peaceful offer needs the imported hiring table; with none, the throw does not open.
  const printed = hiringOffer();
  if (!printed.outcomes) return;
  const dynamicModifiers = [...toDialogModifiers(collectEffectModifiers(employer, "hiring")), ...unvaluedDialogModifiers(employer, "hiring")];
  openThrowDialog("reactionToHiring", {
    outcomes: printed.outcomes,
    stepValues: { previousRefusals: printed.refusalPenalty, slander: printed.slanderPenalty },
    title: `${monster.name} — ${employer.name}`,
    actor: employer,
    derived: {
      chaMod: adapter.getChaMod(employer),
      previousRefusals: 0,
      slanderCount: 0,
    },
    dynamicModifiers,
    infoText: game.i18n.format("ACKS-HENCHMEN.monster.info", {
      name: monster.name,
      hd: adapter.getWageLevel(monster),
      wage: henchmanWage(adapter.getWageLevel(monster)),
    }),
    onResolve: async (/** @type {{outcome?: string}} */ result) => {
      const outcome = result.outcome;
      Hooks.callAll(HOOKS.HIRING_OUTCOME, { monster, employer, result });
      if (outcome === "accept" || outcome === "acceptElan") {
        await hireMonster(monster, employer, { elan: outcome === "acceptElan" });
      }
    },
  });
}, { refuse: refuseSay });

/**
 * Hire a captured monster on its Irrefusable Offer result (MM 351), at the
 * imported start `irrefusableStart` gives it; a feigned acceptance is still
 * hired, and the GM is told. Nothing is hired for a roll that named no
 * result, or a result whose start is not imported.
 * @returns {Promise<{actor: Actor}|null>}
 */
export const applyIrrefusableOutcome = henchmenSets.pay.command(async (monster, employer, outcome) => {
  const start = irrefusableStart(outcome);
  if (!start) return null;
  if (start.figure === null) return null;
  return hireMonster(monster, employer, { irrefusableOutcome: outcome, irrefusable: start.figure, startOrigin: originText(start) });
}, { refuse: refuseSay });

/**
 * Wire an existing monster actor into the employer's service: retainer
 * fields on the monster (its `managerid` names the employer), HenchmanRecord
 * with HD-based wage (MM 351: substitute HD for level). A creature of an
 * unlinked token is hired as an actor of its own (`ownActorOf`).
 */
export const hireMonster = henchmenSets.pay.command(async (creature, employer, opts = {}) => {
  const monster = await ownActorOf(creature, employer);
  const hd = adapter.getWageLevel(monster);
  const wage = henchmanWage(hd);
  // An Irrefusable Offer start is the whole start: no élan figure rides on it.
  // Any other hire begins where the loyalty page puts it, or at none.
  const loyaltyStart = startingLoyalty({
    base: opts.baseLoyalty ?? hireStart().figure,
    elan: opts.irrefusable == null ? elanFigure(monster.name, opts.elan) : 0,
    irrefusable: opts.irrefusable ?? null,
    bounds: adapter.loyaltyBounds(monster.type),
  });

  // Visibility: the hiring player(s) become owners of the monster hireling.
  const { employerOwnership } = await import("./hire-limits.mjs");
  await monster.update({ ownership: { ...monster.ownership, ...employerOwnership(employer) } });

  // The employer it served before, told of the move once the hire is made.
  const formerEmployer = adapter.getManager(monster);
  // Core's field is emptied here and written with the effective score once
  // the record holds the start (see `hireSpecialInTurn`).
  await adapter.setRetainer(monster, {
    enabled: true,
    loyalty: null,
    wage: String(wage),
    managerid: employer.id,
    category: "henchman",
    quantity: 1,
  });
  await settleHirelingWage(monster);

  const record = new HenchmanRecord({
    origin: "adventure",
    hiredTime: now(),
    terms: { wageBasis: "hd", lastPaidTime: now() },
    loyalty: { start: loyaltyStart, permanents: [] },
    counters: { calamities: 0, levelsGainedInService: 0, startLevel: Math.floor(hd) },
    special: { irrefusableResult: opts.irrefusableOutcome ?? "" },
  });
  await monster.setFlag(MODULE_ID, FLAG_RECORD, record.toObject());
  const previous = formerEmployer && formerEmployer.id !== employer.id ? [formerEmployer] : [];
  await HenchmanRecord.logEvent(monster, {
    type: "hired",
    note: [game.i18n.format("ACKS-HENCHMEN.monster.hiredNote", { employer: employer.name, hd }), opts.startOrigin].filter(Boolean).join(" · "),
    outcome: opts.irrefusableOutcome ?? "",
  });

  // Effective loyalty incl. employer CHA/effects onto the core field.
  await adapter.setLoyalty(
    monster,
    effectiveLoyalty(
      record.toObject(),
      {
        chaLoyalty: adapter.getChaMod(employer),
        baseLoyaltyBonus: sumEffectModifiers(employer, "baseLoyalty"),
      },
      adapter.loyaltyBounds(monster.type),
    ),
  );

  if (opts.irrefusableOutcome === "betrayal" || opts.irrefusableOutcome === "escape") {
    // GM-only truth: the acceptance is feigned; blind from a Player's seat, which the roll can be made on.
    void postToJudges({
      content: noticeCard("feigned", `<p>${game.i18n.format(`ACKS-HENCHMEN.monster.feigned.${opts.irrefusableOutcome}`, { name: monster.name })}</p>`),
      blind: !game.user.isGM,
    });
  }
  void ChatMessage.create({
    content: noticeCard("hired", `<p>${game.i18n.format("ACKS-HENCHMEN.hire.hiredChat", { name: monster.name, employer: employer.name, wage })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  Hooks.callAll(HOOKS.HIRED, { employer, actor: monster, location: null, record: record.toObject(), candidate: null });
  Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
  for (const former of previous) Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer: former });
  return { actor: monster };
}, { refuse: refuseAnswer });
