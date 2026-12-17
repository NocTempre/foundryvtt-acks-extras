/**
 * Commit one change's hunks from a working tree other sessions are writing
 * in, and nothing else. The tree that is gated is the tree that is committed:
 * it is built in a private index, checked out over a scratch clone, gated
 * there, and staged on the shared index only once its id is the gated one.
 *
 *   node commit-own-hunks.mjs <mode> --change <dir> [--session <id>] [--wait <minutes>]
 *
 *   record            pick this change's zero-context hunks, by the edit ledger or by pattern,
 *                     printing every hunk of every file as MINE, PART or left, with who wrote
 *                     it where the ledger says; hash the whole, added files
 *   build             HEAD plus the recorded change in a private index; print the tree id
 *   gate              check that tree out over a scratch clone and run the gate there; record
 *                     the green tree and its base
 *   commit [--carry]  rebuild; refuse unless tree and HEAD are the gated ones; stage on the
 *                     shared index; check its tree; commit with commit-msg.txt. With --carry a
 *                     moved base is accepted when the commits that landed write none of this
 *                     change's files and no gate tooling, those files come out as gated, and
 *                     the carry stages pass on the rebuilt tree
 *   postgate <sha>    the full gate on a commit already made
 *   ship [--attempts N]  record, gate and commit, again only while the base moves under the gate.
 *                     It holds whole files, added files and modes to the `record` already made. With none
 *                     made it goes on only where the ledger accounts for everything it reads,
 *                     and otherwise prints the listing and stops for it to be read
 *   land [--no-push]  ship, push the commit's own sha, clean, and print one line; ship's
 *                     output goes to <dir>/land.log, and a stop prints its last lines
 *   clean             remove the scratch clone and the private index; drop the ledger's
 *                     long-silent sessions
 *
 * Run from the repository root. `<dir>` lies outside the repository and holds
 * the change's inputs, `change.json` and `commit-msg.txt`, beside everything
 * this script writes: the hunk record, the private index, the clone, the gate
 * logs and the gated tree's id.
 *
 * The edit ledger says which session wrote each line the working tree holds
 * (`.claude/hooks/edit-ledger.mjs` writes it, `ledger.mjs` beside this file
 * reads it). This session is `--session <id>`, or `CLAUDE_CODE_SESSION_ID`.
 *
 * `gate`, `commit` and `ship` hold the landing lease (`lease.mjs` beside this
 * file) while they run, `ship` from its gate through its commit. One run in a
 * repository holds it at a time, so a gate starts on a base no other run of
 * this tool is about to move. A run that finds it held waits `--wait` minutes,
 * 20 where none is given, and 0 asks once.
 *
 * change.json (a key not listed here is refused, never ignored):
 *   files   { "<path>": {} | { "own": "<regex>", "count": <n> } | { "whole": true, "own"?: "<regex>" } }
 *            `{}` takes the hunks the ledger gives this session. Of a hunk two sessions
 *            wrote it takes this session's lines, where every line has a writer and no
 *            other session removed one. It leaves a hunk where another session's line
 *            stands in place of one this session had written there. A hunk that slides
 *            to places the ledger cannot choose between is taken where each place names
 *            this change's sessions alone, and refused where each names one of them
 *            beside another writer.
 *            `own` is tested against a hunk's removed and added lines joined by newlines.
 *            It takes a hunk no record accounts for, and never one holding another
 *            session's line.
 *            `whole` takes the working copy as it stood at `record`, and refuses any later edit.
 *   added    paths HEAD does not track, each taken whole as recorded
 *   removed  paths HEAD tracks and the working tree no longer holds
 *   mode     { "<path>": "100755" | "100644" }: the mode the commit holds for a file, where
 *            that is not the mode HEAD holds, or for an added file is not 100644. A path
 *            named here and nowhere else is committed with the content HEAD holds. The
 *            mode comes from this key alone: git on Windows reads none from a file
 *   mine     true: beside the paths named, every file this session's records name, read as
 *            `{}` reads it, and a new file where every line is this session's. A change.json
 *            that names no path is read this way
 *   leave    paths this session's recorded lines stand in, left for a later commit. A change that
 *            names paths (`files`, `added`, `removed`, `mode`) and does not set `mine` is refused
 *            while such a file is neither named nor listed here
 *   adopt    session ids, or the first eight characters of one, whose records count as this
 *            session's: the session before a `/clear`, or one whose work this one finishes
 *   gate     stages run in the clone, in order; a stage is one command line or a list of
 *            command lines run side by side. Default: `npm run validate:lang`, then
 *            `npm run analyze`, then `npm run build:packs`, then `npm run validate` beside
 *            `npm test`, each where package.json names the script
 *   carry    the stages a carried base runs on the rebuilt tree. Default: the gate without
 *            validate, or the whole gate where that leaves nothing
 *   expect   strings the gate's output must hold, for a check that exits 0 where it cannot run
 *   link     untracked directories joined into the clone by a link. Default: ["node_modules",
 *            "analysis/node_modules"]
 *   tooling  a regex over paths whose change makes a gate result stale for every file
 *   timeoutMinutes  per command line, default 30
 *   asked   the owner's words asking for the checks or documents this change adds, which the
 *            commit message must hold too. Without it a tree is refused that adds a new suite,
 *            walk or document, that adds more lines of them than of product past a small
 *            allowance, that adds more comment lines to `scripts/` than its code earns, or
 *            that raises `upkeep-budget.json` (`CLAUDE.md`, "Sizing the task").
 *            No ask lifts a count over its ceiling in that budget. It also stands down the
 *            importer ratchet's `parse` rule, and not its `touch` or `grow` rules, which
 *            nothing stands down (importer DECISIONS 2026-12-11).
 *            `postgate` holds a landed topic's commits to the same rules
 *   script  for a new tool script: the published tool its content comes from and what the script
 *            does with it (reads, shows, dispatches). One that measures by itself is never added.
 *            Held in the commit message as `asked` is, and `asked` does not serve for it
 *
 * Exit status: 0 done, 1 refused, 2 usage, 3 the base moved (gate again), 4 the shared index
 * holds another session's staging (wait for its commit), 5 the landing lease was still held
 * when the wait ran out (run it again).
 */
import { spawn, spawnSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { blame, writersOf, soleWriter, soleSince, readRecords, prune, keyOf, ORIGIN, NOBODY } from "./ledger.mjs";
import { acquire, holds } from "./lease.mjs";

const EXIT = { refused: 1, usage: 2, movedBase: 3, peerStaging: 4, leaseHeld: 5 };
/** The keys change.json accepts; any other is refused, since a key the tool ignores commits less than the change says. */
const CHANGE_KEYS = ["files", "added", "removed", "mode", "mine", "leave", "adopt", "gate", "carry", "expect", "link", "tooling", "timeoutMinutes", "asked", "script"];
/** The keys whose words the commit message holds too. */
const QUOTES = ["asked", "script"];
/**
 * Paths whose added lines are checks and documents. `CHANGELOG.md` is
 * compiled, the site under `docs/site/` is code, and `docs/releases/` holds
 * pictures: none of the three is either. A spec under `tools/e2e/` has no
 * ceiling and waits for no ask; the harness beside it has both.
 */
const UPKEEP = /^(tools\/(.*\/)?test-[^/]*$|tools\/toolchain-tests\/|tools\/e2e\/(?!.*\.spec\.mjs$)|docs\/(?!site\/|releases\/)|(?!CHANGELOG\.md$)[^/]+\.md$)/;
/**
 * Tool scripts, the work a published tool may already do. A published tool's
 * own config and a type declaration are not, and neither is `tools/importer/`, which reads
 * the books and has no published counterpart; `UPKEEP` holds the suites.
 */
const TOOL_SCRIPT = /^(?:tools|analysis|\.claude)\/(?!importer\/|pack-data|.*\.(?:config|spec)\.[cm]?js$|.*\.d\.ts$).*\.(?:[cm]?[jt]s|py|sh|ps1)$/u;
/** The standing budget, read from the tree a change commits. A repository without one has none. */
const BUDGET_FILE = ".claude/skills/acks-commit/upkeep-budget.json";
/**
 * What each ceiling in the budget counts, as git pathspecs. Only what a
 * session may delete is capped: a decision log is append-only and a rolled
 * log is frozen, so neither can be brought back under a ceiling.
 */
const BUDGET = {
  checks: ["tools/test-*", "tools/toolchain-tests", "tools/e2e", ":(exclude)*.spec.mjs"],
  importerChecks: ["tools/importer/test-*"],
  docs: ["docs", ":(glob)*.md", ":(exclude)docs/site", ":(exclude)docs/releases", ":(exclude,glob)docs/**/wip/**", ":(exclude,glob)**/DECISIONS*.md", ":(exclude,glob)**/*-through-v*.md", ":(exclude,glob)CHANGELOG*.md"],
  plans: [":(glob)docs/**/wip/**"],
};
/** Paths whose added lines are product: what the zip ships, and what the importer and the packs are built from. */
const PRODUCT = /^((scripts|templates|styles|lang|vendor|register|cookbook)\/|tools\/pack-data|module\.json$)/;
/** Added lines of checks and documents a change carries with no ask: a ruling's entry, a corrected case. */
const UPKEEP_FREE = 40;
/** Net comment lines a change may add to `scripts/` whatever its size, and the code lines that earn one more past that. */
const COMMENTS_FREE = 20;
const CODE_PER_COMMENT = 3;
/** A comment line that only types something, or only frames a block: it carries no prose, so the limit does not count it. */
const TYPE_LINE = /^(\/\*\*|\*\/|\*|\/\/ @ts-check|(\/\*)?\*+ *@(type|typedef|param|returns|property|template|this|extends|implements|satisfies|import|override)\b *(\{.*\})?( *[\w$.[\]=]+)?( from "[^"]+")?;? *(\*\/)?)$/;
/** Minutes a run waits for the landing lease where `--wait` gives none. */
const WAIT_MINUTES = 20;
const LOCK_TRIES = 8;
const LOCK_WAIT_MS = 1500;
/**
 * Paths that decide what a gate checks. A commit that writes one makes a gate
 * result stale for every file the gate read, whoever's they are, so a moved
 * base is never carried over it. The test runner is absent because the carry
 * runs it again.
 */
const GATE_TOOLING = /^(tools\/(validate[^/]*|ip-[^/]*|build-packs)\.mjs$|tools\/importer\/(check|ratchet)-[^/]*\.mjs$|docs\/site\/tools\/|analysis\/(?!node_modules\/)|\.githooks\/|\.claude\/|\.gitattributes$|package(-lock)?\.json$)/;
/**
 * Where a repository keeps the leak scanner its pre-commit hook runs. The
 * first that holds one is asked: a module's is in tools/, and the template
 * keeps none there and runs the canonical one in skeleton/tools/.
 */
const SCANNER_DIRS = ["tools", "skeleton/tools"];

const REPO = process.cwd();
const argv = process.argv.slice(2);
const mode = argv[0];
const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
const DIR = option("--change") ? path.resolve(option("--change")) : null;
const at = (name) => path.join(DIR, name);
/** The session whose records in the edit ledger are this change's, where one is known. */
const SESSION = option("--session") ?? process.env.CLAUDE_CODE_SESSION_ID ?? null;

/** A stop the caller can act on by its exit status; anything else thrown is a fault. */
class Refusal extends Error {
  constructor(message, code = EXIT.refused) {
    super(message);
    this.code = code;
  }
}
const refuse = (why, code) => {
  throw new Refusal(why, code);
};

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Run git from the repository root. A command that cannot take the shared
 * index's lock changes nothing, so it is tried again while stderr names the
 * lock: another session's git held it for a moment.
 */
function git(args, opts = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return execFileSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "pipe"], ...opts });
    } catch (error) {
      if (attempt >= LOCK_TRIES || !String(error.stderr).includes("index.lock")) throw error;
      sleep(LOCK_WAIT_MS);
    }
  }
}
const lines = (text) => text.split("\n").filter(Boolean);
const revParse = (ref) => git(["rev-parse", ref]).trim();
/**
 * The paths a diff writes, a removed one always under its own name. Rename
 * detection is on unless config turns it off, and it reports a removed path
 * beside a similar added one as the added path alone.
 */
