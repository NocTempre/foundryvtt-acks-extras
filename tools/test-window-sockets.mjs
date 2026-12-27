// @ts-check
/**
 * Windows whose people, places and domains stand in sockets: a domain's ruler,
 * liege, places, vassals and raiders, a market's slander, a senate's seats and
 * an attitude's target. Drives the wiring each window binds
 * (`scripts/lib/actor-socket.mjs`) on a root that answers only the socket's own
 * selectors, and reads what lands on the document. Every name is invented.
 */
import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
import { clone, echoWords, partyFoundry, setProperty } from "./foundry-mock.mjs";
import { passed, test, testAsync } from "./suite.mjs";

/** @typedef {Record<string, unknown>} Bag */
/** @typedef {{id: string, uuid: string, name: string, role: string, investmentGp: number, note: string, hidden: boolean}} Row */
/** @typedef {{urbanFamilies: number, marketClassOverride: number, slander: {subject: {scope: string, uuid: string}, npcUuid: string, npcName: string, note: string}[]}} Market */
/** @typedef {{rulerUuid: string, rulerName: string, parentUuid: string, targetUuid: string, targetName: string, holdings: Row[], encounters: Row[], vassalRows: Row[], senators: Row[], market: Market}} System */
/** @typedef {{documentName: string, id: string, uuid: string, name: string, img: string, type: string, isOwner: boolean, permission: number, system: System, items: Doc[], toObject: () => Bag, update: (change: Bag) => Promise<unknown>}} Doc */

const DOMAIN = "acks-extras.domain";
const PLACE = "acks-extras.location";
const PARTY = "acks-extras.party";
/** @type {Map<string, Doc>} */
const world = new Map();
let ids = 0;
/** What the plus was asked for, and the next answer of a question. */
const asked = { made: /** @type {{type: string, name?: string}[]} */ ([]), told: /** @type {string[]} */ ([]), yes: true };

/** @type {(type: string, name: string, system?: Bag, more?: Bag) => Doc} */
function actor(type, name, system = {}, more = {}) {
  ids += 1;
  const id = `a${ids}`;
  const doc = /** @type {Doc} */ (/** @type {unknown} */ ({
    documentName: "Actor", id, uuid: `Actor.${id}`, name, img: "", type, isOwner: true, permission: 3, system,
    toObject: () => ({ name: doc.name, type: doc.type, flags: {}, system: plain(doc.system) }),
    update(/** @type {Bag} */ change) {
      for (const [path, value] of Object.entries(change)) setProperty(/** @type {never} */ (doc), path, value);
      return Promise.resolve(doc);
    },
    ...more,
  }));
  world.set(doc.uuid, doc);
  return doc;
}
const plain = (/** @type {object} */ system) => /** @type {Bag} */ (clone(system));

/** @type {(name: string, system?: object) => Doc} */
function domain(name, system = {}) {
  const doc = actor(DOMAIN, name, { rulerUuid: "", rulerName: "", parentUuid: "", liegeName: "", holdings: [], encounters: [], vassalRows: [], ...system });
  /** The structures it holds, as Foundry's embedded collection: a uuid of its own, made and changed in place. */
  Object.assign(doc, {
    items: [],
    createEmbeddedDocuments(/** @type {"Item"} */ _kind, /** @type {{name: string, type: string, system: Bag}[]} */ rows) {
      const made = rows.map((row) => Object.assign(actor(row.type, row.name, row.system, { documentName: "Item", parent: doc, flags: {} }), { made: row }));
      doc.items.push(...made);
      return Promise.resolve(made);
    },
    updateEmbeddedDocuments(/** @type {"Item"} */ _kind, /** @type {{_id: string, name: string, system: Bag}[]} */ changes) {
      for (const { _id, name, system: patch } of changes) {
        const item = doc.items.find(({ id }) => id === _id);
        if (item) Object.assign(item, { name, system: { ...item.system, ...patch } });
      }
      return Promise.resolve([]);
    },
    deleteEmbeddedDocuments(/** @type {"Item"} */ _kind, /** @type {string[]} */ gone) {
      doc.items = doc.items.filter(({ id }) => !gone.includes(id));
      return Promise.resolve([]);
    },
  });
  Object.defineProperties(doc.system, {
    structures: { get: () => structuresOf(doc) },
    holdsPlace: { value: (/** @type {string} */ uuid) => doc.system.holdings.some(({ uuid: held }) => held === uuid) },
    toObject: { value: () => plain(doc.system) },
  });
  return doc;
}

