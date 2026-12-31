// @ts-check
/**
 * The ids a repair's documents stood under where the id does not follow from the document itself: a journal page's, a
 * class's starting templates', and the number of an item a place made for itself, which counts only what the library
 * lacked that day. The repair notes each as it deletes the document, and the create that brings it back
 * takes it, so what links to it still finds it.
 */
import { FLAG_TEMPLATE_PART, MODULE_ID } from "./constants.mjs";
import { stableDocId } from "./source-stamp.mjs";

/** @type {Map<unknown, string>} */
const kept = new Map();

/**
 * Notes the id a document stood under.
 * @param {unknown} key what the document is told by: its claim, or its class and band (`partKeyOf`)
 * @param {string} id
 */
export const keepId = (key, id) => {
  kept.set(key, id);
};

/** Every id kept and not yet given back, by key. */
export const keptIds = () => /** @type {[string, string][]} */ ([...kept]);

/**
 * The id kept under a key as creation data, given out once; empty where none is kept.
 * @param {unknown} key
 * @returns {{_id?: string}}
 */
export function takeKeptId(key) {
  const _id = kept.get(key);
  kept.delete(key);
  return _id === undefined ? {} : { _id };
}

/**
 * What a class's own starting template or table is told by: its class, its kind and its band.
 * @param {object} doc
 * @returns {string}
 */
export function partKeyOf(doc) {
  const { flags } = /** @type {{flags?: Record<string, Record<string, unknown>>}} */ (doc);
  const { classUuid, kind, band = "" } = /** @type {{classUuid?: string, kind?: string, band?: number}} */ (flags?.[MODULE_ID]?.[FLAG_TEMPLATE_PART] ?? {});
  return `part|${classUuid}|${kind}|${band}`;
}

/**
 * A class's own part as creation data, under the id its last one stood under.
 * @template {object} T
 * @param {T} data
 * @returns {T & {_id?: string}}
 */
export const underKeptId = (data) => ({ ...data, ...takeKeptId(partKeyOf(data)) });

/** @type {[string, string, string][]} The items places made for themselves, in the order of their numbers: place, hash of the printed name, claim. */
let goods = [];

const nameHash = (/** @type {string} */ name) => /** @type {string} */ (stableDocId(`good|${name}`));

/**
 * Notes the claim an item of a place's own stood under, for the item made again under the same printed name.
 * @param {string} place its cookbook id
 * @param {string} name
 * @param {string} claim
 */
export function keepGood(place, name, claim) {
  goods.push([place, nameHash(name), claim]);
}

/** Every place's own item kept and not yet given back. No name is in it. */
export const keptGoods = () => goods;

/**
 * Takes over what an earlier session kept.
 * @param {{ids: [string, string][], goods: [string, string, string][]}} saved
 */
export function restoreKept({ ids, goods: saved }) {
  for (const [key, id] of ids) kept.set(key, id);
  goods = saved;
}

/**
 * The claim kept for a place's item of this printed name, given out once; null where none is kept.
 * @param {string} place
 * @param {string} name
 * @returns {string | null}
 */
export function takeKeptGood(place, name) {
  const at = goods.findIndex(([of, hash]) => of === place && hash === nameHash(name));
  return at === -1 ? null : /** @type {[string, string, string]} */ (goods.splice(at, 1)[0])[2];
}

/**
 * The first claim from number `n` on that a place may give a new item: none it has given in this pass, and none kept for another.
 * @param {string} place
 * @param {number} n
 * @param {ReadonlySet<string>} given
 * @returns {string}
 */
export function freeGood(place, n, given) {
  const claim = `${place}-t${n}`;
  return given.has(claim) || goods.some(([, , held]) => held === claim) ? freeGood(place, n + 1, given) : claim;
}
