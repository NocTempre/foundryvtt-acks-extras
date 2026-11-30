/* global game */
/**
 * The hired human troops' kits minted as bundles: each stored Human Troops row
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
import { importedItem } from "./target.mjs";

/**
 * The bundle rows and the unresolved clauses of a spec's words: the first of a word's ids that the
 * library holds as an imported item, and a clause no id answers for (or that names none) as unresolved.
 * Two clauses that find one item are one row holding both counts.
 * @param {{word: string, count: number, ids: string[]}[]} words
 */
async function resolveByIds(words) {
  const rows = [];
  const unresolved = [];
  for (const { word, count, ids } of words) {
    let doc = null;
    for (const id of ids ?? []) {
      doc = await importedItem(id);
      if (doc) break;
    }
    if (!doc) {
      unresolved.push(word);
      continue;
    }
    const held = rows.find((r) => r.uuid === doc.uuid);
    if (held) held.quantity += count;
    else rows.push({ id: doc.id, uuid: doc.uuid, quantity: count, name: doc.name, img: doc.img, type: doc.type, inCompendium: !!doc.pack });
  }
  return { rows, unresolved };
}

/** A spec with its bundle name: the variant, the troop type's own label, the loadout letter, and a veteran's mark. */
function named(spec) {
  const L = (key, data) => game.i18n.format(`${LANG_PREFIX}.kits.${key}`, data);
  const troopKey = `ACKS-HENCHMEN.troop.${spec.type}`;
  const troop = game.i18n.has(troopKey) ? game.i18n.localize(troopKey) : L("humanConscript");
  const kit = [troop, spec.loadout].filter(Boolean).join(" ");
  const label = spec.veteran ? L("humanVeteran", { kit }) : kit;
  return { ...spec, variant: L("humanVariant"), label };
}

/**
 * Mint (or bring up to date) the kit bundle of every stored Human Troops row. GM only, and nothing
 * where the tables are not imported. Never throws for one row.
 * @param {{rewrite?: boolean}} [opts] whether a repair is writing the bundles
 * @returns {Promise<{created: string[], updated: string[], unresolved: string[], unmatched: Record<string, number>, crewed: string[]}>}
 *   `unmatched` counts, by the row's key, the stored clauses the transform could not map
 */
export async function mintHumanKits({ rewrite = false } = {}) {
  const { specs, unmatched, crewed } = humanKitSpecs();
  const report = await mintKitBundles(specs.map(named), { rewrite, resolve: resolveByIds });
  return { ...report, unmatched, crewed };
}
