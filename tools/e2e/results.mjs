/**
 * What the specs and the live walks have recorded, and the cause of a red.
 *
 *   node tools/e2e/results.mjs list                             each one's state, age and whether its record is current
 *   node tools/e2e/results.mjs worth [runs.jsonl]               each spec's figures and what it needs, the runner's results counted (`worth`)
 *   node tools/e2e/results.mjs classify <name> <T-id> <class>   puts a bug-ledger row on its attempt, the class one of defect, world-state, stale-walk, environment
 *
 * The record and its classes are the walks' (`tools/walk-results.mjs`); `list`
 * judges as the release gate does. `classify` reads the CSV `ACKS_BUG_LEDGER`
 * names, takes the one row asked for (status new, claimed or deferred), prints
 * its id and status only, and appends the class to `runs.jsonl`.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CLASSES, CLASSIFIED_STATUSES, evaluate, listWalks, readResults, recordClassification, runtimeTree, SMOKE_WALK, walkBlob } from "../walk-results.mjs";
import { ROOT } from "./env.mjs";
import { runsLog } from "./reporter.mjs";

/** @type {(exe: string, ...args: string[]) => string} A command's output; it throws where the command fails. */
const out = (exe, ...args) => execFileSync(exe, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 2 ** 28, stdio: ["ignore", "pipe", "ignore"] }).trim();
/** @type {(...args: string[]) => string} */
const git = (...args) => { try { return out("git", ...args); } catch { return ""; } };
const version = () => JSON.parse(fs.readFileSync(path.join(ROOT, "module.json"), "utf8")).version;
/** @type {() => string[]} */
const specs = () => listWalks(fs.readdirSync(path.join(ROOT, "tools", "e2e"), { recursive: true }).map((f) => `tools/e2e/${f}`));
/** The fields of one CSV record, quoted fields and doubled quotes read. */
const fields = (text) => [...text.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/gu)].map((m) => m[1].replaceAll(/^"|"$/gu, "").replaceAll("\"\"", "\"").trim());

function list() {
  const read = readResults(ROOT);
  const tag = git("describe", "--tags", "--abbrev=0", "--match", "v*");
  const since = (tag && git("log", "-1", "--format=%cI", tag)) || "1970-01-01T00:00:00Z";
  const names = specs();
  const verdicts = evaluate({
    data: read.data, required: names, tree: runtimeTree(ROOT).tree, walkBlobs: Object.fromEntries(names.map((n) => [n, walkBlob(ROOT, n)])), version: version(), since, treeBound: [SMOKE_WALK],
    diffPaths: (a, b) => git("diff-tree", "-r", "--name-only", a, b).split("\n").filter(Boolean),
  });
  if (read.error) console.log(`result file: ${read.error}`);
  for (const v of verdicts) {
    const e = read.data?.walks?.[v.walk];
    const hours = e ? Math.floor((Date.now() - Date.parse(e.endedAt)) / 3_600_000) : null;
    console.log(`${v.walk.padEnd(24)}  ${String(v.state).padEnd(8)}  ${hours === null ? "-" : `${hours}h`}  ${v.ok ? "ok" : "not ok"}: ${v.why}`);
  }
}

function classify([spec, row, as, ...rest]) {
  const refuse = (msg) => { console.error(`classify: ${msg}`); process.exit(2); };
  if (!spec || !row || !as || rest.length) refuse(`usage: classify <spec> <T-id> <${CLASSES.join("|")}>`);
  if (!specs().includes(spec)) refuse(`no such spec or walk: ${spec}`);
  const file = process.env.ACKS_BUG_LEDGER;
  if (!file || !fs.existsSync(file)) refuse("ACKS_BUG_LEDGER does not name the bug ledger CSV");
  const [head, ...rows] = fs.readFileSync(file, "utf8").replace(/^\u{FEFF}/u, "").split(/\r?\n(?="?T-\d{4,}"?,)/u);
  const hits = rows.filter((r) => fields(r)[0] === row);
  if (hits.length !== 1) refuse(`ledger row ${row} appears ${hits.length} times`);
  const status = (fields(hits[0])[fields(head).map((h) => h.toLowerCase()).indexOf("status")] ?? "").toLowerCase();
  if (!CLASSIFIED_STATUSES.includes(status)) refuse(`row ${row} is "${status}"; only a ${CLASSIFIED_STATUSES.join(", ")} row classifies a result`);
  try { recordClassification(ROOT, spec, { row, as, status, version: version() }); } catch (error) { refuse(error.message); }
  fs.appendFileSync(runsLog(), `${JSON.stringify({ test: spec, classified: as, row, at: new Date().toISOString() })}\n`);
  console.log(`classified ${spec} as ${as}: row ${row} (${status}), v${version()}`);
}

