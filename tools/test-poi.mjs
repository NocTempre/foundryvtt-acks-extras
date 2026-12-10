/**
 * Points of interest: the pure derivations.
 *
 * Every figure here is INVENTED — the district-travel turns a real world holds
 * arrive through the importer. What is pinned is the SHAPE: two outlines meet
 * on a boundary or do not; a hop is priced from the relation and the pace or
 * refused with the missing thing named; a marker carries its expiry in world
 * seconds and hides behind no journal entry; a promoted marker becomes a place
 * with the words the Judge was looking at; and a place's own token is never
 * somebody living on the map it stands on.
 */
import assert from "node:assert/strict";
import { MODULE_ID } from "../scripts/lib/constants.mjs";
import { LOCATION_TYPE } from "../scripts/location/constants.mjs";
import { isMarkerActor, placeOpensToTable, sceneOccupants } from "../scripts/lib/place.mjs";
import { adventurePlaceData, districtPlaceData, poiLocationData, regionPlaceData } from "../scripts/importer/poi-binding.mjs";
import { marketActorData } from "../scripts/importer/market-profile-binding.mjs";
import {
  DISTRICT_RELATION, HIDDEN_PLACE_FLAG, OPENED_PLACE_OWNERSHIP, TRANSIENT_FLAG, WILDS_FLAG, districtRelation, expiredNoteIds, noteLabel, poiTravelTurns,
  promotedPlaceData, revealOutcome, ringsTouch, terrainMarkData, transientNoteData, transientOf,
} from "../scripts/formation/poi-logic.mjs";
import { hopRefusal } from "../scripts/formation/poi.mjs";

let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log("ok   " + name); };

/* ---------------- ringsTouch ---------------- */

const square = (x, y, s) => [x, y, x + s, y, x + s, y + s, x, y + s];

ok("two quarters that share a street meet on it", () => {
  assert.equal(ringsTouch([square(0, 0, 100)], [square(100, 0, 100)]), true);
});

ok("two quarters a road apart do not", () => {
  assert.equal(ringsTouch([square(0, 0, 100)], [square(120, 0, 100)]), false);
});

ok("a corner on the other's edge is a meeting", () => {
  assert.equal(ringsTouch([square(0, 0, 100)], [square(100, 100, 100)]), true, "corner to corner");
  assert.equal(ringsTouch([square(0, 0, 100)], [square(100, 50, 100)]), true, "corner onto an edge");
});

ok("the tolerance is the hand's slack, not a neighbourhood", () => {
  assert.equal(ringsTouch([square(0, 0, 100)], [square(105, 0, 100)], 8), true, "5 apart within 8");
  assert.equal(ringsTouch([square(0, 0, 100)], [square(120, 0, 100)], 8), false, "20 apart is a gap");
  assert.equal(ringsTouch([square(0, 0, 100)], [square(120, 0, 100)], 25), true, "unless the slack says so");
});

ok("an outline made of nothing meets nothing", () => {
  assert.equal(ringsTouch([], [square(0, 0, 100)]), false);
  assert.equal(ringsTouch([square(0, 0, 100)], null), false);
  assert.equal(ringsTouch([[]], [square(0, 0, 100)]), false);
});

ok("a quarter drawn as two islands meets through either", () => {
  assert.equal(ringsTouch([square(0, 0, 50), square(300, 300, 50)], [square(350, 300, 50)]), true);
});

/* ---------------- districtRelation ---------------- */

ok("no quarter at one end is outside, and touch is not asked", () => {
  let asked = 0;
  const touch = () => { asked++; return true; };
  assert.equal(districtRelation(null, { id: "b" }, { touch }), DISTRICT_RELATION.OUTSIDE);
  assert.equal(districtRelation({ id: "a" }, undefined, { touch }), DISTRICT_RELATION.OUTSIDE);
  assert.equal(asked, 0);
});

ok("the same quarter, by identity or by id, is the same and touch is not asked", () => {
  let asked = 0;
  const touch = () => { asked++; return false; };
  const a = { id: "a" };
  assert.equal(districtRelation(a, a, { touch }), DISTRICT_RELATION.SAME);
  assert.equal(districtRelation({ id: "a" }, { id: "a" }, { touch }), DISTRICT_RELATION.SAME);
  assert.equal(asked, 0);
});

