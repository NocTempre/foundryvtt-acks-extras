/* global game, foundry, Hooks, ui, Actor */
/**
 * PLACES — nesting, occupancy and stacking over the storage primitive. The
 * document reads and writes around the Foundry-free rules in
 * place-logic.mjs. Three document shapes (a location actor, a foreign
 * storage provider, an equipment container item) reduce to one node through
 * `nodeOf`; nothing downstream knows the difference. See docs/lib/PLACES.md.
 */
import { MODULE_ID } from "./constants.mjs";
import { cookbookId, shelfIndex } from "./library.mjs";
import { bodyCount, liveRows } from "./group-logic.mjs";
import { isContainer } from "./item-model.mjs";
import { coinTotalGC, isProvider, storedItems, storageFlagOf, STORAGE_KEY } from "./storage.mjs";
import {
  LIB_ID,
  OCCUPANT_KIND,
  PLACE_KEY,
  PLACE_KIND,
  ancestorUuids,
  childrenOf,
  depthOf,
  descendantUuids,
  emptyOfPlaces,
  groupOccupants,
  headcount,
  indexPlaces,
  isStacked,
  mergeOccupants,
  placePath,
  planReparent,
  planSplit,
  rollup,
  stackMemberName,
  visibleOccupants,
  wouldCycle,
} from "./place-logic.mjs";
import { inService, isMonsterChassis } from "./actor-read.mjs";
import { packIdOfUuid } from "./summons-logic.mjs";
import { docOf } from "./util.mjs";
import { notifyGuidance } from "./notify.mjs";

// Re-export the Foundry-free half so consumers reach it all through
// `acksLib.places`, while the pure half stays independently Node-importable.
export {
  LIB_ID,
  OCCUPANT_KIND,
  PLACE_KEY,
  PLACE_KIND,
  ancestorUuids,
  childrenOf,
  depthOf,
  descendantUuids,
  emptyOfPlaces,
  groupOccupants,
  headcount,
  indexPlaces,
  isStacked,
  mergeOccupants,
  placePath,
  planReparent,
  planSplit,
  rollup,
  stackMemberName,
  visibleOccupants,
  wouldCycle,
};

/** Hooks other modules key off. Namespaced per the family convention. */
export const PLACE_HOOKS = Object.freeze({
  REPARENTED: "acksLibPlaceReparented",
  OCCUPANT_ADDED: "acksLibPlaceOccupantAdded",
  OCCUPANT_REMOVED: "acksLibPlaceOccupantRemoved",
  SPLIT: "acksLibPlaceSplit",
});

/** The location actor sub-type. Named here, not imported, to keep lib edge-free. */
const LOCATION_TYPE = `${MODULE_ID}.location`;

/** The equipment feature's containment vocabulary — read generically, never imported. */
const CONTAINED_IN = "containedIn";

/* -------------------------------------------- */
/*  Recognising places                           */
/* -------------------------------------------- */

/** Is this actor our location sub-type? */
export const isLocation = (doc) => doc?.documentName === "Actor" && doc?.type === LOCATION_TYPE;

/**
 * Is a new place opened to the table by default? Only where its creation data
 * names no default level and carries no importer stamp. A stamped place is
 * the importer's own write, which lands in the world where its line's
 * compendium cannot open, and keeps core's own default, as every world copy
 * the importer makes does.
 * @param {{ownership?: {default?: number|null}, flags?: object}} data  the creation data
 */
export const placeOpensToTable = (data) => data?.ownership?.default == null && !cookbookId(data);

/**
 * The sub-types whose token marks a body on the map rather than standing for
 * a creature: a place, an organisation, a domain. Named here, not imported,
 * for the same reason as `LOCATION_TYPE`.
 */
const MARKER_TYPES = new Set([LOCATION_TYPE, `${MODULE_ID}.faction`, `${MODULE_ID}.domain`]);

/**
 * Is this actor a marker — a place, an organisation or a domain? A reader
 * that takes a token for a body (an occupant, a sense, a footprint, a party
 * member) leaves a marker's token alone.
 */
export const isMarkerActor = (doc) => doc?.documentName === "Actor" && MARKER_TYPES.has(doc?.type);

/**
 * Is this item something gear can go inside? The shared reading
 * (`item-model.isContainer`), behind an Item-document guard: `isPlace` and
 * `kindOf` take any document, and an Actor carrying a gear flag is not a box.
 */
