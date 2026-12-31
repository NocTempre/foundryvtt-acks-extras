/**
 * Importing runtime: a region's places, written from the staging records the
 * region press puts (`../region-press.mjs`) through the transform that builds
 * them (`../transforms/region-places.mjs`). This file holds the writes and
 * opens no book: a row's heading and text arrive as a build the press and the
 * transform made, asked for only where a place still needs one.
 *
 * The market step (`cookbookImportMarketProfiles`) is written here too: its
 * grids and records arrive as `pressMarketRows` records, built by
 * `marketBuild`.
 *
 * Every keyed place, a key space or a keyed area of an adventure, is written
 * here too (`writeKeyedRegionPlace`), asked for by the places step in
 * `adventure-places.mjs`, which makes the roster the place carries.
 *
 * It also holds the join helpers a place another book prints too is written
 * through (`pairedPlace`, `joinPaired`, `claimMarketPlace`) and the shared
 * answers about where a site lands (`siteBindPatch`, and `regionSiteClaim` and
 * `marketPlaceId`, which `poi-binding.mjs` holds and this file re-exports), which
 * the domain step reaches through `adventure-places.mjs`'s re-export.
 */
import { pausePoint } from "../import-run.mjs";
import { pictureMarket } from "./book-pictures.mjs";
import { noteLost } from "../blank-reads.mjs";
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { bookTextBlock, stampedHtml, sumsUpdate } from "../prose.mjs";
import { keepParagraphs } from "../../lib/book-prose.mjs";
import { textOccupants } from "../transforms/place-occupants.mjs";
import { isListedRoom, occupantsByEntry, roomOccupants, roomsHoldOccupants } from "../transforms/place-rooms.mjs";
import { claimIds } from "../../lib/source-stamp.mjs";
import { groupJoin, nameClaim, placePairs, rowBlockPatch } from "../place-pair.mjs";
import { unrepaired } from "../refresh.mjs";
import { coversFigure, decides, heldEdit } from "../held-edits.mjs";
import { progressBar } from "../../lib/progress.mjs";
import {
  goodLabel, goodsResolver, heldErratumNotes, marketActorData, marketEntryId, marketOrdinal, marketProfiles, marketProfileUpdate,
  placeName, unprintedMarketUpdate, withErratumNote,
} from "../market-profile-binding.mjs";
import { merchandiseCatalog, primeMerchandiseCatalog } from "../../markets/engine/merchandise.mjs";
import { marketSets } from "../../markets/rules.mjs";
import {
  isPoiEntry, isRegionSite, regionPlaceId, regionPlaceData, keyedParentId, isKeyedPlace, poiLocationData, adventurePlaceData,
  adventurePlaceId, regionSiteClaim, marketPlaceId, isMapPlace,
} from "../poi-binding.mjs";
import { isSceneExtraction, isRegionExtraction } from "../scene-binding.mjs";
import { isPlaceRole } from "../../location/constants.mjs";
import { openRegionBook, pressMarketRows, pressRegionRow } from "../region-press.mjs";
import { marketBuild, placeBuild, placeNode, servesKeyed } from "../transforms/region-places.mjs";
import { descriptionText } from "../text-spans.mjs";
import { lineOf, bookOfCookbookId, data, bookLabel, claimedId } from "./state.mjs";
import { listed } from "./entry-import.mjs";
import { oweUnread } from "./read.mjs";
import { pressEntry } from "../entry-press.mjs";
import { fillThings, owesThings } from "./place-things.mjs";
import {
  blockTarget, writeRowBlock, isRewriting, claimActorImport, importedActor, ensureFolderPath, createDoc,
} from "./target.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { notice } from "../notice.mjs";

export { regionSiteClaim, marketPlaceId };

/** The keyed places' spec for `listed`: the transform's list of books. */
const KEYED_SPEC = Object.freeze({ label: "keyed places", noun: "keyed place", serves: servesKeyed });

/**
 * An Actor folder's id, asked for by name and made on the first call. A path
 * that may create nothing (a row joining a place another book made, a place
 * already held) takes it inside its create closure, so it leaves no empty folder.
 * @returns {() => Promise<string|null>} the same promise on every call
 */
export const lazyActorFolder = (path, line) => {
  let pending;
  return () => (pending ??= ensureFolderPath("Actor", path, line).then((folder) => folder?.id ?? null));
};

/**
 * The update that binds a site onto a place another row already owns: its
 * notes, its parent and its role, each written only where the place holds
 * none, so the Judge's text and the record's own writes are left standing.
 * The notes it writes record each block's digest, as a join's do, so a later
 * repair tells a Judge's edit of the site's block from the import's text.
 * A place is never made its own parent.
 * @returns {Record<string, string>} an update payload, empty when nothing is owed
 */
export function siteBindPatch(target, { notes = "", parentUuid = "", role = "" } = {}) {
  const sys = target?.system ?? {};
  const patch = {};
  // A market step that ran first may have left an erratum note, which is not
  // the site's text: the site's notes land ahead of it.
  const errata = heldErratumNotes(sys.notes, claimIds(target?.flags?.[MODULE_ID]?.cookbook));
  if (notes && !errata.rest.trim()) Object.assign(patch, { "system.notes": `${notes}${errata.blocks.join("")}` }, sumsUpdate(notes, "system.notes"));
  if (parentUuid && !sys.parentUuid && parentUuid !== target?.uuid) patch["system.parentUuid"] = parentUuid;
  if (isPlaceRole(role) && !sys.role) patch["system.role"] = role;
  return patch;
}

/**
 * A row's build as `rowBlockPatch` writes it onto `target`: a row that
 * declares a pair keeps its block to the paragraphs only it prints, set after
 * its twin's, once the place answers for the twin; any other row is written as
 * built.
 */
export function pairRow(pairs, row, target) {
  const pair = pairs?.get(row.id);
  if (pair?.earlier !== row.id || !claimIds(target.getFlag?.(MODULE_ID, "cookbook")).includes(pair.later)) return row;
  return { ...row, notes: keepParagraphs(row.notes, pair.unique), after: pair.later };
}

