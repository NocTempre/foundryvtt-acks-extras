// @ts-check
/**
 * Whether a window part's own wait failed to load, from the `rulesUnloaded` list
 * a render puts on its context: a part then says so where its content would be
 * (`rulesNotImported`) and builds nothing from the missing tables.
 */

/**
 * @param {readonly unknown[] | undefined} waits what the part waits on (`_ruleParts()[partId]`)
 * @param {{rulesUnloaded?: {set: unknown}[]}} context the shared context of the render
 * @returns {boolean}
 */
export function partFailed(waits, context) {
  return (context.rulesUnloaded ?? []).some((entry) => waits?.includes(entry.set) ?? false);
}
