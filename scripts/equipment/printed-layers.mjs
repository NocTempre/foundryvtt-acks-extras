/* global game, ui */
/**
 * The figures a masterwork tier applies and the masterwork a weapon's rolls
 * read, from the variation documents the importer mints for them.
 *
 * A silver plating and a masterwork tier are variations an item holds
 * (`config.SILVER`, `config.MASTERWORK` name their keys); what a tier is worth
 * is the library's variation document for its key, summed by the same rule an
 * applied variation is (`variations.mjs` `sumDeltas`). A world that has not
 * imported the document has no figure: every read answers null and the tier
 * cannot be picked. A document that exists but carries nothing in any slot
 * counts as not imported, since a variation whose figures did not read has only
 * the schema's neutral defaults.
 *
 * A figure's provenance is the document it was read from: the page its import
 * stamp names, "by hand" where the document was typed in, or "edited by hand"
 * where a Judge changed the figures the import stamped as read.
 */
import { libraryHeld, libraryDocsWhere, cookbookId, itemCite } from "../lib/library.mjs";
import { containedIn, capacityOf, contentsIn, isContainer } from "../lib/item-model.mjs";
import { MODULE_ID, VARIATION_ITEM_TYPE } from "./constants.mjs";
import { MASTERWORK } from "./config.mjs";
import { sumDeltas, definitionFrom, entryOf, familyOf } from "./variations.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** The key family the masterwork variations share. */
const MASTERWORK_FAMILY = "masterwork";

/**
 * Is this row a variation a Judge may apply: not the description a class kit minted (`templatePart`), which stands for an item?
 * @param {{type?: string, flags?: Record<string, Record<string, unknown> | undefined>}} row
 * @returns {boolean}
 */
export const isLibraryVariation = (row) => row.type === VARIATION_ITEM_TYPE && !row.flags?.[MODULE_ID]?.templatePart;

/**
 * The library's variation documents the shelves hold now, answered
 * synchronously (`libraryHeld`): a variation a shelf does not hold is loaded by
 * id in the background and `redraw` (a window, or a function) re-renders once
 * it has landed. The answer carries `pending` and `failed`; a reader that
 * would state a figure as absent checks them first.
 */
export const heldVariations = (redraw = null) => libraryHeld("Item", isLibraryVariation, { redraw });

/**
 * The library's variation document carrying `key`, or null. A variation
 * applied to an item is a document in the same collection and is not the
 * library's published copy, so contained ones are skipped. `items` is the
 * library documents it searches: a list a caller has read with `heldVariations`
 * or `libraryVariations`, or, left out, the ones the shelves hold now.
 */
export function libraryVariation(key, items = heldVariations()) {
  if (!key) return null;
  return items.find((i) => i.type === VARIATION_ITEM_TYPE && i.system?.key === key && !containedIn(i)) ?? null;
}

/**
 * Every library variation document, read by type from the shelves' indexes
 * (`libraryDocsWhere`) with no whole-shelf load, and held by the shelves
 * afterwards, so the synchronous figure readers below find them. The list is
 * what a caller hands those readers as `items` where it must not depend on the
 * shelf still holding them. An action that reads a figure awaits this first:
 * Foundry drops a shelf's documents after it idles, and a figure read from an
 * evicted shelf reads as not imported.
 */
export const libraryVariations = () => libraryDocsWhere("Item", isLibraryVariation);

/**
 * The library's variation document carrying `key`, read afresh for an action
 * that is about to apply it, or null after the Judge is told why there is none:
 * the document is not imported (`cite` is the page the figure prints on), or a
 * shelf could not be read, which cannot say it is absent.
 */
export async function libraryVariationOrWarn(key, cite) {
  const library = await libraryVariations();
  const doc = libraryVariation(key, library);
  if (doc) return doc;
  const reason = library.failed?.length ? "ACKS-EQUIPMENT.variations.readFailed" : "ACKS-EQUIPMENT.variations.notImported";
  notifyGuidance("warn", game.i18n.format(reason, { key, cite }));
  return null;
}

/** The page a variation document's import stamp names, or the empty string. */
const citeOfVariation = (doc) => itemCite(doc);

/** A variation's `deltas` and `cost` summed into the slots `sumDeltas` fills, neutral where unstated. */
const slotsOf = ({ deltas = null, cost = null } = {}) => sumDeltas([{ key: "slots" }], () => ({ deltas, cost }));

/** Does a summed variation say anything, in any slot? */
const says = (t) =>
  t.bonus !== 0 || t.damage !== 0 || t.ac !== 0 || t.weight6 !== 0 || t.costAdd !== 0 || t.costMul !== 1 || t.costBaseMul !== 1;

/**
 * Does a minted document hold figures other than the ones its import stamped
 * as read? A document with no stamp has nothing to compare and reads as
 * unedited.
 */
function editedSinceRead(doc) {
  const read = doc?.flags?.[MODULE_ID]?.cookbook?.read;
  if (!read) return false;
  const was = slotsOf(read);
  const now = slotsOf(doc.system ?? {});
  return Object.keys(was).some((slot) => was[slot] !== now[slot]);
}

/**
 * Where a figure was read from: the document's name, the page it cites,
 * whether it was made by hand (carries no import stamp), and whether a Judge
 * edited the figures its import read.
 *
 * @returns {{name: string, cite: string, byHand: boolean, edited: boolean}}
 */
export function sourceOf(doc) {
  const byHand = !cookbookId(doc);
  return { name: String(doc?.name ?? ""), cite: citeOfVariation(doc), byHand, edited: !byHand && editedSinceRead(doc) };
}

/**
 * What a library variation document applies, summed into the delta slots
 * `layerDeltas` uses, with its source; null when the document is absent or
 * says nothing.
 */
