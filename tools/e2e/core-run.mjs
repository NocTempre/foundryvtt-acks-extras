/**
 * Core's own Playwright specs, run on a node's clean world:
 * `CAPTURE_ORIGIN=http://<node>:30000 node tools/e2e/core-run.mjs [--ref <ref>]`.
 * Core's `resetWorld` empties its world, so the run switches the node to the
 * disposable world, once nobody is seated, and back to the corpus one in a
 * `finally`. A first pass runs with acks-extras on; its red tests rerun
 * (`--last-failed`) with extras off: red in both is core's or the environment's.
 * Red only with extras on reruns alone with extras on, on a fresh seed: red again
 * is ours; green is ORDER, a red test before it having restarted the worker.
 * `E2E_WORLD_CMD` is the world-switch command
 * template (`{host}`, `{mode}` clean|test, `{extras}` on|off, `{ref}`), held by
 * the machine's TEST_ENVIRONMENT.md, "The clean world"; `CORE_REPO` names core's checkout.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { blocked, hostDir, ROOT } from "./env.mjs";

/** The core ref whose specs run by default: the release the nodes serve. */
export const CORE_REF = "release-14.2.0";
/** What of core's tree the specs import: its e2e tree, the helper script, the system manifest and the migration sources `boot.spec` reads. */
const ARCHIVE_PATHS = ["e2e", "scripts/common.mjs", "src/system.json", "src/module/migration"];
/** A spec file that calls this needs the system's `schema-version.mjs` served. */
const NEEDS_SCHEMA_VERSION = /\b(reloadWorld|migrateWorldFrom)\b/u;
/** Core tests this module fails by a ruling, by name: each is printed BY DESIGN with the ruling, not as ours. */
const BY_DESIGN = { "core/status-effects > the token HUD offers the ACKS Conditions and the kept core effects only": "the module's own statuses are on the HUD (docs/lib/DECISIONS.md, 2026-11-25 \"A condition's name, icon and id are the system's\")", "core/armor-class > equipping a Heavy Helmet keeps the AC of armor and shield, in any item order": "a shield gives no AC without the Weapon & Shield style (docs/equipment/DECISIONS.md, 2026-11-24 \"Armour class is the system's sum\")" };
/** Where the exports are unpacked, inside this tree so `@playwright/test` resolves to this tree's copy. Ignored by git. */
const EXPORTS = path.join(ROOT, "aia-tmp", "core-e2e");

