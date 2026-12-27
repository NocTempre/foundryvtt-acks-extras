// @ts-check
/**
 * A table read as a decision tree for one use (`lib/table-walk.mjs`), the table an encounter is read from
 * (`formation/encounter-use.mjs`), and the links the import writes between the encounter tables. Every table is
 * frozen, so a write to one throws here. Each thing that can go wrong is asserted by what it leaves: no row
 * named, the steps before it kept, nothing thrown past it. Every name and figure is invented.
 */
import assert from "node:assert/strict";
import { passed, test, testAsync } from "./suite.mjs";

/** @typedef {import("../scripts/lib/table-walk.mjs").WalkRow} WalkRow */
/** @typedef {import("../scripts/lib/table-walk.mjs").WalkTable & {results: WalkRow[]}} Table */
/** @typedef {import("../scripts/lib/table-walk.mjs").Assignment} Assignment */
/** @typedef {import("../scripts/lib/table-walk.mjs").Facts} Facts */
/** @typedef {import("../scripts/formation/encounter-use.mjs").Layer} Layer */
/** @typedef {{rows?: Assignment[], facts?: Facts, dice?: number[]}} Use */

const told = /** @type {string[]} */ ([]);
const docs = /** @type {Map<string, Table>} */ (new Map());
const tell = (/** @type {string} */ words) => told.push(words);
const user = { isGM: true };
Object.assign(globalThis, {
  foundry: { utils: { escapeHTML: String } },
  ui: { notifications: { warn: tell, error: tell, info: tell } }, ChatMessage: { create: (/** @type {{content: string}} */ { content }) => Promise.resolve(told.push(content)) },
  game: { user, users: [], actors: [], i18n: { localize: String, format: (/** @type {string} */ key, /** @type {object} */ data) => `${key}|${JSON.stringify(data)}` } },
  fromUuid: (/** @type {string} */ uuid) => (uuid === "RollTable.locked" ? Promise.reject(new Error("no such pack")) : Promise.resolve(docs.get(uuid) ?? null)),
});
/** @type {<T>(act: () => Promise<T>) => Promise<{out: T, lines: string[]}>} Run `act` with the console held, and hand back what it logged. */
const quiet = async (act) => {
  const { warn, error } = console;
  const lines = /** @type {string[]} */ ([]);
  const hold = (/** @type {unknown[]} */ ...said) => lines.push(said.join(" "));
  Object.assign(console, { warn: hold, error: hold });
  return { out: await act().finally(() => Object.assign(console, { warn, error })), lines };
};

const walk = await import("../scripts/lib/table-walk.mjs");
const use = await import("../scripts/formation/encounter-use.mjs");
const { meetDelve } = await import("../scripts/formation/encounter-delve.mjs");
const { chainOf, carriesOutcomes } = await import("../scripts/formation/encounter-tree.mjs");
const { sceneLayer } = await import("../scripts/formation/scene-layer.mjs");
const { zoneAnswers, atHour } = await import("../scripts/formation/zone-layers.mjs");
const { walkChoice, faultText } = await import("../scripts/lib/table-rows.mjs");
await import("../scripts/lib/rules/catalog.mjs");
const { codecFor, makeReader, tableStampId, toDocsOf } = await import("../scripts/lib/table-codecs.mjs");
const { ENCOUNTER_COLUMNS } = await import("../scripts/formation/encounter-keys.mjs");
const { MONSTER_RAW_KEYS } = await import("../scripts/importer/encounters-binding.mjs");

