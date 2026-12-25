// @ts-check
/**
 * ESLint's rule for the words of a pop-up message: they are keys of
 * `lang/en.json`. It reads all the text a notification is handed, and follows
 * a variable to what the file gives it, a function to what it returns, and a
 * wrapper's parameter to what the file's own calls pass. The fallback handed to
 * `locOr` (`scripts/lib/util.mjs`) is read the same way: a missing key shows as
 * itself, never as a second copy of its words; so are a table's `fallback` and
 * the words paired with a key in a list. Text that comes from
 * another file, a caught error or an awaited call is not seen.
 */

/** @typedef {Parameters<import("eslint").SourceCode["getScope"]>[0]} Node */
/**
 * The nodes of one kind.
 *
 * @template {Node["type"]} T
 * @typedef {Extract<Node, {type: T}>} Of
 */
/** @typedef {import("eslint").Scope.Variable} Variable */

const WORDS = "Words a reader sees live in lang/en.json alone. Name a key and localize it";
/** Two words together, one or one with a space beside it. */
const SAID = [/[A-Za-z]{2,}[,.:;)]? +[(A-Za-z]/u, /[A-Za-z]{2,}[,.:;)]? +$/u, /^[^.A-Za-z]*\s[A-Za-z]{2,}/u];
/** One written word: a name wherever code passes it, and text only where it stands for a missing key. */
const ALONE = /^[A-Z][a-z]+$/u;
const HELPER = /^notify(?:Guidance|Fault)$/u;
/** Array and string methods whose result is made of what they are called on or given. */
const BUILDS = /^(?:concat|filter|join|map|flatMap|replace|replaceAll|slice|sort|toReversed|toSorted|trim)$/u;
const FILLS = new Set(["push", "unshift"]);
/** A count of a list says none of its text. */
const COUNTS = new Set(["length", "size"]);
/** Text made when the code runs, out of this file's sight. */
const UNSEEN = new Set(["AwaitExpression", "NewExpression"]);

/**
 * A member's name where it is written out, or undefined.
 *
 * @param {Node} node
 */
const memberName = (node) => (node.type === "MemberExpression" && node.property.type === "Identifier" && !node.computed ? node.property.name : undefined);

/**
 * The node a node stands in.
 *
 * @param {unknown} node
 * @returns {Node | undefined}
 */
function parentOf(node) {
  const held = /** @type {Partial<import("eslint").Rule.NodeParentExtension>} */ (node);
  return held.parent;
}

/**
 * Whether a callee puts a notification on screen.
 *
 * @param {Node} callee
 */
function notifies(callee) {
  if (callee.type === "Identifier") return HELPER.test(callee.name);
  if (callee.type !== "MemberExpression") return false;
  return memberName(callee.object) === "notifications" || (callee.object.type === "Identifier" && callee.object.name === "notifications");
}

