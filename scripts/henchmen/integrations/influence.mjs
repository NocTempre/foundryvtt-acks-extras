/* global game, ui, Hooks, foundry */
/**
 * Influence-feature integration.
 *
 * The HIRING and LOYALTY rolls render inside the influence app as
 * external-mode pages (consistent UI, auto-derived subject/target features,
 * effect-granted modifiers, the three core tones hidden), plus OBEDIENCE and
 * the IRREFUSABLE OFFER. This feature supplies ctx (signing-bonus options,
 * refusal/slander counts, effective loyalty and morale) and applies the
 * consequences when the roll-complete hook fires with our context. If an
 * influence-hosted page fails to open, everything falls back to this
 * feature's own ThrowDialog.
 *
 * Also consumed: the influence feature's `reaction` Active Effects feed
 * hiring throws (scripts/effects.mjs); influence rolls AGAINST managed
 * hirelings are logged into their HenchmanRecord.
 */
import { MODULE_ID, EFFECT_DOMAINS, LOCATION_TYPE } from "../constants.mjs";
import { HOOKS } from "../../influence/constants.mjs";
import { isPrimaryGM } from "../../lib/util.mjs";
import { subjectsOf } from "../../lib/subject-logic.mjs";
import HenchmanRecord from "../data/henchman-record.mjs";
import * as adapter from "../acks-adapter.mjs";
import { offeredRows, unvaluedNoteRows } from "../effects.mjs";
import { hiringOffer } from "../rules/hiring-offer.mjs";

/**
 * The influence surface (`apiVersion`, `open()`), or null where it is absent.
 * `module.api` is the whole acksExtras namespace; the influence surface hangs
 * off its feature key.
 */
export function influenceApi() {
  return globalThis.acksExtras?.influence ?? null;
}

/** True when influence can host the hiring/loyalty pages (apiVersion 3+). */
export function hostsModes() {
  return (influenceApi()?.apiVersion ?? 0) >= 3;
}

/**
 * True when influence also hosts the morale-family pages — Hireling Obedience
 * and the Irrefusable Offer (apiVersion 6+).
 */
export function hostsMoraleModes() {
  return (influenceApi()?.apiVersion ?? 0) >= 6;
}

/**
 * Open the secret Hireling Obedience throw (RR 167) as an influence-hosted
 * page. The morale score comes from this module's record (base + permanents),
 * which the sheet alone does not know. The employer's obedience and
 * henchman-morale powers ride in as offered rows: the page reads the
 * hireling's own morale effects, and no change key of its own carries these.
 */
export function openObedienceViaInfluence(o) {
  const api = influenceApi();
  if (!api) return null;
  const employer = o.employer ?? null;
  return api.open(employer, {
    mode: "obedience",
    targetActor: o.hireling ?? null,
    ctx: {
      effectiveMorale: o.effectiveMorale ?? 0,
      targetName: o.hireling?.name ?? "",
      targetImg: o.hireling?.img ?? "",
      offeredModifiers: [
        ...offeredRows(employer, EFFECT_DOMAINS.OBEDIENCE_ROLL),
        ...offeredRows(employer, EFFECT_DOMAINS.HENCHMAN_MORALE),
      ],
    },
    modifiers: unvaluedNoteRows(employer, EFFECT_DOMAINS.HENCHMAN_MORALE),
    context: { module: MODULE_ID, ...o.context },
  });
}

/**
 * Open the Combat Morale page (RR 307) for a creature or a hired unit. The
 * page reads the subject's own morale, a group's from its command.
 */
export function openMoraleViaInfluence(subject) {
  const api = influenceApi();
  if (!api || !subject) return null;
  return api.open(null, { mode: "morale", targetActor: subject });
}

