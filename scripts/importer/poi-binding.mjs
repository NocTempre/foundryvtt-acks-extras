/**
 * Points of interest in a settlement book — the Foundry-free half of binding
 * them to PLACES.
 *
 * A city gazetteer prints its quarters as groups: "<Quarter> — Points of
 * Interest" for the places, "<Quarter> — Notable Residents" for the people
 * who live there, and "<Quarter> — Overview" for what the book says of the
 * quarter itself. A keyed place in the first two becomes a location actor,
 * inside the quarter's own place, which sits inside the city's; the overview is that
 * quarter place's own notes, so it makes no actor of its own. A group of any
 * other shape (a hideout, a cult, a party) keeps the page path it always had.
 * The group words are the register's own vocabulary for the book's structure,
 * not the book's prose.
 *
 * A region's gazetteer is not a settlement: its keyed sites, its overview and
 * the places a book draws on its map sit under the whole group names in
 * `REGION_GROUPS`, which the quarter parse never takes, so nothing that reads
 * quarters sees a region.
 *
 * An adventure's keyed areas belong to KEY SPACES (a fort, a dungeon level),
 * since its numbering starts again in each: a row names its space and the
 * place it sits inside (`meta.space`, `meta.parent`), and a space is the row
 * the others name. Each is a place under its parent, the spaces under the
 * book's own place, and what a room's stat lines name are its occupants.
 */
import { MODULE_ID } from "./constants.mjs";
import { isPlaceRole } from "../location/constants.mjs";
import { LOCATION_TYPE } from "../lib/place-kind.mjs";
import { creatureKeys } from "../lib/vocab.mjs";
import { LAIR_KEY, lairData } from "../lib/lair-logic.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import { hash36, printKey } from "./printed-name.mjs";
import { marketEntryId } from "./market-profile-binding.mjs";

/** The group suffixes a settlement book prints per quarter, and what each holds. */
const POI_GROUPS = Object.freeze({ "Points of Interest": "poi", "Notable Residents": "residents", Overview: "overview" });

/**
 * The whole group names a region's gazetteer is filed under, and what each holds.
 * A `pin` is a place a book draws on the region map and prints no gazetteer
 * paragraph for: a row with a neutral label, a locator and a position, no prose.
 */
export const REGION_GROUPS = Object.freeze({ "Region — Sites": "site", "Region — Overview": "overview", "Region — Map places": "pin" });

/**
 * Which part of a region a group names, or null for any other group.
 * @returns {{kind: "site"|"overview"|"pin"}|null}
 */
export function regionGroupOf(group) {
  const key = String(group ?? "").trim();
  return Object.hasOwn(REGION_GROUPS, key) ? { kind: REGION_GROUPS[key] } : null;
}

/**
 * Which quarter a group names, and which part of it — or null for a group of
 * any other shape, a region's included.
 * @returns {{district: string, kind: "poi"|"residents"|"overview"}|null}
 */
export function poiGroupOf(group) {
  if (regionGroupOf(group)) return null;
  const m = /^(.+?)\s+—\s+(Points of Interest|Notable Residents|Overview)\s*$/u.exec(String(group ?? "").trim());
  return m ? { district: m[1].trim(), kind: POI_GROUPS[m[2]] } : null;
}

/**
 * Whether a cookbook entry belongs to a quarter's places: a keyed place bound
 * as an actor, or the quarter's overview bound as its place's notes. Either
 * way it is not a journal page.
 */
export const isPoiEntry = (entry) => entry?.kind === "kind.location" && !!poiGroupOf(entry?.meta?.group);

/** Whether a cookbook entry is a quarter's own overview — the quarter place's notes, not a place. */
export const isDistrictOverview = (entry) => isPoiEntry(entry) && poiGroupOf(entry.meta.group).kind === "overview";

const slug = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");

/** The cookbook id a quarter's own place is claimed under: one per book and quarter. */
export const districtPlaceId = (book, district) => `${book}.district.${slug(district)}`;