export const isContainerItem = (doc) => doc?.documentName === "Item" && isContainer(doc);

/** Any document that can hold things: a location, a provider actor, a container. */
export const isPlace = (doc) => isLocation(doc) || isContainerItem(doc) || isProvider(doc);

/**
 * Is this actor DEPLOYED as a place in its own right — a provider set down
 * somewhere (a wagon circled for camp, a ship moored at a quay) rather than
 * one that merely holds goods? A deployed place stands on a map as its own
 * marker, the way a location's token does. The mark is `deployed` on the
 * place flag, beside the parent it was set down under; the vehicles feature
 * writes it.
 */
export const isDeployed = (doc) => isProvider(doc) && Boolean(doc?.getFlag?.(MODULE_ID, PLACE_KEY)?.deployed);

/** The flag key, under `flags.acks-extras`, that marks a location as a ground pile. */
export const GROUND_FLAG = "ground";

/**
 * Is this actor a GROUND PILE — the location a character's container and its
 * contents are set down into (`location/ground.mjs`, the one writer)? A pile is
 * a place that holds goods and has a token, but it is not a point of interest:
 * `location/here.mjs` leaves it out of the places a map offers. Read here, on
 * the `isDeployed` precedent, so lib readers can tell one without the feature.
 */
export const isGroundPile = (doc) => isLocation(doc) && Boolean(doc?.getFlag?.(MODULE_ID, GROUND_FLAG));

/**
 * Is this a pile strewn over the ground it lies on (caltrops), and not goods put down to be kept?
 * @param {unknown} doc
 * @returns {boolean}
 */
export const isScattered = (doc) => isGroundPile(doc) && /** @type {{flags: Record<string, Record<string, {scattered?: boolean}>>}} */ (doc).flags[MODULE_ID]?.[GROUND_FLAG]?.scattered === true;

/** Which of the three a document is, or null when it is not a place at all. */
export function kindOf(doc) {
  if (isLocation(doc)) return PLACE_KIND.LOCATION;
  if (isContainerItem(doc)) return PLACE_KIND.CONTAINER;
  if (isProvider(doc)) return PLACE_KIND.PROVIDER;
  return null;
}

/* -------------------------------------------- */
/*  The reduction                                */
/* -------------------------------------------- */

/**
 * A container item's parent: the container it is nested in, else the actor
 * carrying it. Both are real uuids, so a chest inside a wagon and a chest in a
 * town read identically upstream.
 */
function containerParentUuid(item) {
  const nested = item.getFlag?.(MODULE_ID, CONTAINED_IN);
  if (nested) {
    const sibling = item.parent?.items?.get?.(nested);
    if (sibling) return sibling.uuid;
  }
  // Goods stashed at a place are stamped with whose they are, but they LIVE at
  // the provider — so the carrier is the parent either way.
  return item.parent?.uuid ?? null;
}

/** The parent uuid of any place, read from wherever that place keeps it. */
export function parentUuidOf(doc) {
  if (!doc) return null;
  if (isContainerItem(doc)) return containerParentUuid(doc);
  // A location's own schema field, with the foreign-provider flag as the
  // fallback — so an actor that is BOTH (a location someone also flagged) has
  // one answer, and it is the schema's.
  return doc.system?.parentUuid || doc.getFlag?.(MODULE_ID, PLACE_KEY)?.parentUuid || null;
}

/** How many identical instances this place represents. Always at least 1. */
export function countOf(doc) {
  const raw = doc?.system?.stack?.count ?? doc?.getFlag?.(MODULE_ID, PLACE_KEY)?.count ?? 1;
  const n = Math.floor(Number(raw) || 1);
  return n > 0 ? n : 1;
}

/** Reduce a document to the normalised node the pure rules operate on. */
export function nodeOf(doc) {
  if (!doc) return null;
  const kind = kindOf(doc);
  if (!kind) return null;
  return {
    uuid: doc.uuid,
    parentUuid: parentUuidOf(doc),
    name: doc.name ?? "",
    img: doc.img ?? null,
    kind,
    count: countOf(doc),
  };
}