const changedPaths = (...args) => lines(git(["diff", "--no-renames", "--name-only", ...args]));
const staged = () => changedPaths("--cached");
const headEntry = (file) => git(["ls-tree", "HEAD", "--", file]).trim();
/** The blob id `git add` would write for the working file, with nothing written. */
const hashOf = (file) => git(["hash-object", "--", file]).trim();
const inTree = (file) => fs.existsSync(path.join(REPO, file));

/**
 * The commands change.json gives under "gate", each a string or a list run side
 * by side; null where it gives none.
 *
 * @param {unknown} value
 * @returns {Array<string | string[]> | null}
 */
function stagesOf(value) {
  if (value === undefined || value === null) return null;
  /** @type {unknown[]} */
  const list = Array.isArray(value) ? value : [value];
  /** @type {Array<string | string[]>} */
  const stages = [];
  for (const stage of list) {
    /** @type {unknown[]} */
    const parts = Array.isArray(stage) ? stage : [];
    if (typeof stage === "string") stages.push(stage);
    else if (parts.length && parts.every((part) => typeof part === "string")) stages.push(parts.map(String));
    else refuse('"gate" in change.json is a list of commands, each a string or a list of strings run side by side', EXIT.usage);
  }
  return stages;
}

/**
 * Parse change.json into the paths, patterns and stages the modes share.
 *
 * @param {object} [options]
 * @param {boolean} [options.resolved] Answer the paths the last `record` took
 *   in place of the ones change.json names, which leave out every file the
 *   ledger supplied. `record` itself reads the named ones.
 */
function readChange({ resolved = true } = {}) {
  if (!fs.existsSync(at("change.json"))) refuse(`no change.json in ${DIR}`, EXIT.usage);
  const raw = JSON.parse(fs.readFileSync(at("change.json"), "utf8"));
  const unknown = Object.keys(raw).filter((k) => !CHANGE_KEYS.includes(k));
  if (unknown.length) {
    const hint = unknown.includes("whole") ? '; a whole file is `"files": {"<path>": {"whole": true}}`' : "";
    refuse(`change.json has unknown key(s) ${unknown.map((k) => JSON.stringify(k)).join(", ")}, which would be ignored; the keys are ${CHANGE_KEYS.join(", ")}${hint}`, EXIT.usage);
  }
  const leave = raw.leave ?? [];
  if (!Array.isArray(leave) || leave.some((f) => typeof f !== "string")) refuse('"leave" is a list of repository-relative paths', EXIT.usage);
  let files = raw.files ?? {};
  let added = raw.added ?? [];
  const removed = raw.removed ?? [];
  const modes = raw.mode ?? {};
  const adopt = raw.adopt ?? [];
  const named = [...Object.keys(files), ...added, ...removed];
  const mine = raw.mine === true || (!named.length && !Object.keys(modes).length);
  // Whose edits the ledger gives is asked at `record` alone; every later mode
  // reads the paths that record took.
  if (!resolved && !SESSION && !adopt.length) {
    const how = "no session id says whose edits the ledger gives (CLAUDE_CODE_SESSION_ID, or --session <id>)";
    for (const [file, spec] of Object.entries(files)) {
      if (!spec.whole && !spec.own) refuse(`${file}: give "own", a pattern its hunks match, or "whole": true; ${how}`, EXIT.usage);
    }
    if (!named.length && !Object.keys(modes).length) refuse(`change.json names no path, and ${how}`, EXIT.usage);
    if (mine) refuse(`"mine" is set, and ${how}`, EXIT.usage);
  }
  if (new Set(named).size !== named.length) refuse("change.json lists a path twice", EXIT.usage);
  if (leave.some((f) => named.includes(f))) refuse('"leave" lists a path the change also names', EXIT.usage);
  if ([...named, ...leave, ...Object.keys(modes)].some((f) => f.includes("\\") || path.isAbsolute(f))) refuse("paths are repository-relative, with forward slashes", EXIT.usage);
  for (const [file, given] of Object.entries(modes)) {
    if (given !== "100644" && given !== "100755") refuse(`"mode" gives ${file} ${JSON.stringify(given)}; a file is "100644", or "100755" where it is executable`, EXIT.usage);
    if (removed.includes(file)) refuse(`"mode" names ${file}, and "removed" lists it`, EXIT.usage);
  }
  if (resolved && fs.existsSync(at("record.json"))) {
    const taken = JSON.parse(fs.readFileSync(at("record.json"), "utf8")).paths;
    if (taken) ({ files, added } = taken);
  }
  const quoted = /** @type {Record<string, unknown>} */ (raw);
  for (const key of QUOTES) {
    const words = quoted[key];
    if (words !== undefined && (typeof words !== "string" || !words.trim())) refuse(`"${key}" is words the commit message holds too, as a string`, EXIT.usage);
  }
  const modeOnly = Object.keys(modes).filter((f) => !(f in files) && !added.includes(f));
  const all = [...Object.keys(files), ...added, ...removed, ...modeOnly].sort();
  return {
    files,
    added,
    removed,
    modes,
    modeOnly,
    all,
    leave,
    mine,
    adopt,
    gate: stagesOf(raw.gate),
    carry: raw.carry ?? null,
    expect: raw.expect ?? [],
    link: raw.link ?? ["node_modules", "analysis/node_modules"],
    tooling: raw.tooling ? new RegExp(raw.tooling) : GATE_TOOLING,
    timeoutMs: (raw.timeoutMinutes ?? 30) * 60_000,
    asked: quoted["asked"] ?? null,
    script: quoted["script"] ?? null,
  };
}

/** The lines a tree holds under some pathspecs, binary files aside. */
function linesUnder(tree, specs) {
  let out;
  try {
    out = git(["grep", "-I", "-c", "-e", "", tree, "--", ...specs]);
  } catch (error) {
    if (error.status === 1) return 0;
    throw error;
  }
  return out.split("\n").reduce((sum, line) => sum + (Number(line.slice(line.lastIndexOf(":") + 1)) || 0), 0);
}

/** The budget a tree holds, or null where it holds none. */
function budgetOf(tree) {
  let text;
  try {
    text = git(["show", `${tree}:${BUDGET_FILE}`]);
  } catch {
    return null;
  }
  return JSON.parse(text);
}

/**
 * Hold the tree a change commits to its standing budget. Each ceiling is a
 * count of lines the tree may hold, so growth too slow for the per-change
 * count to see still stops. A change is refused where it leaves a count over
 * its ceiling, where it raises a ceiling or drops the budget with no ask, and
 * where it grows a count whose ceiling stands more than its slack above: the
 * room a deletion made is not there to be refilled. A change that only
 * deletes is never refused.
 */
function refuseBudget(from, to, asked) {
  const budget = budgetOf(to);
  const before = budgetOf(from);
  if (!budget) {
    if (before && !asked) refuse(`the change removes ${BUDGET_FILE}, the budget for checks and documents; that takes the owner's ask, quoted under "asked"`);
    return;
  }
  for (const [name, specs] of Object.entries(BUDGET)) {
    const row = budget[name];
    if (!Number.isInteger(row?.ceiling) || !Number.isInteger(row?.slack)) refuse(`${BUDGET_FILE}: "${name}" takes a whole "ceiling" and a whole "slack"`);
    const was = before?.[name];
    if (was && (row.ceiling > was.ceiling || row.slack > was.slack) && !asked) refuse(`the change raises the budget for ${name} (ceiling ${was.ceiling} to ${row.ceiling}, slack ${was.slack} to ${row.slack}); that takes the owner's ask, quoted under "asked" in change.json and in the commit message`);
    const now = linesUnder(to, specs);
    if (now <= linesUnder(from, specs)) continue;
    if (now > row.ceiling) refuse(`${name}: the change takes it to ${now} line(s) and its budget is ${row.ceiling} (${BUDGET_FILE}). Delete what is finished, which git history keeps, or drop what the change adds. Raising the ceiling takes the owner's ask`);
    if (row.ceiling - now > row.slack) refuse(`${name}: the change grows it to ${now} line(s) while its ceiling, ${row.ceiling}, stands more than ${row.slack} above. Set the ceiling to ${now + row.slack} in ${BUDGET_FILE} and run again`);
  }
}