/** Open the Irrefusable Offer (MM 351) for a captured monster. */
export function openIrrefusableViaInfluence(o) {
  const api = influenceApi();
  if (!api) return null;
  return api.open(o.employer ?? null, {
    mode: "irrefusableOffer",
    targetActor: o.monster ?? null,
    ctx: {
      targetName: o.monster?.name ?? "",
      targetImg: o.monster?.img ?? "",
    },
    context: { module: MODULE_ID, ...o.context },
  });
}

/**
 * Open the Reaction to Hiring Offer as an influence-hosted page. The page
 * reads the influence reaction key and the abilities' reaction values itself;
 * the employer's hiring-key Active Effects are offered beside them.
 * @param {object} o - { employer, targetActor, targetName, targetImg,
 *   signingBonusOptions, signingTiers, previousRefusals, slanderCount,
 *   context } — context is echoed back on the completion hook.
 */
export function openHiringViaInfluence(o) {
  const api = influenceApi();
  if (!api) return null;
  return api.open(o.employer, {
    mode: "hiring",
    targetActor: o.targetActor ?? null,
    ctx: {
      signingBonusOptions: o.signingBonusOptions ?? [],
      previousRefusals: o.previousRefusals ?? 0,
      slanderCount: o.slanderCount ?? 0,
      targetName: o.targetName ?? "",
      targetImg: o.targetImg ?? "",
      offeredModifiers: offeredRows(o.employer, EFFECT_DOMAINS.HIRING, { sources: ["effect"] }),
    },
    modifiers: unvaluedNoteRows(o.employer, EFFECT_DOMAINS.HIRING),
    context: { module: MODULE_ID, ...o.context },
  });
}

/**
 * Open the secret Hireling Loyalty roll as an influence-hosted page, the
 * employer's loyalty-roll Active Effects offered beside the page's own.
 */
export function openLoyaltyViaInfluence(o) {
  const api = influenceApi();
  if (!api) return null;
  return api.open(o.employer ?? null, {
    mode: "loyalty",
    targetActor: o.hireling ?? null,
    ctx: {
      effectiveLoyalty: o.effectiveLoyalty,
      apparentLevelDiff: o.apparentLevelDiff ?? 0,
      targetName: o.hireling?.name ?? "",
      targetImg: o.hireling?.img ?? "",
      offeredModifiers: offeredRows(o.employer ?? null, EFFECT_DOMAINS.LOYALTY_ROLL),
    },
    context: { module: MODULE_ID, ...o.context },
  });
}

/** The signing-bonus tier chosen on an influence-hosted roll. */
export function signingTierFromParts(parts) {
  const entry = (parts ?? []).find((p) => /signing/i.test(p.label ?? "") || p.key === "signingBonus");
  return Number(entry?.value) || 0;
}

/**
 * Apply a finished Irrefusable Offer page (MM 351): hire the captured monster
 * the page named on the result the roll reached, at the start
 * `applyIrrefusableOutcome` reads from the import, exactly as the fallback
 * throw does. The page names its results in this feature's own vocabulary
 * (`IRREFUSABLE_OUTCOMES`). A roll that named no result (the column is not
 * imported) hires nothing.
 * @param {object} payload - the roll-complete payload
 * @param {object} context - the context `openIrrefusableViaInfluence` was given
 * @param {object} [seams] - `hire(monster, employer, outcome)`, the hiring call, replaceable by a test
 * @returns {Promise<object|null>} what the hire returned, or null where nothing was hired
 */
export async function applyIrrefusableResult(payload, context, { hire } = {}) {
  if (!payload.outcome) return null;
  const monster = context.actorUuid ? await fromUuid(context.actorUuid) : null;
  const employer = context.employerUuid ? await fromUuid(context.employerUuid) : null;
  if (!monster || !employer) return null;
  const apply = hire ?? (await import("../engine/monster.mjs")).applyIrrefusableOutcome;
  return apply(monster.actor ?? monster, employer.actor ?? employer, payload.outcome);
}

/** Recently applied roll resolutions (signature → ms) — see the dedupe below. */
const _seenResolutions = new Map();

