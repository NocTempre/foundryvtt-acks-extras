/**
 * A Judge's book as one Adventure: the half that is arithmetic over plain
 * sources.
 *
 * The adventures step writes one Adventure per book to its line's Adventure
 * shelf (`importing/adventure-maps.mjs` `ensureBookAdventure`), and core's import of it is
 * steered (`book-adventure.mjs`). What both need without Foundry is here: ids
 * derived from a seed, the reference slots a carried document has, those
 * references rewritten, the world scene's ids laid over a map rebuilt from its
 * extraction, the link fields a map implies, the folders the documents are filed
 * in, whether a stored Adventure is current, and which of an Adventure's
 * documents an import creates. See docs/importer/DECISIONS.md, "A book is in
 * the library as one Adventure".
 */
import { FLAG_COVER } from "../battlemap/constants.mjs";
import { MODULE_ID } from "./constants.mjs";
import { hash36 } from "./printed-name.mjs";
import { withoutRun, folderStamp } from "../lib/source-stamp.mjs";
import { SCENE_LINK_FLAG, SCENE_PART_FLAG, LOCATION_TYPE } from "../location/constants.mjs";
import { FACTION_TYPE } from "../factions/constants.mjs";
import { DOMAIN_TYPE } from "../domains/constants.mjs";
import { controlledRegions } from "./faction-binding.mjs";
import { claimIds } from "./place-pair.mjs";
import { worldCopySource } from "./scene-binding.mjs";

/** The document type the shelf holds. */
export const ADVENTURE_TYPE = "Adventure";

/** The cookbook kind a book's Adventure carries. */
export const BOOK_ADVENTURE_KIND = "kind.bookAdventure";

/** Every kind the import hooks steer; any other Adventure imports as core imports it. */
export const ADVENTURE_KINDS = Object.freeze([BOOK_ADVENTURE_KIND]);

/**
 * The seed a map's parts take their ids from where the world lacks them. The
 * map's own id stays the first segment, so the book stays first.
 */
export const adventureCookbookId = (extractionId) => `${extractionId}.adventure`;

/**
 * A document id derived from a seed: the same seed gives the same id in every
 * world, so a book's Adventure keeps one id across rebuilds, and a region the
 * world scene lacks takes the same id each time it is built.
 */
export function stableDocId(seed) {
  const part = (salt) => hash36(`${salt}|${seed}`).padStart(7, "0");
  return (part("a") + part("b") + part("c")).slice(0, 16);
}

/** A book's Adventure's cookbook id: the book is the unit, so no register row names it. */
export const bookAdventureCookbookId = (book) => `${book}.book`;

/** A book's Adventure's id. */
export const bookAdventureId = (book) => stableDocId(bookAdventureCookbookId(book));

/**
 * A book journal's cookbook id. One journal holds a group's pages, and no
 * register row names it. A group can be a printed heading, so the id carries
 * a hash of it, never the words.
 */
export const journalCookbookId = (book, group) => `${book}.journal-${hash36(String(group))}`;

/** Actor fields holding one uuid. */
const ACTOR_UUIDS = ["parentUuid", "seatUuid", "leaderUuid", "rulerUuid", "sceneUuid", "regionUuid"];
/** Actor row lists, and the uuid fields of each row. */
const ACTOR_ROWS = [
  ["holdings", ["uuid"]],
  ["relations", ["uuid"]],
  ["members", ["uuid", "ownerUuid"]],
  ["roster", ["uuid", "ownerUuid"]],
];
/** The uuid fields of a District or an Encounter Zone behaviour: its lists, and the place a zone names. */
const BEHAVIOR_TABLES = ["tableUuid", "wantedTableUuid", "specialTableUuid", "placeUuid"];

/**
 * The links inside a text: `@UUID[<uuid>]` as written, and the `data-uuid`
 * attribute of the anchor a rich-text editor stores in its place.
 */
const TEXT_LINK = /@UUID\[([^\]\s]+)\]|data-uuid="([^"\s]+)"/g;

/** The part of a journal page's uuid that follows its entry's. */
const PAGE_SUFFIX = /^(.+)(\.JournalEntryPage\.[A-Za-z0-9]{16})$/;

/** @typedef {{notes?: string, parentUuid?: string}} Nested a place's system, as far as its notes embed its parent's */

/** @type {(system: unknown) => unknown[][]} The slot of a nested place's notes, which may embed its parent's. */
function parentSlot(system) {
  const { notes, parentUuid } = /** @type {Nested} */ (system);
  return parentUuid && notes ? [[system, "notes", "parent", "notes"]] : [];
}

/** @type {(system: unknown) => unknown[][]} The slot of the table a place's draw pool is read from. */
function poolSlot(system) {
  const { pool } = /** @type {{pool?: {tableUuid?: string}}} */ (system);
  return pool?.tableUuid ? [[pool, "tableUuid", "uuid", "pool"]] : [];
}

/** @typedef {Record<string, unknown>} Slotted */

/** @typedef {{lairs?: Slotted[], minds?: Slotted[], wakes?: Slotted[], doors?: Slotted[], risen?: Slotted, bands?: Slotted[], rooms?: Slotted[], camps?: Slotted[], list?: Slotted[], readers?: Slotted[], brings?: Slotted[]}} UnrestLists */

/** The keys of an unrest's part that hold a uuid themselves. */
const UNREST_KEYS = ["uuid", "hoard", "newcomers", "gains"];

/** @type {(system: unknown) => unknown[][]} The slots of what a place's unrest names: its rooms, its tables, its people and what they bring. */
function unrestSlots(system) {
  const { unrest = {} } = /** @type {{unrest?: Record<string, (Slotted & UnrestLists) | undefined>}} */ (system);
  return ["noise", "kept", "waking", "sleeper", "clearing", "altars"].flatMap((name) => {
    const part = unrest[name] ?? {};
    const { lairs = [], minds = [], wakes = [], doors = [], risen, bands = [], rooms = [], camps = [], list = [], readers = [], brings = [] } = part;
    const named = [risen, ...[lairs, minds, wakes, doors, bands, rooms, camps, list, readers, brings].flat()];
    return [...UNREST_KEYS.map((key) => ({ holder: part, key })), ...named.map((holder) => ({ holder, key: "uuid" }))]
      .flatMap(({ holder, key }) => (holder?.[key] ? [[holder, key, "uuid", "unrest"]] : []));
  });
}