/**
 * One place node from a compendium INDEX row — its own reduction, since an
 * index row has no `documentName` or `getFlag` for the predicates above to
 * read. Only the two actor-backed kinds can appear here.
 *
 * A location's `system.parentUuid` is read off the row, which is stored source
 * the system has not migrated: the field is declared on the Actor index
 * (location/module.mjs), and a row carries it only once the pack's first client
 * `getIndex()` has run (`packPlaces` starts and reports it).
 */
function packNodeOf(row, uuid) {
  const flag = row?.flags?.[MODULE_ID]?.[PLACE_KEY];
  const isOurs = row?.type === LOCATION_TYPE;
  if (!isOurs && !flag) return null;
  return {
    uuid,
    parentUuid: (isOurs ? row.system?.parentUuid : null) || flag?.parentUuid || null,
    name: row.name ?? "",
    img: row.img ?? null,
    kind: isOurs ? PLACE_KIND.LOCATION : PLACE_KIND.PROVIDER,
    count: Math.max(1, Math.floor(Number(flag?.count) || 1)),
  };
}

/** The compendium a place's family is read from: the pack it lives in, else the one its parent pointer names. */
export const placePackOf = (doc) => doc?.pack ?? packIdOfUuid(doc?.system?.parentUuid);

/**
 * Resolves once the index of the compendium `place` (a document or a uuid)
 * has family in is read, so `allPlaces` and everything that walks a place's
 * ancestors (`domainOf`, `factionsAt`) answer whole afterwards. They stay
 * synchronous and read short on the first ask against an unindexed pack; an
 * async caller that decides or writes on their answer awaits this first, and
 * a window that cannot wait redraws on `allPlaces`' `pending`. A place with no
 * compendium behind it has nothing to wait for. Never rejects.
 * @param {object|string|null} place
 * @returns {Promise<void>}
 */
export async function placesReady(place) {
  const doc = typeof place === "string" ? resolvePlaceSync(place) : place;
  const pack = placePackOf(doc);
  if (pack) await packPlaces(pack).pending;
}

/**
 * The places one compendium holds, read from its index — no fetch on a render
 * path. Scoped to a single pack; see docs/lib/PLACES.md, "Cost".
 *
 * A pack whose index has not been read since the declared fields joined it
 * (`pack.indexed` false) answers its startup rows, which carry no parent or
 * place flag, and its index read is started (`shelfIndex`, one shared read per
 * pack). The answer carries a non-enumerable `pending`, a promise that never
 * rejects and resolves once that read has settled (null when none was
 * started); a caller that can wait awaits it and asks again.
 *
 * @returns {object[] & {pending: Promise<void>|null}}
 */
export function packPlaces(packId) {
  const pack = packId ? game.packs?.get(packId) : null;
  const nodes = [];
  let pending = null;
  if (pack?.documentName === "Actor") {
    if (pack.indexed === false) {
      pending = shelfIndex(pack).then(
        () => undefined,
        (error) => console.warn(`${MODULE_ID} | could not read the index of ${pack.collection}`, error),
      );
    }
    for (const row of pack.index?.values?.() ?? []) {
      const uuid = pack.getUuid?.(row._id) ?? `Compendium.${pack.collection}.Actor.${row._id}`;
      const node = packNodeOf(row, uuid);
      if (node) nodes.push(node);
    }
  }
  return Object.defineProperty(nodes, "pending", { value: pending, enumerable: false });
}

/**
 * Every actor-backed place in the world, as nodes — plus, when a pack is
 * named, the places that pack holds. Container items are excluded (see
 * docs/lib/PLACES.md, "Cost"); pass the viewed document's `pack` so a place
 * living in a compendium sees its own family. The answer carries the pack's
 * non-enumerable `pending` (`packPlaces`).
 *
 * @returns {object[] & {pending: Promise<void>|null}}
 */
export function allPlaces({ pack = null } = {}) {
  const world = (game.actors?.contents ?? []).filter((a) => isLocation(a) || isProvider(a)).map(nodeOf).filter(Boolean);
  if (!pack) return Object.defineProperty(world, "pending", { value: null, enumerable: false });
  const shelf = packPlaces(pack);
  return Object.defineProperty([...world, ...shelf], "pending", { value: shelf.pending, enumerable: false });
}

/** uuid → node over every actor-backed place. Share one per render. */
export const placeIndex = (opts) => indexPlaces(allPlaces(opts));

