/**
 * Claude Code PreToolUse hook (Edit, Write, MultiEdit): shows the importer
 * ratchet row before the work starts. An edit that changes the code of a symbol
 * `tools/importer/ratchet.jsonl` lists is denied once, with the row as the
 * reason; the same edit repeated passes. The row says what the symbol still
 * reads, which sources it serves and what to move, so a change reaches the new
 * path (docs/importer/PIPELINE.md, "Pipeline terms") without anyone remembering.
 *
 * The edit is applied in memory and the symbol's tokens compared before and
 * after, comments and whitespace aside, as `check-ratchet.mjs` compares them at
 * commit. Where the result does not parse, the symbols the old text overlaps
 * stand in. A file with no row is let through before any parser loads.
 *
 * The tree is the one the file sits in, found by walking up to its `.git`, so a
 * topic's linked worktree is covered (the edit ledger stands down there; this
 * does not). The memo is `<git dir>/acks-ratchet/<session>.json`, keyed by the
 * agent too, so a subagent sees a row its parent has already seen.
 *
 * A shell command (Bash, PowerShell) can edit a file no edit tool names, so it
 * is judged by what it leaves: the hook notes when the command starts, and
 * after it compares every listed file written since then with `HEAD`, in the
 * tree and its linked worktrees. The row is shown then, once, to the agent
 * that ran the command; another session's write in the same moment shows too.
 *
 * Needs `--expose-internals`. Every failure of its own exits 0 with nothing
 * said: the hook never blocks except to show a row.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

/** @typedef {{id: string, path: string, symbol: string, reads: string, note: string, transform?: string|null, sources: Record<string, string|string[]>|null, sourceReads: Record<string, number>}} Row a ratchet row */
/** @typedef {{name: string, ranges: [number, number][]}} Listed a top-level symbol of a module */
/** @typedef {{parseModule: (text: string) => object, symbolsOf: (parsed: object) => Listed[], streamOf: (parsed: object, symbol: Listed|null, skip: [number, number][]) => string}} Parser `ratchet-symbols.mjs` */
/** @typedef {{old_string?: string, new_string?: string, replace_all?: boolean}} Edit */
/** @typedef {{tool_name: string, tool_use_id?: string, hook_event_name?: string, agent_id?: string, session_id?: string, cwd?: string, tool_input?: Edit & {file_path?: string, content?: string, edits?: Edit[]}}} Payload */
/** @typedef {{root: string, gitDir: string}} Tree */

/** Reads all of stdin as UTF-8. */
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * The work tree root and git directory holding `file`, or null. A linked tree's `.git` file names its own directory.
 * @param {string} file
 * @returns {Tree|null}
 */
function locate(file) {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const dot = path.join(dir, ".git");
    const stat = fs.statSync(dot, { throwIfNoEntry: false });
    if (stat) {
      if (stat.isFile()) {
        const named = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dot, "utf8"));
        return named ? { root: dir, gitDir: path.resolve(dir, named[1].trim()) } : null;
      }
      return { root: dir, gitDir: dot };
    }
    if (path.dirname(dir) === dir) return null;
  }
}

/**
 * Applies the tool's edits to `text`; null where an old string is absent.
 * @param {string} text
 * @param {NonNullable<Payload["tool_input"]>} input
 * @returns {string|null}
 */
function apply(text, input) {
  if (typeof input.content === "string") return input.content;
  const edits = Array.isArray(input.edits) ? input.edits : [input];
  let out = text;
  for (const e of edits) {
    if (typeof e.old_string !== "string" || typeof e.new_string !== "string" || !e.old_string) return null;
    if (!out.includes(e.old_string)) return null;
    const put = e.new_string;
    out = e.replace_all ? out.split(e.old_string).join(put) : out.replace(e.old_string, () => put);
  }
  return out;
}

/** @param {string} t */
const unix = (t) => t.replaceAll("\r\n", "\n");

/**
 * Writes the denial the tool shows its agent.
 * @param {string} reason
 */
function deny(reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
}

/**
 * The rows of the tree at `root`, none where it holds no backlog.
 * @param {string} root
 * @returns {Row[]}
 */
function rowsOf(root) {
  const backlog = path.join(root, "tools", "importer", "ratchet.jsonl");
  if (!fs.existsSync(backlog)) return [];
  return fs.readFileSync(backlog, "utf8").split("\n").filter(Boolean).map((l) => /** @type {Row} */ (JSON.parse(l)));
}

/**
 * A module of the ratchet's in the tree at `root`.
 * @param {string} root
 * @param {string} name
 * @returns {Promise<object>}
 */
const importerTool = (root, name) => import(pathToFileURL(path.join(root, "tools", "importer", name)).href);

/**
 * The parser the gate counts with, or null where this process was not started with `--expose-internals`.
 * @param {string} root
 * @returns {Promise<Parser|null>}
 */