/**
 * The place a row's group already stands as, or null: the place the latest
 * printing held answers for (`pair.group`, any member other than `id`), found
 * in the library's own documents and never a world copy. `takesOver` is whether
 * the row is printed later than the id the place stands under.
 * @returns {Promise<{pair: {earlier: string, later: string, unique: number[], group: string[]}, pairs: Map<string, object>, place: Actor, takesOver: boolean}|null>}
 */
export async function pairedPlace(pairs, id) {
  const pair = pairs?.get(id);
  if (!pair) return null;
  const members = pair.group?.length ? pair.group : [pair.earlier, pair.later];
  for (const member of [...members].reverse()) {
    if (member === id) continue;
    const place = await importedActor(member, { copies: false });
    if (place) return { pair, pairs, place, takesOver: members.indexOf(id) > members.indexOf(claimedId(place)) };
  }
  return null;
}

/**
 * What each id a place answers for wrote onto it: the parent its row names
 * (a region site's region place, a keyed place's own parent; none for a map
 * place or a market column) and its book's label.
 */
async function writtenBy(place) {
  const parents = new Map();
  const regions = new Map();
  for (const id of claimIds(place.getFlag?.(MODULE_ID, "cookbook"))) {
    const book = bookOfCookbookId(id);
    const entry = data.books.get(book)?.entries?.[id];
    const parentId = !entry || isMapPlace(entry) ? null : isRegionSite(entry) ? regionPlaceId(book) : keyedParentId(entry, book);
    parents.set(id, parentId ? (await importedActor(parentId, { copies: false }))?.uuid ?? "" : "");
    regions.set(id, bookLabel(book));
  }
  return { parents, regions };
}

/**
 * Join an arriving row to the place its group already stands as
 * (`pairedPlace`), whichever of the group's rows landed first (`groupJoin`).
 * `built` is the arriving row's own build — the id it is claimed under, book,
 * read name (null where its row reads none, so no neutral label is written),
 * materialized notes, parent, region, role and roster. What the earlier
 * members wrote is read off the place (`writtenBy`); a market column is no row
 * of its own and wrote no parent.
 * @returns {Promise<Actor>} the place joined
 */
export async function joinPaired(paired, built) {
  const patch = await joinPatch(paired, built);
  if (Object.keys(patch).length) await paired.place.update(patch);
  return paired.place;
}

/**
 * The neutral labels a place may hold: the name of its standing row where that
 * row is a map place (which reads none), and a market's placeholder.
 * @param {Actor} place
 * @param {string} [market] the market a site or column stands for
 * @returns {string[]}
 */
function placeLabels(place, market) {
  const id = claimedId(place);
  const own = data.books.get(bookOfCookbookId(id))?.entries?.[id];
  return [isMapPlace(own) && own.name, market && marketPlaceholder(market)].filter(Boolean);
}

/** What `joinPaired` writes onto the place, without writing it. */
async function joinPatch({ pairs, place }, built) {
  const source = { ...place.toObject(), uuid: place.uuid };
  const flag = source.flags?.[MODULE_ID]?.cookbook ?? {};
  // An adventure's own place is named by its book's label until a Judge renames it.
  if (flag.kind === "kind.oseAdventure" && flag.printed === undefined) flag.printed = bookLabel(flag.book);
  const { parents, regions } = await writtenBy(place);
  return groupJoin({
    pairs, source, built, parentOf: (id) => parents.get(id) ?? "", regionOf: (id) => regions.get(id) ?? "",
    placeholders: placeLabels(place, built.market),
  });
}

/**
 * The place a market is claimed as: the one that answers for `id` already,
 * else the place its pair stands as, joined (`joinPaired` with `built`), else
 * a fresh one from `build`. One answer for a market record's site, a book's
 * market step and an earlier book's market column, so whichever lands first,
 * the other joins it.
 * @returns {Promise<{place: Actor|null, paired: boolean, fresh: boolean}>}
 */
export async function claimMarketPlace(id, pairs, built, build) {
  const held = await importedActor(id, { copies: false });
  if (held) return { place: held, paired: false, fresh: false };
  const paired = await pairedPlace(pairs, id);
  if (paired) return { place: await joinPaired(paired, built), paired: true, fresh: false };
  let fresh = false;
  const place = await claimActorImport(id, () => {
    fresh = true;
    return build();
  });
  return { place, paired: false, fresh };
}

/**
 * Whether a book carries a region's map extraction. The map stands on the
 * region's place and waits for it, so the places step makes that place for
 * such a book whether or not a row of it needs a parent.
 */
const carriesRegionMap = (bookId) =>
  Object.values(data.books.get(bookId)?.scenes ?? {}).some((row) => isSceneExtraction(row) && isRegionExtraction(row.scene));

/**
 * Whether joining row `id` onto the place its group stands as can write the
 * region as that place's parent: a join fills a parent only where the place
 * holds none or holds what an earlier printing wrote, and a takeover moves the
 * parent of the place it takes over (`groupJoin`).
 */
async function pairWritesParent({ place, takesOver, pair }, id) {
  const stored = place.system?.parentUuid;
  if (takesOver || !stored) return true;
  const members = pair.group ?? [];
  const { parents } = await writtenBy(place);
  return [...parents].some(([claim, uuid]) => uuid === stored && members.indexOf(claim) < members.indexOf(id));
}

/** The neutral label a market carries until a page names it: the market step's fallback and the one a region site yields to. */
export const marketPlaceholder = (market) => game.i18n.format(`${LANG_PREFIX}.markets.label`, { n: marketOrdinal(market) });

/** The key of the one room a row is of an entry that describes several, or "" for any other row. */
const roomOf = (/** @type {unknown} */ entry) => /** @type {{meta?: {room?: string}}} */ (entry).meta?.room ?? "";

/**
 * One room of an entry that describes several (`meta.room`): the entry's printed name with the room's own key, and for
 * notes the entry's place embedded, so the text is held once. Any other row's build is returned as it is.
 * @template {{name: string}|null} T
 * @param {T} built the row's own press
 * @param {string} id
 * @param {string} room
 * @param {unknown} described the entry's place, or null
 */
function roomBuild(built, id, room, described) {
  if (!built || !room) return built;
  const place = /** @type {{uuid: string}|null} */ (described);
  const name = game.i18n.format(`${LANG_PREFIX}.ui.scenePart`, { place: built.name, n: room });
  return { ...built, name, notes: place ? stampedHtml(`<p>@Embed[${place.uuid} inline]</p>`, id) : "" };
}

