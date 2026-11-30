/**
 * A settlement's keyed places arrive as PLACES, nested quarter → city.
 *
 * Two things this guards. The group words that mark a quarter's points of
 * interest, its residents and its overview are the register's own vocabulary,
 * so the parse must take exactly those and no other group shape — a hideout, a
 * cult or a party group stays on the page path until it is bound as what it
 * is. And the data a place is built from must carry its cookbook identity, so
 * the presence claim finds it on a second run instead of building it twice,
 * and the `kind.location` stamp the audit reads.
 *
 * The foot of the file reads the shipped AX3 cookbook: every keyed place it
 * holds must belong to a quarter (or the journal step would write pages beside
 * the actors), nothing that is not a place may be taken for one, and a quarter
 * has at most one overview, since two would race for one place's notes. It
 * reads the AX1 cookbook too: every location row is a keyed place, and every
 * place's parent is a keyed place of the book or the book's own.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  poiGroupOf, isPoiEntry, isDistrictOverview, districtPlaceId, districtPlaceData, poiLocationData,
  REGION_GROUPS, regionGroupOf, isRegionSite, isRegionOverview, regionPlaceId, regionPlaceData,
  keySpacesOf, isKeyedPlace, keyedParentId, occupantsOf, occupantFigures, adventurePlaceId, adventurePlaceData,
} from "../../scripts/importer/poi-binding.mjs";
import { creatureKeys, nameKeys } from "../../scripts/lib/vocab.mjs";
import { LOCATION_TYPE, isPlaceRole } from "../../scripts/location/constants.mjs";
import { MODULE_ID } from "../../scripts/importer/constants.mjs";

let failed = 0;
const check = (name, got, want) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) {
    console.error(`FAIL ${name}\n  got:  ${g}\n  want: ${w}`);
    failed++;
  }
};
const ok = (name, cond, detail = "") => {
  if (!cond) {
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
};

/* ---------------- the group parse ---------------- */

check("a quarter's points of interest", poiGroupOf("Old District — Points of Interest"), { district: "Old District", kind: "poi" });
check("a quarter's residents", poiGroupOf("Temple District — Notable Residents"), { district: "Temple District", kind: "residents" });
check("a quarter's own overview", poiGroupOf("Lake District — Overview"), { district: "Lake District", kind: "overview" });
check("stray whitespace is the register's, not the quarter's", poiGroupOf("  Old District — Points of Interest  "), { district: "Old District", kind: "poi" });
check("an organisation inside a quarter is not a point of interest", poiGroupOf("Temple District — Smugglers' Cellar"), null);
check("nor is a cult", poiGroupOf("Lake District — Moon Cult"), null);
check("nor a party", poiGroupOf("NPC Party — Iron Company"), null);
check("nor the city's own overview", poiGroupOf("Harbourtown"), null);
check("a hyphen is not the register's dash", poiGroupOf("Old District - Points of Interest"), null);
check("no group, no quarter", poiGroupOf(undefined), null);
check("a group that is only the suffix names no quarter", poiGroupOf("— Points of Interest"), null);

/* ---------------- which entries bind ---------------- */

const poiGroup = { group: "Plaza District — Points of Interest" };
ok("a keyed place in a quarter binds", isPoiEntry({ kind: "kind.location", meta: poiGroup }));
ok("a resident's stat block is a creature, not a place", !isPoiEntry({ kind: "kind.npc", meta: poiGroup }));
ok("a keyed place outside any quarter stays a page", !isPoiEntry({ kind: "kind.location", meta: { group: "Bridge District — Sun Keep" } }));
ok("a keyed place with no group stays a page", !isPoiEntry({ kind: "kind.location" }));
ok("nothing is not an entry", !isPoiEntry(null));

const overviewGroup = { group: "Plaza District — Overview" };
ok("a quarter's overview is kept off the page path", isPoiEntry({ kind: "kind.location", meta: overviewGroup }));
ok("and is the quarter's notes, not a place", isDistrictOverview({ kind: "kind.location", meta: overviewGroup }));
ok("a point of interest is not an overview", !isDistrictOverview({ kind: "kind.location", meta: poiGroup }));
ok("an overview of another kind is nothing here", !isDistrictOverview({ kind: "kind.npc", meta: overviewGroup }));
ok("nothing is not an overview", !isDistrictOverview(null));

