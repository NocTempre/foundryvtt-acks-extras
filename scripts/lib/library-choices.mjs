// @ts-check
/* global game */
/** What a socket's list offers of the world and the library, and the test of the ones that take a creature. */
import { ANIMAL_TYPE, GROUP_TYPE, TEMPLATE_TYPE } from "./constants.mjs";
import { libraryRows } from "./library.mjs";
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
    .sort((a, b) => Number(a.caption !== "") - Number(b.caption !== "") || a.name.localeCompare(b.name));
}

/** Every creature, as a socket's list offers them. */
export const creatureChoices = () => libraryChoices("Actor", ({ type }) => isCreatureType(type));

/** Every creature and group, as a socket's list offers them. */
export const creatureOrGroupChoices = () => libraryChoices("Actor", ({ type }) => isCreatureType(type) || type === GROUP_TYPE);
