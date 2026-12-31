/**
 * The Playwright reporter, and the only one that prints: titles, states and a log
 * path, never an error's text, which can hold page text and goes to the log.
 * A spec file is one attempt in the walk-result file (`tools/walk-results.mjs`,
 * named by its path under `tools/e2e` less `.spec.mjs`), each test a line of
 * `runs.jsonl` in the git common directory. The lines reduce to a state as a
 * walk's output does (`reduce`): a thrown `BLOCKED: ` is blocked, a timeout or an
 * interrupt errored, a `test.fail` that fails a gap. A spec file outside `tools/e2e`
 * is core's (`core-run.mjs`): named `core/<file>`, its tests written to `runs.jsonl`
 * alone, since no blob of it is kept here and no attempt file takes it. A run that covers less than
 * the files hold, sets `E2E_DRAFT` or routes files (`E2E_FAULT`) is not recorded.
 * A walk of many steps (`carry-on.mjs`) has each failed step printed as it fails, and its counts at its end with how to
 * play the rest again. One that was asked for a few steps alone is `partly` at best, is not recorded, and ends the run red.
 * A file's tree id is taken when its `beforeAll` ends (`live()`), and again when
 * its last test ends; two that differ make the run stale.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { recordAttempt, reduce, runtimeTree, walkBlob } from "../walk-results.mjs";
import { asked, FAILED, readTold, recordOf } from "./carry-on.mjs";
import { commonGitDir, E2E, hostDir, ROOT } from "./env.mjs";

/** The command-line forms that run fewer tests than the files hold. */
const NARROWED = /^(-g|--grep|--grep-invert|-gv|--last-failed|--only-changed|--shard)(=|$)|:\d+(:\d+)?$/u;
/** Where a run's error text goes, beside its trace directory and apart from it, which a run clears. */
const LOG = path.join(ROOT, "aia-tmp", "e2e", `${hostDir()}.log`);

/** The file the value test reads: one JSON line for each test and each classification. */
export const runsLog = () => path.join(commonGitDir(), "acks-e2e", "runs.jsonl");

/** The id of the harness: every file in `tools/e2e` that is not a spec. */
function harnessId() {
  const hash = crypto.createHash("sha1");
  for (const f of fs.readdirSync(E2E, { recursive: true }).sort()) {
    if (f.endsWith(".mjs") && !f.endsWith(".spec.mjs")) hash.update(`${f}\0${fs.readFileSync(path.join(E2E, f), "utf8").replaceAll("\r\n", "\n")}`);
  }
  return hash.digest("hex");
}