/** @type {(system: unknown) => unknown[][]} The slots of a school's fighters and staff. */
function schoolSlots(system) {
  const { school } = /** @type {{school?: {fighters?: Slotted[], staff?: Slotted[]}}} */ (system);
  return [...(school?.fighters ?? []), ...(school?.staff ?? [])].flatMap((holder) => (holder["uuid"] ? [[holder, "uuid", "uuid", "school"]] : []));
}

/** @type {(system: unknown, to: (uuid: string) => string) => void} Points what a place's notes embed of its parent at what `to` answers. */
function swapParent(system, to) {
  const place = /** @type {Nested} */ (system);
  const { notes = "", parentUuid = "" } = place;
  place.notes = notes.replaceAll(parentUuid, () => to(parentUuid));
}

/**
 * Every reference slot of one source, as `[holder, key, form, slot]`:
 * `holder[key]` holds a uuid ("uuid"), a token's bare Actor id ("actorId"), a
 * list of uuids ("list"), a text with links in it ("text"), or a place's notes that embed its parent's ("parent",
 * read before the parent's own slot is written). One table, so
 * the reader (`refsOf`) and the rewriter (`adventureRefs`) cannot disagree
 * about what a slot is.
 */
function slotsOf(type, data) {
  const out = [];
  const str = (v) => typeof v === "string" && v !== "";
  if (type === "RollTable") {
    for (const result of Array.isArray(data?.results) ? data.results : []) {
      if (str(result?.documentUuid)) out.push([result, "documentUuid", "uuid", "result"]);
    }
  } else if (type === "JournalEntry") {
    for (const page of Array.isArray(data?.pages) ? data.pages : []) {
      if (str(page?.text?.content)) out.push([page.text, "content", "text", "page"]);
    }
  } else if (type === "Item") {
    if (str(data?.system?.description)) out.push([data.system, "description", "text", "description"]);
  } else if (type === "Actor") {
    const sys = data?.system ?? {};
    out.push(...parentSlot(sys), ...poolSlot(sys), ...unrestSlots(sys), ...schoolSlots(sys));
    for (const key of ACTOR_UUIDS) if (str(sys[key])) out.push([sys, key, "uuid", key]);
    for (const [list, keys] of ACTOR_ROWS) {
      for (const row of Array.isArray(sys[list]) ? sys[list] : []) {
        for (const key of keys) if (row && str(row[key])) out.push([row, key, "uuid", `${list}.${key}`]);
      }
    }
    if (Array.isArray(sys.controls)) out.push([sys, "controls", "list", "controls"]);
  } else if (type === "Scene") {
    const flags = data?.flags?.[MODULE_ID];
    if (str(flags?.[SCENE_LINK_FLAG])) out.push([flags, SCENE_LINK_FLAG, "uuid", "scene"]);
    const incidents = flags?.battlemap?.incidents;
    if (str(incidents?.tableUuid)) out.push([incidents, "tableUuid", "uuid", "incidents"]);
    for (const token of Array.isArray(data?.tokens) ? data.tokens : []) {
      if (str(token?.actorId)) out.push([token, "actorId", "actorId", "token"]);
    }
    for (const region of Array.isArray(data?.regions) ? data.regions : []) {
      const own = region?.flags?.[MODULE_ID];
      if (str(own?.[SCENE_LINK_FLAG])) out.push([own, SCENE_LINK_FLAG, "uuid", "region"]);
      for (const behavior of Array.isArray(region?.behaviors) ? region.behaviors : []) {
        for (const key of BEHAVIOR_TABLES) if (str(behavior?.system?.[key])) out.push([behavior.system, key, "uuid", "behavior"]);
      }
    }
  }
  return out;
}

/**
 * A world-form reference to an Actor, an Item, a JournalEntry (or a page of
 * one), a Scene (or a Region of one) or a RollTable.
 */
const WORLD_REF = /^(Actor|Item|JournalEntry|Scene|RollTable)\.([A-Za-z0-9]{16})(?:\.(?:Region|JournalEntryPage)\.[A-Za-z0-9]{16})?$/;

/**
 * The documents a source names in world form, as `Type.<id>` keys; a Region
 * names its Scene and a page its entry. A compendium uuid is not reported: it
 * names the library, which an import never creates. A folder is not a
 * reference here.
 */
export function refsOf(type, data) {
  const out = new Set();
  const add = (uuid) => {
    const m = WORLD_REF.exec(String(uuid ?? ""));
    if (m) out.add(`${m[1]}.${m[2]}`);
  };
  for (const [holder, key, form] of slotsOf(type, data)) {
    if (form === "list") holder[key].forEach(add);
    else if (form === "actorId") add(`Actor.${holder[key]}`);
    else if (form === "text") for (const m of holder[key].matchAll(TEXT_LINK)) add(m[1] ?? m[2]);
    else add(holder[key]);
  }
  return out;
}

/**
 * A copy of `data` with every reference slot, and its folder, rewritten
 * through `map` (uuid to uuid; a folder is looked up as `Folder.<id>`). A slot
 * mapped to "" is dropped: a uuid field is emptied, a list loses the entry, a
 * folder becomes none. A token's actor id changes only to another world Actor,
 * the one thing a token can name. A link inside a text is rewritten in place,
 * a page of a mapped entry following its entry; one mapped to "" stays as it
 * was written. `data` is not changed.
 */
export function adventureRefs(type, data, map) {
  const copy = JSON.parse(JSON.stringify(data ?? {}));
  const to = (uuid) => (map.has(uuid) ? map.get(uuid) : uuid);
  const toLink = (uuid) => {
    if (map.has(uuid)) return map.get(uuid) || uuid;
    const page = PAGE_SUFFIX.exec(uuid);
    return page && map.get(page[1]) ? `${map.get(page[1])}${page[2]}` : uuid;
  };
  for (const [holder, key, form] of slotsOf(type, copy)) {
    if (form === "list") holder[key] = holder[key].map(to).filter(Boolean);
    else if (form === "parent") swapParent(holder, toLink);
    else if (form === "actorId") {
      const next = /^Actor\.([A-Za-z0-9]{16})$/.exec(to(`Actor.${holder[key]}`) ?? "");
      if (next) holder[key] = next[1];
    } else if (form === "text") {
      holder[key] = holder[key].replaceAll(TEXT_LINK, (whole, at, attr) => {
        const uuid = at ?? attr;
        const next = toLink(uuid);
        return next === uuid ? whole : whole.replace(uuid, () => next);
      });
    } else holder[key] = to(holder[key]) ?? "";
  }
  if (typeof copy.folder === "string" && copy.folder) {
    copy.folder = /^Folder\.([A-Za-z0-9]{16})$/.exec(to(`Folder.${copy.folder}`) ?? "")?.[1] ?? null;
  }
  return copy;
}