/**
 * Resolve a place uuid without awaiting — render paths cannot. Handles the
 * embedded-item case (`Actor.x.Item.y`) that storage's actor-only resolver does
 * not, since a container item is a place.
 */
export function resolvePlaceSync(uuid) {
  if (typeof uuid !== "string") return null;
  const doc = docOf(uuid);
  return isPlace(doc) ? doc : null;
}

/* -------------------------------------------- */
/*  Children                                     */
/* -------------------------------------------- */

/**
 * The places directly inside this one: sub-locations and provider actors
 * that name it as parent, plus the container items it physically holds.
 * `nodeOf` flattens the two different sources into one shape.
 */
export function childPlaces(doc, nodes = null) {
  if (!doc) return [];
  const actorChildren = childrenOf(doc.uuid, nodes ?? allPlaces());
  // A container item is only a child of the actor carrying it; items cannot
  // carry items, so a container's own children are its nested containers.
  const items = doc.documentName === "Actor" ? (doc.items?.contents ?? []) : (doc.parent?.items?.contents ?? []);
  const containerChildren = items
    .filter((i) => isContainerItem(i) && containerParentUuid(i) === doc.uuid)
    .map(nodeOf)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...actorChildren, ...containerChildren];
}

/* -------------------------------------------- */
/*  Contents                                     */
/* -------------------------------------------- */

/**
 * The items held at a place — a list of Items whichever backing holds them:
 * an actor-place's real embedded items (storage.mjs), or a container item's
 * siblings pointed at it by the equipment feature's `containedIn`. See
 * docs/lib/PLACES.md, "A container is the trivial place".
 */
export function contentsOf(doc) {
  if (!doc) return [];
  if (isContainerItem(doc)) {
    const id = doc.id;
    return (doc.parent?.items?.contents ?? []).filter((i) => i.getFlag?.(MODULE_ID, CONTAINED_IN) === id);
  }
  return storedItems(doc);
}

/**
 * Everything at a place, as uniform rows: sub-places first, then items — the
 * order a person describes a place in. Each row carries `isPlace` so the
 * sheet can make one drillable and the other draggable in one pass.
 */
export function contentRows(doc, nodes = null) {
  const places = childPlaces(doc, nodes).map((node) => ({
    ...node,
    isPlace: true,
    stacked: isStacked(node),
  }));
  // A container stashed at a location is both stored goods and a child
  // place; listed once, as the place, so a chest cannot be retrieved from
  // under its own contents.
  const asPlaces = new Set(places.map((p) => p.uuid));
  const items = contentsOf(doc)
    .filter((item) => !asPlaces.has(item.uuid))
    .map((item) => ({
      uuid: item.uuid,
      id: item.id,
      name: item.name,
      img: item.img,
      kind: item.type,
      isPlace: false,
      ownerUuid: storageFlagOf(item)?.ownerUuid ?? null,
      ownerName: storageFlagOf(item)?.ownerName ?? "",
    }));
  return [...places, ...items];
}

/* -------------------------------------------- */
/*  Re-parenting                                 */
/* -------------------------------------------- */

/**
 * Put a place inside another one (or at the root, with a null parent).
 * Refuses cycles (docs/lib/PLACES.md, "The one invariant") and refuses
 * container items outright. See docs/lib/DECISIONS.md, "Re-parenting a
 * container item is a move, not a re-parent".
 * @returns {Promise<boolean>} whether anything was written
 */
export async function setParent(doc, parentUuid) {
  if (!doc) return false;
  if (isContainerItem(doc)) {
    warn("place.containerMove");
    return false;
  }
  if (!doc.isOwner) {
    warn("place.notOwner");
    return false;
  }
  const plan = planReparent(doc.uuid, parentUuid || null, placeIndex());
  if (!plan.ok) {
    if (plan.reason === "cycle") warn("place.cycle");
    return false;
  }
  const next = parentUuid || null;
  if (isLocation(doc)) await doc.update({ "system.parentUuid": next ?? "" });
  else await doc.setFlag(MODULE_ID, PLACE_KEY, { ...doc.getFlag(MODULE_ID, PLACE_KEY), parentUuid: next ?? "" });
  Hooks.callAll(PLACE_HOOKS.REPARENTED, { uuid: doc.uuid, parentUuid: next });
  return true;
}