/** Whether a text holds the owner's quoted ask, whatever its line breaks. */
const holdsAsk = (text, asked) => text.replaceAll(/\s+/gu, " ").includes(asked.replaceAll(/\s+/gu, " ").trim());

/** The spec harness's value test (`worth`), which a repository with Playwright specs keeps; a repository without it has no such refusal. */
const WORTH_FILE = "tools/e2e/results.mjs";

/**
 * Refuse a change that edits a spec the value test marks for deletion; deleting
 * the spec passes, and no ask lifts it. The module loads where it stands, and a
 * repository with no run record marks nothing (`worth`).
 */
function refuseMarkedSpecs(from, to) {
  if (!inTree(WORTH_FILE)) return;
  const marked = createRequire(import.meta.url)(path.join(REPO, WORTH_FILE)).worth().filter((w) => w.remove.length);
  const edited = new Set(git(["diff", "--name-only", "--no-renames", "--diff-filter=M", from, to]).split("\n"));
  for (const w of marked) {
    if (edited.has(`tools/e2e/${w.spec}.spec.mjs`)) refuse(`tools/e2e/${w.spec}.spec.mjs only costs (${w.remove.join("; ")}; \`node tools/e2e/results.mjs worth\`): delete it, which passes, or leave it as it is`);
  }
}

/**
 * Refuse a change that adds a new file of checks or documents, or more lines
 * of them than of product past the allowance, where change.json quotes no
 * ask for them. Only added lines count, so a change that corrects or deletes
 * either passes. The standing budget is held first, ask or no ask.
 */
function refuseUpkeep(from, to, asked) {
  refuseBudget(from, to, asked);
  refuseMarkedSpecs(from, to);
  if (asked) return;
  const born = git(["diff", "--name-only", "--no-renames", "--diff-filter=A", from, to]).split("\n").filter((file) => UPKEEP.test(file));
  if (born.length) refuse(`the change adds ${born.length} new file(s) of checks or documents: ${born.join(", ")}. A new suite, walk or document waits for the owner's ask (CLAUDE.md, "Sizing the task"): drop it, or quote the owner's ask for it under "asked" in change.json and in the commit message`);
  let upkeep = 0;
  let product = 0;
  for (const line of git(["diff", "--numstat", "--no-renames", from, to]).split("\n")) {
    const [add, , file] = line.split("\t", 3);
    if (!file || add === "-") continue;
    if (UPKEEP.test(file)) upkeep += Number(add);
    else if (PRODUCT.test(file)) product += Number(add);
  }
  if (upkeep <= UPKEEP_FREE || upkeep <= product) return;
  refuse(`the change adds ${upkeep} line(s) of checks and documents (suites, walks, docs/) to ${product} of product. A check is written in scratch, run and deleted, and a document waits for the owner's ask (CLAUDE.md, "Sizing the task"). Take them out, or quote the owner's ask for them under "asked" in change.json`);
}

/**
 * Refuse a "gate" that leaves out `npm run analyze` where the change writes a
 * script and package.json names that stage: nothing after the commit lints it.
 *
 * @param {string} from
 * @param {string} to
 * @param {Array<string | string[]> | null | undefined} stages
 */
function refuseUnlinted(from, to, stages) {
  if (!stages || stages.flat().some((stage) => stage.includes("analyze"))) return;
  const pkg = path.join(REPO, "package.json");
  /** @type {unknown} */
  const parsed = fs.existsSync(pkg) ? JSON.parse(fs.readFileSync(pkg, "utf8")) : {};
  if (!(/** @type {{scripts?: Record<string, string>}} */ (parsed).scripts?.["analyze"])) return;
  const scripts = git(["diff", "--name-only", "--no-renames", "--diff-filter=AM", from, to]).split("\n").filter((file) => file.endsWith(".mjs"));
  if (scripts.length) refuse(`the change writes ${scripts.length} script(s) (${scripts.join(", ")}) and its "gate" leaves out \`npm run analyze\`, which lints them against their record; add it to "gate", or leave "gate" out`);
}

/**
 * Refuse a change that adds a tool script where change.json does not say which
 * published tool its content comes from. A renamed script is not a new one.
 *
 * @param {string} from
 * @param {string} to
 * @param {string | null} script
 */
function refuseScripts(from, to, script) {
  if (script) return;
  const born = git(["diff", "--name-only", "--find-renames", "--diff-filter=A", from, to]).split("\n").filter((file) => TOOL_SCRIPT.test(file) && !UPKEEP.test(file));
  if (born.length) refuse(`the change adds ${born.length} new tool script(s): ${born.join(", ")}. A script may read, show or dispatch what a published tool finds, and never measures in a tool's place (CLAUDE.md, "Sizing the task"). Say under "script" in change.json, and in the commit message, which tool its content comes from and what it does with it. One that measures by itself is dropped for a published tool's config, reporters and plugins; no ask lifts that`);
}

/**
 * Refuse a change that adds more net comment lines to `scripts/` than its code
 * earns, naming the longest blocks it adds. A comment moved between files nets
 * to nothing, and a line that only types something is not counted. `asked`
 * stands it down.
 */
function refuseComments(from, to, asked) {
  if (asked) return;
  const blocks = [];
  let file = "";
  let at = 0;
  let block = null;
  let net = 0;
  let code = 0;
  for (const line of git(["diff", "-U0", "--no-color", "--no-ext-diff", from, to, "--", "scripts/*.mjs"]).split("\n")) {
    const hunk = /^@@ -\S+ \+(\d+)/.exec(line);
    if (line.startsWith("+++ ")) file = line.slice(6);
    if (hunk) at = Number(hunk[1]);
    if (hunk || !/^[+-](?!\+\+ |-- )/.test(line)) {
      block = null;
      continue;
    }
    const text = line.slice(1).trim();
    const comment = /^(\/\/|\/\*|\*)/.test(text);
    if (TYPE_LINE.test(text)) {
      if (line.startsWith("+")) at++;
      continue;
    }
    if (line.startsWith("-")) {
      if (comment) net--;
      continue;
    }
    if (comment) {
      net++;
      if (!block) blocks.push(block = { where: `${file}:${at}`, lines: 0 });
      block.lines++;
    } else {
      block = null;
      if (text) code++;
    }
    at++;
  }
  const allowed = Math.max(COMMENTS_FREE, Math.floor(code / CODE_PER_COMMENT));
  if (net <= allowed) return;
  const longest = blocks.sort((a, b) => b.lines - a.lines).slice(0, 5).map((b) => `  ${b.where} (${b.lines} lines)`).join("\n");
  refuse(`the change adds ${net} net comment line(s) under scripts/ to ${code} of code, and that much code carries ${allowed}. A docstring says what the symbol does or returns, the caller's contract and one clause for a guard; argument and history go to DECISIONS or are deleted (.claude/rules/docs-doctrine.md, "Comments and docstrings"). The longest added:\n${longest}`);
}

/** The importer ratchet's checker, which holds the diff rules. */
const RATCHET_CHECK = "tools/importer/check-ratchet.mjs";

/**
 * Refuse a change that grows the importer ratchet (`tools/importer/ratchet.jsonl`):
 * a row, a read or a source added, a listed symbol changed with its row left as
 * it was, a pattern added where the ratchet lists code. The checker reads both
 * sides from git objects, and passes a repository whose `from` has no ratchet.
 * A repository without the checker has none of this. The one quote that stands a rule
 * down is `asked`, the `parse` rule (as it does `refuseUpkeep`); `touch` and `grow` have
 * no skip.
 */
function refuseRatchet(from, to, { asked }) {
  if (!inTree(RATCHET_CHECK)) return;
  const run = spawnSync(process.execPath, ["--expose-internals", path.join(REPO, RATCHET_CHECK), "--diff", from, to, ...(asked ? ["--skip", "parse"] : [])], { cwd: REPO, encoding: "utf8", maxBuffer: 1 << 26 });
  if (run.status === 0) return;
  refuse(`the importer ratchet only shrinks (${RATCHET_CHECK}, docs/importer/PIPELINE.md "Pipeline terms"):\n${(run.stderr || run.stdout || String(run.error ?? "no output")).trim()}\nA \`touch\` or \`grow\` line is fixed in this change: a change that reaches a listed symbol does that row's whole migration, every book and entry it serves moved to a staging-record transform that reads no source and named, and taken off the row (importer DECISIONS 2026-12-11). No quote skips it. A \`parse\` line is fixed by moving the pattern into a transform, or stood down by the owner's ask under "asked"`);
}

/** The quote keys of a change that the commit message text does not hold, whatever its line breaks. */
const unheldQuotes = (change, text) => QUOTES.filter((key) => change[key] && !holdsAsk(text, change[key]));

/**
 * The working tree's zero-context hunks against HEAD for one text file.
 * `headOpen` and `workOpen` mark the hunk where HEAD's last line, or the
 * working one, ends with no newline.
 */
function hunksOf(file) {
  const text = git(["diff", "-U0", "--no-color", "--no-ext-diff", "HEAD", "--", file]);
  const hunks = [];
  let side = "";
  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (m) {
      hunks.push({ oldStart: Number(m[1]), oldCount: m[2] === undefined ? 1 : Number(m[2]), newStart: Number(m[3]), minus: [], plus: [] });
    } else if (hunks.length) {
      const h = hunks.at(-1);
      if (line.startsWith("-")) h.minus.push(line.slice(1));
      else if (line.startsWith("+")) h.plus.push(line.slice(1));
      else if (line.startsWith("\\")) h[side === "-" ? "headOpen" : "workOpen"] = true;
      side = line.charAt(0);
    }
  }
  return hunks.flatMap(splitAtNewline);
}

