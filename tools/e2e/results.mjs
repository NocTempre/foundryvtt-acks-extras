/**
 * What the specs and the live walks have recorded, and the cause of a red.
 *
 *   node tools/e2e/results.mjs list                             each one's state, age and whether its record is current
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
import { CLASSES, CLASSIFIED_STATUSES, evaluate, listWalks, readResults, recordClassification, runtimeTree, SMOKE_WALK, walkBlob } from "../walk-results.mjs";
import { ROOT } from "./env.mjs";
import { runsLog } from "./reporter.mjs";

const git = (...args) => { try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const version = () => JSON.parse(fs.readFileSync(path.join(ROOT, "module.json"), "utf8")).version;
const specs = () => listWalks(["e2e", "live"].flatMap((dir) => fs.readdirSync(path.join(ROOT, "tools", dir), { recursive: true }).map((f) => `tools/${dir}/${f}`)));
/** The fields of one CSV record, quoted fields and doubled quotes read. */
const fields = (text) => [...text.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/gu)].map((m) => m[1].replace(/^"|"$/gu, "").replaceAll("\"\"", "\"").trim());

function list() {
  const read = readResults(ROOT);
  const tag = git("describe", "--tags", "--abbrev=0", "--match", "v*");
  const since = (tag && git("log", "-1", "--format=%cI", tag)) || "1970-01-01T00:00:00Z";
  const names = specs();
  const verdicts = evaluate({
    data: read.data, required: names, tree: runtimeTree(ROOT).tree, walkBlobs: Object.fromEntries(names.map((n) => [n, walkBlob(ROOT, n)])), version: version(), since, treeBound: ["smoke", SMOKE_WALK],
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
  const [head, ...rows] = fs.readFileSync(file, "utf8").replace(/^﻿/u, "").split(/\r?\n(?="?T-\d{4,}"?,)/u);
  const hits = rows.filter((r) => fields(r)[0] === row);
  if (hits.length !== 1) refuse(`ledger row ${row} appears ${hits.length} times`);
  const status = (fields(hits[0])[fields(head).map((h) => h.toLowerCase()).indexOf("status")] ?? "").toLowerCase();
  if (!CLASSIFIED_STATUSES.includes(status)) refuse(`row ${row} is "${status}"; only a ${CLASSIFIED_STATUSES.join(", ")} row classifies a result`);
  try { recordClassification(ROOT, spec, { row, as, status, version: version() }); } catch (e) { refuse(e.message); }
  fs.appendFileSync(runsLog(), `${JSON.stringify({ test: spec, classified: as, row, at: new Date().toISOString() })}\n`);
  console.log(`classified ${spec} as ${as}: row ${row} (${status}), v${version()}`);
}

const [verb, ...args] = process.argv.slice(2);
if (verb === "list" && !args.length) list();
else if (verb === "classify") classify(args);
else { console.error("usage: results.mjs list | classify <spec> <T-id> <class>"); process.exit(2); }