/* ---------------- ids ---------------- */

check("a quarter's place is claimed per book and quarter", districtPlaceId("ax3", "Old District"), "ax3.district.old-district");
check("a quarter's punctuation does not reach the id", districtPlaceId("ax3", "  St. Ambrose's Quarter! "), "ax3.district.st-ambrose-s-quarter");
ok("two spellings of one quarter claim one place", districtPlaceId("ax3", "Old District") === districtPlaceId("ax3", "OLD  DISTRICT"));

/* ---------------- the quarter's place ---------------- */

const district = districtPlaceData({ book: "ax3", bookLabel: "Harbourtown", district: "Old District", parentUuid: "Actor.city", folderId: "F1" });
check("a quarter is a place", district.type, LOCATION_TYPE);
check("named after itself", district.name, "Old District");
check("inside the city", district.system.parentUuid, "Actor.city");
check("in the book's folder", district.folder, "F1");
check("built empty, for the overview to fill", district.system.notes, "");
check("regioned by the book", district.system.region, "Harbourtown");
check("claimed under its id", district.flags[MODULE_ID].cookbook, { id: "ax3.district.old-district", book: "ax3", kind: "kind.location", unaudited: true });
check("an unparented quarter is still a place", districtPlaceData({ book: "ax3", district: "Old District" }).system.parentUuid, "");

/* ---------------- the point of interest ---------------- */

const notes = "<p>The gate stands open by day.</p><p><em>AX3 p.69</em></p>";
const place = poiLocationData({
  name: "1. Salt Gate (“Sea Door”)", entryId: "ax3.poi1", notes, book: "ax3", bookLabel: "Harbourtown",
  district: "Old District", parentUuid: "Actor.quarter", folderId: "F1",
});
check("a point of interest is a place", place.type, LOCATION_TYPE);
check("named as the caller read it off the page", place.name, "1. Salt Gate (“Sea Door”)");
check("inside its quarter", place.system.parentUuid, "Actor.quarter");
check("carrying the page's text as it was materialized", place.system.notes, notes);
check("regioned by its quarter", place.system.region, "Old District");
check("claimed under the entry's own id, the name it was built under kept", place.flags[MODULE_ID].cookbook, {
  id: "ax3.poi1", book: "ax3", kind: "kind.location", unaudited: true, printed: "1. Salt Gate (“Sea Door”)",
});
check("in the book's folder", place.folder, "F1");
check("with core's house for a picture", place.img, "icons/svg/house.svg");
check("a place with no quarter falls back to the book for its region", poiLocationData({ name: "X", entryId: "b.x", book: "b", bookLabel: "Book" }).system.region, "Book");

/* ---------------- a place's role ---------------- */

const base = { name: "X", entryId: "b.x", book: "b", bookLabel: "Book" };
check("a registered role is written to the place", poiLocationData({ ...base, role: "gate" }).system.role, "gate");
check("an unknown role is not written", "role" in poiLocationData({ ...base, role: "keep" }).system, false);
check("no role, no field", "role" in poiLocationData(base).system, false);
check("a blank role is not written", "role" in poiLocationData({ ...base, role: "" }).system, false);
check("a registered key is a role", isPlaceRole("gate"), true);
check("an unregistered key is not", isPlaceRole("keep"), false);
check("blank is not a role", isPlaceRole(""), false);
check("a prototype key is not a role", isPlaceRole("toString"), false);
check("a non-string is not a role", isPlaceRole(undefined), false);

/* ---------------- a region's sites ---------------- */

check("the region's sites", regionGroupOf("Region — Sites"), { kind: "site" });
check("the region's own overview", regionGroupOf("  Region — Overview "), { kind: "overview" });
check("a quarter's group is no region's", regionGroupOf("Old District — Points of Interest"), null);
check("a prototype key is no group", regionGroupOf("toString"), null);
check("no group, no region", regionGroupOf(undefined), null);
check("the region's overview is never taken for a quarter called Region", poiGroupOf("Region — Overview"), null);
check("every region group is closed to the quarter parse", Object.keys(REGION_GROUPS).filter((g) => poiGroupOf(g)), []);

