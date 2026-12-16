/* global foundry, game, ui, ChatMessage */
/**
 * THE ONLY file that reads or writes the acks system's actor schema
 * Everything degrades gracefully: a missing
 * field returns 0/null rather than throwing, so a system update breaks only
 * this file.
 *
 * Sanctioned writes: coin items (spendGold/grantGold), `system.retainer.*`
 * fields, a character henchman's `system.details.xp.share` at hire, and roster changes through the system's own addHenchman/delHenchman.
 */
import { MODULE_ID, FLAG_RETAIN_BONUS, LOYALTY_WRITE_OPTION } from "./constants.mjs";
import { sumEffectModifiers } from "./effects.mjs";
import { henchmanLimitBase, shareToField, importedShare } from "./rules/wages.mjs";
import { clampScore, loyaltyBounds, moraleBounds } from "../lib/score-bounds.mjs";
// Generic actor reads (ability mod, class level, HD parse) live once in the
// lib subsystem — the influence feature reads the same schema. Henchman-specific
// reads (retainer, henchmenList, gold) stay here.
import { abilityMod, classLevel, hitDiceOrLevel, inService } from "../lib/actor-read.mjs";
// A bare `export … from` re-export creates no local binding — spendGold's
// receipt whisper needs the import itself.
import { gmIds } from "../lib/util.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { acksExtras } from "../namespace.mjs";
import { henchmenSets, refuseFalse } from "./rules.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/* ------------------------------ reads ------------------------------ */

/** The actor's Charisma modifier. */
export const getChaMod =(actor) => abilityMod(actor, "cha");

/** The Charisma score's modifier, or null where the actor has no Charisma score (a monster). */
function chaScoreMod(actor) {
  const mod = actor?.system?.scores?.cha?.mod;
  return typeof mod === "number" && Number.isFinite(mod) ? mod : null;
}

/**
 * The henchman allowance before powers: the imported base plus the actor's
 * Charisma modifier. Null where the actor has no Charisma score (a monster)
 * or the world has not imported the base; nothing stands in for either.
 */
export function getRetainBase(actor) {
  const mod = chaScoreMod(actor);
  if (mod === null) return null;
  const base = henchmanLimitBase();
  return base === null ? null : base + mod;
}

/**
 * Why `getRetainBase` is null for `actor`: "charisma" where it has no
 * Charisma score, "import" where the world has not imported the base, null
 * where it holds a figure. The actor's own gap is named first, since an
 * import never closes it.
 */
export function retainGap(actor) {
  if (chaScoreMod(actor) === null) return "charisma";
  return henchmanLimitBase() === null ? "import" : null;
}

/**
 * The most henchmen `actor` may lead: `getRetainBase` + the typed
 * `retainBonus` effects + the manual flag. Null where the base is, and an
 * unknown limit is never enforced.
 */
export function getRetainMax(actor) {
  const base = getRetainBase(actor);
  if (base === null) return null;
  const manual = Number(actor?.getFlag?.(MODULE_ID, FLAG_RETAIN_BONUS) ?? 0);
  return base + sumEffectModifiers(actor, "retainBonus") + (Number.isFinite(manual) ? manual : 0);
}

/** The actor's class level, as the lib subsystem reads it. */
export const getLevel = classLevel;

/** The actor's morale score, 0 where none is stored. */
export function getMorale(actor) {
  return Number(actor?.system?.details?.morale ?? 0);
}

/** The score ranges are `lib/score-bounds.mjs`'s; the adapter re-exports them for its callers. */
export { loyaltyBounds, moraleBounds };

/**
 * The actor's core retainer block, each field coerced to its type with a
 * default for a missing one. `loyalty` is null where the sheet's field holds no
 * number: the field is empty, and nothing stands in for a score.
 */
export function getRetainer(actor) {
  const r = actor?.system?.retainer ?? {};
  return {
    enabled: !!r.enabled,
    loyalty: typeof r.loyalty === "number" && Number.isFinite(r.loyalty) ? r.loyalty : null,
    wage: Number(r.wage ?? 0) || 0, // core stores wage as a String
    managerid: r.managerid ?? "",
    category: r.category ?? "henchman",
    quantity: Number(r.quantity ?? 1),
  };
}

/**
 * True where the actor is in an employer's service, as lib's `inService`
 * reads it. Core's `delHenchman` clears `managerid` and leaves `enabled` on,
 * so a dismissed character keeps the retainer mark yet has no employer: it is
 * no hireling, is neither paid nor counted, and is free to take on or be taken
 * on. The mark alone is never read as service.
 */
export const isInService = inService;

/** The world actor named by the retainer's `managerid`, or null where none is set. */
export function getManager(actor) {
  const id = actor?.system?.retainer?.managerid;
  return id ? game.actors.get(id) : null;
}

/** "Level" for wage purposes: class level for characters, Hit Dice for monsters (MM 351 — substitute Hit Dice for level). */
export const getWageLevel = hitDiceOrLevel;

/* ------------------------------ coins ------------------------------ */

/**
 * What the actor can pay with, in gp — the lib's one reading of the coin a
 * payment may draw on (`spendableGp`), every store inside `within`.
 */
export const getGold = (actor, { within = null } = {}) => acksExtras.lib.money.spendableGp(actor, { within });

