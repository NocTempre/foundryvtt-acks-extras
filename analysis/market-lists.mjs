// @ts-check
/**
 * ESLint's rule for a market's lists: an act of `scripts/lib/market-acts.mjs` writes them, and any other
 * `update` that names one is refused, since a list written outside a market's turn overwrites the row another
 * seat has just added. The name is followed through a constant, a function of the same file, a key set on the
 * object later, and the helpers of `HELPERS`. Not seen: a list named by a variable, changes that come in as a
 * parameter or from another file, and the rows a window's form sends by itself.
 */

/** @typedef {import("estree").Node} Node */
/** @typedef {import("eslint").Rule.RuleContext} RuleContext */

const OF_GOODS = "actions|commissions|enchanting|existenceRolls|guildhouses|haggles|imports|investments|ledger|lent|loans|magicLimits|magicSales|merchPrices|partyMonths|searches|solicitations|spells|totals|treasureSales|trips|ventures|warehouses";
const OF_MARKET = "blockedClasses|boards|candidates|classShifts|demographics|directedRolls|hiddenClasses|marketLog|marketRolls|networkRolls|offers|pendingHires|postings|rarityOverrides|refusals|searchLedger|slander|specialHires";
const LIST = new RegExp(String.raw`^system\.market\.(?:goods\.(?:${OF_GOODS}|magicStock(?:$|\.(?!mode$|divisor$)))|(?:${OF_MARKET})(?:\.|$))`, "u");
/** The helpers that name a list for their caller. */
const HELPERS = new Set(["changedMarketRows", "logged", "marketChanges", "queueSettled", "rowAdded", "rowChanged", "rowsRemoved", "slandered"]);
const WRITES = new Set(["batchUpdate", "update", "updateDocuments"]);

/**
 * The text a key, a string or a template opens with.
 *
 * @param {Node} node
 * @param {boolean} [computed]
 * @returns {string}
 */
function opening(node, computed = true) {
  if (node.type === "Literal") return String(node.value);
  if (node.type === "TemplateLiteral") return node.quasis[0]?.value.cooked ?? "";
  return node.type === "Identifier" && !computed ? node.name : "";
}

/**
 * Every node under one, the node included, each with the path of the keys it lies under.
 *
 * @param {Node} node
 * @param {RuleContext["sourceCode"]} sourceCode
 * @param {string} at
 * @returns {{node: Node, path: string}[]}
 */
function under(node, sourceCode, at) {
  const path = node.type === "Property" ? [at, opening(node.key, node.computed)].filter(Boolean).join(".") : at;
  const parts = /** @type {Record<string, Node | (Node | null)[] | null>} */ (/** @type {unknown} */ (node));
  const children = (sourceCode.visitorKeys[node.type] ?? []).flatMap((key) => parts[key] ?? []);
  return [{ node, path }, ...children.flatMap((child) => (child ? under(child, sourceCode, path) : []))];
}

/**
 * What a name stands for in the file: what it is set to, and what is set on it.
 *
 * @param {import("estree").Identifier} node
 * @param {RuleContext} context
 * @returns {Node[]}
 */
function meant(node, { sourceCode }) {
  let scope = /** @type {import("eslint").Scope.Scope | null} */ (sourceCode.getScope(node));
  while (scope && !scope.set.has(node.name)) scope = scope.upper;
  const variable = scope?.set.get(node.name);
  const made = variable?.defs.flatMap(({ node: at }) => {
    const { type, id, init, body } = /** @type {{type: string, id: Node | null, init?: Node | null, body?: Node}} */ (at);
    if (type === "FunctionDeclaration" && body) return [body];
    return type === "VariableDeclarator" && id?.type === "Identifier" && init ? [init] : [];
  }) ?? [];
  const set = variable?.references.flatMap(({ identifier }) => {
    const [member, over] = sourceCode.getAncestors(/** @type {Node} */ (identifier)).toReversed();
    return member?.type === "MemberExpression" && over?.type === "AssignmentExpression" && over.left === member ? [member.property] : [];
  }) ?? [];
  return [...made, ...set];
}

/**
 * The first list the changes name.
 *
 * @param {Node} changes
 * @param {RuleContext} context
 * @param {string} at the keys the changes lie under
 * @param {Set<Node>} seen
 * @returns {string | undefined}
 */
function listIn(changes, context, at = "", seen = new Set()) {
  if (seen.has(changes)) return undefined;
  seen.add(changes);
  for (const { node, path } of under(changes, context.sourceCode, at)) {
    const named = [path, opening(node)].find((each) => LIST.test(each));
    if (named) return named;
    if (node.type !== "Identifier") continue;
    if (HELPERS.has(node.name)) return node.name;
    for (const each of meant(node, context)) {
      const list = listIn(each, context, path, seen);
      if (list) return list;
    }
  }
  return undefined;
}

/** @type {import("eslint").Rule.RuleModule} */
export const marketLists = {
  meta: { type: "problem", schema: [] },
  create: (context) => ({
    CallExpression: (node) => {
      const { callee } = node;
      if (callee.type !== "MemberExpression" || callee.property.type !== "Identifier" || !WRITES.has(callee.property.name)) return;
      if (/scripts[\\/]lib[\\/]market-acts\.mjs$/u.test(context.filename)) return;
      const list = node.arguments.map((each) => listIn(each, context)).find(Boolean);
      if (list) context.report({ node, message: `Only an act of scripts/lib/market-acts.mjs writes a market's lists, and this update names one (${list}). Name the act in the table and write through its turn.save, or writeInTurn inside another act's turn` });
    },
  }),
};