/** Registers the `acksExtras.influenceRollComplete` hook that applies the consequences of a hosted hiring or loyalty roll. */
export function registerInfluenceIntegration() {
  Hooks.on("acksExtras.influenceRollComplete", async (payload) => {
    try {
      const context = payload?.context;
      // --- Our hosted pages: apply the consequences ---
      if (context?.module === MODULE_ID) {
        // One roll = one application; see docs/henchmen/DECISIONS.md,
        // "Exactly-once hiring under duplicate socket delivery".
        // A Hire as Group press names no one market row, so its own id keys the roll.
        const sig = [context.press?.id ?? context.candidateId ?? context.specialHireId ?? context.actorUuid ?? "", payload.mode, payload.natural, payload.total, payload.outcome].join(":");
        const nowMs = Date.now();
        for (const [k, t] of _seenResolutions) if (nowMs - t > 15000) _seenResolutions.delete(k);
        if (_seenResolutions.has(sig)) return;
        _seenResolutions.set(sig, nowMs);
        if (payload.mode === "hiring") {
          const signingTier = signingTierFromParts(payload.parts);
          const signingGp = signingTier > 0 ? (context.signingTiers?.[signingTier] ?? 0) : 0;
          // Local-first (docs/henchmen/DECISIONS.md, "Recruiting needs no GM
          // client online"). Dynamic import avoids the module cycle with the
          // recruit dialog.
          const { deliverHiringOutcome } = await import("../apps/recruit-dialog.mjs");
          await deliverHiringOutcome({
            locationUuid: context.locationUuid,
            candidateId: context.candidateId ?? null,
            specialHireId: context.specialHireId ?? null,
            employerUuid: context.employerUuid,
            result: { outcome: payload.outcome, natural: payload.natural, total: payload.total, parts: payload.parts },
            signingGp,
            signingBonus: signingTier,
            heads: context.heads ?? null,
            press: context.press ?? null,
            // one id per ROLL: every GM socket that receives this delivery
            // claims with the same id, so exactly one applies it
            resolutionId: foundry.utils.randomID(),
          });
        } else if (payload.mode === "loyalty") {
          // Loyalty pages open on the GM client; apply directly there.
          const { applyLoyaltyOutcome } = await import("../engine/events.mjs");
          const actor = context.actorUuid ? await fromUuid(context.actorUuid) : null;
          if (actor) {
            await applyLoyaltyOutcome(actor.actor ?? actor, {
              outcome: payload.outcome,
              total: payload.total,
              note: context.reason ?? "",
            });
          }
        } else if (payload.mode === "obedience") {
          const { applyObedienceOutcome } = await import("../engine/events.mjs");
          const actor = context.actorUuid ? await fromUuid(context.actorUuid) : null;
          if (actor) {
            await applyObedienceOutcome(actor.actor ?? actor, {
              outcome: payload.outcome,
              total: payload.total,
              note: context.reason ?? "",
            });
          }
        } else if (payload.mode === "irrefusableOffer") {
          await applyIrrefusableResult(payload, context);
        }
        return;
      }
      // --- Core-tone rolls against managed hirelings: log them ---
      const target = payload?.target;
      if (!target || !adapter.isInService(target)) return;
      if (!isPrimaryGM()) return;
      await HenchmanRecord.logEvent(target, {
        type: "adjustment",
        note: game.i18n.format("ACKS-HENCHMEN.influence.rollNote", {
          name: payload.actor?.name ?? "?",
          tone: payload.tone ?? payload.mode ?? "",
          band: payload.band ?? payload.outcome ?? "",
          attitude: payload.newAttitude ?? "",
        }),
        rollTotal: payload.total,
        outcome: payload.band ?? payload.outcome ?? "",
      });
    } catch (err) {
      console.warn(`${MODULE_ID} | acksExtras.influenceRollComplete handling failed`, err);
    }
  });
  Hooks.on(HOOKS.INFLUENCE_MODIFIERS, (context) => {
    try {
      pushSlanderNotes(context);
    } catch (err) {
      console.error(`${MODULE_ID} | slander notes failed`, err);
    }
  });
  console.log(`${MODULE_ID} | influence integration active (hostsModes: ${hostsModes()})`);
}