/**
 * Git gives a line whose one change is its final newline as removed and added
 * again. The edit ledger counts no newline, so that pair is dropped and the
 * hunk read as what stands before it and what stands after it; the half nearer
 * the end keeps the marks. A hunk that is the pair alone stays as git gives it.
 */
function splitAtNewline(h) {
  let i = h.minus.length - 1;
  let j = h.headOpen ? h.plus.indexOf(h.minus[i]) : -1;
  if (j < 0 && h.workOpen) {
    j = h.plus.length - 1;
    i = h.minus.indexOf(h.plus[j]);
  }
  if (i < 0 || j < 0 || h.minus.length + h.plus.length === 2) return [h];
  // A side with no line is placed, as git places it, by the line it follows.
  const half = (minus, plus, oldAt, newAt) => ({ oldStart: minus.length ? oldAt : oldAt - 1, oldCount: minus.length, newStart: plus.length ? newAt : newAt - 1, minus, plus });
  const halves = [
    half(h.minus.slice(0, i), h.plus.slice(0, j), h.oldStart, h.newStart),
    half(h.minus.slice(i + 1), h.plus.slice(j + 1), h.oldStart + i + 1, h.newStart + j + 1),
  ].filter((x) => x.minus.length || x.plus.length);
  Object.assign(halves.at(-1), { headOpen: h.headOpen, workOpen: h.workOpen });
  return halves;
}

const isBinary = (file) => git(["diff", "--numstat", "HEAD", "--", file]).startsWith("-\t-");

/**
 * Apply the picked hunks to HEAD's lines, bottom-up, every removed line
 * checked. A zero-context insertion is placed by its old-side line, which no
 * skipped hunk above it can shift. The final newline is HEAD's unless a picked
 * hunk is marked as changing it: split at LF, a terminated file ends in an
 * empty element and an open one does not.
 */
function applyHunks(file, headLines, picked) {
  const out = headLines.slice();
  for (const h of picked.slice().sort((a, b) => b.oldStart - a.oldStart)) {
    if (h.minus.length !== h.oldCount) refuse(`${file}: the hunk at -${h.oldStart} counts ${h.oldCount} line(s) and lists ${h.minus.length}`);
    if (h.oldCount === 0) {
      out.splice(h.oldStart, 0, ...h.plus);
      continue;
    }
    h.minus.forEach((l, i) => {
      if (out[h.oldStart - 1 + i] !== l) refuse(`${file}: HEAD line ${h.oldStart + i} is not what the hunk removes`);
    });
    out.splice(h.oldStart - 1, h.oldCount, ...h.plus);
  }
  const end = picked.find((h) => h.headOpen || h.workOpen);
  if (end && !end.headOpen !== !end.workOpen) {
    if (end.workOpen) out.pop();
    else out.push("");
  }
  return out;
}

const same = (a, b) => a.length === b.length && a.every((l, i) => l === b[i]);
/** A change's modes in one spelling, so that two listings of them compare. */
const modesAs = (modes) => JSON.stringify(Object.entries(modes ?? {}).sort());

/** Refuse a text blob that holds a carriage return; a binary one is left alone. */
function refuseCarriageReturns(sha, file) {
  const blob = execFileSync("git", ["cat-file", "blob", sha], { cwd: REPO, maxBuffer: 1 << 28 });
  if (!blob.subarray(0, 8000).includes(0) && blob.includes(13)) refuse(`${file}: a carriage return in the content to commit`);
}

const short = (session) => session.slice(0, 8);
/** The git directory every work tree of this repository shares, where the edit ledger lives. */
const commonDir = () => path.resolve(REPO, git(["rev-parse", "--git-common-dir"]).trim());
const workingText = (file) => fs.readFileSync(path.join(REPO, file), "utf8");

/**
 * The edit ledger as this run reads it: every record by file, and the
 * sessions whose records are this change's.
 */
function readLedger(change) {
  const gitDir = commonDir();
  const records = readRecords(gitDir);
  const sessions = new Set([...records.values()].flat().map((r) => r.session));
  const mine = new Set(SESSION ? [SESSION] : []);
  for (const given of change.adopt) {
    const hits = [...sessions].filter((s) => s.startsWith(given));
    if (String(given).length < 8 || hits.length !== 1) refuse(`"adopt": ${JSON.stringify(given)} names ${hits.length} session(s) in the ledger; give eight characters or more of one session's id`, EXIT.usage);
    mine.add(hits[0]);
  }
  return { gitDir, records, mine };
}

/**
 * Whose one hunk is by the ledger.
 *
 * @param {{mine: Set<string>}} ledger The sessions whose hunk it would be:
 *   this change's, or another session's where the hunk is read from its seat.
 * @param {object[]} hunks Every hunk of the file, the one read among them.
 * @returns {null | {whose: "mine"|"peer"|"nobody"|"mixed", peers: string[], mine: number, unknown: number, keep: number[]|null, tied?: number}}
 *   null where no record names the file. `tied` counts the places of a mixed
 *   hunk that slides where the ledger cannot place it. `mine` and `unknown` count the
 *   hunk's lines this change's sessions wrote or removed and the lines no
 *   record accounts for; `peers` are the other sessions with a line in it,
 *   or among the writers a line given to nobody may belong to.
 *   `keep` is set on a mixed hunk that can be divided: the added lines that
 *   are this change's, by index. It can be divided when every line has a
 *   writer, the writers were read at the place git puts the hunk, and this
 *   change removed every line the hunk removes, so what is left behind is
 *   other sessions' added lines alone. A hunk that would divide into this
 *   change's removals and none of its added lines is the other session's
 *   ("peer") where that session removed a line put in the removed lines'
 *   place: its line stands where this change's stood, and the removal alone
 *   would take HEAD's line out for a line left behind.
 */
function verdictOf(ledger, blamed, hunk, hunks) {
  if (!blamed) return null;
  const writers = writersOf(blamed, hunk, hunks);
  if (!writers) return { whose: "nobody", peers: [], mine: 0, unknown: hunk.plus.length + hunk.minus.length, keep: null };
  const all = [...writers.added, ...writers.removed];
  const isMine = (who) => ledger.mine.has(who);
  const isPeer = (who) => who !== ORIGIN && who !== NOBODY && !isMine(who);
  const peers = [...new Set([...all, ...writers.among].filter(isPeer))].sort();
  // A tie the ledger cannot place gives every line to nobody. Where every
  // place names this change's sessions alone, the hunk is this change's
  // wherever it lies. Where every place names one of them beside another
  // writer, a line of this change's is in it wherever it lies, and `record`
  // refuses it rather than leave it.
  const tie = writers.readings;
  if (tie?.every((names) => names.every(isMine))) return { whose: "mine", peers: [], mine: all.length, unknown: 0, keep: null };
  if (tie?.[0].some((who) => isMine(who) && tie.every((names) => names.includes(who)))) return { whose: "mixed", peers, mine: 0, unknown: all.length, keep: null, tied: tie.length };
  const mine = all.filter(isMine).length;
  const unknown = all.filter((who) => !isMine(who) && !isPeer(who)).length;
  const whose = mine === all.length ? "mine" : mine ? "mixed" : peers.length ? "peer" : "nobody";
  const divides = whose === "mixed" && !unknown && !writers.slid && writers.removed.every(isMine);
  const keep = divides ? writers.added.flatMap((who, i) => (isMine(who) ? [i] : [])) : null;
  const overwritten = keep !== null && !keep.length && writers.replaced.some((line) => !isMine(line.by));
  return overwritten ? { whose: "peer", peers, mine, unknown, keep: null } : { whose, peers, mine, unknown, keep };
}

/**
 * Whether a file's content is one a commit holds: HEAD's, or an earlier
 * commit's of the same path. Content that is not was written by someone
 * before the ledger's first record of the file, and is nobody's.
 */
function committed(file, content) {
  if (content === null) return false;
  const blob = git(["hash-object", "--stdin", "--path", file], { input: content }).trim();
  if (blob === revParse(`HEAD:${file}`)) return true;
  try {
    return git(["log", "-1", "--format=%H", `--find-object=${blob}`, "--", file]).trim() !== "";
  } catch {
    return false; // git knows no such object, so no commit holds it
  }
}

/** Whether a file's content is exactly what HEAD holds of it. */
const atHead = (file, content) => content !== null && git(["hash-object", "--stdin", "--path", file], { input: content }).trim() === revParse(`HEAD:${file}`);

/** The writers of a hunk as the listing names them. */
const tagOf = (v) => (v ? ` [${[(v.mine || v.tied) && "me", ...v.peers.map((s) => `session ${short(s)}`), v.unknown && "no record"].filter(Boolean).join(" + ")}]` : "");

/**
 * The files this change's sessions wrote that change.json does not name: a
 * tracked file that differs from HEAD, read as `{}` reads it, and a new file
 * where every line is theirs. A file the working tree no longer holds is not
 * among them; a removal is named. A path under "leave" is not discovered.
 *
 * @param {boolean} [lenient] Answer a new file with other writers' lines in it
 *   as found, in place of refusing: it is read to say what a change leaves.
 */
function discover(change, ledger, lenient = false) {
  const out = { files: {}, added: [] };
  const named = new Set([...Object.keys(change.files), ...change.added, ...change.removed, ...change.leave].map(keyOf));
  const paths = new Map(git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).split("\0").filter(Boolean).map((f) => [keyOf(f), f]));
  for (const [key, list] of ledger.records) {
    if (named.has(key) || list.every((r) => !ledger.mine.has(r.session))) continue;
    const file = paths.get(key);
    if (!file || !inTree(file)) continue;
    if (headEntry(file)) {
      if (hashOf(file) !== revParse(`HEAD:${file}`)) out.files[file] = {};
      continue;
    }
    const { owners } = blame(ledger.gitDir, file, workingText(file), ledger.records);
    const others = owners.filter((who) => !ledger.mine.has(who)).length;
    if (others && others < owners.length) {
      if (!lenient) refuse(`${file}: new, and ${others} of its ${owners.length} line(s) are not this session's by the ledger; list it under "added" to take it whole`);
      out.added.push(file);
    } else if (!others) out.added.push(file);
  }
  return { files: Object.fromEntries(Object.entries(out.files).sort(([a], [b]) => (a < b ? -1 : 1))), added: out.added.sort() };
}