ok("two different quarters are adjacent when they touch and far when they do not", () => {
  const seen = [];
  const a = { id: "a" };
  const b = { id: "b" };
  assert.equal(districtRelation(a, b, { touch: (x, y) => { seen.push([x, y]); return true; } }), DISTRICT_RELATION.ADJACENT);
  assert.deepEqual(seen, [[a, b]], "asked once, in order");
  assert.equal(districtRelation(a, b, { touch: () => false }), DISTRICT_RELATION.FAR);
  assert.equal(districtRelation(a, b), DISTRICT_RELATION.FAR, "with no way to ask, two quarters are far");
});

/* ---------------- poiTravelTurns ---------------- */

const FIGURES = { same: { commuting: 1, meandering: 3 }, adjacent: { commuting: 2 } }; // invented

ok("a hop within or into the next quarter is priced from the imported figure", () => {
  assert.deepEqual(poiTravelTurns(FIGURES, "same", "meandering"), { turns: 3, missing: "" });
  assert.deepEqual(poiTravelTurns(FIGURES, "adjacent", "commuting"), { turns: 2, missing: "" });
});

ok("a hop the figures cannot price says which piece is missing", () => {
  assert.deepEqual(poiTravelTurns(FIGURES, "far", "commuting"), { turns: null, missing: "relation" });
  assert.deepEqual(poiTravelTurns(FIGURES, "outside", "commuting"), { turns: null, missing: "relation" });
  assert.deepEqual(poiTravelTurns(null, "same", "commuting"), { turns: null, missing: "table" });
  assert.deepEqual(poiTravelTurns(FIGURES, "adjacent", "meandering"), { turns: null, missing: "pace" });
  assert.deepEqual(poiTravelTurns({ same: { commuting: -1 } }, "same", "commuting"), { turns: null, missing: "pace" }, "a negative figure is no figure");
});

ok("turns are whole, and a figure that arrived as text still counts", () => {
  assert.equal(poiTravelTurns({ same: { commuting: 2.7 } }, "same", "commuting").turns, 2);
  assert.equal(poiTravelTurns({ same: { commuting: "4" } }, "same", "commuting").turns, 4);
  assert.deepEqual(poiTravelTurns({ same: { commuting: 0 } }, "same", "commuting"), { turns: 0, missing: "" }, "zero is a price");
});

/* ---------------- noteLabel ---------------- */

ok("a short text is its own label, whitespace folded", () => {
  assert.equal(noteLabel("A  cutpurse\n works the crowd "), "A cutpurse works the crowd");
  assert.equal(noteLabel(null), "");
});

ok("a long text is cut at a word and marked as cut", () => {
  const text = "The watch is turning out a tavern whose landlord owes the wrong people money";
  const label = noteLabel(text, 30);
  assert.ok(label.endsWith("…"), label);
  assert.ok(label.length <= 31, label);
  assert.equal(label, "The watch is turning out a…");
  assert.equal(noteLabel("abcdefghijklmnopqrstuvwxyz", 10), "abcdefghij…", "no word boundary: a hard cut");
});

/* ---------------- transientNoteData ---------------- */

ok("a marker hides behind no journal entry and carries its own clock", () => {
  const data = transientNoteData({
    x: 1050, y: 950, text: "A cutpurse works the crowd", now: 1000, turns: 6, turnSeconds: 600,
    icon: "icons/svg/hazard.svg", source: "district", table: "Old District incidents", formationId: "f1", regionUuid: "Scene.s.Region.r",
  });
  assert.equal(data.entryId, null);
  assert.equal(data.pageId, null);
  assert.equal(data.global, false);
  assert.deepEqual(data.texture, { src: "icons/svg/hazard.svg" });
  assert.equal(data.x, 1050);
  assert.equal(data.y, 950);
  assert.equal(data.text, "A cutpurse works the crowd");
  const t = data.flags[MODULE_ID][TRANSIENT_FLAG];
  assert.equal(t.rolledAt, 1000);
  assert.equal(t.expiresAt, 1000 + 6 * 600);
  assert.equal(t.source, "district");
  assert.equal(t.table, "Old District incidents");
  assert.equal(t.formationId, "f1");
  assert.equal(t.regionUuid, "Scene.s.Region.r");
  assert.equal(transientOf(data), t, "and reads back as the marker it is");
});

ok("the label is cut but the flag keeps the whole text", () => {
  const text = "x".repeat(200);
  const data = transientNoteData({ x: 0, y: 0, text, now: 0, turns: 1, turnSeconds: 600, icon: "i.svg" });
  assert.ok(data.text.length < 200);
  assert.equal(data.flags[MODULE_ID][TRANSIENT_FLAG].text, text);
});

