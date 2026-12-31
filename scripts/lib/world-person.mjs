// @ts-check
/* global Actor, game */
/**
 * The world's own copy of a person a compendium holds: found by the source core
 * records on it, or imported through core's own import.
 */

/** @typedef {{uuid: string, pack: string | null}} Person */

/**
 * The world actor a person stands on: the actor itself, or the copy imported from its library document.
 * @param {unknown} actor
 * @returns {Actor.Stored | null}
 */
export function worldPersonOf(actor) {
  const person = /** @type {Person | null | undefined} */ (actor);
  if (!person?.pack) return /** @type {Actor.Stored | null} */ (person);
  return /** @type {Actor.Stored[]} */ ([.../** @type {Iterable<never>} */ (game.actors)]).find((a) => a._stats.compendiumSource === person.uuid) ?? null;
}

/**
 * The world actor of a person, imported from its library document where the world has none.
 * @param {unknown} place whose folder the new actor goes in, null for none
 * @param {unknown} actor
 * @returns {Promise<Actor.Stored | null>}
 */
export async function importPerson(place, actor) {
  const held = worldPersonOf(actor);
  if (held) return held;
  const data = game.actors.fromCompendium(/** @type {never} */ (actor));
  data.folder = /** @type {{folder?: {id: string} | null} | null} */ (place)?.folder?.id ?? null;
  return (await Actor.implementation.create(data)) ?? null;
}
