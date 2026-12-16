/* global game, fromUuid */
/**
 * The shop's sources, read off the world: which ones the Judge has left out,
 * the Item compendiums the catalog lists, and the one resolver every shop
 * action and every delivery takes its item from. The shape is
 * `rules/sources.mjs`.
 *
 * A placement (a purchase, an import order, a commission, a search) is gated:
 * it takes the document its catalog row came from, and only from a source the
 * shop draws on (`listedSource`). A delivery is not: a paid order arrives as
 * the document it was placed for, whatever the shop draws on now
 * (`orderedSource`).
 */
import { CATALOG_EXCLUDED_SETTING, CATALOG_JUDGE_INCLUDED_SETTING } from "../constants.mjs";
import { getSetting } from "../settings.mjs";
import { findGearEntry } from "../../equipment/grant.mjs";
import { variationDataOf } from "../../equipment/variation-items.mjs";
import { openPacks, importedPacks, isJudgeLine } from "../../lib/library.mjs";
import { WORLD_SOURCE, normalizeExcluded, effectiveExcluded, sourceAllowed, sourceOfUuid } from "../rules/sources.mjs";

/** The sources the Judge left out by name, cleaned; none where the setting is unreadable. */
export function storedExcluded() {
  try {
    return normalizeExcluded(getSetting(CATALOG_EXCLUDED_SETTING));
  } catch {
    return [];
  }
}

/** The Judge's library shelves the Judge has ticked into the shop; none where the setting is unreadable. */
export function judgeIncludedSources() {
  try {
    return normalizeExcluded(getSetting(CATALOG_JUDGE_INCLUDED_SETTING));
  } catch {
    return [];
  }
}

/** The collection id of every Item shelf of a Judge's line that exists in this world, whether or not this seat opens it. */
export function judgeShelfKeys() {
  try {
    return importedPacks().filter(({ type, line }) => type === "Item" && isJudgeLine(line)).map(({ pack }) => pack.collection);
  } catch {
    return [];
  }
}

/** The sources the shop leaves out: the Judge's list, and every Judge shelf not ticked in. */
export const excludedSources = () => effectiveExcluded(storedExcluded(), judgeShelfKeys(), judgeIncludedSources());

/** Whether the shop lists the world's own items. */
export const shopListsWorld = (excluded = excludedSources()) => sourceAllowed(WORLD_SOURCE, excluded);

/** The Item compendiums the shop lists on this seat, in `game.packs` order: the order a name's first copy is taken in. */
export function shopPacks(excluded = excludedSources()) {
  return openPacks("Item").filter((p) => sourceAllowed(p.collection, excluded));
}

/** A world or compendium Item's creatable data, address and the plain data of the variations it holds (a compendium's hold none); null for anything else, an embedded item included. */
async function entryOf(uuid) {
  const doc = await fromUuid(uuid).catch(() => null);
  if (!doc || doc.documentName !== "Item" || doc.parent) return null;
  return { data: doc.toObject(), uuid: doc.uuid, inCompendium: Boolean(doc.pack), variations: variationDataOf(doc) };
}

/**
 * The item a shop action names. With `sourceUuid` (what a catalog row
 * carries) it is that document, refused where the uuid names no source or a
 * source the shop leaves out. Without one it is the first item of the name
 * among the sources the shop lists.
 * @param {{sourceUuid?: string, itemName?: string}} named
 * @returns {Promise<{data: object, uuid: string, inCompendium: boolean, variations: object[]}|null>}
 */
export async function listedSource({ sourceUuid = "", itemName = "" } = {}) {
  const excluded = excludedSources();
  if (sourceUuid) return sourceAllowed(sourceOfUuid(sourceUuid), excluded) ? entryOf(sourceUuid) : null;
  return findGearEntry(itemName, { world: shopListsWorld(excluded), pack: (p) => sourceAllowed(p.collection, excluded) });
}

/**
 * The item a paid order delivers: the document it was placed for while it
 * still exists, else the first of its name among the sources the shop lists,
 * else the first of its name anywhere but a Judge shelf the shop leaves out.
 * An order that stores no source has only the name.
 * @param {{sourceUuid?: string, itemName?: string}} order
 * @returns {Promise<{data: object, uuid: string, inCompendium: boolean, variations: object[]}|null>}
 */
export async function orderedSource({ sourceUuid = "", itemName = "" } = {}) {
  const placed = sourceOfUuid(sourceUuid) ? await entryOf(sourceUuid) : null;
  if (placed) return placed;
  const listed = await listedSource({ itemName });
  if (listed) return listed;
  const judgeOut = effectiveExcluded([], judgeShelfKeys(), judgeIncludedSources());
  return findGearEntry(itemName, { pack: (p) => sourceAllowed(p.collection, judgeOut) });
}
