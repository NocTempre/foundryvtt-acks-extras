// @ts-check
/**
 * The ledger's sweep with its fights taken first and alone, and a wait before
 * each map and after each Region goes. A fight's end lifts its creatures' states, and a gear's going
 * can lift what it gave; Foundry floats each one's words over a token that has
 * to be there, on its map, until they are gone.
 */

/** @typedef {{ uuid: string, kind: string }} Entry */
/** @typedef {{ removed: Entry[], missing: Entry[], failed: Entry[] }} Swept */
/** @typedef {{ tracked: () => Entry[], sweepTracked: (options: { only: string[] }) => Promise<Swept> }} Ledger */

/**
 * @param {unknown} made the run's fixture ledger
 * @param {() => Promise<unknown>} settle waits until no seat writes, moves or floats anything
 * @returns {(options?: { only?: string[] | null }) => Promise<Swept>} the ledger's `sweepTracked`
 */
export function fightsFirst(made, settle) {
  const ledger = /** @type {Ledger} */ (made);
  return async (options = {}) => {
    const only = options.only ?? ledger.tracked().map((entry) => entry.uuid);
    const others = ledger.tracked().filter((entry) => entry.kind !== "Combat" && only.includes(entry.uuid));
    // The fights, with any uuid the ledger does not hold, which it refuses; then the rest newest first, as the ledger takes them, begun anew at each map and after each Region.
    /** @type {string[][]} */
    const steps = [only.filter((uuid) => others.every((entry) => entry.uuid !== uuid)), []];
    for (const { uuid, kind } of others.toReversed()) {
      if (kind === "Scene") steps.push([]);
      steps.at(-1)?.push(uuid);
      // Foundry tells the tokens that stood in a Region it is gone, in a write nobody can wait for: no token goes on its heels.
      if (kind === "Region") steps.push([]);
    }
    /** @type {Swept} */
    const all = { removed: [], missing: [], failed: [] };
    for (const step of steps.filter((uuids) => uuids.length > 0)) {
      await settle();
      const swept = await ledger.sweepTracked({ only: step });
      for (const key of /** @type {const} */ (["removed", "missing", "failed"])) all[key].push(...swept[key]);
    }
    return all;
  };
}