ok("a negative lifetime expires at once, never in the past", () => {
  const data = transientNoteData({ x: 0, y: 0, text: "t", now: 500, turns: -3, turnSeconds: 600, icon: "i.svg" });
  assert.equal(data.flags[MODULE_ID][TRANSIENT_FLAG].expiresAt, 500);
});

/* ---------------- terrainMarkData ---------------- */

ok("a terrain encounter's marker is Judge-only, persistent, and carries what was met", () => {
  const data = terrainMarkData({
    x: 910, y: 770, outcome: "dangerousTerrain", outcomeLabel: "Danger", name: "QQ Slide", table: "dangerous",
    formationId: "f9", now: 4300, icon: "icons/svg/mountain.svg",
  });
  assert.equal(data.entryId, null, "no journal entry, so nobody but a Judge sees it");
  assert.equal(data.pageId, null);
  assert.equal(data.global, false);
  assert.deepEqual(data.texture, { src: "icons/svg/mountain.svg" });
  assert.equal(data.x, 910);
  assert.equal(data.y, 770);
  assert.equal(data.text, "Danger: QQ Slide");
  assert.deepEqual(data.flags[MODULE_ID][WILDS_FLAG], {
    outcome: "dangerousTerrain", name: "QQ Slide", table: "dangerous", formationId: "f9", rolledAt: 4300,
  });
  assert.equal(transientOf(data), null, "it carries no transient record, so the clock never takes it");
});

ok("a terrain marker is never collected by the clock, however late", () => {
  const data = terrainMarkData({ x: 0, y: 0, outcome: "uniqueTerrain", outcomeLabel: "Odd", name: "n", now: 1, icon: "i.svg" });
  assert.deepEqual(expiredNoteIds([{ id: "wild", ...data }], 10 ** 9), []);
});

ok("a terrain marker with no name is labelled by its outcome alone, and a long one is cut", () => {
  assert.equal(terrainMarkData({ x: 0, y: 0, outcomeLabel: "Odd", name: "", icon: "i.svg" }).text, "Odd");
  const long = terrainMarkData({ x: 0, y: 0, outcomeLabel: "Odd", name: "w".repeat(200), icon: "i.svg" });
  assert.ok(long.text.length < 200);
  assert.equal(long.flags[MODULE_ID][WILDS_FLAG].name, "w".repeat(200), "the flag keeps the whole name");
});

/* ---------------- expiredNoteIds ---------------- */

ok("only markers whose time is up are collected; other notes are never touched", () => {
  const mk = (id, expiresAt) => ({ id, flags: { [MODULE_ID]: { [TRANSIENT_FLAG]: { expiresAt } } } });
  const notes = [
    mk("due", 1000), mk("later", 1001), mk("past", 5),
    { id: "plain", flags: {} },
    { id: "other", flags: { [MODULE_ID]: { something: true } } },
    { id: "unclocked", flags: { [MODULE_ID]: { [TRANSIENT_FLAG]: { expiresAt: "soon" } } } },
  ];
  assert.deepEqual(expiredNoteIds(notes, 1000), ["due", "past"]);
  assert.deepEqual(expiredNoteIds(notes, 0), []);
  assert.deepEqual(expiredNoteIds(null, 0), []);
  assert.equal(transientOf(notes[3]), null);
});

/* ---------------- promotedPlaceData ---------------- */

ok("a promoted marker is a place with the incident as its notes, inside its quarter", () => {
  const data = promotedPlaceData({ name: " The Cutpurse Corner ", text: "A <b>cutpurse</b> & \"friends\"", parentUuid: "Actor.q", img: "icons/svg/house.svg" });
  assert.equal(data.name, "The Cutpurse Corner");
  assert.equal(data.type, LOCATION_TYPE);
  assert.equal(data.img, "icons/svg/house.svg");
  assert.equal(data.system.parentUuid, "Actor.q");
  assert.equal(data.system.notes, "<p>A &lt;b&gt;cutpurse&lt;/b&gt; &amp; &quot;friends&quot;</p>", "text is text, never markup");
});

ok("an unnamed promotion is named by its label, and nothing is invented for what is absent", () => {
  const data = promotedPlaceData({ text: "A cutpurse works the crowd", parentUuid: null });
  assert.equal(data.name, "A cutpurse works the crowd");
  assert.equal(data.system.parentUuid, "");
  assert.equal("img" in data, false, "no icon named, none set — the location hook supplies the default");
  assert.equal(promotedPlaceData({ name: "X" }).system.notes, "", "no text, no paragraph");
});

