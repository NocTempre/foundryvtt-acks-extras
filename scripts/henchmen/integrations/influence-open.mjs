// @ts-check
/**
 * Opens the influence roll for a hiring offer.
 */
import { MODULE_ID, EFFECT_DOMAINS } from "../constants.mjs";
import { subjectsOf } from "../../lib/subject-logic.mjs";
import { offeredRows, unvaluedNoteRows } from "../effects.mjs";

/**
 * The influence surface (`open()`). The influence feature is part of this
 * module and publishes it at `init`, so every call made after init finds it.
 */
export function influenceApi() {
  return /** @type {*} */ (globalThis.acksExtras).influence;
}

/**
 * Open the Reaction to Hiring Offer as an influence-hosted page. The page
 * reads the influence reaction key and the abilities' reaction values itself;
 * the employer's hiring-key Active Effects are offered beside them.
 * @param {*} o - { employer, targetActor, targetName, targetImg,
 *   signingBonusOptions, signingTiers, previousRefusals, slanderCount,
 *   context } — context is echoed back on the completion hook.
 */
export function openHiringViaInfluence(o) {
  return influenceApi().open(o.employer, {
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
 * The subject set a place's slander is read against for one actor: the actor
 * itself as the one character, and the party they march in (read through the
 * `acksExtras.factions` api, blank in a world without it). Another member of
 * the party is not in the set, so a refusal made to one recruiter does not
 * count against a second.
 * @param {Actor|null} actor
 */
export function slanderSubjectsOf(actor) {
  const partyUuid = /** @type {*} */ (globalThis.acksExtras)?.factions?.subjectsOfActor?.(actor)?.partyUuid ?? "";
  return subjectsOf({ partyUuid, memberUuids: actor?.uuid ? [actor.uuid] : [] });
}
