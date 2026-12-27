// @ts-check
/* global game */
/** What a socket's list offers of the world and the library, and the test of the ones that take a creature. */
import { ANIMAL_TYPE, GROUP_TYPE, TEMPLATE_TYPE } from "./constants.mjs";
import { libraryRows } from "./library.mjs";
import { loadVariantCreatures } from "./template-variants.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";

/** @typedef {import("./document-socket.mjs").Choice} Choice */
/** @typedef {{documentName?: string, type?: string}} Typed */

/** @type {ReadonlySet<string>} */
const CREATURES = new Set([ACTOR_TYPE.character, ACTOR_TYPE.monster, ANIMAL_TYPE, TEMPLATE_TYPE]);

/** Whether an actor's type is one creature's: a person, a monster, an animal or a family's template. */
export const isCreatureType = (/** @type {string | undefined} */ type) => CREATURES.has(type ?? "");

/** Whether a document is a creature. */
export const isCreature = (/** @type {Typed} */ doc) => doc.documentName === "Actor" && isCreatureType(doc.type);

/** Whether a document is a creature or a group of them. */
export const isCreatureOrGroup = (/** @type {Typed} */ doc) => isCreature(doc) || (doc.documentName === "Actor" && doc.type === GROUP_TYPE);

/** @type {(a: Choice, b: Choice) => number} The world's before the library's, each by name. */
const inOrder = (a, b) => Number(Boolean(a.caption)) - Number(Boolean(b.caption)) || a.name.localeCompare(b.name);

/**
 * The documents that fit, for a socket's list: the world's this seat may see, then the library's under their compendium's name.
 * @param {"Actor" | "Item"} documentName
 * @param {import("./library.mjs").RowTest} fits
 * @returns {Promise<Choice[]>}
 */
export async function libraryChoices(documentName, fits) {
  await libraryRows(documentName, fits).pending;
  const world = /** @type {{get: (id: string) => {visible?: boolean} | undefined}} */ (/** @type {unknown} */ (documentName === "Actor" ? game.actors : game.items));
  return libraryRows(documentName, fits)
    .filter(({ pack, id }) => pack !== null || world.get(id)?.visible !== false)
    .map(({ uuid, name = "", img, pack }) => ({ uuid: uuid ?? "", name, img: img ?? "", caption: pack === null ? "" : game.packs.get(pack)?.title ?? "" }))
    .sort(inOrder);
}

/** Every creature, as a socket's list offers them. */
export const creatureChoices = () => libraryChoices("Actor", ({ type }) => isCreatureType(type));

/** @type {(row: import("./template-variants.mjs").VariantCreature) => string} A variant's key in a list; with no dot in it no socket reads it as a document's. */
const variantKey = ({ uuid, variant }) => `variant ${uuid ?? ""} ${variant}`.replaceAll(".", "/");

/** The template's variant a list's key names, or null. */
export const variantAt = async (/** @type {string} */ key) => (await loadVariantCreatures()).find((row) => variantKey(row) === key) ?? null;

/**
 * Every creature, and every variant of the templates among them that no creature already bears the name of.
 * What takes one reads a variant's key with `variantAt`.
 * @param {() => Promise<Choice[]>} [whole] the documents offered beside the variants: the creatures, unless groups go with them
 * @returns {Promise<Choice[]>}
 */
export async function creatureOrVariantChoices(whole = creatureChoices) {
  const creatures = await whole();
  const captions = new Map(creatures.map(({ uuid, caption }) => [uuid, caption ?? ""]));
  const names = new Set(creatures.map(({ name }) => name));
  const variants = (await loadVariantCreatures()).flatMap((row) => {
    const caption = captions.get(row.uuid ?? "");
    return caption === undefined || names.has(row.name) ? [] : [{ uuid: variantKey(row), name: row.name, img: row.img, caption }];
  });
  return [...creatures, ...variants].sort(inOrder);
}

/** Every creature and group, as a socket's list offers them. */
export const creatureOrGroupChoices = () => libraryChoices("Actor", ({ type }) => isCreatureType(type) || type === GROUP_TYPE);
