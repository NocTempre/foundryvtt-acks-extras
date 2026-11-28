/**
 * Runs the live walks in this directory, one after another, on the shared seats,
 * and records each walk's result for the release gate.
 *
 *   node tools/live/run.mjs             every walk, in name order
 *   node tools/live/run.mjs markets     the named walks, in the order given
 *   node tools/live/run.mjs --attach    walks that keep the seats' pages open (batch mode)
 *   node tools/live/run.mjs --fresh     walks that launch a fresh browser each (today's mode)
 *   node tools/live/run.mjs --refresh-every <n>   with --attach, load each page again every n walks
 *   node tools/live/run.mjs --list      each walk's recorded state, its age, and
 *                                       whether the record is current
 *   node tools/live/run.mjs --classify <walk> <T-id> <defect|world-state|stale-walk|environment>
 *                                       puts a bug-ledger row on the walk's
 *                                       recorded attempt
 *
 * A walk is a child of this process with its environment (`_env.mjs` lists the
 * variables). Its whole output goes to a log under `logDir()`; the console gets
 * its section headings and its PASS, FAIL, GAP, SKIP, WALK END, WALK BLOCKED and
 * WALK ERROR lines with the detail cut off, because the detail can hold figures
 * a world imported from a book and a console transcript gets quoted where a log
 * does not. A walk that closes with a `== summary ==` section listing its
 * checks again has them counted and shown once, from the inline lines.
 *
 * The result file. After each walk the runner records its attempt in
 * `aia-tmp/live/walk-results.json` through `tools/walk-results.mjs`, which owns
 * the schema and decides the walk's state from its whole output (stdout and
 * stderr together) and how it ended: passed, stopped, blocked, errored or
 * failed. The entry carries the runtime tree id at the walk's start and end and
 * the walk file's blob id, so a later edit marks the result stale. The record is
 * always of the working tree, and the latest attempt replaces the earlier one.
 * A run that restricts what a walk covers records `partial` with the variables
 * that did it (`PARTIAL_VARS`), taken from the runner's own environment for every
 * walk in the run: a variable one walk ignores still marks the others, because
 * a subset taken for the whole is the error that costs more. A run that never
 * started a walk (an unknown name, busy seats) records nothing.
 *
 * Classifying. `--classify` reads the bug ledger CSV named by `ACKS_BUG_LEDGER`
 * (the machine's TEST_ENVIRONMENT.md sets it; the file lives outside the
 * repository) and takes only the row asked for, whose status must be new,
 * claimed or deferred. It prints that row's id and status and nothing else of
 * the ledger.
 *
 * Exit codes. A run exits 0 only when every walk it ran reduced to `passed`, so
 * a walk that stopped short, was blocked or errored reads red even though it
 * exited 0 and printed no FAIL; 1 when any walk did not; 2 names a walk that
 * does not exist, a usage error, or a refused `--classify`; 3 says a browser
 * already answers on a seat's port; 4 says a result could not be recorded; 5
 * says the landing lease stayed held past the wait, so that walk and the ones
 * after it were not started. A GAP
 * line is a check that failed the way a ROADMAP row says it does: it is counted,
 * and it does not make the walk red. Two walks never run at once: each takes
 * both seats, and a driver started while another holds a port attaches to the
 * first walk's browser instead of its own, so the runner refuses to start a walk
 * while either port answers. `--list` exits 0.
 *
 * Batch mode (`--attach`; `_batch.mjs` is the reference). The runner launches the
 * seats' browsers itself and keeps their pages open for the batch, and a walk's
 * `connect()` attaches to the page for its seat (`ACKS_ATTACH`, set for each walk)
 * instead of launching a browser, so the page load and the library warm are paid
 * once. A walk's `close()` leaves the page with no window open and no combat
 * viewed. A page is loaded again every `--refresh-every` walks (10), after a walk
 * that did not pass or wrote a console error or an uncaught exception to the
 * page, when the runtime tree id changed under it, and when it is not ready as
 * its user. A walk that names the Player seat's port gets a Player page; one
 * that does not has none joined. A walk whose first lines say
 * `// fresh-page: <reason>` runs with every seat closed and launches its own, as
 * does one that names neither seat's port. `connect()` in a walk that asks for a
 * kept user on another port is an error that names the declaration it needs. A
 * run of one named walk launches fresh unless `--attach` is given.
 *
 * The landing lease. Each walk runs holding the repository's landing lease
 * (`.claude/skills/acks-commit/lease.mjs`, the one `acks-commit` and
 * `acks-branch land` hold from their gate to their commit), taken before the
 * walk's runtime tree id at its start and given up after the id at its end, on
 * a pass, a failure, a throw and a signal. It is one lease for each walk, never
 * one for a batch, so a landing goes in between two walks, and no landing or
 * commit moves the tree during a walk. A lease another run holds is waited for,
 * the holder named, for `LEASE_WAIT_MS`; past that the walk is not started,
 * nothing is recorded and the runner exits 5. Nothing skips the lease.
 * `--list` and `--classify` take none. `ACKS_WALK_LEASE_WAIT_MS`,
 * `ACKS_WALK_LEASE_BEAT_MS` and `ACKS_WALK_LEASE_YIELD_MS` set the wait, the
 * heartbeat and the pause between two walks (`LEASE_YIELD_MS`, in which a run
 * waiting for the lease takes its turn) for a test of the runner to shorten.
 *
 * The running marker. While a walk runs, the runner keeps
 * `aia-tmp/live/running/<pid>.json` (`walk`, `session`, `host`, `ports`,
 * `startedAt`, `pid`) for the session board, which reads it to show which
 * server a walk is on. `host` is the host of `CAPTURE_ORIGIN` (null when it is
 * unset) and `session` the Claude Code session id. The marker is removed when
 * the walk ends, on a throw and on a signal; a crash leaves a file whose pid is
 * dead, which the board ignores. The same two keys ride the walk's recorded
 * attempt as `host` and `session`.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { acquire, BEAT_MS, holds } from "../../.claude/skills/acks-commit/lease.mjs";
import { logDir, PORTS, ROOT, version } from "./_env.mjs";
import {
  CLASSES, CLASSIFIED_STATUSES, SMOKE_WALK, evaluate, readResults, recordAttempt, recordClassification, reduce, runtimeTree, walkBlob,
} from "../walk-results.mjs";

/**
 * The environment variables that make a walk cover less than it holds, each
 * with the test that says the runner's environment has narrowed it. A run that
 * trips one records `partial: <names>`, which the release preflight refuses.
 */