async function symbolsModule(root) {
  try {
    createRequire(import.meta.url)("internal/deps/acorn/acorn/dist/acorn");
  } catch {
    return null;
  }
  return /** @type {Parser} */ (await importerTool(root, "ratchet-symbols.mjs"));
}

/**
 * The rows whose symbol's tokens differ between two texts of one file.
 *
 * @param {Parser} sym
 * @param {Row[]} rows the file's rows
 * @param {string} before
 * @param {string} after
 * @param {string} [old] the text an edit replaced, which decides by overlap where `after` does not parse
 */
function touchedRows(sym, rows, before, after, old = "") {
  const was = sym.parseModule(before);
  const wasSymbols = sym.symbolsOf(was);
  /** @type {object|null} */
  let now = null;
  /** @type {Listed[]} */
  let nowSymbols = [];
  try {
    now = sym.parseModule(after);
    nowSymbols = sym.symbolsOf(now);
  } catch {
    /* an edit mid-way through a rewrite: the overlap decides */
  }
  const listed = new Set(rows.map((r) => r.symbol));
  /** @type {(symbols: Listed[], self: string) => [number, number][]} */
  const skipOf = (symbols, self) => symbols.filter((s) => listed.has(s.name) && s.name !== self).flatMap((s) => s.ranges);
  /** @type {(ranges: [number, number][], range: [number, number]) => boolean} */
  const inside = (ranges, [from, to]) => ranges.some(([x, y]) => from >= x && to <= y);
  return rows.filter((row) => {
    const b = row.symbol === "*" ? null : wasSymbols.find((s) => s.name === row.symbol);
    if (b === undefined) return false;
    if (!now) {
      const at = old ? before.indexOf(old) : -1;
      if (at < 0) return true;
      return b === null || b.ranges.some(([x, y]) => at < y && at + old.length > x);
    }
    const t = row.symbol === "*" ? null : nowSymbols.find((s) => s.name === row.symbol);
    if (t === undefined) return true;
    const skipB = skipOf(wasSymbols, row.symbol).filter((r) => b === null || inside(b.ranges, r));
    const skipT = skipOf(nowSymbols, row.symbol).filter((r) => t === null || inside(t.ranges, r));
    return sym.streamOf(was, b, skipB) !== sym.streamOf(now, t, skipT);
  });
}

/**
 * The rows of `touched` this agent has not been shown in this session, which are shown from now on.
 * @param {string} gitDir
 * @param {Payload} payload
 * @param {string} session
 * @param {Row[]} touched
 */
function unseen(gitDir, payload, session, touched) {
  if (!touched.length) return [];
  const dir = path.join(gitDir, "acks-ratchet");
  const memoFile = path.join(dir, `${session}.json`);
  /** @type {Record<string, string[]>} */
  let memo = {};
  try {
    memo = /** @type {Record<string, string[]>} */ (JSON.parse(fs.readFileSync(memoFile, "utf8")));
  } catch {
    /* none yet */
  }
  const who = payload.agent_id ?? "-";
  const seen = new Set(memo[who]);
  const fresh = touched.filter((r) => !seen.has(r.id));
  if (!fresh.length) return [];
  memo[who] = [...seen, ...fresh.map((r) => r.id)];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(memoFile, JSON.stringify(memo));
  return fresh;
}

/**
 * One row as the notice shows it.
 * @param {Row} r
 */
function rowText(r) {
  const reads = Object.entries(r.sourceReads).map(([k, n]) => `${k} x${n}`).join(", ") || "none";
  const unlisted = r.reads === "records" ? "none: it picks a text by its words, so take each such read out and delete the row" : "not yet audited (fill it in on this touch)";
  const sources = r.sources === null ? unlisted : Object.entries(r.sources).map(([b, v]) => `${b}: ${v === "*" ? "all" : v.length}`).join("; ") || "none";
  return `  ${r.id}  ${r.path}  ${r.symbol}  (${r.reads}; ${r.note})\n    sources: ${sources}\n    source reads: ${reads}${r.transform ? `\n    transform: ${r.transform}` : ""}`;
}

/**
 * What the notice says under its rows: the ratchet's rule, from the first line to `last`.
 * @type {(first: string, fresh: Row[], last: string) => string}
 */
const notice = (first, fresh, last) =>
  `${first} (tools/importer/ratchet.jsonl):\n${fresh.map(rowText).join("\n")}\n`
  + "The owner: build and repair nothing new without the migration. The book or entries this edit is for move to a staging-record transform (a file that reads no source, named in the row's `transform`) and leave the row's `sources`; the row's read counts fall where the edit removes a read. "
  + "The ratchet is just-in-time migration (importer DECISIONS 2026-12-11): a change that reaches a listed symbol does that row's whole migration, across every book the row serves. Nothing works around it: no waiver is asked, no symbol is left alone to dodge it, no wave is waited for, no shape is bent to the gate. The commit tool refuses a listed symbol changed with its row left as it was (check-ratchet.mjs, rule `touch`) and a new entry of a kind a row reads (rule `grow`), and no quote skips either. "
  + `${last} Vocabulary: docs/importer/PIPELINE.md, "Pipeline terms".`;