/**
 * The rows of the creatures a place's prose counts whose stat lines another entry prints (`occupantsInText` with `of`).
 * @param {string} bookId
 * @param {import("../transforms/place-rooms.mjs").RoomRow} row
 * @param {unknown} node the place's own build
 * @param {Record<string, import("../transforms/place-rooms.mjs").RoomRow>} entries the book's own
 * @param {{roomRows: (bookId: string, id: string, occupants: object[], node: unknown) => Promise<{uuid: string}[]>}} run
 */
async function countedRows(bookId, row, node, entries, run) {
  const { fields = {} } = /** @type {{fields?: import("../transforms/place-rooms.mjs").EntryFields}} */ (node);
  const stated = /** @type {import("../transforms/place-occupants.mjs").TextOccupantRow[]|undefined} */ (row.occupantsInText);
  /** @type {{uuid: string}[]} */
  const rows = [];
  for (const { of, index, name, quantity, formula, note } of textOccupants(stated, descriptionText(fields.description ?? [])).occupants) {
    // A row that names a person, or prints its own name, has no other entry's stat line to read.
    if (!of || name) continue;
    const { node: printing } = /** @type {{node?: {fields?: import("../transforms/place-rooms.mjs").EntryFields}}} */ ((await pressedRow(bookId, of, entries[of])) ?? {});
    const occupants = roomOccupants(of, { occupants: [{ index }] }, printing?.fields ?? {}).map((occupant) => ({ ...occupant, quantity, formula, note }));
    if (printing) rows.push(...(await run.roomRows(bookId, of, occupants, printing)));
  }
  return rows;
}

/**
 * The roster a keyed row's place is made with, once the family members the book names stand in the library. A room holds the occupants its row states (`transforms/place-rooms.mjs`),
 * the creatures shared between the rooms of one entry, and that entry then keeps none; then come those `meta.roster` names.
 * @param {string} bookId
 * @param {string} id
 * @param {unknown} node the row's own build
 * @param {{occupantRows: (bookId: string, id: string, node: unknown) => Promise<object[]>, roomRows: (bookId: string, id: string, occupants: object[], node: unknown) => Promise<{uuid: string}[]>, linkRows: (row: import("../transforms/place-rooms.mjs").RoomRow, rows: {uuid: string}[]) => Promise<object[]>, membersOf: (bookId: string) => Promise<void>}} run
 */
async function rosterRows(bookId, id, node, run) {
  await run.membersOf(bookId);
  const entries = /** @type {{books: Map<string, {entries: Record<string, import("../transforms/place-rooms.mjs").RoomRow>}>}} */ (/** @type {unknown} */ (data)).books.get(bookId)?.entries ?? {};
  const row = entries[id] ?? {};
  // A room whose row counts its creatures in the text reads them there itself, as any place does.
  if (!isListedRoom(id) || row.occupantsInText) return [...(roomsHoldOccupants(id, entries) ? [] : await run.occupantRows(bookId, id, node)), ...(await countedRows(bookId, row, node, entries, run))];
  /** @type {{uuid: string}[]} */
  const rows = [];
  for (const [printed, occupants] of occupantsByEntry(row)) {
    const { node: printing } = /** @type {{node?: {fields?: import("../transforms/place-rooms.mjs").EntryFields}}} */ ((await pressedRow(bookId, printed, entries[printed])) ?? {});
    if (printing) rows.push(...(await run.roomRows(bookId, printed, roomOccupants(id, { occupants }, printing.fields ?? {}), printing)));
  }
  return [...rows, ...(await run.linkRows(row, rows, { book: bookId, id }))];
}

/**
 * A row's build from the press: `{name, notes}` and the node the binders read,
 * or null where the press put no record (the book is not open, the page did
 * not match the row's anchor).
 */
async function pressedRow(bookId, id, e) {
  const records = await pressRegionRow({ bookId, id });
  const built = placeBuild(records, { id, entry: e });
  if (!built) {
    const press = /** @type {{reason?: string|null} | null} */ (await pressEntry(String(id)).catch(() => null));
    oweUnread(press?.reason, bookId, id);
    if (press?.reason !== "needs-pdf" && press?.reason !== "book-closed") noteLost(id);
    return null;
  }
  return { ...built, node: placeNode(records, String(id)) };
}

/**
 * How a place reads another entry of its book: that entry's node, null where its page is not read here.
 * @type {(bookId: string) => (id: string) => Promise<{fields: object}|null>}
 */
const nodeReader = (bookId) => async (id) => {
  const entries = /** @type {{books: Map<string, {entries: Record<string, object>}>}} */ (/** @type {unknown} */ (data)).books.get(bookId)?.entries;
  return /** @type {{node?: {fields: object}}|null} */ (await pressedRow(bookId, id, entries?.[id]))?.node ?? null;
};

/**
 * Fill a place's list of things from its row (`fillThings`), another entry's page read where a thing names one.
 * @type {(row: {place: unknown, bookId: string, id: string, run: object, built: unknown}) => Promise<void>}
 */
export const holdThings = ({ place, bookId, id, run, built }) => fillThings(place, bookId, id, { ...run, nodeAt: nodeReader(bookId) }, built);

/**
 * The creatures a point of interest's or a region site's row counts in its text, none where it counts none.
 * @type {(row: {bookId: string, id: string, e: {occupantsInText?: object[]}, node: unknown, run: Parameters<typeof rosterRows>[3]}) => Promise<object[]>}
 */
export const countedRoster = async ({ bookId, id, e, node, run }) => (e.occupantsInText ? rosterRows(bookId, id, node, run) : []);

/**
 * One place a region map draws and no gazetteer describes (`isMapPlace`): a
 * place of its own with no parent, labelled neutrally until its row reads a name
 * and filed under its book's label as its region. A row whose group already has
 * a place in the world joins it (`joinPaired`), the later printing's id and
 * read name standing; a name the row did not read is never passed, so the
 * neutral label never stands in for an earlier printing's name. A book that
 * carries a region map makes no region place for these rows. Counts into
 * `tally`; a place it makes is listed in `run.created`.
 */
