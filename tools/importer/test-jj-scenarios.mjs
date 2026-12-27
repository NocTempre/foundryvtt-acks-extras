/**
 * A book's numbered scenarios, each printed as one picture: the register
 * rules that hold between their rows, the shipped rows' structure, and an
 * invented scenario imported end to end against mocked Foundry, its picture
 * read seeded instead of made.
 *
 * The invented book is `zz`; every heading, sentence and creature in it is
 * made up. The shipped rows are checked by id, kind and shape alone: no
 * printed word or figure appears here. No PDF and no engine.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MODULE_ID, LANG_PREFIX } from "../../scripts/importer/constants.mjs";
import { REGISTRY } from "../../scripts/importer/books.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { keySpacesOf, isKeyedPlace, keyedParentId, adventurePlaceId } from "../../scripts/importer/poi-binding.mjs";
import { isWorldCopy, libraryPackLabel } from "../../scripts/lib/library.mjs";
import { seedPictureRead, pictureReadFor, readBoxReads } from "../../scripts/importer/picture-text.mjs";
import { data, lineOf, initCookbook } from "../../scripts/importer/importing/state.mjs";
import { BOOKS as POI_BOOKS } from "../../scripts/importer/transforms/poi-records.mjs";
import { KEYED_BOOKS } from "../../scripts/importer/transforms/region-places.mjs";
import { Coll } from "./coll-mock.mjs";
import { gameOver, MockFolder, MockPack, noticesTo } from "./world-mock.mjs";
import { MockActor } from "./actor-mock.mjs";
KEYED_BOOKS.zz = true;
POI_BOOKS.zz = true;
import { journalBound, cookbookImportPoiPlaces } from "../../scripts/importer/importing/adventure-places.mjs";
import { rosterLinkRows } from "../../scripts/importer/importing/roster-links.mjs";
import { importingSource } from "./importing-source.mjs";
import { labelProblems, scenarioProblems, rosterProblems } from "./scenario-rules.mjs";
import { passed as n, testAsync as t } from "../suite.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/* ------------------------------------------------- the rules, invented rows */

/** An invented scenario's rows: a space, three areas (one a part of another), an NPC and a plan. */
const inventedRows = () => {
  const loc = (id, meta) => ({ id, kind: "kind.location", book: "zz", meta: { group: "Scenario 1", ...meta } });
  return new Map([
    loc("zz.scenario1", {}),
    loc("zz.scenario1-1", { space: "zz.scenario1" }),
    loc("zz.scenario1-2", { space: "zz.scenario1", roster: ["zz.scenario1-npc1", "mm.wisp"] }),
    loc("zz.scenario1-2a", { space: "zz.scenario1", parent: "zz.scenario1-2" }),
    { id: "zz.scenario1-npc1", kind: "kind.npc", book: "zz", meta: { group: "Scenario 1" } },
    { id: "mm.wisp", kind: "kind.monster", book: "mm" },
    { id: "zz.table1", kind: "kind.rolltable", book: "zz" },
    {
      id: "zz.scenario1Map", kind: "kind.scene", book: "zz",
      scene: { place: "zz.scenario1", places: [{ id: "zz.scenario1-1", at: [1, 1] }, { id: "zz.scenario1-2", at: [2, 2] }] },
    },
  ].map((r) => [r.id, r]));
};
/** The invented rows with one row changed (`null` drops it). */
const changed = (id, change) => {
  const rows = inventedRows();
  if (change === null) rows.delete(id);
  else rows.set(id, change(structuredClone(rows.get(id))));
  return rows;
};
const one = (problems, pattern) => {
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], pattern);
};

await t("a scenario with a plan, grouped rows and a part reached through its room has no problem", () => {
  assert.deepEqual(scenarioProblems(inventedRows()), []);
  assert.deepEqual(rosterProblems(inventedRows()), []);
});

await t("a scenario row without its group is refused, space or area or person", () => {
  for (const id of ["zz.scenario1", "zz.scenario1-1", "zz.scenario1-npc1"]) {
    one(scenarioProblems(changed(id, (r) => ({ ...r, meta: { ...r.meta, group: undefined } }))), /carries meta\.group "Scenario 1"/);
  }
  one(scenarioProblems(changed("zz.scenario1-1", (r) => ({ ...r, meta: { ...r.meta, group: "Scenario 2" } }))), /carries meta\.group "Scenario 1"/);
});

