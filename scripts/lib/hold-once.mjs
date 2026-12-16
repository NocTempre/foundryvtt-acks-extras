// @ts-check
/**
 * The one-press claim: a press that finds its key already held is refused, not
 * queued. The check, the claim and the release (on a return, a refusal or a
 * throw) are one call, so a writer cannot leave a key held. Foundry-free;
 * module-internal. `lanes.mjs` queues a second press behind the first; this
 * answers it with a refusal.
 */

/**
 * Run `run` as the one holder of `key` in `held`. While it runs, a second call
 * with the same key answers `refusal` and does not run. The key is claimed
 * before `run`'s first await and released when `run` returns or throws, so two
 * presses in one tick take one write.
 * @param {Set<string>} held  the keys whose work is under way, one set per kind of press
 * @param {string} key
 * @param {unknown} refusal  what a refused press answers (undefined for a press that answers nothing)
 * @param {() => unknown} run
 * @returns {Promise<unknown>} `run`'s answer, or `refusal`
 */
export async function holdOnce(held, key, refusal, run) {
  if (held.has(key)) return refusal;
  held.add(key);
  try {
    return await run();
  } finally {
    held.delete(key);
  }
}
