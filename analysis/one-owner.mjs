// @ts-check
/**
 * ESLint's rule for one owner to each wrapped core method. A wrap names its
 * target once, as a quoted path (`….prototype.name`) or as the method given to
 * one of `scripts/lib/status-effects.mjs`'s two helpers, and a second file that
 * names it is refused. It holds across files, so it is run over all of
 * `scripts/` in one process, as `eslint.tree.config.mjs` is. A path built any
 * other way is not seen.
 */

/** @typedef {import("estree").Node} Node */

const TARGET = /^[\w.]+\.prototype\.\w+$/u;
/** Each helper, with the place its method name stands at and the class it wraps where the call does not say. */
const HELPERS = new Map([["wrapActorMethod", 0], ["wrapDocumentMethod", 1]]);

/** @type {Map<string, string>} the file that names each target first */
const owners = new Map();

/**
 * A quoted argument's text, or undefined for any other.
 *
 * @param {Node | undefined} node
 */
const quoted = (node) => (node?.type === "Literal" && typeof node.value === "string" ? node.value : undefined);

/** @type {import("eslint").Rule.RuleModule} */
export const oneOwner = {
  meta: { type: "problem", schema: [] },
  create: (context) => {
    /**
     * Hold a target to the file that named it first.
     *
     * @param {Node} node
     * @param {string} target
     */
    const claim = (node, target) => {
      const owner = owners.get(target) ?? context.filename;
      owners.set(target, owner);
      if (owner !== context.filename) context.report({ node, message: `${target} is wrapped in ${owner.replaceAll("\\", "/").replace(/^.*\/(?=scripts\/)/u, "")} already. One file owns a wrapped core method, and the others call it` });
    };
    return {
      Literal: (node) => {
        const target = quoted(node);
        if (target !== undefined && TARGET.test(target)) claim(node, target);
      },
      CallExpression: (node) => {
        const at = node.callee.type === "Identifier" ? HELPERS.get(node.callee.name) : undefined;
        const [first, second] = node.arguments;
        const method = quoted(at === 0 ? first : second);
        if (at !== undefined && method !== undefined) claim(node, `CONFIG.${at === 0 ? "Actor" : quoted(first) ?? "Actor"}.documentClass.prototype.${method}`);
      },
    };
  },
};