await t("a scenario with no plan, or two, is refused", () => {
  one(scenarioProblems(changed("zz.scenario1Map", null)), /has one plan.*found 0/);
  const two = inventedRows();
  two.set("zz.other", { ...structuredClone(two.get("zz.scenario1Map")), id: "zz.other" });
  one(scenarioProblems(two), /has one plan.*found 2/);
});

await t("a part stands beside the plan: it is no second plan, its pins count, and parts alone are no plan", () => {
  const parted = changed("zz.scenario1Map", (r) => ({ ...r, scene: { ...r.scene, places: [r.scene.places[0]] } }));
  const rest = inventedRows().get("zz.scenario1Map").scene.places.slice(1);
  parted.set("zz.scenario1MapB", { id: "zz.scenario1MapB", kind: "kind.scene", scene: { place: "zz.scenario1", part: 2, places: rest } });
  assert.deepEqual(scenarioProblems(parted), []);
  const stray = structuredClone(parted);
  stray.get("zz.scenario1MapB").scene.places.push({ id: "zz.elsewhere", at: [1, 1] });
  one(scenarioProblems(stray), /^zz\.scenario1MapB: pins zz\.elsewhere, which is no area of zz\.scenario1$/);
  const partsOnly = changed("zz.scenario1Map", (r) => ({ ...r, scene: { ...r.scene, part: 1 } }));
  one(scenarioProblems(partsOnly), /has one plan.*found 0/);
});

await t("a scenario no area names is no key space, and an area outside its scenario's space is refused", () => {
  const bare = new Map([["zz.scenario1", inventedRows().get("zz.scenario1")], ["zz.scenario1Map", { id: "zz.scenario1Map", kind: "kind.scene", scene: { place: "zz.scenario1", places: [] } }]]);
  one(scenarioProblems(bare), /no area names it/);
  const strayed = scenarioProblems(changed("zz.scenario1-1", (r) => ({ ...r, meta: { ...r.meta, space: undefined } })));
  assert.ok(strayed.some((p) => p.includes("sits in its key space")), strayed.join("\n"));
});

await t("an area off its plan is refused unless the room it is part of is pinned", () => {
  const unpinned = changed("zz.scenario1Map", (r) => ({ ...r, scene: { ...r.scene, places: [r.scene.places[0]] } }));
  const problems = scenarioProblems(unpinned);
  assert.deepEqual(problems.map((p) => p.split(":", 1)[0]).sort(), ["zz.scenario1-2", "zz.scenario1-2a"]);
  assert.ok(problems.every((p) => p.includes("is not on its plan zz.scenario1Map")));
});

await t("a pin on a row outside the scenario is refused", () => {
  one(scenarioProblems(changed("zz.scenario1Map", (r) => ({ ...r, scene: { ...r.scene, places: [...r.scene.places, { id: "zz.table1", at: [3, 3] }] } }))),
    /pins zz\.table1, which is no area of zz\.scenario1/);
});

await t("a roster link names a row that is a creature or a person, once, from a keyed place", () => {
  const roster = (list) => changed("zz.scenario1-2", (r) => ({ ...r, meta: { ...r.meta, roster: list } }));
  one(rosterProblems(roster(["zz.nobody"])), /names "zz\.nobody", which no row defines/);
  one(rosterProblems(roster(["zz.table1"])), /zz\.table1, which is not a creature or a person/);
  one(rosterProblems(roster(["mm.wisp", "mm.wisp"])), /names mm\.wisp twice/);
  one(rosterProblems(roster([])), /a list of cookbook ids, at least one/);
  one(rosterProblems(roster("mm.wisp")), /a list of cookbook ids/);
  one(rosterProblems(changed("zz.scenario1-npc1", (r) => ({ ...r, meta: { ...r.meta, roster: ["mm.wisp"] } }))), /belongs on a keyed place/);
  // A row with no kind is a monster of the first books' shape.
  assert.deepEqual(rosterProblems(changed("mm.wisp", (r) => ({ id: r.id, book: r.book }))), []);
});

/* ------------------------------------------------ the shipped rows' structure */