Object.assign(globalThis, {
  Hooks: { on: () => 0, once: () => 0, callAll: () => true },
  CONST: { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 } },
  CONFIG: {},
  document: { querySelector: () => null },
  ui: { notifications: { info: () => 0, warn: (/** @type {string} */ line) => asked.told.push(line) } },
  fromUuidSync: (/** @type {string} */ uuid) => world.get(uuid) ?? null,
  fromUuid: (/** @type {string} */ uuid) => Promise.resolve(world.get(uuid) ?? null),
  Item: {
    implementation: {
      createDialog(/** @type {{type: string}} */ seed, /** @type {{parent: {createEmbeddedDocuments: (kind: string, rows: object[]) => Promise<Doc[]>}}} */ { parent }) {
        asked.made.push(seed);
        return parent.createEmbeddedDocuments("Item", [{ ...seed, name: "Nobody's wall", system: {} }]);
      },
    },
  },
  Actor: {
    create: (/** @type {{type: string, name: string, system: Bag}} */ { type, name, system }) => Promise.resolve(actor(type, name, system)),
    implementation: {
      createDialog(/** @type {{type: string, name?: string}} */ seed) {
        asked.made.push(seed);
        return Promise.resolve(actor(seed.type, seed.name ?? "Nobody"));
      },
    },
  },
  game: {
    actors: { filter: (/** @type {(doc: Doc) => boolean} */ fn) => [...world.values()].filter(fn), get: (/** @type {string} */ id) => world.get(`Actor.${id}`), [Symbol.iterator]: () => world.values() },
    user: { id: "gm", isGM: true, can: () => true },
    users: { activeGM: { id: "gm", isSelf: true } },
    i18n: echoWords,
    time: { worldTime: 0 },
    settings: { get: () => true },
    modules: new Map(),
    packs: Object.assign(new Map(), { filter: () => [] }),
  },
});
const foundry_ = partyFoundry({ utils: { randomID: () => `r${Math.random()}` } });
Object.assign(foundry_.applications.api.DialogV2, { wait: () => Promise.resolve(asked.yes ? { dismissed: false } : null), confirm: () => Promise.resolve(asked.yes) });
Object.assign(foundry_.applications.ux.TextEditor.implementation, { getDragEventData: (/** @type {{uuid: string}} */ event) => event });
/** A field that cleans a value to itself. */
function Field() {
  return { clean: (/** @type {unknown} */ value) => value };
}
Object.assign(foundry_.data, { validators: { isValidId: () => false } });
foundry_.data.fields = new Proxy({}, { get: () => Field });
Object.assign(globalThis, { foundry: foundry_ });

const { recordOf, structureData, structuresOf, writeStructures } = await import("../scripts/domains/structures.mjs");
const { structureList } = await import("../scripts/domains/apps/structure-list.mjs");
const { bindDomainSockets, domainSockets } = await import("../scripts/domains/apps/domain-sockets.mjs");
const { promoteVassalRow, normalizeVassalRow } = await import("../scripts/domains/domain-logic.mjs");
const { bindSlander, slanderView } = await import("../scripts/location/slander-socket.mjs");
const { bindTarget, targetSocket } = await import("../scripts/influence/target-socket.mjs");
const { bindSenate } = await import("../scripts/factions/apps/senate-board.mjs");
const { socketView } = await import("../scripts/lib/document-socket.mjs");

/**
 * A root whose sockets can be dropped on, emptied and asked to make one.
 * @returns {{root: never, drop: (key: string, doc: Doc) => Promise<void>, press: (key: string, action: string) => Promise<void>}}
 */