/* -------------------------------------------- */
/*  Occupancy                                    */
/* -------------------------------------------- */

/**
 * What kind of occupant an actor is, for display bucketing. Reads the registered
 * type and whether the actor is in an employer's service — never a name or a guess.
 */
export function occupantKindOf(actor) {
  if (!actor) return OCCUPANT_KIND.ACTOR;
  if (actor.type === `${MODULE_ID}.group`) return OCCUPANT_KIND.GROUP;
  if (inService(actor)) return OCCUPANT_KIND.HENCHMAN;
  if (isMonsterChassis(actor)) return OCCUPANT_KIND.MONSTER;
  return OCCUPANT_KIND.ACTOR;
}

/** Whether an actor may stand on one roster twice: a kind of creature, never a group, a person or one in service. */
export const standsAgain = (/** @type {unknown} */ actor) => occupantKindOf(actor) === OCCUPANT_KIND.MONSTER && /** @type {{prototypeToken?: {actorLink?: boolean}}} */ (actor).prototypeToken?.actorLink !== true;

/**
 * One stored roster row from a live actor. Denormalised so it survives deletion.
 * `hp` is the printed hit points per body, `formula` the printed dice of the
 * count and `lair` whether they are in their lair (`occupantField`).
 * @typedef {{ownerUuid?: string, quantity?: number|null, notes?: string, hidden?: boolean, hp?: number[], formula?: string, lair?: boolean | null}} RowTerms
 */
export function occupantRow(actor, /** @type {RowTerms} */ { ownerUuid = "", quantity = null, notes = "", hidden = false, hp = [], formula = "", lair = null } = {}) {
  return {
    uuid: actor.uuid,
    name: actor.name ?? "",
    img: actor.img ?? "",
    kind: occupantKindOf(actor),
    // A group's headcount IS its quantity — a platoon billeted here is 30
    // people, and a roster that said 1 would mislead every capacity decision.
    // The figure is the group's count at the moment of writing; a reader of the
    // roster reads the group's count again (`liveRows`).
    quantity: quantity ?? (actor.type === `${MODULE_ID}.group` ? bodyCount(actor) : 1),
    ownerUuid,
    notes,
    hp: [...hp],
    formula,
    lair,
    hidden,
  };
}

/**
 * The tokens standing on a place's linked scene, as derived occupant rows.
 * Only linked tokens and tokens over world actors produce a row — an
 * unlinked token's actor uuid dies with it, same as storage's refusal of
 * token actors as transfer endpoints.
 */
export function sceneOccupants(scene) {
  if (!scene) return [];
  const rows = [];
  const seen = new Set();
  for (const token of scene.tokens ?? []) {
    const actor = token.actor;
    if (!actor || actor.isToken) continue; // unlinked: uuid dies with the token
    // A marker's token is a point of interest on the map, not somebody living
    // here: a shrine standing in the market square is not the square's tenant,
    // and neither is the guild's banner, the barony's or the wagon deployed
    // beside them.
    if (isMarkerActor(actor) || isDeployed(actor)) continue;
    if (seen.has(actor.uuid)) continue;
    seen.add(actor.uuid);
    rows.push(occupantRow(actor, { lair: isMarked(actor) }));
  }
  return rows;
}

/**
 * The roster a sheet renders: stored rows merged with the scene's tokens,
 * then filtered to what this viewer may see. The order matters — see
 * docs/lib/PLACES.md, "Occupancy: two sources, one list, stored wins".
 */
export function rosterFor(doc, { scene = null, isGM = false, ownedUuids = [] } = {}) {
  const stored = (doc?.system?.roster ?? []).map((r) => r.toObject?.() ?? r);
  return liveRows(visibleOccupants(mergeOccupants(stored, sceneOccupants(scene)), { isGM, ownedUuids }));
}

/**
 * Is an actor marked itself as in its lair (`in-lair.mjs`)? Null for no mark either way.
 * @param {unknown} actor
 * @returns {boolean | null}
 */
const isMarked = (actor) => {
  const held = /** @type {{getFlag?: (scope: string, key: string) => unknown}} */ (actor).getFlag?.(MODULE_ID, "inLair");
  return typeof held === "boolean" ? held : null;
};

/**
 * Put an actor on a place's roster. A second add is a no-op, not a duplicate, unless `again`
 * is set and the actor is a creature with no life of its own (`standsAgain`): six more of the
 * same creature are a second line. An actor marked as in its lair is listed so.
 */
