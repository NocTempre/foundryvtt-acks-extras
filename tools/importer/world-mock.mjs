// @ts-check
/**
 * The world an importer suite writes to: a mocked compendium, an Item class
 * that files what it creates there, a folder collection and a GM's seat. A
 * suite passes what its own documents do beyond this.
 */
import { libraryPackLabel } from "../../scripts/lib/library.mjs";
import { stableDocId } from "../../scripts/lib/source-stamp.mjs";
import { Coll } from "./coll-mock.mjs";

/** @typedef {Record<string, unknown>} Data */
/** @typedef {Data & {id: string, type?: string, flags?: Record<string, Data>}} Doc */
/** @typedef {{pack?: string | null}} Where */

/** @typedef {{items: Coll<string, Doc>, actors: Coll<string, Doc>, folders: Coll<string, Data>, packs: Coll<string, MockPack>}} Seat */

/** @returns {Seat} `game` as the suite has it now. */
export const seat = () => /** @type {{game: Seat}} */ (/** @type {unknown} */ (globalThis)).game;

let serial = 0;
/** The length of a document id. */
const ID_LENGTH = 16;

/**
 * A 16-character invented id, new at every call.
 * @param {string} tag
 */
export const id16 = (tag) => `${tag}${String(++serial)}`.padEnd(ID_LENGTH, "0").slice(0, ID_LENGTH);

/**
 * The id a document created here takes: the one it states, else the one its claim derives, as the import's own do,
 * else an invented one. A second document of the same claim is a copy, and takes an invented one.
 * @param {Data & {_id?: string}} data
 * @param {Coll<string, Doc> | undefined} held  where it is filed
 * @param {string} tag
 * @returns {string}
 */
export function madeId(data, held, tag) {
  const { flags } = /** @type {{flags?: Record<string, {cookbook?: {id?: string}}>}} */ (data);
  const claim = flags?.["acks-extras"]?.cookbook?.id;
  const own = claim ? stableDocId(claim) : "";
  return data._id ?? (own && !held?.has(own) ? own : id16(tag));
}

/**
 * A document's `getFlag`.
 * @this {{flags?: Record<string, Data>}}
 * @param {string} scope
 * @param {string} key
 */
export function getFlag(scope, key) {
  return this.flags?.[scope]?.[key];
}

/** A world compendium: its documents and folders, read as core's collection reads them. */
export class MockPack {
  /**
   * @param {string} collection
   * @param {string} type
   * @param {string} label
   */
  constructor(collection, type, label) {
    this.collection = collection;
    this.documentName = type;
    this.metadata = { packageType: "world", label, type };
    /** @type {Coll<string, Doc>} */
    this.docs = new Coll();
    /** @type {Coll<string, Data>} */
    this.folders = new Coll();
  }

  /** @param {Doc} doc */
  put(doc) {
    this.docs.set(doc.id, doc);
  }

  get index() {
    return new Coll(this.docs.map((d) => [d.id, { _id: d.id, name: d["name"], type: d.type, flags: d.flags }]));
  }

  get contents() {
    return Array.from(this.docs.values());
  }

  getIndex() {
    return Promise.resolve(this.index);
  }

  /** @param {string} id */
  getDocument(id) {
    return Promise.resolve(this.docs.get(id) ?? null);
  }

  /** @param {{_id__in?: string[]}} [query] */
  getDocuments({ _id__in: ids } = {}) {
    return Promise.resolve(ids ? ids.map((id) => this.docs.get(id)).filter(Boolean) : this.contents);
  }

  /** @param {string} id */
  has(id) {
    return this.docs.has(id);
  }

  /** @param {string} id */
  get(id) {
    return this.docs.get(id);
  }
}

/** The library's Item compendium, and the packs a world with that one alone has. */
export function itemShelf() {
  const shelf = new MockPack("world.acks-cookbook--item", "Item", libraryPackLabel("Item"));
  return { shelf, packs: new Coll([[shelf.collection, shelf]]) };
}

