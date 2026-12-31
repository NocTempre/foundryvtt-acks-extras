// @ts-check
/** The Actor class of the world an importer suite writes to (`world-mock.mjs`). */
import { applyPatch } from "./update-mock.mjs";
import { getFlag, madeId, seat } from "./world-mock.mjs";

/** @typedef {import("./world-mock.mjs").Data} Data */
/** @typedef {import("./world-mock.mjs").Doc} Doc */
/** @typedef {import("./world-mock.mjs").Where} Where */

/** @type {(actor: MockActor) => Doc} */
const asDoc = (actor) => /** @type {Doc} */ (/** @type {unknown} */ (actor));

/** An Actor that files itself on the pack it was written to, or in the sidebar. */
export class MockActor {
  static documentName = "Actor";
  /** @type {MockActor[]} Every actor `create` made, in order. */
  static created = [];

  /**
   * @param {Data & {_id?: string}} data
   * @param {Where} [where]
   */
  static create(data, { pack } = {}) {
    const docs = pack ? seat().packs.get(pack)?.docs : seat().actors;
    const actor = new MockActor({ ...data, _id: madeId(data, docs, "ac") }, pack ?? null);
    docs?.set(actor.id, asDoc(actor));
    MockActor.created.push(actor);
    return Promise.resolve(actor);
  }

  /** @param {(Data & {_id: string})[]} list  what each sidebar actor holds, its id with it */
  static createDocuments(list) {
    const made = list.map((data) => new MockActor(data, null));
    for (const actor of made) seat().actors.set(actor.id, asDoc(actor));
    return Promise.resolve(made);
  }

  /** @param {{_id: string}[]} list */
  static updateDocuments(list) {
    for (const { _id, ...patch } of list) applyPatch(seat().actors.get(_id) ?? {}, patch);
    return Promise.resolve();
  }

  /**
   * @param {Data & {_id: string}} data
   * @param {string | null} pack
   */
  constructor(data, pack) {
    Object.assign(this, { system: {} }, structuredClone(data));
    this.id = data._id;
    this.pack = pack;
    this.uuid = pack ? `Compendium.${pack}.Actor.${this.id}` : `Actor.${this.id}`;
  }

  /**
   * @param {string} scope
   * @param {string} key
   */
  getFlag(scope, key) {
    return getFlag.call(asDoc(this), scope, key);
  }

  /** @param {Data} patch */
  update(patch) {
    applyPatch(asDoc(this), patch);
    return Promise.resolve(this);
  }

  /** @returns {Data} */
  toObject() {
    const { pack: _p, uuid: _u, id: _i, ...rest } = this;
    return structuredClone({ ...rest, _id: this.id });
  }

  /** @param {Data} data */
  getTokenDocument(data) {
    return Promise.resolve({ toObject: () => ({ ...data, actorId: this.id }) });
  }
}