/** @type {(spec: string) => string | null} The id of the guides a spec walks (`walkGuide`), each read as the run finds it; null for a spec that walks none. */
function guideId(spec) {
  const slugs = new Set([...fs.readFileSync(path.join(E2E, `${spec}.spec.mjs`), "utf8").matchAll(/walkGuide\(\w+,\s*"(?<slug>[^"]+)"/gu)].map((m) => m.groups?.["slug"] ?? ""));
  const hash = crypto.createHash("sha256");
  for (const slug of slugs) hash.update(`${slug}\0${fs.readFileSync(path.join(ROOT, "docs", "guides", `${slug}.md`), "utf8").replaceAll("\r\n", "\n")}`);
  return slugs.size ? hash.digest("hex") : null;
}

/** @type {(test: import("@playwright/test/reporter").TestCase) => (import("./carry-on.mjs").Told & { file: string }) | null} What became of each step of a walk of many; null for any other test. */
function stepsOf(test) {
  const file = recordOf(test.id);
  return fs.existsSync(file) ? { ...readTold(file), file } : null;
}

/** @type {(test: import("@playwright/test/reporter").TestCase) => string} What a test came to, as the line a walk would have printed for it. */
function lineOf(test) {
  const r = test.results.at(-1);
  if (test.outcome() === "skipped") return `SKIP ${test.title}`;
  if (test.outcome() === "expected") return `${test.expectedStatus === "failed" ? "GAP" : "PASS"} ${test.title}`;
  const states = stepsOf(test)?.rows.map(({ state }) => state);
  if (states?.includes("failed") !== true && r?.error?.message?.includes("BLOCKED: ")) return `WALK BLOCKED: ${test.title}`;
  return `${["timedOut", "interrupted"].includes(r?.status ?? "") ? "WALK ERROR" : "FAIL"} ${test.title}`;
}

/** @typedef {{ name: string, core: boolean, total: number, done: number, lines: string[], treeStart: string | null, treeEnd: string | null, partly?: boolean }} SpecFile The record of one spec file's run. */

export default class E2eReporter {
  /** @type {Map<string, SpecFile>} */
  files = new Map();

  onBegin(config, suite) {
    this.record = !config.shard && !process.env.E2E_FAULT && !process.env.E2E_DRAFT && !asked() && process.argv.every((a) => !NARROWED.test(a));
    this.at = new Date().toISOString();
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.writeFileSync(LOG, "");
    for (const t of suite.allTests()) this.file(t).total++;
  }

  /** The record of the file a test is in. */
  file(test) {
    const rel = path.relative(E2E, test.location.file).replaceAll("\\", "/");
    const core = rel.startsWith("../") || path.isAbsolute(rel);
    const name = core ? `core/${path.basename(rel).replace(/\.spec\.mjs$/u, "")}` : rel.replace(/\.spec\.mjs$/u, "");
    if (!this.files.has(name)) this.files.set(name, { name, core, total: 0, done: 0, lines: [], treeStart: null, treeEnd: null });
    return this.files.get(name);
  }

  /**
   * @param {import("@playwright/test/reporter").TestCase} test
   * @param {import("@playwright/test/reporter").TestResult} _result
   * @param {import("@playwright/test/reporter").TestStep} step
   */
  onStepEnd(test, _result, step) {
    const f = this.file(test);
    if (step.title.startsWith(FAILED)) console.log(`  ${step.title}`);
    if (this.record && !f.treeStart && step.category === "hook" && step.title.includes("beforeAll")) f.treeStart = runtimeTree(ROOT).tree;
  }

  /**
   * @param {import("@playwright/test/reporter").TestCase} test
   * @param {import("@playwright/test/reporter").TestResult} result
   */
  onTestEnd(test, result) {
    const f = this.file(test);
    const line = lineOf(test);
    f.lines.push(line);
    const state = line.startsWith("GAP") ? "gap" : reduce([line, "WALK END"], { exit: 0 }).state;
    const steps = stepsOf(test);
    if (steps?.asked) f.partly = true;
    console.log(`${(f.partly && state === "passed" ? "partly" : state).padEnd(8)} ${f.name} > ${test.title}`);
    if (steps) {
      const counts = Object.entries(Object.groupBy(steps.rows, (row) => (row.state === "waiting" ? "not reached" : row.state))).map(([what, rows]) => `${rows.length} ${what}`);
      console.log(`  steps: ${counts.join(", ")}`);
      if (steps.rows.some((row) => !["passed", "jumped over"].includes(row.state))) console.log(`  these alone again: E2E_AGAIN=${steps.file}`);
    }
    for (const e of result.errors) fs.appendFileSync(LOG, `${f.name} > ${test.title}\n${e.stack ?? e.message}\n\n`);
    // The seats' consoles and hints the fixture attached (`fixtures.mjs`), beside the failure they belong to.
    for (const a of result.attachments) if (/^(?:console|hint)-/u.test(a.name) && a.body) fs.appendFileSync(LOG, `${f.name} > ${test.title}\n${a.name}\n${a.body.toString("utf8")}\n\n`);
    if (!this.record) return;
    f.treeStart ??= runtimeTree(ROOT).tree;
    fs.mkdirSync(path.dirname(runsLog()), { recursive: true });
    fs.appendFileSync(runsLog(), `${JSON.stringify({ run: this.at, test: `${f.name} > ${test.title}`, state, tree: f.treeStart, spec: f.core ? null : walkBlob(ROOT, f.name), harness: harnessId(), guide: f.core ? null : guideId(f.name), ms: result.duration, ...(f.core ? { coreSha: process.env.CORE_E2E_SHA ?? null, extras: process.env.CORE_E2E_EXTRAS ?? null } : {}), at: new Date().toISOString() })}\n`);
    if (++f.done === f.total) f.treeEnd = runtimeTree(ROOT).tree;
  }

  /** A refusal of the global setup arrives here and never in a test, and no spec file is known by then: it is told and nothing is recorded. */
  onError(error) {
    this.fatal = String(error.message ?? error);
    console.log(`${this.fatal.includes("BLOCKED: ") ? "blocked " : "errored "} before any test, nothing recorded`);
    fs.appendFileSync(LOG, `${this.fatal}\n`);
  }

  onEnd(result) {
    for (const f of this.files.values()) {
      const lines = [...f.lines];
      if (this.fatal && !lines.length) lines.push(this.fatal.includes("BLOCKED: ") ? "WALK BLOCKED: setup" : "WALK ERROR setup");
      const signal = result.status === "interrupted" ? "interrupted" : null;
      const { state, tally } = reduce(signal ? lines : [...lines, "WALK END"], { exit: 0, signal });
      console.log(`${(f.partly && state === "passed" ? "partly" : state).padEnd(8)} ${f.name}${this.record ? "" : " (not recorded)"}`);
      if (!this.record || f.core) continue;
      const tree = f.treeStart ?? f.treeEnd ?? runtimeTree(ROOT).tree;
      const host = new URL(process.env.CAPTURE_ORIGIN || "http://none").host;
      recordAttempt(ROOT, f.name, { state, tally, exit: state === "passed" ? 0 : 1, signal, treeStart: f.treeStart ?? tree, treeEnd: f.treeEnd ?? tree, walkBlob: walkBlob(ROOT, f.name), partial: false, startedAt: this.at, endedAt: new Date().toISOString(), host, session: process.env.CLAUDE_CODE_SESSION_ID || null });
    }
    if (fs.statSync(LOG).size) console.log(`details: ${LOG}`);
    // A few steps of a walk are never a pass of it.
    return [...this.files.values()].some(({ partly }) => partly) && result.status === "passed" ? { status: "failed" } : undefined;
  }
}