/** @typedef {{ state: string, spec: string, tree: string, harness: string, guide?: string | null, at: string, test: string, run?: string, runner?: number, ms: number }} Run A line of the run record, as `worth` reads it. */

/**
 * The value test for each spec `file` (`runs.jsonl`) holds a line of, with git:
 * `{ spec, catches, probable, repairs, flakes, stoodIn, edits, seconds, replaces, needs }`.
 * A catch is a red classified defect and then passed with the spec unchanged, or
 * a guide's walk that passed once its guide was rewritten: the guide was wrong; a
 * probable catch, one nobody classified that passed with the spec unchanged on a
 * changed runtime, which the runs cannot tell from a harness fix; a repair, a red the spec's own change turned green; a flake, a red that passed
 * again with nothing changed and no defect; `stoodIn`, the runtime trees it ran
 * on, each a hand walk not made; `edits`, the commits to the file since its first
 * run.
 * `needs` says what is owed: a fix, where the last run was red, a run where the
 * second-last release tag is newer than the last one. Nothing here marks a spec
 * for deletion. One run of a spec counts once, whatever
 * tests of it were red. A red that a harness change turned green,
 * or that is classified world-state or environment, is no flake. A spec whose
 * file is gone is left out, one with no line yet needs a run, and a spec's window
 * starts at its first line. The runner's lines (`fromRunner`) say when a spec last
 * ran and how; the counts are the local runs', which alone hold what changed between two.
 */
