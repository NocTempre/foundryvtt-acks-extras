// @ts-check
/**
 * An actor's system data as it is stored, before effects.
 */

/**
 * The system data an EDITABLE field renders: the stored source, never the
 * prepared value. An active effect adds to the prepared value in memory, and
 * an input showing that value submits it back as the base on the next save —
 * once per save, compounding. A read-only figure shows the prepared value.
 */
export const storedSystem = (/** @type {*} */ actor) => actor?._source?.system ?? actor?.system ?? {};
