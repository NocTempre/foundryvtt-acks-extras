// @ts-check
/**
 * The creature-family templates two books share. An adventure's template that a core book's family merged into takes the
 * core claim and answers for the one it was made under by `merged`. Without that note it stands under the other claim's
 * document id alone, the import takes it for a copy and makes the family again beside it.
 */
import { MODULE_ID } from "../constants.mjs";
import { writeAsImport } from "../refresh.mjs";
import { ourPacksOfType } from "../../lib/imported-items.mjs";
import { claimIds, stableDocId } from "../../lib/source-stamp.mjs";
import { data } from "./state.mjs";

/** @typedef {{id: string, getFlag: (scope: string, key: string) => unknown, update: (change: object) => Promise<unknown>}} Template */
/** @typedef {{collection: string, getIndex: () => Promise<Iterable<{_id: string}>>, getDocument: (id: string) => Promise<Template|null>}} Shelf */

/**
 * Writes down, on each family template that stands under the document id of a family it was merged from, that it answers for that family.
 * @returns {Promise<number>} how many were written
 */
export async function claimMergedFamilies() {
  const books = /** @type {Map<string, {families?: Record<string, object>}>} */ (/** @type {unknown} */ (data.books));
  const familyAt = new Map([...books.values()].flatMap(({ families }) => Object.keys(families ?? {})).map((id) => [stableDocId(id), id]));
  let written = 0;
  for (const shelf of /** @type {Shelf[]} */ (/** @type {unknown} */ (ourPacksOfType("Actor").filter((pack) => !pack.locked)))) {
    for (const { _id } of await shelf.getIndex()) {
      const family = familyAt.get(_id);
      if (!family) continue;
      const template = await shelf.getDocument(_id);
      const ids = claimIds(template?.getFlag(MODULE_ID, "cookbook"));
      if (!template || ids.length === 0 || ids.includes(family)) continue;
      const doc = /** @type {Parameters<typeof writeAsImport>[0]} */ (/** @type {unknown} */ (template));
      await writeAsImport(doc, () => template.update({ [`flags.${MODULE_ID}.cookbook.merged`]: [...ids.slice(1), family] }));
      written++;
    }
  }
  return written;
}
