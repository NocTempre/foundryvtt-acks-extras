/**
 * Claude Code PreToolUse hook (Bash and PowerShell) denying a Playwright run
 * that replaces the e2e reporter. `tools/e2e/reporter.mjs` is the only reporter
 * that records a run in `.git/acks-e2e/runs.jsonl` (what `results.mjs worth`
 * and the release preflight read) and writes the details file holding a failed
 * test's stacks and each seat's console. A `--reporter` flag on the command
 * line replaces it, so such a run leaves no record and no details.
 *
 * Refused: a command that runs `playwright test` (directly, through `npx`, or
 * through an `npm run e2e…` script) and passes `--reporter`, unless it also
 * passes `--list`. A listing runs no test, and there `--reporter=list` keeps
 * the listing from being recorded as a stopped walk.
 */

/** Reads all of stdin as UTF-8. Hook payloads arrive at once. */
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

const raw = await readStdin();
let input = {};
try {
  input = JSON.parse(raw)?.tool_input ?? {};
} catch {
  process.exit(0); // Unparseable payload is not a reason to block a command.
}
const command = input.command;
if (typeof command !== "string") process.exit(0);

const runsPlaywright = /\bplaywright\s+test\b/.test(command) || /\bnpm\s+run\s+e2e\b/.test(command);
const replacesReporter = /(^|\s)--reporter(=|\s)/.test(command);
const lists = /(^|\s)--list\b/.test(command);

if (runsPlaywright && replacesReporter && !lists) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        "This Playwright run passes --reporter, which replaces tools/e2e/reporter.mjs: the run would leave no record in " +
        ".git/acks-e2e/runs.jsonl and no details file with the failure's stacks and each seat's console. Drop --reporter " +
        "(the config's reporter prints each test's result). --reporter=list is for a --list run only.",
    },
  }));
}
process.exit(0);
