// @ts-check
/**
 * Line coverage of `scripts/` under the unit suites, as c8 counts it: every
 * line of every `.mjs` outside `vendor/`, comments and blanks included, and a
 * file no suite loads counted whole as not run. Playwright walks are not in it.
 *
 *   node tools/coverage/coverage.mjs                  run the suites and report
 *   node tools/coverage/coverage.mjs --added <range>  from the last report, the
 *       code lines the git range added that no suite ran
 *
 * Install once: `npm ci --prefix tools/coverage`. Everything is written under
 * `aia-tmp/coverage/`: `summary.json` (which the session board reads),
 * `measured.json` (each measured file's blob), `lcov.info` and `added.txt`.
 * It holds no threshold and exits with the suites' status.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * @typedef {{ lines: number, covered: number, pct: number }} Count
 * @typedef {Record<string, { lines: { total: number, covered: number } }>} C8Summary
 * @typedef {{ at: string, sha: string, dirty: boolean, changed: number, passed: boolean, seconds: number, total: Count, files: number, unloaded: number, subsystems: Record<string, Count> }} Summary
 */

const HERE = import.meta.dirname;
const ROOT = path.resolve(HERE, "..", "..");
const OUT = "aia-tmp/coverage";
const C8 = path.join(HERE, "node_modules", "c8", "bin", "c8.js");
/** 256 MiB of git's output. */
const BUFFER = 268_435_456;
const SHORT_SHA = 9;
const NAME_WIDTH = 16;
const PERCENT_WIDTH = 5;

/** @param {string} name A file of the report. */
function at(name) {
  return path.join(ROOT, OUT, name);
}

/**
 * Run git from the root and answer what it printed.
 *
 * @param {string[]} args
 * @param {string} [input]
 */
function git(args, input) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", input, maxBuffer: BUFFER }).trimEnd();
}

/**
 * @param {string} name
 * @returns {unknown}
 */
function readJson(name) {
  /** @type {unknown} */
  const value = JSON.parse(fs.readFileSync(at(name), "utf8"));
  return value;
}

/** @param {string} file A path as c8 names it, absolute or from the root. */
function relative(file) {
  return path.relative(ROOT, path.resolve(ROOT, file)).split(path.sep).join("/");
}

/** @param {string} file A path from the root. */
function measurable(file) {
  return file.startsWith("scripts/") && file.endsWith(".mjs") && !file.includes("/vendor/");
}

/**
 * A share of lines as a percentage to one place.
 *
 * @param {number} covered
 * @param {number} lines
 */
function percent(covered, lines) {
  return lines ? Math.round((1000 * covered) / lines) / 10 : 0;
}

/**
 * @param {string} message
 * @returns {never}
 */
function die(message) {
  console.error(`coverage: ${message}`);
  process.exit(2);
}

/**
 * The blob each file has now, so a range is only read against lines that have not moved.
 *
 * @param {string[]} files
 */
function blobsOf(files) {
  const hashes = git(["hash-object", "--stdin-paths"], `${files.join("\n")}\n`).split("\n");
  return new Map(files.map((file, n) => [file, hashes[n] ?? ""]));
}

/** Run the suites under c8, which writes its report into the output folder; answer their status. */
function runSuites() {
  const options = [
    "--all",
    "--src=scripts",
    "--include=scripts/**/*.mjs",
    "--exclude=**/vendor/**",
    "--extension=.mjs",
    "--reporter=json-summary",
    "--reporter=lcovonly",
    `--reports-dir=${OUT}`,
    `--temp-directory=${OUT}/raw`,
    "--merge-async",
  ];
  return spawnSync(process.execPath, [C8, ...options, process.execPath, "tools/run-tests.mjs"], { cwd: ROOT, stdio: "inherit" }).status ?? 1;
}

