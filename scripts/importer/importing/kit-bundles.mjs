/* global game, foundry, Item */
/**
 * Troop kits minted as bundles: each troop row of a beastman template
 * (`kit-presets.mjs` `kitPresets` returns them as specs) becomes one core
 * `bundle` Item on the library's Item shelf, linking the library items its
 * note lists, with the module's kit flag (`{stat, suits, cite, unresolved}`) on it.
 *
 * A spec's `name` (a loadout a book prints) is the bundle's name, the page's own words, and its `book` files
 * the bundle on that book's shelf.
 *
 * A spec's words are found by the imported item id they carry (`ids`, the first id held is given; none left the
 * clause unresolved unless the word is `byName`), and a word with no `ids`, or a `byName` word whose ids the world
 * does not hold, by its name in the library. One list may hold both.
 *
 * A bundle is found again by its cookbook id (`spec.id`), so a second import
 * adds none. A word that matches no library item is left out and counted in a
 * guidance notice (the words go to the debug log); the bundle keeps its stat
 * side and its note, and its flag lists the word so a later import links it
 * once the item exists. The notice tells two kinds apart: a word carrying item ids whose item the library lacks, which an
 * equipment import supplies, and a word carrying none (a clause the Judge
 * settles, words kept as printed), which no import supplies.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { DEFAULT_IMG } from "../../lib/constants.mjs";
import { PHYSICAL_ITEM_TYPES, creatureKeys } from "../../lib/vocab.mjs";
import { treasureArt } from "../../lib/book-art.mjs";
import { bundleRow } from "../../lib/bundles-logic.mjs";
import { kitBundleData, KIT_BOOK } from "../kit-presets.mjs";
import { escapeText } from "../prose.mjs";
import { lineOfClaim } from "./state.mjs";
import { claimImport, createDoc, ensureFolderPath, importedItem, libraryNameIndex } from "./target.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { notice } from "../notice.mjs";

/**
 * The bundle rows and the unresolved words of a spec's words, in order: a word carrying `ids` is the first of its
 * ids the library holds as an imported item, a clause no id answers for unresolved unless the word is `byName`; a
 * word with no `ids`, or such a `byName` word, is found by `find` (unresolved where `find` is null or answers null).
 * Two words that find one item are one row holding both counts. `unresolved` lists every word left, in order;
 * `missing` those that carried ids, `settles` those that carried none.
 * @param {{word: string, count: number, ids?: string[], byName?: boolean}[]} words
 * @param {((keys: Set<string>) => object|null)|null} [find] the library lookup by folded name (`physicalNamed`)
 * @returns {Promise<{rows: object[], unresolved: string[], missing: string[], settles: string[]}>}
 */
export async function resolveByIds(words, find = null) {
  const rows = [];
  const unresolved = [];
  const missing = [];
  const settles = [];
  for (const entry of words) {
    let row = null;
    for (const id of entry.ids ?? []) {
      const doc = await importedItem(id);
      if (!doc) continue;
      row = bundleRow(doc, entry.count);
      break;
    }
    if (!row && find && (!Array.isArray(entry.ids) || entry.byName)) {
      const doc = find(creatureKeys(entry.word));
      if (doc) row = bundleRow(doc, entry.count);
    }
    if (!row) {
      unresolved.push(entry.word);
      (entry.ids?.length ? missing : settles).push(entry.word);
      continue;
    }
    const held = rows.find((r) => r.uuid === row.uuid);
    if (held) held.quantity += row.quantity;
    else rows.push(row);
  }
  return { rows, unresolved, missing, settles };
}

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
  const equal = foundry.utils.equals ?? foundry.utils.objectsEqual;
  return (
    held.name === data.name
    && equal(rows(held.system?.itemList), rows(data.system.itemList))
    && (held.system?.description ?? "") === data.system.description
    && equal(held.flags?.[MODULE_ID]?.kit ?? {}, data.flags[MODULE_ID].kit)
  );
}

/** The picture of a set of gear an imported book prints, else the plain one. */
const kitPicture = () => /** @type {{src: string} | null} */ (treasureArt({ side: "texture", kind: "gear-kit" }))?.src ?? DEFAULT_IMG.ITEM;

/**
 * Give a held kit its picture while it still wears the plain one.
 * @param {unknown} held
 * @param {string} img
 */
async function wearPicture(held, img) {
  const kit = /** @type {{img: string, update: (data: object) => Promise<unknown>} | null | undefined} */ (held);
  if (kit && kit.img !== img && kit.img === DEFAULT_IMG.ITEM) await kit.update({ img });
}

