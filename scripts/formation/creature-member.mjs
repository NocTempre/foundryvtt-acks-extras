// @ts-check
/* global fromUuid */
/** A creature under the name a page or a hand gives it: a family imported as one template answers as the member named. */
import { TEMPLATE_TYPE } from "../lib/constants.mjs";
import { resolveActor, variantAxisOf } from "../lib/template-logic.mjs";
import { loadVariantCreatures } from "../lib/template-variants.mjs";
import { wholeDoc } from "../lib/util.mjs";
import { creatureWords, qualifierKeys, slug } from "../lib/vocab.mjs";
import { creatureResolver, standInOf } from "./creature-link.mjs";

/** @typedef {{name?: string | null, type?: string, uuid?: string | null, system?: {toObject?: () => object}, flags?: object, getFlag?: (scope: string, key: string) => unknown}} Held A document as these reads take it. */

/**
 * The creature a printed name means where its document is a family's template: the member's own figures, under the
 * printed name. A creature of its own is answered as it is, and a family that holds no such member with no figures.
 * @param {string} name
 * @param {Held | null} doc
 * @returns {Held | null}
 */
function memberNamed(name, doc) {
  if (doc?.type !== TEMPLATE_TYPE) return doc;
  const options = variantAxisOf(doc)?.options ?? [];
  const wanted = qualifierKeys(name);
  const words = creatureWords(name.includes(",") ? name.slice(name.indexOf(",") + 1) : name);
  const holds = options.filter(({ label = "" }) => {
    const has = new Set(creatureWords(label));
    return words.length > 0 && words.every((word) => has.has(word));
  });
  const option = options.find(({ nameLabel }) => nameLabel === name) ?? options.find(({ label = "" }) => wanted.has(slug(label))) ?? (holds.length === 1 ? holds[0] : null);
  const { system, flags } = option ? resolveActor(/** @type {never} */ (doc.system?.toObject?.() ?? doc.system), { variant: option.key }) : { system: {}, flags: {} };
  return { name, uuid: doc.uuid ?? "", type: "monster", system, flags, getFlag: (scope, key) => /** @type {Record<string, Record<string, unknown> | undefined>} */ (flags)[scope]?.[key] };
}

/**
 * The creature a kept uuid is under the name a page or a hand gave it (`memberNamed`), read from its shelf where it is not held yet.
 * @param {string} name
 * @param {string | null} [uuid]
 * @returns {Promise<Actor.Stored | null>}
 */
export async function creatureOf(name, uuid) {
  if (!uuid) return null;
  const held = /** @type {Held | null} */ (/** @type {unknown} */ (wholeDoc(uuid) ?? (await fromUuid(/** @type {never} */ (uuid)))));
  return /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (memberNamed(name, held)));
}

/**
 * The creature a printed name stands for (`creatureOf`), found in the world, the library and the templates' variants.
 * @param {string} name
 * @param {string | null} [table] the page's monster table it was drawn from
 * @returns {Promise<Actor.Stored | null>}
 */
export async function creatureNamed(name, table = null) {
  if (!name) return null;
  await loadVariantCreatures();
  const resolve = /** @type {(name: string) => {uuid?: string, name: string, variant?: string} | null} */ (creatureResolver({ standIn: (label) => standInOf(label, table) }));
  const found = resolve(name);
  return creatureOf(found?.variant ? found.name : name, found?.uuid);
}
