/**
 * Claude Code PreToolUse hook (Edit, Write, MultiEdit) that stops a correction
 * from being answered with a longer note. `CLAUDE.md`, "Where a lesson lands",
 * says a lesson that recurred leaves prose; this is the moment that rule is
 * applied.
 *
 * It reads a write to an auto-memory note (`.claude/projects/<p>/memory/*.md`,
 * the index aside) and takes the text the write adds. The write is refused
 * where that text
 *
 * - says the problem came back ("recurred", "came back", "a third time"), or
 * - adds a dated word of the owner's to a note of type `feedback` that stands.
 *
 * It passes once the added text carries the outcome on a line of its own:
 *
 *   Fix: removed | enforced | attached | accepted: <where, or the owner's words>
 *
 * `enforced` and `attached` name a file, and the file must exist, so a gate
 * that is only intended does not pass for one.
 */
import fs from "node:fs";
import path from "node:path";

const NOTE = /\/\.claude\/projects\/[^/]+\/memory\/(?!MEMORY\.md$)[^/]+\.md$/i;
const CAME_BACK = /\b(recurr(ed|s|ing|ence)|(came|comes|come) back|(happened|broke|slipped) again|again and again|(second|third|fourth|fifth|[2-9](nd|rd|th)) (time|recurrence|correction))\b/i;
const OWNER_DATED = /\b(owner|user)\b[^\n]{0,80}\b20\d\d-\d\d-\d\d\b|\b20\d\d-\d\d-\d\d\b[^\n]{0,80}\b(owner|user)\b/i;
const FIX = /^[\s>*-]*Fix:\**(?:\s+\**)?(removed|enforced|attached|accepted)\b\**\s*(?:[:,-]\s*)?(.*)$/im;

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
let payload;
try {
  payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
} catch {
  process.exit(0); // An unparseable payload is not a reason to stop an edit.
}
const input = payload?.tool_input ?? {};
const file = String(input.file_path ?? "");
if (!NOTE.test(file.replaceAll("\\", "/"))) process.exit(0);

let standing = "";
try {
  standing = fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
} catch {
  // A note that does not exist yet has no standing text.
}
const lines = (text) => String(text ?? "").replaceAll("\r\n", "\n").split("\n");
/** The lines of `after` that `before` does not hold. */
const added = (after, before) => {
  const had = new Set(lines(before));
  return lines(after).filter((l) => l.trim() && !had.has(l));
};
const edits = Array.isArray(input.edits) ? input.edits : input.new_string !== undefined ? [input] : null;
const text = (edits ? edits.flatMap((e) => added(e.new_string, e.old_string)) : added(input.content, standing)).join("\n");

const feedback = /^\s*type:\s*feedback\b/im.test(standing);
if (!CAME_BACK.test(text) && !(feedback && OWNER_DATED.test(text))) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
const fix = FIX.exec(text);
let why = "This note records a correction that came back, and a longer note is what did not work.";
if (fix) {
  const [, kind, where] = fix;
  const named = [...where.matchAll(/[\w.\-/\\:]+\.[A-Z]+\b/gi)].map((m) => m[0]);
  const real = named.some((n) => fs.existsSync(path.resolve(root, n)));
  if (kind.toLowerCase() === "removed" || kind.toLowerCase() === "accepted" ? where.trim().length > 3 : real) process.exit(0);
  why = `The Fix line says "${kind}" and names no file that exists, so nothing holds it yet.`;
}

process.stdout.write(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason:
      `${why} Try these in order: remove what causes it (a contradicting rule, a step nobody needs); enforce it with a hook, a validate rule or a commit-tool limit; attach it to a moment (session start, prompt, stop, commit); or tell the owner it cannot be enforced. `
      + "Then write the note with a line of its own, `Fix: removed|enforced|attached|accepted: <where>`, where enforced and attached name a file that exists. "
      + "Tell the owner in one line which it was. New tooling waits for the owner's ask (CLAUDE.md): ask for it in this turn and do not record it as done.",
  },
}));
process.exit(0);
