// @ts-check
/* global foundry */
/**
 * A stronghold's structures: the `acks-extras.structure` Items a domain holds.
 * Every reader of the domain asks `system.structures`, which `structuresOf`
 * answers as plain rows; every writer hands such rows back to `writeStructures`.
 */
import { STRUCTURE_IMG, STRUCTURE_TYPE } from "./constants.mjs";
import { normalizeStructure } from "./domain-logic.mjs";

/** @typedef {ReturnType<typeof normalizeStructure>} Structure one structure as a row: its item's id and name beside its figures */
/** @typedef {{id: string, name: string, type?: string, img: string | null, system: object}} StructureItem */
/** @typedef {{items: Iterable<object>}} Holder */
/** @typedef {{updateEmbeddedDocuments: (type: "Item", changes: never[]) => Promise<unknown>, createEmbeddedDocuments: (type: "Item", data: never[]) => Promise<unknown>}} Writable */

/** Whether a document is a structure. */
export const isStructure = (/** @type {{type?: string | undefined} | null | undefined} */ doc) => doc?.type === STRUCTURE_TYPE;

/** The structure items a domain holds, in the order a hand sorted them. */
export const structureItems = (/** @type {Holder} */ { items }) => /** @type {StructureItem[]} */ ([...items]).filter(isStructure);

/**
 * The structures a domain holds, as rows.
 * @param {Holder | null} domain null for a record no actor holds
 * @returns {Structure[]}
 */
export const structuresOf = (domain) => structureItems(domain ?? { items: [] }).map(({ id, name, system }) => normalizeStructure({ ...system, id, name }));

/** The structures the domain of a data model holds. */
export const structuresIn = (/** @type {{parent: Holder | null}} */ { parent }) => structuresOf(parent);

/**
 * A domain's whole record as plain data, its structures among the lists.
 * @param {Holder & {toObject: () => {system: object}}} domain
 */
export const recordOf = (domain) => ({ ...domain.toObject().system, structures: structuresOf(domain) });

/**
 * The creation data of the item a row stands for. A row's id is the item's where it can be one.
 * @param {Partial<Structure>} row
 */
export function structureData(row) {
  const { id, name, ...system } = normalizeStructure(row, () => "");
  return { ...(foundry.data.validators.isValidId(id) ? { _id: id } : {}), name, type: STRUCTURE_TYPE, img: STRUCTURE_IMG, system };
}

/** Raise structures on a domain. */
export const addStructures = (/** @type {Writable} */ domain, /** @type {Partial<Structure>[]} */ rows) => domain.createEmbeddedDocuments("Item", /** @type {never[]} */ (rows.map(structureData)));

/**
 * Write rows over the structures a domain holds: one whose id it holds is changed where it differs, any other is made. None is taken away.
 * @param {Holder & Writable} domain
 * @param {readonly Structure[]} rows
 */
export async function writeStructures(domain, rows) {
  const held = new Map(structuresOf(domain).map((row) => [row.id, row]));
  const changes = rows.flatMap((row) => {
    const was = held.get(row.id);
    if (!was) return [];
    const { id: _id, name, ...figures } = row;
    const system = Object.fromEntries(Object.entries(figures).filter(([key, value]) => value !== /** @type {Record<string, unknown>} */ (was)[key]));
    if (name === was.name && Object.keys(system).length === 0) return [];
    return [{ _id, name, system }];
  });
  const fresh = rows.filter(({ id }) => !held.has(id));
  if (changes.length > 0) await domain.updateEmbeddedDocuments("Item", /** @type {never[]} */ (changes));
  if (fresh.length > 0) await addStructures(domain, fresh);
}
