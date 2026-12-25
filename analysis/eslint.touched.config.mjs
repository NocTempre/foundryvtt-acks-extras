// @ts-check
/**
 * The throws a change must bring up to date: `eslint-tree-suppressions.json`
 * lets a throw that takes no typed modifier stand only while nobody works on
 * it. A change that writes a line of code in the function around one, or in the
 * statement around one outside any named function, gives it the modifier. No
 * record is read here, so a new throw cannot be entered in one either.
 *
 * What the change writes is the index against `ACKS_GATE_BASE`, or against HEAD,
 * as `gate.mjs` reads it. A comment or a blank line is not a touch.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { THROWS } from "./eslint.tree.config.mjs";

/** @typedef {import("eslint").Rule.Node} Node */

const ROOT = path.resolve(import.meta.dirname, "..");
/** Where a removal stands between the lines on either side of it. */
const HALF = 0.5;
const COMMENT = /^[+-]\s*(?:$|\/\/|\/\*|\*)/u;
const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const NAMING = new Set(["VariableDeclarator", "MethodDefinition", "PropertyDefinition", "Property"]);

/**
 * The lines of code the change writes, by file. Lines taken out leave a half
 * between the two they stood between.
 *
 * @returns {Map<string, number[]>}
 */
function writtenLines() {
  const base = process.env["ACKS_GATE_BASE"] ?? "HEAD";
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH, as gate.mjs finds it
  const { stdout, status, stderr } = spawnSync("git", ["diff", "--cached", "-U0", "-M", "--no-color", "--no-ext-diff", base, "--", "scripts/*.mjs"], { cwd: ROOT, encoding: "utf8", maxBuffer: 268_435_456 });
  if (status !== 0) throw new Error(`git diff against ${base}: ${stderr}`);
  /** @type {Map<string, number[]>} */
  const written = new Map();
  /** @type {number[]} */
  let lines = [];
  let at = 0;
  let inHunk = false;
  for (const line of stdout.split("\n")) {
    const hunk = /^@@ -\S+ \+(?<start>\d+)(?<none>,0)? /u.exec(line);
    if (hunk) {
      inHunk = true;
      at = Number(hunk.groups?.["start"]) + (hunk.groups?.["none"] ? 1 : 0);
    } else if (line.startsWith("diff --git ")) inHunk = false;
    else if (!inHunk && line.startsWith("+++ b/")) {
      lines = [];
      written.set(line.slice("+++ b/".length).trim(), lines);
    } else if (inHunk && line.startsWith("-") && !COMMENT.test(line)) lines.push(at - HALF);
    else if (inHunk && line.startsWith("+")) {
      if (!COMMENT.test(line)) lines.push(at);
      at += 1;
    }
  }
  return written;
}

/**
 * The innermost named function around a node, or the outermost statement where none is.
 *
 * @param {Node} node
 * @returns {Node}
 */
function placeOf(node) {
  let place = node;
  for (let up = node.parent; up && up.type !== "Program"; up = up.parent) {
    if (FUNCTIONS.has(place.type) && NAMING.has(up.type)) return up;
    if (up.type === "FunctionDeclaration") return up;
    place = up;
  }
  return place;
}

const WRITTEN = writtenLines();

/** @type {import("eslint").Rule.RuleModule} */
const touched = {
  create(context) {
    const lines = WRITTEN.get(path.relative(ROOT, context.filename).replaceAll("\\", "/")) ?? [];
    /** @type {(message: string) => (node: Node) => void} */
    const check = (message) => (node) => {
      const { loc } = placeOf(node);
      if (loc && lines.some((line) => line >= loc.start.line && line <= loc.end.line)) {
        context.report({ node, message: `${message}. This change writes lines ${loc.start.line} to ${loc.end.line} around it, so it is brought up to date here, and its count in eslint-tree-suppressions.json goes down` });
      }
    };
    return Object.fromEntries(THROWS.map(({ selector, message }) => [selector, check(message)]));
  },
};

export default [
  { files: ["**/*.mjs"], plugins: { throws: { rules: { touched } } }, rules: { "throws/touched": "error" } },
];