/** c8's per-file counts, summed by the folder under `scripts/`. */
function summed() {
  const { total: _, ...byFile } = /** @type {C8Summary} */ (readJson("coverage-summary.json"));
  /** @type {Map<string, { lines: number, covered: number }>} */
  const groups = new Map();
  const total = { lines: 0, covered: 0 };
  let unloaded = 0;
  for (const [file, { lines }] of Object.entries(byFile)) {
    const parts = relative(file).split("/");
    const name = (parts.length > 2 ? parts[1] : undefined) ?? "(top level)";
    const group = groups.get(name) ?? { lines: 0, covered: 0 };
    groups.set(name, group);
    for (const sum of [group, total]) {
      sum.lines += lines.total;
      sum.covered += lines.covered;
    }
    if (lines.total && !lines.covered) unloaded++;
  }
  const subsystems = [...groups]
    .map(([name, g]) => /** @type {[string, Count]} */ ([name, { ...g, pct: percent(g.covered, g.lines) }]))
    .sort(([, a], [, b]) => a.pct - b.pct);
  return {
    total: { ...total, pct: percent(total.covered, total.lines) },
    files: Object.keys(byFile).length,
    unloaded,
    subsystems: Object.fromEntries(subsystems),
  };
}

/** @param {Summary} summary */
function print(summary) {
  const row = (/** @type {string} */ name, /** @type {Count} */ count) => {
    console.log(`  ${name.padEnd(NAME_WIDTH)} ${String(count.pct).padStart(PERCENT_WIDTH)}%  ${count.covered} of ${count.lines}`);
  };
  console.log(`\nLine coverage of scripts/ under the unit suites${summary.passed ? "" : " (SOME SUITES FAILED: these figures are short)"}`);
  for (const [name, count] of Object.entries(summary.subsystems)) row(name, count);
  row("total", summary.total);
  const tree = `${summary.sha.slice(0, SHORT_SHA)}${summary.dirty ? " with uncommitted changes in scripts/" : ""}`;
  console.log(`  ${summary.files} files, ${summary.unloaded} run by no suite, ${summary.seconds} s, ${tree}`);
  if (summary.changed) console.log(`  ${summary.changed} file(s) changed while the suites ran: their lines may be miscounted`);
  console.log(`  ${OUT}/summary.json`);
}

/** The blob of every measured file in the working tree as it stands. */
function treeBlobs() {
  return blobsOf(git(["ls-files", "--cached", "--others", "--exclude-standard", "--", "scripts"])
    .split("\n")
    .filter((file) => measurable(file) && fs.existsSync(path.join(ROOT, file))));
}

/** Run the suites, write the report and print it. */
function report() {
  if (!fs.existsSync(C8)) die("c8 is not installed: npm ci --prefix tools/coverage");
  for (const name of ["coverage-summary.json", "lcov.info"]) fs.rmSync(at(name), { force: true });
  const sha = git(["rev-parse", "HEAD"]);
  const dirty = git(["status", "--porcelain", "--", "scripts"]) !== "";
  const before = treeBlobs();

  const started = Date.now();
  const status = runSuites();
  if (!fs.existsSync(at("coverage-summary.json"))) die("c8 wrote no report");

  const seconds = Math.round((Date.now() - started) / 1000);
  // A file written while the suites ran is counted against lines it did not run with.
  const after = treeBlobs();
  const measured = [...before].filter(([file, blob]) => after.get(file) === blob);
  const changed = before.size - measured.length;
  /** @type {Summary} */
  const summary = { at: new Date().toISOString(), sha, dirty: dirty || changed > 0, changed, passed: status === 0, seconds, ...summed() };
  fs.writeFileSync(at("measured.json"), JSON.stringify(Object.fromEntries(measured)));
  fs.writeFileSync(at("summary.json"), `${JSON.stringify(summary, null, 1)}\n`);
  print(summary);
  process.exitCode = status;
}

/**
 * The line numbers of `text` that hold code: not blank, not comment, not punctuation alone.
 *
 * @param {string} text
 */
function codeLines(text) {
  /** @type {Set<number>} */
  const out = new Set();
  let block = false;
  for (const [n, line] of text.split("\n").entries()) {
    let said = line.trim();
    if (block) {
      if (!said.includes("*/")) continue;
      said = said.slice(said.indexOf("*/") + 2).trim();
      block = false;
    }
    said = said.replace(/^(?:\/\*.*?\*\/\s*)+/u, "");
    if (said.startsWith("/*")) block = true;
    else if (said && !said.startsWith("//") && !/^[{}[\]();,]+$/u.test(said)) out.add(n + 1);
  }
  return out;
}

/**
 * `[1,2,3,7]` as `1-3, 7`.
 *
 * @param {number[]} numbers
 */