/**
 * Mint (or bring up to date) one bundle per kit spec. GM only; never throws
 * for one spec or for the library read, so a refusal costs that kit and no
 * template. A held bundle is left as the Judge has it (`suits` is theirs to
 * edit) except that a word it was waiting on is linked once its item exists;
 * under a repair (`rewrite`) it is written to what the import makes.
 * @param {object[]} specs `kitPresets`' return
 * @param {{rewrite?: boolean}} [opts] whether a repair is writing the template
 * @returns {Promise<{created: string[], updated: string[], unresolved: string[], missing: string[], settles: string[]}>}
 *   bundle names, and `"<bundle>: <word>"` for each word no library item answered, split as `resolveByIds` splits them
 */
export async function mintKitBundles(specs, { rewrite = false } = {}) {
  const report = { created: [], updated: [], unresolved: [], missing: [], settles: [] };
  const left = (name, looked) => {
    for (const key of ["unresolved", "missing", "settles"]) for (const word of looked[key]) report[key].push(`${name}: ${word}`);
  };
  if (!specs?.length || !game.user?.isGM) return report;
  let find = null;
  // The library's names are read only where a word may be found by name: a word with no `ids`, or a `byName` one.
  // A library that cannot be read costs the words found by name and no kit that mints by id.
  if (specs.some((spec) => (spec.words ?? []).some((w) => !Array.isArray(w.ids) || w.byName))) {
    try {
      find = physicalNamed(await libraryNameIndex());
    } catch (error) {
      // A read that threw is a fault: the notice reaches the console as one, and the error's own detail follows.
      notifyFault("warn", `${MODULE_ID} | ${game.i18n.localize(`${LANG_PREFIX}.kits.libraryUnread`)}`);
      console.debug(`${MODULE_ID} | the kit library read threw`, error);
    }
  }
  const resolveWords = (words) => resolveByIds(words, find);
  const folders = new Map();
  const img = kitPicture();
  for (const spec of specs) {
    try {
      const resolved = await resolveWords(spec.words);
      const { rows, unresolved } = resolved;
      // A spec with neither a name nor a label (its label positions read nothing) is named by its variant alone.
      const name = spec.name || (spec.label ? game.i18n.format(`${LANG_PREFIX}.kits.name`, { variant: spec.variant, kit: spec.label }) : spec.variant);
      const data = kitBundleData(spec, rows, { name, img, escape: escapeText, unresolved });
      const held = await importedItem(spec.id);
      await wearPicture(held, img);
      if (held && rewrite) {
        left(name, resolved);
        if (sameBundle(held, data)) continue;
        await held.update({
          "name": data.name,
          "system.itemList": data.system.itemList,
          "system.description": data.system.description,
          [`flags.${MODULE_ID}.kit`]: data.flags[MODULE_ID].kit,
        });
        report.updated.push(name);
        continue;
      }
      if (held) {
        // A held bundle may carry a Judge's edit: only the words it was left
        // waiting on are looked for again, and a row found is added to it.
        const waiting = new Set(held.flags?.[MODULE_ID]?.kit?.unresolved);
        if (!waiting.size) continue;
        const list = (held.system?.itemList ?? []).map((r) => foundry.utils.deepClone(r));
        const looked = await resolveWords(spec.words.filter((w) => waiting.has(w.word)));
        left(name, looked);
        const have = new Set(list.map((r) => r.uuid));
        const added = looked.rows.filter((r) => !have.has(r.uuid));
        if (!added.length) continue;
        await held.update({ "system.itemList": [...list, ...added], [`flags.${MODULE_ID}.kit.unresolved`]: looked.unresolved });
        report.updated.push(name);
        continue;
      }
      left(name, resolved);
      const line = lineOfClaim(spec.id, spec.book ?? KIT_BOOK);
      if (!folders.has(line)) folders.set(line, ensureFolderPath("Item", [game.i18n.localize(`${LANG_PREFIX}.kits.folder`)], line));
      const folder = (await folders.get(line))?.id ?? null;
      const made = await claimImport(spec.id, () => createDoc(Item, { ...data, folder }));
      if (made) report.created.push(name);
    } catch (error) {
      notifyFault("error", notice("kitFailed", { id: spec.id, error: error?.message ?? error }));
    }
  }
  // Both lists are the Judge's to act on, so each is a notice that keeps off the console; the words themselves go to the debug log.
  if (report.missing.length) {
    notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.kits.missing`, { n: report.missing.length })}`);
    console.debug(`${MODULE_ID} | kit words with no library item: ${report.missing.join("; ")}`);
  }
  if (report.settles.length) {
    notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.kits.settles`, { n: report.settles.length })}`);
    console.debug(`${MODULE_ID} | kit words the Judge settles on the bundle by hand: ${report.settles.join("; ")}`);
  }
  return report;
}