/**
 * A copy of `data` with every reference slot emptied (the slots `refsOf` reads
 * and `adventureRefs` rewrites): a uuid or actor id becomes "", a list becomes
 * empty, and a link inside a text loses its uuid and keeps the text around it.
 * Two copies of one document, one in world form and one as a library wrote it,
 * then compare by what they say and not by where their links point. `data` is
 * not changed.
 */
export function withoutRefs(type, data) {
  const copy = JSON.parse(JSON.stringify(data ?? {}));
  for (const [holder, key, form] of slotsOf(type, copy)) {
    if (form === "list") holder[key] = [];
    else if (form === "parent") swapParent(holder, () => "");
    else if (form === "text") holder[key] = holder[key].replaceAll(TEXT_LINK, (whole, at, attr) => whole.replace(at ?? attr, ""));
    else holder[key] = "";
  }
  return copy;
}

/** What a region is drawn for: its quarter, by the place's cookbook id, or `indoors` for an indoor map's roof. */
const placeOfRegion = (region) => {
  const cookbook = region?.flags?.[MODULE_ID]?.cookbook;
  return cookbook?.place ?? (cookbook?.indoors ? "indoors" : null);
};

/** @typedef {{_id?: string, levels?: Iterable<string>, flags?: Record<string, Record<string, string> | undefined>}} CoverTile */

/**
 * Give a map's covers the ids they hold in the world, each twinned by what it
 * covers and the level it stands on, or ids of their own.
 * @param {unknown} scene its data, changed in place
 * @param {unknown} held the cover tiles of the held map
 * @param {string} seed
 */
function nameCovers(scene, held, seed) {
  const { tiles = [] } = /** @type {{tiles?: CoverTile[]}} */ (scene);
  const keyOf = (/** @type {CoverTile} */ tile) => `${tile.flags?.[MODULE_ID]?.[FLAG_COVER] ?? ""}|${[...(tile.levels ?? [])].join(",")}`;
  for (const tile of tiles) {
    const key = keyOf(tile);
    tile._id = /** @type {CoverTile[]} */ (held).find((t) => keyOf(t) === key)?._id ?? stableDocId(`${seed}|tile|${key}`);
  }
}

/**
 * A map rebuilt from its extraction, given the ids the world's own copy of it
 * carries: the scene's, each region's (matched by the quarter it is drawn
 * for, or as the roof), each behaviour's (by type, inside its region), each token's (by the
 * actor it stands for), each wall's (by its coordinates and door type) and each
 * light's (by the kind and index its flag carries) and each cover's.
 * What the world copy lacks is read from `prior`, the same map as the book's
 * stored Adventure last carried it, so a map deleted from the world and built
 * again keeps every id; what neither holds takes an id derived from the seed,
 * the same on every rebuild. No input is changed.
 * @param {object} scene the rebuilt scene's source, without ids
 * @param {object|null} held the world scene's `toObject()`
 * @param {string} seed the Adventure's cookbook id
 * @param {object|null} [prior] the stored Adventure's scene source for this map
 */
export function withWorldIds(scene, held, seed, prior = null) {
  const out = JSON.parse(JSON.stringify(scene ?? {}));
  out._id = held?._id ?? prior?._id ?? stableDocId(`${seed}|scene`);
  const from = [held, prior].filter(Boolean);
  const heldAll = (key) => from.flatMap((s) => (Array.isArray(s[key]) ? s[key] : []));
  const seen = new Map();
  const nth = (key) => {
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n;
  };
  const takenRegions = new Set();
  for (const region of Array.isArray(out.regions) ? out.regions : []) {
    const place = placeOfRegion(region);
    const twin = place ? heldAll("regions").find((r) => !takenRegions.has(r._id) && placeOfRegion(r) === place) : null;
    if (twin) takenRegions.add(twin._id);
    const regionSeed = `${seed}|region|${place}|${nth(`region|${place}`)}`;
    region._id = twin?._id ?? stableDocId(regionSeed);
    const takenBehaviors = new Set();
    for (const [i, behavior] of (Array.isArray(region.behaviors) ? region.behaviors : []).entries()) {
      const same = (twin?.behaviors ?? []).find((b) => !takenBehaviors.has(b._id) && b.type === behavior.type);
      if (same) takenBehaviors.add(same._id);
      behavior._id = same?._id ?? stableDocId(`${regionSeed}|behavior|${i}`);
    }
  }
  const takenTokens = new Set();
  for (const token of Array.isArray(out.tokens) ? out.tokens : []) {
    const twin = heldAll("tokens").find((t) => !takenTokens.has(t._id) && t.actorId === token.actorId);
    if (twin) takenTokens.add(twin._id);
    token._id = twin?._id ?? stableDocId(`${seed}|token|${token.actorId}|${nth(`token|${token.actorId}`)}`);
  }
  const wallKey = (wall) => `${(wall?.c ?? []).join(",")}|${Number(wall?.door) || 0}`;
  const takenWalls = new Set();
  for (const wall of Array.isArray(out.walls) ? out.walls : []) {
    const key = wallKey(wall);
    const twin = heldAll("walls").find((w) => !takenWalls.has(w._id) && wallKey(w) === key);
    if (twin) takenWalls.add(twin._id);
    wall._id = twin?._id ?? stableDocId(`${seed}|wall|${key}|${nth(`wall|${key}`)}`);
  }
  // A light is twinned by the kind and index its flag carries, which a Judge's move leaves alone.
  const lightKey = (light) => {
    const cookbook = light?.flags?.[MODULE_ID]?.cookbook;
    return `${cookbook?.light}|${cookbook?.n}`;
  };
  const takenLights = new Set();
  for (const light of Array.isArray(out.lights) ? out.lights : []) {
    const key = lightKey(light);
    const twin = heldAll("lights").find((l) => !takenLights.has(l._id) && lightKey(l) === key);
    if (twin) takenLights.add(twin._id);
    light._id = twin?._id ?? stableDocId(`${seed}|light|${light.flags?.[MODULE_ID]?.cookbook?.n}`);
  }
  nameCovers(out, heldAll("tiles"), seed);
  return out;
}

/**
 * A colour derived from a seed: the same seed gives the same `#rrggbb` in every
 * world, at the saturation and value core draws a Region's random colour at.
 */
