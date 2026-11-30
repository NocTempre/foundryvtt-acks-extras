/**
 * The apparent-identity mask, as plain data: which fields a disguise
 * overwrites, which it captures as the truth, and which a reveal puts back.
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
import { newSecretId, secretBlock, secretInner, blankHTML } from "../lib/secrets.mjs";

/** An apparent field was given: neither absent nor blank. */
const given = (v) => v != null && v !== "";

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
  return {
    name: item.name,
    img: item.img,
    cost: Number(item.system?.cost ?? 0),
    damage: damageFormulaOf(item),
    ac: Number(item.system?.ac?.value ?? 0),
  };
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
  const update = { name: apparent.name ?? truth.name };
  if (apparent.img) update.img = apparent.img;
  if (given(apparent.cost)) update["system.cost"] = Number(apparent.cost);
  if (type === ITEM_TYPE.weapon && given(apparent.damage)) update["system.damage.base.formula"] = apparent.damage;
  if (type === ITEM_TYPE.armor && given(apparent.ac)) update["system.ac.value"] = Number(apparent.ac);
  return update;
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
  const secret = disguise?.secret;
  return secret == null ? (current ?? "") : (secretInner(current, secret) ?? "");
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
  if (text == null) return { description: undefined, secret: existing?.secret ?? null };
  const truth = trueDescriptionOf(current, existing);
  const id = existing?.secret || makeId();
  return { description: text + secretBlock(id, blankHTML(truth) ? "<p></p>" : truth), secret: id };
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
  const secret = disguise?.secret;
  const inner = secret == null ? null : secretInner(current, secret);
  if (inner == null) return undefined;
  return blankHTML(inner) ? "" : inner;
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
  const t = disguise.true;
  const ap = disguise.apparent ?? {};
  const update = { name: t.name };
  if (ap.img) update.img = t.img;
  if (given(ap.cost)) update["system.cost"] = t.cost;
  if (type === ITEM_TYPE.weapon && given(ap.damage)) update["system.damage.base.formula"] = t.damage;
  if (type === ITEM_TYPE.armor && given(ap.ac)) update["system.ac.value"] = t.ac;
  const back = description === undefined ? undefined : revealedDescription(description, disguise);
  if (back !== undefined) update["system.description"] = back;
  return update;
}

/** Write `value` at a dotted `path`, creating the objects on the way. */
function setAt(obj, path, value) {
  const keys = path.split(".");
  let at = obj;
  for (const key of keys.slice(0, -1)) {
    if (at[key] == null || typeof at[key] !== "object") at[key] = {};
    at = at[key];
  }
  at[keys.at(-1)] = value;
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
  const out = structuredClone(data);
  const existing = out.flags?.[MODULE_ID]?.[ITEM_FLAGS.DISGUISE];
  const truth = existing?.true ?? trueIdentityOf(data);
  const { description: text, ...stored } = apparent;
  for (const [path, value] of Object.entries(disguisePatch(out.type, stored, truth))) setAt(out, path, value);
  const { description, secret } = maskDescription(data.system?.description ?? "", text, existing, makeId);
  if (description !== undefined) setAt(out, "system.description", description);
  setAt(out, `flags.${MODULE_ID}.${ITEM_FLAGS.DISGUISE}`, { true: truth, apparent: stored, secret });
  return out;
}
