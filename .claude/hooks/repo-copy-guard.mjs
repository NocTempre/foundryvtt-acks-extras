// @ts-check
/**
 * Claude Code PreToolUse hook (Bash and PowerShell) that refuses a copy of
 * this repository: work is tried on a topic branch, where a commit undoes it.
 *
 * Refused, of any tree whose `module.json` carries this module's id:
 *
 * - `git clone`, by path or by a URL that ends in the repository's name;
 * - `git archive`, and `git checkout-index` with a prefix;
 * - a recursive `cp`, `rsync`, `robocopy`, `xcopy` or `Copy-Item` of the tree
 *   or of a whole tracked folder at its top.
 *
 * There is no comment that waives it. The commit tool's gate clone is a child
 * of `node` and never passes here, as a script's own copying does not. One
 * file, a folder further down and a copy into the tree pass.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { commandsOf, withoutHeredocs } from "./shell-words.mjs";

/** @typedef {{ tool_name?: string, cwd?: string, tool_input?: { command?: unknown } }} Payload */

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
/** How deep a shell inside a shell is read. */
const DEPTH = 3;
const COPIERS = new Set(["cp", "rsync", "robocopy", "xcopy", "copy-item", "copy", "cpi"]);
const SHELLS = new Set(["bash", "sh", "cmd", "powershell", "pwsh"]);

/**
 * The module id `dir` declares, or null.
 *
 * @param {string} dir
 * @returns {string | null}
 */
function idOf(dir) {
  try {
    /** @type {unknown} */
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "module.json"), "utf8"));
    return typeof manifest === "object" && manifest !== null && "id" in manifest && typeof manifest.id === "string" ? manifest.id : null;
  } catch {
    return null;
  }
}
const ID = idOf(HOME);

/**
 * Whether `dir` is the top of a tree of this module.
 *
 * @param {string} dir
 * @returns {boolean}
 */
const ours = (dir) => ID !== null && idOf(dir) === ID;

/**
 * The path a shell word names, a trailing `/*` or `/.` taken off.
 *
 * @param {string} word
 * @param {string} from
 * @returns {string}
 */
function pathOf(word, from) {
  const cut = word.replace(/^file:\/\/(?=\/)/u, "").replace(/[\\/]\*{0,2}\.?$/u, "");
  const bare = cut === "" ? "/" : cut;
  const native = process.platform === "win32" ? bare.replace(/^\/(?<drive>[a-z])(?=\/|$)/iu, "$<drive>:/") : bare;
  return path.resolve(from, native === "*" ? "." : native);
}

/**
 * Whether `word` names one of our trees, or a whole tracked folder at the top of one.
 *
 * @param {string} word
 * @param {string} from
 * @returns {boolean}
 */
function whole(word, from) {
  const at = pathOf(word, from);
  if (ours(at)) return true;
  const root = path.dirname(at);
  if (!ours(root) || fs.statSync(at, { throwIfNoEntry: false })?.isDirectory() !== true) return false;
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH, as the command being judged finds it
  return spawnSync("git", ["-C", root, "ls-files", "--", path.basename(at)], { encoding: "utf8" }).stdout !== "";
}

/**
 * Whether `dir` lies in one of our trees.
 *
 * @param {string} dir
 * @returns {boolean}
 */
function inside(dir) {
  for (let at = dir; ; at = path.dirname(at)) {
    if (ours(at)) return true;
    if (path.dirname(at) === at) return false;
  }
}

/**
 * Whether a `git clone` argument names this repository, by path or by URL.
 *
 * @param {string} word
 * @param {string} from
 * @returns {boolean}
 */
function clonesUs(word, from) {
  if (word.startsWith("-")) return false;
  const remote = /^(?!file:)\w+:\/\/|^[\w.-]+@/u.test(word);
  return remote ? path.basename(word, ".git").replace("foundryvtt-", "") === ID : ours(pathOf(word, from));
}

/**
 * What a `git` command copies, or null.
 *
 * @param {string[]} args
 * @param {string} from
 * @returns {string | null}
 */
