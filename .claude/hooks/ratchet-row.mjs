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
 * Needs `--expose-internals`. Every failure of its own exits 0 with nothing
 * said: the hook never blocks except to show a row, and edits made through a
 * shell are not seen (the commit tool's `touch` rule catches them).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

/** Reads all of stdin as UTF-8. */
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/** The work tree root and git directory holding `file`, or null. A linked tree's `.git` file names its own directory. */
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

/** Applies the tool's edits to `text`; null where an old string is absent. */
function apply(text, input) {
  if (typeof input.content === "string") return input.content;
  const edits = Array.isArray(input.edits) ? input.edits : [input];
  let out = text;
  for (const e of edits) {
    if (typeof e.old_string !== "string" || typeof e.new_string !== "string" || !e.old_string) return null;
    if (!out.includes(e.old_string)) return null;
    out = e.replace_all ? out.split(e.old_string).join(e.new_string) : out.replace(e.old_string, () => e.new_string);
  }
  return out;
}

const unix = (t) => t.replace(/\r\n/g, "\n");

/** Writes the denial the tool shows its agent. */
function deny(reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
}

try {
  const payload = JSON.parse(await readStdin());
  const input = payload.tool_input ?? {};
  const file = input.file_path;
  const session = payload.session_id ?? process.env.CLAUDE_CODE_SESSION_ID;
  if (typeof file !== "string" || !path.isAbsolute(file) || !file.endsWith(".mjs") || typeof session !== "string" || !/^[\w-]+$/.test(session)) process.exit(0);
  const where = locate(path.resolve(file));
  if (!where) process.exit(0);
  const rel = path.relative(where.root, path.resolve(file)).split(path.sep).join("/");
  const backlog = path.join(where.root, "tools", "importer", "ratchet.jsonl");
  if (rel.startsWith("..") || !fs.existsSync(backlog)) process.exit(0);
  const rows = fs.readFileSync(backlog, "utf8").split("\n").filter((l) => l.includes(`"path":${JSON.stringify(rel)}`)).map((l) => JSON.parse(l)).filter((r) => r.path === rel);
  if (!rows.length) process.exit(0);

  try {
    createRequire(import.meta.url)("internal/deps/acorn/acorn/dist/acorn");
  } catch {
    process.exit(0); // not started with --expose-internals
  }
  const sym = await import(pathToFileURL(path.join(where.root, "tools", "importer", "ratchet-symbols.mjs")).href);
  const before = unix(fs.readFileSync(file, "utf8"));
  const afterText = apply(before, input);
  if (afterText === null) process.exit(0);
  const after = unix(afterText);
  if (before === after) process.exit(0);

  const was = sym.parseModule(before);
  const wasSymbols = sym.symbolsOf(was);
  let now = null;
  let nowSymbols = null;
  try {
    now = sym.parseModule(after);
    nowSymbols = sym.symbolsOf(now);
  } catch {
    /* an edit mid-way through a rewrite: the overlap decides */
  }
  const listed = new Set(rows.map((r) => r.symbol));
  const skipOf = (symbols, self) => symbols.filter((s) => listed.has(s.name) && s.name !== self).flatMap((s) => s.ranges);
  const inside = (ranges, [a, b]) => ranges.some(([x, y]) => a >= x && b <= y);
  const touched = rows.filter((row) => {
    const b = row.symbol === "*" ? null : wasSymbols.find((s) => s.name === row.symbol);
    if (b === undefined) return false;
    if (!now) {
      const old = unix(String(input.old_string ?? input.edits?.[0]?.old_string ?? ""));
      const at = old ? before.indexOf(old) : -1;
      if (at < 0) return true;
      return row.symbol === "*" || b.ranges.some(([x, y]) => at < y && at + old.length > x);
    }
    const t = row.symbol === "*" ? null : nowSymbols.find((s) => s.name === row.symbol);
    if (t === undefined) return true;
    const skipB = skipOf(wasSymbols, row.symbol).filter((r) => b === null || inside(b.ranges, r));
    const skipT = skipOf(nowSymbols, row.symbol).filter((r) => t === null || inside(t.ranges, r));
    return sym.streamOf(was, b, skipB) !== sym.streamOf(now, t, skipT);
  });
  if (!touched.length) process.exit(0);

  const dir = path.join(where.gitDir, "acks-ratchet");
  const memoFile = path.join(dir, `${session}.json`);
  let memo = {};
  try {
    memo = JSON.parse(fs.readFileSync(memoFile, "utf8"));
  } catch {
    /* none yet */
  }
  const who = payload.agent_id ?? "-";
  const seen = new Set(memo[who] ?? []);
  const fresh = touched.filter((r) => !seen.has(r.id));
  if (!fresh.length) process.exit(0);
  memo[who] = [...seen, ...fresh.map((r) => r.id)];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(memoFile, JSON.stringify(memo));

  const show = (r) => {
    const reads = Object.entries(r.sourceReads).map(([k, n]) => `${k} x${n}`).join(", ") || "none";
    const sources = r.sources === null ? "not yet audited (fill it in on this touch)" : Object.entries(r.sources).map(([b, v]) => `${b}: ${v === "*" ? "all" : v.length}`).join("; ") || "none";
    return `  ${r.id}  ${r.path}  ${r.symbol}  (${r.reads}; ${r.note})\n    sources: ${sources}\n    source reads: ${reads}${r.transform ? `\n    transform: ${r.transform}` : ""}`;
  };
  deny(
    `This edit changes code the importer ratchet lists (tools/importer/ratchet.jsonl):\n${fresh.map(show).join("\n")}\n` +
      "The owner: build and repair nothing new without the migration. The book or entries this edit is for move to a staging-record transform (a file that reads no source, named in the row's `transform`) and leave the row's `sources`; the row's read counts fall where the edit removes a read. " +
      "The ratchet is just-in-time migration (importer DECISIONS 2026-12-11): a change that reaches a listed symbol does that row's whole migration, across every book the row serves. Nothing works around it: no waiver is asked, no symbol is left alone to dodge it, no wave is waited for, no shape is bent to the gate. The commit tool refuses a listed symbol changed with its row left as it was (check-ratchet.mjs, rule `touch`) and a new entry of a kind a row reads (rule `grow`), and no quote skips either. " +
      "This notice shows once for each row in this session; send the edit again to make it. Vocabulary: docs/importer/PIPELINE.md, \"Pipeline terms\".",
  );
} catch {
  // A hook that fails says nothing; the commit tool holds the rule.
}
process.exit(0);