/** Core's checkout: `CORE_REPO`, else the family's usual place. Read through git objects only. */
const coreRepo = () => process.env.CORE_REPO || "C:/Proj/foundryvtt-acks-core";
const git = (...args) => execFileSync("git", ["-C", coreRepo(), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** The commit a core ref names. Throws where the checkout does not hold it. */
export const resolveRef = (ref = CORE_REF) => git("rev-parse", "--verify", `${ref}^{commit}`);

/** Unpack core's specs and what they import at `sha` into `aia-tmp/core-e2e/<sha>`, once a commit (a completion marker), and return the directory. */
export function extractCore(sha) {
  const dir = path.join(EXPORTS, sha);
  const done = path.join(dir, ".extracted");
  if (fs.existsSync(done)) return dir;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const present = ARCHIVE_PATHS.filter((p) => git("ls-tree", "--name-only", sha, "--", p));
  const tar = path.join(EXPORTS, `${sha}.tar`);
  git("archive", "--format=tar", "-o", tar, sha, ...present);
  // Relative paths and a working directory: GNU tar reads `C:` in an absolute one as a host.
  execFileSync("tar", ["-xf", path.join("..", `${sha}.tar`)], { cwd: dir });
  fs.rmSync(tar, { force: true });
  fs.writeFileSync(done, sha);
  return dir;
}

/** The spec files to leave out of `dir` (`extractCore`'s), relative to its specs directory: those calling `reloadWorld` where `origin` answers 404 for `schema-version.mjs` (a release build bundles it). An unreachable node skips nothing. */
export async function skippedSpecs(dir, origin) {
  if (!origin) return [];
  const status = await fetch(`${new URL(origin).origin}/systems/acks/module/migration/schema-version.mjs`).then((r) => r.status).catch(() => null);
  if (status !== 404) return [];
  const tests = path.join(dir, "e2e", "tests");
  return fs.readdirSync(tests, { recursive: true }).map(String).filter((f) => f.endsWith(".spec.mjs") && NEEDS_SCHEMA_VERSION.test(fs.readFileSync(path.join(tests, f), "utf8"))).sort();
}

/** Sort the first pass's red test names by the control pass's `{name, status}` tests: green there is `ours`, red there `core` (core's or the environment's), absent `unknown`; `order` is left for the run alone to fill. */
export function classify(red, control) {
  const status = new Map(control.map((t) => [t.name, t.status]));
  return { ours: red.filter((t) => status.get(t) === "expected"), core: red.filter((t) => status.get(t) === "unexpected"), unknown: red.filter((t) => !["expected", "unexpected"].includes(status.get(t))), order: [] };
}

/** Every test of a Playwright JSON report as `{name, status, error}`, `name` being `core/<file> > <title>` as the reporter writes it. */
export function testsOf(report) {
  const out = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const error = t.results?.map((r) => r.error?.message).find(Boolean) ?? "";
        out.push({ name: `core/${path.basename(spec.file).replace(/\.spec\.mjs$/u, "")} > ${spec.title}`, status: t.status, error: error.replaceAll(/\u{1B}\[[0-9;]*m/gu, "").split("\n").find((l) => l.trim()) ?? "" });
      }
    }
    for (const s of suite.suites ?? []) walk(s);
  };
  for (const s of report.suites ?? []) walk(s);
  return out;
}

/** Wait until `/api/status` reports nobody seated: it lags up to 15 s behind a closed browser. */
async function waitUnseated(origin, ms = 90_000) {
  const until = Date.now() + ms;
  for (;;) {
    const status = await fetch(`${origin}/api/status`).then((r) => r.json()).catch(() => null);
    if (status && !status.users) return;
    if (Date.now() > until) blocked(`${status?.users ?? "an unknown number of"} user(s) still seated on the node after ${ms / 1000} s`);
    await sleep(2000);
  }
}

/** The world-switch command for `mode`, from the `E2E_WORLD_CMD` template. */
function worldCommand(origin, mode, extras, ref) {
  const template = process.env.E2E_WORLD_CMD || blocked("E2E_WORLD_CMD is not set: the machine's TEST_ENVIRONMENT.md, \"The clean world\", holds the command that switches a node's world");
  const host = new URL(origin).hostname;
  if (!/^[a-z0-9.-]+$/iu.test(host) || !/^[\w./-]+$/u.test(ref)) blocked("the host or the ref holds characters a command line should not carry");
  return template.replaceAll("{host}", host).replaceAll("{mode}", mode).replaceAll("{extras}", extras).replaceAll("{ref}", ref);
}

