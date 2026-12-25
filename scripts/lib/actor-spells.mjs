// @ts-check
/**
 * The spell an actor holds under an id. A plain id is one of its items; any
 * other is asked of the reader a feature registers, which is how a magic item's
 * power stands as a spell where a summoning names the spell it was cast from.
 */

/** @typedef {(actor: ActorLike, id: string) => object | null} SpellReader */

/** @typedef {{items?: {get?: ((id: string) => object | null | undefined) | undefined} | null | undefined}} ActorLike */

/** @type {SpellReader | null} */
let reader = null;

/**
 * Register what reads an id that names no item; null clears it.
 * @param {SpellReader | null} fn
 */
export function registerSpellReader(fn) {
  reader = fn;
}

/**
 * The spell an actor holds under `id`, or null.
 * @param {unknown} actor
 * @param {unknown} id
 * @returns {{name?: string, type?: string} | null}
 */
export function actorSpell(actor, id) {
  if (!actor || typeof id !== "string" || !id) return null;
  const holder = /** @type {ActorLike} */ (actor);
  return holder.items?.get?.(id) ?? reader?.(holder, id) ?? null;
}
