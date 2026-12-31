/* global game */
/**
 * Dividing an adventure's experience among the people who earned it (RR ch. 6,
 * experience from adventuring; RR ch. 4 for henchmen's shares).
 *
 * The fallen still count: nothing here filters on a member being down. A
 * henchman's share is the system's `details.xp.share` where they are a
 * character (written from the import at hire, then the Judge's to change), and
 * the imported one where they are a monster (`henchmen/rules/wages.mjs`,
 * RR ch. 6); a monster with no import takes no computed share and the
 * division says why. Hired mercenaries and specialists are paid
 * in wages, and animals, wagons and anything summoned are not party members;
 * all take nothing. `shareFor` reads the same people for a treasure division
 * (`kind: "treasure"`).
 */
import { MODULE_ID } from "./constants.mjs";
import { getMemberActor, realMembers } from "./formation-model.mjs";
import { withXpBonus } from "../classes/xp-bonus.mjs";
import { beforeBonus, gainOf } from "./xp-limit.mjs";
import { earnsExperience, hirelingKind } from "../lib/actor-read.mjs";
import { markFallenXp } from "../lib/fallen-xp.mjs";
import { roundHalfEven } from "../lib/hp-logic.mjs";
import { creditExperience, keepsExperienceOnFlag } from "../lib/experience.mjs";
import { importedShare, resolveShare, SYSTEM_FULL_SHARE, xpShareOf } from "../henchmen/rules/wages.mjs";

export { hirelingKind, SYSTEM_FULL_SHARE };

/** The source a Deal XP credit is recorded under; the Service panel's tooltip names it. */
export const DEAL_SOURCE = "deal";

/** No key-attribute adjustment: the default for a division with no reader. */
const NO_BONUS = Object.freeze({ bonus: 0, source: null });

const LANG_PREFIX = "ACKS-FORMATION.xp";

/** @typedef {{actor: import("../lib/fallen-xp.mjs").Mortal & import("../lib/experience.mjs").ExperienceActor, name: string, share: number, reason: string, from?: string, base: number, bonus: number, bonusSource: string | null, worked: number, xp: number, held: boolean, typed: boolean, onRecord: boolean, credited?: unknown}} GainRow one sharer's row of a division */

/** The henchman record, if this actor is a hireling of any kind. */
const recordOf = (actor) => actor?.getFlag?.(MODULE_ID, "record") ?? null;

/**
 * Why a participant takes the share they take, so the dialog can show its
 * working.
 */
export const SHARE_REASON = Object.freeze({
  full: "full", // a player character
  henchman: "henchman", // the sheet's own share, or the imported one for a monster
  notImported: "notImported", // a monster henchman, with no share imported
  mercenary: "mercenary", // paid in wages
  notAPerson: "notAPerson", // a wagon, a mule, a summoned thing
  noShare: "noShare", // a share explicitly set to zero
  npc: "npc", // no player owns them and nobody hired them
});

/** The two things a party divides by shares: an adventure's experience and its found treasure (RR ch. 4). */
export const SHARE_KIND = Object.freeze({ xp: "xp", treasure: "treasure" });

/**
 * What one actor is owed, as a multiplier of one full share.
 *
 * `kind` `"xp"` (the default) is Deal XP's reading: a character, a henchman
 * included, scales by the system's `details.xp.share`, and a monster henchman
 * takes the imported one, with `share` 0 where none exists. `"treasure"` is
 * the division of found treasure: a player character takes one full share
 * whatever that system field says, and a henchman its record's
 * `terms.treasureShare` else the imported one, with `share` null (never a
 * number) where neither exists. Who is left out is the same for both kinds.
 *
 * @param {Actor} actor
 * @param {{kind?: "xp"|"treasure", unowned?: boolean}} [opts] `unowned` gives a character no player owns a player character's share
 * @returns {{share: number|null, reason: string, from?: "record"|"imported"|"sheet"}}
 */
