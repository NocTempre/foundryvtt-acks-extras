// @ts-check
/* global game */
/**
 * The pin prompt's half of marking an option the variant's tables do not give
 * (the template sheet builds the same rows through `pinOptionRows`): the context
 * a pin control labels its options with, and the listener that relabels a
 * prompt's selects as the Judge's other picks change. Holds no state; the
 * prompt owns the form.
 */
import { pinOptionRows } from "./template-logic.mjs";
import { registryBands, registryCarry } from "./template-bands.mjs";

/**
 * The resolvers and the marking words a pin control labels its options with.
 *
 * @typedef {object} PinContext
 * @property {ReturnType<typeof registryBands>} bandOf
 * @property {ReturnType<typeof registryCarry>} carryOf
 * @property {(label: string) => string} mark
 */

/**
 * The value of the field a form names, whichever of a control or a radio group it is.
 *
 * @param {Element | RadioNodeList | null} field
 * @returns {string | undefined}
 */
const valueOf = (field) => (field && "value" in field && typeof field.value === "string" ? field.value : undefined);

/**
 * The options of the select a form names, or undefined where the field has none.
 *
 * @param {Element | RadioNodeList | null} field
 * @returns {HTMLOptionsCollection | undefined}
 */
const optionsOf = (field) => {
  if (!field || !("options" in field)) return undefined;
  /** @type {unknown} */
  const options = field.options;
  return /** @type {HTMLOptionsCollection | null | undefined} */ (options) ?? undefined;
};

/**
 * The resolvers and the marking words a pin control labels its options with,
 * read from the registry as it stands now: build one per prompt.
 * @returns {PinContext}
 */
export function pinContext() {
  return {
    bandOf: registryBands(),
    carryOf: registryCarry(),
    mark: (label) => game.i18n.format("ACKS-LIB.template.unavailable", { option: label }),
  };
}

/**
 * Keep the options of a form's pin selects labelled for the picks beside them.
 * Each axis's select is a field named by the axis key; on every change the
 * options are relabelled by `pinOptionRows` against the other selects' values,
 * so a banded axis follows the variant picked in the same form. The option
 * values and the selection are never touched: a marked option stays pickable.
 * @param {HTMLElement | null | undefined} root the element holding the form
 * @param {object} system the template's system data
 * @param {{key: string}[]} axes the axes the form has a select for
 * @param {PinContext} context as `pinContext` returns
 */
export function bindPinLabels(root, system, axes, context) {
  const form = root?.querySelector("form");
  if (!form) return;
  const relabel = () => {
    /** @type {Record<string, string>} */
    const picked = {};
    for (const axis of axes) {
      const value = valueOf(form.elements.namedItem(axis.key));
      if (value) picked[axis.key] = value;
    }
    for (const axis of axes) {
      const options = optionsOf(form.elements.namedItem(axis.key));
      if (!options) continue;
      const { [axis.key]: _own, ...others } = picked;
      const rows = pinOptionRows(system, axis, others, context);
      for (const option of options) {
        const row = rows.find((r) => r.key === option.value);
        if (row) option.textContent = row.label;
      }
    }
  };
  form.addEventListener("change", relabel);
}
