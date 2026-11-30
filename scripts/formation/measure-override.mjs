/* global game */
/**
 * The Judge's word on a scene's ruler: the select on the Judge tab and the chip
 * with its clear on the Kit tab, over the party's scene. The word is a scene
 * flag of its own (`MEASURE_OVERRIDE_FLAG`), so the sync that rewrites the
 * measurement flag reads it and never writes over it. Judge only; a
 * party with no scene or no members has nothing to set, since the sync lets go
 * of a scene no formation stands on.
 */
import { MODULE_ID } from "./constants.mjs";
import { getPartyScene } from "./formation-model.mjs";
import { MEASURE_MODES, MEASURE_OVERRIDE_FLAG, measureOverrideOf } from "./measure-fuzz.mjs";
import { syncEnvironments } from "./scene-sync.mjs";
import { makeLoc } from "../lib/util.mjs";
import { spendPicks } from "../lib/picks.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The select's value for "no override": the mapping verdict decides. */
const AUTO = "auto";

/** The selects already carrying a listener, so a re-render that kept one does not stack a second. */
const bound = new WeakSet();

/**
 * The override as the Judge's tabs draw it: `{usable, value, active, options,
 * note, chip}`. The select is drawn disabled, with the reason in `note`, where
 * there is no scene to hold the word, and a note says the word is inert while
 * the world's fuzzed-ruler setting is off.
 * @param {object} formation
 */
export function buildMeasureView(formation) {
  const scene = getPartyScene(formation);
  const usable = !!scene && (formation.members ?? []).length > 0;
  const value = measureOverrideOf(scene) ?? AUTO;
  const active = value !== AUTO;
  let note = null;
  if (!usable) note = loc("measureOverride.noScene");
  else if (!game.settings.get(MODULE_ID, "fuzzMeasurement")) note = loc("measureOverride.settingOff");
  return {
    usable,
    value,
    active,
    options: [AUTO, ...Object.values(MEASURE_MODES)].map((mode) => ({ value: mode, label: loc(`measureOverride.${mode}`), selected: mode === value })),
    note,
    chip: active ? loc("measureOverride.chip", { mode: loc(`measureOverride.${value}`) }) : null,
  };
}

/**
 * Set the party scene's override to a `MEASURE_MODES` value, or take it off
 * with anything else, and bring the measurement flag in step at once.
 * @param {object} formation
 * @param {string} value
 * @returns {Promise<boolean>} whether the word was written
 */
export async function setMeasureOverride(formation, value) {
  const scene = getPartyScene(formation);
  if (!game.user.isGM || !scene) return false;
  if (Object.values(MEASURE_MODES).includes(value)) await scene.setFlag(MODULE_ID, MEASURE_OVERRIDE_FLAG, value);
  else if (scene.getFlag(MODULE_ID, MEASURE_OVERRIDE_FLAG) !== undefined) await scene.unsetFlag(MODULE_ID, MEASURE_OVERRIDE_FLAG);
  await syncEnvironments();
  return true;
}

/** The party sheet's measurement action, spread into `SHARED_ACTIONS`. */
export const MEASURE_ACTIONS = {
  /** The Kit tab chip's clear: the mapping verdict decides again. */
  async measureOverrideClear() {
    if (this.formation && (await setMeasureOverride(this.formation, AUTO))) this.render();
  },
};

/**
 * Bind the Judge tab's select, a staging pick: a change is no form submit, and
 * the pick is spent before the write so the redraw shows what was stored.
 */
export function bindMeasureOverride(app) {
  for (const select of app.element?.querySelectorAll?.("select[data-measure-override]") ?? []) {
    if (bound.has(select)) continue;
    bound.add(select);
    select.addEventListener("change", async () => {
      const formation = app.formation;
      if (!formation) return;
      spendPicks(app.element, [select.dataset.pick]);
      await setMeasureOverride(formation, select.value);
      app.render?.();
    });
  }
}