/** @type {<T>(held: T) => T} */
const deepFreeze = (held) => {
  if (held && typeof held === "object") for (const each of Object.values(Object.freeze(held))) deepFreeze(/** @type {unknown} */ (each));
  return held;
};
/** @type {(id: string, rows: [number, number, string, string?][]) => Table} A frozen table; each row is `[from, to, text, link]`. */
const table = (id, rows) => {
  const results = rows.map(([from, to, text, link = ""], i) => ({ _id: `${id}-${i}`, name: "", description: `<p>${text}</p>`, range: [from, to], documentUuid: link || null, flags: {} }));
  const doc = deepFreeze({ uuid: `RollTable.${id}`, name: id, flags: {}, results });
  docs.set(doc.uuid, doc);
  return doc;
};
const load = (/** @type {string} */ uuid) => Promise.resolve(docs.get(uuid) ?? null);
/** Walk a table with dice that land where they are told, in turn: what it said, what stopped it, how many steps stand and which tables were thrown on. */
async function walked(/** @type {Table} */ on, /** @type {Use} */ { rows = [], facts: here = {}, dice = [] } = {}, saved = { rows, bad: false }) {
  const thrown = /** @type {string[]} */ ([]);
  const out = await walk.walkTable(on, { saved, facts: here, load, draw: (at) => {
    const total = dice[thrown.push(at.name) - 1] ?? 0;
    return Promise.resolve({ total, rows: walk.rowsAt(at, total) });
  } });
  return { out, said: out.leaves.map(walk.rowText), fault: out.fault?.kind ?? "", steps: out.steps.length, thrown };
}
const facts = (values = {}) => use.encounterFacts(values);
const setRow = (/** @type {Table} */ on, /** @type {string} */ value, /** @type {number} */ i) => walk.assign(value, /** @type {WalkRow} */ (on.results[i]));

const hills = table("hills", [[1, 3, "Goats"], [4, 6, "Trolls"]]);
const woods = table("woods", [[1, 6, "Wolves"]]);
const land = table("land", [[1, 2, "High ground", hills.uuid], [3, 4, "Trees", woods.uuid], [5, 6, "Nothing stirs"]]);
const byTerrain = { table: land.uuid, by: "terrain", rows: [setRow(land, "hillsRocky", 0), setRow(land, "forestDeciduous", 1)] };
const inHills = facts({ terrain: "hillsRocky" });
const thrownFor = facts({ terrain: "hillsRocky" });
Object.assign(thrownFor["terrain"] ?? {}, { thrown: true });

