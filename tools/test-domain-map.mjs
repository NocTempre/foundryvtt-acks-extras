/**
 * Domains on the map: the map's domain layer and the Domains map
 * mode, as `scripts/domains/domain-map.mjs` registers them into battlemap's
 * registries, and the territory rows read off the map.
 *
 * What is pinned here. The layer offers the world's domains in realm order,
 * named and coloured as their realm places them, its regions on the Regions
 * control alone. A hex painted into a domain takes the domain's class as its
 * territory, and `source` names the layer, which the party sheet's Country
 * card has a label for; a domain with no class, or gone,
 * implies none. The mode draws each domain in its colour, a vassal under its
 * liege in the legend, a hex of a domain no longer in the world in one neutral
 * colour, and weighs each side by where the two realms part. A domain's
 * territory counts the hexes painted into it. A domain renamed, given another
 * liege or another class tells the map; any other change does not. Every
 * name and figure is invented.
 *
 * Run: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hookBus, stage } from "./foundry-mock.mjs";
import { cellGrid, mockRegion, paintRegion, paintScene, rect } from "./region-fixture.mjs";

/* ------------------------- the world --------------------------------------- */
const hasProperty = (obj, path) => path.split(".").reduce((o, k) => (o !== null && typeof o === "object" && k in o ? o[k] : undefined), obj) !== undefined;
stage({ foundry: { utils: { hasProperty } } });
globalThis.CONST = {
  GRID_TYPES: { HEXODDR: 2, HEXEVENR: 3, HEXODDQ: 4, HEXEVENQ: 5 },
  REGION_VISIBILITY: { LAYER: 0, GAMEMASTER: 1, ALWAYS: 2 },
};
const { Hooks, fire } = hookBus();
const told = [];
stage({ Hooks: { ...Hooks, callAll: (...args) => told.push(args) } });

const DOMAIN_TYPE = "acks-extras.domain";
const domain = (id, name, { parentUuid = "", classification = "", territory = [] } = {}) => ({
  documentName: "Actor",
  type: DOMAIN_TYPE,
  id,
  uuid: `Actor.${id}`,
  name,
  system: { parentUuid, classification, territory, holdings: [] },
});
const d1 = domain("d1", "Domain 1", { classification: "civilized" });
const d2 = domain("d2", "Domain 2", { parentUuid: "Actor.d1", classification: "borderlands" });
const d3 = domain("d3", "Domain 3", { parentUuid: "Actor.d1" });
const d4 = domain("d4", "Domain 4", { parentUuid: "Actor.d3", classification: "outlands" });
const d5 = domain("d5", "Domain 5");
const place = { documentName: "Actor", type: "acks-extras.location", id: "p1", uuid: "Actor.p1", name: "Place 1", system: {} };
const actors = [d3, d1, d4, d2, d5, place];

const flags = {};
const scene = paintScene({
  id: "s1",
  uuid: "Scene.s1",
  name: "Scene 1",
  grid: { ...cellGrid(), type: 2, isHexagonal: true },
  walls: [],
  getFlag: (ns, key) => flags[ns]?.[key],
});
const square = { ...scene, id: "s2", uuid: "Scene.s2", grid: { ...scene.grid, type: 1, isHexagonal: false }, regions: [] };
stage({ game: {
  actors,
  scenes: [scene, square],
  user: { isGM: true },
  i18n: { format: (key, data = {}) => (Object.keys(data).length ? `${key}${JSON.stringify(data)}` : key) },
} });
globalThis.fromUuidSync = (uuid) => actors.find((a) => a.uuid === uuid) ?? null;

const { MODULE_ID } = await import("../scripts/lib/constants.mjs");
const { contrastOnBlack, hashedColor, lighten, readableOnBlack } = await import("../scripts/lib/color.mjs");
const {
  PAINT_LAYERS, PAINT_LAYER_CHANGED_HOOK, TERRITORY_COLORS, layerColorFor, layerLabelFor, layerRegionData, layerValueAt,
  paintableValues,
} = await import("../scripts/battlemap/terrain-paint.mjs");
const { borderSegments, layerPlan, mapModes, territoryPlan } = await import("../scripts/battlemap/map-modes.mjs");
const { countryAt } = await import("../scripts/battlemap/country.mjs");
const {
  DOMAIN_LAYER, ORPHAN_COLOR, domainLegend, domainWeights, hexCountFor, installDomainMap, paintedHexesOf, territoryOf,
} = await import("../scripts/domains/domain-map.mjs");

