// @ts-check
/**
 * The domains of a world, who holds of whom, and the families under them.
 */
import { MODULE_ID } from "./constants.mjs";
import { docOf, numOrNull, makeLoc } from "./util.mjs";
import { isRecord, rowsOf } from "./sheet-rows.mjs";

/** The domain actor sub-type this feature adds to the system. */
export const DOMAIN_TYPE = `${MODULE_ID}.domain`;

/** Is this document a domain actor? */
export const isDomain = (/** @type {*} */ doc) => doc?.documentName === "Actor" && doc?.type === DOMAIN_TYPE;

/**
 * Every domain in the world. Compendium domains are not consulted: a realm is the world's.
 * @returns {Actor.Implementation[]}
 */
export function allDomains() {
  return (game.actors ?? []).filter((a) => /** @type {*} */ (a.type) === DOMAIN_TYPE);
}

export const uuidOf = (/** @type {*} */ docOrUuid) => (typeof docOrUuid === "string" ? docOrUuid : (docOrUuid?.uuid ?? ""));

/** The domains the compendium holds that this compendium domain's own pack has loaded; none for a world domain. */
const shelfDomainsOf = (/** @type {*} */ domain) => (domain?.pack ? (domain.collection?.contents ?? []).filter(isDomain) : []);

/**
 * The vassal domains that name this one as their liege: the world's, and for a
 * domain that lives in a compendium the ones its own pack holds (`shelfRealmReady`
 * loads them). A realm is the world's otherwise, and `allDomains` stays so.
 * @param {*} domainOrUuid
 */
export function vassalsOf(domainOrUuid) {
  const uuid = uuidOf(domainOrUuid);
  if (!uuid) return [];
  const domain = typeof domainOrUuid === "string" ? docOf(domainOrUuid) : domainOrUuid;
  return [...allDomains(), ...shelfDomainsOf(domain)].filter((d) => d.system.parentUuid === uuid);
}

/**
 * The vassal domains of this one that the seat may see (limited or better;
 * every one for the Judge), for a list that names them.
 * @param {*} domainOrUuid
 */
export function seenVassalsOf(domainOrUuid) {
  return vassalsOf(domainOrUuid).filter((d) => d.testUserPermission(game.user, "LIMITED"));
}

/** A finite number, or null for a blank, a non-number or nothing at all: lib's `numOrNull`. */
export const figure = numOrNull;

/**
 * A whole count of at least zero, or null where `figure` gives none.
 * @param {*} v
 */
export function countOrNull(v) {
  const n = figure(v);
  return n === null ? null : Math.max(0, Math.floor(n));
}

/**
 * Hex labels as a list of non-blank strings, from a list or from text split on commas, semicolons and spaces.
 * @param {*} value
 */
export function labelsOf(value) {
  const raw = Array.isArray(value) || isRecord(value) ? /** @type {(string | number | null)[]} */ (rowsOf(value)) : String(value ?? "").split(/[,;\s]+/);
  return raw.map((s) => String(s ?? "").trim()).filter(Boolean);
}

/**
 * How many hexes the territory covers: a row's labels where it names them,
 * its count where it does not. `unknown` counts the rows that give neither.
 * @param {*} territory
 * @returns {{total: number, unknown: number}}
 */
export function hexCountOf(territory) {
  let total = 0;
  let unknown = 0;
  for (const row of /** @type {*} */ (rowsOf(territory))) {
    const labels = labelsOf(row?.hexLabels);
    const n = labels.length || countOrNull(row?.count);
    if (n === null) unknown += 1;
    else total += n;
  }
  return { total, unknown };
}

/** @typedef {import("../domains/month.mjs").DomainActor} DomainActor */
/** @typedef {import("../domains/month.mjs").DomainSystem} DomainSystem */
/** @typedef {import("../domains/month.mjs").HoldingRow} HoldingRow */
/** @typedef {import("../domains/month-logic.mjs").Settlement} Settlement */
/** @typedef {import("../domains/month-logic.mjs").Tract} Tract */

const MONTH_PREFIX = "ACKS-DOMAINS.month";

export const loc = makeLoc(MONTH_PREFIX);

/**
 * The settlements a domain holds, with the families each place's market or row gives.
 * @param {DomainActor} domain
 * @returns {Settlement[]}
 */
export function settlementsOf(domain) {
  return /** @type {HoldingRow[]} */ (rowsOf(domain.system.holdings)).flatMap((row) => {
    if (row.hidden && !game.user.isGM) return [];
    const place = /** @type {{name: string, system?: {market?: {urbanFamilies?: number | null} | null}} | null} */ (row.uuid ? docOf(row.uuid) : null);
    const families = figure(place?.system?.market?.urbanFamilies ?? row.families);
    if (families === null) return [];
    return [{ id: row.id, name: row.hidden ? loc("hiddenPlace") : place?.name ?? row.name, uuid: place ? row.uuid : "", families, investmentGp: row.investmentGp ?? 0 }];
  });
}

/**
 * The territory as this seat is shown it: an unrevealed land value is blank to a player.
 * @param {DomainActor} domain
 * @returns {Tract[]}
 */
export const tractsOf = (domain) => /** @type {(Tract & {revealed: boolean})[]} */ (rowsOf(domain.system.territory)).map((row) => ({
  families: row.families, count: hexCountOf([row]).total, improvement: row.improvement, landValue: game.user.isGM || row.revealed ? row.landValue : null,
}));

/**
 * The families of a domain and of every vassal under it.
 * @param {DomainActor} domain
 * @param {Set<string>} [seen] the domains already counted
 * @returns {number}
 */
export function realmFamilies(domain, seen = new Set()) {
  if (seen.has(domain.uuid)) return 0;
  seen.add(domain.uuid);
  const own = [...tractsOf(domain), ...settlementsOf(domain)].reduce((n, row) => n + row.families, 0);
  const under = /** @type {DomainActor[]} */ (seenVassalsOf(domain)).reduce((n, vassal) => n + realmFamilies(vassal, seen), 0);
  return own + under + domain.system.vassalRows.reduce((n, row) => n + (rowFamilies(row) ?? 0), 0);
}

/**
 * The realm's families a vassal row records, null where it gives none.
 * @param {DomainSystem["vassalRows"][number]} row
 * @returns {number | null}
 */
export function rowFamilies({ realmFamilies: realm, families }) {
  if (realm !== null) return realm;
  return families.peasant === null && families.urban === null ? null : (families.peasant ?? 0) + (families.urban ?? 0);
}