function gitCopy(args, from) {
  let dir = from;
  let i = 0;
  for (; args[i]?.startsWith("-") === true; i++) {
    if (args[i] === "-C") dir = pathOf(args[++i] ?? ".", dir);
    else if (args[i] === "-c") i++;
  }
  const [verb, ...rest] = args.slice(i);
  if (verb === "clone") return rest.some((a) => clonesUs(a, dir)) ? "`git clone`" : null;
  const exports = verb === "archive" || (verb === "checkout-index" && rest.some((a) => a.startsWith("--prefix")));
  return exports && inside(dir) ? `\`git ${verb}\`` : null;
}

/**
 * Whether a flag asks a copying program for a whole folder.
 *
 * @param {string} flag
 * @returns {boolean}
 */
function recurses(flag) {
  if (flag.startsWith("/")) return /^\/{1,2}(?:e|s|mir)$/iu.test(flag);
  return /^--?(?:recursive|recurse|archive)$/iu.test(flag) || /^-(?=[a-z]{1,5}$)[b-qs-z]*[ar]/iu.test(flag);
}

/**
 * What a copying program copies, or null.
 *
 * @param {string} program
 * @param {string[]} args
 * @param {string} from
 * @returns {string | null}
 */
function folderCopy(program, args, from) {
  const slashed = program === "robocopy" || program === "xcopy";
  /** @type {(a: string) => boolean} */
  const isFlag = (a) => a.startsWith("-") || (slashed && /^\/{1,2}[a-z]+(?::\S*)?$/iu.test(a));
  if (args.every((a) => !isFlag(a) || !recurses(a))) return null;
  const at = args.findIndex((a) => /^-(?:t|dest\w*|-target-directory)$/iu.test(a));
  const words = (at === -1 ? args : args.toSpliced(at, 2)).filter((a) => !isFlag(a));
  let sources = at === -1 ? words.slice(0, -1) : words;
  if (program === "robocopy") sources = words.slice(0, 1);
  return sources.some((a) => a.split(",").some((one) => whole(one, from))) ? `\`${program}\`` : null;
}

/**
 * The command a shell is handed as text; empty where it is handed none.
 *
 * @param {string[]} args
 * @returns {string}
 */
function nested(args) {
  const code = args.findIndex((a) => /^(?:-\w*c|-command|\/{1,2}c)$/iu.test(a));
  return code === -1 ? "" : args.slice(code + 1).join(" ");
}

/**
 * The first copy of the repository a command line makes, or null.
 *
 * @param {string} command
 * @param {boolean} posix
 * @param {string} start the directory the command runs in
 * @param {number} depth how many shells stand around it
 * @returns {string | null}
 */
function copyIn(command, posix, start, depth) {
  let from = start;
  for (const words of commandsOf(withoutHeredocs(command), posix)) {
    const at = words.findIndex((w) => !/^[A-Z_]\w*=/iu.test(w) && !/^(?:timeout|nohup|time|env|sudo|\d+[smh]?)$/u.test(w));
    const program = path.basename(words[at] ?? "").replace(/\.(?:exe|cmd)$/iu, "").toLowerCase();
    const args = words.slice(at + 1);
    let found = null;
    if (/^(?:cd|pushd|set-location|sl)$/u.test(program)) from = pathOf(args.find((a) => !a.startsWith("-")) ?? ".", from);
    else if (program === "git") found = gitCopy(args, from);
    else if (COPIERS.has(program)) found = folderCopy(program, args, from);
    else if (SHELLS.has(program) && depth < DEPTH) found = copyIn(nested(args), /^(?:ba)?sh$/u.test(program), from, depth + 1);
    if (found !== null) return found;
  }
  return null;
}

/**
 * The hook's payload; empty where it does not parse, which is no reason to block a command.
 *
 * @returns {Payload}
 */
function payloadOf() {
  try {
    /** @type {unknown} */
    const read = JSON.parse(fs.readFileSync(0, "utf8"));
    return /** @type {Payload} */ (read);
  } catch {
    return {};
  }
}

const { tool_name: tool, cwd, tool_input: input } = payloadOf();
const made = typeof input?.command === "string" ? copyIn(input.command, tool !== "PowerShell", cwd ?? process.cwd(), 0) : null;
if (made !== null) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        `${made} would copy this repository. Nothing is tried in a copy: open a topic branch `
        + "(`node .claude/skills/acks-branch/branch.mjs open <slug>`), commit there before and after each try, and "
        + "revert what fails. An older version is read with `git show <commit>:<path>` or `git diff <commit>`. "
        + 'See "Topic and parked branches" in .claude/rules/shared-tree.md.',
    },
  }));
}
