// @ts-check
/**
 * The apparent-identity mask's field mechanics, as plain data: which fields a
 * disguise overwrites, which it captures as the truth, which a take-off puts
 * back, and how a Secret-block prose field rides along. No Foundry in reach, so
 * source data can be dressed before its document exists, and one set of rules
 * serves every mask (an item's, a person's).
 *
 * A mask is a list of FIELD SPECS, in write order:
 *   - `key`: the name the field has in the flag's `true` and `apparent` objects.
 *   - `path`: the dotted path the field is written at.
 *   - `read(doc)`: the true value of a document or its source data; the value
 *     at `path` where left out.
 *   - `given(v)`: whether an apparent value masks the field; neither absent nor
 *     blank where left out. A guard is tested on the way on and, against the
 *     stored `apparent`, on the way off, so a field the mask never wrote keeps
 *     the owner's later edits.
 *   - `coerce(v)`: what an apparent value is written as.
 *   - `has(type)`: whether the field exists on a document of this type.
 *   - `always`: the field is masked whether or not an apparent value is given
 *     (it falls back to the truth's own) and always comes back.
 *
 * The prose half is path-agnostic: the apparent text is written in front of
 * the true text, which sits inside a core Secret block (`secrets.mjs`) whose id
 * the flag keeps as `secret`, or `null` where the prose is not masked. A blank
 * truth makes an empty block, so what a Judge writes there while the mask is on
 * is kept. A take-off puts back the block's inner HTML and leaves the prose
 * alone where the Judge deleted the block.
 *
 * The mask is not a security boundary: the flag rides on the document, and so
 * does the secret's source.
 */
import { getPath, setPath } from "./dotted-path.mjs";
import { newSecretId, secretBlock, secretInner, blankHTML } from "./secrets.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {{type: string, [key: string]: unknown}} MaskSource  Source data, the shape of `document.toObject()`. */

/** @typedef {{true?: MaskValues, apparent?: MaskValues, secret?: string | null}} MaskFlag  The flag a mask stores. */

/**
 * @typedef {object} MaskField  One field spec of a mask.
 * @property {string} key
 * @property {string} path
 * @property {(doc: unknown) => unknown} [read]
 * @property {(v: unknown) => boolean} [given]
 * @property {(v: unknown) => unknown} [coerce]
 * @property {(type: string) => boolean} [has]
 * @property {boolean} [always]
 */

/** @typedef {Record<string, unknown>} MaskValues  Values by field key. */

/**
 * An apparent value was given: neither absent nor blank.
 * @param {unknown} v
 * @returns {boolean}
 */
export const givenValue = (v) => v != null && v !== "";

/**
 * @param {MaskField} f
 * @param {unknown} doc
 * @returns {unknown}
 */
const readOf = (f, doc) => (f.read ? f.read(doc) : getPath(doc, f.path));

/**
 * @param {MaskField} f
 * @param {string} type
 * @returns {boolean}
 */
const appliesTo = (f, type) => !f.has || f.has(type);

/**
 * @param {MaskField} f
 * @returns {(v: unknown) => boolean}
 */
const guardOf = (f) => f.given ?? givenValue;

/**
 * What a document (or its source data) truly is, in every field of the mask
 * whatever the type: a field the type lacks still reads its fallback, so the
 * captured truth has one shape.
 * @param {MaskField[]} fields the mask's field specs
 * @param {unknown} doc
 * @returns {MaskValues} the true values by field key, in spec order
 */
export function truthOf(fields, doc) {
  /** @type {MaskValues} */
  const truth = {};
  for (const f of fields) truth[f.key] = readOf(f, doc);
  return truth;
}

/**
 * The update, as dotted paths, that makes a document of `type` wear
 * `apparent`, in spec order. An `always` field takes the apparent value or
 * falls back to the truth's own; any other is written only where its guard
 * passes. `takeOffPatch` mirrors these guards.
 * @param {MaskField[]} fields the mask's field specs
 * @param {string} type the document's type
 * @param {MaskValues} apparent
 * @param {MaskValues} truth the captured true values
 * @returns {MaskValues}
 */
export function wearPatch(fields, type, apparent, truth) {
  /** @type {MaskValues} */
  const update = {};
  for (const f of fields) {
    if (!appliesTo(f, type)) continue;
    if (f.always) update[f.path] = apparent[f.key] ?? truth[f.key];
    else if (guardOf(f)(apparent[f.key])) update[f.path] = f.coerce ? f.coerce(apparent[f.key]) : apparent[f.key];
  }
  return update;
}