/** @type {import("eslint").Rule.RuleModule} */
export const noticeWords = {
  meta: { type: "problem", schema: [] },
  create: (context) => {
    const { sourceCode } = context;
    /** @type {Set<Node>} */
    const reported = new Set();

    /**
     * The variable a name stands for.
     *
     * @param {Of<"Identifier">} name
     * @returns {Variable | undefined}
     */
    const variableOf = (name) => {
      for (let scope = /** @type {import("eslint").Scope.Scope | null} */ (sourceCode.getScope(name)); scope; scope = scope.upper) {
        const held = scope.set.get(name.name);
        if (held) return held;
      }
      return undefined;
    };

    /**
     * One text, read to its ends.
     *
     * @param {Node[]} roots
     * @param {RegExp[]} shapes what counts as words in it
     */
    const read = (roots, shapes) => {
      /** @type {Set<unknown>} */
      const met = new Set();
      /** @type {(Node | null | undefined)[]} */
      const left = [...roots];

      /**
       * What a function answers.
       *
       * @param {Node} body
       */
      const answers = (body) => {
        if (body.type !== "BlockStatement") {
          left.push(body);
          return;
        }
        /** @type {Node[]} */
        const inside = [body];
        for (let node = inside.pop(); node; node = inside.pop()) {
          if (node.type === "ReturnStatement") left.push(node.argument);
          else if (!node.type.includes("Function")) inside.push(...childrenOf(node));
        }
      };

      /**
       * What this file's calls of a function pass at one of its parameters.
       *
       * @param {Node} fn
       * @param {string} name
       */
      const passed = (fn, name) => {
        if (fn.type !== "FunctionDeclaration" && fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return;
        const at = fn.params.findIndex((param) => param.type === "Identifier" && param.name === name);
        const parent = parentOf(fn);
        const own = fn.type === "FunctionDeclaration" ? fn.id : undefined;
        const named = parent?.type === "VariableDeclarator" ? parent.id : own;
        if (at === -1 || named?.type !== "Identifier") return;
        for (const { identifier } of variableOf(named)?.references ?? []) {
          const call = parentOf(identifier);
          if (call?.type === "CallExpression" && call.callee.type === "Identifier" && call.callee.name === identifier.name) left.push(call.arguments[at]);
        }
      };

      /** @param {Variable} variable */
      const follow = (variable) => {
        for (const { type, node, name } of variable.defs) {
          if (type === "Variable" && node.id.type === "Identifier") left.push(node.init);
          else if (type === "FunctionName") answers(/** @type {Of<"FunctionDeclaration">} */ (node).body);
          else if (type === "Parameter") passed(node, name.name);
        }
        for (const { identifier, init, writeExpr } of variable.references) {
          if (writeExpr && !init) left.push(writeExpr);
          const member = parentOf(identifier);
          const call = member?.type === "MemberExpression" && member.object.type === "Identifier" && FILLS.has(memberName(member) ?? "") ? parentOf(member) : undefined;
          if (call?.type === "CallExpression") left.push(...call.arguments);
        }
      };

      /** @param {Of<"Literal"> | Of<"TemplateElement">} node */
      const judge = (node) => {
        const text = node.type === "Literal" ? node.value : node.value.raw;
        if (typeof text !== "string" || text.includes("<") || shapes.every((shape) => !shape.test(text)) || reported.has(node)) return;
        reported.add(node);
        context.report({ node, message: WORDS });
      };

      /** @param {Of<"CallExpression">} call */
      const calls = ({ callee, arguments: given }) => {
        if (callee.type === "Identifier") left.push(callee);
        else if (callee.type === "MemberExpression" && BUILDS.test(memberName(callee) ?? "")) left.push(callee.object);
        left.push(...given);
      };

      const readers = {
        Literal: judge,
        TemplateElement: judge,
        CallExpression: calls,
        /** @param {Of<"Identifier">} name */
        Identifier: (name) => {
          const variable = variableOf(name);
          if (!variable || met.has(variable)) return;
          met.add(variable);
          follow(variable);
        },
        /** @param {Of<"ArrowFunctionExpression">} fn */
        ArrowFunctionExpression: (fn) => { answers(fn.body); },
        /** @param {Of<"FunctionExpression">} fn */
        FunctionExpression: (fn) => { answers(fn.body); },
        /** @param {Of<"ConditionalExpression">} choice */
        ConditionalExpression: (choice) => { left.push(choice.consequent, choice.alternate); },
        /** @param {Of<"MemberExpression">} member */
        MemberExpression: (member) => { if (!COUNTS.has(memberName(member) ?? "")) left.push(member.object); },
        /** @param {Of<"Property">} property */
        Property: (property) => { left.push(property.value); },
      };

      for (let node = left.pop(); left.length > 0 || node; node = left.pop()) {
        if (!node || met.has(node) || UNSEEN.has(node.type)) continue;
        met.add(node);
        const reads = /** @type {((node: Node) => void) | undefined} */ (readers[/** @type {keyof typeof readers} */ (node.type)]);
        if (reads) reads(node);
        else left.push(...childrenOf(node));
      }
    };

    /**
     * A node's own parts.
     *
     * @param {Node} node
     * @returns {Node[]}
     */
    const childrenOf = (node) => (sourceCode.visitorKeys[node.type] ?? []).flatMap((key) => /** @type {Node | Node[] | null} */ (Reflect.get(node, key)) ?? []);

    /**
     * Whether a callee is `locOr`, under whatever name the file imports it.
     *
     * @param {Node} callee
     */
    const falls = (callee) => callee.type === "Identifier" && variableOf(callee)?.defs.some(({ node }) => node.type === "ImportSpecifier" && node.imported.type === "Identifier" && node.imported.name === "locOr") === true;

    /**
     * Whether a node writes out a lang key.
     *
     * @param {Node | null | undefined} node
     */
    const isKey = (node) => node?.type === "Literal" && typeof node.value === "string" && /^ACKS-[A-Z]+\./u.test(node.value);

    return {
      "Property[key.name='fallback']": (/** @type {Of<"Property">} */ { value }) => { read([value], [...SAID, ALONE]); },
      "ArrayExpression": ({ elements: [key, copy, ...rest] }) => { if (copy && rest.length === 0 && isKey(key) && !isKey(copy)) read([copy], [...SAID, ALONE]); },
      "CallExpression": (node) => {
        if (notifies(node.callee)) read(node.arguments, SAID);
        else if (falls(node.callee)) read(node.arguments.slice(1), [...SAID, ALONE]);
      },
    };
  },
};