/**
 * The files this session wrote lines in that a change which names paths does
 * not name, and does not list under "leave": what it would silently leave
 * uncommitted. A modified file counts where one of its hunks is this
 * session's, wholly or in part; a file whose differences from HEAD are other
 * sessions' alone does not.
 */
function leftBehind(change, ledger) {
  if (!ledger.mine.size) return [];
  const found = discover(change, ledger, true);
  const left = [...found.added];
  for (const file of Object.keys(found.files)) {
    try {
      if (isBinary(file)) {
        left.push(file);
        continue;
      }
      const all = hunksOf(file);
      const blamed = blame(ledger.gitDir, file, workingText(file), ledger.records);
      const sole = blamed !== null && soleWriter(blamed, ledger.mine) && committed(file, blamed.origin);
      if (sole ? all.length : all.some((h) => ["mine", "mixed"].includes(verdictOf(ledger, blamed, h, all)?.whose))) left.push(file);
    } catch {
      left.push(file); // a file the ledger cannot read is left for its writer to say
    }
  }
  return left.sort();
}

/**
 * Pick this change's hunks and hash its whole and added files.
 *
 * A file with a pattern, a whole file and a named added file are taken on the
 * caller's word, and none of them can take a line the ledger gives another
 * session. Every other file is read by the ledger: a hunk is taken where all
 * of it is this change's, divided where it can be, and left where it is
 * another session's or nobody's. A file no one else has written since a
 * committed content is taken entire. A mode is taken on the caller's word and
 * listed: no record says who gave a file one.
 *
 * @param {object} [options]
 * @param {object} [options.pin] An earlier record. A file taken on the
 *   caller's word whose content differs from it stops the run, so no attempt
 *   takes in an edit made after the listing was read.
 * @returns {object} The record written. `settled` says nothing in it rests on
 *   the caller's word and no hunk it read went unaccounted for.
 */