/**
 * An edit tool's call: denied where it changes a listed symbol whose row this agent has not seen.
 * @param {Payload} payload
 * @param {string} session
 */
async function judgeEdit(payload, session) {
  const input = payload.tool_input ?? {};
  const file = input.file_path;
  if (typeof file !== "string" || !path.isAbsolute(file) || !file.endsWith(".mjs")) return;
  const where = locate(path.resolve(file));
  if (!where) return;
  const rel = path.relative(where.root, path.resolve(file)).split(path.sep).join("/");
  if (rel.startsWith("..")) return;
  const rows = rowsOf(where.root).filter((r) => r.path === rel);
  if (!rows.length) return;
  const sym = await symbolsModule(where.root);
  if (!sym) return;
  const before = unix(fs.readFileSync(file, "utf8"));
  const afterText = apply(before, input);
  if (afterText === null) return;
  const after = unix(afterText);
  if (before === after) return;
  const old = unix(input.old_string ?? input.edits?.[0]?.old_string ?? "");
  const fresh = unseen(where.gitDir, payload, session, touchedRows(sym, rows, before, after, old));
  if (fresh.length) deny(notice("This edit changes code the importer ratchet lists", fresh, "This notice shows once for each row in this session; send the edit again to make it."));
}

/**
 * The tree the command runs in and every worktree linked to it.
 * @param {Tree} where
 * @returns {Tree[]}
 */
function treesOf(where) {
  const common = path.basename(path.dirname(where.gitDir)) === "worktrees" ? path.resolve(where.gitDir, "..", "..") : where.gitDir;
  const linked = path.join(common, "worktrees");
  const names = fs.existsSync(linked) ? fs.readdirSync(linked) : [];
  const roots = names.map((n) => path.dirname(fs.readFileSync(path.join(linked, n, "gitdir"), "utf8").trim()));
  return [path.dirname(common), ...roots].filter((root) => fs.existsSync(path.join(root, ".git"))).map((root) => locate(path.join(root, "x"))).filter((tree) => tree !== null);
}

/**
 * A shell command: its start is noted before it runs, and after it every listed file written since then is compared with `HEAD`.
 * @param {Payload} payload
 * @param {string} session
 */
async function judgeShell(payload, session) {
  const where = locate(path.join(path.resolve(payload.cwd ?? process.cwd()), "x"));
  if (!where) return;
  const dir = path.join(where.gitDir, "acks-ratchet");
  const mark = path.join(dir, `${session}.${(payload.tool_use_id ?? "shell").replaceAll(/[^\w-]/gu, "")}.start`);
  if (payload.hook_event_name !== "PostToolUse") {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(mark, "");
    return;
  }
  const since = fs.statSync(mark, { throwIfNoEntry: false })?.mtimeMs;
  fs.rmSync(mark, { force: true });
  if (since === undefined) return;
  /** @type {Map<string, Row>} */
  const touched = new Map();
  for (const tree of treesOf(where)) {
    const rows = rowsOf(tree.root);
    const written = [...new Set(rows.map((r) => r.path))].filter((rel) => (fs.statSync(path.join(tree.root, rel), { throwIfNoEntry: false })?.mtimeMs ?? 0) >= since);
    const sym = written.length ? await symbolsModule(tree.root) : null;
    if (!sym) continue;
    const { show } = /** @type {{show: (rev: string, rel: string, root: string) => string|null}} */ (await importerTool(tree.root, "check-ratchet.mjs"));
    for (const rel of written) {
      const before = unix(show("HEAD", rel, tree.root) ?? "");
      const after = unix(fs.readFileSync(path.join(tree.root, rel), "utf8"));
      if (before !== after) for (const r of touchedRows(sym, rows.filter((row) => row.path === rel), before, after)) touched.set(r.id, r);
    }
  }
  const fresh = unseen(where.gitDir, payload, session, [...touched.values()]);
  if (fresh.length) process.stdout.write(JSON.stringify({ decision: "block", reason: notice("Code the importer ratchet lists changed while this command ran", fresh, "This notice shows once for each row in this session; the command's edit stands.") }));
}

try {
  const payload = /** @type {Payload} */ (JSON.parse(await readStdin()));
  const session = payload.session_id ?? process.env.CLAUDE_CODE_SESSION_ID;
  if (typeof session === "string" && /^[\w-]+$/u.test(session)) await (/^(?:Bash|PowerShell)$/u.test(payload.tool_name) ? judgeShell : judgeEdit)(payload, session);
} catch {
  // A hook that fails says nothing; the commit tool holds the rule.
}
process.exit(0);
