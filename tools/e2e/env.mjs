/**
 * The machine's values and this repository's paths, for the specs. The values
 * come from the environment, which the machine's TEST_ENVIRONMENT.md
 * (LOCAL-ONLY) fills, and nothing else names a server:
 *
 *   CAPTURE_ORIGIN        the test server
 *   SEAT_GM, SEAT_PLAYER  the user name of the Judge's seat and of the player's;
 *                         the second Judge is found by its Assistant role
 *   FIXTURE_OWN           a tag of lowercase letters, digits and dashes: fixtures
 *                         are built and found as `<marker>@<tag>`
 *   E2E_DRAFT             any value: a run that is never recorded
 *   E2E_FAULT             as E2E_DRAFT, and a commit whose scripts, styles and lang the seats load
 *                         in place of the server's (`routeFault`, seat.mjs)
 *   E2E_FAULT_PATHS       with E2E_FAULT, comma-separated pathspecs: only these files go back;
 *                         `<path>=<local file>` serves that file in its place
 *   E2E_SERVE_TREE        any value: the seats load this checkout's files (`routeTree`, seat.mjs)
 *   E2E_AGAIN, E2E_FROM, E2E_TO, E2E_BEFORE
 *                         the steps of a long walk to play alone (`carry-on.mjs`); never a pass, never recorded
 *   CAPTURE_BROWSER       a browser's executable, in place of the machine's Edge
 *
 * This file and `seat.mjs` and `ledger.mjs` import nothing of Playwright, so a
 * script that only needs a path or a ledger loads without it.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The directory the specs live in. */
export const E2E = path.dirname(fileURLToPath(import.meta.url));
/** The repository root, read off this file's location. */
export const ROOT = path.resolve(E2E, "..", "..");

/**
 * Stop a run that cannot judge the surface: the reason lies outside the code
 * under test. The message opens with `BLOCKED: `, which tells it from a failure.
 * @param {string} reason
 * @returns {never}
 */
export function blocked(reason) {
  throw new Error(`BLOCKED: ${reason}`);
}

/**
 * Refuse a run whose command line gives a reporter, which replaces
 * `reporter.mjs` and leaves no record and no details file, whatever script
 * started it. A listing runs no test, and neither does a tool that loads the
 * config without the `test` command. A worker has a command line of its own.
 */
export function keepReporter() {
  const given = process.argv.some((arg) => arg === "--reporter" || arg.startsWith("--reporter="));
  if (process.env.TEST_WORKER_INDEX !== undefined || !given || !process.argv.includes("test") || process.argv.includes("--list")) return;
  throw new Error("--reporter replaces tools/e2e/reporter.mjs, so this run would leave no record. Drop it: the config's reporter prints each test's result. It is for a --list run only.");
}

/** The machine's values. Blocks naming the first variable that is missing. */
export function machine() {
  const need = (name) => process.env[name] || blocked(`${name} is not set: the machine's live-test values are in its TEST_ENVIRONMENT.md`);
  return { origin: new URL(need("CAPTURE_ORIGIN")).origin, judge: need("SEAT_GM"), player: need("SEAT_PLAYER"), own: process.env.FIXTURE_OWN || null };
}

/** The server's host as a directory name, for what a run writes under `aia-tmp/e2e`, so two runs on two servers share none: `none` where `CAPTURE_ORIGIN` is unset. */
export function hostDir() {
  try {
    return new URL(process.env.CAPTURE_ORIGIN).host.replaceAll(/[^a-z0-9.-]/giu, "_");
  } catch {
    return "none";
  }
}

/** The repository's common git directory, which every worktree shares; null where git cannot say. */
export function commonGitDir() {
  try {
    const out = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return out ? path.resolve(ROOT, out) : null;
  } catch {
    return null;
  }
}