function figureOf(key, items) {
  const doc = libraryVariation(key, items);
  const def = doc ? definitionFrom(doc) : null;
  if (!def) return null;
  const total = sumDeltas([entryOf(doc)], (k) => (k === def.key ? def : null));
  return says(total) ? { ...total, source: sourceOf(doc) } : null;
}

/**
 * One masterwork tier's figures (`bonus`, `damage`, `ac`, `weight6`,
 * `costAdd`), or null when the tier is unknown or its document is not
 * imported. `items` is the library documents the variation is found among, as
 * `libraryVariation` takes it; left out, the held variations are read, and
 * an unknown tier reads nothing.
 */
export const masterworkFigure = (tier, items) => figureOf(MASTERWORK[tier], items);

/**
 * The added cost of the variations an item holds, or null where it holds none:
 * `{costAdd}` summed over the variation documents inside it, `costAdd` null
 * where one of them prices by a multiple or states no figure, since a flat sum
 * would then read wrong. A caller that derives an item's apparent worth reads
 * this in place of the default masterwork tier: what the item itself holds is
 * the variation its text states.
 *
 * @param {object} item
 * @returns {{costAdd: number|null}|null}
 */
export function heldCostAdd(item) {
  let held = false;
  let costAdd = 0;
  for (const doc of contentsIn(item)) {
    if (doc.type !== VARIATION_ITEM_TYPE) continue;
    held = true;
    const def = definitionFrom(doc);
    const total = def ? sumDeltas([entryOf(doc)], (k) => (k === def.key ? def : null), { item }) : null;
    if (!total || !says(total) || total.costMul !== 1 || total.costBaseMul !== 1) costAdd = null;
    else if (costAdd !== null) costAdd += total.costAdd;
  }
  return held ? { costAdd } : null;
}

/**
 * The masterwork share of a weapon's bonus on one roll, as lib's attack seam
 * reads an item bonus source (`registerItemBonusSource`): the parts of what core
 * already carries in the weapon's `system.bonus` and damage, so a spell record's
 * buff that names `kw:masterwork` can yield to it or take it back out. `on` is
 * `attack` (the `bonus` figure) or `damage`; any other roll has none.
 *
 * The figures are those of the `masterwork.*` variations the item holds. A
 * figure of zero and an item with none have no part. Each part provides
 * `kw:masterwork` and cites its document the way the sheet's tooltip does.
 *
 * @param {object} item
 * @param {"attack"|"damage"|string} on
 * @returns {{key: string, label: string, value: number, provides: string[], cite: string}[]}
 */
export function masterworkBonusParts(item, on) {
  const field = on === "attack" ? "bonus" : on === "damage" ? "damage" : null;
  if (!field || !item) return [];
  const figures = [];
  // Not `variationItemsOf`: that file imports `properties.mjs`, which imports this one.
  for (const doc of contentsIn(item)) {
    if (doc.type !== VARIATION_ITEM_TYPE || familyOf(Reflect.get(doc.system, "key")) !== MASTERWORK_FAMILY) continue;
    const def = definitionFrom(doc);
    if (!def) continue;
    const total = sumDeltas([entryOf(doc)], (k) => (k === def.key ? def : null), { item });
    if (says(total)) figures.push({ ...total, source: sourceOf(doc) });
  }
  const label = game.i18n.localize("ACKS-EQUIPMENT.props.masterwork");
  return figures.filter((f) => f[field] !== 0).map((f) => ({ key: "masterwork", label, value: f[field], provides: ["kw:masterwork"], cite: provenanceTip(f.source) }));
}

/** The tooltip for a figure: the page it was read from, that it was typed by hand, or that a Judge edited it. */
export function provenanceTip(source) {
  const name = source?.name ?? "";
  if (source?.byHand) return game.i18n.format("ACKS-EQUIPMENT.printed.byHand", { name });
  if (source?.edited) return game.i18n.format("ACKS-EQUIPMENT.printed.editedByHand", { name, cite: source.cite || name });
  if (source?.cite) return game.i18n.format("ACKS-EQUIPMENT.printed.fromPage", { name, cite: source.cite });
  return game.i18n.format("ACKS-EQUIPMENT.printed.fromDocument", { name });
}

/**
 * Where an item's stated capacity came from, shaped for `provenanceTip`: the
 * import stamp's `read.capacity` is the figure the page gave, so a capacity
 * equal to it cites the page, one that differs was edited by hand, and an
 * item whose import read none (or that no import made) was set by hand.
 *
 * @returns {{name: string, cite: string, byHand: boolean, edited: boolean}}
 */
export function capacitySource(item) {
  const stamp = item?.flags?.[MODULE_ID]?.cookbook ?? item?.getFlag?.(MODULE_ID, "cookbook");
  const read = stamp?.read?.capacity;
  const base = { name: String(item?.name ?? ""), cite: String(stamp?.cite ?? "") };
  if (!Number.isFinite(read)) return { ...base, byHand: true, edited: false };
  return { ...base, byHand: false, edited: read !== capacityOf(item) };
}

/**
 * The tooltip of an item's capacity figure: its provenance when one is stated.
 * A container that states none shows a page and nothing else: its own entry's,
 * where its import recorded one, since each container's capacity prints with
 * its entry, and otherwise the gear price grid's. An item that holds nothing has
 * no capacity figure and gets no tooltip.
 */
export function capacityTip(item) {
  if (capacityOf(item) === null) {
    if (!isContainer(item)) return "";
    return capacitySource(item).cite.trim() || game.i18n.localize("ACKS-EQUIPMENT.printed.capacityPage");
  }
  return provenanceTip(capacitySource(item));
}
