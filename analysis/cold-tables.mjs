// @ts-check
/**
 * ESLint's rule for a book table read before it is loaded. A read of a document
 * in `scripts/lib/rules/refusing-docs.mjs` throws until something loads it, so
 * the first press in a fresh world does nothing. An entry is a rule set's
 * `command`, `actions` or `api`, a hook's callback, or a relayed request's
 * handler: what it calls, through any file, may read only the documents its
 * set names or it loads itself.
 *
 * Calls are followed by name: a function of the same file, a named import, a
 * method of the same class. A load, or a test that a document is in hand,
 * answers for its whole function. Not seen: a window's own render and the
 * listeners on it, and a function passed as a value or kept in an object, such
 * as a contributor's.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const ROOT = path.resolve(import.meta.dirname, "..");
const TABLES = path.join(ROOT, "scripts/lib/tables.mjs");
const REFUSING = path.join(ROOT, "scripts/lib/rules/refusing-docs.mjs");
const READERS = new Set(["getDoc", "getTable", "getThrowDef", "incompleteRows", "optTable"]);
const WRAPPERS = new Set(["actions", "api", "command"]);

/** @typedef {{ source: ts.SourceFile, names: Map<string, ts.Node | { from: string, name: string }> }} Module */
/** @typedef {{ reads: Set<string>, loads: Set<string>, calls: { to: ts.Node, waited: boolean }[], cold: Map<string, string> }} Unit */
/** @typedef {{ to: ts.Node[], docs: string[], what: string }} Entry */
/** @typedef {{ at: number, message: string }} Finding */

/** @type {Map<string, Module>} */
const modules = new Map();
/** @type {Map<ts.Node, Unit>} */
const units = new Map();
/** @type {Map<ts.Node, Entry>} */
const entries = new Map();
/** @type {Map<string, Finding[]> | undefined} */
let found;

/**
 * A value without the parentheses a type cast leaves around it.
 *
 * @param {ts.Expression} node
 * @returns {ts.Expression}
 */
const bare = (node) => (ts.isParenthesizedExpression(node) ? bare(node.expression) : node);

/**
 * The names an import or a re-export binds.
 *
 * @param {ts.ImportDeclaration | ts.ExportDeclaration} statement
 * @returns {[string, { from: string, name: string }][]}
 */
function imported(statement) {
  const { moduleSpecifier } = statement;
  if (!moduleSpecifier || !ts.isStringLiteral(moduleSpecifier) || !moduleSpecifier.text.startsWith(".")) return [];
  const from = path.resolve(path.dirname(statement.getSourceFile().fileName), moduleSpecifier.text);
  const clause = ts.isImportDeclaration(statement) ? statement.importClause : undefined;
  const bindings = ts.isExportDeclaration(statement) ? statement.exportClause : clause?.namedBindings;
  /** @type {[string, { from: string, name: string }][]} */
  const own = clause?.name ? [[clause.name.text, { from, name: "default" }]] : [];
  if (!bindings || ts.isNamespaceExport(bindings)) return own;
  if (ts.isNamespaceImport(bindings)) return [...own, [bindings.name.text, { from, name: "*" }]];
  return [...own, ...[...bindings.elements].map((each) => /** @type {[string, { from: string, name: string }]} */ ([each.name.text, { from, name: (each.propertyName ?? each.name).text }]))];
}

/**
 * The names a top-level statement binds.
 *
 * @param {ts.Statement} statement
 * @returns {[string, ts.Node | { from: string, name: string }][]}
 */
function bound(statement) {
  if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) return imported(statement);
  if (ts.isExportAssignment(statement)) return [["default", bare(statement.expression)]];
  if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) return statement.name ? [[statement.name.text, statement]] : [];
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap(({ name, initializer }) => (ts.isIdentifier(name) && initializer ? [/** @type {[string, ts.Node]} */ ([name.text, bare(initializer)])] : []));
}

/**
 * A file's top-level names, read once.
 *
 * @param {string} file
 * @returns {Module}
 */
