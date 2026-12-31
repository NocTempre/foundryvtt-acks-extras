/* global game, ui, CONFIG, Item */
/**
 * Importing runtime: the Hazard Items. One `acks-extras.hazard` Item per key of
 * `hazard-keys.mjs`, made from the module's own list: no book is read and no
 * cookbook entry stands behind a hazard (`hazard-binding.mjs`). They are filed
 * in the Hazards folder of the library's own Item compendium (the claim names no
 * book, so `lineOfClaim` gives the unlined line), and Remove ALL Imports takes
 * them with the rest. The claim has no entry, so no repair or rebuild owns it
 * (`rebuildVerdict`) and every one leaves a hazard standing.
 */
import { pausePoint } from "../import-run.mjs";
import { MODULE_ID } from "../constants.mjs";
import { HAZARD_KEYS } from "../../formation/hazard-keys.mjs";
import { HAZARD_ITEM_TYPE } from "../../formation/constants.mjs";
import { HAZARD_CLAIM } from "../../lib/source-stamp.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { bindHazard } from "../hazard-binding.mjs";
import { lineOfClaim } from "./state.mjs";
import { claimImport, createDoc, ensureFolderPath, importedItem } from "./target.mjs";
import { ourPacksOfType } from "../../lib/imported-items.mjs";
import { importNotice, notice, said } from "../notice.mjs";

/** The folder of the library's Item compendium the hazards are filed in. */
export const HAZARD_FOLDER = "Hazards";

/**
 * Whether the world already holds something the import made as an Item: a row
 * in a library Item shelf or a stamped Item in the sidebar. A read of indexes
 * and the sidebar only; it opens no shelf.
 */
const holdsImportedItem = () =>
  ourPacksOfType("Item").some((pack) => pack.index?.size > 0)
  || [...(game.items ?? [])].some((item) => item.getFlag?.(MODULE_ID, "cookbook"));

/**
 * GM: make one Hazard Item for each hazard key this world does not hold yet,
 * as the other importers do, through `claimImport` and `createDoc` into the
 * Hazards folder of the library's Item compendium. A hazard the world holds is
 * passed over.
 *
 * Inside the import chain (`quiet`) nothing is made while the world holds no
 * other imported Item, so Import Everything with no book connected leaves the
 * world empty, and nothing is said. Run alone it makes them, and one notice
 * names the count.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.quiet] inside the import chain
 * @returns {Promise<object[]>} the Items made
 */
export async function importHazards({ quiet = false } = {}) {
  if (!game.user.isGM) {
    if (!quiet) notifyGuidance("warn", notice("gmItems"));
    return [];
  }
  if (quiet && !holdsImportedItem()) return [];
  if (!CONFIG.Item.dataModels?.[HAZARD_ITEM_TYPE]) {
    if (!quiet) notifyFault("warn", notice("typeMissing", { kind: said("kind.hazards") }));
    return [];
  }
  const made = [];
  let present = 0;
  for (const key of HAZARD_KEYS) {
    await pausePoint();
    const id = `${HAZARD_CLAIM}${key}`;
    if (await importedItem(id)) {
      present++;
      continue;
    }
    const doc = await claimImport(id, async () => {
      const folder = (await ensureFolderPath("Item", [HAZARD_FOLDER], lineOfClaim(id)))?.id ?? null;
      return createDoc(Item, { ...bindHazard(key, (langKey) => game.i18n.localize(langKey)), folder });
    });
    if (doc) made.push(doc);
  }
  if (!quiet) ui.notifications?.info(importNotice("hazards", made.length, present));
  return made;
}