async function writeMapPlace({ bookId, id, e }, tally, run) {
  const label = bookLabel(bookId);
  const folder = lazyActorFolder([label, "Places"], lineOf(bookId));
  // A repair writes this row's block over in place on the place it shares.
  const block = blockTarget(id);
  if (block) {
    const built = await pressedRow(bookId, id, e);
    if (!built) return void tally.refused++;
    await writeRowBlock(block, pairRow(run.pairs, { id, name: built.name ?? "", notes: built.notes, cite: e.cite ?? "" }, block));
    return;
  }
  if (!isRewriting(id) && (await importedActor(id, { copies: false }))) return void tally.already++;
  const built = await pressedRow(bookId, id, e);
  if (!built) return void tally.refused++;
  const { name, notes } = built;
  const paired = await pairedPlace(run.pairs, id);
  if (paired) {
    await joinPaired(paired, { id, book: bookId, name, label: e.name, notes, region: label });
    return void tally.paired++;
  }
  const made = await claimActorImport(id, async () =>
    createDoc(Actor, poiLocationData({ name: name ?? e.name, entryId: id, notes, book: bookId, bookLabel: label, folderId: await folder() })));
  if (made && !isRewriting(id)) {
    tally.made++;
    run.created.places.push(made.uuid);
  }
}

/**
 * Whether a held place takes a row's roster: only an empty one is filled.
 * @type {(place: {system?: {roster?: object[]}}) => boolean}
 */
const fillsRoster = (place) => !place.system?.roster?.length;

/**
 * Give a place two books share what this row states and the place has none of, as a repair writes the row's block onto it.
 * @template {Actor.Implementation & {system: {roster?: object[]}}} P
 * @param {{place: P, bookId: string, id: string, built: {node: unknown}, run: Parameters<typeof rosterRows>[3]}} row
 * @returns {Promise<P>} the place
 */
async function stockShared({ place, bookId, id, built, run }) {
  const roster = fillsRoster(place) ? await rosterRows(bookId, id, built.node, run) : [];
  if (roster.length) await place.update({ "system.roster": roster });
  if (owesThings(place, bookId, id)) await holdThings({ place, bookId, id, run, built });
  return place;
}

/**
 * One region row, as `cookbookImportPoiPlaces` takes a quarter's: the
 * region's place (`regionPlaceData`, once per book) is claimed on the first
 * need of this book's rows. Its overview is that place's notes; a site is a
 * place under it, or is bound onto the market or settlement its row names
 * (`regionSiteClaim`), or joins the place its pair already stands as
 * (`joinPaired`). A bound or paired place takes the region as parent only where
 * it holds none; a book that carries a region's map always makes the place,
 * for the map stands on it. Presence and held notes are asked of the library's
 * own document before the row is pressed. Counts into `tally`; a place it makes
 * is listed in `run.created`.
 * @param {{bookId: string, id: string, e: {cite?: string, name: string, meta?: {role?: string}, occupantsInText?: object[]}, region: string}} row
 * @param {Record<string, number>} tally
 * @param {Parameters<typeof rosterRows>[3] & {pairs: Parameters<typeof pairRow>[0], created: {places: string[]}}} run
 */