ok("a place made behind a hidden token names its own ownership, closed, and carries the flag; a shown one names none", () => {
  const closed = promotedPlaceData({ name: "X", text: "the Judge's note", hidden: true });
  assert.deepEqual(closed.ownership, { default: 0 }, "default NONE, so the location hook's table default does not apply");
  assert.equal(closed.flags[MODULE_ID][HIDDEN_PLACE_FLAG], true);
  assert.equal(closed.system.notes, "<p>the Judge's note</p>".replace("'", "&#x27;"), "the note is kept; who may open the place is what changed");
  for (const shown of [promotedPlaceData({ name: "X", text: "t" }), promotedPlaceData({ name: "X", text: "t", hidden: false })]) {
    assert.equal("ownership" in shown, false, "a shown place leaves ownership to the location hook");
    assert.equal("flags" in shown, false);
  }
});

/* ---------------- revealOutcome ---------------- */

ok("showing a flagged place's token opens it while its ownership is as it was made", () => {
  const isGM = (id) => id === "gm1";
  assert.equal(revealOutcome({ shown: true, stamped: true, ownership: { default: 0 }, isGM }), "open");
  assert.equal(revealOutcome({ shown: true, stamped: true, ownership: { default: 0, gm1: 3 }, isGM }), "open", "the creating GM's own level is not a hand's change");
  assert.equal(revealOutcome({ shown: true, stamped: true, ownership: { default: 0, p1: 0 }, isGM }), "open", "a player named at NONE is raised by nobody");
  assert.equal(revealOutcome({ shown: true, stamped: true, ownership: {}, isGM }), "open", "no table reads as default NONE");
  assert.deepEqual(OPENED_PLACE_OWNERSHIP, { default: 3 }, "what an opened place takes is the table default: OWNER");
});

ok("a place whose ownership a hand changed keeps it and only loses the flag", () => {
  const isGM = (id) => id === "gm1";
  assert.equal(revealOutcome({ shown: true, stamped: true, ownership: { default: 0, p1: 2 }, isGM }), "clear", "one player raised to Observer");
  assert.equal(revealOutcome({ shown: true, stamped: true, ownership: { default: 1 }, isGM }), "clear", "the default raised");
  assert.equal(revealOutcome({ shown: true, stamped: true, ownership: { default: 3 }, isGM }), "clear", "already opened by hand");
  assert.equal(revealOutcome({ shown: true, stamped: true, ownership: { default: 0, p1: 3 } }), "clear", "with no GM lookup, any raised level is a hand's");
});

ok("nothing is written for a place with no flag, or for an update that did not show a token", () => {
  assert.equal(revealOutcome({ shown: true, stamped: false, ownership: { default: 0 } }), null, "a place the Judge closed by hand is never opened");
  assert.equal(revealOutcome({ shown: false, stamped: true, ownership: { default: 0 } }), null, "hiding a token, or moving it, opens nothing");
  assert.equal(revealOutcome(), null);
});

/* ---------------- placeOpensToTable ---------------- */

ok("a hand-made place is opened to the table; one that names a default, or carries the importer's stamp, is not", () => {
  const stamp = { [MODULE_ID]: { cookbook: { id: "def.invented.keyedArea", book: "inv", kind: "kind.location" } } };
  assert.equal(placeOpensToTable({ name: "Shrine", type: LOCATION_TYPE }), true, "a hand-made place with no stamp still gets the table default");
  assert.equal(placeOpensToTable({ name: "Shrine", type: LOCATION_TYPE, ownership: {} }), true, "an ownership table naming no default is silent");
  assert.equal(placeOpensToTable({ name: "Shrine", type: LOCATION_TYPE, flags: { world: { any: 1 } } }), true, "another scope's flag is no stamp");
  assert.equal(placeOpensToTable({ name: "Vault", type: LOCATION_TYPE, ownership: { default: 0 } }), false, "explicit creation data wins, as a vault's does");
  assert.equal(placeOpensToTable(promotedPlaceData({ name: "X", hidden: true })), false, "a place behind a hidden token is not opened");
  // Dragged out of its shelf: core 14's import names the default itself, None, and makes the importing user Owner.
  assert.equal(placeOpensToTable({ name: "Area", type: LOCATION_TYPE, ownership: { default: 0, gm1: 3 }, flags: stamp, _stats: { compendiumSource: "Compendium.world.x.Actor.y" } }), false, "the drag-out shape, closed by core's own default");
  assert.equal(placeOpensToTable({ name: "Area", type: LOCATION_TYPE, ownership: { default: 0, gm1: 3 }, _stats: { compendiumSource: "Compendium.world.x.Actor.y" } }), false, "a hand-made place dragged out of a compendium, the same");
  // Written to the sidebar where no shelf could open: the importer's own data, which names no ownership.
  assert.equal(placeOpensToTable({ name: "Area", type: LOCATION_TYPE, folder: null, system: { notes: "<p>imported</p>" }, flags: stamp }), false, "the sidebar-fallback shape");
  assert.equal(placeOpensToTable({ name: "Area", type: LOCATION_TYPE, flags: { [MODULE_ID]: { cookbook: { id: "" } } } }), true, "an empty stamp is no stamp");
});

