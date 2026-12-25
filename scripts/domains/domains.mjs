/* global game, Actor, CONST, foundry */
/**
 * Domains, asked of the world: which domain holds a place, which ones a
 * character rules, which ones answer to a liege — and the writers for what a
 * domain's sheet cannot simply type in: the liege and the holdings, because
 * each must be checked against every other domain, and the two that make a
 * document (a vassal row promoted to a domain, a settlement founded). Each
 * writer asks Foundry's own answer for the seat: ownership of the document it
 * writes, and the right to create actors where it makes one. The pure half is
 * `domain-logic.mjs`.
 */
import { DOMAIN_TYPE, LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import {
  domainHolding, domainRecord, figure, holdConflict, ledgerOf, normalizeHolding, peasantFamiliesOf, promoteVassalRow,
  urbanFamiliesOf,
} from "./domain-logic.mjs";
import { ancestorUuids, indexPlaces, wouldCycle as indexWouldCycle } from "../lib/place-logic.mjs";
import { loadIds, packDocsWhere } from "../lib/library.mjs";
import { rowsOf } from "../lib/sheet-rows.mjs";
import { allPlaces, placePackOf } from "../lib/place.mjs";
import { docOf } from "../lib/util.mjs";
import { LOCATION_TYPE } from "../location/constants.mjs";

/** The picture a founded settlement is made with: core's village. */
const SETTLEMENT_IMG = "icons/svg/village.svg";

/**
 * What a document the seat creates carries so the seat owns it: nothing for a
 * Judge, who owns everything, and the creator as its OWNER for any other seat,
 * stated outright so it does not rest on core's default for a creator.
 */
export const creatorOwns = () => (game.user.isGM ? {} : { ownership: { [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER } });

/** Is this document a domain actor? */
export const isDomain = (doc) => doc?.documentName === "Actor" && doc?.type === DOMAIN_TYPE;

/**
 * Every domain in the world. Compendium domains are not consulted: a realm is the world's.
 * @returns {Actor.Implementation[]}
 */
export function allDomains() {
  return (game.actors ?? []).filter((a) => a.type === DOMAIN_TYPE);
}

const uuidOf = (docOrUuid) => (typeof docOrUuid === "string" ? docOrUuid : (docOrUuid?.uuid ?? ""));

/** Is this place held by any domain in the world? The empty-location prune asks this before it deletes. */
export function holdsPlace(placeOrUuid) {
  const uuid = uuidOf(placeOrUuid);
  return Boolean(uuid) && allDomains().some((d) => d.system.holdsPlace(uuid));
}

/** The domains holding exactly this place — normally one. */
export function domainsHolding(placeOrUuid) {
  const uuid = uuidOf(placeOrUuid);
  return uuid ? allDomains().filter((d) => d.system.holdsPlace(uuid)) : [];
}

/**
 * The domain a place belongs to: the one holding it, else the one holding the
 * nearest place it stands inside. A town held by a barony answers for every
 * inn in it. Null where no domain holds the place or anything around it.
 * Synchronous: a place whose family is in a compendium not yet indexed reads
 * short until it is, so an async caller awaits `placesReady(place)` first.
 */
export function domainOf(place) {
  const uuid = uuidOf(place);
  if (!uuid) return null;
  const doc = typeof place === "string" ? docOf(place) : place;
  const nodes = allPlaces({ pack: placePackOf(doc) });
  const chain = [uuid, ...ancestorUuids(uuid, indexPlaces(nodes))];
  const domains = allDomains();
  const found = domainHolding(domains.map(domainRecord), chain);
  return found ? domains.find((d) => d.uuid === found.uuid) ?? null : null;
}

/**
 * The domains this actor rules.
 * @returns {Actor.Implementation[]}
 */
export function domainsRuledBy(actorOrUuid) {
  const uuid = uuidOf(actorOrUuid);
  return uuid ? allDomains().filter((d) => d.system.rulerUuid === uuid) : [];
}

/** The domains the compendium holds that this compendium domain's own pack has loaded; none for a world domain. */
const shelfDomainsOf = (domain) => (domain?.pack ? (domain.collection?.contents ?? []).filter(isDomain) : []);

/**
 * The vassal domains that name this one as their liege: the world's, and for a
 * domain that lives in a compendium the ones its own pack holds (`shelfRealmReady`
 * loads them). A realm is the world's otherwise, and `allDomains` stays so.
 */
export function vassalsOf(domainOrUuid) {
  const uuid = uuidOf(domainOrUuid);
  if (!uuid) return [];
  const domain = typeof domainOrUuid === "string" ? docOf(domainOrUuid) : domainOrUuid;
  return [...allDomains(), ...shelfDomainsOf(domain)].filter((d) => d.system.parentUuid === uuid);
}

/**
 * Loads what a compendium domain's sheet reads synchronously: the pack's other
 * domains, for its vassals, and the places it and they hold, for their families.
 * A pack document answers `fromUuidSync` whole only once loaded; until then it
 * is an index row with no `system`. Resolves at once for a world domain, and
 * never rejects: what cannot be loaded reads as it did before.
 * @param {Actor} domain
 */
export async function shelfRealmReady(domain) {
  if (!domain?.pack || !domain.collection) return;
  try {
    await packDocsWhere([domain.collection], (row) => row.type === DOMAIN_TYPE);
    const byPack = new Map();
    for (const d of [domain, ...vassalsOf(domain)]) {
      for (const { uuid } of rowsOf(d.system.holdings)) {
        const { collection, id } = (uuid && foundry.utils.parseUuid(uuid)) || {};
        if (id && typeof collection?.getIndex === "function") byPack.set(collection, [...(byPack.get(collection) ?? []), id]);
      }
    }
    await Promise.all([...byPack].map(([pack, ids]) => loadIds(pack, ids).catch(() => [])));
  } catch (error) {
    console.warn(`${MODULE_ID} | domain shelf: the realm could not be loaded`, error);
  }
}

/**
 * The vassal domains of this one that the seat may see (limited or better;
 * every one for the Judge), for a list that names them.
 */
export function seenVassalsOf(domainOrUuid) {
  return vassalsOf(domainOrUuid).filter((d) => d.testUserPermission(game.user, "LIMITED"));
}

/**
 * The name of a domain's ruler: the linked actor's current name, else the
 * record's own word for a ruler with no actor (a link to an actor that is gone
 * falls to the record's word). The one reader every surface that names the
 * ruler goes through.
 */
export function rulerNameOf(domain) {
  return docOf(domain?.system?.rulerUuid)?.name || domain?.system?.rulerName || "";
}

/** The name of a domain's liege, read as `rulerNameOf` reads the ruler's: the linked domain's current name, else the record's word. */
export function liegeNameOf(domain) {
  return docOf(domain?.system?.parentUuid)?.name || domain?.system?.liegeName || "";
}

/** The liege domain of this one, or null where it has none or the liege is gone. */
export function liegeOf(domain) {
  const doc = docOf(domain?.system?.parentUuid);
  return isDomain(doc) ? doc : null;
}

/** Would making `liege` this domain's liege close a loop? */
export function wouldCycle(domain, liege) {
  const index = indexPlaces(allDomains().map(domainRecord));
  return indexWouldCycle(uuidOf(domain), uuidOf(liege), index);
}

/**
 * Set or clear a domain's liege. The write is on `domain`, the vassal, so the
 * seat must own that one; the liege is only read. A liege that would make the
 * domain its own overlord is refused. The record's word for the liege follows
 * the link: it is written with a liege and blanked with none, since a name left
 * behind would still make the domain answer to a liege.
 * @returns {Promise<{ok: boolean, reason?: "notOwner"|"cycle"|"notDomain"}>}
 */
export async function setLiege(domain, liege) {
  if (!isDomain(domain)) return { ok: false, reason: "notDomain" };
  if (!domain.isOwner) return { ok: false, reason: "notOwner" };
  if (liege && !isDomain(liege)) return { ok: false, reason: "notDomain" };
  if (liege && wouldCycle(domain, liege)) return { ok: false, reason: "cycle" };
  await domain.update({ "system.parentUuid": liege?.uuid ?? "", "system.liegeName": liege?.name ?? "" });
  return { ok: true };
}

/** Is a row holding this place one the seat is shown? Every row is the Judge's; a hidden one is no one else's. */
const shownHolding = (domain, placeUuid) => game.user.isGM || rowsOf(domain.system.holdings).some((r) => r?.uuid === placeUuid && !r?.hidden);

/**
 * Hold a place, on a domain the seat owns. A place this domain already holds
 * is a no-op; one another domain holds is refused, because a settlement counted
 * in two domains is two sets of the same families. The Judge's seat is told
 * which domain holds it (`other`); any other seat is not, since the row that
 * holds it may be one that seat is not shown, and a place this domain holds
 * only by such a row is refused the same way.
 * @param {object} [row] the holding row's other fields: `{role, investmentGp, note, hidden}`
 * @returns {Promise<{ok: boolean, reason?: "notOwner"|"held"|"heldElsewhere"|"notDomain", other?: Actor}>}
 */
export async function hold(domain, place, row = {}) {
  if (!isDomain(domain) || !place?.uuid) return { ok: false, reason: "notDomain" };
  if (!domain.isOwner) return { ok: false, reason: "notOwner" };
  if (domain.system.holdsPlace(place.uuid)) {
    // A row this seat is not shown is not admitted to, in the words for a place held elsewhere.
    return shownHolding(domain, place.uuid) ? { ok: false, reason: "held" } : { ok: false, reason: "heldElsewhere" };
  }
  const conflict = holdConflict(allDomains().map(domainRecord), domain.uuid, place.uuid);
  if (conflict) return { ok: false, reason: "heldElsewhere", ...(game.user.isGM ? { other: docOf(conflict.uuid) } : {}) };
  const role = row.role ?? (place.system?.market ? "settlement" : "other");
  const rows = rowsOf(domain.system.holdings).map((r) => r?.toObject?.() ?? r);
  await domain.update({
    "system.holdings": [...rows, normalizeHolding({ ...row, role, uuid: place.uuid, name: place.name ?? "" }, () => foundry.utils.randomID())],
  });
  return { ok: true };
}

/** Let go of a place, on a domain the seat owns. False where nothing was released. */
export async function release(domain, placeUuid) {
  if (!isDomain(domain) || !placeUuid || !domain.isOwner) return false;
  const rows = rowsOf(domain.system.holdings).map((r) => r?.toObject?.() ?? r);
  // A row this seat is not shown is neither released nor admitted to.
  const kept = rows.filter((r) => r.uuid !== placeUuid || (!game.user.isGM && r.hidden));
  if (kept.length === rows.length) return false;
  await domain.update({ "system.holdings": kept });
  return true;
}

/**
 * Promote one of a liege's vassal rows to a domain of its own: a domain actor
 * answering to the liege, carrying what the row said (`promoteVassalRow`), and
 * the row deleted, because a vassal is an actor or a row, never both. The
 * seat must own the liege and be allowed to create actors. The row goes only
 * once the new domain exists.
 * @param {(key: string) => string} [label] names a figure the record has no field for, in its notes
 * @returns {Promise<{ok: boolean, domain?: Actor, reason?: "notOwner"|"noCreate"|"notDomain"|"noRow"|"notCreated"}>}
 */
export async function promoteVassal(liege, rowId, { label } = {}) {
  if (!isDomain(liege)) return { ok: false, reason: "notDomain" };
  if (!liege.isOwner) return { ok: false, reason: "notOwner" };
  if (!game.user.can("ACTOR_CREATE")) return { ok: false, reason: "noCreate" };
  const rows = rowsOf(liege.system.vassalRows).map((r) => r?.toObject?.() ?? r);
  const row = rows.find((r) => r.id === rowId);
  if (!row) return { ok: false, reason: "noRow" };
  const { name, system } = promoteVassalRow(row, { liegeUuid: liege.uuid, label });
  const domain = await Actor.create({
    name: name || game.i18n.localize(`${LANG_PREFIX}.sheet.unnamed`),
    type: DOMAIN_TYPE,
    folder: liege.folder?.id ?? null,
    // The realm it heads is planned from the families the row gave it.
    system: /** @type {object} */ ({ ...system, realm: { families: /** @type {number | null} */ (row.realmFamilies) } }),
    ...creatorOwns(),
  });
  if (!domain) return { ok: false, reason: "notCreated" };
  await liege.update({ "system.vassalRows": rows.filter((r) => r.id !== rowId) });
  return { ok: true, domain };
}

/**
 * Found a settlement for a domain: a world location with a market, held by
 * the domain at once as a settlement. The seat must own the domain and be
 * allowed to create actors.
 * @param {unknown} domain a domain
 * @param {{name?: string, market?: object | null}} [given] `market` is the market to give it; the location model's empty one where omitted
 * @returns {Promise<{ok: boolean, place?: Actor, reason?: string, other?: Actor}>} `hold`'s refusal where the hold fails
 */
export async function foundSettlement(domain, { name = "", market = null } = {}) {
  /** @type {object} */
  const marketData = market ?? (await import("../location/data/location-data.mjs")).emptyMarket();
  return foundPlace(/** @type {Actor} */ (domain), { name: name || game.i18n.localize(`${LANG_PREFIX}.sheet.newSettlement`), role: "settlement", img: SETTLEMENT_IMG, system: { market: marketData } });
}

/**
 * Make a place and hold it for a domain at once, with the refusals of `foundSettlement`.
 * @param {Actor} domain
 * @param {{name: string, role: string, img: string, system?: object}} place
 * @returns {Promise<{ok: boolean, place?: Actor, reason?: string, other?: Actor}>}
 */
export async function foundPlace(domain, { name, role, img, system = {} }) {
  if (!isDomain(domain)) return { ok: false, reason: "notDomain" };
  if (!domain.isOwner) return { ok: false, reason: "notOwner" };
  if (!game.user.can("ACTOR_CREATE")) return { ok: false, reason: "noCreate" };
  const place = await Actor.create(/** @type {never} */ ({ name, type: LOCATION_TYPE, img, system, ...creatorOwns() }));
  if (!place) return { ok: false, reason: "notCreated" };
  const held = await hold(domain, place, { role });
  return held.ok ? { ok: true, place } : { ...held, place };
}

/** A placed settlement's urban families, off its place's market; null where nobody has entered them. */
export function placeFamilies(uuid) {
  const families = docOf(uuid)?.system?.market?.urbanFamilies;
  return families === undefined ? null : families;
}

/**
 * A domain's families: peasant from its territory, urban from the
 * settlements it holds, with how many settlements give no figure. A seat that
 * is not the Judge's is not shown a hidden holding, so its sums leave that
 * row out, and its figure and the Judge's differ by it.
 * @returns {{peasant: number, urban: number, urbanUnknown: number}}
 */
export function familiesOf(domain) {
  const held = rowsOf(domain?.system?.holdings).filter((row) => game.user?.isGM || !row?.hidden);
  const urban = urbanFamiliesOf(held, placeFamilies);
  return { peasant: peasantFamiliesOf(domain?.system?.territory), urban: urban.total, urbanUnknown: urban.unknown };
}

/** The domain's month as its record states it (`domain-logic.mjs` `ledgerOf`), over the vassals the seat may see and `familiesOf`'s families. */
export function ledgerFor(domain) {
  const families = familiesOf(domain);
  return ledgerOf(domain?.system, {
    families: { peasant: families.peasant, urban: families.urbanUnknown ? null : families.urban },
    vassalDomains: seenVassalsOf(domain).map((d) => ({ tributeGp: figure(d.system.tributeGp) })),
  });
}
