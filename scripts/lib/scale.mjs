// @ts-check
/**
 * The scale: an ordered run of steps hung as tabs from one line, with one
 * place on it. `templates/lib/scale.hbs` draws what `scaleOf` answers and
 * `styles/lib-parts.css` holds its look.
 *
 * It is for a figure or a word with two ends and one place between them: an
 * attitude, a loyalty score, how well a thing is known. A pick with no order,
 * an amount that is counted and a sum with no ends are other parts.
 */
import { MODULE_ID } from "./constants.mjs";

/** The partial that draws a scale. */
export const SCALE_TEMPLATE = `modules/${MODULE_ID}/templates/lib/scale.hbs`;

/** @typedef {{value: string|number, label: string, tip?: string, mark?: string|number, why?: string}} ScaleStep a step: what a press answers, its word, its tooltip, a figure set before the word, and a word of its own under it */

/**
 * @typedef {object} ScaleSpec
 * @property {string} label what the scale measures, for a reader that cannot see it
 * @property {readonly ScaleStep[]} steps in order, the lowest first
 * @property {string|number|null} [on] the step that stays when everything temporary ends; null marks none
 * @property {string|number|null} [now] the step in force for now, where it is another
 * @property {string} [nowWhy] what makes it so, printed inside that step
 * @property {string} [action] the `data-action` of a step that is pressed; its value is `data-step`
 * @property {string} [name] the form field a step sets, in a sheet that is a form
 * @property {boolean} [locked] this seat reads the scale and cannot change it
 * @property {boolean} [small] bare tabs with no words, for a row that prints the word beside them
 */

/**
 * What the partial draws. A scale with neither an `action` nor a `name`, or a
 * locked one, is read alone: it is a picture with its reading as its name.
 * @param {ScaleSpec} spec
 */
export function scaleOf({ label, steps, on = null, now = null, nowWhy = "", action = "", name = "", locked = false, small = false }) {
  const same = (/** @type {string|number|null} */ a, /** @type {string|number} */ b) => a !== null && String(a) === String(b);
  const drawn = steps.map((step) => ({
    ...step,
    on: same(on, step.value),
    now: same(now, step.value) && !same(on, step.value),
    why: same(now, step.value) && !same(on, step.value) ? nowWhy : step.why ?? "",
  }));
  const words = drawn.filter((step) => step.on || step.now || step.why).map((step) => (step.why ? `${step.label} (${step.why})` : step.label));
  const read = locked || small || (!action && !name);
  return { label, reading: [label, words.join(", ")].filter(Boolean).join(": "), steps: drawn, small, press: !read && action !== "" ? action : "", field: !read && action === "" ? name : "" };
}

/**
 * The steps of a whole-number score between two ends, each signed; none where
 * an end is open, since a scale has two.
 * @param {{min?: number|null, max?: number|null}} bounds `loyaltyBounds` or `moraleBounds`
 * @returns {ScaleStep[]}
 */
export function scoreSteps({ min = null, max = null }) {
  if (min === null || max === null) return [];
  return Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => ({ value: n, label: n > 0 ? `+${n}` : String(n).replace("-", "−") }));
}
