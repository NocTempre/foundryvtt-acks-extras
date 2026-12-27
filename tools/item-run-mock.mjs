// @ts-check
/** The item runner's world for a suite: its Foundry, the users of a table, a body with its token, and the outcome cards it posts. */
import { Blank } from "./foundry-mock.mjs";
import { Semaphore } from "./semaphore-mock.mjs";

/** @typedef {Record<string, unknown>} Bag */
/** @typedef {{id: string, isGM?: boolean}} User */
/** @typedef {{itemUuid: string, rowKey: string, activationId: string, kind: string, actorUuid: string, actorName: string, itemName: string, facts: Bag, saveName: string, saveMod: unknown, subjects: {key: string, name: string}[]}} Outcome */
/** @typedef {{newCard: (from: object) => Bag, applyPatch: (card: Bag, patch: Bag) => Bag, safeKey: (key: string) => string}} CardLogic */

/** Sets the globals the runner reads while it loads: hooks as given, ids in order, a forced deletion that is only itself, and no speaker. */
export function itemRunWorld(/** @type {Bag} */ hooks = {}) {
  let made = 0;
  const nothing = () => null;
  Object.assign(globalThis, {
    Hooks: { once: nothing, on: nothing, off: nothing, callAll: nothing, ...hooks },
    foundry: { utils: { randomID: () => `rid${++made}`, Semaphore }, data: { operators: { ForcedDeletion: Blank } } },
    ChatMessage: { getSpeaker: () => ({}) },
  });
}

/** A table's users the way `game.users` holds them: a list that answers by id. */
export function usersOf(/** @type {User[]} */ list) {
  return Object.assign([...list], { get: (/** @type {string} */ id) => list.find((user) => user.id === id) });
}

/**
 * An actor `owner` owns and its one token, both filed in `uuids`; `own` is the actor's over that.
 * @param {Bag} uuids
 * @param {string} id
 * @param {{owner?: string, hp?: number} & Bag} [own]
 */
export function bodyIn(uuids, id, { owner = "owner", hp = 10, ...own } = {}) {
  const testUserPermission = (/** @type {User | undefined} */ user) => user?.id === owner || user?.isGM === true;
  const token = { id, uuid: `T.${id}`, name: `Tok ${id}`, parent: null, flags: { "acks-extras": {} }, testUserPermission, actor: {} };
  const actor = {
    documentName: "Actor", id, uuid: `A.${id}`, name: `Body ${id}`, type: "monster", img: "", items: [], effects: [],
    system: { hp: { value: hp, max: 20 }, saves: { paralysis: { value: 12 } } },
    getFlag: () => null, testUserPermission, getActiveTokens: () => [token],
    update: () => Promise.resolve(), createEmbeddedDocuments: () => Promise.resolve([]), deleteEmbeddedDocuments: () => Promise.resolve(),
    ...own,
  };
  token.actor = actor;
  Object.assign(uuids, { [actor.uuid]: actor, [token.uuid]: token });
  return { actor, token };
}

/**
 * The presenter's stand-in: `keep` stores an outcome as the card the documented shape says, in `messages`, and its id in `posted`.
 * @param {CardLogic} logic
 */
export function cardKeeper({ newCard, applyPatch, safeKey }) {
  /** @type {Map<string, {id: string, flags: {"acks-extras": {itemRunCard: Bag}}, getFlag: (scope: "acks-extras", key: "itemRunCard") => Bag, update: (data: Bag) => Promise<void>}>} */
  const messages = new Map();
  /** @type {string[]} */
  const posted = [];
  const keep = (/** @type {unknown} */ outcome) => {
    const result = /** @type {Outcome} */ (outcome);
    const { itemUuid, rowKey, activationId, kind, actorUuid, saveName, saveMod } = result;
    const itemRunCard = {
      ...newCard({ itemUuid, rowKey, activationId, kind, bearer: { uuid: actorUuid, name: result.actorName }, cardId: "c" }),
      title: result.itemName, ...result.facts, saveName, saveMod, actorUuid,
      subjects: Object.fromEntries(result.subjects.map(({ key, name }) => [safeKey(key), { uuid: key, name, state: "in", latest: "" }])), entries: {},
    };
    const id = `M${messages.size + 1}`;
    const flags = { "acks-extras": { itemRunCard: /** @type {Bag} */ (itemRunCard) } };
    messages.set(id, {
      id, flags,
      getFlag: (/** @type {"acks-extras"} */ scope, /** @type {"itemRunCard"} */ key) => flags[scope][key],
      update(/** @type {Bag} */ data) {
        const patch = Object.fromEntries(Object.entries(data).map(([path, value]) => [path.replace("flags.acks-extras.itemRunCard.", ""), value]));
        flags["acks-extras"].itemRunCard = applyPatch(flags["acks-extras"].itemRunCard, patch);
        return Promise.resolve();
      },
    });
    posted.push(id);
  };
  return { keep, messages, posted };
}
