// @ts-check
/**
 * The uniform random source every game-chance draw of the module defaults to.
 * Foundry's own `CONFIG.Dice.randomUniform` is read at each call, so a world's
 * dice configuration, or a module that replaces that source, reaches the
 * draw; where Foundry is absent (Node tooling, tests) `Math.random` answers.
 * Id generation is no game draw and stays on `Math.random`.
 */

/**
 * One number in [0, 1) from Foundry's dice source, or from `Math.random` when
 * `CONFIG.Dice.randomUniform` is not a function.
 * @returns {number}
 */
export function uniform() {
  const dice = typeof CONFIG === "undefined" ? undefined : CONFIG.Dice;
  return typeof dice?.randomUniform === "function" ? dice.randomUniform() : Math.random();
}
