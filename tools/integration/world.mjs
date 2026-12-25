// @ts-check
/**
 * A world of real documents in Node, for the integration tests beside this file:
 * Foundry's own `common/` classes, the system's own data models and this module's,
 * over an in-memory database. A write goes through Foundry's cleaning, validation,
 * diff and merge, as `client/data/client-backend.mjs` runs them, and crosses to the
 * store as JSON. No client half exists: no sheet, canvas, socket, user permission,
 * prepared data or applied Active Effect. What needs one is a Playwright spec's.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { APP, SYSTEM } from "./where.mjs";

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{type: string, name: string, flags: Record<string, Data>, system: Data, [key: string]: unknown}} Source */
/**
 * What the tests and the store ask of a Foundry document.
 * @typedef {object} Doc
 * @property {string} id
 * @property {string} name
 * @property {Data} system
 * @property {Held} items
 * @property {Held} results
 * @property {Source} _source
 * @property {() => Source} toObject
 * @property {(data: object) => Promise<Doc>} update
 * @property {(scope: string, key: string) => unknown} getFlag
 * @property {(scope: string, key: string, value: object) => Promise<Doc>} setFlag
 * @property {(scope: string, key: string) => Promise<Doc>} unsetFlag
 * @property {(kind: string, data: object[]) => Promise<Doc[]>} createEmbeddedDocuments
 * @property {(kind: string) => Held} getEmbeddedCollection
 * @property {(change: object, options: object) => Data} updateSource
 */
/**
 * A Foundry collection, of the world, of a document or of a compendium.
 * @typedef {object} Held
 * @property {string} name
 * @property {Held} folders a compendium's own
 * @property {(id: string, options?: {strict: boolean}) => Doc} get
 * @property {(id: string, doc: Doc) => void} set
 * @property {(id: string) => boolean} has
 * @property {(id: string) => boolean} delete
 * @property {() => void} clear
 * @property {() => Iterable<string>} keys
 * @property {() => Iterable<Doc>} values
 */
/** @typedef {{new (data: object, options: object): Doc, create: (data: object) => Promise<Doc>, cleanData: (data: object, options: object, state: object) => Data, documentName: string, TYPES: string[], metadata: {coreTypes: string[], compendiumIndexFields: string[]}}} DocClass */
/** @typedef {{data: object[], updates: ({_id: string} & Data)[], ids: string[], deleteAll?: boolean, parent?: Doc, pack?: string, keepId?: boolean, diff?: boolean, recursive?: boolean, query?: {_id__in?: string[]}}} Operation */
/** @typedef {{documentClass: DocClass, dataModels: Record<string, unknown>, compendiumIndexFields: string[]}} KindConfig */
/** @typedef {{Collection: new (entries?: [string, unknown][]) => Held, deepClone: (value: Data) => Data, isEmpty: (value: Data) => boolean, randomID: () => string, getProperty: (from: object, path: string) => unknown, setProperty: (into: object, path: string, value: unknown) => void}} Utils */
/** @typedef {{documents: Record<string, DocClass>, utils: Utils, abstract: {DatabaseBackend: new () => object, TypeDataModel: unknown}, data: {operators: {ForcedDeletion: new () => object}}}} Foundry */

if (APP === null || SYSTEM === null) throw new Error("integration: no Foundry install or no acks system found; name them as where.mjs says");
const [app, system] = [APP, SYSTEM];
/** @type {(root: string, file: string) => Promise<Record<string, unknown>>} */
const load = (root, file) => import(pathToFileURL(path.join(root, file)).href);
/** @type {(file: string | URL) => unknown} */
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/**
 * Every warning and error logged, by Foundry or by the module, and every notification: a test that expects none asserts it is empty.
 * @type {string[]}
 */
export const said = [];
/**
 * Every write that reached the store, in order.
 * @type {{action: string, type: string, id: string}[]}
 */
export const writes = [];

/** @type {(what: unknown) => void} */
const hear = (what) => {
  said.push(String(what instanceof Error ? what.message : what));
};
const quiet = () => null;
Object.assign(console, { warn: hear, error: hear });
Object.assign(globalThis, { logger: { warn: hear, error: hear, info: quiet, debug: quiet, log: quiet } });
await load(app, "common/server.mjs");
const core = /** @type {Foundry} */ (/** @type {unknown} */ (foundry));
const { documents, abstract, utils } = core;
/** @type {(key: string) => string} */
const same = (key) => key;
Object.assign(globalThis, {
  _del: new core.data.operators.ForcedDeletion(),
  _loc: same,
  Hooks: (await load(app, "client/helpers/hooks.mjs"))["default"],
  ui: { notifications: { info: quiet, warn: hear, error: hear } },
});
// A model's file may also declare a window or a region behaviour, whose client bases must exist for it to load; none is ever used.
Object.assign(core, {
  data: { ...core.data, regionBehaviors: { RegionBehaviorType: abstract.TypeDataModel } },
  applications: { api: { ApplicationV2: Object, DialogV2: Object, HandlebarsApplicationMixin: (/** @type {unknown} */ Base) => Base }, sheets: { ActorSheetV2: Object, ItemSheetV2: Object } },
});