const siteRow = { kind: "kind.location", meta: { group: "Region — Sites" } };
const regionOverviewRow = { kind: "kind.location", meta: { group: "Region — Overview" } };
ok("a keyed site is a region site", isRegionSite(siteRow));
ok("and no point of interest", !isPoiEntry(siteRow));
ok("a region's overview is the region's notes", isRegionOverview(regionOverviewRow));
ok("and no quarter's", !isPoiEntry(regionOverviewRow) && !isDistrictOverview(regionOverviewRow));
ok("an overview is not a site", !isRegionSite(regionOverviewRow));
ok("a site is not an overview", !isRegionOverview(siteRow));
ok("a point of interest is no region site", !isRegionSite({ kind: "kind.location", meta: poiGroup }));
ok("nor a quarter's overview a region's", !isRegionOverview({ kind: "kind.location", meta: overviewGroup }));
ok("a person in the sites group is not a site", !isRegionSite({ kind: "kind.npc", meta: siteRow.meta }));
ok("nothing is not a site", !isRegionSite(null) && !isRegionOverview(null));

check("a region's place is claimed once per book", regionPlaceId("zz"), "zz.region");
const regionPlace = regionPlaceData({ book: "zz", bookLabel: "Invented Book", folderId: "F2" });
check("a region is a place", regionPlace.type, LOCATION_TYPE);
check("named after its book", regionPlace.name, "Invented Book");
check("or its id when the book has no label", regionPlaceData({ book: "zz" }).name, "zz");
check("standing in nothing", regionPlace.system.parentUuid, "");
check("built empty, for the overview to fill", regionPlace.system.notes, "");
check("in the book's folder", regionPlace.folder, "F2");
check("claimed under its id", regionPlace.flags[MODULE_ID].cookbook, { id: "zz.region", book: "zz", kind: "kind.location", unaudited: true });

/* ---------------- the shipped AX3 cookbook ---------------- */

const here = dirname(fileURLToPath(import.meta.url));
const ax3 = JSON.parse(readFileSync(join(here, "..", "..", "cookbook", "ax3.json"), "utf8"));
const entries = Object.values(ax3.entries ?? {});
const ax3Spaces = keySpacesOf(ax3.entries);
const locations = Object.entries(ax3.entries ?? {}).filter(([id, e]) => e.kind === "kind.location" && !isKeyedPlace(e, id, ax3Spaces)).map(([, e]) => e);
ok("AX3 holds keyed places", locations.length > 0);
const unbound = locations.filter((e) => !isPoiEntry(e) && !isRegionSite(e) && !isRegionOverview(e)).map((e) => e.name);
check("every place of AX3 outside a key space belongs to some quarter or to the region", unbound, []);
const mistaken = entries.filter((e) => e.kind !== "kind.location" && isPoiEntry(e)).map((e) => e.name);
check("nothing that is not a place is taken for one", mistaken, []);
check("every role AX3 names is a registered place role", entries.filter((e) => e.meta?.role && !isPlaceRole(e.meta.role)).map((e) => e.name), []);
const quartered = locations.filter((e) => !isRegionSite(e) && !isRegionOverview(e));
const quarters = new Set(quartered.map((e) => poiGroupOf(e.meta?.group)?.district));
ok("every point of interest names a quarter", ![...quarters].includes(undefined));
const overviews = quartered.filter(isDistrictOverview).map((e) => poiGroupOf(e.meta.group).district);
check("no quarter is described twice", overviews.length, new Set(overviews).size);
const undescribed = [...quarters].filter((q) => !overviews.includes(q));
check("every quarter AX3 keys places in has its overview", undescribed, []);

// The region's sites are the book's own place names too: a label built from
// the site number, a name read off the page by that number, one overview.
const sites = Object.entries(ax3.entries ?? {}).filter(([, e]) => isRegionSite(e));
ok("AX3 keys sites in its region", sites.length > 0);
check("every site ships a label built from its number", sites.filter(([, e]) => !/^Site \d+$/.test(e.name)).map(([id]) => id), []);
check("under an id built from its number", sites.filter(([id, e]) => id !== `ax3.site${e.name.slice(5)}`).map(([id]) => id), []);
check(
  "and reads its printed name off the page by that number",
  sites.filter(([, e]) => e.fields?.name?.op !== "heading" || e.fields.name.number !== `${e.name.slice(5)}.` || "text" in e.fields.name).map(([id]) => id),
  [],
);
check("the region is described once", entries.filter(isRegionOverview).length, 1);