/** Switch the node's world once nobody is seated. */
async function switchWorld(origin, mode, extras, ref) {
  await waitUnseated(origin);
  console.log(`world: ${mode}${mode === "clean" ? ` (extras ${extras}, core ${ref.slice(0, 12)})` : ""}`);
  const r = spawnSync(worldCommand(origin, mode, extras, ref), { shell: true, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`the world switch to ${mode} exited ${r.status}`);
}

/** One Playwright pass over core's specs, narrowed by the CLI arguments `select`; returns its tests. Throws where the pass reached no test (a refused setup, a config error). */
function pass({ sha, extras, select = [], json }) {
  fs.rmSync(json, { force: true });
  const cli = createRequire(path.join(ROOT, "package.json")).resolve("@playwright/test/cli");
  const args = [cli, "test", "-c", path.join(path.dirname(fileURLToPath(import.meta.url)), "core.config.mjs"), ...select];
  const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit", env: { ...process.env, CORE_E2E_SHA: sha, CORE_E2E_EXTRAS: extras, CORE_E2E_JSON: json } });
  const report = fs.existsSync(json) ? JSON.parse(fs.readFileSync(json, "utf8")) : null;
  const tests = report ? testsOf(report) : [];
  if (!tests.length) throw new Error(`the pass reached no test (exit ${r.status}): ${report?.errors?.[0]?.message?.split("\n", 1)[0] ?? "no report was written"}; the details are in the reporter's log under aia-tmp/e2e`);
  return tests;
}

/** The whole run: switch, first pass, control pass on failures, switch back, print the classification. Returns the process exit code. */
export async function run({ ref = CORE_REF } = {}) {
  const origin = new URL(process.env.CAPTURE_ORIGIN || blocked("CAPTURE_ORIGIN is not set: the machine's TEST_ENVIRONMENT.md names the nodes")).origin;
  const sha = resolveRef(ref);
  const dir = extractCore(sha);
  const skipped = await skippedSpecs(dir, origin);
  const json = (extras) => path.join(ROOT, "aia-tmp", "core-e2e-out", `${hostDir()}-extras-${extras}.json`);
  fs.mkdirSync(path.dirname(json("on")), { recursive: true });
  console.log(`core ${ref} = ${sha.slice(0, 12)}; node ${new URL(origin).host}`);

  worldCommand(origin, "test", "on", sha);
  process.once("SIGINT", () => { switchWorld(origin, "test", "on", sha).finally(() => process.exit(130)); });
  try {
    await switchWorld(origin, "clean", "on", sha);
    const first = pass({ sha, extras: "on", json: json("on") });
    const red = first.filter((t) => t.status === "unexpected");
    const count = (s) => first.filter((t) => t.status === s).length;
    console.log(`first pass (extras on): ${count("expected")} passed, ${red.length} failed, ${count("flaky")} flaky, ${count("skipped")} skipped, ${skipped.length} spec file(s) not run`);
    let verdict = { ours: [], core: [], unknown: [], order: [] };
    if (red.length) {
      await switchWorld(origin, "clean", "off", sha);
      const control = pass({ sha, extras: "off", select: ["--last-failed"], json: json("off") });
      verdict = classify(red.map((t) => t.name), control);
      console.log(`control (extras off): ${control.filter((t) => t.status === "expected").length} of ${red.length} reran green`);
    }
    const suspects = verdict.ours.filter((name) => !BY_DESIGN[name]);
    if (suspects.length) {
      await switchWorld(origin, "clean", "on", sha);
      const grep = suspects.map((name) => name.split(" > ").slice(1).join(" > ").replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|");
      const alone = new Set(pass({ sha, extras: "on", select: ["--grep", grep], json: json("alone") }).filter((t) => t.status === "expected").map((t) => t.name));
      Object.assign(verdict, { order: suspects.filter((name) => alone.has(name)), ours: verdict.ours.filter((name) => !alone.has(name)) });
    }
    for (const t of red) console.log(`${BY_DESIGN[t.name] ? "BY DESIGN " : verdict.ours.includes(t.name) ? "OURS      " : verdict.order.includes(t.name) ? "ORDER     " : verdict.core.includes(t.name) ? "CORE/ENV  " : "UNKNOWN   "} ${t.name}\n           ${BY_DESIGN[t.name] ?? t.error}`);
    for (const f of skipped) console.log(`not run    core/${f} (calls reloadWorld; the node's system does not serve schema-version.mjs)`);
    return [...verdict.ours, ...verdict.unknown].some((name) => !BY_DESIGN[name]) ? 1 : 0;
  } finally {
    await switchWorld(origin, "test", "on", sha).catch((error) => console.error(`the node is NOT back on world test (${error.message}): run the world switch to test once nobody is seated`));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--ref");
  run({ ref: at !== -1 ? process.argv[at + 1] : CORE_REF }).then((code) => process.exit(code), (error) => { console.error(error.message); process.exit(2); });
}