/**
 * The world's own documents, by kind.
 * @type {Map<string, Held>}
 */
const shelves = new Map();
/**
 * The world's compendia, by id.
 * @type {Map<string, Held>}
 */
const packs = /** @type {Map<string, Held>} */ (/** @type {unknown} */ (new utils.Collection()));

/** @type {(cls: DocClass, operation: Operation) => Held} */
function collectionOf(cls, { parent, pack }) {
  if (parent) return parent.getEmbeddedCollection(cls.documentName);
  const held = pack ? packs.get(pack) : shelves.get(cls.documentName);
  if (!held) throw new Error(`integration: nothing holds ${cls.documentName} in ${pack ?? "the world"}`);
  return pack && cls.documentName === "Folder" ? held.folders : held;
}

/** @type {(what: object) => unknown} What the server is sent of it. */
const sent = (what) => JSON.parse(JSON.stringify(what));

/** @type {(cls: DocClass, operation: Operation, input: object) => Doc} */
function createOne(Cls, operation, input) {
  const { parent, pack, keepId = false } = operation;
  const collection = collectionOf(Cls, operation);
  const cleaned = Cls.cleanData(input, { copy: false, partial: true }, { creation: true });
  const pending = new Cls(utils.deepClone(cleaned), { parent, pack, creation: true, clean: { migrate: false, sanitize: false } });
  const wire = /** @type {{_id?: string}} */ (sent(pending));
  const id = keepId && wire._id ? wire._id : utils.randomID();
  if (collection.has(id)) throw new Error(`${Cls.documentName} ${id} exists already`);
  const doc = new Cls({ ...wire, _id: id }, { parent, pack });
  if (parent) /** @type {Source[]} */ (parent._source[collection.name]).push(doc._source);
  collection.set(id, doc);
  writes.push({ action: "create", type: Cls.documentName, id });
  return doc;
}

/** @type {(cls: DocClass, operation: Operation, update: {_id: string} & Data) => Doc | null} */
function updateOne(cls, operation, update) {
  const { diff: diffed, recursive } = operation;
  const doc = collectionOf(cls, operation).get(update._id, { strict: true });
  const about = { creation: false, model: doc, source: doc._source };
  const asked = cls.cleanData(update, { migrate: true, sanitize: true, partial: true }, about);
  const diff = doc.updateSource(asked, { clean: true, dryRun: true, fallback: false, recursive });
  if (diffed && utils.isEmpty(diff)) return null;
  const wire = /** @type {Data} */ (sent({ ...(diffed || recursive === false ? diff : asked), _id: doc.id }));
  const change = cls.cleanData(wire, { copy: false, migrate: false, model: false, partial: true, sanitize: false }, about);
  doc.updateSource(change, { diff: diffed, recursive, clean: { copy: false, migrate: false, sanitize: false } });
  writes.push({ action: "update", type: cls.documentName, id: doc.id });
  return doc;
}

/** @type {(cls: DocClass, operation: Operation) => Doc[]} */
function deleteAll(cls, operation) {
  const collection = collectionOf(cls, operation);
  return (operation.deleteAll ? [...collection.keys()] : operation.ids).map((id) => {
    const doc = collection.get(id, { strict: true });
    collection.delete(id);
    writes.push({ action: "delete", type: cls.documentName, id });
    return doc;
  });
}

/** Foundry's database over those collections: what `DatabaseBackend` asks a backend to supply. */
const store = {
  _log: quiet,
  getFlagScopes: () => ["core", "world", "acks", "acks-extras"],
  getCompendiumScopes: () => [...packs.keys()],
  /** @type {(cls: DocClass, operation: Operation) => Doc[]} */
  _getDocuments: (cls, operation) => [...collectionOf(cls, operation).values()].filter((doc) => operation.query?._id__in?.includes(doc.id) ?? true),
  /** @type {(cls: DocClass, operation: Operation) => Doc[]} */
  _createDocuments: (cls, operation) => operation.data.map((input) => createOne(cls, operation, input)),
  /** @type {(cls: DocClass, operation: Operation) => Doc[]} */
  _updateDocuments: (cls, operation) => operation.updates.map((update) => updateOne(cls, operation, update)).filter((doc) => doc !== null),
  _deleteDocuments: deleteAll,
};

const KINDS = ["Actor", "Item", "ActiveEffect", "RollTable", "TableResult", "JournalEntry", "JournalEntryPage", "Folder"];
/** @typedef {{id: string, version: string, documentTypes: Record<string, Data | undefined>}} Manifest */
const manifest = /** @type {Manifest} */ (json(new URL("../../module.json", import.meta.url)));
const systemManifest = /** @type {Manifest} */ (json(path.join(system, "system.json")));
/**
 * What `CONFIG` says of each kind.
 * @type {Record<string, KindConfig>}
 */
