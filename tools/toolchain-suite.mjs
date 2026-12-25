// @ts-check
/**
 * What the toolchain suites (`toolchain-tests/`) share: throwaway repositories,
 * running the script under test, and saying what each case found. Importing it
 * drops the caller's repository variables from this process, which would
 * otherwise turn a suite's git toward the caller's repository.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import url from "node:url";

/** The repository this file stands in. */
export const TEMPLATE_ROOT = path.dirname(path.dirname(url.fileURLToPath(import.meta.url)));

for (const key of Object.keys(process.env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|PREFIX)$/iu.test(key)) Reflect.deleteProperty(process.env, key);

/** This process's environment with an identity to commit as, which a runner lacks. */
export const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "test", GIT_COMMITTER_EMAIL: "test@example.invalid" };

/** The settings of a fixture that a script under test commits in with its own environment. */
const IDENTITY = { "user.email": "test@example.invalid", "user.name": "test", "commit.gpgsign": "false" };

const CLEANUP_TRIES = 20;
const CLEANUP_PAUSE_MS = 250;

/**
 * The one place this file starts git.
 * @param {string[]} args
 * @param {import("node:child_process").ExecFileSyncOptions} options
 */
// eslint-disable-next-line sonarjs/no-os-command-from-path -- git is found on PATH, as the tools under test find it
const runGit = (args, options) => execFileSync("git", args, options);

/**
 * The value that follows a flag on the command line, or `fallback` where the flag is absent.
 * @param {string} name
 * @param {string} fallback
 * @returns {string}
 */
export const option = (name, fallback) => (process.argv.includes(name) ? /** @type {string} */ (process.argv[process.argv.indexOf(name) + 1]) : fallback);

/**
 * A path the way Git Bash writes it: `/c/dir/...` for a Windows drive.
 * @param {string} p
 * @returns {string}
 */
export const posix = (p) => (process.platform === "win32" ? `/${p.charAt(0).toLowerCase()}${p.slice(2).replaceAll("\\", "/")}` : p);

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
export const sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

/**
 * A new directory of the suite's own under the OS temp directory.
 * @param {string} prefix
 * @returns {string}
 */
export const scratchDir = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

/**
 * Removes a scratch directory, waiting out a process that was still exiting and may hold it for a moment.
 * @param {string} dir
 */
export async function removeScratch(dir) {
  for (let n = 0; n < CLEANUP_TRIES; n++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      break;
    } catch {
      await sleep(CLEANUP_PAUSE_MS);
    }
  }
}

/**
 * Writes `content` at `rel` under `root`, creating its directories.
 * @param {string} root
 * @param {string} rel
 * @param {string | NodeJS.ArrayBufferView} content
 */
export function put(root, rel, content) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
}

/**
 * Runs git with `GIT_ENV` and answers what it printed, trimmed.
 * @param {string} cwd
 * @param {string[]} args
 * @param {string} [input]
 * @returns {string}
 */
export const git = (cwd, args, input) => runGit(args, { cwd, input, env: GIT_ENV, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).toString().trim();

/**
 * Makes `dir` a repository on `main` with the settings given.
 * @param {string} dir
 * @param {Record<string, string>} [settings]
 */
export function initRepo(dir, settings = IDENTITY) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  for (const [key, value] of Object.entries(settings)) git(dir, ["config", key, value]);
}

/**
 * Commits the whole working tree and returns the new commit's sha.
 * @param {string} root
 * @param {string} message
 * @param {string[]} [extra]  further arguments of `git commit`
 * @returns {string}
 */
export function commitAll(root, message, extra = []) {
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "--no-verify", ...extra, "-m", message]);
  return git(root, ["rev-parse", "HEAD"]);
}

/**
 * A bare remote and a clone of it on `main`, the clone with the settings given.
 * @param {string} remote
 * @param {string} work
 * @param {Record<string, string>} [settings]
 * @param {NodeJS.ProcessEnv} [env]
 */
export function cloneOfBare(remote, work, settings = {}, env = process.env) {
  fs.mkdirSync(path.dirname(work), { recursive: true });
  runGit(["init", "-q", "--bare", "-b", "main", remote], { env });
  runGit(["clone", "-q", remote, work], { stdio: "ignore", env });
  runGit(["checkout", "-q", "-B", "main"], { cwd: work, stdio: "ignore", env });
  for (const [key, value] of Object.entries(settings)) runGit(["config", key, value], { cwd: work, env });
}

/**
 * Runs a script under this Node to its end; `out` is both its streams.
 * @param {string} script
 * @param {string[]} args
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, input?: string }} [options]
 */
