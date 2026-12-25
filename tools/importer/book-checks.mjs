// @ts-check
/**
 * Whether the checks that read the Judge's books ran.
 *
 * A machine without the books still runs every other check and may commit, so
 * a book check that cannot run exits 0. It says so on a line that opens with
 * `MARK`, and whatever ran it gathers those lines: `validate` and `run-tests`
 * end on them, the landing tools repeat them, and a gate writes them beside the
 * id of the tree it passed (`RECORD_PATH`, gitignored). Two readers take that
 * record: the release preflight, which refuses a commit whose book checks did
 * not all run, and `cookbook-inputs.mjs`, which skips a re-read only over a base
 * the check ran on.
 */
import fs from "node:fs";
import path from "node:path";

/** @typedef {{check: string, why: string}} Gap a check that did not run, or the part of one, and why */
/** @typedef {{at: string, notRun: Gap[]}} Gated when a tree passed its gate, and what did not run in it */

/** What opens the line of a check that did not run. */
const MARK = "NOT RUN";
const LINE = new RegExp(String.raw`^${MARK} {2}([^:\n]+): ([^\r\n]*)`, "gmu");

/** The record's path, posix, relative to the root of the tree the gates are run from. */
export const RECORD_PATH = "aia-tmp/live/book-checks.json";
/** Trees the record keeps, the newest. One it has dropped is only read in full again. */
const KEPT = 200;

/**
 * Says that a check, or the named part of one, did not run.
 *
 * @param {string} check with no colon
 * @param {string} why
 */
export function notRun(check, why) {
  console.log(`${MARK}  ${check}: ${why}`);
}

/**
 * The checks an output says did not run.
 *
 * @param {string} output
 * @returns {Gap[]}
 */
export function gapsIn(output) {
  return [...output.matchAll(LINE)].map(([, check = "", why = ""]) => ({ check, why }));
}

/**
 * Ends a run's report on what did not run in it, and warns on the page of a
 * GitHub run. The lines are indented, so `gapsIn` counts none of them again.
 *
 * @param {string} run the run's name
 * @param {string} output everything the run's checks printed
 */
export function reportGaps(run, output) {
  const gaps = gapsIn(output);
  if (!gaps.length) return;
  const head = `${run}: ${gaps.length} book check(s) NOT RUN. They have not passed. They need the books; node tools/local-paths.mjs prints where this machine looks for them`;
  console.log(`\n${head}:\n${gaps.map(({ check, why }) => `  ${check}: ${why}`).join("\n")}`);
  if (process.env["GITHUB_ACTIONS"]) console.log(`::warning title=Book checks not run::${head}: ${gaps.map(({ check }) => check).join(", ")}`);
}

/**
 * The record's trees; none where the file is absent or does not read.
 *
 * @param {string} root
 * @returns {Record<string, Gated>}
 */
function recorded(root) {
  try {
    /** @type {unknown} */
    const data = JSON.parse(fs.readFileSync(path.join(root, RECORD_PATH), "utf8"));
    return /** @type {{trees?: Record<string, Gated>}} */ (data).trees ?? {};
  } catch {
    return {};
  }
}

/**
 * What the gate said of a tree, or null where no gate on this machine passed it.
 *
 * @param {string} root
 * @param {string} tree a git tree id
 * @returns {Gated | null}
 */
export function gatedTree(root, tree) {
  return recorded(root)[tree] ?? null;
}

/**
 * Records a tree whose gate passed with `validate` and the tests in it.
 *
 * @param {string} root
 * @param {string} tree a git tree id
 * @param {Gap[]} gaps
 */
export function recordGate(root, tree, gaps) {
  const { [tree]: _again, ...others } = recorded(root);
  const newest = Object.entries(others).sort(([, a], [, b]) => b.at.localeCompare(a.at)).slice(0, KEPT - 1);
  const file = path.join(root, RECORD_PATH);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const half = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(half, `${JSON.stringify({ trees: { [tree]: { at: new Date().toISOString(), notRun: gaps }, ...Object.fromEntries(newest) } }, null, 1)}\n`);
  fs.renameSync(half, file);
}
