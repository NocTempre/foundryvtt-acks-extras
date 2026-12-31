// @ts-check
/**
 * Whether an employer can take one more henchman, and what a hire gives its employer.
 */
import { MODULE_ID, FLAG_RECORD } from "../constants.mjs";
import { unvaluedPowers } from "../effects.mjs";
import { ownerGrant } from "../../lib/util.mjs";
import { hirelingsOf } from "../../lib/actor-read.mjs";
import { unlessPassed } from "../../lib/market-queue.mjs";
import * as adapter from "../acks-adapter.mjs";

/**
 * Ownership grant so the hireling is VISIBLE to whoever hired it: every
 * player who owns the employer actor becomes owner of the hireling, and an
 * employer owned through its default level passes that default on, since no
 * user key names the players who own it.
 * @param {*} employer
 */
export function employerOwnership(employer) {
  const OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  const grant = ownerGrant(employer?.ownership);
  return (employer?.ownership?.default ?? 0) >= OWNER ? { default: OWNER, ...grant } : grant;
}

/** The henchmen of `employer` that take a place under the limit. */
export const countedHenchmen = (/** @type {*} */ employer) => hirelingsOf(employer).henchmen.filter((actor) =>
  ((/** @type {*} */ (actor.system)?.retainer?.category ?? "") === "" || /** @type {*} */ (actor.system).retainer.category === "henchman") && !(/** @type {*} */ (actor.getFlag(MODULE_ID, FLAG_RECORD))?.special?.noSlot));

/**
 * Henchman-limit check for an employer: `adapter.getRetainMax` against core
 * the henchmen the Followers tab shows (`hirelingsOf`), minus record.special.noSlot members
 * (follower companions). `max` is null where the employer has no Charisma
 * score or the world has not imported the limit's base, `why` says which
 * ("charisma" | "import", null with a figure), and such an employer is always
 * `ok`. `unvalued` names the limit powers held with no imported value.
 * @param {*} employer
 * @returns {{count:number, max:number|null, why:"charisma"|"import"|null, ok:boolean, unvalued: string[]}}
 */
export function checkHenchmanLimit(employer) {
  const max = adapter.getRetainMax(employer);
  const count = countedHenchmen(employer).length;
  return { count, max, why: adapter.retainGap(employer), ok: max === null || count < max, unvalued: unvaluedPowers(employer, "retainBonus") };
}

/**
 * The over-the-limit notice for `limit`, naming any limit power that holds no imported value.
 * @param {*} employer
 * @param {*} limit
 */
export function limitReachedMessage(employer, limit) {
  const msg = game.i18n.format("ACKS-HENCHMEN.hire.limitReached", { name: employer.name, count: limit.count, max: limit.max });
  if (!limit.unvalued?.length) return msg;
  return `${msg} ${game.i18n.format("ACKS-HENCHMEN.hire.limitUnvalued", { powers: limit.unvalued.join(", ") })}`;
}

/**
 * What stands against one more henchman for an employer under the world's
 * `enforceHenchmanLimit` policy, asked before a hire writes anything: null at or
 * under the limit or with the policy off, else the figures `limitReachedMessage`
 * reads and whether the policy refuses the hire.
 * @param {Actor} employer
 * @param {number} [more] how many henchmen are about to join
 * @returns {{count: number, max: number | null, unvalued: string[], blocks: boolean} | null}
 */
export function limitOver(employer, more = 1) {
  const mode = /** @type {string} */ (game.settings.get(/** @type {never} */ (MODULE_ID), /** @type {never} */ ("enforceHenchmanLimit")));
  if (mode === "off") return null;
  const { count, max, unvalued } = checkHenchmanLimit(employer);
  return max === null || count + more <= max ? null : { count, max, unvalued, blocks: mode === "block" };
}

/** @typedef {NonNullable<ReturnType<typeof limitOver>>} Over */
/**
 * The limit asked in the turn of a hire: what refuses it, or how far a hire that goes on is past it.
 * @param {unknown} location the market whose turn it is
 * @param {Actor} employer
 * @param {number} [more]
 * @returns {{over: Over | null, refusal: {error: string, over: Over, passable?: boolean} | null}}
 */
export function limitHeld(location, employer, more = 1) {
  const over = limitOver(employer, more);
  if (!over?.blocks) return { over, refusal: null };
  const refusal = unlessPassed(location, { error: "limit", over });
  return { over: refusal ? over : { ...over, blocks: false }, refusal };
}
