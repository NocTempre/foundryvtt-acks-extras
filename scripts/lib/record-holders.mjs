// @ts-check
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
 * An effect as a document or as its source data.
 * @typedef {object} EffectLike
 * @property {string} [uuid]
 * @property {{"acks-extras"?: Record<string, unknown>}} [flags]
 * @property {string | null} [id]
 * @property {string | null} [_id]
 * @property {boolean} [_tombstone]
 */

/**
 * @typedef {object} EffectHolder
 * @property {Iterable<EffectLike> | null} [effects]
 */

/**
 * @typedef {object} TokenLike
 * @property {boolean} [actorLink]
 * @property {string | null} [actorId]
 * @property {Actor.Implementation | null} [actor]
 * @property {boolean} [isLazyDelta]
 * @property {{delta?: {effects?: Iterable<EffectLike> | null} | null}} [_source]
 * @property {{_source?: {effects?: Iterable<EffectLike> | null}} | null} [delta]
 */

/**
 * @typedef {object} SceneLike
 * @property {Iterable<TokenLike> | null} [tokens]
 */

/**
 * The world's actors, or undefined before setup creates them, which the platform's types do not allow for.
 * @returns {(Iterable<Actor.Implementation> & {get: (id: string) => Actor.Implementation | undefined}) | undefined}
 */
function gameActors() {
  return game.actors;
}

/**
 * The world's scenes, or undefined before setup creates them, which the platform's types do not allow for.
 * @returns {Iterable<SceneLike> | undefined}
 */
function gameScenes() {
  return game.scenes;
}

/**
 * The effect data of one embedded collection, or an empty list where it is absent.
 * @param {Iterable<EffectLike> | null | undefined} effects
 * @returns {EffectLike[]}
 */
const listOf = (effects) => (effects ? [...effects] : []);

/**
 * Every effect on `actors` that carries a flag of this module, once each: an
 * actor behind two combatants, or listed twice, yields each record once.
 *
 * @template {EffectHolder} H
 * @param {Iterable<H | null | undefined>} actors  the holders to read; an absent entry is skipped
 * @param {string} flag  the key under this module's flag scope that marks a record
 * @yields {{actor: H, effect: EffectLike, raw: unknown}} `raw` is the flag's stored value
 * @returns {Generator<{actor: H, effect: EffectLike, raw: unknown}>}
 */
export function* flaggedEffects(actors, flag) {
  /** @type {Set<unknown>} */
  const done = new Set();
  for (const actor of actors) {
    if (!actor) continue;
    for (const effect of listOf(actor.effects)) {
      const raw = storedFlag(effect, flag);
      const key = effect.uuid ?? effect;
      if (raw === undefined || done.has(key)) continue;
      done.add(key);
      yield { actor, effect, raw };
    }
  }
}

/**
 * The value an effect stores under one key of this module's flag scope.
 * @param {EffectLike} effect
 * @param {string} flag
 * @returns {unknown}
 */
function storedFlag(effect, flag) {
  return effect.flags?.[MODULE_ID]?.[flag];
}

/**
 * Every actor a world-wide walk visits: the world's own, then each unlinked token's synthetic actor.
 * @returns {Actor.Implementation[]}
 */
export function worldActors() {
  const out = [...(gameActors() ?? [])];
  for (const scene of gameScenes() ?? []) {
    for (const token of scene.tokens ?? []) {
      if (!token.actorLink && token.actor) out.push(token.actor);
    }
  }
  return out;
}

/**
 * An effect's id, whether it is a document or its source data.
 * @param {EffectLike} effect
 * @returns {string | null | undefined}
 */
const idOf = (effect) => effect.id ?? effect._id;

/**
 * The effects an unlinked token's delta holds in its own right, as source data:
 * a lazy delta is read from the token's source and builds nothing.
 * @param {TokenLike} token
 * @returns {EffectLike[]}
 */
function deltaEffects(token) {
  const source = token.isLazyDelta ? token._source?.delta : token.delta?._source;
  return listOf(source?.effects);
}

/**
 * A base actor from `actors`, a collection with `get` or a plain list.
 * @param {Iterable<Actor.Implementation | null | undefined> & {get?: (id: string) => Actor.Implementation | undefined}} actors
 * @param {string | null | undefined} id
 * @returns {Actor.Implementation | null}
 */
const baseOf = (actors, id) => {
  if (!id) return null;
  if (actors.get) return actors.get(id) ?? null;
  return [...actors].find((actor) => actor?.id === id) ?? null;
};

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
 * @param {(effect: EffectLike) => boolean} wants  true for an effect the caller acts on; reads an ActiveEffect document and a plain source object alike (`flags["acks-extras"]...`)
 * @param {object} [options]
 * @param {boolean} [options.inherited]  also answer a token whose base actor holds a wanted effect; default false
 * @param {Iterable<Actor.Implementation | null | undefined> & {get?: (id: string) => Actor.Implementation | undefined}} [options.actors]  the world's actors; `game.actors` by default
 * @param {Iterable<SceneLike | null | undefined>} [options.scenes]  the scenes whose tokens are walked; `game.scenes` by default
 * @returns {Actor.Implementation[]} the holders, each once
 */
export function actorsHolding(wants, { inherited = false, actors, scenes } = {}) {
  const world = actors ?? gameActors() ?? [];
  /** @type {Set<Actor.Implementation>} */
  const found = new Set();
  for (const actor of world) {
    if (actor && listOf(actor.effects).some(wants)) found.add(actor);
  }
  for (const scene of scenes ?? gameScenes() ?? []) {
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
