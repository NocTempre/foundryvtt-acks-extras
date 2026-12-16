/**
 * Claude Code PreToolUse hook (Bash and PowerShell) that puts a publishing
 * command to the owner: the permission prompt opens whatever the allow list or
 * auto mode would have answered. The rule is `docs/TOOLCHAIN.md` §2.
 *
 * Asked about:
 *
 * - `git push`, under any global option (`git -C <dir> push`), bar a dry run;
 * - `git tag` that makes, moves or deletes a tag; a listing passes;
 * - `gh release create|edit|upload|delete|delete-asset`;
 * - the repository's two tools that push from inside: `commit-own-hunks.mjs
 *   land` without `--no-push`, and `branch.mjs park --push`.
 *
 * A command held in `bash -c "..."` is read too. A push spelled in a script
 * file, or through a variable, is out of this hook's sight.
 */
import { commandsOf, withoutHeredocs } from "./shell-words.mjs";

const WRAPPERS = new Set(["time", "command", "exec", "env", "nohup", "sudo", "call", "xargs", "then", "do", "else", "if", "!"]);
const SHELL = /^(bash|sh|zsh|dash|pwsh|powershell)$/;
/** `git` options ahead of the verb that take the next word. */
const GIT_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"]);
/** `git tag` arguments that make the call a listing or a check. */
const TAG_READS = /^(-l|--list|-n\d*|-v|--verify|--(no-)?contains|--(no-)?merged|--points-at|--sort|--format|--column)(=|$)/;
const RELEASE_WRITES = new Set(["create", "edit", "upload", "delete", "delete-asset"]);

const programOf = (word) => word.replaceAll("\\", "/").split("/").pop().toLowerCase().replace(/\.(cmd|exe|bat)$/, "");

/** The words of one command from its program word on: assignments, wrappers and a `timeout` peeled. */
function peeled(words) {
  let i = 0;
  for (; i < words.length; i++) {
    if (/^[A-Z_]\w*=/i.test(words[i]) || WRAPPERS.has(programOf(words[i]))) continue;
    if (programOf(words[i]) !== "timeout") break;
    while (i + 1 < words.length && (words[i + 1].startsWith("-") || /^\d+(\.\d+)?[smhd]?$/.test(words[i + 1]))) i++;
  }
  return words.slice(i);
}

/** What `command` publishes, in words the prompt can show, or null. */
function publishes(command, posix, depth = 0) {
  for (const words of commandsOf(withoutHeredocs(command.replaceAll("\r\n", "\n")), posix)) {
    const [first, ...args] = peeled(words);
    if (!first) continue;
    const program = programOf(first);
    if (program === "git") {
      let i = 0;
      while (i < args.length && args[i].startsWith("-")) i += GIT_VALUE.has(args[i]) ? 2 : 1;
      const [verb, ...rest] = args.slice(i);
      if (verb === "push" && !rest.includes("--dry-run") && !rest.includes("-n")) return `sends commits or tags to the remote: git push ${rest.join(" ")}`;
      if (verb === "tag" && rest.length && rest.every((a) => !TAG_READS.test(a))) return `makes or changes a tag: git tag ${rest.join(" ")}`;
    } else if (program === "gh" && args[0] === "release" && RELEASE_WRITES.has(args[1])) {
      return `changes a published release: gh release ${args.slice(1, 3).join(" ")}`;
    } else if (SHELL.test(program) && depth < 3) {
      const at = args.findIndex((a) => /^-[a-z]*c$|^-command$/i.test(a));
      const inner = at === -1 ? null : publishes(args.slice(at + 1).join(" "), posix, depth + 1);
      if (inner) return inner;
    } else if (program === "node") {
      const at = args.findIndex((a) => /(^|[\\/])(commit-own-hunks|branch)\.mjs$/.test(a));
      const rest = at === -1 ? [] : args.slice(at + 1);
      if (at !== -1 && /commit-own-hunks/.test(args[at]) && rest[0] === "land" && !rest.includes("--no-push")) return "lands a change and pushes it: `land` without `--no-push`";
      if (at !== -1 && args[at].endsWith("branch.mjs") && rest[0] === "park" && rest.includes("--push")) return `pushes a parked branch: ${rest[1]}`;
    }
  }
  return null;
}

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
let payload;
try {
  payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
} catch {
  process.exit(0); // An unparseable payload is not a reason to stop a command.
}
const command = payload?.tool_input?.command;
const what = typeof command === "string" ? publishes(command, payload.tool_name !== "PowerShell") : null;
if (what) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: `This ${what}. A push carries every local commit beneath it, other sessions' included.` },
  }));
}
process.exit(0);
