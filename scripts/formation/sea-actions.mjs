// @ts-check
/* global game */
/** The At sea tab's own presses and its Waters select, as the party sheet registers them. All but Fish are the Judge's. */
import { askFishing } from "./fishing.mjs";
import { requestPartyPress } from "./player-requests.mjs";
import { afterTheDay } from "./day-turn.mjs";
import { changeSurvival } from "./survival-marks.mjs";
import { askWind } from "./sea-day.mjs";
import { mealsOf } from "./sea-stores.mjs";
import { shipAtSea } from "./sea.mjs";
import { applyTravelForm } from "./travel.mjs";
import { spendPicks } from "../lib/picks.mjs";
import { isJudge, rollAction } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { setWaters } from "../vehicles/sea-throws.mjs";

/** @typedef {{formation: {id: string, name: string} | null, element: HTMLElement, render: () => unknown}} Sheet */

/** Presses spread into the party sheet's `SHARED_ACTIONS`. */
export const SEA_ACTIONS = {
  /** Roll the wind the vessel sails in: on a click as it stands, on the board a right click opens as changed. */
  seaWindRoll: rollAction(
    /**
     * @this {Sheet}
     * @param {Event} event
     */
    async function seaWindRoll(event) {
      const { formation } = this;
      if (!formation || !isJudge(game.user)) return;
      await withSwap(async (swap) => {
        const edits = await askWind(formation, event, swap);
        if (edits) await requestPartyPress(formation, "windRoll", { edits });
      });
      this.render();
    },
  ),

  /** Fish from a vessel lying still: on a click as it stands, on the board a right click opens as changed. */
  seaFish: rollAction(
    /**
     * @this {Sheet}
     * @param {Event} event
     */
    async function seaFish(event) {
      const { formation } = this;
      if (!formation) return;
      const word = await askFishing(formation, event);
      if (!word) return;
      await requestPartyPress(formation, "fishDay", word);
      this.render();
    },
  ),

  /**
   * How the vessel spends the day: under sail, under oar or at anchor.
   * @this {Sheet}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  async seaWay(_event, target) {
    const { way } = target.dataset;
    if (!way || !this.formation || !isJudge(game.user)) return;
    await applyTravelForm(this.formation.id, { sea: { way } });
    this.render();
  },
};

/**
 * The days without fresh food, the scurvy or the Constitution lost typed over the bodies aboard a seat may change.
 * @param {unknown} sheet
 * @param {unknown} control
 * @param {(actor: import("./sea-stores.mjs").Ship, input: HTMLInputElement) => {staleDays?: number, scurvy?: number, conLost?: number} | null} said  null leaves a body as it is
 */
async function typeScurvy(sheet, control, said) {
  const app = /** @type {Sheet} */ (sheet);
  const input = /** @type {HTMLInputElement} */ (control);
  spendPicks(app.element, [input.dataset["pick"]]);
  const typed = (app.formation ? mealsOf(app.formation).rows : []).flatMap(({ actor }) => {
    const patch = actor?.isOwner ? said(actor, input) : null;
    if (!actor || !patch) return [];
    return [{ actor, whole: Object.fromEntries(Object.entries(patch).map(([key, n]) => [key, Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0])) }];
  });
  await afterTheDay(app.formation?.id, async () => {
    for (const { actor, whole } of typed) await changeSurvival(actor, (state) => ({ ...state, ...whole }));
  });
  app.render();
}

/**
 * The At sea tab's own controls, by the selector the sheet's `_onChangeForm` matches: the vessel's waters, kept on her
 * as her Travel tab keeps them, and the days without fresh food and what scurvy took, kept on each body.
 */
export const SEA_CHANGES = Object.freeze({
  /**
   * @param {unknown} sheet
   * @param {unknown} control
   */
  "input[data-sea-stale]": (sheet, control) => typeScurvy(sheet, control, (_actor, input) => ({ staleDays: Number(input.value) })),
  /**
   * @param {unknown} sheet
   * @param {unknown} control
   */
  "input[data-scurvy-for]": (sheet, control) => typeScurvy(sheet, control, (actor, input) => (actor.id === input.dataset["scurvyFor"] ? { scurvy: Number(input.value) } : null)),
  /**
   * @param {unknown} sheet
   * @param {unknown} control
   */
  "input[data-con-lost-for]": (sheet, control) => typeScurvy(sheet, control, (actor, input) => (actor.id === input.dataset["conLostFor"] ? { conLost: Number(input.value) } : null)),
  /**
   * @param {unknown} sheet
   * @param {unknown} control
   */
  "select[data-sea-waters]": async (sheet, control) => {
    const app = /** @type {Sheet} */ (sheet);
    const select = /** @type {HTMLSelectElement} */ (control);
    const ship = shipAtSea(app.formation);
    if (!ship) return;
    spendPicks(app.element, [select.dataset["pick"]]);
    await setWaters(ship, select.value);
    app.render();
  },
});
