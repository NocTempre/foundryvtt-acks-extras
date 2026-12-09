/**
 * Which reader produced an imported ability's `effects`, and which of an
 * entry's effect specs read nothing.
 *
 * A register extraction (`fields.effects.specs`) replaces the vocabulary scan
 * outright, so an entry's origin is "recipe" exactly when it carries a spec
 * that extracts. A declaration is a spec that reads nothing: a reader row
 * (`reads.<feature>.<what>`, `docs/lib/API.md`) names a surface that acts on
 * the ability and extracts nothing from a page. An entry whose specs are all
 * declarations keeps its scan, and its declarations follow the scanned rows
 * (`transforms/ability-effects.mjs`).
 */

/** The keys a declaration carries and no others. */
const DECLARATION_KEYS = Object.freeze(["type", "key", "note"]);

/** Whether one effect spec is a declaration: a `capability` whose key opens `reads.` and which carries only `type`, `key` and `note`. */
export const isDeclaration = (spec) =>
  spec?.type === "capability"
  && typeof spec.key === "string"
  && spec.key.startsWith("reads.")
  && Object.keys(spec).every((k) => DECLARATION_KEYS.includes(k));

/** The declarations among an entry's effect specs, copied, in the order the entry lists them. */
export const declarationsOf = (entry) => (entry?.fields?.effects?.specs ?? []).filter(isDeclaration).map((spec) => ({ ...spec }));

/** Whether an entry has effect specs and every one is a declaration: its scan is kept and its declarations follow the scanned rows. */
export const declaresOnly = (entry) => {
  const specs = entry?.fields?.effects?.specs ?? [];
  return specs.length > 0 && specs.every(isDeclaration);
};

/** "recipe" when a cookbook entry ships a register extraction for its effects, else "scan". */
export const effectsOriginOf = (entry) => ((entry?.fields?.effects?.specs ?? []).some((spec) => !isDeclaration(spec)) ? "recipe" : "scan");
