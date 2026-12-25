// @ts-check
/**
 * The loyalty a hired unit's own cards hold (`unit.loyalty`), changed by an
 * event that touches the whole unit (RR 166).
 */
import { MODULE_ID } from "../constants.mjs";
import { clampScore, schemaBounds } from "../../lib/score-bounds.mjs";
import { billedGroups } from "./service-tree.mjs";

/** The flag of a unit's card that lists the causes already counted against its loyalty. */
const FLAG_LOYALTY_SOURCES = "loyaltySources";

/** The flag of a unit's card that lists what moved its loyalty, oldest first. */
const FLAG_LOYALTY_LOG = "loyaltyLog";

/** @typedef {{time: number, delta: number, reason: string, note: string}} LoyaltyChange `reason` is a word of the henchman's own ledger (`reasonKey`) */

/** @typedef {{type: string, system?: {unit?: {loyalty?: number | null}}, flags?: Record<string, Record<string, unknown> | undefined>, update: (changes: Record<string, unknown>) => Promise<unknown>}} UnitCard */

/**
 * What moved a unit's loyalty since it was hired, oldest first.
 * @param {unknown} group
 * @returns {LoyaltyChange[]}
 */
export const loyaltyLogOf = (group) => /** @type {LoyaltyChange[]} */ (/** @type {UnitCard} */ (group).flags?.[MODULE_ID]?.[FLAG_LOYALTY_LOG] ?? []);

/**
 * Add `change` to the loyalty of a unit's card and of every card of its billed
 * tree, each held to the range the field takes. A started chart's platoons hold
 * a loyalty of their own, so each is written. A card with no loyalty stays
 * blank. With `source`, a card that already counts that cause is left. Each
 * card keeps the change it took with its reason (`loyaltyLogOf`).
 * @param {unknown} group the hired unit
 * @param {number} change
 * @param {{reason: string, note?: string, source?: string}} why `source` is the cause, where one cause counts once
 * @returns {Promise<boolean>} whether any card was written
 */
export async function changeUnitLoyalty(group, change, { reason, note = "", source = "" }) {
  let wrote = false;
  for (const card of /** @type {UnitCard[]} */ (billedGroups(group))) {
    const held = card.system?.unit?.loyalty ?? null;
    const sources = /** @type {string[]} */ (card.flags?.[MODULE_ID]?.[FLAG_LOYALTY_SOURCES] ?? []);
    if (held === null || (source && sources.includes(source))) continue;
    const next = clampScore(held + change, schemaBounds(card.type, "unit.loyalty"));
    await card.update({
      "system.unit.loyalty": next,
      [`flags.${MODULE_ID}.${FLAG_LOYALTY_LOG}`]: [...loyaltyLogOf(card), { time: game.time.worldTime, delta: next - held, reason, note }],
      ...(source ? { [`flags.${MODULE_ID}.${FLAG_LOYALTY_SOURCES}`]: [...sources, source] } : {}),
    });
    wrote = true;
  }
  return wrote;
}
