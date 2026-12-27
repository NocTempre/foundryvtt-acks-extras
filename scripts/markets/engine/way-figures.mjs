// @ts-check
/**
 * The printed figures the way of a trade route asks for: a vessel's draft and
 * the depth it needs (RR 331), a river's current (RR 330), the price of a road
 * (RR 133) and what each ground does to a pace (RR 272).
 */
import { optTable } from "../../lib/tables.mjs";
import { parseMoneyCp } from "../rules/commissions.mjs";
import { feetOf } from "../rules/route-way.mjs";

/** @typedef {{label?: string, cost?: string, draft?: string, voyageModifier?: string}} PlainRow */

/** @type {(doc: string, table: string) => PlainRow[]} a page's plain table, no rows while it is not imported */
const plainRows = (doc, table) => Object.values(/** @type {Record<string, PlainRow>} */ (optTable(doc, table) ?? {})).filter(({ label }) => label);

/** @type {() => {name: string, draft: number}[]} the vessels the page lists, by draft (RR 331) */
export const printedDrafts = () => plainRows("seaTables", "draft").flatMap(({ label = "", draft }) => {
  const feet = feetOf(draft);
  return feet === null ? [] : [{ name: label, draft: feet }];
}).sort((a, b) => a.draft - b.draft);

/** @type {(vessel: {name: string, system: {draft?: number | null}}) => number | null} the water a vessel draws: its own figure, else the page's for one of its name */
export const draftOf = ({ name, system }) => system.draft ?? printedDrafts().find((row) => row.name.toLowerCase() === name.toLowerCase())?.draft ?? null;

/** @type {() => number | null} how much deeper than a vessel's draft a river must be to be safe (RR 331) */
export const safeFeet = () => /** @type {{safeFeet?: number} | null} */ (optTable("voyages", "river"))?.safeFeet ?? null;

/** @type {(current: string | undefined) => number | null} the miles a day a current is worth (RR 330), null where it or the page is not known */
export function currentShift(current) {
  const row = current ? plainRows("seaTables", "riverCurrent").find(({ label = "" }) => label.toLowerCase() === current) : null;
  const miles = /\d+/u.exec(row?.voyageModifier ?? "")?.[0];
  return miles === undefined ? null : Number(miles);
}

const CP_PER_GP = 100;
/** @type {() => {key: string, label: string, mile: number}[]} the roads the page prices by the mile (RR 133) */
export const printedRoads = () => Object.entries(/** @type {Record<string, PlainRow>} */ (optTable("structures", "roads") ?? {})).flatMap(([key, { label = "", cost }]) => {
  const mile = parseMoneyCp(cost) / CP_PER_GP;
  return mile ? [{ key, label, mile }] : [];
});

/** @type {(ground: string) => number | null} what a ground does to a traveller's pace (RR 272) */
export const groundFactor = (ground) => /** @type {Record<string, number> | null} */ (optTable("travel", "terrainMultipliers"))?.[ground] ?? null;