const JJ = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", "jj.json"), "utf8"));
const jjSpaces = keySpacesOf(JJ.entries);
const scenarioIds = Object.keys(JJ.entries).filter((id) => /^jj\.scenario\d/.test(id) && JJ.entries[id].kind === "kind.location");
const spaceIds = scenarioIds.filter((id) => /^jj\.scenario\d+$/.test(id));
const npcIds = Object.keys(JJ.entries).filter((id) => /^jj\.scenario\d/.test(id) && JJ.entries[id].kind === "kind.npc");

await t("the book is the Judge's, so its own rows file on the Judge's line and it has an Adventure", () => {
  assert.equal(REGISTRY.jj.judge, true);
  assert.notEqual(lineOf("jj"), lineOf("rr"));
});

await t("the shipped scenarios pass the rules: nine key spaces, each with its plan and every area on it", () => {
  const rows = new Map();
  for (const [id, e] of Object.entries(JJ.entries)) rows.set(id, { id, ...e });
  for (const [id, e] of Object.entries(JJ.scenes ?? {})) rows.set(id, { id, ...e });
  assert.deepEqual(scenarioProblems(rows), []);
  assert.deepEqual(spaceIds, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `jj.scenario${i}`));
  assert.deepEqual([...jjSpaces].sort(), spaceIds);
  assert.equal(scenarioIds.length - spaceIds.length, 93);
});

await t("every shipped roster link resolves to a creature or a person, and every scenario's people are linked from a place", () => {
  const MM = JSON.parse(fs.readFileSync(path.join(ROOT, "cookbook", "mm.json"), "utf8"));
  const rows = new Map();
  for (const book of [MM, JJ]) for (const [id, e] of Object.entries(book.entries)) rows.set(id, { id, ...e });
  for (const [id, e] of Object.entries(JJ.scenes ?? {})) rows.set(id, { id, ...e });
  assert.deepEqual(rosterProblems(rows), []);
  const linked = scenarioIds.flatMap((id) => JJ.entries[id].meta?.roster ?? []);
  assert.ok(linked.length > 0, "the scenarios carry roster links");
  for (const id of linked) assert.ok(rows.has(id), `${id} resolves`);
  for (const id of npcIds) assert.ok(linked.includes(id), `${id} is on some place's roster`);
});

await t("each scenario stat block is an NPC row in its scenario's group, read through its page's picture by hash and stat line", () => {
  assert.ok(npcIds.length > 0);
  for (const id of npcIds) {
    const { fields, pages, meta } = JJ.entries[id];
    const n = /^jj\.scenario(\d+)-npc\d+$/.exec(id);
    assert.ok(n, id);
    assert.equal(meta.group, `Scenario ${n[1]}`, id);
    assert.deepEqual(Object.keys(fields).sort(), ["name", "statline"], id);
    for (const f of Object.values(fields)) {
      assert.equal(f.op, "ocr", id);
      assert.equal(f.page, pages[0], id);
    }
    assert.equal(fields.name.then.op, "heading", id);
    assert.equal(typeof fields.name.then.hash, "string", id);
    assert.equal(fields.name.then.text, undefined, id);
    assert.equal(fields.statline.then.op, "value", id);
    assert.equal(fields.statline.then.pattern, "statline", id);
  }
});

await t("every scenario row binds as a keyed place and none as a journal page", () => {
  for (const id of scenarioIds) {
    const e = JJ.entries[id];
    assert.ok(isKeyedPlace(e, id, jjSpaces), `${id} is a keyed place`);
    assert.equal(journalBound(e, id, jjSpaces), false, `${id} is no journal page`);
    const parent = keyedParentId(e, "jj");
    assert.ok(parent === adventurePlaceId("jj") ? spaceIds.includes(id) : Boolean(JJ.entries[parent]), `${id} sits in a place that exists`);
  }
});