export async function addOccupant(place, actor, /** @type {RowTerms & {again?: boolean}} */ { again = false, ...options } = {}) {
  if (!place || !actor || !place.isOwner) return false;
  if (place.uuid === actor.uuid) return false;
  const rows = (place.system?.roster ?? []).map((r) => r.toObject?.() ?? r);
  if (!(again && standsAgain(actor)) && rows.some((r) => r.uuid === actor.uuid)) return false;
  await place.update({ "system.roster": [...rows, occupantRow(actor, { lair: isMarked(actor), ...options })] });
  Hooks.callAll(PLACE_HOOKS.OCCUPANT_ADDED, { place: place.uuid, occupant: actor.uuid });
  return true;
}

/** Take an actor off a place's roster: every row of it, or with `index` the one that stands there. Removing a derived row is a no-op. */
export async function removeOccupant(place, uuid, /** @type {{index?: number|null}} */ { index = null } = {}) {
  if (!place || !place.isOwner) return false;
  const rows = (place.system?.roster ?? []).map((r) => r.toObject?.() ?? r);
  const next = rows.filter((r, i) => r.uuid !== uuid || (index !== null && i !== index));
  if (next.length === rows.length) return false;
  await place.update({ "system.roster": next });
  Hooks.callAll(PLACE_HOOKS.OCCUPANT_REMOVED, { place: place.uuid, occupant: uuid });
  return true;
}

/* -------------------------------------------- */
/*  Stacking                                     */
/* -------------------------------------------- */

/**
 * Split one instance out of a stacked place into its own actor. See
 * docs/lib/PLACES.md, "Stacking, and how it differs from a group". It asks for
 * the place's owner and for the seat's own right to create an actor, and
 * lowers the count only once the new member exists, so a refused create loses
 * no instance.
 */
export async function splitPlace(place, take = 1) {
  if (!place || !place.isOwner || !Actor.canUserCreate(game.user)) return null;
  const plan = planSplit(countOf(place), take);
  if (!plan) {
    warn("place.cannotSplit");
    return null;
  }
  const source = place.toObject();
  // Flags carry across except `vaultOf`: two actors claiming the one
  // personal vault would make `findVaultOf` ambiguous.
  const flags = foundry.utils.deepClone(source.flags ?? {});
  if (flags[MODULE_ID]?.[STORAGE_KEY]?.vaultOf) delete flags[MODULE_ID][STORAGE_KEY].vaultOf;
  const created = await Actor.create({
    name: stackMemberName(place.name, plan.from + 1),
    type: place.type,
    img: place.img,
    ownership: source.ownership,
    system: {
      parentUuid: parentUuidOf(place) ?? "",
      region: place.system?.region ?? "",
      stack: { count: plan.to },
    },
    flags,
  });
  if (!created) return null;
  await place.update({ "system.stack.count": plan.from });
  Hooks.callAll(PLACE_HOOKS.SPLIT, { from: place.uuid, to: created?.uuid, count: plan.to });
  return created ?? null;
}

/* -------------------------------------------- */
/*  Totals                                       */
/* -------------------------------------------- */

/**
 * Coin held at a place and everything under it, in gold — what nesting buys
 * that a flat model does not: a town's total includes what its cellars hold.
 */
export function coinRollupGC(doc, nodes = null) {
  const all = nodes ?? allPlaces();
  const counts = new Map();
  for (const node of all) {
    const actor = game.actors?.get(node.uuid.split(".", 2)[1]);
    if (!actor) continue;
    counts.set(node.uuid, coinAt(actor));
  }
  return rollup(doc.uuid, all, counts);
}

/** Coin stored at one provider, in gold. */
const coinAt = (actor) => coinTotalGC(storedItems(actor));

/** Whether any goods at this place belong to somebody — used to warn on delete. */
export const hasStoredGoods = (doc) => storedItems(doc).some((i) => Boolean(storageFlagOf(i)));

/* -------------------------------------------- */
/*  Localisation                                 */
/* -------------------------------------------- */

function warn(key) {
  const full = `ACKS-LIB.${key}`;
  notifyGuidance("warn", game.i18n?.has?.(full) ? game.i18n.localize(full) : full);
}