export async function writeRegionPlace({ bookId, id, e, region }, tally, run) {
  if (region === "pin") return writeMapPlace({ bookId, id, e }, tally, run);
  const cb = data.books.get(bookId);
  const label = bookLabel(bookId);
  const folder = lazyActorFolder([label, "Places"], lineOf(bookId));
  let regionPlace;
  const claimRegion = async () => {
    if (regionPlace !== undefined) return regionPlace;
    const held = await importedActor(regionPlaceId(bookId), { copies: false });
    regionPlace = held ?? (await claimActorImport(regionPlaceId(bookId), async () =>
      createDoc(Actor, regionPlaceData({ book: bookId, bookLabel: label, folderId: await folder() }))));
    if (regionPlace && !held) run.created.places.push(regionPlace.uuid);
    return regionPlace;
  };
  // The region's uuid for a place that may take it as parent, "" where it is owed none.
  const parentFor = async (owed) => (owed ? (await claimRegion())?.uuid ?? "" : "");
  if (carriesRegionMap(bookId)) await claimRegion();
  const read = () => pressedRow(bookId, id, e);
  const role = e.meta?.role ?? "";
  // A book's own settlement is named by its label, so no heading stands in for that name on a join.
  const joinName = (heading) => (regionSiteClaim(bookId, e, id, cb.entries).onto === "adventure" ? label : heading);

  // A repair writes this row's block over in place on the place it
  // shares (`blockTarget`); what a Judge changed there is held (`rowBlockPatch`).
  // An overview names nothing: its place goes by the book's label (`regionPlaceData`).
  const block = blockTarget(id);
  if (block) {
    const built = await read();
    if (!built) return void tally.refused++;
    const siteName = built.name;
    await writeRowBlock(block, pairRow(run.pairs, { id, name: region === "overview" ? "" : siteName, notes: built.notes, cite: e.cite ?? "" }, block));
    await nameBoundMarket(block, regionSiteClaim(bookId, e, id, cb.entries), e, siteName, run.pairs);
    await stockShared({ place: block, bookId, id, built, run });
    return;
  }

  if (region === "overview") {
    const place = await claimRegion();
    if (!place || place.system?.notes) return void tally.already++;
    const built = await read();
    if (!built) return void tally.refused++;
    const notes = built.notes;
    await place.update({ "system.notes": notes, ...sumsUpdate(notes, "system.notes") });
    return void tally.regions++;
  }

  const claim = regionSiteClaim(bookId, e, id, cb.entries);
  const held = await importedActor(claim.claimId, { copies: false });
  if (claim.onto === "site" && held && !isRewriting(claim.claimId)) {
    if (isPlaceRole(role) && !held.system?.role) {
      await held.update({ "system.role": role });
      tally.stamped++;
    }
    // A place imported without the creatures its row counts is given them.
    const bare = Boolean(e.occupantsInText) && fillsRoster(held);
    const built = bare || owesThings(held, bookId, id) ? await read() : null;
    if (built) await stockShared({ place: held, bookId, id, built, run });
    return void tally.already++;
  }
  // A place another printing took over still answers for the claim: this row's
  // text joins it beside that printing's, once, and an earlier join leaves only
  // a parent and a role owed.
  const group = held && !isRewriting(claim.claimId) && claim.onto !== "site" && claimedId(held) !== claim.claimId ? run.pairs.get(claim.claimId) : null;
  if (group && bookTextBlock(held.system?.notes, id)) {
    const patch = siteBindPatch(held, { parentUuid: await parentFor(!held.system?.parentUuid), role });
    if (Object.keys(patch).length) await held.update(patch);
    return void tally.already++;
  }
  if (group) {
    const built = await read();
    if (!built) return void tally.refused++;
    const paired = { pair: group, pairs: run.pairs, place: held, takesOver: false };
    const parentUuid = await parentFor(await pairWritesParent(paired, claim.claimId));
    const patch = await joinPatch(paired, { id: claim.claimId, book: bookId, name: joinName(built.name), market: e.meta?.market, notes: built.notes, parentUuid, region: label, role });
    if (Object.keys(patch).length) await held.update(patch);
    return void tally.paired++;
  }
  // A bound place whose notes are written needs no page: only its parent and
  // role can still be owed. An erratum note alone is not its text.
  if (held && !isRewriting(claim.claimId) && heldErratumNotes(held.system?.notes, claimIds(held.getFlag?.(MODULE_ID, "cookbook"))).rest.trim()) {
    const patch = siteBindPatch(held, { parentUuid: await parentFor(!held.system?.parentUuid), role });
    if (Object.keys(patch).length) await held.update(patch);
    return void tally.already++;
  }
  const built = await read();
  if (!built) return void tally.refused++;
  const { name, notes } = built;
  if (claim.onto === "site") {
    const paired = await pairedPlace(run.pairs, id);
    if (paired) {
      const parentUuid = await parentFor(await pairWritesParent(paired, claim.claimId));
      const roster = fillsRoster(paired.place) ? await countedRoster({ bookId, id, e, node: built.node, run }) : [];
      await holdThings({ place: await joinPaired(paired, { id, book: bookId, name, notes, parentUuid, region: label, role, roster }), bookId, id, run, built });
      return void tally.paired++;
    }
    const parentUuid = await parentFor(true);
    const roster = await countedRoster({ bookId, id, e, node: built.node, run });
    const made = await claimActorImport(id, async () =>
      createDoc(Actor, poiLocationData({ name, entryId: id, notes, book: bookId, bookLabel: label, parentUuid, folderId: await folder(), role, roster })));
    await holdThings({ place: made, bookId, id, run, built });
    if (made && !isRewriting(id)) {
      tally.made++;
      run.created.places.push(made.uuid);
    }
    return;
  }
  // A place made here holds no parent, so the region is claimed ahead of it; a
  // held one or a group's place is owed the region only where it holds none.
  const pair = held ? null : await pairedPlace(run.pairs, claim.claimId);
  const parentUuid = await parentFor(held ? !held.system?.parentUuid : !pair || (await pairWritesParent(pair, claim.claimId)));
  let target = held;
  if (!target) {
    // A place another book's row or grid already made is taken over or joined, not doubled.
    const claimed = await claimMarketPlace(claim.claimId, run.pairs,
      { id: claim.claimId, book: bookId, name: joinName(name), market: e.meta?.market, notes, parentUuid, region: label, role },
      async () => createDoc(Actor, claim.onto === "market"
        ? marketActorData({ name, entryId: claim.claimId, book: bookId, bookLabel: label, folderId: await folder() })
        : adventurePlaceData({ book: bookId, bookLabel: label, folderId: await folder() })));
    if (claimed.paired) return void tally.paired++;
    target = claimed.place;
    if (target) run.created.places.push(target.uuid);
  }
  if (!target) return void tally.refused++;
  const patch = siteBindPatch(target, { notes, parentUuid, role });
  if (Object.keys(patch).length) await target.update(patch);
  await nameBoundMarket(target, claim, e, name, run.pairs);
  tally.bound++;
}

/**
 * A region site bound onto a market's place names it by `nameClaim`, yielding
 * to the market step's name at equal rank: its heading is written where no read
 * name stands or an earlier printing's does. A site bound anywhere else names nothing.
 * @param {Actor} place the place the site's text was written onto
 * @param {{claimId: string, onto: string}} claim `regionSiteClaim`'s answer for the site
 * @param {object} entry the site's cookbook entry
 * @param {string} name the site's read heading
 * @param {Map<string, object>} pairs `placePairs`
 */
async function nameBoundMarket(place, claim, entry, name, pairs) {
  if (claim.onto !== "market") return;
  const patch = nameClaim({ ...place.toObject(), uuid: place.uuid }, {
    id: claim.claimId, name, group: pairs?.get(claim.claimId)?.group, labels: placeLabels(place, entry.meta?.market), yields: true,
  });
  if (Object.keys(patch).length) await place.update(patch);
}

/**
 * A keyed place's text, as the Judge's own notes where players open the place to carouse.
 * @param {{carousing?: object, lodging?: object}} entry
 * @param {string} notes
 */
const asNotes = ({ carousing, lodging }, notes) => (carousing ?? lodging ? { gmNotes: notes } : { notes });

/**
 * One keyed place, a key space or a keyed area of an adventure, as a place
 * inside the one it sits in (`keyedParentId`: a keyed place, else the book's
 * own), which is asked for first. A place of a book the transform does not list
 * (`servesKeyed`) is not written. A held place, the library's own document and
 * never a world copy, is not pressed again; one with no parent, or one whose
 * parent no longer exists, is given it. One whose pair another book's place
 * already stands as joins that place (`joinPaired`). A new one is named by the
 * heading its row presses to, takes the text as its notes, stat lines and all,
 * its roster is `run.occupantRows` and its things `fillThings`, which a held
 * place whose row states some and which has no list is pressed for.
 * @param {string} bookId
 * @param {string} id the row's cookbook id
 * @param {object} run the places step's run state (`keyedRun`)
 * @returns {Promise<Actor|null>} the place, held, joined or made; null when its book is not listed or its page did not match
 */
