// @ts-check
/**
 * Foundry stand-ins more than one offline suite runs on: the parts of its
 * globals the module reads while it loads, and documents, dice and windows that
 * do no more than a suite asks of them.
 */
import assert from "node:assert/strict";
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

/**
 * The `Roll` of a suite that asks for no real dice: every formula totals `total`, shown as `result`.
 * @param {string} [result]
 * @param {{total?: number, made?: string[]}} [options]  `made` is given each formula built
 */
export const sevens = (result = "7", { total = 7, made } = {}) => function Seven(/** @type {string} */ formula) {
  made?.push(formula);
  return {
    formula,
    evaluate() {
      return Promise.resolve(Object.assign(this, { total, result }));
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
export function Blank() {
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

/**
 * A document that takes dotted updates and flags, as a market's engines write them.
 * @template {object} T
 * @param {T} own
 */
export function dottedDoc(own) {
  /** @type {Record<string, Bag>} */
  const flags = {};
  return Object.assign(own, {
    flags,
    getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => flags[scope]?.[key],
    setFlag: (/** @type {string} */ scope, /** @type {string} */ key, /** @type {unknown} */ value) => {
      setProperty(flags, `${scope}.${key}`, value);
      return Promise.resolve();
    },
    update: (/** @type {object} */ changes) => {
      for (const [path, value] of Object.entries(changes)) setProperty(/** @type {Bag} */ (own), path, structuredClone(/** @type {unknown} */ (value)));
      return Promise.resolve();
    },
  });
}

/** @type {<D>(marketClass: number, demand?: D[]) => {marketClass: number, market: {goods: {demand: D[], demandOverrides: D[], demandShifts: never[], tradeRoutes: never[], actions: object[], ventures: object[]}, marketLog: object[]}}} the system data of a market with this demand of its own, and nothing else in its books */
export const marketSystem = (marketClass, demand = []) => ({ marketClass, market: { goods: { demand, demandOverrides: [], demandShifts: [], tradeRoutes: [], actions: [], ventures: [] }, marketLog: [] } });

/** How long a stood market's write takes to land. */
const LAG_MS = 5;

/** @type {(ms: number) => Promise<void>} */
export const pause = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

/**
 * @typedef {{type: string, note: string, ref?: string}} LedgerRow
 * @typedef {{marketLog: LedgerRow[], goods: {searches: {id: string, status: string}[], commissions: {id: string}[], totals?: object[]}}} MarketBooks
 * @typedef {{uuid: string, name: string, updates: object[], items: never[], isOwner: boolean, testUserPermission: (who?: {id: string}) => boolean, update: (patch: object) => Promise<void>, system: {hasMarket: boolean, marketClass: number, market: MarketBooks}}} StoodMarket
 */

/**
 * A market place. Its `system` is read through a getter that notes each read in `trace`, and its
 * `update` lands after a lag, as a socket round trip does: the data changes only when the update resolves.
 * @param {{goods?: object, trace?: string[]}} [own]
 * @returns {StoodMarket}
 */
export function stoodMarket({ goods = {}, trace = [] } = {}) {
  const lists = { imports: [], commissions: [], actions: [], ventures: [], merchPrices: [], solicitations: [], searches: [], ledger: [] };
  const own = { system: { hasMarket: true, marketClass: 3, market: { marketLog: [], goods: { ...lists, ...goods } } } };
  /** @type {object[]} */
  const updates = [];
  const update = async (/** @type {Record<string, unknown>} */ patch) => {
    await pause(LAG_MS);
    for (const [path, value] of Object.entries(patch)) setProperty(own, path, structuredClone(value));
    updates.push(patch);
  };
  const loc = { uuid: "Actor.place", name: "Place", documentName: "Actor", type: "acks-extras.location", updates, items: [], isOwner: true, testUserPermission: () => true, update };
  const get = () => {
    trace.push("read");
    return own.system;
  };
  return Object.defineProperty(/** @type {StoodMarket} */ (/** @type {unknown} */ (loc)), "system", { get });
}

const LONG_MONTH = 31;
const SHORT_MONTH = 30;
/** A calendar with nothing that bounds a month: a commission's wage divides by its average month, and the market month stays one span. */
export const marketCalendar = { days: { hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60, daysPerYear: 366 }, months: { values: Array.from({ length: 12 }, (_, i) => ({ days: i % 2 ? SHORT_MONTH : LONG_MONTH })) } };

/** Ten coins of `owner`'s, a player's id or another's. */
export const purse = (owner = "player") => ({
  name: "Purse", isOwner: owner === "player", coin: 10, testUserPermission: (/** @type {{id: string}} */ who) => who.id === owner,
  async pay(much = 1) {
    this.coin -= much;
    await Promise.resolve();
    return true;
  },
});

/** A buyer who carries rope, and `ware`, which makes an item of the world with a name and a cost. */
export const marketGoods = () => {
  const rope = { id: "rope", toObject: () => ({ name: "Rope", type: "item", system: { cost: 1, quantity: 3 } }) };
  const carried = Object.assign([], { get: (/** @type {string} */ id) => (id === "rope" ? rope : null) });
  return {
    buyer: { uuid: "Actor.buyer", id: "buyer", name: "Buyer", items: carried, isOwner: true, testUserPermission: () => true },
    ware: (/** @type {string} */ name, /** @type {number} */ cost) => ({ uuid: `Item.${name.toLowerCase()}`, documentName: "Item", parent: null, pack: null, toObject: () => ({ name, type: "item", system: { cost } }) }),
  };
};

/** @type {<G extends {id: string}, U extends {id: string}>(judge: G, player: U) => {get: (id: string) => G | U | null, filter: () => G[], activeGM: G}} the users of a world where a player sits beside the GM the writes go to */
export const besideJudge = (judge, player) => ({ get: (id) => [player, judge].find((one) => one.id === id) ?? null, filter: () => [judge], activeGM: judge });

/** The `foundry` a market's engine loads on. */
export const marketFoundry = () => ({
  abstract: { TypeDataModel: Blank, DataModel: Blank },
  data: { fields: new Proxy({}, { get: () => function Field(/** @type {Bag} */ options = {}) { return { options }; } }) },
  utils: {
    Semaphore,
    deepClone: (/** @type {unknown} */ value) => structuredClone(value),
    // Unique, as Foundry's are: a press at a market is known by its id.
    randomID: () => crypto.randomUUID(),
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

/**
 * The globals a throw's modules read as they load: a Judge's seat, silent hooks and notices, and `i18n`, which answers the key unless given.
 * @param {object} [i18n]
 */
export function throwWorld(i18n = { localize: (/** @type {string} */ k) => k, format: (/** @type {string} */ k) => k, has: () => false }) {
  const silent = () => undefined;
  Object.assign(globalThis, {
    game: { user: { id: "u1", isGM: true }, i18n, settings: { get: () => ({}) }, actors: new Map(), items: [] },
    ui: { notifications: { info: silent, warn: silent, error: silent } },
    Hooks: { on: silent, once: silent, off: silent, call: silent, callAll: silent },
    foundry: {
      abstract: { DataModel: Blank, TypeDataModel: Blank },
      data: { regionBehaviors: { RegionBehaviorType: Blank }, fields: {} },
      utils: { escapeHTML: String, deepClone: clone },
      applications: { api: { ApplicationV2: Blank, HandlebarsApplicationMixin: (/** @type {unknown} */ Base) => Base, DialogV2: Blank }, handlebars: { renderTemplate: () => Promise.resolve("") } },
    },
  });
}

/**
 * What a cast asks of the world, at its plainest: no target, no gate, the posted cards kept in `calls.posts`.
 * @template {object} O
 * @param {{posts: object[]}} calls
 * @param {O} [over]  the parts a suite answers itself
 */
export const castDeps = (calls, over = /** @type {O} */ ({})) => ({
  lookups: { byCookbookId: () => null, fromUuidSync: () => null },
  read: () => Promise.resolve({ actor: {}, tokens: [], casterToken: null, gaps: {}, statuses: [], capacity: { verdict: "ok" }, level: { matched: false } }),
  ask: () => Promise.resolve({ mode: "normal", picks: {} }),
  notify: () => undefined,
  adjustPool: () => Promise.resolve(),
  castId: () => "castX",
  roll: () => 1,
  post: (/** @type {object} */ card) => {
    calls.posts.push(card);
    return Promise.resolve({ id: "m1", flags: { "acks-extras": { castCard: card } } });
  },
  apply: () => Promise.resolve({ ok: true }),
  record: () => Promise.resolve(),
  throwRow: () => Promise.resolve(null),
  now: () => 10,
  isGM: () => false,
  ...over,
});

/** A node that keeps the attributes set on it. */
const attributed = () => {
  /** @type {Map<string, string>} */
  const held = new Map();
  const setAttribute = (/** @type {string} */ name, /** @type {string} */ value) => held.set(name, value);
  return { nodeType: 1, setAttribute, get attrs() {
    return Object.fromEntries(held);
  } };
};

/** @typedef {{content: string, buttons: {callback: (event: null, button: object) => unknown}[], submit: (answer: unknown, dialog: object) => unknown}} DieConfig */

/**
 * A `DialogV2` that asks for a die: the config it was built with, the nodes the code queries, and its listeners. `press` does what a press of Attack
 * does: the button's callback reads the form, then the dialog's own submit runs.
 * @param {string} error  the selector of the line that says what is wrong
 * @param {object[]} shown  each one built is added here
 */
export const dieDialog = (error, shown) => function DieDialog(/** @type {DieConfig} */ config) {
  /** @type {Map<string, (() => void)[]>} */
  const listeners = new Map();
  const tell = (/** @type {string} */ type) => {
    for (const fn of listeners.get(type) ?? []) fn();
  };
  const face = { textContent: "" };
  const listen = (/** @type {string} */ _type, /** @type {() => void} */ fn) => Object.assign(dialog, { changed: fn });
  const keep = config.content.includes('name="keep"') ? { nodeType: 1, matches: () => true, checked: false, addEventListener: listen } : null;
  const dialog = {
    config, keep, face,
    closed: false,
    button: Object.assign(attributed(), { querySelector: () => face }),
    error: { nodeType: 1, hidden: true, textContent: "" },
    field: Object.assign(attributed(), { focus: () => undefined }),
    changed: () => undefined,
    element: { querySelector: (/** @type {string} */ selector) => nodes.get(selector) ?? null },
    addEventListener: (/** @type {string} */ type, /** @type {() => void} */ fn) => listeners.set(type, [...listeners.get(type) ?? [], fn]),
    render: () => {
      tell("render");
      return dialog;
    },
    close: () => {
      if (!dialog.closed) {
        dialog.closed = true;
        tell("close");
      }
      return Promise.resolve();
    },
    press: async (/** @type {string} */ formula, /** @type {{keep?: boolean}} */ ticks = {}) => {
      if (keep && ticks.keep !== undefined) {
        keep.checked = ticks.keep;
        dialog.changed();
      }
      const elements = { formula: { value: formula }, keep: keep ? { checked: keep.checked } : undefined };
      const answer = await config.buttons[0]?.callback(null, { form: { elements } });
      await config.submit(answer, dialog);
    },
  };
  /** @type {Map<string, unknown>} */
  const nodes = new Map(Object.entries({ 'button[data-action="attack"]': dialog.button, [error]: dialog.error, 'input[name="formula"]': dialog.field, 'input[name="keep"]': keep }));
  shown.push(dialog);
  return dialog;
};

/**
 * An item built in memory, its source changed by dotted paths.
 * @param {object} data
 * @param {{parent?: unknown}} [options]
 */
export function LooseItem(data, { parent = null } = {}) {
  /** @type {Bag} */
  const item = { ...data, parent, updateSource: (/** @type {Bag} */ patch) => {
    for (const [path, value] of Object.entries(patch)) setProperty(item, path, value);
  } };
  return item;
}

/** An actor's items as an array that answers `get` and `size` as a collection does. */
export function heldItems(/** @type {unknown} */ items) {
  const held = /** @type {{id?: string}[]} */ (items);
  return Object.assign(held.slice(), {
    filter: (/** @type {(i: object) => boolean} */ fn) => held.filter(fn),
    find: (/** @type {(i: object) => boolean} */ fn) => held.find(fn),
    get: (/** @type {string} */ id) => held.find((i) => i.id === id),
    size: held.length,
  });
}

/**
 * An item that keeps its flags in `_flags` and tells `wrote` of each write, the way the sheet's own writers see one.
 * @param {{name: string, type: string, system: Bag, id?: string}} fields
 * @param {Bag} flags
 * @param {() => void} wrote
 */
export function writtenDoc(fields, flags, wrote) {
  const system = new Set(["ac.value", "weight6", "cost", "bonus.attack", "bonus.damage"].map((path) => `system.${path}`));
  const doc = {
    ...fields, id: fields.id ?? fields.name, _flags: flags, effects: [],
    getFlag: (/** @type {string} */ _scope, /** @type {string} */ key) => doc._flags[key],
    setFlag(/** @type {string} */ _scope, /** @type {string} */ key, /** @type {unknown} */ value) {
      wrote();
      doc._flags[key] = value;
      return Promise.resolve();
    },
    unsetFlag(/** @type {string} */ _scope, /** @type {string} */ key) {
      wrote();
      Reflect.deleteProperty(doc._flags, key);
      return Promise.resolve();
    },
    update(/** @type {Bag} */ patch) {
      wrote();
      for (const [path, value] of Object.entries(patch)) {
        if (path.startsWith("flags.acks-extras.")) doc._flags[path.slice("flags.acks-extras.".length)] = value;
        else if (system.has(path)) setProperty(doc, path, value);
      }
      return Promise.resolve();
    },
  };
  return doc;
}

/**
 * The globals an equipment overlay loads and runs on: the switches it reads, echoed words and no other module.
 * @param {Bag} settings
 * @param {unknown} DialogV2  the suite's own
 */
export function overlayWorld(settings, DialogV2) {
  Object.assign(globalThis, {
    game: {
      settings: { get: (/** @type {string} */ _m, /** @type {string} */ k) => settings[k] },
      i18n: echoWords,
      modules: { get: () => ({ active: false }) },
      users: { activeGM: null },
    },
    foundry: {
      utils: { deepClone: clone, randomID: () => "rand0000", mergeObject: (/** @type {Bag} */ a, /** @type {Bag} */ b) => ({ ...a, ...b }) },
      data: { operators: { ForcedDeletion: Blank } },
      applications: {
        api: { ApplicationV2: CountedApplication, HandlebarsApplicationMixin: (/** @type {unknown} */ Base) => Base, DialogV2 },
        handlebars: { loadTemplates: () => undefined },
        instances: new Map(),
      },
    },
  });
}

/** @typedef {{uuid?: string, writes?: number, items: Map<unknown, {update: (changes: Bag) => unknown}>}} Carrier  an actor of `embedding`; `writes` is counted where it has one */

/**
 * An item a carrier holds, read off its source the way a document is.
 * @param {unknown} data
 * @param {unknown} parent  its `Carrier`
 * @param {string} id  taken unless `data` carries its own
 */
export function embeddedItem(data, parent, id) {
  const carrier = /** @type {Carrier} */ (parent);
  const src = /** @type {{_id?: string, name?: string, type?: string, img?: string, system?: Bag, flags?: Record<string, Bag>}} */ (structuredClone(data));
  src._id ??= id;
  src.flags ??= {};
  const wrote = () => {
    if (carrier.writes !== undefined) carrier.writes++;
  };
  const doc = {
    get id() { return src._id; },
    get _id() { return src._id; },
    get name() { return src.name; },
    get type() { return src.type; },
    get img() { return src.img; },
    get system() { return src.system; },
    get flags() { return src.flags; },
    get uuid() { return `${carrier.uuid}.Item.${src._id}`; },
    parent: carrier,
    getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => src.flags?.[scope]?.[key],
    toObject: () => structuredClone(src),
    update: (/** @type {Bag} */ changes) => {
      wrote();
      for (const [key, value] of Object.entries(changes)) setProperty(src, key, value);
      return Promise.resolve(doc);
    },
    delete: () => {
      wrote();
      carrier.items.delete(src._id);
      return Promise.resolve(doc);
    },
  };
  return doc;
}

/**
 * Gives an actor core's embedded item create, update and delete over its `items`, one write to a call where it counts them,
 * and its `getFlag`. Answers the plain add.
 * @param {Carrier & {flags: Record<string, Bag>} & Bag} actor
 * @param {(data: unknown, actor: Carrier) => {id?: string, update: (changes: Bag) => unknown}} itemOf
 */
export function embedding(actor, itemOf) {
  const add = (/** @type {unknown} */ data) => {
    const doc = itemOf(data, actor);
    actor.items.set(doc.id, doc);
    return doc;
  };
  const wrote = () => {
    if (actor.writes !== undefined) actor.writes++;
  };
  Object.assign(actor, {
    createEmbeddedDocuments: (/** @type {string} */ _kind, /** @type {Bag[]} */ datas) => {
      wrote();
      return Promise.resolve(datas.map(add));
    },
    updateEmbeddedDocuments: async (/** @type {string} */ _kind, /** @type {(Bag & {_id: string})[]} */ updates) => {
      const before = actor.writes;
      for (const { _id, ...changes } of updates) {
        const item = actor.items.get(_id);
        if (!item) throw new Error(`no item ${_id}`);
        await item.update(changes);
      }
      if (before !== undefined) actor.writes = before + 1;
      return updates.map(({ _id }) => actor.items.get(_id));
    },
    deleteEmbeddedDocuments: (/** @type {string} */ _kind, /** @type {string[]} */ ids) => {
      wrote();
      for (const id of ids) actor.items.delete(id);
      return Promise.resolve();
    },
    getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => actor.flags[scope]?.[key],
  });
  return add;
}

/**
 * The globals the influence roller loads and runs on: a Judge's seat whose targets are read off `targets`, words that answer
 * their keys, and `renderTemplate` for its cards.
 * @param {object} world
 * @param {() => string} world.randomID
 * @param {unknown} world.ApplicationV2  the suite's own
 * @param {() => unknown} world.targets
 * @param {unknown} world.actors
 * @param {unknown} world.items
 * @param {(path: string, data: unknown) => Promise<string>} [world.renderTemplate]
 * @returns {{isGM: boolean, id: string, targets: unknown}}  the seat
 */
export function influenceWorld({ randomID, ApplicationV2, targets, actors, items, renderTemplate = () => Promise.resolve("") }) {
  const user = {
    isGM: true,
    id: "gm",
    get targets() {
      return targets();
    },
  };
  Object.assign(globalThis, {
    CONST: { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 }, CHAT_MESSAGE_STYLES: { OTHER: 0 } },
    foundry: {
      utils: {
        Semaphore,
        setProperty,
        randomID,
        deepClone: (/** @type {unknown} */ v) => structuredClone(v),
        expandObject: (/** @type {Bag} */ o) => {
          /** @type {Bag} */
          const out = {};
          for (const [key, value] of Object.entries(o)) setProperty(out, key, value);
          return out;
        },
        mergeObject: (/** @type {Bag} */ a, /** @type {Bag} */ b) => ({ ...a, ...b }),
      },
      data: { regionBehaviors: { RegionBehaviorType: Blank }, fields: new Proxy({}, { get: () => Blank }) },
      applications: {
        api: { ApplicationV2, HandlebarsApplicationMixin: (/** @type {unknown} */ Base) => Base },
        ux: {
          DragDrop: {
            implementation: function implementation() {
              return {
                bind() {
                  return this;
                },
              };
            },
          },
        },
        handlebars: { renderTemplate },
      },
    },
    game: {
      items,
      actors,
      scenes: [],
      packs: [],
      user,
      users: { get: () => null, filter: () => [], find: () => null, activeGM: null },
      i18n: { localize: String, format: String },
      settings: { get: () => true },
    },
  });
  return user;
}

/**
 * The globals a sheet's throws load and post on, and a `Roll` that lands where the suite says, its cards kept in `posted`.
 * @param {object} world
 * @param {(key: string) => string} world.textOf  what `game.i18n` reads a key as
 * @param {object[]} world.posted
 * @param {() => number} world.total
 * @param {(data: object, options?: object) => void} world.create  what `ChatMessage.create` does
 * @param {(scope: string, key: string) => unknown} world.setting
 * @param {string[]} [world.formulas]  given each formula rolled
 */
export function sheetWorld({ textOf, posted, total, create, setting, formulas }) {
  const silent = () => undefined;
  const format = (/** @type {string} */ key, /** @type {Record<string, string | number>} */ data = {}) =>
    textOf(key).replaceAll(/\{(?<name>\w+)\}/gu, (_, /** @type {string} */ name) => String(data[name] ?? ""));
  function Roll(/** @type {string} */ formula) {
    formulas?.push(formula);
    const roll = {
      formula,
      total: 0,
      evaluate() {
        roll.total = total();
        return Promise.resolve(roll);
      },
      render: () => Promise.resolve("dice"),
      toMessage(/** @type {object} */ data, /** @type {object} */ options) {
        posted.push({ roll, data, options });
        return Promise.resolve();
      },
    };
    return roll;
  }
  Roll.validate = () => true;
  Object.assign(globalThis, {
    game: { user: { id: "u1", isGM: true }, i18n: { localize: textOf, format, has: () => true }, settings: { get: setting }, actors: new Map(), items: [], packs: [] },
    ui: { notifications: { info: silent, warn: silent, error: silent } },
    Hooks: { on: silent, once: silent, off: silent, call: silent, callAll: silent },
    Roll,
    ChatMessage: {
      getSpeaker: () => ({}),
      create: (/** @type {object} */ data, /** @type {object} */ options) => {
        create(data, options);
        return Promise.resolve();
      },
    },
    foundry: {
      abstract: { DataModel: Blank, TypeDataModel: Blank },
      data: { regionBehaviors: { RegionBehaviorType: Blank }, fields: {} },
      utils: { escapeHTML: String, deepClone: clone, flattenObject: (/** @type {object} */ o) => o },
      applications: {
        api: { ApplicationV2: Blank, HandlebarsApplicationMixin: (/** @type {unknown} */ Base) => Base, DialogV2: Blank },
        handlebars: { renderTemplate: (/** @type {string} */ _t, /** @type {{result: unknown}} */ data) => Promise.resolve(JSON.stringify(data.result)) },
      },
    },
  });
}

/**
 * An ability, its throws and a spell's record on it, numbered by `next`.
 * @param {() => number} next
 */
export function spellRecords(next) {
  return {
    /** An ability: its name, cookbook id, what it provides and its throws. */
    item(/** @type {string} */ name, { id = "", provides = /** @type {string[]} */ ([]), rolls = /** @type {object[]} */ ([]), cite = "" } = {}) {
      const flags = /** @type {Record<string, Bag>} */ ({ "acks-extras": { extras: { rolls, effects: [], provides }, cookbook: id || cite ? { id, cite } : undefined } });
      return { id: `i${next()}`, type: "ability", name, system: {}, flags, getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => flags[scope]?.[key] };
    },
    /** A throw: the key, the type and a target. */
    throwOf: (/** @type {string} */ key, /** @type {object} */ target, /** @type {Bag} */ over = {}) =>
      ({ key, label: "", formula: "1d20", rollType: "above", scale: "level", condition: "", target, ...over }),
    flat: (/** @type {number} */ n) => ({ kind: "flat", flat: n }),
    /** A record's part. */
    part: (/** @type {string} */ on, /** @type {unknown} */ value, /** @type {Bag} */ over = {}) =>
      ({ key: `${on}${String(value)}${next()}`, on, value, provides: ["kw:spellrecord"], ...over }),
    /** An Active Effect carrying one spell record. */
    record: (/** @type {string} */ label, /** @type {object[]} */ parts, cite = "XX p.1") => ({
      id: `fx${next()}`,
      disabled: false,
      statuses: [],
      flags: { "acks-extras": { rollMods: { id: `def.spell.${label.toLowerCase().replaceAll(/\s+/gu, "")}`, label, cite, sourceAlignment: "lawful", parts } } },
    }),
  };
}

/**
 * A `libWrapper` that lays each registered wrapper over the method on its global path, noting the call in `registrations`.
 * @param {unknown[]} registrations
 */
export const patchingLibWrapper = (registrations) => ({
  register(/** @type {string} */ id, /** @type {string} */ target, /** @type {(this: unknown, ...args: unknown[]) => unknown} */ fn, /** @type {string} */ type) {
    registrations.push({ id, target, type });
    const path = target.split(".");
    const name = path.pop() ?? "";
    const owner = path.reduce((at, key) => /** @type {Bag} */ (at[key]), /** @type {Bag} */ (/** @type {unknown} */ (globalThis)));
    const original = /** @type {(...args: unknown[]) => unknown} */ (owner[name]);
    owner[name] = function wrapped(/** @type {unknown[]} */ ...args) {
      return fn.call(this, (/** @type {unknown[]} */ ...a) => original.apply(this, a), ...args);
    };
  },
});

/**
 * What core's embedded delete does to an actor's effects, each delete logged, for the records a fight's hooks end.
 * @param {{name: string, effects: {id: string}[]}} actor
 * @param {unknown[]} log
 * @param {unknown} type
 * @param {unknown} ids
 */
export function deleteLogged(actor, log, type, ids) {
  assert.equal(type, "ActiveEffect");
  for (const id of /** @type {string[]} */ (ids)) {
    const at = actor.effects.findIndex((e) => e.id === id);
    assert.ok(at !== -1, `${id} is on ${actor.name}`);
    actor.effects.splice(at, 1);
    log.push(`delete ${id}`);
  }
  return Promise.resolve();
}

/**
 * The globals the condition records' hooks run on, the client being the active GM's. Answers the listeners by hook, and `fire`, which calls them.
 * @param {object} world
 * @param {unknown} world.Actor  the actor class
 * @param {(message: string) => unknown} [world.info]
 * @param {(key: string, data?: object) => string} [world.format]
 */
export function conditionWorld({ Actor, info = () => undefined, format = String }) {
  /** @type {Record<string, ((...args: unknown[]) => unknown)[]>} */
  const hooks = {};
  const fire = (/** @type {string} */ name, /** @type {unknown[]} */ ...args) => {
    for (const fn of hooks[name] ?? []) fn(...args);
  };
  Object.assign(globalThis, {
    CONFIG: { Actor: { documentClass: Actor } },
    Hooks: { once: () => null, on: (/** @type {string} */ name, /** @type {(...args: unknown[]) => unknown} */ fn) => {
      hooks[name] ??= [];
      hooks[name].push(fn);
    }, callAll: fire },
    ui: { notifications: { info, warn: () => undefined } },
    game: { i18n: { localize: String, format }, user: { id: "me" }, users: { activeGM: { isSelf: true } }, combat: null },
  });
  return { hooks, fire };
}

/**
 * The globals a party on the march runs on: a Judge's seat among `users`, the actors and scenes of the suite, its settings kept in
 * `settings`, and a world time that does not move.
 * @param {object} world
 * @param {Bag} world.settings
 * @param {Map<string, unknown>} world.actors
 * @param {object[]} world.users
 * @param {Map<string, unknown>} [world.scenes]
 * @param {(message: string) => unknown} [world.info]
 */
export function marchWorld({ settings, actors, users, scenes = new Map(), info = () => undefined }) {
  Object.assign(globalThis, {
    CONST: { GRID_TYPES: { GRIDLESS: 0, SQUARE: 1, HEXODDR: 2, HEXEVENR: 3, HEXODDQ: 4, HEXEVENQ: 5 }, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, OWNER: 3 } },
    ChatMessage: { create: (/** @type {unknown} */ data) => Promise.resolve(data) },
    ui: { notifications: { info, warn: () => undefined, error: () => undefined } },
    fromUuid: () => Promise.resolve(null),
    fromUuidSync: () => null,
    canvas: { scene: null, tokens: { controlled: [] } },
    game: {
      settings: {
        get: (/** @type {string} */ _module, /** @type {string} */ key) => settings[key],
        set: (/** @type {string} */ _module, /** @type {string} */ key, /** @type {unknown} */ value) => {
          settings[key] = value;
          return value;
        },
      },
      i18n: { localize: String, format: (/** @type {string} */ key, /** @type {Bag} */ data = {}) => `${key} ${JSON.stringify(data)}`, has: () => false },
      user: { id: "gm1", isGM: true },
      users,
      actors: { get: (/** @type {string} */ id) => actors.get(id) ?? null, get contents() { return [...actors.values()]; }, [Symbol.iterator]: () => actors.values() },
      scenes: { get: (/** @type {string} */ id) => scenes.get(id) ?? null, [Symbol.iterator]: () => scenes.values() },
      tables: { get: () => null, contents: [] },
      time: { worldTime: 1000, advance: () => Promise.resolve() },
    },
  });
}

/**
 * An actor of a party's, its flags under `acks-extras`, put in `actors`; `changed` is told of each flag written or dropped.
 * @param {Map<unknown, unknown>} actors
 * @param {{id: string, type: string, system: object}} fields
 * @param {object} [options]
 * @param {Bag} [options.flags]
 * @param {(user: {id: string}) => boolean} [options.permits]
 * @param {(doc: object, change: object) => void} [options.changed]
 */
export function marchActor(actors, fields, { flags = {}, permits = () => true, changed = () => undefined } = {}) {
  const doc = {
    ...fields,
    uuid: `Actor.${fields.id}`,
    name: fields.id,
    documentName: "Actor",
    isOwner: true,
    items: [],
    flags: /** @type {Record<string, Bag>} */ ({ "acks-extras": flags }),
    testUserPermission: permits,
    getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => doc.flags[scope]?.[key],
    setFlag(/** @type {string} */ scope, /** @type {string} */ key, /** @type {unknown} */ value) {
      /** @type {Bag} */ (doc.flags[scope])[key] = value;
      changed(doc, { flags: { [scope]: { [key]: value } } });
      return Promise.resolve(doc);
    },
    unsetFlag(/** @type {string} */ scope, /** @type {string} */ key) {
      delete doc.flags[scope]?.[key];
      changed(doc, { flags: { [scope]: { [key]: null } } });
      return Promise.resolve(doc);
    },
    update: () => Promise.resolve(doc),
  };
  actors.set(fields.id, doc);
  return doc;
}

/**
 * Stores a formation of these members on a journey under `id`, and answers it. A member is an actor or a row that names one.
 * @param {{formations?: unknown}} settings
 * @param {string} id
 * @param {unknown} members
 * @param {unknown} [travel]
 */
export function seatParty(settings, id, members, travel = {}) {
  settings.formations = {
    .../** @type {Bag} */ (settings.formations),
    [id]: {
      id,
      name: id,
      members: /** @type {{id?: string, actorId?: string}[]} */ (members).map((a) => (a.actorId ? a : { actorId: a.id, roles: [] })),
      lights: [],
      spells: [],
      clock: {},
      travel: { mode: "journey", .../** @type {Bag} */ (travel) },
    },
  };
  return id;
}

/** Nothing done, nothing answered. */
const quiet = () => undefined;

/** @type {(value: unknown) => value is Bag} */
const isPlain = (value) => /** @type {(v: unknown) => v is Bag} */ ((v) => v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype)(value);

/** The globals of a Foundry with nothing in it: silent hooks and notices, words that answer with their key, documents nobody has. */
const emptyStage = () => {
  const party = partyFoundry();
  return {
    Hooks: { on: () => 0, once: quiet, off: quiet, call: quiet, callAll: quiet },
    ui: { notifications: { info: quiet, warn: quiet, error: quiet } },
    game: {
      i18n: { localize: String, format: String, has: () => false },
      settings: { get: quiet, set: quiet, register: quiet },
      modules: { get: () => ({ active: false }) },
      time: { worldTime: 0, advance: () => Promise.resolve() },
      items: [],
      packs: [],
    },
    foundry: {
      ...party,
      abstract: { DataModel: Blank, TypeDataModel: Fieldless },
      data: { ...party.data, regionBehaviors: { RegionBehaviorType: Fieldless } },
    },
    fromUuid: () => Promise.resolve(null),
    fromUuidSync: () => null,
  };
};

/**
 * Gives an object what it lacks of another, at every depth, and keeps the object itself, so a suite may go on changing it.
 * @param {unknown} own
 * @param {unknown} base
 */
function fill(own, base) {
  if (!isPlain(own) || !isPlain(base)) return own;
  for (const [key, value] of Object.entries(base)) {
    if (!(key in own)) own[key] = value;
    else if (isPlain(value)) fill(own[key], value);
  }
  return own;
}

/**
 * Sets the globals the module reads: those a suite states, filled up from an empty Foundry, and that Foundry's own for the rest.
 * @param {{Hooks?: object, ui?: object, game?: object, foundry?: object, fromUuid?: unknown, fromUuidSync?: unknown}} [own]
 */
export function stage(own = {}) {
  for (const [name, base] of Object.entries(emptyStage())) {
    if (name in own) Object.assign(globalThis, { [name]: fill(/** @type {Bag} */ (own)[name], base) });
    else if (!(name in globalThis)) Object.assign(globalThis, { [name]: base });
  }
}

/**
 * @this {{ value: unknown }}
 * @param {unknown} value
 */
function Replacement(value) {
  this.value = value;
}

/**
 * Core's operator that replaces a value whole, kept as an object a suite can tell from plain data.
 */
export const ForcedReplacement = Object.assign(/** @type {new (value: unknown) => { value: unknown }} */ (/** @type {unknown} */ (Replacement)), {
  create: (/** @type {unknown} */ value) => Reflect.construct(Replacement, [value]),
});

/** One class of data field, told from another's by `instanceof`, that keeps what it was built from: a schema's parts, a list's member. */
const fieldKind = () => {
  /**
   * @this {object}
   * @param {unknown} a
   * @param {unknown} b
   */
  function PlainField(a, b) {
    Object.assign(this, { a, b, fields: a, element: a });
  }
  return PlainField;
};

/** The data-field classes a schema is built from. */
export const plainFields = Object.fromEntries(["SchemaField", "StringField", "NumberField", "SetField", "HTMLField", "ArrayField", "BooleanField"].map((name) => [name, fieldKind()]));

/** Hooks a suite fires itself: `Hooks` as the module registers on it, and `fire`, which calls what stands under a name. */
export function hookBus() {
  /** @type {Map<string, ((...args: unknown[]) => unknown)[]>} */
  const held = new Map();
  const fire = (/** @type {string} */ name, /** @type {unknown[]} */ ...args) => {
    for (const listener of held.get(name) ?? []) listener(...args);
  };
  const on = (/** @type {string} */ name, /** @type {(...args: unknown[]) => unknown} */ listener) => {
    const list = [...held.get(name) ?? [], listener];
    held.set(name, list);
    return list.length;
  };
  return { fire, Hooks: { on, once: () => 0, off: () => null, call: fire, callAll: fire } };
}

/** Hooks that hear only `once`: `Hooks`, and `fire`, which calls what stands under a name and forgets it. */
export function onceBus() {
  /** @type {Map<string, (() => unknown)[]>} */
  const held = new Map();
  const once = (/** @type {string} */ name, /** @type {() => unknown} */ listener) => held.set(name, [...held.get(name) ?? [], listener]);
  const fire = (/** @type {string} */ name) => {
    for (const listener of held.get(name) ?? []) listener();
    held.delete(name);
  };
  return { fire, Hooks: { once, on: () => 0 } };
}

/** Sets a chat, and dice whose total is the number their formula is: the messages the chat keeps. */
export function flatDice() {
  /** @type {object[]} */
  const cards = [];
  const create = (/** @type {object} */ card) => {
    cards.push(card);
    return Promise.resolve();
  };
  /**
   * @this {object}
   * @param {string} formula
   */
  function FlatRoll(formula) {
    const roll = { formula, total: 0, render: () => Promise.resolve(""), evaluate: () => Promise.resolve(Object.assign(roll, { total: Number(formula) })) };
    return roll;
  }
  Object.assign(globalThis, { Roll: FlatRoll, ChatMessage: { create, getSpeaker: () => ({}) } });
  return cards;
}

/** The data-field classes of a schema whose options a suite reads back: each field keeps its `options`, a schema its `fields` and a list its `element`. */
export function readableFields() {
  const kind = (/** @type {string} */ part = "") => {
    /**
     * @this {object}
     * @param {unknown[]} given
     */
    function ReadableField(...given) {
      Object.assign(this, part ? { [part]: given[0], options: given[1] ?? {} } : { options: given[0] ?? {} });
    }
    return ReadableField;
  };
  return { ...Object.fromEntries(["StringField", "NumberField", "BooleanField", "HTMLField", "ObjectField"].map((name) => [name, kind()])), SchemaField: kind("fields"), ArrayField: kind("element") };
}

/** @typedef {{id: string, face: number | null, value: number, truth: {claimedBy?: unknown}}} FakeCard */

/**
 * What a treasure relay reads and splits of one fake pot, `pot1`. The levels are read at each act, so a test changes a
 * seat's between two requests.
 * @param {{pot: {order: string[]}, cards: FakeCard[]}} store
 * @param {{splits: unknown[]}} log
 * @param {Record<string, number>} levels each seat's ownership level on the pile
 * @param {{split: (truth: FakeCard["truth"], count: number) => {taken: FakeCard["truth"], rest: FakeCard["truth"]} | null, idOf: (cardId: string, nth: number) => string}} how
 */
export const potStandIn = (store, log, levels, { split, idOf }) => ({
  readPot: (/** @type {string} */ id) => (id === "pot1" ? { id, pot: store.pot, cards: store.cards } : null),
  seated: (/** @type {string} */ _id, /** @type {{id: string, isGM: boolean}} */ user) => user.isGM || (levels[user.id] ?? 0) >= 1,
  splitCard: (/** @type {string} */ _id, /** @type {string} */ cardId, /** @type {number} */ count) => {
    const card = store.cards.find((one) => one.id === cardId);
    const parts = card ? split(card.truth, count) : null;
    if (!card || !parts) return Promise.resolve(null);
    const id = idOf(cardId, log.splits.length + 1);
    log.splits.push([cardId, count, id]);
    store.cards.splice(store.cards.indexOf(card) + 1, 0, { id, face: 0, value: card.value, truth: parts.taken });
    card.truth = parts.rest;
    store.pot.order.splice(store.pot.order.indexOf(cardId) + 1, 0, id);
    return Promise.resolve(id);
  },
});

/**
 * One of hiring's acts on the Judge's seat, for the player the request names or the Judge's own, answered in hiring's words.
 * @param {string} act its name after `hiring.`
 * @param {unknown} place
 * @param {Record<string, unknown>} request
 * @returns {Promise<import("../scripts/henchmen/engine/hiring-press.mjs").HiringAnswer>}
 */
export async function hiringHere(act, place, request) {
  const [{ performHere }, { inHiringWords }] = await Promise.all([import("../scripts/lib/market-acts.mjs"), import("../scripts/henchmen/engine/hiring-press.mjs")]);
  return inHiringWords(await performHere(`hiring.${act}`, place, request));
}

/**
 * A paid search posted on the Judge's seat, its employer the one document a uuid finds.
 * @param {unknown} place
 * @param {unknown} spec
 * @param {unknown} employer
 * @param {{requestUserId?: unknown}} [sender]
 * @returns {ReturnType<typeof hiringHere>}
 */
export async function postHere(place, spec, employer, { requestUserId = null } = {}) {
  const employerUuid = /** @type {{uuid: string} | null} */ (employer)?.uuid ?? "";
  Object.assign(globalThis, { fromUuid: (/** @type {string} */ uuid) => Promise.resolve(employerUuid === uuid ? employer : null) });
  await import("../scripts/henchmen/engine/recruitment.mjs");
  return hiringHere("post", place, { spec, employerUuid, requestUserId });
}
