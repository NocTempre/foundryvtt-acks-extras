// @ts-check
/* global game, Hooks */
/**
 * The combat tracker's two marks for a foe that fights no more and still lives:
 * a combatant's right-click menu turns Surrendered or Captured on or off for the
 * Judge. They are conditions of the catalogue, so the token's own status menu
 * holds them too, and `outOfFight` reads them.
 */
import { YIELDED } from "../lib/hp-logic.mjs";
import { unswitched } from "../lib/automations.mjs";
import { conditionNameKey } from "../lib/conditions.mjs";

/** Each mark's glyph in the menu. */
const GLYPHS = Object.freeze({ surrendered: "fa-flag", captured: "fa-lock" });

/** @typedef {{actor?: {statuses: Set<string>, toggleStatusEffect: (id: string, options: {active: boolean}) => Promise<unknown>} | null}} Marked */

/**
 * The combatant a row of the tracker stands for.
 * @param {HTMLElement} row
 * @returns {Marked | null}
 */
function combatantOf(row) {
  const { combatantId = "" } = row.dataset;
  const fights = /** @type {{contents: Array<{combatants: {get: (id: string) => unknown}}>}} */ (/** @type {unknown} */ (game.combats)).contents;
  return /** @type {Marked | undefined} */ (fights.map((fight) => fight.combatants.get(combatantId)).find(Boolean)) ?? null;
}

/**
 * Turn one of the two marks on, in place of the other, or off where it is on.
 * @param {Marked | null} combatant
 * @param {string} status
 * @returns {Promise<void>}
 */
export async function toggleYielded(combatant, status) {
  const actor = combatant?.actor;
  if (!actor) return;
  const active = !actor.statuses.has(status);
  for (const id of YIELDED) if (id !== status && active && actor.statuses.has(id)) await actor.toggleStatusEffect(id, { active: false });
  await actor.toggleStatusEffect(status, { active });
}

/** Add the marks to the tracker's menu, whose hook Foundry names after the window and not the document. Called once at init. */
export function registerYieldedMenu() {
  /** @type {{on: (hook: string, add: (tracker: unknown, options: object[]) => void) => void}} */ (/** @type {unknown} */ (Hooks)).on("getCombatTrackerContextOptions", unswitched((/** @type {unknown} */ _tracker, /** @type {object[]} */ options) => {
    for (const status of YIELDED) {
      options.push({
        label: conditionNameKey(status),
        icon: `<i class="fa-solid ${GLYPHS[/** @type {keyof typeof GLYPHS} */ (status)]}"></i>`,
        visible: (/** @type {HTMLElement} */ row) => game.user.isGM && Boolean(combatantOf(row)?.actor),
        onClick: (/** @type {Event} */ _event, /** @type {HTMLElement} */ row) => toggleYielded(combatantOf(row), status),
      });
    }
  }));
}
