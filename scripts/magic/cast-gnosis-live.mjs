/* global game, ui, ChatMessage, fromUuidSync */
/**
 * The live registration of the `gnosis` cast procedure: the pure core
 * (`cast-gnosis.mjs`) given the world's dice, tables, documents and language,
 * its sections and band worded for the seat (`cast-gnosis-words.mjs`), and
 * registered under the tradition kind the cast seam looks for. Also the press
 * the card draws on a "wounds due" row: it opens the system's own Mortal Wounds
 * window for the caster and writes nothing, so it is the caster's owner's alone
 * (Foundry's ownership, no role).
 */
import { registerCastProcedure } from "./cast-procedure.mjs";
import { registerCastCardHooks, postCastCard, cardOf, CARD_ACTIONS } from "./cast-card.mjs";
import { castAbilitiesOf } from "./cast-ability-use.mjs";
import { makeGnosisProcedure, GNOSIS_KIND } from "./cast-gnosis.mjs";
import { wordGnosis, wordCard } from "./cast-gnosis-words.mjs";
import { PREFIX } from "./gnosis-parts.mjs";
import { readCeremonyTables } from "./ceremony-tables.mjs";
import { readActorState, recordStigma, markItemDamage, recordCorruption, unrecordCast, unmarkItemDamage } from "./ceremony-state.mjs";
import { abilitiesNamed } from "../lib/capabilities.mjs";
import { openCoreWindow } from "../lib/core-windows.mjs";
import { explodedD20, rollThrow } from "../lib/throws.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { magicSets, refuseUnloaded, REFUSED_PERFORM } from "./rules.mjs";

/** The ability that lets an invoker perform an extemporaneous invocation. */
const IMPROVISES = "Extemporaneous Invocations";

/** A full lang key, formatted. */
const loc = (key, data = {}) => game.i18n.format(key, data);

/**
 * A Mortal Wounds press: opens the system's window for the card's caster where
 * this seat owns it, else says so. Writes nothing.
 *
 * @param {object} message  the cast card's chat message
 * @param {{resolve?: Function, open?: Function, warn?: Function, say?: Function}} [live]  the world's reads, replaceable
 * @returns {Promise<boolean>} whether the window was asked for
 */
export async function pressMortalWounds(message, { resolve = (uuid) => fromUuidSync(uuid), open = openCoreWindow, warn = (text) => notifyGuidance("warn", text), say = (key) => game.i18n.localize(key) } = {}) {
  const actor = resolve(cardOf(message)?.casterUuid) ?? null;
  if (!actor || actor.isOwner !== true) {
    warn(say(`${PREFIX}.notice.mortalWoundsNotOwner`));
    return false;
  }
  open("mortalWounds", actor);
  return true;
}

/**
 * Register the `gnosis` procedure and the Mortal Wounds press. Once, at `init`;
 * a second call replaces the first.
 *
 * @param {{capAt?: Function|null, classFor?: Function|null}} [from]  the classes feature's `traditionCapAt` and `classForActor`
 * @returns {() => void} removes the procedure
 */
export function registerGnosis({ capAt = null, classFor = null } = {}) {
  const made = makeGnosisProcedure({
    rollDie: async (formula, { throw: asThrow = false } = {}) => {
      // The invoker's typed modifier is a part `resolveCeremony` adds to this die (`situational`).
      const { roll, natural, total } = await rollThrow({ formula: asThrow ? explodedD20(formula) : formula, asked: null });
      return { total, natural, roll };
    },
    readTables: (setKey) => readCeremonyTables(setKey),
    readActorState,
    recordStigma,
    markItemDamage,
    recordCorruption,
    unrecordCast,
    unmarkItemDamage,
    capAt,
    classFor,
    abilityParts: (/** @type {{actor: object, spell: object}} */ ctx) => castAbilitiesOf(ctx.actor, ctx.spell).ceremony,
    improvises: (/** @type {import("../lib/capabilities.mjs").AbilityHolder} */ actor) => abilitiesNamed(actor, IMPROVISES).length > 0,
    resolve: (uuid) => fromUuidSync(uuid) ?? null,
    loc,
    // The loss can run on a seat that is not the caster's: the card is spoken for the caster, and its sections are put in words here.
    postCastCard: (card, options = {}) => postCastCard(wordCard(card, loc), { ...options, speaker: ChatMessage.getSpeaker({ actor: fromUuidSync(card.casterUuid) }) }),
    now: () => game.time.worldTime,
  });
  // The throw and the lost cast load the gnosis tables at their entry; the dialog's own reads (`band`, `verdicts`, `buckets`, `castingTime`) are synchronous, so the cast awaits `ready` first.
  const raw = {
    ...made,
    ready: () => magicSets.gnosis.load(),
    perform: magicSets.gnosis.command(made.perform, { refuse: refuseUnloaded(REFUSED_PERFORM) }),
    lost: magicSets.gnosis.command(made.lost, { refuse: refuseUnloaded(undefined) }),
  };
  registerCastCardHooks({ [CARD_ACTIONS.mortalWounds]: (message) => pressMortalWounds(message) });
  return registerCastProcedure(GNOSIS_KIND, wordGnosis(raw, { loc }));
}