/**
 * Actor data for a quarter's own place. Built empty by whichever step meets
 * the quarter first, found by its id on a second run, and given its prose by
 * the quarter's overview entry when the book prints one.
 */
export function districtPlaceData({ book, bookLabel = "", district, parentUuid = "", folderId = null }) {
  return {
    name: district,
    type: LOCATION_TYPE,
    img: "icons/svg/city.svg",
    folder: folderId,
    system: { region: bookLabel, notes: "", parentUuid },
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id: districtPlaceId(book, district), book, kind: "kind.location" }, { run: false, require: ["id", "book", "kind"] }),
      },
    },
  };
}

/** Whether a cookbook entry is one of a region's keyed sites. */
export const isRegionSite = (entry) => entry?.kind === "kind.location" && regionGroupOf(entry?.meta?.group)?.kind === "site";

/**
 * Whether a cookbook entry is a place a region map draws and no gazetteer
 * describes (the `pin` group): a place, never a journal page, whose name a row
 * reads from a table cell or a span of running text.
 */
export const isMapPlace = (entry) => entry?.kind === "kind.location" && regionGroupOf(entry?.meta?.group)?.kind === "pin";

/** Whether a cookbook entry is a region's own overview — the region place's notes, not a site. */
export const isRegionOverview = (entry) => entry?.kind === "kind.location" && regionGroupOf(entry?.meta?.group)?.kind === "overview";

/** The cookbook id a region's own place is claimed under: one per book. */
export const regionPlaceId = (book) => `${book}.region`;

/**
 * Actor data for a region's own place, shaped like a quarter's: built empty
 * under the book's label (the id when there is none), never a name read off
 * the page, and given its prose by the region's overview entry when the book
 * prints one.
 */
export function regionPlaceData({ book, bookLabel = "", folderId = null }) {
  return {
    name: bookLabel || book,
    type: LOCATION_TYPE,
    img: "icons/svg/mountain.svg",
    folder: folderId,
    system: { region: bookLabel, notes: "", parentUuid: "" },
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id: regionPlaceId(book), book, kind: "kind.location" }, { run: false, require: ["id", "book", "kind"] }),
      },
    },
  };
}

/** The adventure's own id — one per book, so its rooms nest under one place. */
export const adventurePlaceId = (book) => `${book}.adventure`;

/**
 * Actor data for the adventure the areas belong to.
 *
 * The place the rooms nest under: an identity and no prose of its own. The
 * `ose` flag and `kind.oseAdventure` are the stamp a world already holds on
 * such a place, whatever book made it, and are written as they stand.
 */
export function adventurePlaceData({ book, bookLabel, folderId = null }) {
  return {
    name: bookLabel || book,
    type: LOCATION_TYPE,
    folder: folderId,
    system: { region: bookLabel, notes: "", parentUuid: "" },
    flags: {
      [MODULE_ID]: {
        ose: { kind: "adventure", sourceId: book, sourceLabel: bookLabel, origin: "page" },
        cookbook: sourceStamp({ id: adventurePlaceId(book), book, kind: "kind.oseAdventure" }, { run: false, require: ["id", "book", "kind"] }),
      },
    },
  };
}

/**
 * Where a region's keyed site lands, as the cookbook id of the place it is
 * claimed under: the market record's place when its row names a market
 * (`meta.market`), the book's own settlement when it says `place: "adventure"`
 * or names a market whose record does, else a place of its own under its own
 * id. One answer for the place step and the map step, so a site's token stands
 * on the document its text was written to.
 *
 * @param {string} bookId
 * @param {object} entry the site's cookbook entry
 * @param {string} id the site's cookbook id
 * @param {Record<string, object>} [entries] the book's entries, to read a named market's record
 * @returns {{claimId: string, onto: "market"|"adventure"|"site"}}
 */
