// @ts-check
/* global canvas, game */
/**
 * The seat's targets narrowed to one token around an attack throw: the system
 * aims a throw at the tokens the user targets, so whoever throws at one of
 * several takes the targets for the throw and puts them back.
 */
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{id: string, parent?: {id?: string | null} | null}} AimedToken */

/** @typedef {{viewed: (token: AimedToken) => boolean, current: () => string[], set: (ids: string[]) => void}} Targeting */

/**
 * The token layer and the user's targets, as the live world gives them.
 * @returns {Targeting}
 */
const liveTargeting = () => ({
  viewed: (token) => Boolean(token.id && canvas.scene && token.parent?.id === canvas.scene.id && canvas.tokens.get(token.id)),
  current: () => Array.from(game.user.targets, (each) => each.id).filter((id) => id !== null),
  set: (ids) => {
    canvas.tokens.setTargets(ids, { mode: "replace" });
  },
});

/**
 * Run a throw with the seat's targets narrowed to one token, and restore them.
 * A token that is not on the viewed scene is not thrown at: `{ok: false,
 * reason: "offScene"}` and `run` is never called.
 * @template T
 * @param {AimedToken} token  the token document the throw is for
 * @param {() => Promise<T>} run
 * @param {Targeting} [env]
 * @returns {Promise<{ok: true, value: T} | {ok: false, reason: string}>}
 */
export async function withOnlyTarget(token, run, env = liveTargeting()) {
  if (!env.viewed(token)) return { ok: false, reason: "offScene" };
  const prior = env.current();
  env.set([token.id]);
  try {
    return { ok: true, value: await run() };
  } finally {
    try {
      env.set(prior);
    } catch (error) {
      console.error(`${MODULE_ID} | the seat's targets were not restored`, error);
    }
  }
}
