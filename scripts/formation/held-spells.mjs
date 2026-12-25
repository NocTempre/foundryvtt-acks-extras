// @ts-check
/* global game */
/**
 * The spells a party's members hold by concentration (RR p. 192), and whether
 * how the party moves can end one. Exploring is done at a pace a holder keeps
 * (RR p. 263), so it never slows a party; a hurried party moves at combat
 * speed, which can end a hold, and a stationary hold (RR p. 193) ends with any
 * step. A day's travel can end one too. None ends one here: how far a holder may go is the page's figure,
 * so the warning names both speeds and the Judge decides.
 */
import { heldSpellsOf } from "../magic/held-view.mjs";
import { makeLoc } from "../lib/util.mjs";
import { combatSpeedOf, getMemberActor, isHurried, memberOwnToken, partyCombatSpeed, realMembers } from "./formation-model.mjs";

const HELD_PREFIX = "ACKS-FORMATION.held";
const loc = makeLoc(HELD_PREFIX);

/** @typedef {import("../magic/held-view.mjs").HeldSpell} HeldSpell */
/** @typedef {{actorId: string, name: string, spells: HeldSpell[], combat: number | null}} Holder */
/** @typedef {import("../magic/held-view.mjs").HolderLike & {name: string}} Body */
/** @typedef {{actorId: string, left?: boolean}} Member */
/** @typedef {{spells: string, tip: string, risk: boolean}} HeldBadge */

/**
 * The actor whose effects are the member's own: its token's where it has one out, else the world's.
 * @param {Member} member
 * @returns {Body | null}
 */
function bodyOf(member) {
  /** @type {unknown} */
  const own = memberOwnToken(member);
  return /** @type {{actor?: Body | null} | null} */ (own)?.actor ?? /** @type {Body | null} */ (getMemberActor(member));
}

/**
 * The members holding a spell, in marching order. A member left behind is not with the party.
 * @param {unknown} formation
 * @returns {Holder[]}
 */
export function holdersOf(formation) {
  /** @type {unknown} */
  const real = realMembers(formation);
  const members = /** @type {Member[]} */ (real);
  return members.flatMap((member) => {
    const actor = member.left ? null : bodyOf(member);
    const spells = actor ? heldSpellsOf(actor) : [];
    return actor && spells.length ? [{ actorId: member.actorId, name: actor.name, spells, combat: combatSpeedOf(actor) }] : [];
  });
}

/**
 * The spell names one holder holds, as a line.
 * @param {Holder} holder
 */
const spellNames = (holder) => holder.spells.map((spell) => spell.name).join(", ");

/**
 * Who holds what, a line for each holder.
 * @param {unknown} formation
 */
export const heldLines = (formation) => holdersOf(formation).map((holder) => loc("line", { name: holder.name, spells: spellNames(holder) }));

/**
 * What of a holder's the party's movement can end: a still hold always, any hold while the party hurries or travels by the day.
 * @param {Holder} holder
 * @param {"hurried" | "journey" | null} pace
 * @returns {"still" | "hurried" | "journey" | null}
 */
export function riskOf(holder, pace) {
  if (holder.spells.some((spell) => spell.stationary)) return "still";
  return pace;
}

/**
 * The held spells as the party sheet draws them.
 * @param {unknown} formation
 * @param {{journey?: boolean}} [options]  `journey` is whether the party travels by the day, when the turn clock's pace does not apply
 * @returns {{badges: Map<unknown, HeldBadge>, count: number, lines: string[], risk: boolean, warnings: string[]}} `badges` by member actor id
 */
export function heldView(formation, { journey = false } = {}) {
  const hurried = !journey && isHurried(/** @type {{stance?: {pace?: string}}} */ (formation));
  const party = /** @type {number | null} */ (hurried ? partyCombatSpeed(/** @type {object} */ (formation)) : null);
  const pace = hurried ? "hurried" : null;
  /** @type {Map<unknown, HeldBadge>} */
  const badges = new Map();
  /** @type {string[]} */
  const warnings = [];
  for (const holder of holdersOf(formation)) {
    const spells = spellNames(holder);
    const risk = riskOf(holder, journey ? "journey" : pace);
    if (risk) warnings.push(loc(`warn.${risk}`, { name: holder.name, spells, party: party ?? "—", own: holder.combat ?? "—" }));
    badges.set(holder.actorId, { spells, tip: `${loc("line", { name: holder.name, spells })}\n${loc(risk === "still" || risk === "journey" ? risk : "steady")}`, risk: risk !== null });
  }
  return { badges, count: badges.size, lines: heldLines(formation), risk: warnings.length > 0, warnings };
}

/**
 * Whether this seat is shown what a party holds: the Judge, and a player with a member in it.
 * @param {object} formation
 * @param {(formation: object, user: unknown) => boolean} owns
 */
export const seesHeld = (formation, owns) => game.user.isGM || owns(formation, game.user);