for (const [name, here, said, thrown] of /** @type {[string, Use, string, string[]][]} */ ([
  ["a plain table is thrown on, and a linked row is thrown on in turn", { dice: [1, 5] }, "Trolls", ["land", "hills"]],
  ["the place picks the row, with no throw for it", { rows: [byTerrain], facts: facts({ terrain: "forestDeciduous" }), dice: [2] }, "Wolves", ["woods"]],
  ["one table at a second place reads that place's own rows", { rows: [{ ...byTerrain, rows: [setRow(land, "hillsRocky", 2)] }], facts: inHills }, "Nothing stirs", []],
  ["a fixed number picks the row", { rows: [{ table: land.uuid, by: "fixed", fixed: 5 }] }, "Nothing stirs", []],
  ["a fact set to a throw is thrown for", { rows: [byTerrain], facts: thrownFor, dice: [6] }, "Nothing stirs", ["land"]],
])) {
  await testAsync(name, async () => {
    const got = await walked(land, here);
    assert.deepEqual([got.said, got.fault, got.thrown], [[said], "", thrown]);
  });
}
test("assignments survive being kept, and replacing one leaves the others", () => {
  const [second, instead] = [{ table: hills.uuid, by: "fixed", fixed: 2 }, { table: hills.uuid, by: "throw" }];
  const kept = walk.readSaved(walk.writeSaved([byTerrain, second]));
  assert.deepEqual(kept, { rows: [byTerrain, second], bad: false });
  assert.deepEqual(walk.withAssignment(kept.rows, instead), [byTerrain, instead]);
  assert.equal(walk.writeSaved([]), "");
});
test("a fact starts on the rows that plainly answer it, its family's name included, and on none it would have to guess", () => {
  const started = (/** @type {Table} */ on, /** @type {string} */ key) => Object.fromEntries(walk.startingRows(on, /** @type {import("../scripts/lib/table-walk.mjs").Fact} */ (facts()[key])).map(({ value, id }) => [value, id]));
  assert.deepEqual(started(table("named", [[1, 1, "Hills (Rocky)"], [2, 2, "hillsForested"], [3, 3, "Jungle"], [4, 4, "Jungle"]]), "terrain"), { hillsRocky: "named-0", hillsForested: "named-1" });
  assert.deepEqual(started(table("kinds", [[1, 1, "ACKS-VEHICLES.terrain.forest"], [2, 2, "forestTaiga"], [3, 3, "ACKS-VEHICLES.terrain.swamp"], [4, 4, "ACKS-VEHICLES.terrain.swamp"]]), "terrain"), { forestDeciduous: "kinds-0", forestTaiga: "kinds-1" });
  assert.deepEqual(started(table("levels", [[1, 2, "a"], [3, 3, "b"]]), "dungeonLevel"), { 1: "levels-0", 2: "levels-0", 3: "levels-1" });
});
test("a value is moved, taken off, or left as it was, and what the table lost keeps its values in sight", () => {
  const [rocky, wooded, marsh] = ["hillsRocky", "hillsForested", "swampMarshy"].map((key) => ({ key, label: key }));
  const values = /** @type {import("../scripts/lib/table-walk.mjs").FactValue[]} */ ([rocky, wooded, marsh]);
  const seen = (/** @type {Assignment} */ how, on = land) => {
    const { rows, lost, open } = walk.placedRows(on, how, values);
    return [rows.map((each) => each.values.map(({ key }) => key).join()), lost.map(({ state, values: held }) => [state, ...held.map(({ key }) => key)]), open.map(({ key }) => key)];
  };
  const moved = walk.placeValue(land, byTerrain, "hillsRocky", "land-2");
  assert.deepEqual(seen(moved), [["", "forestDeciduous", "hillsRocky"], [], ["hillsForested", "swampMarshy"]]);
  assert.deepEqual(seen(walk.placeValue(land, moved, "hillsRocky", ""))[2], ["hillsRocky", "hillsForested", "swampMarshy"]);
  assert.equal(walk.placeValue(land, byTerrain, "hillsRocky", "deleted"), byTerrain);
  const stale = { ...byTerrain, rows: [{ ...setRow(land, "hillsRocky", 0), id: "gone" }, { ...setRow(land, "hillsForested", 0), id: "gone" }, { ...setRow(land, "swampMarshy", 1), text: "Reeds" }] };
  assert.deepEqual(seen(stale), [["", "", ""], [["gone", "hillsRocky", "hillsForested"], ["changed", "swampMarshy"]], []]);
  assert.deepEqual(seen(stale, table("bare", [])), [[], [["gone", "hillsRocky", "hillsForested"], ["gone", "swampMarshy"]], []]);
});
await testAsync("the tables a table can reach are listed once each, in a loop too", async () => {
  const ring = table("ringA", [[1, 1, "on", "RollTable.ringB"], [2, 2, "on", "RollTable.ringB"]]);
  table("ringB", [[1, 1, "back", ring.uuid]]);
  for (const [on, rows, names] of /** @type {[Table, Assignment[], string[]][]} */ ([[ring, [], ["ringA", "ringB"]], [land, [byTerrain], ["land", "hills"]]])) {
    assert.deepEqual((await walk.tablesReached(on, { saved: { rows, bad: false }, facts: inHills, load })).map((met) => met.table.name), names);
  }
});

