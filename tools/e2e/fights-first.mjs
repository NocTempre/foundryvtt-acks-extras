// @ts-check
/**
 * The ledger's sweep with its fights taken first and alone. A fight's end lifts
 * its creatures' states, and Foundry floats each one's words over a token that
 * has to be there until they are gone.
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
    await settle();
    const only = options.only ?? ledger.tracked().map((entry) => entry.uuid);
    const fights = ledger.tracked().filter((entry) => entry.kind === "Combat" && only.includes(entry.uuid)).map((entry) => entry.uuid);
    if (fights.length === 0) return ledger.sweepTracked({ only });
    const first = await ledger.sweepTracked({ only: fights });
    await settle();
    const rest = await ledger.sweepTracked({ only: only.filter((uuid) => !fights.includes(uuid)) });
    return { removed: [...first.removed, ...rest.removed], missing: [...first.missing, ...rest.missing], failed: [...first.failed, ...rest.failed] };
  };
}
