// @ts-check
/**
 * Foundry stand-ins more than one offline suite runs on: the parts of its
 * globals the module reads while it loads, and documents, dice and windows that
 * do no more than a suite asks of them.
 */
import { CountedApplication } from "./app-mock.mjs";
import { Semaphore } from "./semaphore-mock.mjs";

/** @typedef {Record<string, unknown>} Bag */

/** A collection the way a document holds its embedded ones: by id, iterable over its documents. */
export class Coll extends Map {
  /** @returns {unknown[]} */
  get contents() { return [.../** @type {MapIterator<unknown>} */ (this.values())]; }
  find(/** @type {(doc: unknown) => boolean} */ fn) { return this.contents.find(fn); }
  filter(/** @type {(doc: unknown) => boolean} */ fn) { return this.contents.filter(fn); }
  map(/** @type {(doc: unknown) => unknown} */ fn) { return this.contents.map(fn); }
  some(/** @type {(doc: unknown) => boolean} */ fn) { return this.contents.some(fn); }

  /** @override */
  [Symbol.iterator]() { return this.values(); }
}

/** Core's `setProperty`: writes a dotted path, making the objects on its way. */
export const setProperty = (/** @type {Bag} */ object, /** @type {string} */ path, /** @type {unknown} */ value) => {
  const parts = path.split(".");
  const last = parts.pop() ?? "";
  let node = object;
  for (const key of parts) {
    node[key] ??= {};
    node = /** @type {Bag} */ (node[key]);
  }
  node[last] = value;
  return true;
};

/** A copy of plain data. */
export function clone(/** @type {unknown} */ value) {
  /** @type {unknown} */
  const copy = value === undefined ? value : JSON.parse(JSON.stringify(value));
  return copy;
}

/** The `Roll` of a suite that asks for no real dice: every formula totals 7, shown as `result`. */
export const sevens = (result = "7") => function Seven(/** @type {string} */ formula) {
  return {
    formula,
    evaluate() {
      return Promise.resolve(Object.assign(this, { total: 7, result }));
    },
  };
};

/**
 * A weapon item as a carrier builds one: a document whose system answers the weapon's questions.
 * @param {{type: string, system: Bag & {damage?: {base: {formula: string}}}}} data
 * @param {{parent?: unknown}} [context]
 */
export function FakeItem(data, { parent } = {}) {
  return { type: data.type, parent, system: {
    ...data.system,
    getDamageFormula() {
      return this.damage?.base.formula;
    },
    getDamageModifiers: () => [],
  } };
}

/** A class of Foundry's that the module only extends or names. */
function Blank() {
  return undefined;
}

/** The `foundry` a party's record loads on; `utils` and `operators` add to its own. */
export const partyFoundry = ({ utils = {}, operators = {} } = {}) => ({
  utils: {
    Semaphore,
    randomID: () => "rnd",
    deepClone: clone,
    escapeHTML: String,
    hasProperty: () => false,
    getProperty: (/** @type {Bag} */ object, /** @type {string} */ path) => path.split(".").reduce((/** @type {Bag | undefined} */ at, key) => /** @type {Bag | undefined} */ (at?.[key]), object),
    isEmpty: (/** @type {unknown} */ value) => value == null || (typeof value === "object" && Object.keys(value).length === 0),
    mergeObject: (/** @type {Bag} */ into, /** @type {Bag} */ from) => Object.assign(into, from),
    ...utils,
  },
  abstract: { TypeDataModel: Blank, DataModel: Blank },
  data: {
    operators: { ForcedDeletion: Blank, ForcedReplacement: Blank, ...operators },
    fields: new Proxy({}, { get: () => Blank }),
    regionBehaviors: { RegionBehaviorType: Blank },
  },
  applications: {
    api: {
      ApplicationV2: Blank,
      HandlebarsApplicationMixin: (/** @type {unknown} */ Base) => Base,
      DialogV2: { wait: () => Promise.resolve(null), confirm: () => Promise.resolve(false), prompt: () => Promise.resolve(null) },
    },
    sheets: { ActorSheetV2: Blank, ItemSheetV2: Blank },
    apps: { DocumentSheetConfig: { registerSheet: () => undefined }, FilePicker: { implementation: Blank } },
    handlebars: { loadTemplates: () => [], renderTemplate: () => Promise.resolve("") },
    ux: { DragDrop: { implementation: Blank }, TextEditor: { implementation: {} } },
    instances: new Map(),
  },
  documents: { collections: { Items: { registerSheet: () => undefined } } },
});