const first = setRow(land, "hillsRocky", 0);
const fixed = (/** @type {number} */ number) => ({ rows: [{ table: land.uuid, by: "fixed", fixed: number }] });
for (const [name, on, here, kind, steps, throws] of /** @type {[string, Table, Use, string, number, number][]} the fault, how many steps stand, how many throws were made */ ([
  ["an empty table", table("bare", []), { dice: [1] }, "empty", 0, 0],
  ["a throw that lands on no row", table("gapped", [[1, 1, "Only one"]]), { dice: [4] }, "noResult", 0, 1],
  ["a linked table that no longer exists", table("broken", [[1, 6, "Down the well", "RollTable.deleted"]]), { dice: [3] }, "linkGone", 1, 1],
  ["a linked table gone after a row was met", table("both", [[1, 1, "A bear"], [1, 1, "And more", "RollTable.deleted"]]), { dice: [1] }, "linkGone", 1, 1],
  ["a table that leads back to itself", table("loopy", [[0, 6, "Again", "RollTable.loopy"]]), {}, "loop", 24, 24],
  ["an assigned row that was deleted", land, { rows: [{ ...byTerrain, rows: [{ ...first, id: "deleted" }] }], facts: inHills }, "rowGone", 0, 0],
  ["an assigned row that was reworded", land, { rows: [{ ...byTerrain, rows: [{ ...first, text: "Low ground" }] }], facts: inHills }, "rowChanged", 0, 0],
  ["an assigned row that leads elsewhere now", land, { rows: [{ ...byTerrain, rows: [{ ...first, link: woods.uuid }] }], facts: inHills }, "rowChanged", 0, 0],
  ["a terrain no row is set for", land, { rows: [byTerrain], facts: facts({ terrain: "jungle" }) }, "noRow", 0, 0],
  ["a terrain that is not known", land, { rows: [byTerrain], facts: facts() }, "noValue", 0, 0],
  ["a fixed number past the last row", land, fixed(7), "fixedOutside", 0, 0],
  ["a fixed number below the first row", land, fixed(0), "fixedOutside", 0, 0],
  ["a fact this place does not have", land, { rows: [{ table: land.uuid, by: "constructor" }], facts: inHills }, "unknownFact", 0, 0],
])) {
  await testAsync(`${name} stops the walk, names it, and picks nothing`, async () => {
    const got = await walked(on, here);
    assert.deepEqual([got.fault, got.said, got.steps, got.thrown.length, got.out.fault?.table], [kind, [], steps, throws, on.name]);
    assert.match(got.out.fault ? faultText(got.out.fault) : "", new RegExp(`fault\\.${kind}.*fault\\.byHand`, "u"));
  });
}
await testAsync("saved rows that can't be read stop the walk before any throw, whatever they hold", async () => {
  const bad = ["{", "{}", "7", "[1]", "[null]", '[{"table":"x"}]', '[{"table":"x","by":""}]', '[{"table":"x","by":"fixed"}]', '[{"table":"x","by":"fixed","fixed":"2"}]', '[{"table":"x","by":"terrain","rows":[{"value":"a"}]}]', [byTerrain], 12];
  for (const text of bad) {
    const got = await walked(land, {}, walk.readSaved(text));
    assert.deepEqual([got.fault, got.said, got.thrown], ["badSaved", [], []], JSON.stringify(text));
  }
  for (const none of ["", null, undefined]) assert.deepEqual(walk.readSaved(none), { rows: [], bad: false });
});
await testAsync("an error in the throw or in a link is caught, logged and told, never thrown", async () => {
  const fell = () => Promise.reject(new Error("dice fell"));
  const high = () => Promise.resolve({ total: 1, rows: walk.rowsAt(land, 1) });
  for (const hands of [{ load, draw: fell }, { load: fell, draw: high }]) {
    const { out, lines } = await quiet(() => walk.walkTable(land, hands));
    assert.deepEqual([out.fault?.kind, out.fault?.data["reason"], out.leaves, lines.length], ["error", "dice fell", [], 1]);
  }
});
await testAsync("a holder's table that is gone, or whose pack can't be read, is a fault and no crash", async () => {
  for (const uuid of ["RollTable.deleted", "RollTable.locked"]) {
    const { out } = await quiet(() => walkChoice({ uuid, noRoll: false, rows: "" }, inHills));
    assert.deepEqual([out.table, out.fault?.kind, out.leaves], [null, "tableGone", []]);
  }
});