function moduleOf(file) {
  const known = modules.get(file);
  if (known) return known;
  const source = ts.createSourceFile(file, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "", ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const made = { source, names: new Map(source.statements.flatMap(bound)) };
  modules.set(file, made);
  return made;
}

/**
 * What a name stands for, followed through imports.
 *
 * @param {string} file
 * @param {string} name
 * @returns {ts.Node | undefined}
 */
function lookup(file, name) {
  const held = moduleOf(file).names.get(name);
  if (!held) return undefined;
  if (!("from" in held)) return held;
  return held.name === "*" ? undefined : lookup(held.from, held.name);
}

/**
 * A function a name was given inside the function that uses it.
 *
 * @param {ts.Identifier} name
 * @returns {ts.Node | undefined}
 */
function nearby(name) {
  for (let block = ts.findAncestor(name, ts.isBlock); block; block = ts.findAncestor(block.parent, ts.isBlock)) {
    for (const statement of block.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name?.text === name.text) return statement;
      const held = ts.isVariableStatement(statement) ? statement.declarationList.declarations.find((each) => ts.isIdentifier(each.name) && each.name.text === name.text)?.initializer : undefined;
      if (held && ts.isFunctionLike(bare(held))) return bare(held);
    }
  }
  return undefined;
}

/**
 * What an expression names: a function, a class, a member of an imported module or of this class, or a literal.
 *
 * @param {ts.Expression} expression
 * @returns {ts.Node | undefined}
 */
function named(expression) {
  const node = bare(expression);
  const file = node.getSourceFile().fileName;
  if (ts.isIdentifier(node)) return nearby(node) ?? lookup(file, node.text);
  if (!ts.isPropertyAccessExpression(node)) return node;
  const on = bare(node.expression);
  if (ts.isIdentifier(on)) {
    const held = moduleOf(file).names.get(on.text);
    if (held && "from" in held && held.name === "*") return lookup(held.from, node.name.text);
    const owner = lookup(file, on.text);
    return owner && ts.isClassLike(owner) ? member(owner, node.name.text) : undefined;
  }
  const owner = on.kind === ts.SyntaxKind.ThisKeyword ? ts.findAncestor(node, ts.isClassLike) : undefined;
  return owner && member(owner, node.name.text);
}

/**
 * A class's own method, getter or field function.
 *
 * @param {ts.ClassLikeDeclaration} owner
 * @param {string} name
 */
function member(owner, name) {
  const held = owner.members.find((each) => each.name && ts.isMemberName(each.name) && each.name.text === name);
  return held && ts.isPropertyDeclaration(held) && held.initializer ? bare(held.initializer) : held;
}

/**
 * The quoted text an expression comes to.
 *
 * @param {ts.Expression | undefined} expression
 * @returns {string[]}
 */
function texts(expression) {
  const node = expression && named(expression);
  if (!node) return [];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((each) => texts(ts.isSpreadElement(each) ? each.expression : each));
  // `Object.freeze([...])`
  return ts.isCallExpression(node) ? texts(node.arguments[0]) : [];
}

/**
 * An object's property as written.
 *
 * @param {ts.Node | undefined} node
 * @param {string} name
 */
function property(node, name) {
  const held = node && ts.isObjectLiteralExpression(node) ? node.properties.find((each) => each.name && (ts.isIdentifier(each.name) || ts.isStringLiteral(each.name)) && each.name.text === name) : undefined;
  return held && ts.isPropertyAssignment(held) ? bare(held.initializer) : undefined;
}

/**
 * The documents a rule set names, or undefined where the expression is no set.
 *
 * @param {ts.Expression} expression
 * @returns {string[] | undefined}
 */
function docsOf(expression) {
  const node = bare(expression);
  if (ts.isIdentifier(node)) {
    const held = named(node);
    return held && held !== node && ts.isExpression(held) ? docsOf(held) : undefined;
  }
  if (ts.isCallExpression(node)) return node.expression.getText() === "RuleSet.of" ? texts(node.arguments[0]) : undefined;
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return undefined;
  const [name] = ts.isPropertyAccessExpression(node) ? [node.name.text] : texts(node.argumentExpression);
  const held = named(node.expression);
  if (name === undefined || !held || !ts.isCallExpression(held) || held.expression.getText() !== "ruleSets") return undefined;
  const [definitions] = held.arguments;
  const docs = definitions && property(property(named(definitions), name), "docs");
  return docs && texts(docs);
}