/**
 * The subject set a place's slander is read against for one actor: the actor
 * itself as the one character, and the party they march in (read through the
 * `acksExtras.factions` api, blank in a world without it). Another member of
 * the party is not in the set, so a refusal made to one recruiter does not
 * count against a second.
 * @param {Actor|null} actor
 */
export function slanderSubjectsOf(actor) {
  const partyUuid = globalThis.acksExtras?.factions?.subjectsOfActor?.(actor)?.partyUuid ?? "";
  return subjectsOf({ partyUuid, memberUuids: actor?.uuid ? [actor.uuid] : [] });
}

/**
 * The slander row the location holds against one roller (RR 162): the count
 * times the imported per-slander figure, or a blank row while that figure is
 * not imported. An entry names the roller or the party they march in. No row
 * when nothing is held against them.
 */
function slanderRowsFor(roller, location) {
  const slanderCount = location?.system?.slanderCountFor?.(slanderSubjectsOf(roller)) ?? 0;
  if (slanderCount <= 0) return [];
  const perSlander = hiringOffer().slanderPenalty;
  const label = game.i18n.format("ACKS-HENCHMEN.influence.slanderLabel", { name: location.name, count: slanderCount });
  if (perSlander === null) return [{ label, value: 0, blank: true, tip: game.i18n.localize("ACKS-HENCHMEN.influence.slanderPage") }];
  const per = new Intl.NumberFormat(game.i18n.lang, { signDisplay: "always" }).format(perSlander);
  return [{ label, value: slanderCount * perSlander, tip: game.i18n.format("ACKS-HENCHMEN.influence.slanderTip", { count: slanderCount, per }) }];
}

/**
 * A zero row, which the roller drops, that marks a roll opened for one place:
 * that roll carries its own place's slander row and takes no other place's note.
 */
const heldPlaceMark = (location) => ({ label: "", value: 0, heldPlace: location.uuid });

/**
 * On a Judge's seat, a roll opened with no place (the bare roll a character
 * sheet opens, RR 162's further reaction rolls in the town) gets one note per
 * place whose slander counts against its speaker, for the Judge to turn into a
 * modifier by hand. A Player's seat gets none, and a roll hosted for a hiring,
 * a loyalty or another page already holds its own.
 * @param {{actor: Actor|null, mode: string|null, modifiers: object[]}} context
 */
export function pushSlanderNotes({ actor, mode, modifiers }) {
  if (!game.user?.isGM || mode || !actor?.uuid || !Array.isArray(modifiers)) return;
  if (modifiers.some((m) => m?.heldPlace)) return;
  for (const location of game.actors.filter((a) => a.type === LOCATION_TYPE)) {
    const count = location.system.slanderCountFor?.(slanderSubjectsOf(actor)) ?? 0;
    if (count > 0) modifiers.push({ label: game.i18n.format("ACKS-HENCHMEN.influence.slanderAt", { name: location.name, count }), value: 0, note: true, tip: game.i18n.localize("ACKS-HENCHMEN.influence.slanderPage") });
  }
}

/**
 * Open the core influence roller for an employer with the location's slander
 * against whoever rolls injected (RR 162). The row is given as a function of
 * the roller, so dropping another actor onto the window swaps it for that
 * actor's own count.
 */
export function openInfluenceFor(employer, location = null, targetActor = null) {
  const api = influenceApi();
  if (!api) return null;
  return api.open(employer, { targetActor, modifiers: ({ actor }) => (location ? [heldPlaceMark(location), ...slanderRowsFor(actor, location)] : []) });
}