/** A scene with this on its flag; what is written to it is kept in `writes`. */
const scene = (/** @type {unknown} */ encounters, mapSystem = "delve") => {
  const writes = /** @type {object[]} */ ([]);
  return { name: "The Mire", getFlag: () => ({ mapSystem, encounters }), writes, update: (/** @type {object} */ data) => Promise.resolve(writes.push(data)) };
};
/** @type {(name: string, area: number, fields: Record<string, unknown>, update?: (data: object) => Promise<unknown>) => Layer} */
const zone = (name, area, fields, update = () => Promise.resolve()) => ({ area, fields, region: { name }, behavior: { name, update } });
const [mire, still] = [sceneLayer(scene({ tableUuid: land.uuid, tableRows: "R" })), sceneLayer(scene({ noRoll: true, tableUuid: land.uuid }))];
const [wilds, sanctum] = [zone("Wilds", 90, { tableUuid: woods.uuid }), zone("Shrine", 4, { noRoll: true, tableUuid: hills.uuid })];

for (const [name, layers, from, holder, uuid, noRoll] of /** @type {[string, Layer[], string, string, string, boolean][]} */ ([
  ["an empty zone falls through to the scene", [zone("Hall", 9, { tableUuid: "" }), ...mire], "scene", "The Mire", land.uuid, false],
  ["a zone's own table wins over the scene's", [wilds, ...mire], "zone", "Wilds", woods.uuid, false],
  ["a sanctum marked No roll in a hostile scene stops there", [...mire, wilds, sanctum], "zone", "Shrine", "", true],
  ["the sanctum stops there wherever it stands in the list", [sanctum, wilds, ...mire], "zone", "Shrine", "", true],
  ["a scene marked No roll is quiet", still, "scene", "The Mire", "", true],
  ["a hostile pit in a quiet scene still has its table", [wilds, ...still], "zone", "Wilds", woods.uuid, false],
  ["nothing set is the book's, which is not No roll", [], "book", "", "", false],
])) {
  test(name, () => {
    const got = use.encounterUse({ tableId: null }, layers);
    assert.deepEqual([got.from, got.name, got.choice.uuid, got.choice.noRoll], [from, holder, uuid, noRoll]);
  });
}
test("junk on a scene's flag says nothing, a city's map is no layer, and the night's target takes the day's place", () => {
  for (const held of [undefined, null, "x", 4, [], {}, { noRoll: "true", tableUuid: 7, dungeonLevel: "deep", encounterEvery: -2 }]) assert.deepEqual(sceneLayer(scene(held)), []);
  assert.deepEqual([...sceneLayer(null), ...sceneLayer(scene({ tableUuid: land.uuid }, "settlement"))], []);
  assert.equal(sceneLayer(scene({ encounterEvery: "3" }))[0]?.fields["encounterEvery"], 3);
  for (const [night, target] of /** @type {[boolean, number][]} */ ([[false, 6], [true, 4]])) assert.partialDeepStrictEqual(atHour(sceneLayer(scene({ encounterTarget: 6, encounterTargetNight: 4 })), { night }), [{ fields: { encounterTarget: target } }]);
});
test("a city is quiet by its zone, or by its map where neither zone nor district has a list", () => {
  const map = (/** @type {boolean} */ noRoll) => ({ name: "Port", getFlag: () => ({ incidents: { noRoll } }), update: () => Promise.resolve() });
  const answer = (/** @type {Layer} */ layer) => /** @type {{noRoll: boolean, layer: Layer} | null} */ (zoneAnswers([layer]));
  assert.match(use.cityQuietBy({ answer: answer(sanctum), scene: map(false) }), /setBy\.zone.*Shrine/u);
  assert.match(use.cityQuietBy({ answer: null, scene: map(true) }), /setBy\.scene.*Port/u);
  for (const loud of [{ answer: null, scene: map(false) }, { answer: answer(wilds), scene: map(true) }, { answer: null, district: { tableUuid: "RollTable.x" }, scene: map(true) }, { answer: null, scene: null }]) assert.equal(use.cityQuietBy(loud), "");
});

