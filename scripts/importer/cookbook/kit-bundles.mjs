/* global game, foundry, Item */
/**
 * Troop kits minted as bundles: each troop row of a beastman template
 * (`kit-presets.mjs` `kitPresets` returns them as specs) becomes one core
 * `bundle` Item on the library's Item shelf, linking the library items its
 * note lists, with the module's kit flag (`{stat, suits, cite}`) on it.
 *
 * A bundle is found again by its cookbook id (`spec.id`), so a second import
 * adds none: a held one is written to what the import makes, which is also how
 * a word that found no item before is linked once its item is imported. A
 * word that matches no library item is warned about and left out; the bundle
 * keeps its stat side and its note.
 */
import { MODULE_ID, LANG_PREFIX, DEFAULT_IMG } from "../constants.mjs";
import { PHYSICAL_ITEM_TYPES } from "../../lib/vocab.mjs";
import { kitBundleData, resolveKitWords, KIT_BOOK } from "../kit-presets.mjs";
import { escapeText } from "../prose.mjs";
import { lineOfClaim } from "./state.mjs";
import { claimImport, createDoc, ensureFolderPath, importedItem, libraryNameIndex } from "./target.mjs";

/** The library item a kit word names: the first physical item whose name folds to one of `keys`, or null. */
const physicalNamed = (index) => (keys) => {
  for (const key of keys) {
    const hit = (index.get(key) ?? []).find((doc) => PHYSICAL_ITEM_TYPES.includes(doc.type));
    if (hit) return hit;
  }
  return null;
};

/** Does a held bundle already say what the import would write? */
function sameBundle(held, data) {
  const rows = (list) => (list ?? []).map((r) => [r.uuid, r.quantity]);
  return (
    held.name === data.name &&
    foundry.utils.objectsEqual(rows(held.system?.itemList), rows(data.system.itemList)) &&
    (held.system?.description ?? "") === data.system.description &&
    foundry.utils.objectsEqual(held.flags?.[MODULE_ID]?.kit ?? {}, data.flags[MODULE_ID].kit)
  );
}

/**
 * Mint (or bring up to date) one bundle per kit spec. GM only; never throws
 * for one spec or for the library read, so a refusal costs that kit and no
 * template.
 * @param {object[]} specs `kitPresets`' return
 * @returns {Promise<{created: string[], updated: string[], unresolved: string[]}>} bundle names, and
 *   `"<bundle>: <word>"` for each word no library item answered
 */
export async function mintKitBundles(specs) {
  const report = { created: [], updated: [], unresolved: [] };
  if (!specs?.length || !game.user?.isGM) return report;
  let find;
  try {
    find = physicalNamed(await libraryNameIndex());
  } catch (err) {
    console.warn(`${MODULE_ID} | kits not minted: the library could not be read.`, err);
    return report;
  }
  const folders = new Map();
  for (const spec of specs) {
    try {
      const { rows, unresolved } = resolveKitWords(spec.words, find);
      const name = game.i18n.format(`${LANG_PREFIX}.kits.name`, { variant: spec.variant, kit: spec.label });
      const data = kitBundleData(spec, rows, { name, img: DEFAULT_IMG.ITEM, escape: escapeText });
      for (const word of unresolved) report.unresolved.push(`${name}: ${word}`);
      const held = await importedItem(spec.id);
      if (held) {
        if (sameBundle(held, data)) continue;
        await held.update({
          name: data.name,
          "system.itemList": data.system.itemList,
          "system.description": data.system.description,
          [`flags.${MODULE_ID}.kit`]: data.flags[MODULE_ID].kit,
        });
        report.updated.push(name);
        continue;
      }
      const line = lineOfClaim(spec.id, KIT_BOOK);
      if (!folders.has(line)) folders.set(line, ensureFolderPath("Item", [game.i18n.localize(`${LANG_PREFIX}.kits.folder`)], line));
      const folder = (await folders.get(line))?.id ?? null;
      const made = await claimImport(spec.id, () => createDoc(Item, { ...data, folder }));
      if (made) report.created.push(name);
    } catch (err) {
      console.warn(`${MODULE_ID} | kit ${spec.id} not minted.`, err);
    }
  }
  if (report.unresolved.length) console.warn(`${MODULE_ID} | kit words with no library item (import the equipment, then import the family again): ${report.unresolved.join("; ")}`);
  return report;
}