export function node(script, args, options = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { ...options, encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}

/**
 * This process's environment as the Claude session named runs in it, or as no session at all.
 * @param {string | null} session
 * @returns {NodeJS.ProcessEnv}
 */
export function sessionEnv(session) {
  const env = { ...process.env };
  delete env["CLAUDE_CODE_SESSION_ID"];
  if (session) env["CLAUDE_CODE_SESSION_ID"] = session;
  return env;
}

/**
 * What a hook printed, read as JSON; null where it is none, which the case's own checks judge.
 * @param {string} text
 * @returns {unknown}
 */
export function jsonOf(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * What a PreToolUse hook's answer decided. No decision is a pass.
 * @param {unknown} json
 */
export function decided(json) {
  const out = /** @type {{ hookSpecificOutput?: Record<string, unknown> } | null} */ (json)?.hookSpecificOutput;
  return { denied: out?.["permissionDecision"] === "deny", reason: out?.["permissionDecisionReason"] ?? "", event: out?.["hookEventName"] };
}

/**
 * What a run did other than the case says: its exit status, and each pattern its
 * stdout or stderr lacks (`out`, `err`) or carries (`notOut`, `notErr`).
 * @param {{ status: number | null, stdout: string, stderr: string }} r
 * @param {{ status: number, out?: RegExp[], err?: RegExp[], notOut?: RegExp[], notErr?: RegExp[] }} want
 * @returns {string[]}
 */
export function runProblems(r, want) {
  const problems = [];
  if (r.status !== want.status) problems.push(`exited ${r.status}, expected ${want.status}`);
  for (const [stream, text, expected, forbidden] of /** @type {const} */ ([
    ["stdout", r.stdout, want.out ?? [], want.notOut ?? []],
    ["stderr", r.stderr, want.err ?? [], want.notErr ?? []],
  ])) {
    for (const re of expected) if (!re.test(text)) problems.push(`${stream} does not match ${re}`);
    for (const re of forbidden) if (re.test(text)) problems.push(`${stream} matches ${re}`);
  }
  return problems;
}

/**
 * Both streams of a run, to follow its problems.
 * @param {{ stdout: string, stderr: string }} r
 * @returns {string[]}
 */
export const said = (r) => [`stdout: ${r.stdout.trim() || "(empty)"}`, `stderr: ${r.stderr.trim() || "(empty)"}`];

/**
 * Runs one case over the list of its problems, names it and answers whether it held.
 * A case that throws is that case's failure, and the cases after it still run.
 * @param {string} name
 * @param {(problems: string[]) => unknown} body
 * @param {number} [depth]  lines of a thrown error's stack to show
 * @returns {Promise<boolean>}
 */
export async function runCase(name, body, depth = Infinity) {
  /** @type {string[]} */
  const problems = [];
  try {
    await body(problems);
  } catch (error) {
    const told = error instanceof Error ? error.stack ?? error.message : String(error);
    problems.push(`threw: ${told.split("\n").slice(0, depth).join("\n  ")}`);
  }
  console.log(problems.length ? `FAIL ${name}\n  ${problems.join("\n  ")}` : `ok   ${name}`);
  return problems.length === 0;
}

/**
 * Runs a table of cases in turn and answers whether each held.
 * @template {{ name: string }} T
 * @param {T[]} cases
 * @param {(testCase: T, problems: string[], index: number) => unknown} run
 * @param {number} [depth]  as `runCase` takes it
 * @returns {Promise<boolean[]>}
 */
export async function runCases(cases, run, depth = 4) {
  const results = [];
  for (const [index, testCase] of cases.entries()) results.push(await runCase(testCase.name, (problems) => run(testCase, problems, index), depth));
  return results;
}

/**
 * A check that is a case of its own: named, said at once and added to `results`.
 * @param {boolean[]} results
 */
export const checking = (results) => (/** @type {string} */ name, /** @type {unknown} */ ok, detail = "") => {
  results.push(Boolean(ok));
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` — ${detail}`}`);
};

/**
 * Prints the suite's closing line and exits 1 where a case failed.
 * @param {string} suite
 * @param {boolean[]} results
 * @param {string} [subject]  the path under test, shown from the repository where it stands in it
 */
export function closing(suite, results, subject) {
  const failed = results.filter((ok) => !ok).length;
  let against = "";
  if (subject) {
    const shown = path.relative(TEMPLATE_ROOT, subject);
    against = ` against ${!shown || shown.startsWith("..") ? subject : shown}`;
  }
  console.log(`${suite}: ${results.length} case${results.length === 1 ? "" : "s"}${against}, ${failed} failed`);
  if (failed) process.exit(1);
}