const choice = { uuid: land.uuid, noRoll: false, rows: walk.writeSaved([byTerrain]) };
const written = { tableUuid: land.uuid, noRoll: false, tableRows: choice.rows };
/** Keep the choice where the party stands: whether it was kept, what was told and how much was logged. */
async function keeps(/** @type {Layer[]} */ layers, /** @type {import("../scripts/formation/encounter-use.mjs").Holder | null} */ on) {
  told.length = 0;
  const { out, lines } = await quiet(() => use.keepChoice(use.holderHere(layers, on), choice));
  return [out, told.join().replace(/^.*?encounterUse\./u, "").replace(/\|.*$/u, ""), lines.length];
}
await testAsync("a change is one write, on the smallest zone or else on the scene", async () => {
  const [map, shrine] = [scene({}), scene({})];
  assert.deepEqual(await keeps([wilds, zone("Shrine", 4, {}, shrine.update)], map), [true, "", 0]);
  assert.deepEqual([shrine.writes, map.writes], [[{ system: written }], []]);
  assert.deepEqual(await keeps([], map), [true, "", 0]);
  assert.deepEqual(map.writes, [{ "flags.acks-extras.battlemap.encounters": written }]);
});
await testAsync("with no holder, from a player, or where the server refuses, nothing is kept and it is told", async () => {
  const map = scene({});
  assert.deepEqual(await keeps([], null), [false, "nowhere", 0]);
  user.isGM = false;
  assert.deepEqual(await keeps([], map).finally(() => Object.assign(user, { isGM: true })), [false, "judgeOnly", 0]);
  assert.deepEqual(await keeps([zone("Shrine", 4, {}, () => Promise.reject(new Error("refused")))], map), [false, "notKept", 1]);
  assert.deepEqual(map.writes, []);
});

/** @typedef {{subKey: string | null, data: {name: string, flags: Record<string, object>, results: WalkRow[]}}} Built */
const linkOf = (/** @type {string} */ key, /** @type {string | null} */ sub = null) => `RollTable.${key.replaceAll(".", "-")}-${sub ?? ""}`;
/** Write a table as the import does, frozen, and read it back. */
function imported(/** @type {string} */ docId, /** @type {string} */ tableId, /** @type {object} */ json) {
  const codec = /** @type {NonNullable<ReturnType<typeof codecFor>>} */ (codecFor(`${docId}.${tableId}`));
  const lead = (/** @type {string} */ to, /** @type {string | null} */ sub) => linkOf(`${docId}.${to}`, sub);
  const built = /** @type {unknown} */ (toDocsOf(codec, json, { uuidFor: (sub) => lead(tableId, sub), leadFor: lead }));
  const out = /** @type {Built[]} */ (built).map(({ subKey, data }) => ({ subKey, doc: { ...data, uuid: lead(tableId, subKey), flags: { "acks-extras": { ...data.flags["acks-extras"], cookbook: { id: tableStampId(docId, tableId, subKey) } } }, results: data.results.map((r, i) => ({ ...r, _id: `${tableId}${subKey}${i}` })) } }));
  for (const { doc } of out) docs.set(doc.uuid, deepFreeze(doc));
  return /** @type {unknown} */ (codec.fromDocs(out, makeReader()));
}
const band = (/** @type {number} */ min, /** @type {number} */ max, /** @type {object} */ more) => ({ min, max, ...more });
const each = (/** @type {readonly string[]} */ keys, /** @type {(key: string) => object[]} */ rows) => Object.fromEntries(keys.map((key) => [key, rows(key)]));