/**
 * Whether a call is waited for or handed back, so what it loads is there after it.
 *
 * @param {ts.Node} node
 */
function waited(node) {
  if (ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === "then") return true;
  const stop = ts.findAncestor(node.parent, (each) => ts.isAwaitExpression(each) || ts.isReturnStatement(each) || ts.isFunctionLike(each) || ts.isStatement(each));
  return Boolean(stop && (ts.isAwaitExpression(stop) || ts.isReturnStatement(stop) || ts.isArrowFunction(stop)));
}

/**
 * The functions an entry hands over: one, or each of an object's.
 *
 * @param {ts.Expression | undefined} expression
 * @returns {ts.Node[]}
 */
function handed(expression) {
  const node = expression && named(expression);
  if (!node) return [];
  // A listener's switch (`scripts/lib/automations.mjs`) hands on the listener it is given last.
  if (ts.isCallExpression(node) && /^(?:automated|unswitched)$/u.test(node.expression.getText())) return handed(node.arguments.at(-1));
  if (!ts.isObjectLiteralExpression(node)) return [node];
  return node.properties.flatMap((each) => {
    if (ts.isMethodDeclaration(each)) return [each];
    if (ts.isShorthandPropertyAssignment(each)) return handed(each.name);
    if (ts.isSpreadAssignment(each)) return handed(each.expression);
    return ts.isPropertyAssignment(each) ? handed(property(bare(each.initializer), "handler") ?? each.initializer) : [];
  });
}

/**
 * The entry a call makes, if it makes one.
 *
 * @param {ts.CallExpression} call
 * @returns {Entry | undefined}
 */
function entryOf(call) {
  const { expression: callee, arguments: given } = call;
  if (ts.isPropertyAccessExpression(callee) && WRAPPERS.has(callee.name.text)) {
    const docs = docsOf(callee.expression);
    return docs && { to: handed(given[0]), docs, what: `This rule set's ${callee.name.text}` };
  }
  const text = callee.getText();
  if (/^Hooks\.(?:on|once)$/u.test(text) || text === "registerHandler") return { to: handed(given[1]), docs: [], what: text === "registerHandler" ? "This handler" : "This hook" };
  return undefined;
}

/**
 * Record on a unit what one call in it does.
 *
 * @param {Unit} unit
 * @param {ts.CallExpression} call
 */
function note(unit, call) {
  const { expression: callee, arguments: given } = call;
  const table = tableCall(call);
  const loads = waited(call);
  if (READERS.has(table)) for (const doc of texts(given[0])) unit.reads.add(doc);
  else if (table === "inHand" || (table === "ensure" && loads)) for (const doc of texts(given[0])) unit.loads.add(doc);
  else if (ts.isPropertyAccessExpression(callee) && (callee.name.text === "inHand" || (callee.name.text === "load" && loads))) for (const doc of docsOf(callee.expression) ?? []) unit.loads.add(doc);
  else {
    const to = named(callee);
    if (to && to !== callee) unit.calls.push({ to, waited: loads });
  }
}

/**
 * The name in `scripts/lib/tables.mjs` a call calls, or an empty text.
 *
 * @param {ts.CallExpression} call
 */
function tableCall({ expression: callee }) {
  const held = ts.isIdentifier(callee) ? moduleOf(callee.getSourceFile().fileName).names.get(callee.text) : undefined;
  return held && "from" in held && held.from === TABLES ? held.name : "";
}

/**
 * Whether a node runs when something else says: a class made here, a function
 * kept in an object, and a named function, which is read where it is called.
 *
 * @param {ts.Node} node
 */
const later = (node) => ts.isClassLike(node) || ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node) || (ts.isFunctionLike(node) && (ts.isPropertyAssignment(node.parent) || ts.isVariableDeclaration(node.parent)));