function ranges(numbers) {
  /** @type {{ from: number, to: number }[]} */
  const out = [];
  for (const n of numbers) {
    const last = out.at(-1);
    if (last && n === last.to + 1) last.to = n;
    else out.push({ from: n, to: n });
  }
  return out.map(({ from, to }) => (from === to ? String(from) : `${from}-${to}`)).join(", ");
}

/**
 * The lines `range` added under `scripts/`, by file, as `git diff` numbers them.
 *
 * @param {string} range
 */
function addedLines(range) {
  /** @type {Map<string, number[]>} */
  const added = new Map();
  let file = "";
  for (const line of git(["diff", "-U0", "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", range, "--", "scripts"]).split("\n")) {
    if (line.startsWith("+++ ")) {
      file = line.startsWith("+++ b/") ? line.slice("+++ b/".length).replace(/\t$/u, "") : "";
      continue;
    }
    const hunk = measurable(file) ? /^@@ \S+ \+(?<from>\d+)(?:,(?<count>\d+))? @@/u.exec(line) : null;
    if (!hunk?.groups) continue;
    const from = Number(hunk.groups["from"]);
    const numbers = added.get(file) ?? [];
    added.set(file, numbers);
    for (let n = from; n < from + Number(hunk.groups["count"] ?? 1); n++) numbers.push(n);
  }
  return added;
}

/** Each file's lines no suite ran, from the last `lcov.info`. */
function unrunLines() {
  /** @type {Map<string, Set<number>>} */
  const unrun = new Map();
  /** @type {Set<number>} */
  let current = new Set();
  for (const line of fs.readFileSync(at("lcov.info"), "utf8").split(/\r?\n/u)) {
    if (line.startsWith("SF:")) {
      current = new Set();
      unrun.set(relative(line.slice("SF:".length)), current);
    }
    const hit = /^DA:(?<line>\d+),0$/u.exec(line);
    if (hit) current.add(Number(hit.groups?.["line"]));
  }
  return unrun;
}

/**
 * List the code lines `range` added that no suite of the last report ran.
 *
 * @param {string} range
 */
function listAdded(range) {
  if (!["summary.json", "measured.json", "lcov.info"].every((name) => fs.existsSync(at(name)))) die("no report yet: node tools/coverage/coverage.mjs");
  const summary = /** @type {Summary} */ (readJson("summary.json"));
  const measured = /** @type {Record<string, string>} */ (readJson("measured.json"));
  const unrun = unrunLines();
  // The range's far end; a bare revision is compared with the working tree.
  const far = range.split(/\.{2,3}/u)[1];
  const tip = far === "" ? "HEAD" : (far ?? "");
  /** @type {string[]} */
  const listed = [];
  /** @type {string[]} */
  const moved = [];
  let code = 0;
  let missed = 0;
  for (const [file, numbers] of addedLines(range)) {
    const blob = tip ? git(["rev-parse", `${tip}:${file}`]) : blobsOf([file]).get(file);
    if (measured[file] !== blob) {
      moved.push(file);
      continue;
    }
    const lines = codeLines(tip ? git(["cat-file", "blob", `${tip}:${file}`]) : fs.readFileSync(path.join(ROOT, file), "utf8"));
    const written = numbers.filter((n) => lines.has(n));
    const not = written.filter((n) => unrun.get(file)?.has(n));
    code += written.length;
    missed += not.length;
    if (not.length) listed.push(`  ${file}: ${ranges(not)}`);
  }
  const measuredOn = `report of ${summary.at.slice(0, "YYYY-MM-DD".length)}, ${summary.sha.slice(0, SHORT_SHA)}`;
  const out = [`${missed} of ${code} code lines added under scripts/ by ${range} were run by no suite (${measuredOn})`, ...listed];
  if (moved.length) out.push(`Not counted, changed since the report (run it again): ${moved.join(", ")}`);
  fs.writeFileSync(at("added.txt"), `${out.join("\n")}\n`);
  console.log(out.join("\n"));
}

const [flag, range, ...rest] = process.argv.slice(2);
if (flag === undefined) report();
else if (flag === "--added" && range !== undefined && !rest.length) listAdded(range);
else die("usage: node tools/coverage/coverage.mjs [--added <range>]");