function record({ pin = null } = {}) {
  const change = readChange({ resolved: false });
  const ledger = readLedger(change);
  const found = change.mine ? discover(change, ledger) : { files: {}, added: [] };
  const left = change.mine ? [] : leftBehind(change, ledger);
  if (left.length) refuse(`change.json names paths, and this session's recorded lines stand in ${left.length} file(s) it does not name: ${left.join(", ")}. Name them under "files" or "added", set "mine": true to take every file the ledger gives this session, or list them under "leave" to commit them later`);
  const rec = { hunks: {}, whole: {}, added: {}, modes: {}, claimed: [], paths: { files: {}, added: [] }, settled: !change.adopt.length && !change.removed.length };
  const claim = (file) => {
    rec.claimed.push(file);
    rec.settled = false;
  };
  const theirs = (sessions) => `the ledger gives ${sessions.map(short).join(", ")} a line in it. It is that session's to commit; "adopt" takes it where the owner rules it this change's`;

  for (const [file, spec] of Object.entries({ ...found.files, ...change.files })) {
    const named = file in change.files;
    if (!headEntry(file)) refuse(`${file}: HEAD does not track it; list it under "added"`);
    if (!inTree(file)) refuse(`${file}: the working tree does not hold it; list it under "removed"`);
    const binary = isBinary(file);
    if (binary && !spec.whole) refuse(`${file}: a binary file is taken whole or not at all`);
    const all = binary ? [] : hunksOf(file);
    const blamed = binary ? null : blame(ledger.gitDir, file, workingText(file), ledger.records);
    const own = spec.own ? new RegExp(spec.own) : null;
    const byLedger = !spec.whole && !own;
    // Where this change's sessions are the file's only writers since a
    // committed content, every hunk is theirs whatever lines git pairs up to
    // make it: from the ledger's first record, or since HEAD's content where
    // every other writer left the file as HEAD holds it (its work landed,
    // nothing in flight). A replay that pairs identical lines (a blank, a
    // brace) differently from git would otherwise give such a line to a
    // landed peer and leave it out. Elsewhere each hunk is read by the lines
    // it holds.
    const since = byLedger && blamed !== null ? soleSince(ledger.gitDir, file, workingText(file), ledger.mine, ledger.records) : null;
    const sole
      = byLedger
        && blamed !== null
        && ((soleWriter(blamed, ledger.mine) && committed(file, blamed.origin))
          || (since !== null && [since.start, ...since.others].every((content) => atHead(file, content))));
    const read = new Map(all.map((h) => [h, sole ? { whose: "mine", peers: [], mine: h.plus.length + h.minus.length, unknown: 0, keep: null } : verdictOf(ledger, blamed, h, all)]));
    let mine = all;
    if (byLedger) mine = all.filter((h) => read.get(h)?.whose === "mine" || read.get(h)?.keep);
    else if (own) mine = all.filter((h) => own.test([...h.minus, ...h.plus].join("\n")));

    console.log(`== ${file}: ${binary ? "binary" : `${all.length} hunk(s), ${mine.length} this change's`}${spec.whole ? ", taken whole" : ""}${byLedger ? ", by the ledger" : ""}`);
    for (const h of all) {
      const first = ([...h.plus, ...h.minus].find((l) => l.trim()) ?? "").slice(0, 96);
      const mark = !mine.includes(h) ? "left" : byLedger && read.get(h).keep ? "PART" : "MINE";
      console.log(`  ${mark} -${h.oldStart},${h.oldCount} (-${h.minus.length} +${h.plus.length})${tagOf(read.get(h))} ${first}`);
    }

    if (byLedger) {
      for (const h of all) {
        const v = read.get(h);
        if (v?.whose !== "mixed" || v.keep) continue;
        if (v.tied) {
          const way = v.peers.length ? `landing ${v.peers.map(short).join(", ")}'s lines first can settle where it lies, or it lands under "adopt" where the owner rules it this change's` : 'give the file an "own" pattern to take it on your word';
          refuse(`${file}: the hunk at -${h.oldStart} (-${h.minus.length} +${h.plus.length}) slides to ${v.tied} places the ledger cannot choose between, and at every one this session wrote a line of it beside ${v.peers.length ? `${v.peers.map(short).join(", ")}'s` : "lines no record accounts for"}; ${way}`);
        }
        if (v.peers.length) {
          // The hunk is read from each other session's seat: one that divides
          // none of it off there has nothing to land first, and a session
          // told to wait for it would wait for good.
          const lands = v.peers.some((peer) => verdictOf({ mine: new Set([peer]) }, blamed, h, all).keep !== null);
          const way = lands ? "it lands once theirs has, or" : "no part of it is theirs to land first by the ledger either, so it lands";
          refuse(`${file}: the hunk at -${h.oldStart} holds this session's lines and ${v.peers.map(short).join(", ")}'s, and they do not divide by line; ${way} under "adopt" where the owner rules it this change's`);
        }
        refuse(`${file}: the hunk at -${h.oldStart} holds this session's lines beside ${v.unknown} no record accounts for; give the file an "own" pattern to take the hunk on your word`);
      }
      if (!mine.length) {
        if (named) refuse(`${file}: the ledger gives this session none of its hunks; give "own", a pattern they match, to take them on your word`);
        console.log("  nothing of this session's is left in it; not taken");
        continue;
      }
      if (all.some((h) => !mine.includes(h) && read.get(h)?.whose === "nobody")) rec.settled = false;
    } else {
      const taken = [...new Set(mine.flatMap((h) => read.get(h)?.peers ?? []))];
      if (ledger.mine.size && taken.length) refuse(`${file}: ${spec.whole ? "listed whole" : "the pattern picks a hunk"}, and ${theirs(taken)}`);
      claim(file);
    }
    rec.paths.files[file] = spec;

    if (spec.whole) {
      if (mine.length !== all.length) refuse(`${file}: listed whole, and ${all.length - mine.length} hunk(s) do not match its pattern`);
      rec.whole[file] = hashOf(file);
      if (rec.whole[file] === revParse(`HEAD:${file}`)) refuse(`${file}: the working copy is what HEAD holds`);
      if (pin && pin.whole?.[file] !== rec.whole[file]) refuse(`${file}: listed whole, and it is not what the last \`record\` hashed; run \`record\` and read its listing again`);
    } else {
      if (spec.count != null && mine.length !== spec.count) refuse(`${file}: ${byLedger ? "the ledger" : "the pattern"} picks ${mine.length} hunk(s) and ${spec.count} are this change's`);
      if (!mine.length) refuse(`${file}: the pattern picks nothing`);
      rec.hunks[file] = mine.map((h) => {
        const keep = byLedger ? read.get(h).keep : null;
        return keep ? { minus: h.minus, plus: h.plus, keep } : { minus: h.minus, plus: h.plus };
      });
    }
  }

  for (const file of [...change.added, ...found.added]) {
    const named = change.added.includes(file);
    if (headEntry(file)) refuse(`${file}: listed as added, and HEAD tracks it`);
    if (!inTree(file)) refuse(`${file}: listed as added, and the working tree does not hold it`);
    rec.added[file] = hashOf(file);
    if (named) {
      const blamed = ledger.mine.size ? blame(ledger.gitDir, file, workingText(file), ledger.records) : null;
      const taken = [...new Set((blamed?.owners ?? []).filter((who) => who !== ORIGIN && who !== NOBODY && !ledger.mine.has(who)))];
      if (taken.length) refuse(`${file}: added, and ${theirs(taken)}`);
      if (pin && pin.added?.[file] !== rec.added[file]) refuse(`${file}: added, and it is not what the last \`record\` hashed; run \`record\` and read its listing again`);
      claim(file);
    }
    rec.paths.added.push(file);
    console.log(`== ${file}: added, ${rec.added[file]}${named ? "" : ", by the ledger"}`);
  }
  for (const file of change.removed) {
    if (!headEntry(file)) refuse(`${file}: listed as removed, and HEAD does not track it`);
    if (inTree(file)) refuse(`${file}: listed as removed, and the working tree still holds it`);
    console.log(`== ${file}: removed`);
  }
  for (const [file, given] of Object.entries(change.modes)) {
    const isAdded = rec.paths.added.includes(file);
    const held = isAdded ? "100644" : headEntry(file).split(/\s+/, 1)[0];
    if (!held) refuse(`${file}: "mode" names it, and HEAD does not track it; list it under "added" as well`);
    if (held !== "100644" && held !== "100755") refuse(`${file}: HEAD holds it as ${held}, which is not a file's mode`);
    if (held === given) refuse(`${file}: "mode" gives ${given}, the mode the commit holds for it with no word`);
    rec.modes[file] = given;
    rec.settled = false;
    console.log(`== ${file}: mode ${held} to ${given}${isAdded || file in rec.paths.files ? "" : ", with the content HEAD holds"}`);
  }
  if (pin && modesAs(pin.modes) !== modesAs(rec.modes)) refuse('"mode" is not what the last `record` listed; run `record` and read its listing again');
  if (!Object.keys(rec.paths.files).length && !rec.paths.added.length && !change.removed.length && !Object.keys(rec.modes).length) refuse("nothing in the working tree is this session's to commit, by the ledger");
  fs.writeFileSync(at("record.json"), JSON.stringify(rec, null, 1));
  console.log("recorded");
  return rec;
}

/**
 * Stage HEAD plus the recorded change, and answer the tree that makes.
 *
 * A recorded hunk is found in the working tree by its exact lines, so a hunk a
 * peer has since added to the file is left where it is, and one that has run
 * into a recorded hunk stops the build. Of a hunk `record` divided, the lines
 * it kept are applied and the rest are left. A whole or added file is taken
 * only while its content is what `record` hashed. A file's mode is HEAD's, or
 * the one change.json gives it, and never the working copy's.
 *
 * @param {object} [options]
 * @param {boolean} [options.shared] Stage on the repository's own index, which
 *   must hold nothing staged, in place of a private one reset to HEAD.
 * @returns {{tree: string, head: string, leftOut: Record<string, number>}}
 */
function build({ shared = false } = {}) {
  const change = readChange();
  if (!fs.existsSync(at("record.json"))) refuse("no hunk record; run `record` first");
  const rec = JSON.parse(fs.readFileSync(at("record.json"), "utf8"));
  if (modesAs(rec.modes) !== modesAs(change.modes)) refuse('"mode" is not what `record` listed; run `record` again');
  const env = shared ? process.env : { ...process.env, GIT_INDEX_FILE: at("private-index") };
  if (shared) {
    if (staged().length) refuse(`the shared index holds staged changes: ${staged().join(", ")}`, EXIT.peerStaging);
  } else {
    fs.rmSync(at("private-index"), { force: true });
    git(["read-tree", "HEAD"], { env });
  }

  const leftOut = {};
  const linesLeft = {};
  for (const [file, spec] of Object.entries(change.files)) {
    const headMode = headEntry(file).split(/\s+/, 1)[0];
    if (!headMode) refuse(`${file}: HEAD no longer tracks it`);
    const fileMode = change.modes[file] ?? headMode;
    let sha;
    if (spec.whole) {
      if (rec.whole[file] === undefined) refuse(`${file}: not on record; run \`record\` again`);
      const now = inTree(file) ? hashOf(file) : "missing";
      if (now !== rec.whole[file]) refuse(`${file}: listed whole, and its working copy is ${now} where ${rec.whole[file]} was recorded`);
      sha = git(["hash-object", "-w", "--", file]).trim();
    } else {
      if (!rec.hunks[file]) refuse(`${file}: not on record; run \`record\` again`);
      const current = hunksOf(file);
      const picked = rec.hunks[file].map((want, i) => {
        const found = current.filter((h) => same(h.minus, want.minus) && same(h.plus, want.plus));
        if (found.length !== 1) refuse(`${file}: recorded hunk ${i + 1} occurs ${found.length} time(s) in the working tree`);
        return found[0];
      });
      if (new Set(picked).size !== picked.length) refuse(`${file}: two recorded hunks matched one working-tree hunk`);
      leftOut[file] = current.length - picked.length;
      // Of a divided hunk only the lines on record are applied; the rest of it
      // stays in the working tree for the session that wrote it.
      const taken = picked.map((h, i) => {
        const keep = rec.hunks[file][i].keep;
        // A kept line with a left line after it ends with a newline in the working tree.
        return keep ? { ...h, plus: keep.map((k) => h.plus[k]), workOpen: h.workOpen && keep.includes(h.plus.length - 1) } : h;
      });
      const content = applyHunks(file, git(["show", `HEAD:${file}`]).split("\n"), taken).join("\n");
      linesLeft[file] = picked.reduce((n, h, i) => n + h.plus.length - taken[i].plus.length, 0);
      if (leftOut[file] || linesLeft[file]) refuseUnparsable(file, content, leftOut[file], linesLeft[file]);
      sha = git(["hash-object", "-w", "--stdin"], { input: content }).trim();
    }
    refuseCarriageReturns(sha, file);
    git(["update-index", "--cacheinfo", `${fileMode},${sha},${file}`], { env });
  }
  for (const file of change.added) {
    if (headEntry(file)) refuse(`${file}: listed as added, and HEAD tracks it`);
    const sha = inTree(file) ? git(["hash-object", "-w", "--", file]).trim() : "missing";
    if (sha !== rec.added[file]) refuse(`${file}: added, and its content is ${sha} where ${rec.added[file]} was recorded`);
    refuseCarriageReturns(sha, file);
    git(["update-index", "--add", "--cacheinfo", `${change.modes[file] ?? "100644"},${sha},${file}`], { env });
  }
  for (const file of change.removed) {
    if (inTree(file)) refuse(`${file}: listed as removed, and the working tree holds it again`);
    git(["update-index", "--force-remove", "--", file], { env });
  }
  // A path named for its mode alone keeps the blob HEAD holds, so a hunk the
  // working tree has in it stays there for the session that wrote it.
  for (const file of change.modeOnly) {
    const [headMode, , sha] = headEntry(file).split(/\s+/, 3);
    if (!headMode) refuse(`${file}: HEAD no longer tracks it`);
    git(["update-index", "--cacheinfo", `${change.modes[file]},${sha},${file}`], { env });
  }

  const tree = git(["write-tree"], { env }).trim();
  const changed = changedPaths("HEAD", tree).sort();
  if (JSON.stringify(changed) !== JSON.stringify(change.all)) refuse(`the tree changes [${changed.join(", ")}] and change.json names [${change.all.join(", ")}]`);
  refuseUpkeep("HEAD", tree, change.asked);
  refuseScripts("HEAD", tree, change.script);
  refuseComments("HEAD", tree, change.asked);
  refuseRatchet("HEAD", tree, change);
  // The owner's words are quoted where git keeps them, so a later reader can find who asked for what.
  const unheld = unheldQuotes(change, fs.existsSync(at("commit-msg.txt")) ? fs.readFileSync(at("commit-msg.txt"), "utf8") : "");
  if (unheld.length) refuse(`change.json gives words under ${unheld.map((k) => `"${k}"`).join(" and ")} and commit-msg.txt does not hold them; write them in the commit message too`);
  return { tree, head: revParse("HEAD"), leftOut, linesLeft };
}

const report = ({ tree, head, leftOut, linesLeft = {} }) => {
  console.log(`base ${head}\ntree ${tree}`);
  for (const [file, n] of Object.entries(leftOut)) if (n) console.log(`left out: ${n} hunk(s) in ${file} that are not this change's`);
  for (const [file, n] of Object.entries(linesLeft)) if (n) console.log(`left out: ${n} line(s) of divided hunks in ${file}, given to another writer`);
};

/** Extensions whose content a parse can check, and the check: true where the text parses. */
const PARSERS = {
  ".json": (text) => {
    try {
      JSON.parse(text);
      return true;
    } catch {
      return false;
    }
  },
  ...Object.fromEntries([".mjs", ".js", ".cjs"].map((ext) => [ext, (text) => {
    const probe = at(`parse-probe${ext}`);
    fs.writeFileSync(probe, text);
    try {
      return spawnSync(process.execPath, ["--check", probe], { windowsHide: true }).status === 0;
    } finally {
      fs.rmSync(probe, { force: true });
    }
  }])),
};

/**
 * Refuse a file committed in part whose committed content no longer parses
 * while its working copy does: what was left out of it (a hunk, or the lines
 * of a divided hunk given to another writer) broke it, and that commit would
 * ship a file nobody wrote.
 */
function refuseUnparsable(file, content, hunks, lines) {
  const parses = PARSERS[path.extname(file).toLowerCase()];
  if (!parses || parses(content) || !parses(workingText(file))) return;
  const what = [hunks && `${hunks} hunk(s)`, lines && `${lines} line(s) of divided hunks`].filter(Boolean).join(" and ");
  refuse(`${file}: with ${what} left out, the content to commit does not parse and the working copy does. Read the listing: where the left lines are this change's, take the file whole (under "adopt" where the ledger names another session)`);
}

/**
 * Remove every link in the clone, each as the link itself and never through
 * it: a recursive delete that follows one empties the directory it points at.
 */
function dropLinks(change) {
  const clone = at("clone");
  if (!fs.existsSync(clone)) return;
  const candidates = new Set([...change.link, ...fs.readdirSync(clone)]);
  for (const rel of candidates) {
    const link = path.join(clone, rel);
    if (!fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) continue;
    try {
      fs.unlinkSync(link);
    } catch {
      fs.rmdirSync(link);
    }
    if (fs.lstatSync(link, { throwIfNoEntry: false })) refuse(`could not remove the link ${link}; remove it by hand before anything deletes the clone`);
  }
}

function dropClone(change) {
  dropLinks(change);
  fs.rmSync(at("clone"), { recursive: true, force: true });
}

/**
 * Make the scratch clone hold one tree on one commit. A clone and not an
 * export: a check that reads git history has none to read in an export, and
 * passes there without having run.
 */
function freshClone(change, commit, tree) {
  const clone = at("clone");
  dropClone(change);
  git(["clone", "-q", "--shared", "--no-checkout", REPO, clone]);
  git(["-C", clone, "checkout", "-q", "--detach", commit]);
  if (tree) git(["-C", clone, "read-tree", "-u", "--reset", tree]);
  const want = tree ?? revParse(`${commit}^{tree}`);
  const holds = git(["-C", clone, "write-tree"]).trim();
  if (holds !== want) refuse(`the clone holds ${holds}, not ${want}`);
  for (const rel of change.link) {
    const from = path.join(REPO, rel);
    const to = path.join(clone, rel);
    if (!fs.existsSync(from) || fs.lstatSync(to, { throwIfNoEntry: false })) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.symlinkSync(from, to, "junction");
  }
}

/** Stop a command line and everything it started: stopping the shell alone leaves its children running. */
function killTree(child) {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
}

/** The commit `postgate` reads a landed range from; the clone's HEAD is the base everywhere else. */
let GATE_BASE = null;

/** Run one command line in the clone, keep its output in a log beside the change, and answer how it ended. */
function start(cmd, logName, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    // ACKS_MAIN_TREE names the tree the clone was made from: validate's checks that read a sibling repo resolve it beside that tree, since none exists beside the clone.
    // ACKS_GATE_BASE is the commit the change is read against where the clone's HEAD is not it: `analyze` lints the files between.
    const base = GATE_BASE ? { ACKS_GATE_BASE: GATE_BASE } : {};
    const child = spawn(cmd, { cwd: at("clone"), shell: true, windowsHide: true, detached: process.platform !== "win32", env: { ...process.env, ACKS_MAIN_TREE: REPO, ...base } });
    let output = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (d) => (output += d));
    }
    child.on("close", (code) => {
      clearTimeout(timer);
      const status = timedOut ? "timeout" : code;
      const seconds = Math.round((Date.now() - started) / 1000);
      fs.writeFileSync(at(logName), `$ ${cmd}\n${output}\n--- exit ${status} in ${seconds}s ---\n`);
      console.log(`${cmd}: exit ${status} in ${seconds}s (${logName})`);
      resolve({ cmd, status, seconds, output });
    });
  });
}