await t("every scenario row reads its heading and its text through its page's picture", () => {
  for (const id of scenarioIds) {
    const { fields, pages } = JJ.entries[id];
    assert.deepEqual(Object.keys(fields), ["name", "description"], id);
    for (const f of Object.values(fields)) {
      assert.equal(f.op, "ocr", id);
      assert.equal(f.page, pages[0], id);
      assert.ok(JJ.pictures[f.page], `${id}: p.${f.page} has a picture extraction`);
    }
    assert.equal(fields.name.then.op, "heading", id);
    assert.equal(fields.description.then.op, "text", id);
    const by = fields.name.then;
    // A space is found by the hash of its heading, an area by its key number or a hash: never by printed words.
    if (spaceIds.includes(id)) assert.equal(typeof by.hash, "string", id);
    else assert.ok(by.number !== undefined || by.hash !== undefined, id);
    assert.equal(by.text, undefined, id);
  }
});

/* ------------------------------------------ the read's progress, box by box */

await t("readBoxReads reports each box as it is read", async () => {
  const reader = { readBox: async () => ({ origin: [0, 0], lines: [] }) };
  const seen = [];
  const box = { x0: 0, x1: 10, y0: 0, y1: 10 };
  await readBoxReads(reader, { k: 2 }, { read: [{ box, psm: 3 }, { box, psm: 6 }, { box, psm: 3 }] }, (done) => seen.push(done));
  assert.deepEqual(seen, [1, 2, 3]);
});

await t("a real read shows no bar where there are no notifications, and a failed one clears the bar it opened", async () => {
  const picture = { size: { w: 10, h: 10 }, read: [{ box: { x0: 0, x1: 10, y0: 0, y1: 10 }, psm: 3 }, { box: { x0: 0, x1: 10, y0: 0, y1: 10 }, psm: 3 }], corrections: [] };
  const noBytes = () => ({ getData: async () => { throw new Error("no bytes"); } });
  assert.equal(globalThis.ui, undefined);
  await assert.rejects(pictureReadFor(noBytes(), 7, picture), /no bytes/);

  const painted = [];
  const opened = [];
  // Notifications with no strings to label a bar from: none opens, and the read fails as itself.
  globalThis.ui = { notifications: { info: (label) => (opened.push(label), { update: () => {} }) } };
  try {
    await assert.rejects(pictureReadFor(noBytes(), 7, picture), /no bytes/);
    assert.deepEqual(opened, []);
  } finally {
    delete globalThis.ui;
  }
  globalThis.ui = { notifications: { info: (label, opts) => (opened.push([label, opts.progress]), { update: (u) => painted.push(u) }) } };
  globalThis.game = { i18n: { format: (k, d) => `${k}|${JSON.stringify(d)}` } };
  try {
    await assert.rejects(pictureReadFor(noBytes(), 7, picture), /no bytes/);
    assert.deepEqual(opened, [[`${LANG_PREFIX}.ui.progressPictureText|{"page":7}`, true]]);
    assert.equal(painted.at(-1).pct, 1);
    // A seeded page is no real read: nothing opens.
    const doc = {};
    seedPictureRead(doc, 7, picture, [{ box: picture.read[0].box, psm: 3, origin: [0, 0], k: 2, lines: [] }, { box: picture.read[1].box, psm: 3, origin: [0, 0], k: 2, lines: [] }]);
    await pictureReadFor(doc, 7, picture);
    assert.equal(opened.length, 1);
  } finally {
    delete globalThis.ui;
    delete globalThis.game;
  }
});

await t("the label names the page and the key exists", () => {
  const lang = JSON.parse(fs.readFileSync(path.join(ROOT, "lang", "en.json"), "utf8"));
  assert.match(lang[`${LANG_PREFIX}.ui.progressPictureText`], /\{page\}/);
  assert.match(lang[`${LANG_PREFIX}.ui.poiRosterWaiting`], /\{n\}/);
});

/* ---------------------------------- an invented scenario, imported end to end */

