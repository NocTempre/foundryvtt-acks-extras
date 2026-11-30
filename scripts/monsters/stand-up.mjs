/* global fromUuid */
/**
 * What the Group generator stands a creature up as. A creature the generator is handed (the
 * encounter card's, a monster dropped on the window) is one of three things, found in this order:
 * a member of an imported family template (the window opens on the family and that variant), the
 * one creature of its own leader template (`cookbook.leadersOf`, the same pick), or a lone monster
 * with neither, which the window makes a group of by `makeEncounter` and a Roll of its line.
 * A template's `variant` option is stamped with the cookbook id of the creature it was read from,
 * and that stamp is the whole link; a creature with no stamp is a lone monster.
 */
import { TEMPLATE_TYPE } from "../lib/constants.mjs";
import { cookbookId, libraryDocsWhere } from "../lib/library.mjs";
import { MODULE_ID } from "./constants.mjs";

/** The `variant` axis's options of a template, whole or as stored. */
const variantOptions = (template) => (template?.system?.toObject?.().axes ?? template?.system?.axes ?? []).find((a) => a.key === "variant")?.options ?? [];

/**
 * The template whose variant option stands for the creature with this cookbook id, and that
 * option's key. A family wins over a leader template of the same creature, and of several
 * families the first listed wins.
 * @param {string} cid the creature's cookbook id
 * @param {object[]} templates template actors, loaded whole
 * @returns {{kind: "family"|"leaders", template: object, variant: string}|null}
 */
export function standUpFrom(cid, templates) {
  if (!cid) return null;
  let leaders = null;
  for (const template of templates ?? []) {
    const option = variantOptions(template).find((o) => o.flags?.[MODULE_ID]?.cookbook?.id === cid);
    if (!option) continue;
    if (!template.flags?.[MODULE_ID]?.cookbook?.leadersOf) return { kind: "family", template, variant: option.key };
    leaders ??= { kind: "leaders", template, variant: option.key };
  }
  return leaders;
}

/**
 * Whether an actor is one the generator may be handed: a template, or a creature. A group, a
 * character, a place and the rest are not.
 * @param {object} doc
 * @param {string[]} creatureTypes the actor types that are creatures
 */
export const standsUp = (doc, creatureTypes) => !!doc && (doc.type === TEMPLATE_TYPE || creatureTypes.includes(doc.type));

/**
 * Resolve a creature (an actor, or an index row with a `uuid`) to what the window opens on. A
 * template is returned as it is. An unlinked token's actor gives its world actor.
 * @param {object} creature
 * @param {object} [deps] `templates()` answers every template, loaded whole; `load(uuid)` loads a document
 * @returns {Promise<{kind: "family"|"leaders"|"lone", template?: object, variant?: string, monster?: object}|null>} null where the creature cannot be loaded
 */
export async function resolveStandUp(creature, { templates = () => libraryDocsWhere("Actor", (r) => r.type === TEMPLATE_TYPE), load = (uuid) => fromUuid(uuid) } = {}) {
  const doc = creature?.documentName === "Actor" ? creature : await Promise.resolve(load(creature?.uuid ?? "")).catch(() => null);
  if (!doc) return null;
  if (doc.type === TEMPLATE_TYPE) return { kind: "family", template: doc, variant: "" };
  const base = doc.isToken ? (doc.token?.baseActor ?? doc) : doc;
  const cid = cookbookId(base);
  const found = cid ? standUpFrom(cid, await templates()) : null;
  return found ?? { kind: "lone", monster: base };
}