/**
 * Run the stages in order, the command lines of one stage side by side, and
 * stop after the first stage that is not green.
 *
 * @returns {Promise<{green: boolean, results: object[]}>} `green` only when
 *   every command line of every stage ran and exited 0.
 */
async function runStages(stages, label, timeoutMs) {
  const results = [];
  let n = 0;
  for (const stage of stages) {
    const cmds = Array.isArray(stage) ? stage : [stage];
    const done = await Promise.all(cmds.map((cmd) => start(cmd, `${label}-${++n}.log`, timeoutMs)));
    results.push(...done);
    if (done.some((r) => r.status !== 0)) break;
  }
  const expected = stages.flat().length;
  return { green: results.length === expected && results.every((r) => r.status === 0), results };
}

/**
 * The gate package.json names: validate's seconds-long lang check first, so a
 * missing key is refused before minutes go on the rest, then the static
 * analysis on its own, then packs, then validate beside the tests.
 */
function defaultStages({ carry = false } = {}) {
  const pkgFile = path.join(at("clone"), "package.json");
  const scripts = fs.existsSync(pkgFile) ? (JSON.parse(fs.readFileSync(pkgFile, "utf8")).scripts ?? {}) : {};
  const side = [!carry && scripts.validate && "npm run validate", scripts.test && "npm test"].filter(Boolean);
  const fast = !carry && scripts.validate && scripts["validate:lang"] && "npm run validate:lang";
  const stages = [fast, scripts.analyze && "npm run analyze", scripts["build:packs"] && "npm run build:packs", side.length > 1 ? side : side[0]].filter(Boolean);
  if (carry && !scripts.test) return defaultStages();
  if (!stages.length) refuse('package.json names none of build:packs, validate, test; give "gate" in change.json', EXIT.usage);
  return stages;
}

/** The lease this run holds, from `landing` until its body returns. */
let LEASE = null;

/**
 * Run `body` holding the landing lease, so no other run of this tool gates or
 * commits in this repository until it returns. A lease another run holds is
 * waited for, `--wait` minutes at most, and its holder named as the wait
 * starts.
 */
async function landing(body) {
  const gitDir = commonDir();
  const minutes = Number(option("--wait") ?? WAIT_MINUTES);
  if (!(minutes >= 0)) refuse("--wait takes a number of minutes", EXIT.usage);
  const name = (held) => `${held?.session ? `session ${short(held.session)}` : "another run"}${held?.since ? `, since ${new Date(held.since).toTimeString().slice(0, 8)}` : ""}${held?.change ? `, for ${held.change}` : ""}`;
  let last = null;
  const lease = await acquire(gitDir, { session: SESSION, change: DIR }, {
    waitMs: minutes * 60_000,
    onWait: (held) => {
      last = held;
      console.log(`the landing lease is held by ${name(held)}; waiting ${minutes} minute(s) at most`);
    },
  });
  if (!lease) refuse(`the landing lease is still held by ${name(last)}; nothing gated, nothing staged`, EXIT.leaseHeld);
  if (lease.waitedMs >= 1000) console.log(`took the landing lease after ${Math.round(lease.waitedMs / 1000)}s`);
  LEASE = { gitDir, token: lease.token };
  try {
    return await body();
  } finally {
    LEASE = null;
    lease.stop();
  }
}

async function gate() {
  const change = readChange();
  const built = build();
  refuseUnlinted("HEAD", built.tree, change.gate);
  report(built);
  freshClone(change, built.head, built.tree);
  let run;
  try {
    run = await runStages(change.gate ?? defaultStages(), "gate", change.timeoutMs);
  } finally {
    dropLinks(change);
  }
  const output = run.results.map((r) => r.output).join("\n");
  const missing = change.expect.filter((text) => !output.includes(text));
  for (const text of missing) console.log(`expected in the gate's output and absent: ${text}`);
  if (!run.green || missing.length) refuse("the gate is not green; nothing recorded");
  const stages = run.results.map(({ cmd, status, seconds }) => ({ cmd, status, seconds }));
  fs.writeFileSync(at("gated.json"), JSON.stringify({ tree: built.tree, head: built.head, at: new Date().toISOString(), stages }, null, 1));
  console.log(`GREEN: recorded ${built.tree} on ${built.head}`);
}

/**
 * Decide whether a gate result holds on a base that moved under it, and
 * answer the tree and base to commit.
 *
 * It holds when the gated base is an ancestor of HEAD, the commits that
 * landed write none of this change's files and no gate tooling, the rebuilt
 * tree holds the gated blob for every file of the change, and the carry
 * stages pass on that tree. Every other case is a moved base: gate again.
 */
async function carryOver(change, gated) {
  const head = revParse("HEAD");
  try {
    git(["merge-base", "--is-ancestor", gated.head, head]);
  } catch {
    refuse(`the gated base ${gated.head} is not an ancestor of HEAD`, EXIT.movedBase);
  }
  const landed = changedPaths(gated.head, head);
  const mine = landed.filter((f) => change.all.includes(f));
  if (mine.length) refuse(`a commit that landed writes this change's files (${mine.join(", ")}); gate again`, EXIT.movedBase);
  const tooling = landed.filter((f) => change.tooling.test(f));
  if (tooling.length) refuse(`a commit that landed writes gate tooling (${tooling.join(", ")}); gate again`, EXIT.movedBase);

  const rebuilt = build();
  const blobs = (tree) => git(["ls-tree", "-r", tree, "--", ...change.all]);
  if (blobs(rebuilt.tree) !== blobs(gated.tree)) refuse("the rebuilt tree does not hold the gated content for this change's files; gate again", EXIT.movedBase);
  freshClone(change, rebuilt.head, rebuilt.tree);
  let run;
  try {
    run = await runStages(change.carry ?? defaultStages({ carry: true }), "carry", change.timeoutMs);
  } finally {
    dropLinks(change);
  }
  if (!run.green) refuse("the carry stages are not green on the rebuilt tree; nothing staged");
  console.log(`carrying ${landed.length} landed path(s) from ${gated.head} to ${rebuilt.head}`);
  return { tree: rebuilt.tree, base: rebuilt.head, carried: true };
}

/**
 * Ask the repository's leak scanner about the change set before staging. The
 * pre-commit hook takes a flagged file out of the commit, so asking first
 * means the commit either holds the gated tree or is not made. The scanner
 * asked is the one that hook runs, which `SCANNER_DIRS` finds. It is asked
 * about `tree`, the tree to be committed, as the hook reads the index that
 * tree is staged to: the working copy holds peers' hunks beside this change's.
 */
async function leakScan(paths, tree) {
  const scanner = SCANNER_DIRS.map((dir) => path.join(REPO, dir, "ip-scan.mjs")).find((file) => fs.existsSync(file));
  if (!scanner) return;
  const { scanPaths } = await import(pathToFileURL(scanner).href);
  if (typeof scanPaths !== "function") return;
  const { errors } = scanPaths(REPO, paths, { from: tree });
  if (errors.length) refuse(`the leak scanner flags the change set:\n${errors.join("\n")}`);
}

/**
 * Give the working copy of each file the commit gave a mode that mode, where
 * this repository's git reads a file's mode from the file. Left as it was, the
 * copy reads as modified to every session from this commit on. Where git reads
 * none (`core.fileMode` false, as git on Windows sets it) there is nothing to
 * level. A copy that cannot be changed is named and the commit stands.
 */
