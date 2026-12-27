// @ts-check
/**
 * ESLint's rule for a lang key put together from a value: `loc(`row.${kind}`)`
 * asks for a string for each value the type of `kind` allows, and every one is
 * in `lang/en.json`. A key with two values in it needs, for each value, one
 * string that holds it, since the two may go together only in part. Not seen: a
 * value typed as any string, and a key a template puts together.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/** @typedef {{ [key: string]: string | Tree }} Tree */
/** @typedef {{ at: string, values: string[] | null }} Piece a stretch of a key: its text, or the values it may hold */

const LANG = path.resolve(import.meta.dirname, "../lang/en.json");
const FAMILY = "ACKS-";
const LOCALIZES = /^(?:format|has|localize)$/u;
/** A constant made of a constant made of a constant: deeper than any root here. */
const DEEP = 5;

/**
 * Every key of a lang file by its dotted path.
 *
 * @param {Tree} tree
 * @param {string} [prefix]
 * @returns {string[]}
 */
const paths = (tree, prefix = "") => Object.entries(tree).flatMap(([key, value]) => (typeof value === "string" ? [`${prefix}${key}`] : paths(value, `${prefix}${key}.`)));

/** @returns {string[]} the keys `lang/en.json` has a string for */
function stringsHeld() {
  /** @type {unknown} */
  const tree = JSON.parse(fs.readFileSync(LANG, "utf8"));
  return paths(/** @type {Tree} */ (tree));
}

/** @type {string[] | undefined} */
let keys;

/** @type {(text: string) => string} A text as a pattern that matches it alone. */
const literal = (text) => text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

/** @type {(node: ts.Expression) => ts.Expression} A value without the parentheses a type cast leaves around it. */
const bare = (node) => (ts.isParenthesizedExpression(node) ? bare(node.expression) : node);

/**
 * What a constant was given, followed through imports.
 *
 * @param {ts.TypeChecker} checker
 * @param {ts.Expression} name
 * @returns {ts.Expression | undefined}
 */
function given(checker, name) {
  const symbol = ts.isIdentifier(name) ? checker.getSymbolAtLocation(name) : undefined;
  const held = (symbol?.declarations?.some(ts.isImportSpecifier) ? checker.getAliasedSymbol(symbol) : symbol)?.valueDeclaration;
  return held && ts.isVariableDeclaration(held) && held.initializer && held.parent.getFirstToken()?.kind === ts.SyntaxKind.ConstKeyword ? bare(held.initializer) : undefined;
}

/**
 * The strings a type allows, or null where it allows any.
 *
 * @param {ts.Type} type
 * @returns {string[] | null}
 */
function allowed(type) {
  const each = type.isUnion() ? type.types : [type];
  const values = each.flatMap((one) => (one.isStringLiteral() || one.isNumberLiteral() ? [String(one.value)] : []));
  return values.length > 0 && values.length === each.length ? values : null;
}

/**
 * A key as the stretches it is put together from.
 *
 * @param {ts.TypeChecker} checker
 * @param {ts.Expression} expression
 * @param {number} [depth]
 * @returns {Piece[]}
 */
function piecesOf(checker, expression, depth = 0) {
  const node = bare(expression);
  if (ts.isStringLiteralLike(node)) return [{ at: node.text, values: null }];
  if (ts.isTemplateExpression(node)) return [{ at: node.head.text, values: null }, ...node.templateSpans.flatMap((span) => [...piecesOf(checker, span.expression, depth), { at: span.literal.text, values: null }])];
  const constant = depth < DEEP ? given(checker, node) : undefined;
  if (constant && (ts.isStringLiteralLike(constant) || ts.isTemplateExpression(constant))) return piecesOf(checker, constant, depth + 1);
  return [{ at: "", values: allowed(checker.getNonNullableType(checker.getTypeAtLocation(expression))) ?? [] }];
}

/**
 * The root a call puts before its key: none for `game.i18n`, `makeLoc`'s for what it made, undefined for any other call.
 *
 * @param {ts.TypeChecker} checker
 * @param {ts.CallExpression} call
 * @returns {Piece[] | undefined}
 */
function rootOf(checker, { expression: callee }) {
  if (ts.isPropertyAccessExpression(callee)) return LOCALIZES.test(callee.name.text) && /\bi18n\b/u.test(callee.expression.getText()) ? [] : undefined;
  const made = given(checker, callee);
  const [root] = made && ts.isCallExpression(made) && made.expression.getText() === "makeLoc" ? made.arguments : [];
  return root && [...piecesOf(checker, root), { at: ".", values: null }];
}

/** @type {(pieces: Piece[]) => string} The text a key opens with, up to its first value. */
const opening = (pieces) => pieces.slice(0, pieces.findIndex(({ values }) => values !== null)).map(({ at }) => at).join("");

/** @type {(piece: Piece) => string} What a stretch of a key may be, as a pattern. */
function pattern({ at, values }) {
  if (values === null) return literal(at);
  return values.length > 0 ? `(?:${values.map(literal).join("|")})` : ".+";
}

/**
 * The values of a key's stretches no string of the file holds, each key shown with the value in its place.
 *
 * @param {Piece[]} pieces
 * @returns {string[]}
 */
function missing(pieces) {
  keys ??= stringsHeld();
  const near = keys.filter((key) => key.startsWith(opening(pieces)));
  return pieces.flatMap(({ values }, i) => (values ?? []).filter((value) => {
    const whole = new RegExp(`^${pieces.map((piece, j) => (i === j ? literal(value) : pattern(piece))).join("")}$`, "u");
    return near.every((key) => !whole.test(key));
  }).map((value) => pieces.map((piece, j) => (i === j ? value : piece.at || (piece.values ? "*" : ""))).join("")));
}

/** @type {import("eslint").Rule.RuleModule} */
export const builtKeys = {
  meta: { type: "problem", schema: [] },
  create: (context) => {
    /** @type {unknown} */
    const services = context.sourceCode.parserServices;
    const { program, esTreeNodeToTSNodeMap: nodes } = /** @type {{ program: ts.Program, esTreeNodeToTSNodeMap: Map<unknown, ts.Node> }} */ (services);
    const checker = program.getTypeChecker();
    return {
      CallExpression: (node) => {
        const call = /** @type {ts.CallExpression} */ (nodes.get(node));
        const [key] = call.arguments;
        const root = key && !ts.isStringLiteralLike(bare(key)) ? rootOf(checker, call) : undefined;
        const pieces = key && root ? [...root, ...piecesOf(checker, key)] : [];
        if (!opening(pieces).startsWith(FAMILY)) return;
        for (const name of missing(pieces)) context.report({ node, message: `lang/en.json has no "${name}", and the type of what this key is put together from allows it. Add the string, or narrow the type` });
      },
    };
  },
};
