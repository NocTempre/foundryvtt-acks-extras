// @ts-check
/* global game */
/**
 * Which senate a domain's realm answers to, and what that brings the domain (RR
 * 355). Its own small file, so that the domains can ask it without the sheet.
 */
import { FACTION_TYPE } from "./constants.mjs";
import { optTable } from "../lib/tables.mjs";
import { wholeDoc } from "../lib/util.mjs";
import { monthStart } from "../lib/world-time.mjs";

/** @typedef {import("./senate-logic.mjs").Petition} Petition */
/** @typedef {{system: {kind: string, senate: {realmUuid: string, state: string}, petitions: Petition[]}}} SenateLike */

/** The kind of organisation that is a senate. */
export const SENATE_KIND = "senate";

/**
 * The senate that sits over a domain: one named for it, or for a lord above it. A senate in dispute or given up brings nothing.
 * @param {{uuid: string, system: {parentUuid: string}}} domain
 * @returns {SenateLike | null}
 */
export function sittingSenateOf(domain) {
  /** @type {Set<string>} */
  const realm = new Set();
  /** @type {typeof domain | null} */
  let at = domain;
  while (at && !realm.has(at.uuid)) {
    realm.add(at.uuid);
    at = /** @type {typeof domain | null} */ (wholeDoc(at.system.parentUuid));
  }
  const found = game.actors.find((actor) => {
    if (/** @type {string} */ (actor.type) !== FACTION_TYPE) return false;
    const { system } = /** @type {SenateLike} */ (/** @type {unknown} */ (actor));
    return system.kind === SENATE_KIND && system.senate.state === "sitting" && realm.has(system.senate.realmUuid);
  });
  return /** @type {SenateLike | null} */ (/** @type {unknown} */ (found ?? null));
}

/**
 * What a sitting senate adds to the base morale of each domain of its realm; null with none, or with the figure not imported.
 * @param {Parameters<typeof sittingSenateOf>[0]} domain
 * @returns {number | null}
 */
export function senateMorale(domain) {
  const { baseMorale = null } = /** @type {{baseMorale?: number | null}} */ (optTable("senate", "figures") ?? {});
  return baseMorale !== null && sittingSenateOf(domain) ? baseMorale : null;
}

/**
 * Whether the senate over a domain consented this month to a duty being asked, which lets one more go untested.
 * @param {Parameters<typeof sittingSenateOf>[0]} domain
 * @returns {boolean}
 */
export function senateGrantsDuty(domain) {
  const month = monthStart(game.time.worldTime);
  return sittingSenateOf(domain)?.system.petitions.some((row) => row.kind === "duty" && row.outcome === "passed" && row.at !== null && monthStart(row.at) === month) ?? false;
}