const centre = (i, j) => ({ x: j * 100 + 50, y: i * 100 + 50 });

/* ------------------------- the layer --------------------------------------- */
assert.equal(DOMAIN_LAYER, "domain");
assert.deepEqual({ ...PAINT_LAYERS.domain }, { flag: "domain" }, "the layer's one region flag: its cells are the region's own grid shape");
assert.deepEqual(paintableValues("domain"), ["Actor.d1", "Actor.d2", "Actor.d3", "Actor.d4", "Actor.d5"],
  "every domain of the world in realm order, and no other actor");
assert.deepEqual([layerLabelFor("Actor.d2", "domain"), layerLabelFor("Actor.gone", "domain")], ["Domain 2", "ACKS-DOMAINS.map.unknownDomain"],
  "a value is named by its domain, or as a domain no longer in the world");
const d1Color = hashedColor("Actor.d1");
assert.equal(layerColorFor("Actor.d1", "domain"), d1Color, "a sovereign's colour is hashed from its uuid");
assert.equal(layerColorFor("Actor.d2", "domain"), lighten(d1Color, (1 / 3) * 0.5), "a vassal's is a shade of its liege's");
assert.equal(layerColorFor("Actor.gone", "domain"), ORPHAN_COLOR);

/** Say a value over cells, as a Region of its own made after the others. */
const say = (/** @type {string[]} */ cells, value, layer = "domain") => scene.createEmbeddedDocuments("Region", [layerRegionData(layer, value, cells)]);
await say(["1:1", "1:2"], "Actor.d1");
const [painted] = scene.regions;
assert.deepEqual([painted.visibility, painted.name, painted.color, painted.flags[MODULE_ID]],
  [CONST.REGION_VISIBILITY.LAYER, "Domain 1", d1Color, { domain: "Actor.d1" }]);
await say(["1:3"], "Actor.d2");
await say(["1:4"], "Actor.d4");
await say(["1:5"], "Actor.d5");
await say(["1:2"], "outlands", "territory");

/* ------------------------- the territory it derives ------------------------ */
const territoryAt = (i, j) => {
  const got = countryAt(scene, centre(i, j));
  return [got.territory, got.source.territory];
};
assert.deepEqual(territoryAt(1, 1), ["civilized", "domain"], "a hex's class is its domain's, and the source names the layer");
assert.deepEqual(territoryAt(1, 3), ["borderlands", "domain"], "a vassal's class is its own, not its liege's");
assert.deepEqual(territoryAt(1, 2), ["outlands", "map"], "a territory painted on the hex is the Judge's word over it");
assert.deepEqual(territoryAt(1, 5), [null, null], "a domain with no class implies none, and the scene says nothing either");
assert.deepEqual(territoryPlan(scene).map((h) => [h.key, h.value, h.stripe]).toSorted(), [
  ["1:1", "civilized", null], ["1:2", "outlands", TERRITORY_COLORS.civilized], ["1:3", "borderlands", null], ["1:4", "outlands", null],
], "the Territory mode draws each domain's class, and stripes the override where it differs");
// The classes read apart by line as well as by colour, and an edge has its room inside the hex.
const land = [{ key: "1:1", value: "civilized", color: TERRITORY_COLORS.civilized }];
const [plain] = borderSegments(scene, land);
const [edged] = borderSegments(scene, land, undefined, null, 0.03);
assert.ok(Math.hypot(edged.from.x - edged.to.x, edged.from.y - edged.to.y) < Math.hypot(plain.from.x - plain.to.x, plain.from.y - plain.to.y),
  "a line with an edge is pulled further in, so the edge stays off the neighbour");