/**
 * What a function reads, loads and calls itself.
 *
 * @param {ts.Node} root
 * @returns {Unit}
 */
function unitOf(root) {
  const known = units.get(root);
  if (known) return known;
  /** @type {Unit} */
  const unit = { reads: new Set(), loads: new Set(), calls: [], cold: new Map() };
  units.set(root, unit);
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (later(node)) return;
    if (ts.isCallExpression(node)) {
      const entry = entryOf(node);
      if (entry) {
        for (const to of entry.to) unitOf(to);
        entries.set(node, entry);
        return;
      }
      if (tableCall(node) === "peeking") return;
      note(unit, node);
    }
    ts.forEachChild(node, visit);
  };
  if (ts.isFunctionLike(root)) ts.forEachChild(root, visit);
  else if (ts.isCallExpression(root)) visit(root);
  for (const { to } of unit.calls) unitOf(to);
  return unit;
}

/**
 * Repeat a step over every unit until it changes none.
 *
 * @param {(unit: Unit) => boolean} step whether it changed the unit
 */
function untilStill(step) {
  while ([...units.values()].map(step).some(Boolean));
}

/** Carry each load and each unloaded read up to the callers. */
function settle() {
  untilStill(({ loads, calls }) => {
    const before = loads.size;
    for (const { to, waited: after } of calls) if (after) for (const doc of units.get(to)?.loads ?? []) loads.add(doc);
    return loads.size > before;
  });
  for (const { reads, loads, cold } of units.values()) for (const doc of reads) if (!loads.has(doc)) cold.set(doc, "");
  untilStill(({ loads, calls, cold }) => {
    const before = cold.size;
    for (const { to } of calls) {
      for (const [doc, through] of units.get(to)?.cold ?? []) if (!loads.has(doc) && !cold.has(doc)) cold.set(doc, [label(to), through].filter(Boolean).join(" > "));
    }
    return cold.size > before;
  });
}

/**
 * A function's name, as its declaration gives it.
 *
 * @param {ts.Node} node
 */
function label(node) {
  const owner = ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) ? node : node.parent;
  return (ts.isFunctionDeclaration(owner) || ts.isMethodDeclaration(owner) || ts.isVariableDeclaration(owner) || ts.isPropertyDeclaration(owner)) && owner.name ? owner.name.getText() : "a function";
}

/** Every finding, by file. */
function read() {
  const files = fs.globSync("scripts/**/*.mjs", { cwd: ROOT, exclude: ["**/vendor/**"] }).map((name) => path.join(ROOT, name));
  /** @param {ts.Node} node */
  const sweep = (node) => {
    if (ts.isCallExpression(node) && entryOf(node)) unitOf(node);
    ts.forEachChild(node, sweep);
  };
  for (const file of files) sweep(moduleOf(file).source);
  settle();
  const refusing = new Set(texts(/** @type {ts.Expression} */ (lookup(REFUSING, "default"))));
  /** @type {Map<string, Finding[]>} */
  const all = new Map();
  for (const [node, { to, docs, what }] of entries) {
    const { fileName } = node.getSourceFile();
    for (const [doc, through] of to.flatMap((one) => [...units.get(one)?.cold ?? []])) {
      if (!refusing.has(doc) || docs.includes(doc)) continue;
      const finding = { at: node.getStart(), message: `${what} reads "${doc}" before it is loaded${through ? `, through ${through}` : ""}. Name it in the set (rule-sets.mjs), or await its load first` };
      all.set(fileName, [...all.get(fileName) ?? [], finding]);
    }
  }
  return all;
}

/** @type {import("eslint").Rule.RuleModule} */
export const coldTables = {
  meta: { type: "problem", schema: [] },
  create: (context) => ({
    Program: () => {
      found ??= read();
      for (const { at, message } of found.get(context.filename) ?? []) {
        const start = context.sourceCode.getLocFromIndex(at);
        context.report({ loc: { start, end: start }, message });
      }
    },
  }),
};