export function worth(file = runsLog()) {
  let lines;
  try { lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }); } catch { return []; }
  const specOf = (l) => String(l.test ?? "").split(" > ", 1)[0];
  const tags = git("tag", "--sort=-creatordate", "-l", "v*").split("\n").filter(Boolean);
  const cut = tags[1] ? Date.parse(git("log", "-1", "--format=%cI", tags[1])) : null;
  return specs().filter((spec) => fs.existsSync(path.join(ROOT, `tools/e2e/${spec}.spec.mjs`))).sort().map((spec) => {
    /** @type {Run[]} */
    const all = lines.filter((l) => l.state && specOf(l) === spec).sort((/** @type {Run} */ a, /** @type {Run} */ b) => Date.parse(a.at) - Date.parse(b.at));
    const runs = all.filter((l) => !l.runner);
    const defects = lines.filter((l) => l.classified === "defect" && l.test === spec && /^T-\d+$/u.test(String(l.row)));
    const elsewhere = lines.filter((l) => (l.classified === "world-state" || l.classified === "environment") && l.test === spec);
    const n = { catches: 0, probable: 0, repairs: 0, flakes: 0 };
    /** @type {Run[]} */
    let streak = [];
    for (const tests of Map.groupBy(runs, (r) => r.run ?? r.at).values()) {
      /** @type {Run} */
      const r = tests.find((t) => t.state === "failed") ?? tests.at(-1);
      if (r.state === "failed") streak.push(r);
      else if (r.state === "passed" && streak.length) {
        if (r.guide && streak.some((f) => f.guide && f.guide !== r.guide)) n.catches++;
        else if (streak.some((f) => f.spec !== r.spec)) n.repairs++;
        else if (defects.some((d) => d.at > streak[0].at && d.at < r.at)) n.catches++;
        // Classified after the red, before or after the pass: the world or the machine, not the spec.
        else if (elsewhere.some((d) => d.at > streak[0].at)) { /* no flake */ } else if (r.spec && streak.at(-1).tree !== r.tree) n.probable++;
        else if (streak.every((f) => f.harness === r.harness && f.tree === r.tree)) n.flakes++;
        streak = [];
      }
    }
    const rel = `tools/e2e/${spec}.spec.mjs`;
    const commits = git("log", "--format=%ct", "--", rel).split("\n").filter(Boolean).map((s) => Number(s) * 1000);
    const edits = commits.slice(0, -1).filter((t) => t > Date.parse(runs[0]?.at)).length;
    const stoodIn = new Set(runs.map((r) => r.tree)).size;
    const seconds = Math.round([...Map.groupBy(runs, (r) => r.test).values()].reduce((sum, t) => sum + t.at(-1).ms, 0) / 1000);
    let replaces = [];
    try { replaces = [...fs.readFileSync(path.join(ROOT, rel), "utf8").matchAll(/type:\s*["']replaces["']\s*,\s*description:\s*["']([^"']+)["']/gu)].map((m) => m[1]); } catch { /* a spec that is gone stands as it ran */ }
    const last = all.at(-1);
    const needs = [];
    if (!last || (cut && Date.parse(last.at) < cut)) needs.push(`a run (${last ? `last ran ${last.at.slice(0, 10)}` : "never recorded"})`);
    if (last && all.some((r) => (r.run ?? r.at) === (last.run ?? last.at) && r.state === "failed")) needs.push(`a fix (red ${last.at.slice(0, 10)}${last.runner ? " on the runner" : ""})`);
    if (n.flakes) needs.push("its flake's cause found");
    return { spec, ...n, stoodIn, edits, seconds, replaces: [...new Set(replaces)], needs };
  });
}

/**
 * Append the results of the runner's finished live walks (`live-walks.yml`) that the record does not
 * hold yet, read from their logs. The runner works in a checkout of its own, so its runs reach this
 * record no other way. With no `gh` or no network it says so and adds nothing.
 */
function fromRunner() {
  try {
    const held = fs.existsSync(runsLog()) ? fs.readFileSync(runsLog(), "utf8") : "";
    /** @type {{ databaseId: number, headSha: string, conclusion: string }[]} */
    const ended = JSON.parse(out("gh", "run", "list", "--workflow=live-walks.yml", "--status=completed", "-L", "10", "--json", "databaseId,headSha,conclusion"));
    for (const { databaseId, headSha, conclusion } of ended) {
      if (conclusion === "cancelled" || held.includes(`"runner":${databaseId},`)) continue;
      const read = [...out("gh", "run", "view", String(databaseId), "--log").matchAll(/(?<at>\d{4}-\d\d-\d\dT[\d:.]+Z) (?<state>passed|failed) +(?<test>\S+ > .+)$/gmu)];
      const rows = read.map(({ groups }) => ({ run: `runner-${databaseId}`, runner: databaseId, test: groups?.["test"]?.trim(), state: groups?.["state"], tree: headSha, at: groups?.["at"] }));
      if (!rows.length) rows.push({ run: `runner-${databaseId}`, runner: databaseId, test: "", state: "", tree: headSha, at: "" });
      fs.appendFileSync(runsLog(), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
    }
  } catch { console.error("the runner's results could not be read (gh, network); the record holds the local runs alone"); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [verb, ...args] = process.argv.slice(2);
  if (verb === "list" && !args.length) list();
  else if (verb === "worth" && args.length < 2) {
    if (!args[0]) fromRunner();
    for (const w of worth(args[0])) console.log(`${w.spec.padEnd(24)} catch ${w.catches}  probable ${w.probable}  repair ${w.repairs}  flake ${w.flakes}  stood in ${w.stoodIn}  edits ${w.edits}  ${w.seconds}s  ${w.replaces.join(",") || "-"}${w.needs.length ? `  NEEDS ${w.needs.join("; ")}` : ""}`);
  } else if (verb === "classify") classify(args);
  else { console.error("usage: results.mjs list | worth [runs.jsonl] | classify <spec> <T-id> <class>"); process.exit(2); }
}