const col = (x0, x1, y0, y1) => ({ x0, x1, y0, y1 });
const line = (text, x0, y0, x1, y1) => ({ bbox: { x0, y0, x1, y1 }, words: text.split(" ") });
const PICTURE = { size: { w: 400, h: 400 }, read: [{ box: col(0, 400, 0, 400), psm: 3 }], corrections: [{ box: 0, find: "teh", to: "the", hits: 1, pile: "a" }] };
const READS = [{
  box: PICTURE.read[0].box, psm: 3, origin: [0, 0], k: 2,
  lines: [
    line("Reed Hollow", 20, 20, 200, 40),
    line("A damp cave under teh hill.", 20, 60, 300, 80),
    line("1 Mossy Hall", 20, 120, 200, 140),
    line("A cold room with a low door.", 20, 160, 300, 180),
    line("2 Fern Stair", 20, 220, 200, 240),
    line("Steps going down.", 20, 260, 200, 280),
  ],
}];
const read = (heading, y) => ({
  name: { op: "ocr", page: 7, then: { op: "heading", box: col(0, 400, y, y + 25), ...heading } },
  description: { op: "ocr", page: 7, then: { op: "text", paras: [{ box: col(0, 400, y + 25, y + 50) }] } },
});
const place = (name, meta, fields) => ({ kind: "kind.location", name, cite: "ZZ p.1", pages: [7], meta: { group: "Scenario 1", ...meta }, fields });
const BOOK = {
  schema: "acks-cookbook/2",
  book: { id: "zz" },
  pictures: { 7: PICTURE },
  entries: {
    // The areas are listed ahead of their space: a place asks for the one it sits in first.
    "zz.scenario1-2": place("Scenario 1 2", { space: "zz.scenario1", roster: ["zz.scenario1-npc2"] }, read({ number: "2" }, 100)),
    "zz.scenario1-1": place("Scenario 1 1", { space: "zz.scenario1", roster: ["zz.scenario1-npc1", "zz.scenario1-npc2", "zz.toadMire"] }, read({ number: "1" }, 50)),
    "zz.scenario1": place("Scenario 1", {}, read({ hash: printKey("Reed Hollow") }, 0)),
    "zz.scenario1-npc1": { kind: "kind.npc", name: "Scenario 1 NPC 1", cite: "ZZ p.1", pages: [7], meta: { group: "Scenario 1" }, fields: {} },
    "zz.scenario1-npc2": { kind: "kind.npc", name: "Scenario 1 NPC 2", cite: "ZZ p.1", pages: [7], meta: { group: "Scenario 1" }, fields: {} },
    "zz.toadMire": { kind: "kind.monster", name: "Mire Toad", cite: "ZZ p.1", pages: [7], fields: {} },
  },
  families: { "zz.familyToad": { name: "Toads", cite: "ZZ p.1", pages: [7], members: [{ id: "zz.toadMire", variant: "Mire" }, { id: "zz.toadBog", variant: "Bog" }] } },
};

const notices = [];
const PACK = "world.zz-actors";
const pack = new MockPack(PACK, "Actor", libraryPackLabel("Actor", lineOf("zz")));
globalThis.ui = noticesTo(notices);
globalThis.game = gameOver(new Coll([[PACK, pack]]));
globalThis.Actor = MockActor;
/** @type {{Item: unknown}} */ (/** @type {unknown} */ (globalThis)).Item = { documentName: "Item", create: (/** @type {object} */ made) => Promise.resolve({ ...made, id: "madeItem", uuid: "Item.madeItem", toObject: () => made }) };
globalThis.Folder = MockFolder;
globalThis.fromUuid = async (uuid) => pack.docs.find((a) => a.uuid === uuid) ?? null;
globalThis.Hooks = { callAll: () => true };
globalThis.foundry = { utils: {}, data: { operators: { ForcedReplacement: { create: (/** @type {unknown} */ value) => value } } } };

const doc = {};
seedPictureRead(doc, 7, PICTURE, READS);
data.books.clear();
data.books.set("zz", BOOK);
data.registers = { tables: {}, nodes: {} };
initCookbook({ sessionDocs: new Map([["zz", { doc }]]) });

const held = (id) => pack.docs.find((a) => a.flags?.[MODULE_ID]?.cookbook?.id === id);
/** A document's folder path inside the pack, root first. */
const folderPath = (actor) => {
  const names = [];
  for (let f = pack.folders.get(actor.folder); f; f = f.folder ? pack.folders.get(f.folder.id) : null) names.unshift(f.name);
  return names;
};
const warden = await MockActor.create({
  name: "Warden", type: "monster", flags: { [MODULE_ID]: { cookbook: { id: "zz.scenario1-npc1", book: "zz", kind: "kind.npc" } } },
}, { pack: PACK });