assert.equal(new Set(Object.values(TERRITORY_COLORS)).size, 4, "no two land classes share a colour");
// The party sheet's Country card labels a reading by its source, so the layer's
// key, which a derived territory reads as its source, has a label there.
const lang = JSON.parse(readFileSync(new URL("../lang/en.json", import.meta.url), "utf8"));
assert.equal(typeof lang["ACKS-FORMATION"]?.country?.provenance?.[DOMAIN_LAYER], "string",
  "the party sheet names a territory this layer derived");

/* ------------------------- the mode ---------------------------------------- */
assert.deepEqual(mapModes().find((m) => m.key === "domain"), { key: "domain", label: "ACKS-DOMAINS.map.mode" });
assert.deepEqual(layerPlan(scene, "domain").map((h) => [h.key, h.value, h.color]).toSorted(), [
  ["1:1", "Actor.d1", d1Color], ["1:2", "Actor.d1", d1Color], ["1:3", "Actor.d2", layerColorFor("Actor.d2", "domain")],
  ["1:4", "Actor.d4", layerColorFor("Actor.d4", "domain")], ["1:5", "Actor.d5", layerColorFor("Actor.d5", "domain")],
]);
assert.deepEqual(domainLegend(scene), {
  rows: [
    { color: d1Color, label: "Domain 1" },
    { color: layerColorFor("Actor.d2", "domain"), label: 'ACKS-DOMAINS.map.under{"name":"Domain 2","liege":"Domain 1"}' },
    { color: layerColorFor("Actor.d4", "domain"), label: 'ACKS-DOMAINS.map.under{"name":"Domain 4","liege":"Domain 3"}' },
    { color: layerColorFor("Actor.d5", "domain"), label: "Domain 5" },
  ],
  unpainted: null,
  stripes: null,
}, "each domain painted here, in realm order, a vassal under its liege; one not painted here is left out");

const weigh = domainWeights();
assert.deepEqual([weigh("Actor.d1", null), weigh("Actor.d4", "Actor.d5"), weigh("Actor.d1", "Actor.d2"), weigh("Actor.d3", "Actor.d4")],
  [1.75, 1.75, 1, 0.6], "a realm's edge heaviest, then the line between a sovereign's vassals, then deeper");
const sides = borderSegments(scene, layerPlan(scene, "domain"), undefined, weigh);
const between = (x) => sides.filter((s) => s.from.x === s.to.x && Math.abs(s.from.x - x) < 10 && s.from.y > 100 && s.to.y < 200);
assert.deepEqual(between(300).map((s) => s.weight), [1, 1], "a sovereign meeting its vassal: one line each side, of one weight");
assert.deepEqual(between(500).map((s) => s.weight), [1.75, 1.75], "two realms meeting: the heaviest");

// A domain deleted: its hexes read as unpainted, and the mode draws them in one neutral colour.
actors.splice(actors.indexOf(d5), 1);
assert.deepEqual(territoryAt(1, 5), [null, null]);
assert.deepEqual(domainLegend(scene).rows.at(-1), { color: ORPHAN_COLOR, label: "ACKS-DOMAINS.map.unknownDomain" });
assert.equal(layerPlan(scene, "domain").find((h) => h.key === "1:5").color, ORPHAN_COLOR);
actors.push(d5);

/* ------------------------- the rows read from the map ---------------------- */
d1.system.territory = [
  { id: "t1", label: "Tract 1", hexLabels: ["0101"], count: 1, map: null, families: 40 },
  { id: "t2", label: "", hexLabels: [], count: 1, map: { sceneUuid: "Scene.s1", key: "1:2" }, families: 12 },
];
assert.deepEqual(paintedHexesOf(d1).map((h) => [h.sceneUuid, h.sceneName, h.key, h.label]),
  [["Scene.s1", "Scene 1", "1:1", "B2"], ["Scene.s1", "Scene 1", "1:2", "C2"]], "the hexes painted into this domain, on every hex scene");
assert.deepEqual(territoryOf(d1).map((r) => [r.id, r.mapState]), [["t1", "unmapped"], ["t2", "painted"], ["map.Scene.s1.1:1", "read"]],
  "the stored rows, then the painted hex no stored row names");
assert.deepEqual(hexCountFor(d1), { total: 3, unknown: 0 });
assert.deepEqual(paintedHexesOf(d3), [], "a domain with nothing painted reads only its record");
assert.deepEqual(paintedHexesOf(null), []);