const PARTIAL_VARS = [
  ["STAGE", (v) => Boolean(v)],
  ["WALK_PLAN", (v) => Boolean(v)],
  ["FIXTURE_OWN", (v) => Boolean(v)],
  ["ONLY_FIXES", (v) => v === "1"],
  ["ROWS", (v) => Boolean(v) && v !== "all"],
  ["TAKEOVER", (v) => Boolean(v)],
];

/** The reason a run is partial, from the runner's environment: the narrowing variables set, or false. */
function partialReason(env = process.env) {
  const set = PARTIAL_VARS.filter(([name, test]) => test(env[name])).map(([name]) => name);
  return set.length ? `restricted by ${set.join(", ")}` : false;
}

/** True when something already answers CDP on the port: another walk's browser, or a peer session's. */
const portBusy = (port) => new Promise((resolve) => {
  const req = http.get({ host: "127.0.0.1", port, path: "/json/version", timeout: 1500 }, (res) => { res.resume(); resolve(true); });
  req.on("error", () => resolve(false));
  req.on("timeout", () => { req.destroy(); resolve(false); });
});

const here = path.dirname(fileURLToPath(import.meta.url));

/** Whether a run of more than one walk keeps the seats' pages open when no flag says. Off until the batch mode has been proved on a run. */
const ATTACH_DEFAULT = false;
const all = fs.readdirSync(here)
  // perf-leads is a timing script (PERF_LEADS=1), not a gating walk: it is never listed or run here.
  .filter((f) => f.endsWith(".mjs") && !f.startsWith("_") && f !== "run.mjs" && f !== "perf-leads.mjs")
  .map((f) => f.slice(0, -4))
  .sort();