export async function writeKeyedRegionPlace(bookId, id, run) {
  if (!listed(KEYED_SPEC, id)) return null;
  const { tally } = run;
  const cb = data.books.get(bookId);
  const e = cb.entries[id];
  const label = bookLabel(bookId);
  // A row's group is its folder beside the book's places.
  const folder = lazyActorFolder([label, e.meta?.group || "Places"], lineOf(bookId));
  const parentId = keyedParentId(e, bookId);
  const parent = isKeyedPlace(cb.entries[parentId], parentId, run.spacesOf(bookId))
    ? await run.placeFor(bookId, parentId)
    : (isPoiEntry(cb.entries[parentId]) && (await importedActor(parentId, { copies: false }))) || (await run.bookPlaceFor(bookId));
  // A place a repair holds is built again and written over (`withRewrite`);
  // one it writes this row's block onto is read for the block alone.
  const block = blockTarget(id);
  const held = isRewriting(id) || block ? null : await importedActor(id, { copies: false });
  if (held) {
    const patch = siteBindPatch(held, { parentUuid: parent?.uuid ?? "" });
    // A parent made again is a new document: the uuid the place names is then
    // nothing's, and is replaced. One that still resolves is the Judge's move.
    const was = held.system?.parentUuid;
    if (parent && was && was !== parent.uuid && !(await fromUuid(was).catch(() => null))) patch["system.parentUuid"] = parent.uuid;
    if (Object.keys(patch).length) await held.update(patch);
    if (owesThings(held, bookId, id)) await holdThings({ place: held, bookId, id, run, built: await pressedRow(bookId, id, e) });
    tally.already++;
    return held;
  }
  const built = roomBuild(await pressedRow(bookId, id, e), id, roomOf(e), parent);
  if (!built) {
    tally.refused++;
    return null;
  }
  const { name, notes } = /** @type {{name: string, notes: string}} */ (built);
  if (block) return stockShared({ place: await writeRowBlock(block, pairRow(run.pairs, { id, name, notes, cite: e.cite ?? "" }, block)), bookId, id, built, run });
  const paired = await pairedPlace(run.pairs, id);
  if (paired) {
    const roster = fillsRoster(paired.place) ? await rosterRows(bookId, id, built.node, run) : [];
    tally.paired++;
    const joined = await joinPaired(paired, { id, book: bookId, name, notes, parentUuid: parent?.uuid ?? "", region: label, roster });
    await holdThings({ place: joined, bookId, id, run, built });
    return joined;
  }
  const roster = await rosterRows(bookId, id, built.node, run);
  const place = await claimActorImport(id, async () =>
    createDoc(Actor, poiLocationData({
      name, entryId: id, ...asNotes(/** @type {{carousing?: object, lodging?: object}} */ (e), notes), book: bookId, bookLabel: label, parentUuid: parent?.uuid ?? "", folderId: await folder(), roster,
      lairOf: e.meta?.of ?? "",
    })));
  await holdThings({ place, bookId, id, run, built });
  if (place && !isRewriting(id)) {
    tally.made++;
    run.created.places.push(place.uuid);
  }
  return place;
}

/**
 * Write the name the market step read (`printed`: a record's heading or a
 * column's header) onto the place. Where the place stands under the market's own
 * id, or holds the name this step wrote, it goes through `rowBlockPatch`: the
 * name follows only while the place still holds the one the import last wrote,
 * a Judge's rename stands, and under a merged repair is listed in the tally's
 * `edits` until a decision takes it. On a place a pair another book took over,
 * the step names it by `nameClaim`, as the latest printing that read a name.
 */
async function nameMarketPlace(place, entryId, printed, cite, repair, pairs, market) {
  const stored = { ...place.toObject(), uuid: place.uuid };
  const flag = stored.flags?.[MODULE_ID]?.cookbook ?? {};
  const merged = Boolean(repair) && "decision" in repair;
  let update;
  if (flag.id === entryId || flag.printedBy === entryId) {
    const planned = rowBlockPatch(stored, { id: entryId, name: printed, cite }, { decision: merged ? repair.decision : null });
    update = planned.update;
    if (merged && planned.edits.length) (repair.edits ??= []).push(...planned.edits);
  } else {
    update = nameClaim(stored, { id: entryId, name: printed, group: pairs?.get(entryId)?.group, labels: placeLabels(place, market) });
  }
  if (!Object.keys(update).length) return;
  await place.update(update);
  if ((repair?.force || merged) && unrepaired(repair, place)) repair.replaced++;
}

/**
 * Which of a place's market figures a repair under a `decision` writes over
 * what the place holds (`marketProfileUpdate`'s per-field `force`): each of
 * the class, the family count and the base demand that only a forced write
 * would change, and that the place holds differently from the page
 * (`coversFigure`), is an edit, marked `unstamped` since no read stamp covers
 * it. One the decision takes is forced; the rest are listed in `repair.edits`.
 * @returns {{marketClass?: true, families?: true, demand?: true}}
 */
export function marketTakes(place, profile, source, { corrected = false, repair, cite = "" }) {
  const market = place.toObject?.().system?.market ?? place.system?.market ?? null;
  const plain = marketProfileUpdate(market, profile, source, { corrected });
  const forced = marketProfileUpdate(market, profile, source, { corrected, force: true });
  const take = {};
  for (const [field, path, current, page] of [
    ["marketClass", "system.market.marketClassOverride", market?.marketClassOverride, profile.marketClass],
    ["families", "system.market.urbanFamilies", market?.urbanFamilies, profile.families],
    ["demand", "system.market.goods.demand", market?.goods?.demand, profile.demand],
  ]) {
    if (!forced.wrote[field] || plain.wrote[field] || coversFigure(current, page)) continue;
    const edit = heldEdit({ uuid: place.uuid ?? "", name: place.name ?? "", path, current, page, cite, unstamped: true });
    if (decides(repair.decision, edit.key) === "take") take[field] = true;
    else (repair.edits ??= []).push(edit);
  }
  return take;
}

/**
 * The place a market column's profile lands on when the column names a place
 * another row builds: the place that answers for `placeId`, else the place its
 * group already stands as (`pairedPlace`), whichever printing wrote it. Null
 * where neither is held. Nothing is joined or bound here; the row's own step
 * does that when it runs.
 */