function surface() {
  /** @type {Map<string, Map<string, (event: object) => void>>} */
  const heard = new Map();
  /** @type {Map<string, object & {disabled?: boolean}>} */
  const parts = new Map();
  const disabled = (/** @type {string} */ key) => parts.get(key)?.disabled === true;
  const listener = (/** @type {string} */ key) => {
    /** @type {Map<string, (event: object) => void>} */
    const on = heard.get(key) ?? new Map();
    heard.set(key, on);
    const part = { disabled: false, dataset: {}, focus: () => 0, classList: { toggle: () => true }, addEventListener: (/** @type {string} */ type, /** @type {(event: object) => void} */ fn) => on.set(type, fn) };
    parts.set(key, part);
    return part;
  };
  const box = (/** @type {string} */ key) => {
    const part = (/** @type {string} */ selector) => {
      const action = /data-action="(?<name>\w+)"/u.exec(selector)?.groups?.["name"];
      return action && action !== "socketOpen" ? listener(`${key}/${action}`) : null;
    };
    const self = { ...listener(key), querySelector: part, querySelectorAll: (/** @type {string} */ selector) => [part(selector)].flatMap((own) => (own ? [Object.assign(own, { closest: () => self })] : [])) };
    return self;
  };
  const send = async (/** @type {string} */ key, /** @type {string} */ type, /** @type {object} */ event) => {
    const act = heard.get(key)?.get(type);
    assert.ok(act, `nothing listens at ${key}`);
    if (disabled(key)) return;
    act({ ...event, preventDefault: () => true, stopPropagation: () => true });
    await setTimeout(5);
  };
  return {
    root: /** @type {never} */ ({ querySelector: (/** @type {string} */ selector) => box(/data-bucket="(?<name>[^"]+)"/u.exec(selector)?.groups?.["name"] ?? ""), querySelectorAll: () => [] }),
    drop: (key, { uuid }) => send(key, "drop", { uuid }),
    press: (key, action) => send(`${key}/${action}`, "click", {}),
  };
}

/** @type {(doc: Doc) => {sheet: never, drop: (key: string, doc: Doc) => Promise<void>, press: (key: string, action: string) => Promise<void>}} */
function opened(doc) {
  const { root, drop, press } = surface();
  const sheet = /** @type {never} */ ({ actor: doc, item: doc, isEditable: true, element: root, submit: () => Promise.resolve() });
  return { sheet, drop, press };
}
/** @type {(doc: Doc) => Omit<ReturnType<typeof opened>, "sheet">} */
function domainWindow(doc) {
  const { sheet, drop, press } = opened(doc);
  bindDomainSockets(sheet);
  return { drop, press };
}
const views = (/** @type {Doc} */ doc) => domainSockets(opened(doc).sheet);

test("a name with no document stands in the socket marked as a name, and a filled one reads its document", () => {
  const someone = actor("character", "Ana");
  const name = socketView({ key: "k", legend: "Who", word: "Old Bern", makeLabel: "make" });
  assert.deepEqual([name.rows[0]?.name, name.rows[0]?.openAction, "glyphTip" in (name.rows[0] ?? {}), name.canDrop, name.makeLabel], ["Old Bern", "", true, false, "make"]);
  const held = socketView({ key: "k", legend: "Who", uuid: someone.uuid, word: "Old Bern" });
  assert.deepEqual([held.rows[0]?.name, held.rows[0]?.openAction, "glyphTip" in (held.rows[0] ?? {})], ["Ana", "socketOpen", false]);
  assert.equal(socketView({ key: "k", legend: "Who", uuid: "Actor.gone", word: "Old Bern" }).rows[0]?.name, "Old Bern");
  assert.equal(socketView({ key: "k", legend: "Who", word: "Old Bern", makeLabel: "make", editable: false }).makeLabel, "");
});

await testAsync("a domain's ruler is dropped, emptied, and refused where it is no being", async () => {
  const land = domain("Vale");
  const ana = actor("character", "Ana");
  const { drop, press } = domainWindow(land);
  await drop("ruler", actor(PLACE, "Mill"));
  assert.equal(land.system.rulerUuid, "");
  await drop("ruler", ana);
  assert.deepEqual([land.system.rulerUuid, land.system.rulerName], [ana.uuid, "Ana"]);
  await press("ruler", "socketClear");
  assert.deepEqual([land.system.rulerUuid, land.system.rulerName], ["", ""]);
});

await testAsync("a liege is set by a drop and a loop is refused", async () => {
  const high = domain("High");
  const low = domain("Low");
  await domainWindow(low).drop("liege", high);
  assert.equal(low.system.parentUuid, high.uuid);
  await domainWindow(high).drop("liege", low);
  assert.equal(high.system.parentUuid, "");
  const third = domain("Third");
  await domainWindow(low).drop("addVassal", third);
  assert.equal(third.system.parentUuid, low.uuid);
});

await testAsync("a place dropped on a named holding fills that row and keeps its figures", async () => {
  const row = { id: "h1", uuid: "", name: "The mill", role: "stronghold", families: 40, marketClass: null, investmentGp: 7, note: "kept", hidden: true };
  const land = domain("Vale", { holdings: [row] });
  const mill = actor(PLACE, "Mill");
  await domainWindow(land).drop("place-h1", mill);
  const [held, ...rest] = land.system.holdings;
  assert.equal(rest.length, 0);
  assert.deepEqual([held?.id, held?.uuid, held?.name, held?.role, held?.investmentGp, held?.note, held?.hidden], ["h1", mill.uuid, "Mill", "stronghold", 7, "kept", true]);
  const other = domain("Other");
  await domainWindow(other).drop("addPlace", mill);
  assert.equal(other.system.holdings.length, 0, "a place another domain holds is refused");
});

await testAsync("the plus of a named settlement makes the place with its families and market class", async () => {
  const land = domain("Vale", { holdings: [{ id: "h1", uuid: "", name: "Ford", role: "settlement", families: 90, marketClass: 5, investmentGp: 0, note: "", hidden: false }] });
  await domainWindow(land).press("place-h1", "socketMake");
  const [row] = land.system.holdings;
  const made = world.get(row?.uuid ?? "");
  assert.deepEqual([land.system.holdings.length, made?.name, made?.system.market.urbanFamilies, made?.system.market.marketClassOverride], [1, "Ford", 90, 5]);
});

await testAsync("a domain dropped on a vassal's line takes the line's place once the seat agrees", async () => {
  const land = domain("Vale", { vassalRows: [{ id: "v1", name: "Low", rulerUuid: "", rulerName: "Pell" }] });
  const low = domain("Low");
  asked.yes = false;
  await domainWindow(land).drop("vassal-v1", low);
  assert.deepEqual([land.system.vassalRows.length, low.system.parentUuid], [1, ""]);
  asked.yes = true;
  await domainWindow(land).drop("vassal-v1", low);
  assert.deepEqual([land.system.vassalRows.length, low.system.parentUuid], [0, land.uuid]);
});

await testAsync("a vassal's ruler and a raider keep the document, and a promoted line hands its ruler on", async () => {
  const land = domain("Vale", { vassalRows: [normalizeVassalRow({ id: "v1", name: "Low", rulerName: "Pell" }, () => "v1")], encounters: [{ id: "e1", uuid: "", name: "Wolves", count: 6 }] });
  const pell = actor("character", "Pell");
  const wolf = actor("monster", "Wolf");
  const { drop, press } = domainWindow(land);
  await press("vassalRuler-v1", "socketMake");
  assert.equal(asked.made.at(-1)?.name, "Pell", "the plus opens with the name on record");
  await drop("vassalRuler-v1", pell);
  await drop("raider-e1", wolf);
  assert.deepEqual(land.system.encounters, [{ id: "e1", uuid: wolf.uuid, name: "Wolf", count: 6 }]);
  const { system } = /** @type {{system: Bag}} */ (/** @type {unknown} */ (promoteVassalRow(/** @type {Row} */ (land.system.vassalRows[0]), { liegeUuid: land.uuid, label: String })));
  assert.deepEqual([system["rulerUuid"], system["rulerName"]], [pell.uuid, "Pell"]);
});

await testAsync("what comes at a domain is picked from the creatures, the groups and a family's variants, and a variant keeps its own name", async () => {
  const land = domain("Vale", { encounters: [{ id: "e1", uuid: "", name: "Raiders", count: 6 }] });
  const band = actor("acks-extras.group", "Marsh band");
  const family = actor("acks-extras.template", "Marshfolk", { axes: [{ key: "variant", options: [{ key: "tall", label: "Tall", nameLabel: "Tall marshfolk" }] }] });
  const { press } = domainWindow(land);
  /** @type {Bag[]} */
  let offered = [];
  let wanted = "";
  Object.assign(foundry_.applications.handlebars, { renderTemplate: (/** @type {string} */ _path, /** @type {{rows: Bag[]}} */ { rows }) => {
    offered = rows;
    return Promise.resolve("");
  } });
  Object.assign(foundry_.applications.api.DialogV2, { prompt: () => Promise.resolve(offered.find(({ name }) => name === wanted)?.["uuid"] ?? "") });
  for (const [name, uuid] of [["Tall marshfolk", family.uuid], ["Marsh band", band.uuid]]) {
    wanted = name ?? "";
    await press("raider-e1", "socketList");
    assert.deepEqual(land.system.encounters, [{ id: "e1", uuid, name, count: 6 }]);
    assert.equal(views(land).raiders["e1"]?.rows[0]?.name, name);
  }
});

await testAsync("a place already on the list is refused aloud, and a hurried second press makes one place", async () => {
  const mill = actor(PLACE, "Mill");
  const land = domain("Vale", { holdings: [{ id: "h1", uuid: mill.uuid, name: "Mill", role: "other" }, { id: "h2", uuid: "", name: "Weir", role: "other" }] });
  const { drop, press } = domainWindow(land);
  asked.told.length = 0;
  await drop("place-h2", mill);
  assert.deepEqual([land.system.holdings[1]?.uuid, asked.told.length], ["", 1]);
  await Promise.all([press("place-h2", "socketMake"), press("place-h2", "socketMake")]);
  assert.equal([...world.values()].filter(({ name }) => name === "Weir").length, 1);
});

await testAsync("a loop dropped on a vassal's line leaves the line and its figures", async () => {
  const high = domain("High");
  const land = domain("Vale", { parentUuid: high.uuid, vassalRows: [{ id: "v1", name: "Low", tributeGp: 500 }] });
  const before = structuredClone(land.system.vassalRows);
  for (const wrong of [high, land]) await domainWindow(land).drop("vassal-v1", wrong);
  assert.deepEqual([land.system.vassalRows, high.system.parentUuid, land.system.parentUuid], [before, "", high.uuid]);
});

await testAsync("a drop a socket refuses changes nothing else", async () => {
  const land = domain("Vale", { rulerName: "Pell" });
  const { drop } = domainWindow(land);
  await drop("liege", actor("character", "Ana"));
  await drop("ruler", domain("Other"));
  await drop("addVassal", actor(PLACE, "Mill"));
  assert.deepEqual([land.system.rulerName, land.system.parentUuid, land.system.holdings.length], ["Pell", "", 0]);
});

test("a reader's domain draws no control and no socket for one more", () => {
  const land = domain("Vale", { rulerName: "Pell", holdings: [{ id: "h1", uuid: "", name: "Ford", role: "settlement" }] });
  const seen = domainSockets(/** @type {never} */ ({ actor: land, isEditable: false }));
  assert.ok(!("addPlace" in seen) && !("addVassal" in seen));
  assert.deepEqual([seen.frame[0]?.makeLabel, seen.frame[0]?.listLabel, seen.places["h1"]?.makeLabel], ["", "", ""]);
  assert.ok("addPlace" in views(land));
});

await testAsync("slander reaches as far as whoever its socket holds", async () => {
  const town = actor(PLACE, "Town", { market: { slander: [{ id: "s1", subject: { scope: "all", uuid: "" }, npcName: "Old Bern", npcUuid: "", note: "n" }] } });
  const line = () => town.system.market.slander[0];
  const { sheet, drop, press } = opened(town);
  bindSlander(sheet);
  await drop("about-s1", actor("character", "Ana"));
  assert.equal(line()?.subject.scope, "character");
  await drop("about-s1", actor(PARTY, "The band"));
  assert.equal(line()?.subject.scope, "party");
  await press("about-s1", "socketClear");
  assert.deepEqual(line()?.subject, { scope: "all", uuid: "" });
  const [view] = slanderView(sheet);
  assert.deepEqual([view?.by.rows[0]?.name, view?.about.canDrop], ["Old Bern", true]);
  const bern = actor("character", "Bern");
  await drop("by-s1", bern);
  assert.deepEqual([line()?.npcUuid, line()?.npcName, line()?.note], [bern.uuid, "Bern", "n"]);
});

await testAsync("a senator is seated once, and an emptied seat keeps its figures", async () => {
  const ana = actor("character", "Ana");
  const senate = actor("acks-extras.faction", "Council", { senators: [{ id: "n1", uuid: ana.uuid, name: "Ana", level: 4, votes: 3 }], petitions: [] });
  const { sheet, drop, press } = opened(senate);
  bindSenate(sheet);
  await drop("senatorAdd", ana);
  assert.equal(senate.system.senators.length, 1);
  await press("senator-n1", "socketClear");
  assert.deepEqual(senate.system.senators, [{ id: "n1", uuid: "", name: "", level: 4, votes: 3 }]);
});

await testAsync("an attitude's name follows whom it is about until a hand names it", async () => {
  const item = actor("acks-extras.attitude", 'ACKS-INFLUENCE.attitude.itemName {"name":"Ana"}', { targetUuid: "", targetName: "Ana", targetImg: "" });
  const bern = actor("character", "Bern");
  const { sheet, drop } = opened(item);
  assert.equal(targetSocket(sheet).rows[0]?.name, "Ana");
  bindTarget(sheet);
  await drop("target", bern);
  assert.deepEqual([item.system.targetUuid, item.system.targetName, item.name], [bern.uuid, "Bern", 'ACKS-INFLUENCE.attitude.itemName {"name":"Bern"}']);
  await item.update({ name: "My rival" });
  bindTarget(sheet);
  await drop("target", actor("character", "Cole"));
  assert.equal(item.name, "My rival");
});

const STRUCTURE = "acks-extras.structure";
const tower = { name: "Tower", count: 2, ac: 7, unitCapacity: 1, shp: 90, costGp: 400, wornGp: 50, raisedAt: 12, note: "north" };
const loose = (/** @type {object} */ row) => {
  const { name, type, system } = structureData(row);
  return actor(type, name, /** @type {Bag} */ (/** @type {unknown} */ (system)), { documentName: "Item", parent: null, flags: {} });
};
const shown = (/** @type {Doc} */ land, editable = true) => structureList(/** @type {never} */ (land), editable);

await testAsync("a structure dropped on a domain is copied there, and the copy is nobody's building work", async () => {
  const land = domain("Vale");
  const item = loose(tower);
  const { drop } = domainWindow(land);
  await drop("structures", actor(PLACE, "Mill"));
  assert.equal(land.items.length, 0, "a place is no structure");
  await drop("structures", item);
  await drop("structures", item);
  const [first, second] = structuresOf(land);
  assert.ok(first && second && first.id !== second.id && first.id !== item.id);
  assert.deepEqual({ ...first, id: "" }, { ...tower, id: "", raisedAt: null });
  assert.equal(/** @type {Doc & {system: {raisedAt: number}}} */ (item).system.raisedAt, 12, "the original keeps its own");
});

await testAsync("one dropped where it already lies is not doubled", async () => {
  const land = domain("Vale");
  await domainWindow(land).drop("structures", loose(tower));
  const [held] = land.items;
  assert.ok(held);
  await domainWindow(land).drop("structures", held);
  assert.equal(land.items.length, 1);
});

await testAsync("the plus makes one on the domain, and the trash deletes the one it stands on once the seat agrees", async () => {
  const land = domain("Vale");
  await domainWindow(land).press("structures", "socketMake");
  assert.deepEqual([land.items.length, asked.made.at(-1)?.type], [1, STRUCTURE]);
  asked.yes = false;
  await domainWindow(land).press("structures", "socketClear");
  assert.equal(land.items.length, 1);
  asked.yes = true;
  await domainWindow(land).press("structures", "socketClear");
  assert.equal(land.items.length, 0);
});

await testAsync("each row reads its own item, says what it is worth less what is worn, and offers no act to a reader", async () => {
  const land = domain("Vale");
  await domainWindow(land).drop("structures", loose(tower));
  await domainWindow(land).drop("structures", loose({ name: "Wall" }));
  const [first, second] = shown(land).rows;
  assert.deepEqual([first?.name, first?.qtyText, first?.itemId], ["Tower", "×2", land.items[0]?.id]);
  assert.match(String(first?.caption), /line\.worth \{"gp":"350"\}/u);
  assert.match(String(second?.caption), /^ACKS-DOMAINS\.structure\.line\.noCost$/u, "a figure nobody set is left out");
  assert.equal(second?.qtyText, undefined);
  assert.deepEqual([shown(land, false).makeLabel, shown(land, false).canDrop], ["", false]);
});

await testAsync("figures written back land on the items they came from, and nothing is taken away", async () => {
  const land = domain("Vale");
  await domainWindow(land).drop("structures", loose(tower));
  await domainWindow(land).drop("structures", loose({ name: "Wall", costGp: 100 }));
  const rows = structuresOf(land);
  await writeStructures(/** @type {never} */ (land), rows.map((row) => ({ ...row, wornGp: row.wornGp + 25 })));
  assert.deepEqual(structuresOf(land).map(({ name, wornGp, note }) => [name, wornGp, note]), [["Tower", 75, "north"], ["Wall", 25, ""]]);
  await writeStructures(/** @type {never} */ (land), []);
  assert.equal(land.items.length, 2);
  assert.deepEqual(recordOf(/** @type {never} */ (land)).structures.map(({ name }) => name), ["Tower", "Wall"]);
});

console.log(`window sockets: ${passed} passed`);