const stamp = new Date().toISOString().replace(/[-:]/gu, "").replace(/\..*$/u, "").replace("T", "-");
const HEADLINE = /^(PASS|FAIL|GAP|SKIP|WALK ERROR|WALK END|WALK BLOCKED|== )/u;
// The detail is everything from the first run of two spaces before a brace or bracket.
const stripDetail = (line) => line.replace(/\s{2,}[[{].*$/u, "");

// -- --list -----------------------------------------------------------------

/** "5m", "3h", "2d": how long ago an ISO time was. */
function ageOf(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "?";
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m`;
  if (m < 60 * 48) return `${Math.floor(m / 60)}h`;
  return `${Math.floor(m / 1440)}d`;
}

/** The paths that differ between two runtime tree ids. */
function diffPaths(a, b) {
  const r = spawnSync("git", ["diff-tree", "-r", "--name-only", a, b], { cwd: ROOT, encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
}

function list() {
  const read = readResults(ROOT);
  const { tree } = runtimeTree(ROOT);
  const walkBlobs = Object.fromEntries(all.map((n) => [n, walkBlob(ROOT, n)]));
  // The listing judges as the release gate does: an attempt since the last
  // release is current, and the smoke walk is held to the runtime tree.
  const tag = spawnSync("git", ["describe", "--tags", "--abbrev=0", "--match", "v*"], { cwd: ROOT, encoding: "utf8" });
  const at = tag.status === 0 ? spawnSync("git", ["log", "-1", "--format=%cI", tag.stdout.trim()], { cwd: ROOT, encoding: "utf8" }).stdout.trim() : "";
  const since = at || "1970-01-01T00:00:00Z";
  const verdicts = evaluate({ data: read.data, required: all, tree, walkBlobs, version: version(), diffPaths, since, treeBound: [SMOKE_WALK] });
  if (read.error) console.log(`result file: ${read.error}`);
  const width = Math.max(...all.map((n) => n.length), 4);
  for (const v of verdicts) {
    const e = read.data?.walks?.[v.walk];
    const age = e ? ageOf(e.endedAt) : "-";
    console.log(`${v.walk.padEnd(width)}  ${String(v.state).padEnd(8)}  ${age.padStart(4)}  ${v.ok ? "ok" : "not ok"}: ${v.why}`);
  }
  process.exit(0);
}

// -- --classify -------------------------------------------------------------

/** Splits one CSV record into fields, honouring quotes and doubled quotes; an unbalanced quote runs to the record's end. */
function csvFields(text) {
  const fields = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === "\"" && text[i + 1] === "\"") { cur += "\""; i++; }
      else if (ch === "\"") quoted = false;
      else cur += ch;
    } else if (ch === "\"") quoted = true;
    else if (ch === ",") { fields.push(cur); cur = ""; }
    else cur += ch;
  }
  fields.push(cur);
  return fields;
}

/**
 * The status of ledger row `id`, read from the CSV at `file`: `{ status }`, or
 * `{ error }` naming why not. A row starts at a line whose first field is a
 * ticket id, so a malformed row elsewhere in the file cannot swallow the one
 * asked for; only that row's record is parsed, and nothing else is returned.
 */
function ledgerStatus(file, id) {
  const lines = fs.readFileSync(file, "utf8").replace(/^﻿/u, "").split(/\r?\n/u);
  const header = csvFields(lines[0] ?? "").map((h) => h.trim().toLowerCase());
  const idCol = header.indexOf("id");
  const statusCol = header.indexOf("status");
  if (idCol !== 0 || statusCol < 0) return { error: "the ledger's header has no leading id column and a status column" };
  const starts = [];
  lines.forEach((line, i) => { if (/^"?T-\d{4,}"?,/u.test(line)) starts.push(i); });
  const hits = [];
  starts.forEach((start, n) => {
    if (csvFields(lines[start])[0].trim() !== id) return;
    const end = n + 1 < starts.length ? starts[n + 1] : lines.length;
    hits.push(lines.slice(start, end).join("\n"));
  });
  if (!hits.length) return { error: `no ledger row ${id}` };
  if (hits.length > 1) return { error: `ledger row ${id} appears ${hits.length} times` };
  const status = (csvFields(hits[0])[statusCol] ?? "").trim().toLowerCase();
  return status ? { status } : { error: `ledger row ${id} has no readable status` };
}

function classify(args) {
  const [walk, row, as, ...rest] = args;
  const refuse = (msg) => { console.error(`classify: ${msg}`); process.exit(2); };
  if (!walk || !row || !as || rest.length) refuse(`usage: --classify <walk> <T-id> <${CLASSES.join("|")}>`);
  if (!all.includes(walk)) refuse(`no such walk: ${walk}`);
  if (!CLASSES.includes(as)) refuse(`"${as}" is not one of ${CLASSES.join(", ")}`);
  if (!/^T-\d{4,}$/u.test(row)) refuse(`"${row}" is not a ledger row id`);
  const file = process.env.ACKS_BUG_LEDGER;
  if (!file) refuse("ACKS_BUG_LEDGER is not set: the machine's TEST_ENVIRONMENT.md names the bug ledger CSV");
  if (!fs.existsSync(file)) refuse("ACKS_BUG_LEDGER names a file that does not exist");
  const found = ledgerStatus(file, row);
  if (found.error) refuse(found.error);
  if (!CLASSIFIED_STATUSES.includes(found.status)) refuse(`row ${row} is ${found.status}; only a ${CLASSIFIED_STATUSES.join(", ")} row classifies a walk`);
  try {
    recordClassification(ROOT, walk, { row, as, status: found.status, version: version() });
  } catch (e) {
    refuse(e.message);
  }
  console.log(`classified ${walk} as ${as}: row ${row} (${found.status}), v${version()}`);
  process.exit(0);
}

// -- the landing lease --------------------------------------------------------

/** How long a walk waits for a lease another run holds before it is not started. */
const LEASE_WAIT_MS = 60 * 60_000;

/**
 * How long the runner stands aside after a walk before it asks for the lease
 * again. A run waiting for the lease looks again every two seconds, so a lease
 * given up and asked for in the same moment is never seen free, and a landing
 * would wait out the whole batch.
 */
const LEASE_YIELD_MS = 2500;

/** A millisecond figure from the environment, or `fallback`; a bad figure is a usage error. */
function msFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) { console.error(`${name} takes a number of milliseconds`); process.exit(2); }
  return n;
}

/** The repository's common git directory, where the lease file lives. */
function commonGitDir() {
  const r = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0 || !r.stdout.trim()) {
    console.error(`cannot find the git directory, so no walk was started: ${(r.stderr || r.error?.message || "").trim()}`);
    process.exit(4);
  }
  return path.resolve(ROOT, r.stdout.trim());
}

/** A lease holder as a waiter reads it: the session short id, the time since, and what it is for. */
const holderName = (held) => `${held?.session ? `session ${String(held.session).slice(0, 8)}` : "another run"}${held?.since ? `, since ${new Date(held.since).toTimeString().slice(0, 8)}` : ""}${held?.change ? `, for ${held.change}` : ""}`;

/** The lease and the walk's child that a signal or an exit must give up. */
const live = { lease: null, child: null, keeper: null };

/** The running marker's path while a walk runs, null otherwise; a signal or an exit removes it too. */
let markerFile = null;
/** The host of the server the walks drive (`CAPTURE_ORIGIN`), or null when it is unset or not a URL. */
function originHost() {
  try { return new URL(process.env.CAPTURE_ORIGIN).host; } catch { return null; }
}

/** Writes this run's running marker for `name`; a marker that cannot be written is skipped, never fatal. */
function markRunning(name, startedAt) {
  const file = path.join(ROOT, "aia-tmp", "live", "running", `${process.pid}.json`);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ walk: name, session: process.env.CLAUDE_CODE_SESSION_ID || null, host: originHost(), ports: { gm: PORTS.gm, player: PORTS.player }, startedAt, pid: process.pid })}\n`);
    markerFile = file;
  } catch { markerFile = null; }
}