// A cell added or removed with core's grid tool is the region's own offsets, so the rows follow it at once.
const d1Region = scene.regions.find((r) => r.getFlag(MODULE_ID, "domain") === "Actor.d1");
d1Region.shapes[0].offsets.push({ i: 2, j: 2 });
assert.deepEqual(paintedHexesOf(d1).map((h) => h.key), ["1:1", "1:2", "2:2"], "a cell added by hand is a painted hex");
d1Region.shapes[0].offsets = d1Region.shapes[0].offsets.filter((o) => o.i !== 1 || o.j !== 2);
assert.deepEqual(paintedHexesOf(d1).map((h) => h.key), ["1:1", "2:2"], "and a cell removed by hand is not");
// Two Regions over one hex: the one made last answers, and the first domain reads none there.
scene.regions.push(paintRegion({ grid: scene.grid, flag: "domain", value: "Actor.d2", cells: ["2:2"], id: "rival" }));
assert.deepEqual([paintedHexesOf(d2), paintedHexesOf(d1)].map((hexes) => hexes.map((h) => h.key)), [["2:2", "1:3"], ["1:1"]], "a hex a later Region covers is that one's");
assert.equal(layerValueAt(scene, centre(2, 2), "domain"), "Actor.d2", "and the read at a point agrees");
assert.equal(layerPlan(scene, "domain").filter((h) => h.key === "2:2").length, 1, "and the mode draws it once");
d1Region.shapes[0].offsets = [{ i: 1, j: 1 }, { i: 1, j: 2 }];
scene.regions.pop();
// A Region of any drawn shape holds the hexes on the map whose centre is inside, and a hole lets the one beneath show.
scene.dimensions = { sceneRect: { x: 0, y: 0, width: 800, height: 800 } };
scene.regions.push(paintRegion({
  grid: scene.grid, flag: "domain", value: "Actor.d3", id: "drawn", shapes: [{ type: "polygon" }, { type: "polygon", hole: true }],
  polygonTree: mockRegion({ rings: [rect(-90, 60, 330, 200)], holes: [rect(110, 110, 80, 80)] }).polygonTree, bounds: { x: -90, y: 60, width: 330, height: 200 },
}));
assert.deepEqual(paintedHexesOf(d3).map((h) => h.key), ["1:0", "2:0", "2:1"], "edge hexes whose centre is outside, those off the map and those in the hole are not its");
assert.deepEqual([[1, 0], [1, 1], [0, 0]].map(([i, j]) => layerValueAt(scene, centre(i, j), "domain")), ["Actor.d3", "Actor.d1", null]);
scene.regions.pop();
/* ------------------------- what is drawn is what counts --------------------- */
const { installRegionFit } = await import("../scripts/battlemap/region-fit.mjs");
installRegionFit();
const notices = [];
stage({ ui: { notifications: { info: (/** @type {string} */ text) => notices.push(text) } }, game: { ...globalThis.game, user: { id: "me", isGM: true } } });
const standing = scene.regions.length;
/** @typedef {[number, number, number, number]} Box */
/**
 * A Region as it stands on the scene, drawn as one outline over a box.
 * @param {string} id
 * @param {string} value
 * @param {Box} box
 * @param {Box[]} [holes]
 */
