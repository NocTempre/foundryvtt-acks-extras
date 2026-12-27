// @ts-check
/**
 * The creatures a family template holds as its variants, each read as a creature: a page or an import
 * may name one that has no actor of its own. Its `uuid` is the template's and `variant` says which.
 */
import { MODULE_ID, TEMPLATE_TYPE } from "./constants.mjs";
import { libraryDocsWhere, libraryHeld } from "./library.mjs";
import { generateFromTemplate } from "./template-generate.mjs";
import { axesOf, variantAxisOf } from "./template-logic.mjs";
import { creatureKeys, nameKeys, qualifierKeys } from "./vocab.mjs";

/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */
/** @typedef {import("./template-logic.mjs").TemplateDoc} TemplateDoc */
/** @typedef {{cookbook?: {id?: string, leadersOf?: unknown}, extras?: unknown}} ModuleFlags */

/**
 * @typedef {object} VariantCreature
 * @property {string | null | undefined} uuid the template's
 * @property {string} variant the option's key
 * @property {string} label the variant's own word
 * @property {string} name its name in the family
 * @property {string} type
 * @property {string} img
 * @property {string} stamp its importer id, "" for one made by hand
 * @property {Record<string, unknown>} system what the option states of its stat block
 * @property {Record<string, ModuleFlags>} flags
 * @property {(scope: string, key: string) => unknown} getFlag
 */

/** @param {{type?: string | undefined}} row */
const isTemplate = (row) => row.type === TEMPLATE_TYPE;

/**
 * The first of some words that is not blank.
 * @param {(string | null | undefined)[]} words
 */
const wordsOf = (...words) => words.find(Boolean) ?? "";

/**
 * Every variant of one template; none for a template of one creature's leaders, whose creature is an actor.
 * @param {LibraryDoc} template
 * @returns {VariantCreature[]}
 */
function variantsOf(template) {
  const own = /** @type {ModuleFlags | undefined} */ (template.flags?.[MODULE_ID]);
  if (!isTemplate(template) || own?.cookbook?.leadersOf) return [];
  const doc = /** @type {TemplateDoc & {system?: {output?: {actorType?: string}}}} */ (/** @type {unknown} */ (template));
  return (variantAxisOf(doc)?.options ?? []).map((option) => {
    const label = wordsOf(option.label, option.key);
    const flags = /** @type {Record<string, ModuleFlags>} */ (option.flags ?? {});
    return {
      uuid: template.uuid,
      variant: option.key,
      label,
      name: wordsOf(option.nameLabel, `${template.name ?? ""}, ${label}`),
      type: wordsOf(doc.system?.output?.actorType, "monster"),
      img: wordsOf(option.art, template.img),
      stamp: flags[MODULE_ID]?.cookbook?.id ?? "",
      system: /** @type {Record<string, unknown>} */ (option.merge ?? {}),
      flags,
      getFlag: (scope, key) => /** @type {Record<string, unknown> | undefined} */ (flags[scope])?.[key],
    };
  });
}

/**
 * One row to a name, the first read: a world's copy of a template stands before the shelf's.
 * @param {LibraryDoc[]} templates
 * @returns {VariantCreature[]}
 */
const named = (templates) => [...new Map(templates.flatMap(variantsOf).toReversed().map((row) => [row.name, row])).values()].toReversed();

/** Every variant of the templates now in memory; whole once `loadVariantCreatures` has settled. */
export const variantCreatures = () => named(libraryHeld("Actor", isTemplate));

/** Every variant of every template, the shelves' templates loaded first. */
export const loadVariantCreatures = async () => named(await libraryDocsWhere("Actor", isTemplate));

/**
 * The held variants by printed name. `named` answers the variant bearing a name; `loose` one bearing its singular,
 * else the only one whose own word it is, and null where a creature of `others` bears that singular.
 */
export function variantNames() {
  const rows = variantCreatures();
  /**
   * @param {(name: string) => Set<string>} keysOf
   * @param {Set<string>} wanted
   */
  const meeting = (keysOf, wanted) => rows.filter((row) => !keysOf(row.name).isDisjointFrom(wanted));
  return {
    named: (/** @type {string} */ name) => meeting(nameKeys, nameKeys(name))[0] ?? null,
    loose: (/** @type {string} */ name, /** @type {import("./vocab.mjs").CreatureNamePool | null} */ others = null) => {
      const wanted = creatureKeys(name);
      if (others?.list.some((_, i) => !others.keys(i).isDisjointFrom(wanted))) return null;
      const own = meeting(qualifierKeys, wanted);
      return meeting(nameKeys, wanted)[0] ?? (own.length === 1 ? own[0] ?? null : null);
    },
  };
}

/**
 * The variant an importer id names, or null.
 * @param {string} id
 * @returns {Promise<VariantCreature | null>}
 */
export const variantByStamp = async (id) => (id ? (await loadVariantCreatures()).find((row) => row.stamp === id) ?? null : null);

/**
 * The key of a template's variant that carries an importer id, "" where none does.
 * @param {unknown} template
 * @param {string} id
 * @returns {string}
 */
export const variantKeyOf = (template, id) => (id ? variantsOf(/** @type {LibraryDoc} */ (template)).find((row) => row.stamp === id)?.variant ?? "" : "");

/**
 * Make a variant a world actor. Every other axis takes its default or stays unchosen.
 * @param {{uuid?: string | null | undefined, variant: string}} row
 * @param {import("./template-generate.mjs").WriteCreature} [write] where the creature goes instead
 * @returns {Promise<Actor.Stored | null>}
 */
export async function makeVariant({ uuid, variant }, write) {
  const template = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {never} */ (uuid)) : null));
  if (!template) return null;
  const others = axesOf(/** @type {TemplateDoc} */ (/** @type {unknown} */ (template))).map((axis) => axis.key).filter((key) => key !== "variant");
  return generateFromTemplate(template, { pins: { variant }, noRoll: others, write });
}