export function regionSiteClaim(bookId, entry, id, entries = {}) {
  const market = entry?.meta?.market;
  if (market) {
    const claimId = marketEntryId(bookId, market);
    return entries[claimId]?.meta?.place === "adventure" ? { claimId: adventurePlaceId(bookId), onto: "adventure" } : { claimId, onto: "market" };
  }
  if (entry?.meta?.place === "adventure") return { claimId: adventurePlaceId(bookId), onto: "adventure" };
  return { claimId: id, onto: "site" };
}

/**
 * The cookbook id of the place a market stands on: the place a grid column
 * names (`meta.markets`), else the one its record names (`meta.place`), where
 * "adventure" is the book's own settlement (`adventurePlaceId`); a market
 * that names none stands on a place of its own (`marketEntryId`). The market
 * step, the domain step and a column's pair (`placePairs`) name the same
 * place by it.
 * @param {string} bookId
 * @param {string} market the market's ordinal key (`mkt<n>`)
 * @param {Record<string, object>} entries the book's cookbook entries
 * @returns {string}
 */
export function marketPlaceId(bookId, market, entries) {
  const all = Object.values(entries ?? {});
  const column = all.find((e) => e.kind === "kind.marketGrid" && e.meta?.markets?.[market]?.place)?.meta.markets[market].place;
  const record = all.find((e) => e.kind === "kind.marketRecord" && e.meta?.market === market && e.meta?.place)?.meta.place;
  const at = column ?? record ?? null;
  return at === "adventure" ? adventurePlaceId(bookId) : at ?? marketEntryId(bookId, market);
}

/**
 * Actor data for one keyed point of interest. `notes` is the page's own text,
 * already materialized (`entryText`), reference last — the same text the
 * journal page carried, on the thing a place is; `gmNotes` is that text where
 * players open the place, as one they carouse at. `roster` is its occupant rows
 * (`lib/place.mjs:occupantRow`), where it has any. The stamp keeps the name
 * as built (`printed`), which is how a later printing taking the place over
 * tells a Judge's rename from its own (`place-pair.mjs`). `lairOf` is the
 * cookbook id of the monster the place is the lair of (`meta.of`), written as
 * the place's lair flag (`lib/lair.mjs`); it resolves to the library's actor
 * whenever that monster is imported.
 */
export function poiLocationData({
  name, entryId, notes = "", gmNotes = "", book, bookLabel = "", district = "", parentUuid = "", folderId = null, role = "", roster = [], lairOf = "",
}) {
  return {
    name,
    type: LOCATION_TYPE,
    img: "icons/svg/house.svg",
    folder: folderId,
    // `role` is written only when it names a registered place role.
    system: {
      region: district || bookLabel, notes, ...(gmNotes ? { gmNotes } : {}), parentUuid, ...(isPlaceRole(role) ? { role } : {}), ...(roster.length ? { roster } : {}),
    },
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id: entryId, book, kind: "kind.location", printed: name }, { run: false, require: ["id", "book", "kind"] }),
        ...(lairOf ? { [LAIR_KEY]: lairData(lairOf) } : {}),
      },
    },
  };
}

/** The key spaces a book's rows name (`meta.space`), by cookbook id. */
export const keySpacesOf = (entries) => new Set(Object.values(entries ?? {}).map((e) => e?.meta?.space).filter(Boolean));

/**
 * Whether a cookbook entry is a keyed area of a key space, or a space itself:
 * a place, never a journal page. A place whose row states its carousing is one
 * too, in no space.
 * @param {object} entry
 * @param {string} id the entry's cookbook id
 * @param {Set<string>} spaces the book's `keySpacesOf`
 */
export const isKeyedPlace = (entry, id, spaces) => entry?.kind === "kind.location" && (Boolean(entry.meta?.space ?? entry.carousing ?? entry.lodging) || spaces.has(id));

/**
 * The cookbook id of the place a keyed place sits inside: its parent, else its
 * space, else the book's own place. A space sits in the book's place.
 */