/** The family's template as the library holds it, a creature to each variant. */
const toad = (key, name) => ({ key, label: key, nameLabel: name, merge: { hp: { value: 4, max: 4 } }, items: [{ name: "Bite", type: "weapon" }], flags: { [MODULE_ID]: { cookbook: { id: `zz.toad${key}`, cite: "ZZ p.1" }, extras: { types: ["animal"] } } } });
await MockActor.create({
  name: "Toads", type: `${MODULE_ID}.template`, flags: { [MODULE_ID]: { cookbook: { id: "zz.familyToad" } } },
  system: { axes: [{ key: "variant", options: [toad("Mire", "Mire Toad"), toad("Bog", "Bog Toad")] }], cells: [], output: { nameFormat: "{variant}" } },
}, { pack: PACK });

const first = await cookbookImportPoiPlaces({ books: ["zz"] });

await t("the invented scenario's rules hold, so the import below runs rows the lint would pass", () => {
  const rows = new Map(Object.entries(BOOK.entries).map(([id, e]) => [id, { id, ...e }]));
  rows.set("zz.scenario1Map", { id: "zz.scenario1Map", kind: "kind.scene", scene: { place: "zz.scenario1", places: [{ id: "zz.scenario1-1", at: [1, 1] }, { id: "zz.scenario1-2", at: [2, 2] }] } });
  assert.deepEqual([...scenarioProblems(rows), ...rosterProblems(rows)], []);
});

await t("the space and its areas are places, named by the headings the picture's text prints", () => {
  assert.equal(first.made, 3, JSON.stringify({ first, notices }));
  assert.equal(first.refused, 0);
  assert.equal(held("zz.scenario1").name, "Reed Hollow");
  assert.equal(held("zz.scenario1-1").name, "1 Mossy Hall");
  assert.equal(held("zz.scenario1-2").name, "2 Fern Stair");
  assert.match(held("zz.scenario1").system.notes, /A damp cave under the hill\./);
  assert.match(held("zz.scenario1-1").system.notes, /A cold room with a low door\./);
  assert.doesNotMatch(held("zz.scenario1-1").system.notes, /Steps going down/);
});

await t("an area sits in its space, and the space in the book's own place", () => {
  const bookPlace = held(adventurePlaceId("zz"));
  assert.ok(bookPlace);
  assert.equal(held("zz.scenario1").system.parentUuid, bookPlace.uuid);
  assert.equal(held("zz.scenario1-1").system.parentUuid, held("zz.scenario1").uuid);
  assert.equal(held("zz.scenario1-2").system.parentUuid, held("zz.scenario1").uuid);
});

await t("a scenario's places file under its group, beside the book's places", () => {
  for (const id of ["zz.scenario1", "zz.scenario1-1", "zz.scenario1-2"]) assert.deepEqual(folderPath(held(id)), ["zz", "Scenario 1"], id);
  assert.deepEqual(folderPath(held(adventurePlaceId("zz"))), ["zz", "Places"]);
});

await t("a roster link the library answers is one hidden row with no count and no notes; one it does not waits", () => {
  assert.deepEqual(held("zz.scenario1-1").system.roster.slice(0, 1), [
    { uuid: warden.uuid, name: "Warden", img: "", kind: held("zz.scenario1-1").system.roster[0]?.kind, quantity: 1, ownerUuid: "", notes: "", hp: [], formula: "", lair: null, hidden: true },
  ]);
  assert.deepEqual(held("zz.scenario1-2").system.roster ?? [], []);
  assert.deepEqual(held("zz.scenario1").system.roster ?? [], []);
  assert.equal(first.rostered, 2);
  assert.equal(first.rosterWaiting, 2);
  const said = notices.findLast(([level]) => level === "info")[1];
  assert.match(said, new RegExp(`${LANG_PREFIX}\\.ui\\.poiRosterWaiting\\|\\{"n":2\\}`));
});

await t("a family member a place names is made from the family's template, once, as the library's own; one no place names is not", () => {
  const made = held("zz.toadMire");
  assert.deepEqual([made?.name, made?.type, made?.system.hp.value, made?.items.length], ["Mire Toad", "monster", 4, 1]);
  assert.equal(isWorldCopy(made), false);
  assert.equal(held("zz.scenario1-1").system.roster[1]?.uuid, made.uuid);
  assert.equal(held("zz.toadBog"), undefined);
});