export function seedColor(seed) {
  const hue = (Number.parseInt(hash36(`color|${seed}`), 36) % 360) / 60;
  const s = 0.8;
  const v = 0.8;
  const channel = (n) => {
    const k = (n + hue) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return `#${[5, 3, 1].map((n) => channel(n).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The Regions of a rebuilt map, each given a stored colour: a Region the extraction
 * or its row states none for takes the colour of the same-id Region in `from`
 * (the world's copy, then the stored Adventure's), else `seedColor` of the
 * map's seed and the Region's id. Core draws a random colour for a Region whose
 * source states none, so without this each rebuild and each take-out would
 * colour a restored map's Regions anew. The scene is changed in place.
 * @param {object} scene the rebuilt scene's source, with ids
 * @param {string} seed the Adventure's cookbook id of the map
 * @param {(object|null)[]} [from] the world scene's `toObject()` and the stored Adventure's scene source
 */
export function colourRegions(scene, seed, from = []) {
  const held = from.filter(Boolean).flatMap((s) => (Array.isArray(s.regions) ? s.regions : []));
  for (const region of Array.isArray(scene?.regions) ? scene.regions : []) {
    if (region.color) continue;
    region.color = held.find((r) => r._id === region._id && r.color)?.color ?? seedColor(`${seed}|${region._id}`);
  }
}

/**
 * The scene sources a stored Adventure carried, by the map's cookbook id, read
 * through the stamp's `maps` rows. A map whose scene the Adventure no longer
 * holds is left out.
 * @param {{maps?: {recipe: string, scene: string}[]}|null} stamp the stored Adventure's cookbook stamp
 * @param {(sceneId: string) => object|null} sceneOf the stored scene's `toObject()`, or null
 * @returns {Map<string, object>}
 */
export function priorScenes(stamp, sceneOf) {
  const out = new Map();
  for (const row of Array.isArray(stamp?.maps) ? stamp.maps : []) {
    const scene = row?.recipe && row.scene ? sceneOf(row.scene) : null;
    if (scene) out.set(row.recipe, scene);
  }
  return out;
}

/**
 * The maps a stored Adventure lists, for the Adventures tab: null where its
 * stamp has no `maps` key (written before the list existed), else one row per
 * map with its state in this world. A row's name is the world map's, else the
 * one the stamp holds, else the extraction row's (`nameOf`), else its citation.
 * @param {{maps?: {recipe: string, scene: string, place?: string, page?: number, name?: string}[]}|null} stamp
 * @param {{citeOf: (page: number) => string, nameOf?: (recipe: string) => string, worldMap: (row: object) => {id: string, name: string}|null}} read
 *   `worldMap` answers the world's Scene for a row, or null
 * @returns {{rows: {recipe: string, scene: string, place: string, name: string, cite: string, worldId: string|null, inWorld: boolean}[],
 *   held: number}|null}
 */
export function mapRows(stamp, { citeOf, nameOf = () => "", worldMap }) {
  if (!Array.isArray(stamp?.maps)) return null;
  const rows = stamp.maps.filter((m) => m?.recipe && m.scene).map((m) => {
    const world = worldMap(m);
    const cite = citeOf(Number(m.page) || 0);
    return {
      recipe: m.recipe,
      scene: m.scene,
      place: String(m.place ?? ""),
      name: String(world?.name || m.name || nameOf(m.recipe) || cite),
      cite,
      worldId: world?.id ?? null,
      inWorld: Boolean(world),
    };
  });
  return { rows, held: rows.filter((r) => r.inWorld).length };
}

/**
 * The listed map that is a place's own: the one row whose `place` is an id the
 * place answers for (`claimIds`) and which is no part of a place (the row's
 * `part`, else `partOf` of its extraction). Several own maps, or none, answer
 * null, so no map is guessed.
 * @param {{maps?: {recipe: string, place?: string, part?: number}[]}|null} stamp
 * @param {object} flag the place's cookbook flag
 * @param {(recipe: string) => boolean} [partOf]
 * @returns {object|null} the stamp's row
 */
export function placeMapRow(stamp, flag, partOf = () => false) {
  const ids = new Set(claimIds(flag));
  if (!ids.size || !Array.isArray(stamp?.maps)) return null;
  const own = stamp.maps.filter((m) => m?.recipe && m.scene && ids.has(m.place) && !m.part && !partOf(m.recipe));
  return own.length === 1 ? own[0] : null;
}

/** The zone id a Region source was laid for, or "" for any other Region source. */
export const zoneIdOfSource = (region) => String(region?.flags?.[MODULE_ID]?.cookbook?.zone ?? "");

/**
 * A zone's Region source given its ids: the Region and its behaviours take the
 * ids the stored Adventure's scene gave that zone (its behaviours matched by
 * type), else ids derived from the map's seed and the zone's id, the same on
 * every rebuild. The region is changed and returned.
 * @param {object} region a laid zone's source
 * @param {string} zoneId the zone row's cookbook id
 * @param {string} sceneId the map's cookbook id
 * @param {object|null} [prior] the stored Adventure's scene source for the map
 */
export function withZoneIds(region, zoneId, sceneId, prior = null) {
  const was = (prior?.regions ?? []).find((r) => zoneIdOfSource(r) === zoneId);
  const seed = `${adventureCookbookId(sceneId)}|zone|${zoneId}`;
  region._id = was?._id ?? stableDocId(seed);
  const taken = new Set();
  for (const [i, behavior] of (region.behaviors ?? []).entries()) {
    const same = (was?.behaviors ?? []).find((b) => !taken.has(b._id) && b.type === behavior.type);
    if (same) taken.add(same._id);
    behavior._id = same?._id ?? stableDocId(`${seed}|behavior|${i}`);
  }
  return region;
}

/**
 * The zone Regions to lay on a map: one per zone row naming it that the map's
 * regions do not already carry. A row that cannot be laid now (`lay` answers
 * null: its book is not open, or its figures or cells are refused) keeps the
 * Region the stored Adventure's scene held for it, ids and all; a row with
 * none adds nothing. Returns the sources to append; the inputs are not changed.
 * @param {object} p
 * @param {string} p.sceneId the map's cookbook id
 * @param {object[]} p.regions the map's regions as built, a held zone's among them
 * @param {{id: string}[]} p.rows the zone rows naming the map
 * @param {(row: object) => Promise<object|null>} p.lay the zone's Region source, without ids, or null
 * @param {object|null} [p.prior] the stored Adventure's scene source for the map
 * @returns {Promise<object[]>}
 */
export async function zonesFromRows({ sceneId, regions, rows, lay, prior = null }) {
  const have = new Set((regions ?? []).map(zoneIdOfSource).filter(Boolean));
  const out = [];
  for (const row of rows) {
    if (have.has(row.id)) continue;
    const region = await lay(row);
    if (region) {
      out.push(withZoneIds(region, row.id, sceneId, prior));
      continue;
    }
    const was = (prior?.regions ?? []).find((r) => zoneIdOfSource(r) === row.id);
    if (was) out.push(JSON.parse(JSON.stringify(was)));
  }
  return out;
}

/** A link Region's end key, or "" for any other Region source. */
const linkKeyOf = (region) => String(region?.flags?.[MODULE_ID]?.cookbook?.link ?? "");

/**
 * Every link end of a book's Adventure on the scenes it carries, whatever maps
 * the world holds. An end a scene already carries (matched by its end key) is
 * kept with its ids; one it lacks is laid from `lay`, under ids derived from
 * its map's seed. Then each teleport leads to the Regions of the ends its rows
 * name, as `relative` writes a uuid, beside every stored destination `keep`
 * still resolves, and asks as `question` says. The sources in `scenes` are
 * changed in place.
 * @param {object} p
 * @param {Map<string, object>} p.scenes the Adventure's scene source by map cookbook id
 * @param {Map<string, {key: string, sceneId: string, dests: Set<string>}>} p.ends
 *   the link ends whose every row lies on these scenes, by end key
 * @param {(end: object) => object} p.lay a Region source for an end, without ids (`linkRegionData`)
 * @param {(uuid: string, region: object, behavior: object, sceneId: string) => string|null} p.keep
 *   a stored destination's absolute uuid while it still reaches a Region, else null
 * @param {(target: string, origin: string) => string} p.relative core's `buildRelativeUuid`
 * @param {(system: object, n: number) => {choice: boolean, revealed: string|null}} p.question `linkQuestion`
 * @param {Map<string, object>} [p.prior] the stored Adventure's scene source by map cookbook id; a laid end
 *   takes the ids of the end of that key it carried
 * @returns {{laid: number, repaired: number}}
 */
export function withAdventureLinks({ scenes, ends, lay, keep, relative, question, prior = new Map() }) {
  let laid = 0;
  let repaired = 0;
  const at = new Map();
  for (const end of ends.values()) {
    const scene = scenes.get(end.sceneId);
    if (!scene) continue;
    scene.regions = Array.isArray(scene.regions) ? scene.regions : [];
    let region = scene.regions.find((r) => linkKeyOf(r) === end.key);
    if (!region) {
      const seed = `${adventureCookbookId(end.sceneId)}|link|${end.key}`;
      region = lay(end);
      const was = (prior.get(end.sceneId)?.regions ?? []).find((r) => linkKeyOf(r) === end.key);
      region._id = was?._id ?? stableDocId(seed);
      const takenBehaviors = new Set();
      for (const [i, behavior] of (region.behaviors ?? []).entries()) {
        const same = (was?.behaviors ?? []).find((b) => !takenBehaviors.has(b._id) && b.type === behavior.type);
        if (same) takenBehaviors.add(same._id);
        behavior._id = same?._id ?? stableDocId(`${seed}|behavior|${i}`);
      }
      scene.regions.push(region);
      laid++;
    }
    at.set(end.key, `Scene.${scene._id}.Region.${region._id}`);
  }
  for (const [sceneId, scene] of scenes) {
    for (const region of scene.regions ?? []) {
      const key = linkKeyOf(region);
      if (!key) continue;
      const behavior = (region.behaviors ?? []).find((b) => b.type === "teleportToken");
      if (!behavior) continue;
      const system = (behavior.system ??= {});
      const named = Array.isArray(system.destinations) ? system.destinations : [];
      const kept = named.map((uuid) => ({ uuid, to: keep(uuid, region, behavior, sceneId) })).filter((d) => d.to);
      const origin = `Scene.${scene._id}.Region.${region._id}.RegionBehavior.${behavior._id}`;
      const wanted = [...(ends.get(key)?.dests ?? [])]
        .map((k) => at.get(k))
        .filter((to) => to && kept.every((d) => !(d.to === to)));
      const destinations = [...kept.map((d) => d.uuid), ...wanted.map((to) => relative(to, origin))];
      const { choice, revealed } = question(system, destinations.length);
      const changed = destinations.length !== named.length || wanted.length
        || choice !== Boolean(system.choice) || revealed !== (system.dialog?.revealed ?? null);
      system.destinations = destinations;
      system.choice = choice;
      system.dialog = { ...system.dialog, revealed };
      if (changed && named.length) repaired++;
    }
  }
  return { laid, repaired };
}

/** The id a world-form Actor uuid names, or null. */
const actorIdOf = (uuid) => /^Actor\.([A-Za-z0-9]{16})$/.exec(String(uuid ?? ""))?.[1] ?? null;

/**
 * The link fields a map implies, set on copies of the actors it carries: the
 * city's `sceneUuid`, each quarter's `regionUuid` (the region whose link flag
 * names it), and each of the book's organisations' `controls`, from its flag's
 * quarter ids through `controlledRegions`, as `claimControlledQuarters` computes them. A
 * quarter with no region gives no control; a control on another map is kept,
 * so a book's maps are linked one after another. A scene that is a part of its
 * place (`SCENE_PART_FLAG`) gives the city no `sceneUuid`: the place's own map
 * does. `actors` are not changed.
 * @param {object} scene the Adventure's scene, with its ids
 * @param {object[]} actors the carried actor sources
 * @param {string} book the book id whose organisations are given quarters
 */
export function linkFields(scene, actors, book) {
  const out = (actors ?? []).map((a) => JSON.parse(JSON.stringify(a)));
  const byId = new Map(out.map((a) => [a._id, a]));
  const sceneUuid = `Scene.${scene._id}`;
  const city = byId.get(actorIdOf(scene.flags?.[MODULE_ID]?.[SCENE_LINK_FLAG]));
  if (city?.type === LOCATION_TYPE && !scene.flags?.[MODULE_ID]?.[SCENE_PART_FLAG]) city.system = { ...city.system, sceneUuid };
  const regionOf = new Map();
  for (const region of scene.regions ?? []) {
    const quarter = byId.get(actorIdOf(region.flags?.[MODULE_ID]?.[SCENE_LINK_FLAG]));
    if (quarter?.type !== LOCATION_TYPE) continue;
    const uuid = `${sceneUuid}.Region.${region._id}`;
    quarter.system = { ...quarter.system, regionUuid: uuid };
    const id = quarter.flags?.[MODULE_ID]?.cookbook?.id;
    if (id) regionOf.set(id, uuid);
  }
  for (const actor of out) {
    const flag = actor.flags?.[MODULE_ID]?.cookbook;
    if (actor.type !== FACTION_TYPE || flag?.book !== book || !flag?.controls?.length) continue;
    const elsewhere = (actor.system?.controls ?? []).filter((uuid) => !String(uuid).startsWith(`${sceneUuid}.`));
    actor.system = { ...actor.system, controls: controlledRegions(elsewhere, flag.controls, regionOf, () => true) ?? elsewhere };
  }
  return out;
}

/** @typedef {{_id: string, folder?: string|null, system?: Record<string, unknown>, _stats?: {compendiumSource?: string|null, modifiedTime?: number|null}}} CarriedActor */

/** The links a map gives an actor (`linkFields`), which its library document need not hold. */
const MAP_LINKS = new Set(["sceneUuid", "regionUuid", "controls"]);

/**
 * An Adventure's actors as the library holds them now. A place two books print is one library document, and the book
 * imported later adds to it; the earlier book's Adventure still carries it as it was. One the library wrote after
 * `since` is taken from the library, under the id, the folder and the map links it is carried with.
 * @param {CarriedActor[]} actors the carried sources; not changed
 * @param {number} since when the Adventure was written, in milliseconds
 * @param {(actor: CarriedActor) => {uuid: string, _stats?: {modifiedTime?: number|null}, toObject: () => object} | null} shelfOf
 *   the library's document of a carried actor
 * @returns {CarriedActor[]}
 */
export function currentActors(actors, since, shelfOf) {
  /** @type {Map<string, string>} where the library's uuid of a carried actor points in the world */
  const inside = new Map(actors.flatMap(({ _id, _stats }) => (_stats?.compendiumSource ? [[_stats.compendiumSource, `Actor.${_id}`]] : [])));
  return actors.map((actor) => {
    const doc = shelfOf(actor);
    if (!doc || (doc._stats?.modifiedTime ?? 0) <= since) return actor;
    const now = /** @type {(type: string, data: unknown, map: Map<string, string>) => CarriedActor} */ (adventureRefs)("Actor", worldCopySource(doc.toObject(), new Map(), { sourceUuid: doc.uuid }), inside);
    const links = Object.entries(actor.system ?? {}).filter(([key]) => MAP_LINKS.has(key));
    return { ...now, _id: actor._id, folder: actor.folder ?? null, system: { ...now.system, ...Object.fromEntries(links) } };
  });
}

/**
 * One stand-in per carried actor (`make` builds it from the source), under
 * every id its place claims (`claimIds`), so a pin of the earlier book's row
 * finds the place a later book took it over into. The first actor to claim an
 * id keeps it, as the world's first claimant of a place does.
 * @param {object[]} actors carried actor sources
 * @param {(source: object) => object} make
 * @returns {Map<string, object>} cookbook id to stand-in
 */
export function standInsByClaim(actors, make) {
  const out = new Map();
  for (const source of actors ?? []) {
    const standIn = make(source);
    for (const id of claimIds(source?.flags?.[MODULE_ID]?.cookbook)) if (!out.has(id)) out.set(id, standIn);
  }
  return out;
}

/** How many seats and holdings of the carried organisations and domains still name the library: those the map does not set down. */
export function seatsLeft(actors) {
  let n = 0;
  for (const actor of actors ?? []) {
    if (actor?.type !== FACTION_TYPE && actor?.type !== DOMAIN_TYPE) continue;
    if (String(actor.system?.seatUuid ?? "").startsWith("Compendium.")) n++;
    for (const row of actor.system?.holdings ?? []) if (String(row?.uuid ?? "").startsWith("Compendium.")) n++;
  }
  return n;
}

/**
 * A document an import creates whenever this world lacks it: the map, the
 * book's organisations and domains, anything of a type the importer does not carry, and
 * anything the importer did not stamp (a Judge's own addition), all of which
 * core would have created too. Nothing else in the Adventure names an
 * organisation or a domain, so one a Judge deleted could not be put back any other way.
 * In a book's Adventure (`every`) every document but a folder is a root.
 */
export function isRoot(type, data, every = false) {
  if (type === "Folder") return false;
  if (every) return true;
  if (type !== "Actor" && type !== "RollTable") return true;
  if (!data?.flags?.[MODULE_ID]?.cookbook) return true;
  return type === "Actor" && (data.type === FACTION_TYPE || data.type === DOMAIN_TYPE);
}

/**
 * A kind of document the world may keep in its library rather than hold:
 * a list, a journal, an item, or an actor that is neither a place, an
 * organisation nor a domain (a person, a creature). A place and an organisation
 * must be world documents, because a map's links and tokens need them to be;
 * a domain is one like them, since it holds a place by its world uuid.
 */
export const isShelvedKind = (type, data) =>
  type === "RollTable" || type === "JournalEntry" || type === "Item"
  || (type === "Actor" && data?.type !== LOCATION_TYPE && data?.type !== FACTION_TYPE && data?.type !== DOMAIN_TYPE);

/** An Adventure's folders, each after its parent. */
function parentFirst(folders) {
  const ours = new Set(folders.map((f) => f._id));
  const ordered = [];
  const placed = new Set();
  while (ordered.length < folders.length) {
    const before = ordered.length;
    for (const f of folders) {
      if (placed.has(f._id)) continue;
      const parent = f.folder ?? null;
      if (parent && ours.has(parent) && !placed.has(parent)) continue;
      ordered.push(f);
      placed.add(f._id);
    }
    // A cycle cannot be ordered; what is left is taken as it stands.
    if (ordered.length === before) {
      for (const f of folders) {
        if (placed.has(f._id)) continue;
        ordered.push(f);
        placed.add(f._id);
      }
    }
  }
  return ordered;
}

/**
 * Which of an Adventure's documents an import creates, and where every
 * reference in what it creates points: the fill.
 *
 * Every document the Adventure carries is sorted first. HELD: the world has
 * it by id, or has its twin (the same cookbook id under another id; for a
 * folder the same type, name and parent). SHELVED: a shelved kind
 * (`isShelvedKind`) this world's library holds; in a book's Adventure, a place
 * no carried map names is one too, since nothing needs it in the world.
 * Otherwise ABSENT. A twin and a shelved document are pointed at where they
 * are. Of the absent ones, an import creates the roots (`isRoot`), whatever a
 * held document's WORLD version names, and whatever a created one names, until
 * nothing new is named; and a folder only when something created sits in it or
 * below it. A place shelved for standing on no map is absent again once a
 * held or created document names it, as a room names the place it sits in. Only what core scoped into the import (`included`) is created, and
 * a folder that is neither held nor created is dropped from what is. Nothing
 * held is written to.
 *
 * NARROWED (`roots` given): only the named documents are roots, and the closure
 * never adds a Scene a root did not name. A Scene is the one document that
 * cascades: a place names its map and a quarter's region, an organisation the
 * regions it controls, and so a closure would take every map one reached. A
 * scene delete already clears a place's two mirrors, so a created document's
 * reference to a Scene left out is dropped the same way (the scene and each of
 * its regions map to ""), and a taken-out map's own mirrors are written when it
 * comes (`mirrorCreatedLinks`). An organisation is named by nothing but another
 * organisation, so it comes only as a root.
 *
 * @param {object} p
 * @param {Record<string, object[]>} p.content the whole Adventure's sources by document name, in content order
 * @param {boolean} [p.book] a book's Adventure: every document is a root, and a place off every map may stay shelved
 * @param {Iterable<string>|null} [p.roots] `Type.<id>` keys that are the only roots; null keeps `isRoot`'s
 * @param {boolean} [p.followHeld] a held document's world version names what the fill creates; false leaves
 *   what only a held document names where it is, so a map put away is not pulled back by a place that stands
 * @param {Set<string>} p.included `Type.<id>` keys core scoped into this import
 * @param {(type: string, id: string) => boolean} p.has the world holds this id
 * @param {(type: string, data: object, parentId?: string|null) => string|null} p.twinOf the world's id for the same
 *   document under another id; a folder is asked with its parent's world id
 * @param {(type: string, data: object) => string|null} p.shelfOf the library uuid of the document, or null; asked
 *   only of a document that may stay shelved
 * @param {(type: string, id: string) => Iterable<string>} p.worldRefs `refsOf` the world's own version of a held document
 * @param {(scene: object, worldId: string) => Map<string, string>} p.regionsOf each of the Adventure scene's region
 *   uuids that differs in the world scene, mapped to the world's, or to "" where the world scene has none
 * @returns {{create: Record<string, object[]>, redirect: Map<string, string>, added: number, held: number,
 *   shelved: number, skipped: number, heldScenes: string[]}}
 */
export function fillPlan({ content, book = false, roots = null, followHeld = true, included, has, twinOf, shelfOf, worldRefs, regionsOf }) {
  const rootKeys = roots ? new Set(roots) : null;
  const redirect = new Map();
  const state = new Map();
  const source = new Map();
  const heldScenes = [];
  let held = 0;
  let shelved = 0;
  const onMap = new Set(book ? (content.Scene ?? []).flatMap((s) => [...refsOf("Scene", s)]) : []);
  const shelvable = (type, data) =>
    isShelvedKind(type, data) || (book && type === "Actor" && data?.type === LOCATION_TYPE && !onMap.has(`Actor.${data._id}`));
  // The places shelved only because no carried map shows them.
  const offMap = new Set();

  const folders = content.Folder ?? [];
  const ours = new Set(folders.map((f) => f._id));
  const worldFolder = new Map();
  for (const f of parentFirst(folders)) {
    const key = `Folder.${f._id}`;
    source.set(key, { type: "Folder", data: f });
    const parent = f.folder ?? null;
    // A parent this import would create has no world id yet, so nothing in the world is its child.
    const parentWorld = !parent ? null : ours.has(parent) ? worldFolder.get(parent) : parent;
    const twin = has("Folder", f._id) ? f._id : parentWorld === undefined ? null : twinOf("Folder", f, parentWorld);
    if (!twin) {
      state.set(key, "absent");
      continue;
    }
    state.set(key, "held");
    worldFolder.set(f._id, twin);
    if (twin !== f._id) redirect.set(key, `Folder.${twin}`);
    held++;
  }

  for (const [type, docs] of Object.entries(content)) {
    if (type === "Folder") continue;
    for (const data of docs ?? []) {
      const key = `${type}.${data._id}`;
      source.set(key, { type, data });
      const twin = has(type, data._id) ? data._id : twinOf(type, data);
      if (twin) {
        state.set(key, "held");
        held++;
        if (twin !== data._id) redirect.set(key, `${type}.${twin}`);
        if (type === "Scene") {
          // A narrowed fill that follows no held document mends only the maps it was asked for.
          if (!rootKeys || followHeld || rootKeys.has(key)) heldScenes.push(twin);
          for (const [from, to] of regionsOf(data, twin)) redirect.set(from, to);
        }
        continue;
      }
      const lib = shelvable(type, data) ? shelfOf(type, data) : null;
      if (lib) {
        state.set(key, "shelved");
        redirect.set(key, lib);
        if (!isShelvedKind(type, data)) offMap.add(key);
        shelved++;
        continue;
      }
      state.set(key, "absent");
    }
  }

  const wanted = new Set();
  const queue = [];
  const want = (key) => {
    if (state.get(key) !== "absent" || wanted.has(key) || !included.has(key)) return;
    if (rootKeys && key.startsWith("Scene.") && !rootKeys.has(key)) return;
    wanted.add(key);
    queue.push(key);
  };
  // A named place off every map loses its library pointer as well, so what
  // names it is written to name the copy this import creates.
  const named = (key) => {
    if (offMap.delete(key) && included.has(key)) {
      state.set(key, "absent");
      redirect.delete(key);
      shelved--;
    }
    want(key);
  };
  for (const [key, { type, data }] of source) if (rootKeys ? rootKeys.has(key) : isRoot(type, data, book)) want(key);
  for (const [key, { type }] of source) {
    if (!followHeld || type === "Folder" || state.get(key) !== "held") continue;
    const worldId = (redirect.get(key) ?? key).slice(type.length + 1);
    for (const ref of worldRefs(type, worldId)) named(ref);
  }
  while (queue.length) {
    const { type, data } = source.get(queue.shift());
    for (const ref of refsOf(type, data)) named(ref);
  }
  for (const key of [...wanted]) {
    let parent = source.get(key).data.folder ?? null;
    while (parent && source.has(`Folder.${parent}`)) {
      const fk = `Folder.${parent}`;
      if (state.get(fk) === "absent" && included.has(fk)) wanted.add(fk);
      parent = source.get(fk).data.folder ?? null;
    }
  }
  for (const [key, s] of state) if (key.startsWith("Folder.") && s === "absent" && !wanted.has(key)) redirect.set(key, "");
  // A map left out is no reference of what is created: its uuid and its regions' go, as a scene delete clears them.
  if (rootKeys) {
    for (const [key, s] of state) {
      if (!key.startsWith("Scene.") || s !== "absent" || wanted.has(key)) continue;
      redirect.set(key, "");
      for (const region of source.get(key).data.regions ?? []) redirect.set(`${key}.Region.${region._id}`, "");
    }
  }

  const create = {};
  let added = 0;
  for (const [type, docs] of Object.entries(content)) {
    const list = (docs ?? []).filter((d) => wanted.has(`${type}.${d._id}`)).map((d) => adventureRefs(type, d, redirect));
    if (!list.length) continue;
    create[type] = list;
    added += list.length;
  }
  const absent = [...state.values()].filter((s) => s === "absent").length;
  return { create, redirect, added, held, shelved, skipped: absent - added, heldScenes };
}

/** The `Type.<id>` keys core scoped into an import: every document it would create or update. */
export function includedKeys(toCreate, toUpdate) {
  const out = new Set();
  for (const lists of [toCreate, toUpdate]) {
    for (const [type, docs] of Object.entries(lists ?? {})) for (const d of docs ?? []) out.add(`${type}.${d._id}`);
  }
  return out;
}

/**
 * Narrow core's own lists to a fill, in place: every `toUpdate` key goes, so
 * core has nothing to overwrite and asks nothing; each `toCreate` key is
 * replaced by what the fill creates of that type, or deleted, which keeps
 * core's order for the rest. Everything a fill creates is of a type core
 * already listed, because it is only ever what core would have created.
 */
export function applyFill(toCreate, toUpdate, create) {
  for (const type of Object.keys(toUpdate)) delete toUpdate[type];
  for (const type of Object.keys(toCreate)) {
    if (create[type]?.length) toCreate[type] = create[type];
    else delete toCreate[type];
  }
}

/**
 * The folders a book's Adventure files its documents in: one per type and
 * path, each the world's own where the world has a folder of that type, name
 * and parent, else an id derived from the seed, so an import files every
 * document where the step that made it did. Answers with the sources, each
 * after its parent, and the id of a path's last folder (null for no path).
 * @param {[string, string[]][]} paths each document type and its folder names, outermost first
 * @param {(type: string, name: string, parentId: string|null) => string|null} worldFolderOf the world folder's id, or null
 * @param {string} seed the Adventure's cookbook id
 * @returns {{sources: object[], idOf: (type: string, names?: string[]) => string|null}}
 */
export function adventureFolderSources(paths, worldFolderOf, seed) {
  const sources = [];
  const byPath = new Map();
  const keyOf = (type, names) => `${type}:${JSON.stringify(names)}`;
  for (const [type, names] of paths) {
    let parent = null;
    for (let i = 0; i < names.length; i++) {
      const key = keyOf(type, names.slice(0, i + 1));
      if (!byPath.has(key)) {
        const parentId = parent?._id ?? null;
        const source = {
          _id: worldFolderOf(type, names[i], parentId) ?? stableDocId(`${seed}|folder|${key}`),
          name: names[i], type, folder: parentId, sorting: "a",
          flags: { [MODULE_ID]: { cookbook: folderStamp(type, names[i]) } },
        };
        byPath.set(key, source);
        sources.push(source);
      }
      parent = byPath.get(key);
    }
  }
  return { sources, idOf: (type, names = []) => (names.length ? (byPath.get(keyOf(type, names))?._id ?? null) : null) };
}

/**
 * A copy with every `_stats` removed, at any depth, and every document's
 * `flags["acks-extras"].cookbook.run` (`withoutRun`, path-exact: no other key
 * named `run` goes): what a write stamps says nothing about content.
 */
export function withoutStats(value) {
  if (Array.isArray(value)) return value.map(withoutStats);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, v] of Object.entries(value)) if (key !== "_stats") out[key] = withoutStats(key === "flags" ? withoutRun(v) : v);
  return out;
}

/** The hash a book's Adventure records of what it was assembled from. */
export const sourcesHashOf = (source) => hash36(JSON.stringify(withoutStats(source)));

/**
 * How long after its write a book's Adventure may still be moved by the write
 * itself: the stamp records the write's time in a second write, which moves
 * the document's own modified time once more.
 */
export const WRITE_SLACK_MS = 60_000;

/**
 * What a run does with a book's Adventure. ABSENT: the shelf lacks it, so it
 * is written. EDITED: its own modified time is past the write the stamp
 * records (`writtenAt`), so it is the Judge's and kept. STALE: the stamp's
 * `sourcesHash` differs from the one just assembled, so it is rebuilt. HELD
 * otherwise. A stamp without `writtenAt` reads as unedited. With `force` a
 * present Adventure is STALE whatever its stamp says: the Judge asked for the
 * rewrite, an edit of their own included.
 * @param {{stamp?: object|null, modifiedTime?: number|null, sourcesHash: string, force?: boolean}} p
 *   `stamp` null when the shelf lacks the Adventure
 * @returns {"absent"|"edited"|"stale"|"held"}
 */
export function bookAdventureState({ stamp = null, modifiedTime = null, sourcesHash, force = false }) {
  if (!stamp) return "absent";
  if (force) return "stale";
  const at = Number(stamp.writtenAt);
  if (Number.isFinite(at) && at > 0 && Number(modifiedTime) - at > WRITE_SLACK_MS) return "edited";
  return stamp.sourcesHash === sourcesHash ? "held" : "stale";
}

/**
 * What a rebuild of one book deletes, out of the rows `bookDocuments` lists
 * for it: a document the book is the primary owner of (`ownerOf` its stamp),
 * never one another book owns that merged one of this book's ids, never a
 * world copy of a library document (the Judge's), never a character a player
 * owns. Scenes are no row of the list and are never deleted: they are world
 * documents owned by nobody, and the Judge's walls and tokens stand on them.
 * @param {{type: string, doc: object}[]} rows
 * @param {{ownerOf: (doc: object) => string|null, isWorldCopy: (doc: object) => boolean, isPlayers: (doc: object) => boolean}} deps
 * @returns {{type: string, doc: object}[]} the rows to delete, in the order given
 */
export function adventureDropRows(rows, bookId, { ownerOf, isWorldCopy, isPlayers }) {
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    // The library's copy and the world twin it is filed under are both the
    // book's; a row with no twin names one document twice.
    for (const doc of [row.doc, row.filed]) {
      if (!doc || seen.has(doc)) continue;
      seen.add(doc);
      if (ownerOf(doc) === bookId && !isWorldCopy(doc) && !isPlayers(doc)) out.push({ type: row.type, doc });
    }
  }
  return out;
}
