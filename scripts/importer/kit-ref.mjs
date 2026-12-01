/**
 * The cookbook id a kit bundle is minted under (`kit-presets.mjs`
 * `kitPresets`, `transforms/mm-loadouts.mjs`): stable across a re-import, so
 * the template's cells name the bundle before it exists and a shelf rebuilt
 * under new ids is found again.
 */

/** The id from the variant's key and the troop's (or the loadout row's) key. */
export const kitRef = (variantKey, troop) => `def.kit.${variantKey}.${troop}`;
