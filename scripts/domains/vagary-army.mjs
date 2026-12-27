// @ts-check
/**
 * Whose troops a vagary touches: a ruler's armies as one, an army on its own,
 * and the kind of realm either belongs to, which sizes what comes. The troops
 * are the `army` contract's (docs/lib/API.md); without it nobody is on record.
 */
import { armies } from "./vagary-acts.mjs";
import { domainsRuledBy } from "./domains.mjs";
import { realmFamilies } from "./month.mjs";
import { recordOf } from "./vagary-throw.mjs";
import { worldGroups } from "../lib/group-logic.mjs";
import { wholeDoc } from "../lib/util.mjs";

/** @typedef {import("./vagary-acts.mjs").Army} Army */
/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {{employerUuid?: string, officerUuid?: string, parentGroupUuid?: string}} UnitFields */

/** @type {(group: Actor.Stored) => UnitFields} */
const unitOf = (group) => /** @type {{unit?: UnitFields}} */ (/** @type {unknown} */ (group.system)).unit ?? {};

/** @type {Army} */
const NONE = Object.freeze({ leader: null, commanders: [], units: [] });

/** @type {(group: Actor.Stored | null) => Army} an army as its keeper reads it, empty where there is none */
export const armyAt = (group) => (group ? armies()?.armyOf(group) : null) ?? NONE;

/** @type {(actor: string) => Actor.Stored[]} the armies somebody leads or pays, each once and none inside another */
const armiesUnder = (uuid) => /** @type {Actor.Stored[]} */ (worldGroups()).filter((group) => {
  const { employerUuid, officerUuid, parentGroupUuid } = unitOf(group);
  return !parentGroupUuid && (employerUuid === uuid || officerUuid === uuid);
});

/**
 * Every army of a domain's ruler, read as one.
 * @param {DomainActor} domain
 * @returns {Army}
 */
export function armyOfDomain({ system: { rulerUuid } }) {
  if (!rulerUuid) return NONE;
  const held = armiesUnder(rulerUuid).map(armyAt);
  return { leader: /** @type {Actor.Stored | null} */ (wholeDoc(rulerUuid)), commanders: held.flatMap(({ commanders }) => commanders), units: held.flatMap(({ units }) => units) };
}

/** @type {(domain: DomainActor) => boolean} Whether an army of a domain's ruler is out of its garrison. */
export const atWar = ({ system: { rulerUuid } }) => rulerUuid !== "" && armiesUnder(rulerUuid).some((group) => recordOf(group).where !== "garrison");

/** The kind of realm a domain is, as the sheet says it. */
export const realmKindOf = (/** @type {DomainActor | null} */ domain) => /** @type {{system: {realm?: {kind?: string}}} | null} */ (/** @type {unknown} */ (domain))?.system.realm?.kind ?? "";

/** @type {(leader: Actor.Stored | null) => DomainActor | null} The largest domain a leader rules, null where they rule none. */
export function domainOfLeader(leader) {
  const ruled = leader ? /** @type {DomainActor[]} */ (/** @type {unknown} */ (domainsRuledBy(leader.uuid))) : [];
  return ruled.toSorted((a, b) => realmFamilies(b) - realmFamilies(a))[0] ?? null;
}

/** @type {(group: Actor.Stored) => Actor.Stored | null} Who leads a group: its army's leader, its officer, or whoever pays it. */
export function leaderOf(group) {
  const { officerUuid, employerUuid } = unitOf(group);
  return armyAt(group).leader ?? /** @type {Actor.Stored | null} */ (wholeDoc([officerUuid, employerUuid].find(Boolean) ?? ""));
}
