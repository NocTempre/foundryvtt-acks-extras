// @ts-check
/**
 * Importing runtime: a domain record's structures, between the rows the page is
 * read into and the items the domain holds.
 */
import { structureData, structuresOf } from "../../domains/structures.mjs";
import { asMinted } from "../refresh.mjs";

/** @typedef {import("../../domains/structures.mjs").Structure} Structure */
/** @typedef {{system: {structures?: Partial<Structure>[]} & Record<string, unknown>}} Built `domainRecordData`'s answer */

/**
 * The structures a domain holds as rows a repair compares with the page's: a held one takes the id of the page's row
 * of its name, since an item made in a repair has an id of its own. None held is no list, which a repair fills.
 * @param {import("../../domains/structures.mjs").Holder} held
 * @param {Built} built
 * @returns {Structure[] | undefined}
 */
export function heldStructures(held, { system: { structures = [] } }) {
  const left = [...structures];
  const rows = structuresOf(held).map((row) => {
    const same = left.findIndex(({ id }) => id === row.id);
    const at = same === -1 ? left.findIndex(({ name }) => name === row.name) : same;
    const [page] = at === -1 ? [] : left.splice(at, 1);
    return { ...row, id: page?.id ?? row.id };
  });
  return rows.length > 0 ? rows : undefined;
}

/**
 * The build with its structures as items. Where a repair left the list out, or the page prints none, it carries no items and the held ones stay.
 * @template {Built} T
 * @param {T} built
 */
export function withStructureItems(built) {
  const { structures = [], ...system } = built.system;
  return { ...built, system, ...(structures.length > 0 ? { items: structures.map((row) => asMinted(structureData(row))) } : {}) };
}