export function shareFor(actor, { kind: shareKind = SHARE_KIND.xp, unowned = false } = {}) {
  const treasure = shareKind === SHARE_KIND.treasure;
  if (!actor) return { share: 0, reason: SHARE_REASON.notAPerson };

  // A vehicle or anything else that is not a person takes no share.
  if (actor.type !== "character" && actor.type !== "monster") {
    return { share: 0, reason: SHARE_REASON.notAPerson };
  }

  const kind = hirelingKind(actor);
  // Paid in coin: no experience, however long they marched.
  if (kind && kind !== "henchman") return { share: 0, reason: SHARE_REASON.mercenary };
  if (kind) {
    // Treasure: the record's own figure, else the imported one, else none.
    // Experience: the system's field for a character, the import for a monster.
    // A missing figure is tested before any `Number()`, which reads null as zero.
    const { value, from } = treasure
      ? resolveShare(recordOf(actor)?.terms?.treasureShare, importedShare(shareKind))
      : xpShareOf(actor);
    if (value == null) return { share: treasure ? null : 0, reason: SHARE_REASON.notImported };
    return value > 0
      ? { share: value, reason: SHARE_REASON.henchman, from }
      : { share: 0, reason: SHARE_REASON.noShare };
  }

  // A monster nobody hired is not a party member.
  if (actor.type !== "character") return { share: 0, reason: SHARE_REASON.notAPerson };

  // Experience is tracked for player characters and henchmen only.
  if (!unowned && !earnsExperience(actor)) return { share: 0, reason: SHARE_REASON.npc };

  if (treasure) return { share: 1, reason: SHARE_REASON.full };

  // A player's character takes a full share scaled by the system's
  // `details.xp.share`, read as a percentage.
  const own = Number(actor.system?.details?.xp?.share);
  const value = Number.isFinite(own) && own > 0 ? own / SYSTEM_FULL_SHARE : 1;
  return { share: value, reason: SHARE_REASON.full };
}

/**
 * Divide `total` among these actors.
 *
 * Pure arithmetic over the shares, with no writes, so the dialog can preview it.
 *
 * Each row carries its `base` share of the total and, after the key-attribute
 * adjustment `bonusOf` reports for that actor, the `xp` it actually gains:
 * held at `limitOf`'s figure, or the one a hand typed (`gainOf`).
 *
 * @param {Actor[]} actors
 * @param {number} total
 * @param {{bonusOf?: (actor: Actor) => {bonus: number, source: string|null}, limitOf?: (actor: Actor) => number|null, typedOf?: (actor: Actor) => number|null, unowned?: boolean}} [opts] `unowned` as `shareFor`
 * @returns {{rows: GainRow[], shares: number, perShare: number, awarded: number, excluded: object[]}}
 */
export function divideXp(actors = [], total = 0, { bonusOf = () => NO_BONUS, limitOf = () => null, typedOf = () => null, unowned = false } = {}) {
  const amount = Math.max(0, Number(total) || 0);
  const scored = actors.filter(Boolean).map((actor) => ({ actor, name: actor.name, ...shareFor(actor, { unowned }) }));
  const taking = scored.filter((r) => r.share > 0);
  const excluded = scored.filter((r) => r.share <= 0);
  const shares = taking.reduce((sum, r) => sum + r.share, 0);

  // Nobody takes a share: no division.
  if (!shares) return { rows: [], shares: 0, perShare: 0, awarded: 0, excluded };

  const perShare = amount / shares;
  // To the nearest point per character (RR p. 10).
  const rows = taking.map((r) => {
    const base = roundHalfEven(r.share * perShare);
    const { bonus = 0, source = null } = bonusOf(r.actor) ?? NO_BONUS;
    return { ...r, base, bonus, bonusSource: source, ...gainOf(withXpBonus(base, bonus), r, { limitOf, typedOf }), onRecord: keepsExperienceOnFlag(r.actor) };
  });
  return {
    rows,
    shares,
    perShare,
    awarded: rows.reduce((sum, r) => sum + r.xp, 0),
    excluded,
  };
}

/**
 * Credit every row through `creditExperience`: a character through the
 * system's own `getExperience`, so its chat line and whatever else core does
 * with a gain keep happening; a monster or an animal onto its own flag, since
 * the system keeps no experience for it (those rows are `onRecord`).
 *
 * Core applies only the sheet's own (`details.xp.bonus`) percentage, and applies it itself: a
 * character row whose adjustment came from there hands core the figure that
 * comes to the gain once adjusted, any other row the gain itself. Each row carries what was credited
 * as `credited`, null where nothing was. What a dead character was given is marked (`markFallenXp`).
 * @param {{rows?: GainRow[]}} division
 */
export async function awardXp(division) {
  for (const row of division.rows ?? []) {
    if (!row.xp) continue;
    const handed = row.bonusSource === "tweaks" && !row.onRecord ? beforeBonus(row) : row.xp;
    row.credited = await creditExperience(row.actor, handed, { source: DEAL_SOURCE });
    await markFallenXp(row.actor, row.xp);
  }
  return division;
}

/**
 * Everyone a formation would divide XP among, the dead included.
 */
export function participantsOf(formation) {
  return realMembers(formation).map(getMemberActor).filter(Boolean);
}

/** A label for why someone was left out, for the card and the dialog. */
export const reasonLabel = (reason) => game.i18n.localize(`${LANG_PREFIX}.reason.${reason}`);