export const keyedParentId = (entry, book) => entry?.meta?.parent ?? entry?.meta?.space ?? adventurePlaceId(book);

/**
 * A keyed place's occupants in printed order. The executor returns the
 * `occupants.<i>.<part>` fields as one object keyed `"<i>.<part>"`; this
 * regroups them, and drops one whose label read no name.
 * @param {object} fields an executed node's fields
 * @returns {Array<{index: number, name: {text: string, ref?: string}, count: number|string|null, stats: object|null}>}
 */
export function occupantsOf(fields) {
  const byIndex = new Map();
  for (const [key, value] of Object.entries(fields?.occupants ?? {})) {
    const m = /^(\d+)\.(name|count|stats)$/.exec(key);
    if (!m) continue;
    const index = Number(m[1]);
    if (!byIndex.has(index)) byIndex.set(index, { index, name: null, count: null, stats: null });
    byIndex.get(index)[m[2]] = value ?? null;
  }
  return [...byIndex.values()].sort((a, b) => a.index - b.index).filter((o) => String(o.name?.text ?? "").trim());
}

/**
 * An occupant's roster figures. A whole count is the row's quantity; a count
 * printed any other way (dice, "1 or 2") stays text for the notes, since a
 * roster row holds a number; where that text is a die expression alone it is
 * also the row's `formula`, in the shape a Roll takes. The hit points are the
 * per-creature list where the line prints one, else its single figure.
 * @returns {{quantity: number|null, countText: string, hp: number[], formula: string}}
 */
export function occupantFigures({ count = null, stats = null } = {}) {
  const quantity = Number.isInteger(count) && count > 0 ? count : null;
  const countText = quantity == null && count != null && String(count).trim() ? String(count).trim() : "";
  const hp = Array.isArray(stats?.hpList) && stats.hpList.length ? stats.hpList.filter(Number.isInteger)
    : Number.isInteger(stats?.hp) ? [stats.hp] : [];
  const squeezed = countText.replace(/\s+/g, "").toLowerCase();
  const formula = /^\d*d\d+(?:[+-]\d+)?$/.test(squeezed) ? squeezed : "";
  return { quantity, countText, hp, formula };
}

/**
 * The register of creature replacements (`register/_refs`): where ACKS II
 * prints a creature a first-edition book names, or names it differently, the
 * pair a reviewer authored. A row is keyed by the hash of one folded form of
 * the label (`hash36` of a `creatureKeys` form, so a label for several and a
 * label for one meet the same key), names the ACKS II monster row, and the books
 * it was reviewed for; it ships no name.
 */
export const CREATURE_REPLACEMENTS = "creatureReplacement";

/**
 * The cookbook id of the ACKS II spell a printed name is registered to for `bookId` (`register/_refs/spellReplacement.json`), or null.
 * @param {string} name the spell as the page prints it
 * @param {Record<string, {ref: string, books: string[]}>|undefined} pairs the register's table, keyed by the name's `printKey`
 * @param {string} bookId
 * @returns {string|null}
 */
export function spellReplacementOf(name, pairs, bookId) {
  const row = pairs?.[printKey(name)];
  return row?.books.includes(bookId) ? row.ref : null;
}

/**
 * The cookbook id of the ACKS II monster a stat-line label is registered to for
 * `bookId`, or null. The first form of the label to find a row answers, and a
 * row answers only for a book it names. A label is registered or it is not:
 * nothing is guessed at here.
 * @param {string} label the creature as the page prints it
 * @param {Record<string, {ref: string, books: string[]}>|null|undefined} pairs the register's table
 * @param {string} bookId the book whose room the label stands in
 * @returns {string|null}
 */
export function replacementOf(label, pairs, bookId) {
  if (!pairs) return null;
  for (const form of creatureKeys(label)) {
    const row = pairs[hash36(form)];
    if (row?.ref && row.books?.includes(bookId)) return row.ref;
  }
  return null;
}