function levelModes(change) {
  const paths = Object.keys(change.modes).filter(inTree);
  if (!paths.length) return;
  let reads = "true"; // what git takes it for where no config sets it
  try {
    reads = git(["config", "--type=bool", "--get", "core.fileMode"]).trim();
  } catch {
    // no config sets it
  }
  if (reads !== "true") return;
  for (const file of paths) {
    const full = path.join(REPO, file);
    try {
      const now = fs.statSync(full).mode & 0o777;
      const next = change.modes[file] === "100755" ? now | ((now & 0o444) >> 2) : now & ~0o111;
      if (next !== now) fs.chmodSync(full, next);
    } catch (error) {
      console.log(`${file}: the commit holds it as ${change.modes[file]} and its working copy could not be given that mode (${error.message}); \`git status\` lists it until it is`);
    }
  }
}

async function commit({ carry = false } = {}) {
  const change = readChange();
  if (!fs.existsSync(at("gated.json"))) refuse("no gated tree on record; run `gate` first");
  if (!fs.existsSync(at("commit-msg.txt"))) refuse(`no commit message at ${at("commit-msg.txt")}`);
  const gated = JSON.parse(fs.readFileSync(at("gated.json"), "utf8"));
  // Staging that is not this run's is a peer between `git add` and `git commit`:
  // its commit lands in moments and moves the base, so nothing is built over it.
  if (staged().length) refuse(`the shared index holds staged changes: ${staged().join(", ")}`, EXIT.peerStaging);

  let want = { tree: gated.tree, base: gated.head, carried: false };
  if (revParse("HEAD") !== gated.head) {
    if (!carry) refuse(`HEAD moved off the gated base ${gated.head}`, EXIT.movedBase);
    want = await carryOver(change, gated);
  } else {
    const again = build();
    if (again.tree !== gated.tree) refuse(`the tree is now ${again.tree}, and ${gated.tree} is what passed:\n${git(["diff", "--no-renames", "--stat", gated.tree, again.tree])}`);
  }
  await leakScan([...Object.keys(change.files), ...change.added], want.tree);

  // Past the build below, whatever is staged under the change's paths is this
  // run's own, and is this run's to unstage.
  const unstage = () => {
    try {
      git(["reset", "-q", "HEAD", "--", ...change.all]);
    } catch (error) {
      console.error(`could not unstage: ${error.stderr ?? error.message}`);
    }
  };
  // A lease is taken from a run whose heartbeat stopped, and a run that
  // stopped only for a while is still here. It writes nothing shared once
  // the lease is another's.
  if (!LEASE || !holds(LEASE.gitDir, LEASE.token)) refuse("the landing lease is no longer this run's; nothing staged");
  try {
    const onShared = build({ shared: true });
    if (onShared.tree !== want.tree) refuse(`the shared index made ${onShared.tree}, not ${want.tree}`);
    if (revParse("HEAD") !== want.base) refuse("HEAD moved while staging", EXIT.movedBase);
    let made;
    for (let attempt = 1; ; attempt++) {
      made = spawnSync("git", ["commit", "-F", at("commit-msg.txt")], { cwd: REPO, encoding: "utf8" });
      if (made.status === 0 || attempt >= LOCK_TRIES || !(made.stderr ?? "").includes("index.lock")) break;
      sleep(LOCK_WAIT_MS);
    }
    process.stdout.write(made.stdout ?? "");
    process.stderr.write(made.stderr ?? "");
    if (made.status !== 0) refuse(`git commit exited ${made.status}`);
  } catch (error) {
    if (error instanceof Refusal && error.code === EXIT.peerStaging) throw error;
    unstage();
    if (error instanceof Refusal) refuse(`${error.message}; unstaged again`, error.code);
    throw error;
  }

  const sha = revParse("HEAD");
  const tree = revParse("HEAD^{tree}");
  const parent = revParse("HEAD~1");
  console.log(`commit ${sha}\ntree   ${tree}\nparent ${parent}`);
  if (tree !== want.tree || parent !== want.base) refuse("the commit is NOT the gated tree on its base; look at it before anything else");
  levelModes(change);
  if (want.carried) console.log(`OK: the commit holds the gated files on the moved base; run \`postgate ${sha}\`, and the carry stands once that is green`);
  else console.log("OK: the commit holds the gated tree on the gated base");
}

async function postgate() {
  const sha = argv[1] && !argv[1].startsWith("--") ? revParse(`${argv[1]}^{commit}`) : refuse("postgate takes a commit", EXIT.usage);
  const change = readChange();
  // A topic's commits are made by hand in its worktree, so its landing is where they are counted.
  const base = git(["merge-base", "HEAD", sha]).trim();
  refuseUpkeep(base, sha, change.asked);
  refuseScripts(base, sha, change.script);
  refuseUnlinted(base, sha, change.gate);
  refuseComments(base, sha, change.asked);
  refuseRatchet(base, sha, change);
  const unheld = unheldQuotes(change, git(["log", "--format=%B", `${base}..${sha}`]));
  if (unheld.length) refuse(`change.json gives words under ${unheld.map((k) => `"${k}"`).join(" and ")} and no commit message from ${base.slice(0, 8)} to ${sha.slice(0, 8)} holds them`);
  freshClone(change, sha, null);
  let run;
  GATE_BASE = base;
  try {
    run = await runStages(change.gate ?? defaultStages(), "postgate", change.timeoutMs);
  } finally {
    GATE_BASE = null;
    dropLinks(change);
  }
  const output = run.results.map((r) => r.output).join("\n");
  const missing = change.expect.filter((text) => !output.includes(text));
  if (!run.green || missing.length) refuse(`the full gate is not green on ${sha}`);
  console.log(`GREEN: the full gate passes on ${sha}`);
}

async function ship() {
  const attempts = Number(option("--attempts") ?? 4);
  // The listing `record` prints is the one place a hunk taken on the caller's
  // word can be checked against whose it is, so a run that takes one starts
  // from a record someone has read, and every attempt holds whole and added
  // files to it. Where the ledger accounts for everything read, no listing
  // decides anything.
  let pin = fs.existsSync(at("record.json")) ? JSON.parse(fs.readFileSync(at("record.json"), "utf8")) : null;
  if (!pin) {
    pin = record();
    if (!pin.settled) refuse("the listing above takes something on this change's word, or leaves a hunk no record accounts for; read it, then run `ship` again");
  }
  // Under the lease the base moves only by a commit made around this tool, so
  // a second attempt is the exception it was the rule for.
  await landing(async () => {
    for (let n = 1; n <= attempts; n++) {
      console.log(`--- attempt ${n} of ${attempts} on ${revParse("HEAD")}`);
      try {
        if (staged().length) refuse(`the shared index holds staged changes: ${staged().join(", ")}`, EXIT.peerStaging);
        pin = record({ pin });
        await gate();
        await commit();
        return;
      } catch (error) {
        if (!(error instanceof Refusal) || error.code !== EXIT.movedBase || n === attempts) throw error;
        console.log(`${error.message}\nthe base moved under attempt ${n}; going again`);
      }
    }
  });
}

/**
 * Ship, push and clean, reported in one line. `ship` runs as a child with its
 * output in <dir>/land.log, so what a caller reads is the commit, whether it
 * is pushed, and each gate stage's time. A stop prints the log's last lines
 * under its reason, the listing among them, and exits as `ship` did. The push
 * names the commit's own sha, so nothing landed above it goes with it.
 */
function land() {
  const log = at("land.log");
  const fd = fs.openSync(log, "w");
  const passed = argv.slice(1).filter((a) => a !== "--no-push");
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "ship", ...passed], { cwd: REPO, stdio: ["ignore", fd, fd] });
  fs.closeSync(fd);
  const text = fs.readFileSync(log, "utf8");
  if (child.status !== 0) refuse(`ship stopped (exit ${child.status}); ${log} holds its run, ending:\n${lines(text).slice(-15).join("\n")}`, child.status || EXIT.refused);
  const sha = (/^commit ([0-9a-f]{40})$/m.exec(text))?.[1];
  if (!sha) refuse(`ship exited 0 and printed no commit; read ${log}`);
  const last = text.slice(Math.max(0, text.lastIndexOf("--- attempt")));
  const stages = [...last.matchAll(/^(.+?): exit 0 in (\d+s) \(gate-/gm)].map((m) => `${m[1].replace(/^npm (run )?/, "")} ${m[2]}`);
  let pushed = "not pushed (--no-push)";
  if (!argv.includes("--no-push")) {
    try {
      git(["push", "origin", `${sha}:refs/heads/${git(["rev-parse", "--abbrev-ref", "HEAD"]).trim()}`]);
      pushed = "pushed";
    } catch (error) {
      pushed = `NOT pushed: ${lines(String(error.stderr ?? error.message)).pop()}`;
    }
  }
  MODES.clean();
  console.log(`landed ${sha} ${pushed}; gate: ${stages.join(", ") || "no stages"}; ${log}`);
  // What the commit left of the working tree is said beside it, not only in the log.
  for (const left of new Set(last.match(/^left out: .*$/gm))) console.log(left);
}

const MODES = {
  record: () => void record(),
  build: () => report(build()),
  gate: () => landing(gate),
  commit: () => landing(() => commit({ carry: argv.includes("--carry") })),
  postgate,
  ship,
  land,
  clean: () => {
    dropClone(readChange());
    fs.rmSync(at("private-index"), { force: true });
    prune(commonDir());
  },
};

try {
  if (!MODES[mode] || !DIR) refuse("usage: node commit-own-hunks.mjs record | build | gate | commit [--carry] | postgate <sha> | ship [--attempts N] | land [--no-push] | clean, each with --change <dir> [--session <id>] [--wait <minutes>]", EXIT.usage);
  const real = (p) => fs.realpathSync.native(p).toLowerCase();
  const top = git(["rev-parse", "--show-toplevel"]).trim();
  if (real(top) !== real(REPO)) refuse(`run from the repository root (${top})`, EXIT.usage);
  const inside = path.relative(REPO, DIR);
  if (!inside.startsWith("..") && !path.isAbsolute(inside)) refuse("the change directory lies outside the repository", EXIT.usage);
  await MODES[mode]();
} catch (error) {
  if (!(error instanceof Refusal)) throw error;
  console.error(`REFUSED: ${error.message}`);
  process.exit(error.code);
}
