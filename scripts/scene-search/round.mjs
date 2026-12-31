/**
 * The Round press for scene search: the one function a screen calls to resolve
 * what the party declared as a round long, `resolveSceneRound`. It is the
 * Dungeon tab's own Round press (`pressPlanRound`): one bookkeeping round on
 * the party's clock, then every round-length entry still due, the scene's
 * hasty checks among them.
 */

/**
 * Spend one round on the party's clock, then resolve the round-length plan
 * entries due. The clock moves first, so the round the checks take is the
 * round just spent.
 * @param {object} formation
 * @param {object|null} [edits] figures changed on the override board, by member
 * @returns {Promise<{results: object[]}>}
 */
export async function resolveSceneRound(formation, edits = null) {
  // Loaded when first pressed: the turn plan is heavy and nothing else needs it here.
  const { pressPlanRound } = await import("../formation/turn-plan.mjs");
  const answer = await pressPlanRound(formation, { edits });
  return { results: answer?.results ?? [] };
}