/**
 * The Item class of a world with these packs: a document is filed on the pack it was written to, or in the sidebar.
 * @param {Coll<string, MockPack>} packs
 * @param {Data} [own]  what a document carries beside its data; `update` merges at the top level where this gives none
 * @param {(ids: string[]) => void} [onDelete]
 */
export function itemClass(packs, own = {}, onDelete = () => undefined) {
  /** @type {(pack?: string | null) => Coll<string, Doc> | undefined} */
  const shelfOf = (pack) => (pack ? packs.get(pack)?.docs : seat().items);
  const Item = {
    documentName: "Item",

    /**
     * @param {Data & {_id?: string}} data
     * @param {Where} [where]
     */
    create(data, { pack } = {}) {
      const _id = madeId(data, shelfOf(pack), "it");
      /** @type {Doc} */
      const doc = {
        ...structuredClone(data),
        id: _id,
        _id,
        pack: pack ?? null,
        documentName: "Item",
        uuid: pack ? `Compendium.${pack}.Item.${_id}` : `Item.${_id}`,
        getFlag,
        /** @param {Data} patch */
        update(patch) {
          return Promise.resolve(Object.assign(this, patch));
        },
        ...own,
      };
      shelfOf(pack)?.set(_id, doc);
      return Promise.resolve(doc);
    },

    /**
     * @param {Data[]} list
     * @param {Where} [where]
     */
    createDocuments: (list, where) => Promise.all(list.map((data) => Item.create(data, where))),

    /**
     * @param {string[]} ids
     * @param {Where} [where]
     */
    deleteDocuments(ids, { pack } = {}) {
      onDelete(ids);
      const docs = shelfOf(pack);
      const gone = ids.map((id) => docs?.get(id)).filter(Boolean);
      for (const id of ids) docs?.delete(id);
      return Promise.resolve(gone);
    },
  };
  return Item;
}

/** The folder class: a folder lands on its pack, or in the sidebar. */
export const MockFolder = {
  /**
   * @param {Data} data
   * @param {Where} [where]
   */
  create(data, { pack } = {}) {
    const id = id16("fo");
    const folder = { ...data, id, uuid: `Folder.${serial}`, folder: data["folder"] ? { id: data["folder"] } : null };
    (pack ? seat().packs.get(pack)?.folders : seat().folders)?.set(id, folder);
    return Promise.resolve(folder);
  },
};

/**
 * Notifications that are kept as `[level, text]` rows.
 * @param {[string, string][]} notices
 */
export const noticesTo = (notices) => ({
  notifications: Object.fromEntries(["info", "warn", "error"].map((level) => [level, (/** @type {string} */ text) => notices.push([level, text])])),
});

/**
 * `game` on a GM's seat over these packs, its sidebar empty.
 * @param {Coll<string, MockPack>} packs
 * @param {(key: string, data: Data) => string} [format]
 */
export const gameOver = (packs, format = (key, data) => `${key}|${JSON.stringify(data)}`) => ({
  user: { isGM: true },
  i18n: { localize: (/** @type {string} */ key) => key, format },
  settings: { get: () => undefined, set: () => Promise.resolve() },
  items: new Coll(),
  actors: new Coll(),
  journal: new Coll(),
  tables: new Coll(),
  scenes: new Coll(),
  folders: new Coll(),
  collections: new Map([["Item", new Coll()]]),
  packs,
});

/**
 * A GM's seat on a world with the library's Item compendium alone, put on `globalThis`.
 * @param {{own?: Data, onDelete?: (ids: string[]) => void, format?: (key: string, data: Data) => string}} [how]
 */
export function itemWorld({ own, onDelete, format } = {}) {
  const { shelf, packs } = itemShelf();
  /** @type {[string, string][]} */
  const notices = [];
  const Item = itemClass(packs, own, onDelete);
  Object.assign(globalThis, { ui: noticesTo(notices), game: gameOver(packs, format), Folder: MockFolder, Item });
  return { shelf, packs, notices, Item };
}

/** Takes a suite's world off `globalThis`. */
export function endWorld() {
  for (const name of ["foundry", "game", "ui", "CONFIG", "Folder", "Item", "Actor"]) Reflect.deleteProperty(globalThis, name);
}