/** The `foundry` a market's engine loads on. */
export const marketFoundry = () => ({
  abstract: { TypeDataModel: Blank, DataModel: Blank },
  data: { fields: new Proxy({}, { get: () => function Field(/** @type {Bag} */ options = {}) { return { options }; } }) },
  utils: {
    Semaphore,
    deepClone: (/** @type {unknown} */ value) => structuredClone(value),
    randomID: () => "rid",
    escapeHTML: String,
    mergeObject: (/** @type {Bag} */ into, /** @type {Bag} */ from) => Object.assign(into, from),
    getProperty: () => undefined,
    setProperty: () => undefined,
  },
  applications: { api: { HandlebarsApplicationMixin: (/** @type {unknown} */ Base) => Base, ApplicationV2: Blank, DialogV2: Blank }, handlebars: { renderTemplate: () => Promise.resolve("") }, sheets: { ItemSheetV2: Blank, ActorSheetV2: Blank } },
});

/** The rules tables as a suite states them, each under `<document>.<table>`; a table it does not state throws, as an unimported one does. */
export const statedTables = (/** @type {Bag} */ tables) => ({
  hasDoc: (/** @type {string} */ doc) => Object.keys(tables).some((key) => key.startsWith(`${doc}.`)),
  getTable: (/** @type {string} */ doc, /** @type {string} */ id) => {
    const table = tables[`${doc}.${id}`];
    if (!table) throw new Error(`no table ${doc}.${id}`);
    return table;
  },
});

/** The `game.i18n` that answers a key with the key, and a format with the key and its data, so a tooltip's parts are asserted by name. */
export const echoWords = {
  has: () => false,
  localize: String,
  format: (/** @type {string} */ key, /** @type {Bag} */ data = {}) => (Object.keys(data).length > 0 ? `${key} ${JSON.stringify(data)}` : key),
};

/** A data model or a behavior type that states no fields. */
function Fieldless() {
  return undefined;
}
Fieldless.defineSchema = () => ({});

/** The part of `foundry` a trap, its Region behaviors and its item load on. */
export const trapDocuments = {
  abstract: { DataModel: Blank, TypeDataModel: Fieldless },
  data: {
    regionBehaviors: { RegionBehaviorType: Fieldless },
    fields: new Proxy({}, { get: () => CountedApplication }),
    operators: { ForcedReplacement: { create: (/** @type {unknown} */ value) => value }, ForcedDeletion: Blank },
  },
};

/**
 * A document that keeps its ceremony flag and counts its writes; `extra` adds the rest of it.
 * @param {unknown} [flag]
 * @param {unknown} [extra]
 */
export function ceremonyDoc(flag, extra = {}) {
  /** @type {Record<string, Bag>} */
  const flags = flag === undefined ? {} : { "acks-extras": { ceremony: flag } };
  const doc = {
    writes: 0,
    flags,
    getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => doc.flags[scope]?.[key],
    setFlag(/** @type {string} */ scope, /** @type {string} */ key, /** @type {unknown} */ value) {
      doc.writes++;
      doc.flags[scope] = { ...doc.flags[scope], [key]: value };
      return Promise.resolve();
    },
    .../** @type {Bag} */ (extra),
  };
  return doc;
}