await t("a second run finds every place held and makes nothing", async () => {
  const before = pack.docs.size;
  const again = await cookbookImportPoiPlaces({ books: ["zz"] });
  assert.equal(again.made, 0);
  assert.equal(again.already, 3);
  assert.equal(again.rosterWaiting, 0);
  assert.equal(pack.docs.size, before);
});

await t("a point of interest holds the creature its text states and the trap its row states", async () => {
  const text = "A damp cave under the hill.";
  const span = (/** @type {string} */ word) => [text.indexOf(word), text.indexOf(word) + word.length];
  Object.assign(BOOK.entries, { "zz.poi1": {
    ...place("POI 1", { group: "Quarter — Points of Interest" }, read({ hash: printKey("Reed Hollow") }, 0)),
    occupantsInText: [{ ref: "zz.scenario1-npc1", note: span("damp cave") }],
    things: [{ kind: "trap", name: span("damp cave"), trap: { text: [0, text.length] } }],
  } });
  await cookbookImportPoiPlaces({ books: ["zz"], ids: ["zz.poi1"] });
  const poi = /** @type {{system: {roster: {uuid: string, quantity: number}[]}, flags: Record<string, {things: object[]}>}} */ (/** @type {unknown} */ (held("zz.poi1")));
  assert.deepEqual(poi.system.roster.map(({ uuid, quantity }) => [uuid, quantity]), [[warden.uuid, 1]]);
  assert.deepEqual(poi.flags[MODULE_ID].things.length, 1);
});

await t("roster links add no actor twice, whether a stat line or an earlier link gave it", async () => {
  const tally = { rostered: 0 };
  const entry = { meta: { roster: ["zz.scenario1-npc1", "zz.scenario1-npc1"] } };
  assert.equal((await rosterLinkRows(entry, [], tally)).length, 1);
  assert.deepEqual(await rosterLinkRows(entry, [{ uuid: warden.uuid }], tally), []);
  assert.deepEqual(tally, { rostered: 1 });
  assert.deepEqual(await rosterLinkRows({ meta: {} }, [], tally), []);
  assert.deepEqual(await rosterLinkRows(undefined, [], tally), []);
});

await t("a world copy answers no roster link: the row names the library's own creature", async () => {
  const copy = await MockActor.create({
    name: "Copy", type: "monster", flags: { [MODULE_ID]: { worldCopy: true, cookbook: { id: "zz.scenario1-npc2", book: "zz", kind: "kind.npc" } } },
  });
  const tally = {};
  assert.deepEqual(await rosterLinkRows({ meta: { roster: ["zz.scenario1-npc2"] } }, [], tally), []);
  assert.deepEqual(tally, { rosterWaiting: 1 });
  game.actors.delete(copy.id);
});

await t("the keyed roster takes its links after its stat lines, and the place files by its row's group", () => {
  const src = importingSource();
  const at = src.indexOf("async function keyedOccupantRows");
  const body = src.slice(at, src.indexOf("async function statLineCreature", at));
  assert.ok(at > 0 && body.indexOf("occupantsOf(node.fields)") < body.indexOf("rosterLinkRows(") && body.indexOf("rosterLinkRows(") < body.lastIndexOf("return rows;"));
  const keyed = src.slice(src.indexOf("async function writeKeyedRegionPlace"));
  assert.match(keyed.slice(0, 1200), /\[label, e\.meta\?\.group \|\| "Places"\]/);
});

await t("a label takes plain words alone, in the id, the name, the folder and the title, and a monster's name is no label", () => {
  /** @type {(row: {id: string, kind?: string, name?: string, meta?: Record<string, string>}) => number} */
  const said = (row) => labelProblems(new Map([[row.id, { book: "zz", kind: "kind.rolltable", name: "Reason", ...row }]])).length;
  assert.deepEqual([{ id: "zz.contractReason", meta: { group: "Organisation 20" } }, { id: "zz.zorba", kind: "kind.monsterLegacy" }].map(said), [0, 0]);
  assert.deepEqual([{ id: "zz.zorbaReason" }, { id: "zz.reason", name: "Zorba's Reason" }, { id: "zz.reason", meta: { group: "ZORBA" } }, { id: "zz.prose1", meta: { title: "Zorba" } }].map(said), [1, 1, 1, 1]);
});

console.log(`\n${n} checks passed`);
