// @ts-check
/**
 * Keeps a developer's own machine out of the public repository: a folder on a
 * drive, a home folder, an address on a private network, a login to a host, a
 * private key's name. secretlint does the matching, on the patterns below and
 * on the machine's own list: `private-terms.txt` on the rules shelf
 * (`tools/local-paths.mjs`), one word a line, never committed.
 *
 *   node analysis/local-details.mjs          every file of the tree; `gate.mjs` runs it as a stage
 *   node analysis/local-details.mjs --push   what a push sends, from the lines git gives a pre-push hook
 *
 * A push is judged by commit: each message, each line a commit adds, and each
 * file it writes through `tools/ip-scan.mjs`. A later commit that takes a line
 * out leaves it published. A push is refused where the machine has no list.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { scanPaths } from "../tools/ip-scan.mjs";
import { localPath } from "../tools/local-paths.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const SECRETLINT = path.join(import.meta.dirname, "node_modules/secretlint/bin/secretlint.js");
/** 1 GiB: a push's whole diff. */
const BUFFER = 1_073_741_824;
/** What a push names for a ref the remote does not hold, or one it deletes. */
const NONE = /^0+$/u;

/** `C:\work`, `C:/repo` and `C:/x` are invented folders an example names, and Program Files is Foundry's own install folder. */
const PATTERNS = {
  "a folder on this machine": [String.raw`/(?<![A-Za-z0-9])[A-Z]:(?:\\{1,2}|\/)(?!work|repo|x\b|Program Files\b|n\b)[A-Za-z][\w .-]*/`, String.raw`/(?<![\w./])\/(?:Users|home)\/[a-z][\w-]*\//`],
  "an address on a private network": [String.raw`/(?<![\d.])(?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?![\d.])/`],
  "a login to a host": [String.raw`/\bssh\s+(?:-\S+\s+(?:\S+\s+)??)*[\w.-]+@[\w.-]+/`, String.raw`/\bid_(?:rsa|ed25519|ecdsa)\w*/`],
};

/** The machine's own words, or null where it has no list. */
function privateTerms() {
  const file = localPath("rules", "private-terms.txt");
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file, "utf8").split(/\r?\n/u).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
}

/**
 * Run secretlint with the patterns and the machine's words, its output passed through.
 *
 * @param {string[]} args
 * @param {string[]} terms
 * @param {string} [input] text to judge in place of files
 * @returns {number} its exit status, 1 where it was killed.
 */
function secretlint(args, terms, input) {
  const patterns = Object.entries(PATTERNS).map(([name, list]) => ({ name, patterns: list }));
  if (terms.length) patterns.push({ name: "a word on this machine's private list", patterns: [`/(?<![\\w-])(?:${terms.map((term) => RegExp.escape(term)).join("|")})(?![\\w-])/i`] });
  const rules = JSON.stringify({ rules: [{ id: "@secretlint/secretlint-rule-pattern", options: { patterns } }] });
  const { error, status } = spawnSync(process.execPath, [SECRETLINT, "--no-maskSecrets", "--secretlintrcJSON", rules, ...args], { cwd: ROOT, input: input ?? "", maxBuffer: BUFFER, stdio: ["pipe", "inherit", "inherit"] });
  if (error) console.error(`local details: secretlint did not run: ${error.message}`);
  return status ?? 1;
}

/**
 * Judge every file of the tree.
 *
 * @returns {number} an exit status.
 */
export function localDetails() {
  const terms = privateTerms();
  if (!terms) console.log("  NOT RUN: this machine's private words, which need private-terms.txt on the rules shelf; the patterns ran");
  // A linked worktree's `.git` is a file that names the main checkout's folder; git never commits it.
  return secretlint(["**/*", "!.git", "!vendor/**", "!**/package-lock.json"], terms ?? []);
}

/**
 * Run git from the root.
 *
 * @param {string[]} args
 * @returns {string}
 */
function git(args) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is the developer's own, as the hook that starts this ran it
  const { status, stderr, stdout } = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: BUFFER });
  if (status !== 0) throw new Error(`git ${args[0]}: ${stderr}`);
  return stdout;
}

/**
 * The commits a push sends, read from the lines git writes to a pre-push hook.
 *
 * @param {string} lines `<local ref> <local sha> <remote ref> <remote sha>`, one a ref
 * @returns {string[]}
 */
function pushed(lines) {
  const commits = lines.split("\n").filter(Boolean).flatMap((line) => {
    const { local = "", remote = "" } = /^\S+ (?<local>\S+) \S+ (?<remote>\S+)/u.exec(line)?.groups ?? {};
    if (NONE.test(local)) return [];
    return git(["rev-list", local, ...NONE.test(remote) ? ["--not", "--remotes"] : [`^${remote}`]]).split("\n").filter(Boolean);
  });
  return [...new Set(commits)];
}

/**
 * Judge what a push sends, commit by commit.
 *
 * @returns {number} an exit status.
 */
function push() {
  const commits = pushed(fs.readFileSync(0, "utf8"));
  if (!commits.length) return 0;
  const terms = privateTerms();
  if (!terms) {
    console.error("push refused: this machine has no private-terms.txt on its rules shelf, so its own words were not looked for");
    return 1;
  }
  let failed = false;
  for (const commit of commits) {
    const written = git(["diff-tree", "-r", "-m", "--root", "--no-commit-id", "--name-only", "--diff-filter=d", "-z", commit]).split("\0").filter(Boolean);
    const { errors } = scanPaths(ROOT, [...new Set(written)], { from: commit });
    for (const error of errors) console.error(`  LEAK  ${commit}: ${error}`);
    const lines = git(["show", "-m", "-U0", "--format=", "--no-color", commit]).split("\n").filter((line) => line.startsWith("+"));
    const added = `${git(["show", "-s", "--format=%B", commit])}\n${lines.join("\n")}`;
    if (errors.length || secretlint(["--stdinFileName", `${commit}.patch`], terms, added)) failed = true;
  }
  console.log(`push: ${commits.length} commit(s) read for local details and book material`);
  if (failed) console.error("push refused: a commit holds what must not be published. Taking it out in a later commit still publishes it");
  return failed ? 1 : 0;
}

if (import.meta.main) process.exitCode = process.argv.includes("--push") ? push() : localDetails();
