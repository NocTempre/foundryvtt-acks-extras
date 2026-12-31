// @ts-check
/**
 * The hooks an influence roll fires.
 */

/** camelCased module id — the namespace custom hooks fire under (TOOLCHAIN §5b). */
const NAMESPACE = "acksExtras";

/** Custom hooks fired by this feature. */
export const HOOKS = Object.freeze({
  // Fired before the roller opens: listeners push {label, value} entries onto
  // the shared `modifiers` array to inject a flat external contribution (a
  // district's reaction figure, a settlement's slander penalty). Sourced from
  // where the party stands, never from the target — see module.mjs.
  INFLUENCE_MODIFIERS: `${NAMESPACE}.influenceModifiers`,
});
