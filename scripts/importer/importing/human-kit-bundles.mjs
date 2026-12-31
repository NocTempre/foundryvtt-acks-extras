/* global game */
/**
 * The hired troops' kits minted as bundles: each stored human, dwarven or elven troop row
 * (`transforms/human-troop-kits.mjs`) becomes one core `bundle` Item of the same
 * shape the beastman kits are (`kit-bundles.mjs`), so the Kits window reads it
 * unchanged. The rows' items are found by the register ids the transform names
 * and never by a name read off the library; a clause with no item held, or one
 * the Judge settles, is listed unresolved on the bundle and a later import links
 * it once the item exists.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { humanKitSpecs } from "../transforms/human-troop-kits.mjs";
import { mintKitBundles } from "./kit-bundles.mjs";
import { henchmenSets } from "../../henchmen/rules.mjs";

/** A spec with its bundle name: the variant, the troop type's own label, the loadout letter, and a veteran's mark. */
function named(/** @type {{type: string, loadout: string | null, veteran: boolean, variantKey: string}} */ spec) {
  const L = (key, data) => game.i18n.format(`${LANG_PREFIX}.kits.${key}`, data);
  const troopKey = `ACKS-HENCHMEN.troop.${spec.type}`;
  const troop = game.i18n.has(troopKey) ? game.i18n.localize(troopKey) : L("humanConscript");
  const kit = [troop, spec.loadout].filter(Boolean).join(" ");
  const label = spec.veteran ? L("humanVeteran", { kit }) : kit;
  return { ...spec, variant: game.i18n.localize(`ACKS-LIB.people.${spec.variantKey}`), label };
}

/**
 * Mint (or bring up to date) the kit bundle of every stored troop row. GM only, and nothing
 * where the tables are not imported. Never throws for one row.
 * @param {{rewrite?: boolean}} [opts] whether a repair is writing the bundles
 * @returns {Promise<{created: string[], updated: string[], unresolved: string[], missing: string[], settles: string[], unmatched: Record<string, number>, crewed: string[]}>}
 *   `mintKitBundles`' report, and `unmatched` counts, by the row's key, the stored clauses the transform could not map
 */
export async function mintHumanKits({ rewrite = false } = {}) {
  // A repair run starts on a seat that has not loaded the troops' tables.
  await henchmenSets.wages.load();
  const { specs, unmatched, crewed } = humanKitSpecs();
  const report = await mintKitBundles(specs.map(named), { rewrite });
  return { ...report, unmatched, crewed };
}