test("the links are beside the data: each table reads back as it was imported", () => {
  for (const [docId, tableId, json] of /** @type {[string, string, object][]} */ ([
    ["encounters", "territory", each(ENCOUNTER_COLUMNS, () => [band(1, 2, { outcome: "columnShift" }), band(3, 8, { outcome: "none" }), band(9, 12, { outcome: "civilized" }), band(13, 18, { outcome: "monster" }), band(19, 20, { outcome: "valuableTerrain" })])],
    ["encounters", "rarity", each(["civilized", "borderlands", "outlands", "unsettled"], () => [band(1, 15, { rarity: "common" }), band(16, 20, { rarity: "rare" })])],
    ["delveEncounters", "monsterLevels", { 1: [band(1, 6, { level: 1 }), band(7, 8, { level: 2 })] }],
  ])) assert.deepEqual(imported(docId, tableId, json), json);
  for (const key of Object.values(MONSTER_RAW_KEYS)) imported("encounters", `monsters.${key}`, each(["common", "uncommon", "rare", "veryRare"], (rarity) => [band(1, 100, { name: `Invented ${rarity}` })]));
  imported("encounters", "civilized", { hillsMountains: [band(1, 100, { name: "Invented toll" })] });
  imported("delveEncounters", "wandering", { 1: [band(1, 12, { name: "Invented rat" })], 2: [band(1, 12, { name: "Invented ogre" })] });
});
const [wildRoot, delveRoot] = /** @type {[Table, Table]} */ ([docs.get(linkOf("encounters.territory")), docs.get(linkOf("delveEncounters.monsterLevels"))]);
const wild = facts({ terrain: "hillsRocky", territory: "borderlands", column: "borderlandsOrOutlandsRoad" });
/** @typedef {{outcome: string, rarity?: {rarity: string}, creature?: {name: string, table: string}, territory: {rolls: {column: string}[]}}} Read */
const chain = async (/** @type {Facts} */ here, /** @type {number[]} */ ...dice) => {
  const got = await walked(wildRoot, { facts: here, dice });
  const read = /** @type {unknown} */ (chainOf(got.out, { terrain: "hillsRocky", territory: "borderlands", restingOrKnownRoute: false, rng: () => 0.5 }));
  return { ...got, read: /** @type {Read} */ (read) };
};
await testAsync("the wilderness table walks itself: the place picks each index and the dice do the rest", async () => {
  const { read, fault, said, thrown } = await chain(wild, 14, 17, 50);
  assert.deepEqual([fault, said, thrown.length, read.outcome, read.rarity?.rarity, read.creature?.name, read.creature?.table], ["", ["Invented rare"], 3, "monster", "rare", "Invented rare", "hills"]);
});
await testAsync("a column shift goes one column on, and past the last it is no encounter", async () => {
  const { read } = await chain(wild, 1, 10, 40);
  assert.deepEqual([read.creature?.name, ...read.territory.rolls.map(({ column }) => column)], ["Invented toll", "borderlandsOrOutlandsRoad", "outlandsOrUnsettledRoad"]);
  const last = await chain(facts({ terrain: "hillsRocky", territory: "unsettled", column: "unsettled" }), 1);
  assert.deepEqual([last.fault, last.read.outcome], ["", "none"]);
});
await testAsync("an unknown terrain or territory stops the chain and says so: it is never no encounter", async () => {
  for (const here of [facts({ territory: "borderlands", column: "unsettled" }), facts()]) {
    const { fault, read } = await chain(here, 14, 3);
    assert.deepEqual([fault, read.outcome, read.creature], ["noValue", "stopped", undefined]);
  }
});
await testAsync("a table is the whole procedure only where its rows name an outcome", async () => {
  for (const [uuid, whole] of /** @type {[string, boolean][]} */ ([[wildRoot.uuid, true], [land.uuid, false], ["RollTable.deleted", false]])) assert.equal(await carriesOutcomes({ uuid, noRoll: false, rows: "" }, wild), whole);
});
await testAsync("the dungeon table goes from the level to that level's list, and a level it lacks stops it", async () => {
  assert.deepEqual((await walked(delveRoot, { facts: facts({ dungeonLevel: 1 }), dice: [8, 4] })).said, ["Invented ogre"]);
  assert.equal((await walked(delveRoot, { facts: facts({ dungeonLevel: 5 }), dice: [8, 4] })).fault, "noRow");
  told.length = 0;
  assert.deepEqual(await meetDelve({ name: "Us" }, { ...use.encounterUse({ tableId: null }, []), place: "" }, { dungeonLevel: 7 }, null), []);
  assert.match(told.join(), /noLevel.*7/u, "with no table set either, a level the book has none for is told");
});

console.log(`test-table-walk: OK (${passed} cases)`);
