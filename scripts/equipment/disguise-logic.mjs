/**
 * The item's apparent-identity mask, as plain data: which fields a disguise
 * overwrites, which it captures as the truth, and which a reveal puts back.
 * The mechanics are `lib/apparent-identity.mjs`'s, shared with a person's
 * mask; this file is the item's field list and the item-named entry points.
 * No Foundry in reach, so an item's source data (`item.toObject()`) can be
 * dressed before the document exists, and one set of field rules serves the
 * writers (`actions.mjs` `disguiseItem` / `revealItem`) and the callers that
 * mask an item as they create it.
 *
 * The description is not copied into the flag. A disguise writes the apparent
 * text and the true text into the one `system.description`, the true text
 * inside a core Secret block (`lib/secrets.mjs`) whose id the flag keeps as
 * `secret`, or `null` where the description is not masked. A blank truth makes
 * an empty block, so what a Judge writes there while the item is disguised is
 * kept. A reveal puts back the block's inner HTML, and leaves the description
 * alone where the Judge deleted the block.
 *
 * The mask is not a security boundary: the flag rides on the item, and so
 * does the secret's source. It hides the truth from the sheet and nothing
 * else. The weight is never masked, so the item stays carryable.
 */
import { MODULE_ID, ITEM_FLAGS } from "./constants.mjs";
import { damageFormulaOf } from "./properties.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { newSecretId } from "../lib/secrets.mjs";
import {
  truthOf, wearPatch, takeOffPatch, trueProseOf, maskProse, revealedProse, dressSource,
} from "../lib/apparent-identity.mjs";

/**
 * The fields an item's mask writes, in the order the truth is stored: the name
 * (always), the art (masked by truthiness), the gold cost, a weapon's damage
 * formula and armour's AC (each only where the apparent identity gives one).
 * The weight is never masked, so the item stays carryable.
 */
export const ITEM_FIELDS = Object.freeze([
  { key: "name", path: "name", always: true },
  { key: "img", path: "img", given: Boolean },
  { key: "cost", path: "system.cost", read: (d) => Number(d.system?.cost ?? 0), coerce: Number },
  { key: "damage", path: "system.damage.base.formula", read: damageFormulaOf, has: (t) => t === ITEM_TYPE.weapon },
  { key: "ac", path: "system.ac.value", read: (d) => Number(d.system?.ac?.value ?? 0), has: (t) => t === ITEM_TYPE.armor, coerce: Number },
]);

const FLAG_PATH = `flags.${MODULE_ID}.${ITEM_FLAGS.DISGUISE}`;
const PROSE_PATH = "system.description";

/**
 * What a typed apparent field stores. A blank box, or a number box holding no
 * number, is `null`: the field is not masked and the true figure shows. A value
 * is a gold amount (never below zero) for `cost`, a number for `ac`, and the
 * trimmed text for the name and the damage formula.
 * @param {"name"|"cost"|"damage"|"ac"} key
 * @param {string} raw the box's text
 * @returns {string|number|null}
 */
export function typedApparent(key, raw) {
  const text = String(raw ?? "").trim();
  if (text === "") return null;
  if (key === "cost" || key === "ac") {
    const n = Number(text);
    if (!Number.isFinite(n)) return null;
    return key === "cost" ? Math.max(0, n) : n;
  }
  return text;
}

/**
 * What an item-shaped value (a document or its source data) truly is, in the
 * five fields a disguise captures. The description is not among them: its
 * truth is the Secret block the disguise writes.
 * @param {object} item
 * @returns {{name:string, img:string, cost:number, damage:string, ac:number}}
 */
export function trueIdentityOf(item) {
  return truthOf(ITEM_FIELDS, item);
}