const kinds = {};
/** @type {Record<string, string[]>} */
const types = {};
for (const kind of KINDS) {
  const documentClass = documents[`Base${kind}`];
  if (!documentClass) throw new Error(`integration: this Foundry has no Base${kind}`);
  kinds[kind] = { documentClass, dataModels: {}, compendiumIndexFields: [] };
  types[kind] = [...documentClass.metadata.coreTypes, ...Object.keys(systemManifest.documentTypes[kind] ?? {}), ...Object.keys(manifest.documentTypes[kind] ?? {}).map((type) => `${manifest.id}.${type}`)];
  // Core states each class both as a global and through CONFIG.
  Object.assign(globalThis, { [kind]: documentClass });
}

/** @type {(kind: string) => KindConfig} */
export const configOf = (kind) => {
  const config = kinds[kind];
  if (!config) throw new Error(`integration: no document kind ${kind}`);
  return config;
};
/** @type {(kind: string, data: object) => Promise<Doc>} */
export const create = (kind, data) => configOf(kind).documentClass.create(data);

const { release, version } = /** @type {{release: object, version: string}} */ (json(path.join(app, "package.json")));
const model = Object.fromEntries(Object.entries(types).map(([kind, names]) => [kind, Object.fromEntries(names.map((name) => [name, {}]))]));
const game = {
  release: { ...release, version },
  system: { id: systemManifest.id, version: systemManifest.version, documentTypes: model },
  documentTypes: types,
  model,
  modules: new Map([[manifest.id, { id: manifest.id, active: true, version: manifest.version }]]),
  i18n: { lang: "en", localize: same, format: same, has: () => false },
  user: { id: "judge", isGM: true, can: () => true },
  packs,
  collections: shelves,
};
Object.assign(globalThis, {
  game,
  CONFIG: { ...kinds, DatabaseBackend: Object.assign(new abstract.DatabaseBackend(), store), Dice: { randomUniform: Math.random }, Token: {}, debug: {} },
  getDocumentClass: (/** @type {string} */ kind) => configOf(kind).documentClass,
});
reset();

/** Empty the world and forget what was said and written. */
export function reset() {
  for (const kind of KINDS) shelves.set(kind, new utils.Collection());
  Object.assign(game, { actors: shelves.get("Actor"), items: shelves.get("Item"), tables: shelves.get("RollTable"), journal: shelves.get("JournalEntry"), folders: shelves.get("Folder") });
  packs.clear();
  said.length = 0;
  writes.length = 0;
}

/** Register the system's own data models, from the files its entry point names. */
export async function systemModels() {
  const files = {
    Actor: { character: "actor/character", monster: "actor/monster" },
    Item: { language: "item/language", money: "item/money", item: "item/item", weapon: "item/weapon", armor: "item/armor", spell: "item/spell", ability: "item/ability", bundle: "item/item-bundle" },
  };
  for (const [kind, models] of Object.entries(files)) {
    for (const [type, file] of Object.entries(models)) {
      const loaded = await load(system, `module/data/${file}-data.mjs`);
      configOf(kind).dataModels[type] = loaded["default"] ?? Object.values(loaded)[0];
    }
  }
}

/**
 * Add an empty world compendium. Its index rows carry what core's do: the class's own
 * fields until `getIndex` first runs, then those `CONFIG` names and that call asked for.
 * @param {string} name
 * @param {string} kind the kind of document it holds
 * @returns {Held}
 */
export function addPack(name, kind) {
  const held = new utils.Collection();
  const id = `world.${name}`;
  const { documentClass, compendiumIndexFields } = configOf(kind);
  const own = documentClass.metadata.compendiumIndexFields;
  let fields = new Set(own);
  const named = () => new Set([...own, ...compendiumIndexFields]);
  /** @type {(docId: string) => string} */
  const getUuid = (docId) => `Compendium.${id}.${kind}.${docId}`;
  /** @type {(doc: Doc) => [string, Data]} */
  const row = (doc) => {
    const out = { uuid: getUuid(doc.id) };
    for (const field of fields) utils.setProperty(out, field, structuredClone(utils.getProperty(doc._source, field)));
    return [doc.id, out];
  };
  const index = () => new utils.Collection([...held.values()].map(row));
  Object.assign(held, {
    collection: id,
    documentName: kind,
    locked: false,
    folders: new utils.Collection(),
    metadata: { id, name, type: kind, packageType: "world" },
    getUuid,
    getUserLevel: () => CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER,
    getIndex: (/** @type {{fields?: string[]}} */ { fields: asked = [] } = {}) => {
      const wanted = new Set([...named(), ...asked]);
      if (!wanted.isSubsetOf(fields)) fields = wanted;
      return Promise.resolve(index());
    },
    getDocuments: () => Promise.resolve([...held.values()]),
  });
  Object.defineProperties(held, { index: { get: index }, indexed: { get: () => named().isSubsetOf(fields) } });
  packs.set(id, held);
  return held;
}
