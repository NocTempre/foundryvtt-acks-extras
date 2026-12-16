/**
 * Claude Code PreToolUse hook (Edit, Write, MultiEdit, Bash and PowerShell)
 * denying a direct write of the bug-intake ledger, whose one writer is
 * `.claude/skills/acks-bug-triage/ledger.mjs`: its lock is what keeps two
 * sessions from minting one id twice or losing each other's write-back.
 *
 * Refused:
 *
 * - Edit, Write or MultiEdit of a path ending `bug-intake/ledger.csv`;
 * - a shell command that names `ledger.csv` as what it writes: a `>` or `>>`
 *   redirection, `sed`/`perl -i`, `Set-Content`, `Add-Content`, `Out-File`,
 *   `Clear-Content`, `tee`, the destination of a copy or move, a delete, or
 *   the first argument of a file-writing call (`writeFileSync`,
 *   `WriteAllText`, `open(..., "w")` and the like). The command counts only
 *   where the path, the command or its working directory names `bug-intake`.
 *
 * Reading the ledger, copying it elsewhere, `ledger.csv.bak` or `.tmp`, and
 * running `ledger.mjs` all pass. A write spelled through a variable or a
 * script file is out of this hook's sight.
 */

/** Reads all of stdin as UTF-8. Hook payloads arrive at once. */
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/** A path token ending in `ledger.csv`, quoted or not; `ledger.csv.bak` is another file. */
const P = String.raw`["']?[^\s"'<>|;&()]*ledger\.csv["']?(?![\w.-])`;
const END = String.raw`\s*(?=$|[;|&\n)])`;
const WRITES = [
  new RegExp(String.raw`>>?\|?\s*${P}`),
  new RegExp(String.raw`\b(?:sed|perl|ruby)\b[^\n;|&]*\s-i\S*[^\n;|&]*${P}`),
  new RegExp(String.raw`\b(?:Set-Content|Add-Content|Out-File|Clear-Content|Tee-Object|tee)\b[^\n;|]*${P}`, "i"),
  new RegExp(String.raw`\b(?:cp|mv|copy|move|Copy-Item|Move-Item|Rename-Item|install)\b[^\n;|&]*\s${P}${END}`, "i"),
  new RegExp(String.raw`\b(?:rm|del|erase|Remove-Item|truncate)\b[^\n;|&]*${P}`, "i"),
  new RegExp(String.raw`\b(?:writeFileSync|appendFileSync|writeFile|appendFile|WriteAllText|AppendAllText|WriteAllLines|write_text)\s*\(\s*${P}`),
  new RegExp(String.raw`\bopen\(\s*${P}\s*,\s*["'][wax+]`),
];

const REASON
  = "The bug-intake ledger is written only by .claude/skills/acks-bug-triage/ledger.mjs "
    + "(mint, set, claim, release), which holds its lock and keeps a rolling ledger.csv.bak. "
    + "Read it with `ledger.mjs ready` or `ledger.mjs show <T-nnnn>` rather than the whole file.";

let payload;
try {
  payload = JSON.parse(await readStdin());
} catch {
  process.exit(0); // An unparseable payload is not a reason to block.
}
const input = payload?.tool_input ?? {};
const slash = (s) => String(s ?? "").replaceAll("\\", "/");

let denied = false;
if (typeof input.file_path === "string") {
  denied = /(^|\/)bug-intake\/ledger\.csv$/i.test(slash(input.file_path));
} else if (typeof input.command === "string") {
  const command = input.command;
  const there = /bug-intake/i.test(command) || /bug-intake\/?$/i.test(slash(payload.cwd));
  denied = there && WRITES.some((re) => re.test(command));
}

if (denied) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: REASON },
  }));
}
process.exit(0);