export async function columnPlace(pairs, placeId) {
  return (await importedActor(placeId, { copies: false })) ?? (await pairedPlace(pairs, placeId))?.place ?? null;
}

/**
 * What a record alone says of its market: its class and families, and no demand.
 * @param {string} market
 * @param {object} record one `marketBuild` record
 * @returns {ReturnType<typeof marketProfiles>[number]}
 */
const recordProfile = (market, record) => marketProfiles({ grids: [{ rows: [{ key: market, cells: {} }] }], records: { [market]: record }, resolve: () => null })[0];

/**
 * Writes a profile onto its place by the write rule, or by what `repair` takes; a repair counts each place once.
 * @param {{system?: {market?: object|null}, update: (change: object) => Promise<unknown>}} place
 * @param {ReturnType<typeof marketProfiles>[number]} profile
 * @param {{book: string, page: string}} source
 * @param {{corrected?: boolean, repair?: object|null}} options
 * @returns {Promise<boolean>} whether a figure was written
 */
async function landProfile(place, profile, source, { corrected = false, repair = null }) {
  const merged = Boolean(repair) && "decision" in repair;
  const force = merged ? marketTakes(place, profile, source, { corrected, repair, cite: source.page }) : Boolean(repair?.force);
  const { update, wrote } = marketProfileUpdate(place.system?.market ?? null, profile, source, { corrected, force });
  if (Object.keys(update).length) {
    await place.update(update);
    if ((repair?.force || merged) && unrepaired(repair, place)) repair.replaced++;
  }
  return Object.values(wrote).some(Boolean);
}

/**
 * Market profiles: a setting book's regional demand grid and domain records,
 * as market class, urban families and base demand on location actors
 * (`market-profile-binding.mjs` holds the translation and the write rule). A
 * market with a domain record is named by the heading the Judge's page prints,
 * one a sideways grid heads by its column's header, and the rest keep their
 * neutral label. A record marked `place: "adventure"` binds onto the book's
 * own city, the actor the POI step nests under; a grid column's
 * `meta.markets` may name that city, a place another row builds (never
 * stubbed: the column lands on the place that answers for it, else on the
 * place its group already stands as, else it is counted `waiting`), or a later
 * book's market it pairs with (`claimMarketPlace`). A corrected market no band
 * holds is found the same way and counted `waiting` where no place is held, and
 * so is a market a record alone prints.
 * A class or family count the place already holds is left standing, and a
 * base demand unless an earlier printing wrote it (`baseIsImportable`). Goods
 * that translate to no merchandise, and a record whose class differs from its
 * grid row unless the record declares the grid's class a misprint
 * (`meta.gridClassErratum`), are reported. A record that declares its own
 * family count a misprint (`meta.familiesErratum`) writes none onto its place.
 * A place carries one erratum note, its citation on the page the misprint is
 * on. A market the grid's `meta.errata`
 * names carries a note citing the page, and one no band holds is cleared of
 * what this page wrote (`unprintedMarketUpdate`). See docs/markets/DECISIONS.md,
 * "A setting book's market profile lands as the base", "A later printing's
 * demand replaces an earlier one's" and "AX3's demand grid is corrected as
 * printing errata".
 *
 * `repair`, a forced tally (`repairTally({force: true})`), writes the class and
 * the families over what a place holds and the base demand over any base but
 * one a later printing wrote (`marketProfileUpdate`'s `force`); a tally that
 * carries a `decision` writes each of the three that way only where the
 * decision takes it (`marketTakes`); an ordinary run and an unforced tally
 * keep the write rule above.
 */