const draw = (id, value, [x, y, width, height], holes = []) => paintRegion({
  grid: scene.grid, flag: "domain", value, id, name: id, parent: scene, bounds: { x, y, width, height }, shapes: [{ type: "polygon" }, ...holes.map(() => ({ type: "polygon", hole: true }))],
  polygonTree: mockRegion({ rings: [rect(x, y, width, height)], holes: holes.map((h) => rect(...h)) }).polygonTree,
});
const settle = () => new Promise((resolve) => {
  setTimeout(resolve, 20);
});
/** @typedef {{id: string, locked: boolean, behaviors: object[], shapes: {type: string, hole: boolean, offsets: {i: number, j: number}[]}[], getFlag: (scope: string, key: string) => string, toObject: () => {shapes: object[]}}} PaintedRegion */
/** @type {() => PaintedRegion[]} */
const drawn = () => scene.regions;
/** The hexes drawn over the map, by the Regions' own hex shapes, against the hexes that count: each must be the other. */
const shownIsActing = (/** @type {string} */ what) => {
  const shown = drawn().filter((r) => r.getFlag(MODULE_ID, "domain")).flatMap((r) => r.shapes.flatMap((s) => {
    assert.deepEqual([s.type, s.hole], ["grid", false], `${what}: no other outline is left on the map`);
    return s.offsets.map(({ i, j }) => `${i}:${j} ${r.getFlag(MODULE_ID, "domain")}`);
  }));
  const acting = [];
  for (let i = -1; i < 9; i++) for (let j = -1; j < 9; j++) if (layerValueAt(scene, centre(i, j), "domain")) acting.push(`${i}:${j} ${layerValueAt(scene, centre(i, j), "domain")}`);
  assert.deepEqual([shown.length, new Set(shown)], [acting.length, new Set(acting)], what);
};
for (const [what, region] of [
  ["a loose outline, off the edge and with a hole", draw("a", "Actor.d3", [-90, 60, 330, 200], [[110, 110, 80, 80]])],
  ["an outline too small to hold a hex", draw("b", "Actor.d3", [410, 410, 20, 20])],
  ["one over the hexes of two others", draw("c", "Actor.d4", [100, 100, 300, 200])],
]) {
  scene.regions.push(region);
  fire("createRegion", region, {}, "me");
  await settle();
  shownIsActing(what);
}
assert.ok(drawn().some((r) => r.id === "a" && r.shapes[0].offsets.length === 2), "the Region beneath keeps the hexes that were not taken");
assert.ok(notices.length > 0, "and the Judge is told what it lost");
// What a Region that says more has is never cut, an import's locked Region cuts nothing, and another seat's write is that seat's to fit.
const c = /** @type {PaintedRegion} */ (drawn().find((r) => r.id === "c"));
const shapesNow = () => JSON.stringify(c.toObject().shapes);
const before = shapesNow();
c.behaviors = [{ type: "any" }];
const over = draw("d", "Actor.d2", [100, 100, 100, 100]);
scene.regions.push(over);
fire("createRegion", over, {}, "other");
await settle();
assert.equal(over.shapes[0].type, "polygon");
notices.length = 0;
fire("updateRegion", over, { shapes: [] }, {}, "me");
await settle();
assert.deepEqual([over.shapes[0].type, shapesNow() === before, notices.length], ["grid", true, 1], "fitted, the other kept, and the overlap told");
c.behaviors = [];
over.locked = true;
fire("updateRegion", over, { flags: { [MODULE_ID]: { domain: "Actor.d2" } } }, {}, "me");
await settle();
assert.equal(shapesNow(), before, "a locked Region takes nothing");
over.locked = false;
fire("updateRegion", over, { name: "x" }, {}, "me");
await settle();
assert.equal(shapesNow(), before, "nor does a change of name alone");
while (scene.regions.length > standing) scene.regions.pop();
/* ------------------------- telling the map --------------------------------- */
installDomainMap();
told.length = 0;
fire("updateActor", d1, { system: { notes: "<p>x</p>" } });
fire("updateActor", place, { name: "Place 2" });
assert.deepEqual(told, [], "a change the map does not draw from, or to another actor, tells nothing");
fire("updateActor", d1, { name: "Domain 1b" });
fire("updateActor", d2, { system: { parentUuid: "" } });
fire("updateActor", d3, { system: { classification: "outlands" } });
fire("createActor", d5);
fire("deleteActor", d5);
fire("createActor", place);
assert.deepEqual(told, new Array(5).fill([PAINT_LAYER_CHANGED_HOOK, "domain"]),
  "a rename, a new liege, a new class, a domain made or deleted each tell the map");

assert.equal(Math.round(contrastOnBlack("#ffffff")), 21, "white on black");
assert.equal(readableOnBlack("#ece5d6"), "#ece5d6", "a colour that reads on black is left alone");
for (const hex of ["#1f3f73", "#3f5212", "#4f2a73", "#000000", "#ff0000", "#0000ff"]) assert.ok(contrastOnBlack(readableOnBlack(hex)) >= 4.5, hex);

console.log("test-domain-map: all checks passed");