/**
 * The update, as dotted paths, that makes an item of `type` wear `apparent`,
 * the description aside (`maskDescription` decides that one). The name is
 * always masked (it falls back to the truth's own); a weapon takes a damage
 * formula and armour an AC only where the apparent identity gives one.
 * `revealPatch` mirrors these guards.
 * @param {string} type the item's document type
 * @param {{name?,img?,cost?,damage?,ac?}} apparent
 * @param {{name:string}} truth the captured true identity
 * @returns {Object<string, *>}
 */
export function disguisePatch(type, apparent, truth) {
  return wearPatch(ITEM_FIELDS, type, apparent, truth);
}

/**
 * The true description a disguised item holds: the Secret block's inner HTML
 * by the flag's id, blank where the Judge deleted the block, and the whole
 * description where it was never masked.
 * @param {string} current the item's `system.description`
 * @param {{secret?: string|null}|null} disguise the stored flag, or null
 * @returns {string}
 */
export function trueDescriptionOf(current, disguise) {
  return trueProseOf(current, disguise);
}

/**
 * What a disguise writes into the description, and the `secret` the flag
 * stores. With apparent text given, the description is that text followed by
 * the true text in one Secret block (an empty one where the truth is blank),
 * reusing the id the flag already holds so a re-disguise never nests or loses the
 * truth. With none given, an already disguised item keeps its description and
 * flag value, and an item not yet disguised keeps its description unmasked.
 * @param {string} current the item's `system.description`
 * @param {string|null|undefined} text the apparent text
 * @param {{secret?: string|null}|null} existing the stored flag, or null
 * @param {() => string} [makeId] the block id's source
 * @returns {{description: string|undefined, secret: string|null}} `description` is undefined where the field is left alone
 */
export function maskDescription(current, text, existing, makeId = newSecretId) {
  const { prose, secret } = maskProse(current, text, existing, makeId);
  return { description: prose, secret };
}

/**
 * The description a reveal puts back: the Secret block's inner HTML, and
 * `undefined` (leave it alone) where the description was never masked or the
 * Judge deleted the block.
 * @param {string} current the item's `system.description`
 * @param {{secret?: string|null}} disguise the stored flag
 * @returns {string|undefined}
 */
export function revealedDescription(current, disguise) {
  return revealedProse(current, disguise);
}

/**
 * The update, as dotted paths, that restores the fields a stored disguise
 * actually masked. A field the disguise never wrote still holds the owner's
 * later edits, which are the newer truth, so each guard is `disguisePatch`'s
 * against the stored `apparent`. The name is always masked, so it always
 * comes back. The description comes back only where the caller passes the
 * item's current one (`revealedDescription` decides what it becomes).
 * @param {string} type the item's document type
 * @param {{true:object, apparent?:object, secret?:string|null}} disguise the stored flag
 * @param {string} [description] the item's `system.description` now
 * @returns {Object<string, *>}
 */
export function revealPatch(type, disguise, description) {
  const update = takeOffPatch(ITEM_FIELDS, type, disguise);
  const back = description === undefined ? undefined : revealedDescription(description, disguise);
  if (back !== undefined) update[PROSE_PATH] = back;
  return update;
}

/**
 * A copy of an item's source data wearing an apparent identity: the masked
 * fields overwritten from `apparent`, and the truth stored at
 * `flags["acks-extras"][ITEM_FLAGS.DISGUISE]` as `{ true, apparent, secret }`,
 * the flag `disguiseItem` writes. A source already carrying a disguise keeps
 * the truth it captured, so a second mask never loses the first's. Never
 * mutates `data`.
 * @param {object} data item source data, the shape of `item.toObject()`
 * @param {{name?,img?,cost?,damage?,ac?,description?}} [apparent] `description` is the apparent text: it is written into the description and not stored
 * @param {() => string} [makeId] the block id's source
 * @returns {object}
 */
export function disguiseData(data, apparent = {}, makeId = newSecretId) {
  return dressSource(ITEM_FIELDS, data, apparent, { flagPath: FLAG_PATH, prosePath: PROSE_PATH, makeId });
}