export async function cookbookImportMarketProfiles({ books: only = null, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmActors"));
  const books = [...data.books.keys()]
    .filter((b) => openRegionBook(b) && (!only || only.includes(b)))
    .map((bookId) => {
      const entries = Object.entries(data.books.get(bookId).entries);
      return {
        bookId,
        grids: entries.filter(([, e]) => e.kind === "kind.marketGrid"),
        records: entries.filter(([, e]) => e.kind === "kind.marketRecord"),
      };
    })
    .filter((b) => b.grids.length || b.records.length);
  // Narrowed to books that print no market, the step has nothing to say.
  if (!books.length) return only ? { made: 0, updated: 0, kept: 0, paired: 0, waiting: 0, refused: 0 } : notifyGuidance("warn", notice("noMarkets"));
  // The goods a market grid names resolve against the catalogue, whose table rows load first.
  const goods = books.some((b) => b.grids.length);
  if (goods) await marketSets.catalogue.load();
  // Resolved against a catalogue whose price rows did not load, a grid would write a partial demand: the step writes nothing and says so.
  if (goods && !marketSets.catalogue.inHand()) {
    notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.localize(`${LANG_PREFIX}.markets.tablesUnloaded`)}`);
    return { made: 0, updated: 0, kept: 0, paired: 0, waiting: 0, refused: 0, unmapped: [], duplicates: [], conflicts: [] };
  }
  await primeMerchandiseCatalog().catch(() => null);
  const resolve = goodsResolver(merchandiseCatalog());
  const pairs = placePairs(data.books);
  const counts = { made: 0, updated: 0, kept: 0, paired: 0, waiting: 0, refused: 0 };
  const unmapped = new Map();
  const duplicates = new Map();
  const conflicts = [];
  for (const { bookId, grids, records } of books) {
    const cb = data.books.get(bookId);
    const pressed = await pressMarketRows({ bookId, ids: [...records, ...grids].map(([id]) => id) });
    const built = marketBuild(pressed, { records, grids });
    const { recordOf } = built;
    counts.refused += built.refused;
    const label = bookLabel(bookId);
    const landed = new Set();
    const placeOf = (/** @type {string} */ market) => columnPlace(pairs, marketPlaceId(bookId, market, cb.entries));
    const landRecord = (/** @type {Parameters<typeof landProfile>[0]} */ place, /** @type {string} */ market) => {
      const { cite } = /** @type {{cite: string}} */ (recordOf[market]);
      return landProfile(place, recordProfile(market, recordOf[market]), { book: String(bookId), page: cite }, { repair });
    };
    const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressMarkets`), grids.length);
    try {
      for (const [id, e] of grids) {
        await pausePoint();
        bar.step(e.name);
        const grid = built.grids.get(id);
        if (!grid) {
          counts.refused++;
          continue;
        }
        const source = { book: bookId, page: e.cite ?? "" };
        const folder = lazyActorFolder([label, "Places"], lineOf(bookId));
        // A market the grid's errata names carries a note citing this page,
        // so the Judge can see what was corrected and open the printing.
        const errata = e.meta?.errata ?? {};
        // The citation opens the grid's page, or `at`'s where the misprint is
        // on a record's.
        const noteErratum = async (place, entryId, key, erratum, at = { cite: e.cite ?? "", page: e.pages?.[0] }) => {
          const text = game.i18n.format(`${LANG_PREFIX}.markets.${key}`, { id: erratum });
          const notes = withErratumNote(place.system?.notes ?? "", { entryId, text, cite: at.cite, book: bookId, page: at.page });
          if (notes !== null) await place.update({ "system.notes": notes });
        };
        for (const profile of marketProfiles({ grids: [grid], records: recordOf, resolve })) {
          const record = recordOf[profile.market] ?? null;
          for (const u of profile.unmapped) unmapped.set(u.column, u.header);
          for (const column of profile.duplicates) duplicates.set(column, goodLabel(grid, column));
          if (profile.classConflict) conflicts.push(record?.name || profile.market);
          const entryId = marketEntryId(bookId, profile.market);
          // A grid printed sideways heads each market's column with its name,
          // as text; one printed the other way keys its rows by position.
          const printedName = record?.name || placeName(grid.header?.[profile.market]);
          const name = printedName || marketPlaceholder(profile.market);
          // A column may name the place it is (`meta.markets`): the book's own
          // settlement, a place another row builds, or another book's market.
          const placeId = marketPlaceId(bookId, profile.market, cb.entries);
          let place = null;
          let fresh = false;
          let paired = false;
          if (placeId === adventurePlaceId(bookId)) {
            // The book's own settlement joins the place another printing of it made first.
            ({ place } = await claimMarketPlace(placeId, pairs, { id: placeId, book: bookId, name: label, notes: "", region: label },
              async () => createDoc(Actor, adventurePlaceData({ book: bookId, bookLabel: label, folderId: await folder() }))));
          } else if (placeId !== entryId) {
            // That row's own step builds it from its page; a stub here would
            // keep its text from ever landing. Where its group already stands
            // as a place, the profile lands on that place and the row's own
            // step joins it later.
            place = await columnPlace(pairs, placeId);
            if (!place) {
              counts.waiting++;
              continue;
            }
          } else {
            // A column that reads no name joins with none: only its neutral label, which stands while no read name does.
            ({ place, fresh, paired } = await claimMarketPlace(entryId, pairs,
              { id: entryId, book: bookId, name: printedName || null, label: marketPlaceholder(profile.market), notes: "", region: label },
              async () => createDoc(Actor, marketActorData({ name, entryId, book: bookId, bookLabel: label, folderId: await folder(), printedBy: printedName ? undefined : "" }))));
            // This step owns the name it reads, on a place a region site made
            // first as on one a repair finds held.
            if (place && printedName) await nameMarketPlace(place, entryId, printedName, e.cite ?? "", repair, pairs, profile.market);
          }
          if (!place) {
            counts.refused++;
            continue;
          }
          const corrected = errata[profile.market] ?? null;
          const wrote = await landProfile(place, profile, source, { corrected: Boolean(corrected), repair });
          await pictureMarket(bookId, place, profile);
          if (corrected) await noteErratum(place, entryId, "erratumMoved", corrected);
          else if (record?.gridClassErratum) await noteErratum(place, entryId, "erratumClass", record.gridClassErratum);
          else if (record?.familiesErratum) await noteErratum(place, entryId, "erratumFamilies", record.familiesErratum, record);
          if (fresh) counts.made++;
          else if (paired) counts.paired++;
          else if (wrote) counts.updated++;
          else counts.kept++;
        }
        // A corrected market no band holds: the page prints its name and no
        // figures of its own, so what an earlier import wrote from it goes.
        // Its place is found as a banded market's is, and never made.
        const banded = new Set((grid.rows ?? []).map((row) => row?.key));
        for (const [market, erratum] of Object.entries(errata)) {
          if (banded.has(market)) continue;
          landed.add(market);
          const entryId = marketEntryId(bookId, market);
          const place = await placeOf(market);
          if (!place) {
            counts.waiting++;
            continue;
          }
          const update = unprintedMarketUpdate(place.system?.market ?? null, source);
          if (Object.keys(update).length) await place.update(update);
          const wrote = Boolean(recordOf[market]) && await landRecord(place, market);
          if (wrote || Object.keys(update).length) counts.updated++;
          await noteErratum(place, entryId, "erratumUnprinted", erratum);
        }
        for (const market of banded) landed.add(market);
      }
      // A record no band carries lands on the place its market stands on, and never makes one.
      for (const market of Object.keys(recordOf)) {
        const { marketClass, families } = recordProfile(market, recordOf[market]);
        if (landed.has(market) || (marketClass === null && families === null)) continue;
        await pausePoint();
        const place = await placeOf(market);
        if (!place) counts.waiting++;
        else if (await landRecord(place, market)) counts.updated++;
        else counts.kept++;
      }
    } finally {
      bar.finish();
    }
  }
  if (unmapped.size) {
    const list = [...unmapped].map(([column, header]) => `${header} (${column})`).join("; ");
    // A good with no merchandise type waits on the Judge's alias (the notice says which): guidance, not a fault.
    notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.markets.unmapped`, { n: unmapped.size, list })}`);
  }
  if (duplicates.size) {
    const list = [...duplicates].map(([column, header]) => `${header} (${column})`).join("; ");
    notifyFault("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.markets.duplicates`, { n: duplicates.size, list })}`);
  }
  if (conflicts.length) {
    notifyFault("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.markets.classConflict`, { list: conflicts.join(", ") })}`);
  }
  ui.notifications.info(`${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.markets.done`, counts)}`);
  return { ...counts, unmapped: [...unmapped.keys()], duplicates: [...duplicates.keys()], conflicts };
}
