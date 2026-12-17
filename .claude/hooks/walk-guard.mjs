// @ts-check
/**
 * Claude Code PreToolUse hook refusing a walk written for one change: a run
 * with `E2E_DRAFT` or `E2E_FAULT` set (Bash, PowerShell), and a new or scratch
 * Playwright spec (Edit, Write, MultiEdit). A kept spec's run and an edit of a
 * kept spec pass, and so do the release's smoke and the system's specs.
 *
 * A walk is admitted only by the owner's ask, carried in the owner's words:
 * `# owner-asked: "<words>"` as a comment on the command, or a line
 * `// owner-asked: "<words>"` in the spec.
 */
import fs from "node:fs";
import path from "node:path";

/** @typedef {{ tool_name?: string, tool_input?: { command?: unknown, file_path?: unknown, content?: unknown, new_string?: unknown, edits?: unknown } }} Payload */

const ASKED_COMMAND = /(?:^|\s)#[ \t]*owner-asked:[ \t]*"[^"\n]{8,}"/mu;
const ASKED_SPEC = /\/\/[ \t]*owner-asked:[ \t]*"[^"\n]{8,}"/u;
/** A draft flag assigned outside quotes, in a shell's own spelling (`export` and `set` leave a space before it). */
const DRAFT_SHELL = /(?:^|[\s;&|(`])E2E_(?:DRAFT|FAULT)=/mu;
const DRAFT_POWERSHELL = /\$env:E2E_(?:DRAFT|FAULT)\s*=/iu;
const HEREDOC = /<<-?\s*(?<quote>['"]?)(?<tag>[A-Z_][\w-]*)\k<quote>/iu;
const QUOTED = /'[^'\n]*'|"[^"\n]*"/gu;
const SPEC = /\.spec\.m?[jt]s$/iu;

const REASON = "A walk is run only on the owner's ask. The owner: \"so we're back to ignoring the edict to stop writing "
  + "overcomplicated one-off tests?\" A change is checked by the gate, its unit suites and the kept Playwright "
  + "specs, which run with no draft flag. Where the owner asked for this walk, carry the owner's words as "
  + "`# owner-asked: \"<words>\"` on the command, or as a `// owner-asked: \"<words>\"` line in the spec.";

/**
 * The command with every heredoc body taken out: a body is text, whatever it spells.
 * @param {string} command
 * @returns {string}
 */
function withoutHeredocs(command) {
  /** @type {string[]} */
  const out = [];
  /** @type {string | null} */
  let until = null;
  for (const line of command.split("\n")) {
    if (until !== null) {
      if (line.trim() === until) until = null;
      continue;
    }
    out.push(line);
    until = HEREDOC.exec(line)?.groups?.["tag"] ?? null;
  }
  return out.join("\n");
}

/**
 * Whether a Bash or PowerShell command starts a draft walk with no owner's ask.
 * @param {string} command
 * @returns {boolean}
 */
function draftCommand(command) {
  const text = withoutHeredocs(command);
  if (ASKED_COMMAND.test(text)) return false;
  const bare = text.replaceAll(QUOTED, "''");
  return DRAFT_SHELL.test(bare) || DRAFT_POWERSHELL.test(bare);
}

/**
 * The text an edit writes: a Write's content, an Edit's new string, a MultiEdit's new strings.
 * @param {NonNullable<Payload["tool_input"]>} input
 * @returns {string}
 */
function writtenBy(input) {
  /** @type {unknown[]} */
  const edits = Array.isArray(input.edits) ? input.edits : [];
  const parts = [input.content, input.new_string, ...edits.map((edit) => (typeof edit === "object" && edit !== null && "new_string" in edit ? edit.new_string : null))];
  return parts.filter((part) => typeof part === "string").join("\n");
}

/**
 * Whether an edit writes a new or scratch spec with no owner's ask.
 * @param {NonNullable<Payload["tool_input"]>} input
 * @returns {boolean}
 */
function draftSpec(input) {
  const file = typeof input.file_path === "string" ? input.file_path : "";
  if (!SPEC.test(file)) return false;
  const exists = fs.existsSync(file);
  if (exists && !path.basename(file).toLowerCase().startsWith("scratch")) return false;
  const before = exists ? fs.readFileSync(file, "utf8") : "";
  return !ASKED_SPEC.test(`${before}\n${writtenBy(input)}`);
}

/** @returns {Payload} the hook's payload, or none where it cannot be read */
function payloadOf() {
  try {
    /** @type {unknown} */
    const read = JSON.parse(fs.readFileSync(0, "utf8"));
    return /** @type {Payload} */ (read);
  } catch {
    return {};
  }
}

const { tool_name: tool = "", tool_input: input = {} } = payloadOf();
const shell = tool === "Bash" || tool === "PowerShell";
const refused = shell ? typeof input.command === "string" && draftCommand(input.command) : ["Edit", "Write", "MultiEdit"].includes(tool) && draftSpec(input);
if (refused) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: REASON } }));
}