/**
 * Spend gp from an actor's coin. With `to` (an actor or a location) the coins
 * move there through the lib's location-gated transfer; without one the payee
 * is off-stage and the coin leaves the world through the lib's sink. Both
 * plan the spend the same way. Returns false (and warns) when funds are
 * insufficient or the transfer is refused.
 * @param {Actor} actor
 * @param {number} gp
 * @param {string} reason - for the chat receipt and any refusal warning
 * @param {object} [opts]
 * @param {boolean} [opts.chat=true] - post a receipt to chat
 * @param {Actor}  [opts.to]   - the payee (actor or location); coin lands there
 * @param {Actor}  [opts.at]   - the place whose exchange terms govern change
 * @param {boolean} [opts.gate=true] - apply the reach gate
 * @param {"all"|"hand"|Actor|Scene|null} [opts.within] - how far the payment
 *   reaches into coin kept away from the actor (the lib's `transferCoin`)
 * @param {boolean} [opts.judge=false] - the Judge declares the payment (the
 *   lib's `judgeDeclares`): a reach refusal does not stop it
 */
export async function spendGold(actor, gp, reason, { chat = true, to = null, at = null, gate = true, within = null, judge = false } = {}) {
  const money = acksExtras.lib.money;
  if (to) {
    const r = await money.transferCoin({ from: actor, to, at, gp, reason, gate, within, judge });
    if (!r.ok) return false;
  } else {
    // The sink reports a short purse and leaves the telling to its caller.
    const r = await money.sinkCoin(actor, gp, { within });
    if (!r.ok) {
      notifyGuidance("warn",
        game.i18n.format("ACKS-HENCHMEN.gold.insufficient", { name: actor.name, gp: gpText(gp), reason })
      );
      return false;
    }
  }
  if (chat) {
    void postToJudges({
      content: game.i18n.format("ACKS-HENCHMEN.gold.spent", { name: actor.name, gp: gpText(gp), reason }),
      speaker: ChatMessage.getSpeaker({ actor }),
    });
  }
  return true;
}

/**
 * Credit gp to an actor's coin. With `from` (a market's till, an employer) it
 * is a transfer out of that payer's coin; without one it is the Judge's mint,
 * in standard denominations, each landing as the actor's own coin of that rate
 * (the lib's `mintCoin`). Either way it lands where the actor keeps arriving
 * coin, as far as `within` reaches. `judge` is `spendGold`'s.
 * @returns {Promise<number>} the gp credited — 0 when a transfer was refused
 */
export async function grantGold(actor, gp, { from = null, at = null, allowMint = false, gate = true, within = null, judge = false } = {}) {
  if (!(Math.round(gp * 100) > 0)) return 0;
  const money = acksExtras.lib.money;
  if (from) {
    const r = await money.transferCoin({ from, to: actor, gp, at, allowMint, gate, within, judge });
    return r.ok ? gp : 0;
  }
  await money.mintCoin(actor, gp, { within });
  return gp;
}

/* ------------------------------ writes ------------------------------ */

/** Set retainer fields on a hireling actor (sanctioned core write). */
export async function setRetainer(actor, fields) {
  const update = {};
  for (const [k, v] of Object.entries(fields)) update[`system.retainer.${k}`] = v;
  return actor.update(update);
}

/**
 * The experience share a hired character henchman starts with, as the
 * system's `details.xp.share` field stores it: the imported share, or null
 * where none is imported, and then the field is left as the system has it.
 */
export function hiredXpShare() {
  const imported = importedShare("xp");
  return imported == null ? null : shareToField(imported);
}

/**
 * Write the imported experience share onto a character henchman's own
 * `details.xp.share`. A field that already differs from the schema's initial
 * stays: a figure someone set outranks the import.
 * @returns {Promise<boolean>} whether a figure was written
 */
export async function setHiredXpShare(actor) {
  if (actor?.type !== "character") return false;
  return writeXpShare(actor);
}

/** `setHiredXpShare`'s write, entered once the actor is a character: the imported share loads here, and nothing is written where it did not. */
const writeXpShare = henchmenSets.wages.command(async function writeXpShare(actor) {
  const share = hiredXpShare();
  if (share == null) return false;
  const field = actor.system?.schema?.getField?.("details.xp.share");
  const initial = typeof field?.initial === "function" ? field.initial() : field?.initial;
  const stored = foundry.utils.getProperty(actor._source ?? actor, "system.details.xp.share");
  if (Number.isFinite(Number(initial)) && Number.isFinite(Number(stored)) && Number(stored) !== Number(initial)) return false;
  await actor.update({ "system.details.xp.share": share });
  return true;
}, { refuse: refuseFalse });

/**
 * Write the effective loyalty score so core's own loyalty button agrees, held
 * to the range the actor's type allows. A score that is not a number writes
 * null, core's own empty field: a figure left there would stand in for it.
 * The write carries `LOYALTY_WRITE_OPTION`, which the actor-update watcher
 * reads to leave it alone.
 */
export async function setLoyalty(actor, loyalty) {
  const score = typeof loyalty === "number" && Number.isFinite(loyalty) ? clampScore(loyalty, loyaltyBounds(actor.type)) : null;
  return actor.update({ "system.retainer.loyalty": score }, { [LOYALTY_WRITE_OPTION]: true });
}

/** Roster changes go through the system's own methods (character hirelings). */
export async function addHenchman(employer, hirelingId) {
  if (typeof employer?.addHenchman === "function") return employer.addHenchman(hirelingId);
  throw new Error(`${MODULE_ID}: employer.addHenchman missing — incompatible acks version?`);
}

/** Removes a hireling from the employer's roster through the system's own `delHenchman`; throws where the system lacks it. */
export async function delHenchman(employer, hirelingId) {
  if (typeof employer?.delHenchman === "function") return employer.delHenchman(hirelingId);
  throw new Error(`${MODULE_ID}: employer.delHenchman missing — incompatible acks version?`);
}

/* ------------------------------ misc ------------------------------ */

export { gmIds };