// A keyed place is the book's own proper name, so the cookbook ships none of
// it: a label built from the key number, and a name read off the page.
const keyed = Object.entries(ax3.entries ?? {}).filter(([, e]) => e.kind === "kind.location" && poiGroupOf(e.meta?.group)?.kind === "poi");
ok("AX3 keys places in its quarters", keyed.length > 0);
check("every keyed place ships a label built from its number", keyed.filter(([, e]) => !/^POI \d+[A-Za-z]?(?:\/\d+[A-Za-z]?)?$/.test(e.name)).map(([id]) => id), []);
check("under an id built from its number", keyed.filter(([id, e]) => id !== `ax3.poi${e.name.slice(4).split("/")[0]}`).map(([id]) => id), []);
check("and reads its printed name off the page", keyed.filter(([, e]) => e.fields?.name?.op !== "heading" || !e.fields.name.number || "text" in e.fields.name).map(([id]) => id), []);
check("by the number its label is built from", keyed.filter(([, e]) => e.fields?.name?.number !== `${e.name.slice(4)}.`).map(([id]) => id), []);

/* ---------------- key spaces (invented rows) ---------------- */

const spaceRows = {
  "zz.keep": { kind: "kind.location", name: "Keep" },
  "zz.keep1": { kind: "kind.location", name: "Keep 1", meta: { space: "zz.keep", parent: "zz.keep" } },
  "zz.keep1a": { kind: "kind.location", name: "Keep 1a", meta: { space: "zz.keep", parent: "zz.keep1" } },
  "zz.loft1": { kind: "kind.location", name: "Loft 1", meta: { space: "zz.loft" } },
  "zz.loft": { kind: "kind.location", name: "Loft" },
  "zz.well": { kind: "kind.location", name: "Well" },
  "zz.npc1": { kind: "kind.npc", name: "NPC 1", meta: { space: "zz.keep" } },
};
const spaces = keySpacesOf(spaceRows);
check("a key space is a row another row names as its space", [...spaces].sort(), ["zz.keep", "zz.loft"]);
check("its areas and the spaces themselves are keyed places; a row of no space, or not a location, is not",
  Object.entries(spaceRows).filter(([id, e]) => isKeyedPlace(e, id, spaces)).map(([id]) => id).sort(),
  ["zz.keep", "zz.keep1", "zz.keep1a", "zz.loft", "zz.loft1"]);
check("a place sits in its parent, else its space, else the book's own place",
  ["zz.keep1a", "zz.loft1", "zz.keep"].map((id) => keyedParentId(spaceRows[id], "zz")), ["zz.keep1", "zz.loft", "zz.adventure"]);

/* ---------------- occupants ---------------- */

const occFields = {
  occupants: {
    "1.name": { text: "Lantern Moths" }, "1.count": "2d4", "1.stats": { hp: 3 },
    "0.name": { text: "Kiln Wardens", ref: "zz.warden" }, "0.count": 3, "0.stats": { hp: 9, hpList: [9, 7, 4] },
    "2.name": { text: "" }, "2.count": null, "2.stats": null,
    "3.name": { text: "Ash Hound" }, "3.count": null, "3.stats": { ac: 4 },
  },
};
const occ = occupantsOf(occFields);
check("occupants regroup by index in printed order, a nameless one dropped", occ.map((o) => [o.index, o.name.text]), [[0, "Kiln Wardens"], [1, "Lantern Moths"], [3, "Ash Hound"]]);
check("a whole count is the quantity, and the hit points are the per-creature list", occupantFigures(occ[0]), { quantity: 3, countText: "", hp: [9, 7, 4], formula: "" });
check("a count printed as dice stays text and is also the formula, beside the single hit-point figure", occupantFigures(occ[1]), { quantity: null, countText: "2d4", hp: [3], formula: "2d4" });
check("no count and no hit points is neither", occupantFigures(occ[2]), { quantity: null, countText: "", hp: [], formula: "" });
check("a node with no occupants has none", occupantsOf({}), []);