ok("every place the importer builds carries its stamp in the data it creates with, and names no ownership", () => {
  const made = [
    districtPlaceData({ book: "inv", district: "Quarter" }),
    regionPlaceData({ book: "inv" }),
    adventurePlaceData({ book: "inv", bookLabel: "Invented" }),
    poiLocationData({ name: "Area", entryId: "inv.area.1", book: "inv" }),
    marketActorData({ name: "Town", entryId: "inv.market.town", book: "inv" }),
  ];
  for (const data of made) {
    assert.equal(data.type, LOCATION_TYPE, data.name);
    assert.equal(data.ownership, undefined, `${data.name}: the stamp is what answers, since the data names no ownership`);
    assert.equal(placeOpensToTable(data), false, `${data.name}: written to the sidebar, it keeps core's default`);
  }
});

/* ---------------- sceneOccupants ---------------- */

ok("a place's token stands on the map without living there", () => {
  const scene = {
    tokens: [
      { actor: { uuid: "Actor.shrine", name: "Shrine", documentName: "Actor", type: LOCATION_TYPE, isToken: false } },
      { actor: { uuid: "Actor.hero", name: "Hero", documentName: "Actor", type: "character", isToken: false } },
      { actor: { uuid: "Actor.hero", name: "Hero", documentName: "Actor", type: "character", isToken: false } },
      { actor: null },
    ],
  };
  const rows = sceneOccupants(scene);
  assert.deepEqual(rows.map((r) => r.uuid), ["Actor.hero"], "one body, once; the shrine is not a tenant");
});

ok("an organisation's or a domain's token is a marker, not a tenant", () => {
  const marker = (uuid, type) => ({ actor: { uuid, name: uuid, documentName: "Actor", type, isToken: false } });
  const scene = {
    tokens: [marker("Actor.org", "acks-extras.faction"), marker("Actor.realm", "acks-extras.domain"), marker("Actor.hero", "character")],
  };
  assert.deepEqual(sceneOccupants(scene).map((r) => r.uuid), ["Actor.hero"]);
  assert.deepEqual(
    [marker("Actor.p", LOCATION_TYPE), marker("Actor.org", "acks-extras.faction"), marker("Actor.realm", "acks-extras.domain"), marker("Actor.hero", "character")].map((t) => isMarkerActor(t.actor)),
    [true, true, true, false],
  );
  assert.equal(isMarkerActor({ documentName: "Item", type: "acks-extras.domain" }), false, "a marker is an actor");
});

/* ---------------- hopRefusal ---------------- */

ok("a hop that was made is no refusal", () => {
  assert.equal(hopRefusal({ moved: true, turns: 2, relation: "same", place: "Hall" }), null);
});

ok("a hop that cannot be priced for want of an imported figure is refused quietly", () => {
  assert.equal(hopRefusal({ moved: false, reason: "table", relation: "same" }), "quiet");
  assert.equal(hopRefusal({ moved: false, reason: "pace", relation: "adjacent" }), "quiet");
});

ok("a place that is gone, and quarters that cannot be walked between, each name their own refusal", () => {
  assert.equal(hopRefusal({ moved: false, reason: "noTarget" }), "noTarget");
  assert.equal(hopRefusal({ moved: false, reason: "noTarget", relation: "same" }), "noTarget", "a place gone after the tick is a place gone, whatever the relation");
  assert.equal(hopRefusal({ moved: false, reason: "relation", relation: "far" }), "far");
  assert.equal(hopRefusal({ moved: false, reason: "relation", relation: "outside" }), "outside");
  assert.equal(hopRefusal({ moved: false }), "noTarget", "an answer with no reason falls to the place being gone");
  assert.equal(hopRefusal(undefined), "noTarget");
});

console.log("\ntest-poi: all " + passed + " checks passed");
