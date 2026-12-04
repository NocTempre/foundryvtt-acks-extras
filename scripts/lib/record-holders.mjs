/* global game */
/**
 * Which actors hold a record the caller is looking for, found without building
 * what does not hold one.
 *
 * An unlinked token's actor is synthetic: core builds it from the token's delta
 * the first time `token.actor` is read, and that build is the cost this walk
 * avoids. The delta's own effects are read from source instead
 * (`token._source.delta` while the token's delta is still lazy,
 * `token.delta._source` once it is built), and `token.actor` is read only for a
 * token whose delta holds a wanted effect. A delta stores an effect it deletes
 * from its base actor as a tombstone, `{_id, _tombstone: true}`, and stores one
 * it overrides as a whole record under the base effect's `_id`; either way the
 * base effect with that id is no longer the token's.
 */
import { MODULE_ID } from "./constants.mjs";

/**
 * Every effect on `actors` that carries a flag of this module, once each: an
 * actor behind two combatants, or listed twice, yields each record once.
 *
 * @param {Iterable<object>} actors  the holders to read; an absent entry is skipped
 * @param {string} flag  the key under this module's flag scope that marks a record
 * @returns {Generator<{actor: object, effect: object, raw: *}>} `raw` is the flag's stored value
 */
export function* flaggedEffects(actors, flag) {
  const done = new Set();
  for (const actor of actors ?? []) {
    for (const effect of listOf(actor?.effects)) {
      const raw = effect?.flags?.[MODULE_ID]?.[flag];
      const key = effect?.uuid ?? effect;
      if (raw === undefined || done.has(key)) continue;
      done.add(key);
      yield { actor, effect, raw };
    }
  }
}

/** Every actor a world-wide walk visits: the world's own, then each unlinked token's synthetic actor. */
export function worldActors() {
  const out = [...(game.actors ?? [])];
  for (const scene of game.scenes ?? []) {
    for (const token of scene.tokens ?? []) {
      if (!token.actorLink && token.actor) out.push(token.actor);
    }
  }
  return out;
}

/** The effect data of one embedded collection, or an empty list where it is absent. */
const listOf = (effects) => (effects ? [...effects] : []);

/** An effect's id, whether it is a document or its source data. */
const idOf = (effect) => effect?.id ?? effect?._id;

/**
 * The effects an unlinked token's delta holds in its own right, as source data:
 * a lazy delta is read from the token's source and builds nothing.
 */
function deltaEffects(token) {
  const source = token.isLazyDelta ? token._source?.delta : token.delta?._source;
  return listOf(source?.effects);
}

/** A base actor from `actors`, a collection with `get` or a plain list. */
const baseOf = (actors, id) => (id ? (actors.get ? actors.get(id) : [...actors].find((actor) => actor?.id === id)) ?? null : null);

/**
 * The actors that hold an effect the caller wants: where a record may live,
 * found without building a synthetic actor for a token that holds none.
 *
 * The answer is every world actor holding a wanted effect, then, for each
 * unlinked token of each scene, the token's actor where the token's own delta
 * holds one (tombstones never count). With `inherited` it also answers a token
 * whose base actor holds a wanted effect that the token's delta neither deletes
 * nor overrides. A token whose actor reads null is skipped, and an actor
 * reached twice is answered once.
 *
 * @param {(effect: object) => boolean} wants  true for an effect the caller acts on; reads an ActiveEffect document and a plain source object alike (`flags["acks-extras"]...`)
 * @param {object} [options]
 * @param {boolean} [options.inherited=false]  also answer a token whose base actor holds a wanted effect
 * @param {Iterable<object>} [options.actors]  the world's actors; `game.actors` by default
 * @param {Iterable<object>} [options.scenes]  the scenes whose tokens are walked; `game.scenes` by default
 * @returns {object[]} the holders, each once
 */
export function actorsHolding(wants, { inherited = false, actors, scenes } = {}) {
  const world = actors ?? game.actors ?? [];
  const found = new Set();
  for (const actor of world) {
    if (listOf(actor?.effects).some(wants)) found.add(actor);
  }
  for (const scene of scenes ?? game.scenes ?? []) {
    for (const token of scene?.tokens ?? []) {
      if (token.actorLink) continue;
      const own = deltaEffects(token);
      let holds = own.some((effect) => !effect._tombstone && wants(effect));
      if (!holds && inherited) {
        const shadowed = new Set(own.map(idOf));
        holds = listOf(baseOf(world, token.actorId)?.effects).some((effect) => !shadowed.has(idOf(effect)) && wants(effect));
      }
      if (!holds) continue;
      const actor = token.actor;
      if (actor) found.add(actor);
    }
  }
  return [...found];
}
