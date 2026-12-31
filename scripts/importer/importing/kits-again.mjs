// @ts-check
/* global game */
/**
 * The kits a repair deleted while the creature that wears them stands. A creature's own import makes its kits, and one
 * that stands is not imported again, so they are made from its template here.
 */
import { MODULE_ID, TEMPLATE_TYPE } from "../../lib/constants.mjs";
import { importedKits } from "../../monsters/kits.mjs";
import { kitPresets } from "../kit-presets.mjs";
import { mintKitBundles } from "./kit-bundles.mjs";
import { deferTarget } from "./monster.mjs";
import { importedActorsOfType, importedIdsOfType } from "./target.mjs";

/** @typedef {{key: string, options?: object[]}} Axis */

/**
 * The kits a standing template's variants wear, as its import would mint them.
 * @param {{getFlag: (scope: string, key: string) => unknown, toObject: () => {system: {axes?: Axis[], cells?: object[]}}}} template
 * @returns {{id: string}[]}
 */
function kitsOf(template) {
  const { axes = [], cells = [] } = template.toObject().system;
  const { id = "", leadersOf } = /** @type {{id?: string, leadersOf?: string}} */ (template.getFlag(MODULE_ID, "cookbook") ?? {});
  const options = axes.find(({ key }) => key === "variant")?.options ?? [];
  return /** @type {{id: string}[]} */ (kitPresets({ options, axes, cells, kits: importedKits(), scope: leadersOf ?? id, replacedBy: /** @type {null} */ (/** @type {unknown} */ (deferTarget)) }));
}

/**
 * Makes again each of these claims that is a kit the library lacks and a standing creature wears.
 * @param {string[]} ids
 * @returns {Promise<void>}
 */
export async function remakeKits(ids) {
  const held = await importedIdsOfType("Item", game.items);
  const wanted = new Set(ids.filter((id) => id.startsWith("def.kit.") && !held.has(id)));
  if (wanted.size === 0) return;
  const templates = /** @type {Parameters<typeof kitsOf>[0][]} */ (await importedActorsOfType(TEMPLATE_TYPE));
  await mintKitBundles(templates.flatMap((template) => kitsOf(template)).filter(({ id }) => wanted.delete(id)));
}
