// @ts-check
/**
 * Named-contract service registry (contracts: docs/lib/API.md). Providers register an
 * implementation under a CONTRACT NAME at `init`; consumers look the name up
 * from hooks onward. Contract names and shapes are defined in docs/lib/API.md —
 * never by module ids — so no family module ever probes another's existence.
 * Pure module: no Foundry imports.
 */

/** @typedef {Record<string, unknown>} ServiceImpl  What a provider registers: the members its contract names. */

/** @type {Map<string, ServiceImpl>} */
const _services = new Map();

/**
 * Provide an implementation of a named contract (last registration wins).
 * @param {string} name
 * @param {ServiceImpl} impl
 */
export function register(name, impl) {
  if (typeof name !== "string" || !name) throw new Error("services.register: contract name required");
  _services.set(name, impl);
}

/**
 * @param {string} name
 * @returns {ServiceImpl|null} the registered implementation, or null
 */
export function get(name) {
  return _services.get(name) ?? null;
}

/** Registered contract names (diagnostics). */
export function names() {
  return [..._services.keys()].sort();
}

/** Remove all registrations (tests). */
export function resetServices() {
  _services.clear();
}
