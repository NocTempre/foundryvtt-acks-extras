/**
 * Claude Code hook on two events, holding what the owner reads to the
 * owner's words ("These keys mean nothing, talk in features").
 *
 * - `UserPromptSubmit`: one line of context beside the prompt, the reply rules
 *   at the moment a reply begins.
 * - `Stop`: where the owner typed the message being answered and the answer
 *   names a bug row (`T-1234`) or a migration row (`M123`) nowhere in words,
 *   the turn is sent back once for a short key, with each row's title looked
 *   up here. A turn a peer, an agent or a task started is left alone, and so
 *   is a turn already sent back.
 *
 * An id counts as named where any mention of it stands in parentheses after
 * words, or is followed by words that are not only its state ("T-12 is done").
 * Every failure is silent: a hook that cannot read a transcript holds no turn.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { localPath } from "../../tools/local-paths.mjs";

const ID = /(?<![\w/-])(?:T-\d{3,5}|M-?\d{3,4})\b/g;
/** Words that tell a row's state and not what it is. */
const STATE = new Set("is are was were be been has have had will and or the a an of in on to for at by with from it its as now not still also both then them they this that done fixed landed open new ready released built claimed deferred queued held waiting wait gating gated blocked left running next first last pending shipped closed included covered live walked merged pushed committed unclaimed unreleased row rows ticket tickets T M".toLowerCase().split(" "));
/** Title characters shown in the key. */
const TITLE = 110;
/** Bytes read from the end of a transcript to find who started the turn. */
const TAIL = 8 << 20;

const told = (words) => words.filter((w) => !STATE.has(w.toLowerCase())).length;
const wordsIn = (text) => text.match(/[A-Z][A-Z'’-]{2,}/gi) ?? [];

/** The ids `text` uses with no mention that says what they are. */
export function unnamed(text) {
  const seen = new Map();
  for (const m of text.matchAll(ID)) {
    const before = text.slice(Math.max(0, m.index - 90), m.index).split("\n").pop();
    const after = text.slice(m.index + m[0].length).split("\n", 1)[0].slice(0, 120);
    const opened = before.lastIndexOf("(") > before.lastIndexOf(")");
    const inBrackets = opened && told(wordsIn(before.slice(0, before.lastIndexOf("(")))) >= 1;
    const own = after.replace(/^[*`)\]]+/, "").split(/;|\.\s|\b(?:T-\d{3,5}|M-?\d{3,4})\b/, 1)[0];
    const named = inBrackets || told(wordsIn(own)) >= 2;
    seen.set(m[0], (seen.get(m[0]) ?? false) || named);
  }
  return [...seen].filter(([, named]) => !named).map(([id]) => id);
}

/** Whether the owner typed the message this turn answers. */
function ownerAsked(transcript) {
  const fd = fs.openSync(transcript, "r");
  try {
    const { size } = fs.fstatSync(fd);
    const buffer = Buffer.alloc(Math.min(size, TAIL));
    fs.readSync(fd, buffer, 0, buffer.length, size - buffer.length);
    for (const line of buffer.toString("utf8").split("\n").reverse()) {
      if (!line.includes('"origin"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (entry.type === "user" && entry.origin?.kind) return entry.origin.kind === "human";
    }
  } finally {
    fs.closeSync(fd);
  }
  return false;
}

/** The main checkout, from any worktree of it. */
function mainRoot(from) {
  const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: from, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
  return path.dirname(common);
}

/** `id: title` for each id, from the local bug ledger and the migration backlog; an id in neither stands bare. */
function key(ids, root) {
  const titles = new Map();
  try {
    const file = process.env.ACKS_BUG_LEDGER || localPath("rules", "bug-intake", "ledger.csv");
    const [head, ...rows] = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n(?="?T-\d{3,}"?,)/);
    const cells = (row) => [...row.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1].replaceAll(/^"|"$/g, "").replaceAll('""', '"').trim());
    const at = cells(head).findIndex((h) => h.toLowerCase() === "title");
    for (const row of rows) {
      const id = /^"?(T-\d+)/.exec(row)[1];
      if (ids.includes(id)) titles.set(id, cells(row)[at]);
    }
  } catch { /* A machine without the ledger gets the ids alone. */ }
  try {
    for (const line of fs.readFileSync(path.join(root, "tools", "importer", "ratchet.jsonl"), "utf8").split("\n").filter(Boolean)) {
      const row = JSON.parse(line);
      const id = ids.find((i) => i.replace("-", "") === row.id);
      if (id) titles.set(id, `importer reader \`${row.symbol}\` still to migrate${row.note ? ` (${row.note})` : ""}`);
    }
  } catch { /* As above. */ }
  return ids.map((id) => `${id}: ${(titles.get(id) ?? "(no title found; say what it is)").replaceAll(/\s+/g, " ").slice(0, TITLE)}`);
}

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
try {
  const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (payload.hook_event_name === "UserPromptSubmit") {
    process.stdout.write("Reply rules: the first character is 🤖, and a T- or M- row is named by what it is, in plain words, with its id after.");
  } else if (payload.hook_event_name === "Stop" && !payload.stop_hook_active) {
    const ids = unnamed(String(payload.last_assistant_message ?? ""));
    if (ids.length && ownerAsked(payload.transcript_path)) {
      process.stdout.write(JSON.stringify({
        decision: "block",
        reason: `Your answer names ${ids.length === 1 ? "a row" : "rows"} by id alone, which the owner cannot read. Add only a short key, opening with 🤖, one plain-words line each, and do not repeat the answer. Their titles:\n${key(ids, mainRoot(payload.cwd || process.cwd())).join("\n")}`,
      }));
    }
  }
} catch { /* See the header: a failure holds no turn. */ }
process.exit(0);