/**
 * The update, as dotted paths, that restores the fields a stored mask actually
 * wrote: each guard is `wearPatch`'s, tested against the stored `apparent`.
 * An `always` field always comes back.
 * @param {MaskField[]} fields the mask's field specs
 * @param {string} type the document's type
 * @param {{true: MaskValues, apparent?: MaskValues}} flag the stored flag
 * @returns {MaskValues}
 */
export function takeOffPatch(fields, type, flag) {
  const t = flag.true;
  const ap = flag.apparent ?? {};
  /** @type {MaskValues} */
  const update = {};
  for (const f of fields) {
    if (!appliesTo(f, type)) continue;
    if (f.always || guardOf(f)(ap[f.key])) update[f.path] = t[f.key];
  }
  return update;
}

/**
 * The true prose a masked document holds: the Secret block's inner HTML by the
 * flag's id, blank where the Judge deleted the block, and the whole prose where
 * it was never masked.
 * @param {string | null | undefined} current the prose field now
 * @param {{secret?: string|null}|null} flag the stored flag, or null
 * @returns {string}
 */
export function trueProseOf(current, flag) {
  const secret = flag?.secret;
  return secret == null ? (current ?? "") : (secretInner(current, secret) ?? "");
}

/**
 * What a mask writes into the prose, and the `secret` the flag stores. With
 * apparent text given, the prose is that text followed by the true text in one
 * Secret block (an empty one where the truth is blank), reusing the id the flag
 * already holds so a re-mask never nests or loses the truth. With none given,
 * an already masked document keeps its prose and flag value, and one not yet
 * masked keeps its prose unmasked.
 * @param {string | null | undefined} current the prose field now
 * @param {string|null|undefined} text the apparent text
 * @param {{secret?: string|null}|null} existing the stored flag, or null
 * @param {() => string} [makeId] the block id's source
 * @returns {{prose: string|undefined, secret: string|null}} `prose` is undefined where the field is left alone
 */
export function maskProse(current, text, existing, makeId = newSecretId) {
  if (text == null) return { prose: undefined, secret: existing?.secret ?? null };
  const truth = trueProseOf(current, existing);
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a blank stored id is as good as none
  const id = existing?.secret || makeId();
  return { prose: text + secretBlock(id, blankHTML(truth) ? "<p></p>" : truth), secret: id };
}

/**
 * The prose a take-off puts back: the Secret block's inner HTML, and
 * `undefined` (leave it alone) where the prose was never masked or the Judge
 * deleted the block.
 * @param {string | null | undefined} current the prose field now
 * @param {{secret?: string|null} | null | undefined} flag the stored flag
 * @returns {string|undefined}
 */
export function revealedProse(current, flag) {
  const secret = flag?.secret;
  const inner = secret == null ? null : secretInner(current, secret);
  if (inner == null) return undefined;
  return blankHTML(inner) ? "" : inner;
}

/**
 * A copy of source data wearing an apparent identity: the masked fields
 * overwritten from `apparent`, and the truth stored at `flagPath` as
 * `{ true, apparent, secret }`. A source already carrying a mask keeps the
 * truth it captured, so a second mask never loses the first's. Never mutates
 * `data`.
 * @param {MaskField[]} fields the mask's field specs
 * @param {MaskSource} data source data, the shape of `document.toObject()`
 * @param {MaskValues | undefined} apparent the apparent values; its `description` is the apparent prose, written into the prose field and not stored
 * @param {object} where
 * @param {string} where.flagPath dotted path of the flag
 * @param {string} [where.prosePath] dotted path of the prose field; none leaves prose unmasked
 * @param {() => string} [where.makeId] the block id's source
 * @returns {MaskSource}
 */
export function dressSource(fields, data, apparent, { flagPath, prosePath, makeId = newSecretId }) {
  const out = structuredClone(data);
  const found = getPath(out, flagPath);
  /** @type {MaskFlag | null} */
  const existing = isRecord(found) ? /** @type {MaskFlag} */ (found) : null;
  const truth = existing?.true ?? truthOf(fields, data);
  const { description, ...stored } = apparent ?? {};
  const text = typeof description === "string" ? description : null;
  for (const [path, value] of Object.entries(wearPatch(fields, out.type, stored, truth))) setPath(out, path, value);
  let secret = existing?.secret ?? null;
  if (prosePath) {
    const prose = getPath(data, prosePath);
    const masked = maskProse(typeof prose === "string" ? prose : "", text, existing, makeId);
    if (masked.prose !== undefined) setPath(out, prosePath, masked.prose);
    secret = masked.secret;
  }
  setPath(out, flagPath, { true: truth, apparent: stored, secret });
  return out;
}