/* ---------------- a label naming several meets the name of one ---------------- */

const meets = (label, name) => [...creatureKeys(label)].some((k) => nameKeys(name).has(k));
ok("a plural label meets the catalogue's head-first name", meets("Giant Kilnbats", "Kilnbat, Giant"));
ok("and the plain singular", meets("Ash Hounds", "Ash Hound"));
ok("-ies to -y", meets("Lamp Fairies", "Lamp Fairy"));
ok("-ies to -ie", meets("Ash Zombies", "Ash Zombie"));
ok("-ves to -f", meets("Kiln Wolves", "Kiln Wolf"));
ok("-men to -man", meets("Kilnmen", "Kilnman"));
ok("the count in brackets is not part of the name", meets("Ash Hounds (6)", "Ash Hound"));
ok("a singular label still meets its own name", meets("Ash Hound", "Ash Hound"));
ok("a word that ends in ss is not made singular", !meets("Kiln Moss", "Kiln Mos"));
ok("a different creature is not met", !meets("Ash Hounds", "Ash Hare"));

/* ---------------- AX1's shipped cookbook: every keyed area is a place ---------------- */

const ax1 = JSON.parse(readFileSync(join(here, "..", "..", "cookbook", "ax1.json"), "utf8")).entries;
const ax1Spaces = keySpacesOf(ax1);
const ax1Locations = Object.entries(ax1).filter(([, e]) => e.kind === "kind.location");
ok("AX1 keys its areas in spaces", ax1Spaces.size > 0 && [...ax1Spaces].every((id) => ax1[id]?.kind === "kind.location"));
const unkeyed = ax1Locations.filter(([id, e]) => !isKeyedPlace(e, id, ax1Spaces) && !isRegionSite(e) && !isRegionOverview(e)).map(([id]) => id);
check("every AX1 location row is a keyed place or a region's row, so none is left to the journal step", unkeyed, []);
const unparented = ax1Locations.filter(([id, e]) => {
  const parent = keyedParentId(e, "ax1");
  return parent !== "ax1.adventure" && !isKeyedPlace(ax1[parent], parent, ax1Spaces);
}).map(([id]) => id);
check("every AX1 place sits in a keyed place of the book, or a space in the book's own", unparented, []);
const spacesInBook = [...ax1Spaces].filter((id) => keyedParentId(ax1[id], "ax1") !== "ax1.adventure");
check("a key space sits in the book's own place", spacesInBook, []);

/* The adventure's own place, whichever book makes it. The stamp is what a world already holds on
 * such a place, so the whole object is pinned, key order included. */
check("the adventure's id is the book's, once", adventurePlaceId("zzb"), "zzb.adventure");
check("a place with no parent in a row is the book's own", keyedParentId({}, "zzb"), "zzb.adventure");
check(
  "the adventure's own place is written as it always was",
  adventurePlaceData({ book: "zzb", bookLabel: "Invented Book", folderId: "folder1" }),
  {
    name: "Invented Book",
    type: LOCATION_TYPE,
    folder: "folder1",
    system: { region: "Invented Book", notes: "", parentUuid: "" },
    flags: {
      [MODULE_ID]: {
        ose: { kind: "adventure", sourceId: "zzb", sourceLabel: "Invented Book", origin: "page" },
        cookbook: { id: "zzb.adventure", book: "zzb", kind: "kind.oseAdventure", unaudited: true },
      },
    },
  },
);
check("an unlabelled book is named by its id", adventurePlaceData({ book: "zzb" }).name, "zzb");
check("a place with no folder is filed nowhere", adventurePlaceData({ book: "zzb", bookLabel: "X" }).folder, null);
ok("the adventure's place carries no prose of its own", adventurePlaceData({ book: "zzb", bookLabel: "X" }).system.notes === "");

if (failed) {
  console.error(`\npoi-binding: ${failed} failure(s)`);
  process.exit(1);
}
console.error("poi-binding: OK");