/** Removes the running marker. Safe to call twice. */
function unmarkRunning() {
  if (markerFile) fs.rmSync(markerFile, { force: true });
  markerFile = null;
}

/** Give up what this process holds: the walk's child, then the lease. Safe to call twice. */
function letGo() {
  live.child?.kill();
  live.child = null;
  try { unmarkRunning(); } catch { /* the board ignores a marker whose pid is gone */ }
  live.keeper?.closeAll();
  live.keeper = null;
  live.lease?.stop();
  live.lease = null;
}

process.on("exit", letGo);
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { letGo(); process.exit(128 + (({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 })[sig])); });

// -- a run ------------------------------------------------------------------

function runWalk(name, log) {
  return new Promise((resolve) => {
    const out = fs.createWriteStream(log);
    const lines = [];
    const skip = { count: 0 };
    const carry = { stdout: "", stderr: "" };
    let summary = false;
    let settled = false;
    const onLine = (line) => {
      out.write(`${line}\n`);
      lines.push(line);
      if (!HEADLINE.test(line)) return;
      // A walk's closing summary lists its checks again; the console took each one inline.
      if (/^==\s+summary\s+==/iu.test(line)) summary = true;
      else if (summary && /^(PASS|FAIL|GAP|SKIP)/u.test(line)) return;
      if (line.startsWith("SKIP")) skip.count += 1;
      console.log(stripDetail(line));
    };
    const feed = (key, chunk) => {
      carry[key] += chunk.toString("utf8");
      const parts = carry[key].split(/\r?\n/u);
      carry[key] = parts.pop();
      for (const line of parts) onLine(line);
    };
    const finish = (exit, signal) => {
      if (settled) return;
      settled = true;
      live.child = null;
      for (const key of ["stdout", "stderr"]) if (carry[key]) onLine(carry[key]);
      out.write(`exit: ${exit}${signal ? ` (signal ${signal})` : ""}\n`);
      out.end(() => resolve({ lines, skip: skip.count, exit, signal: signal ?? null }));
    };
    const child = spawn(process.execPath, [path.join(here, `${name}.mjs`)], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    live.child = child;
    child.stdout.on("data", (chunk) => feed("stdout", chunk));
    child.stderr.on("data", (chunk) => feed("stderr", chunk));
    child.on("error", (e) => { onLine(`WALK ERROR: could not start: ${e.message}`); finish(null, null); });
    child.on("close", (code, signal) => finish(code, signal));
  });
}

async function main(walks, { attach = false, refreshEvery = 10 } = {}) {
  const dir = logDir();
  let keeper = null;
  if (attach) {
    const { SeatKeeper, LIBRARY_READY } = await import("./_batch.mjs");
    const { launchSeat, bootLine } = await import("./_capture.mjs");
    const { seats } = await import("./_env.mjs");
    let machine;
    try { machine = seats(); } catch (e) { console.error(e.message); process.exit(2); }
    keeper = new SeatKeeper({
      seats: [{ name: "gm", port: PORTS.gm, user: machine.gm }, { name: "player", port: PORTS.player, user: machine.player }],
      launch: (def) => launchSeat({ browser: machine.browser, origin: machine.origin, user: def.user, port: def.port }),
      settle: (handle) => handle.evaluate(LIBRARY_READY, 150_000).catch(() => {}),
      refreshEvery,
      bootLine,
      log: (line) => console.log(line),
    });
    live.keeper = keeper;
  }
  const batchStarted = Date.now();
  const results = [];
  let unrecorded = false;
  const gitDir = commonGitDir();
  const waitMs = msFromEnv("ACKS_WALK_LEASE_WAIT_MS", LEASE_WAIT_MS);
  const beatMs = msFromEnv("ACKS_WALK_LEASE_BEAT_MS", BEAT_MS);
  const yieldMs = msFromEnv("ACKS_WALK_LEASE_YIELD_MS", LEASE_YIELD_MS);
  const session = process.env.CLAUDE_CODE_SESSION_ID ?? null;
  for (const [index, name] of walks.entries()) {
    if (index > 0) await new Promise((r) => setTimeout(r, yieldMs));
    // One lease for each walk, taken before its tree id and given up after the closing one.
    let last = null;
    const lease = await acquire(gitDir, { session, change: `walk:${name}` }, {
      waitMs,
      beatMs,
      onWait: (held) => {
        last = held;
        console.log(`the landing lease is held by ${holderName(held)}; ${name} waits ${Math.round(waitMs / 60_000)} minute(s) at most`);
      },
    });
    if (!lease) {
      console.error(`the landing lease is still held by ${holderName(last)}; ${walks.slice(index).join(", ")} not started, nothing recorded for them`);
      console.log(`live walks: ${results.map((r) => `${r.name} ${r.state}${r.partial ? " (partial)" : ""}`).join(", ") || "none run"} -- ${walks.length - index} not started, lease held`);
      process.exit(5);
    }
    if (lease.waitedMs >= 1000) console.log(`took the landing lease after ${Math.round(lease.waitedMs / 1000)}s`);
    live.lease = lease;
    try {
      await walkOne(name, dir, results, () => { unrecorded = true; }, () => holds(gitDir, lease.token), keeper);
    } finally {
      lease.stop();
      live.lease = null;
    }
  }
  const shown = results.map((r) => `${r.name} ${r.state}${r.partial ? " (partial)" : ""}`).join(", ");
  const bad = results.filter((r) => r.state !== "passed");
  console.log(`live walks: ${shown || "none run"}${bad.length ? ` -- ${bad.length} not passed` : ""}`);
  console.log(`batch: ${results.length} walk(s) in ${Math.round((Date.now() - batchStarted) / 1000)}s, ${keeper ? "seats kept open" : "a fresh browser for each"}`);
  process.exit(bad.length ? 1 : unrecorded ? 4 : 0);
}

/** One walk, under the lease its caller holds: the seats check, the tree ids around it, its run and its record. */
async function walkOne(name, dir, results, markUnrecorded, stillHeld, keeper = null) {
  const busy = [];
  const kept = keeper?.ports() ?? new Set();
  for (const [seat, port] of Object.entries(PORTS)) if (!kept.has(port) && await portBusy(port)) busy.push(`${seat} (port ${port})`);
  if (busy.length) {
    console.error(`seats busy: a browser already answers for ${busy.join(" and ")}; another walk, or a peer session's, holds the seats`);
    process.exit(3);
  }
  let treeStart;
  let blob;
  try {
    treeStart = runtimeTree(ROOT).tree;
    blob = walkBlob(ROOT, name);
  } catch (e) {
    console.error(`cannot take the runtime tree, so ${name} was not started: ${e.message}`);
    process.exit(4);
  }
  const partial = partialReason();
  const log = path.join(dir, `${name}-${stamp}.log`);
  console.log(`== ${name} (log: ${log}) ==`);
  if (keeper) {
    const { seatPlan } = await import("./_batch.mjs");
    const attachTo = await keeper.prepare(seatPlan(fs.readFileSync(path.join(here, `${name}.mjs`), "utf8")), treeStart);
    if (attachTo) process.env.ACKS_ATTACH = JSON.stringify(attachTo);
    else delete process.env.ACKS_ATTACH;
  }
  const startedAt = new Date().toISOString();
  markRunning(name, startedAt);
  let ran;
  try {
    ran = await runWalk(name, log);
  } finally {
    unmarkRunning();
  }
  const endedAt = new Date().toISOString();
  delete process.env.ACKS_ATTACH;
  const { state, tally } = reduce(ran.lines, { exit: ran.exit, signal: ran.signal });
  if (!stillHeld()) console.error(`warning: the landing lease was taken from this run during ${name}; the tree ids around the walk still judge it`);
  try {
    const treeEnd = runtimeTree(ROOT).tree;
    recordAttempt(ROOT, name, { state, tally, exit: ran.exit, signal: ran.signal, treeStart, treeEnd, walkBlob: blob, partial, startedAt, endedAt, host: originHost(), session: process.env.CLAUDE_CODE_SESSION_ID || null });
  } catch (e) {
    markUnrecorded();
    console.error(`result for ${name} not recorded: ${e.message}`);
  }
  if (keeper) for (const m of keeper.after({ passed: state === "passed" })) console.log(`seat ${m.seat}: loads again before the next walk that names it (${m.why})`);
  results.push({ name, state, partial });
  const counts = `${tally.pass} pass, ${tally.fail} fail${tally.gap ? `, ${tally.gap} gap` : ""}${ran.skip ? `, ${ran.skip} skip` : ""}`;
  console.log(`== ${name}: ${state} (${counts}, exit ${ran.exit}${ran.signal ? `, signal ${ran.signal}` : ""}, ${Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000)}s${partial ? `, partial: ${partial}` : ""}) ==`);
}

const argv = process.argv.slice(2);
if (argv[0] === "--list") {
  if (argv.length > 1) { console.error("--list takes no arguments"); process.exit(2); }
  list();
} else if (argv[0] === "--classify") classify(argv.slice(1));
else {
  const { batchOptions } = await import("./_batch.mjs");
  const opts = batchOptions(argv, { attachDefault: ATTACH_DEFAULT });
  if (opts.error) { console.error(opts.error); process.exit(2); }
  const flags = opts.rest.filter((a) => a.startsWith("--"));
  if (flags.length) { console.error(`unknown flag: ${flags.join(", ")} (flags: --list, --classify, --attach, --fresh, --refresh-every)`); process.exit(2); }
  const unknown = opts.rest.filter((n) => !all.includes(n));
  if (unknown.length) {
    console.error(`no such walk: ${unknown.join(", ")} (walks: ${all.join(", ")})`);
    process.exit(2);
  }
  const named = opts.rest.length ? opts.rest : all;
  await main(named, { attach: opts.attach, refreshEvery: opts.refreshEvery });
}
