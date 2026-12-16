/**
 * Claude Code PreToolUse hook (Bash and PowerShell) denying two commands that
 * outlive the session that started them and eat a core until the machine is
 * restarted:
 *
 * 1. A background call (`run_in_background: true`, a trailing `&`, `nohup`,
 *    `Start-Job`) whose command holds an unbounded shell loop: `while`,
 *    `until`, `for ((;;))`, `for(;;)`, PowerShell `do { } until (...)`. A
 *    watcher with a poll and no end is the case: nobody reads it again, so
 *    nothing stops it.
 * 2. An interpreter fed from stdin (`python -`, `python3 <<EOF`, `node -`,
 *    `node <<EOF`), foreground or background. A heredoc that fails to parse
 *    leaves the interpreter reading the tool's stdin forever.
 *
 * A loop is bounded by any one of:
 *
 * - the shell that holds it runs under `timeout <duration>`
 *   (`timeout 600 bash -c '...'`);
 * - a count or a deadline is compared anywhere in the command (see
 *   `comparesALimit`). The test is that the text compares one, not that the
 *   comparison governs the loop;
 * - a comment `# bounded: <how>` on the command.
 *
 * A stdin-fed interpreter is bounded by `timeout <duration>` in front of it,
 * or in front of the shell that holds it, or by the same comment.
 *
 * Not refused: a `for x in <list>` loop, a `while read` loop (its input is
 * finite), a foreground loop (out of scope: the tool moves a call that
 * outlasts its timeout to the background, where nothing ends it), and any text
 * that only mentions a loop or an interpreter (a quoted string, a heredoc
 * body, a comment). Monitor calls are out of scope: the tool carries its own
 * timeout.
 */

/** Reads all of stdin as UTF-8. Hook payloads arrive at once. */
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/** The command with every heredoc and PowerShell here-string body taken out: a body is text, whatever it spells. */
function withoutBodies(command) {
  const out = [];
  let until = null;
  for (const line of command.split("\n")) {
    if (until !== null) {
      if (line.trim() === until) until = null;
      continue;
    }
    out.push(line);
    const opened = /(?<!<)<<(?!<)-?\s*(['"]?)([A-Za-z_][\w-]*)\1/u.exec(line);
    if (opened) until = opened[2];
  }
  return out.join("\n").replaceAll(/@(['"])[ \t]*\n[\s\S]*?\n[ \t]*\1@/gu, '""');
}

const MARK = "\u{1}";

/**
 * Splits a command into its code, its comments and its quoted strings. Each
 * quoted string leaves `"<MARK>n<MARK>"` in the code, so what is left is the
 * command's own words: a loop keyword or an interpreter named inside a string
 * is not one. A backslash is a path separator, never an escape, except before
 * a double quote inside double quotes (a backtick, in PowerShell).
 */
function scrub(command) {
  const strings = [];
  const comments = [];
  let code = "";
  let quote = null;
  let text = "";
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) {
        strings.push(text);
        code += `${quote}${MARK}${strings.length - 1}${MARK}${quote}`;
        quote = null;
      } else if ((c === "\\" || c === "`") && quote === '"' && command[i + 1] === '"') text += command[++i];
      else text += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      text = "";
    } else if (c === "#" && (code === "" || /\s$/u.test(code))) {
      let end = command.indexOf("\n", i);
      if (end === -1) end = command.length;
      comments.push(command.slice(i + 1, end));
      i = end - 1;
    } else code += c;
  }
  if (quote) {
    strings.push(text);
    code += `${quote}${MARK}${strings.length - 1}${MARK}${quote}`;
  }
  return { code, comments, strings };
}

/** A program word's name: its last path segment, lower-cased, without a Windows executable suffix. */
function programOf(word) {
  return word.replaceAll("\\", "/").split("/").pop().toLowerCase().replace(/\.(cmd|exe|bat|ps1)$/u, "");
}

const DURATION = /^\d+(\.\d+)?[smhd]?$/u;
/** Words that run the command after them, and the shell keywords that open a command. */
const WRAPPERS = new Set(["time", "command", "exec", "env", "nohup", "sudo", "call", "builtin", "then", "do", "else", "elif", "if", "while", "until", "!", "&"]);
/** `timeout` options that take their value as the next word. */
const TIMEOUT_VALUE_FLAGS = new Set(["-k", "-s", "--kill-after", "--signal"]);
const INTERPRETER = /^(python[\d.]*|py|node|nodejs)$/u;
const SHELL = /^(bash|sh|zsh|dash|ksh|pwsh|powershell)$/u;

/**
 * The words of one command with its wrappers peeled: where the program word
 * starts, and whether a `timeout <duration>` was among them.
 */
function peel(words) {
  let i = 0;
  let timed = false;
  for (;;) {
    while (i < words.length && /^[A-Za-z_]\w*=/u.test(words[i])) i++;
    if (i >= words.length) break;
    const program = programOf(words[i]);
    if (program === "timeout") {
      i++;
      while (i < words.length && words[i].startsWith("-")) i += TIMEOUT_VALUE_FLAGS.has(words[i]) ? 2 : 1;
      if (i < words.length && DURATION.test(words[i])) {
        timed = true;
        i++;
      }
      continue;
    }
    if (WRAPPERS.has(program)) {
      i++;
      while (i < words.length && words[i].startsWith("-")) i++;
      continue;
    }
    break;
  }
  return { at: i, timed };
}

/** Whether an interpreter's arguments make it read its program from stdin. */
function readsStdin(args) {
  for (const a of args) {
    if (a === "-") return true;
    if (a.startsWith("<<") && !a.startsWith("<<<")) return true;
    if (["-c", "-e", "-p", "-m", "--eval", "--print"].includes(a) || /\.(py|mjs|cjs|js|ts)$/u.test(a)) return false;
  }
  return false;
}

/**
 * Whether the code compares a count or a deadline somewhere: `$SECONDS`, a
 * `(( i < N ))`, or `-lt`/`-le`/`-gt`/`-ge` with a variable, a number, `date`
 * or `Get-Date` on the left and not `0` on the right. A test on a command's
 * output (`$(... | wc -l) -gt 0`, `$n -gt 0`) is a poll, not a bound.
 */
function comparesALimit(code, strings) {
  const text = code.replaceAll(/(["'])\u{1}(\d+)\u{1}\1/gu, (_, __, n) => strings[Number(n)]);
  return /\bSECONDS\b/u.test(text)
    || /\(\([^()<>]*[<>][^()]*\)\)/u.test(text)
    || /(?:\$\{?[\w.:]+\}?|\$\(date[^)]*\)|\(Get-Date\)|\b\d+)"?\s+-(?:lt|le|gt|ge)\s+(?!0\b)/iu.test(text);
}

/** Whether the command detaches from the tool call: `nohup`, `Start-Job`, or a trailing `&`. */
function detaches(code) {
  return /\bnohup\b|\bStart-(?:Job|ThreadJob)\b|(?<![&>|])&[ \t]*(?:\n|$)/iu.test(code);
}

const LOOP = /(?:^|[;&|(){}\n]|\b(?:then|do|else)\b)[ \t]*(?:while|until)\b([^\n;]*)/gu;
const ENDLESS_FOR = /\bfor\s*\(\(?[^;()]*;\s*;/u;

/** The loops in `code` whose input is not finite: every `while` and `until` bar `while read`, and `for` with no condition. */
function endlessLoops(code) {
  const found = [];
  for (const m of code.matchAll(LOOP)) {
    const first = programOf((m[1].trim().split(/\s+/u).find((w) => !/^[A-Za-z_]\w*=/u.test(w)) ?? "").replace(/^[("]+/u, ""));
    if (["read", "getopts"].includes(first)) continue;
    found.push(`while/until${m[1] ? ` ${m[1].trim().slice(0, 40)}` : ""}`);
  }
  if (ENDLESS_FOR.test(code)) found.push("for with no condition");
  return found;
}

/**
 * What `command` does that outlives its caller. `held` is true when a
 * `timeout <duration>` already governs it. `background` is whether the call
 * runs detached. Returns the findings as `{ kind, what }`.
 */
function findings(command, { held, background, depth = 0 }) {
  if (depth > 3) return [];
  const { code, comments, strings } = scrub(withoutBodies(command.replaceAll("\r\n", "\n")));
  if (comments.some((text) => /bounded:[ \t]*\S/u.test(text))) return [];
  const out = [];
  const detached = background || detaches(code);
  if (detached && !held && !comparesALimit(code, strings)) {
    for (const what of endlessLoops(code)) out.push({ kind: "loop", what });
  }
  for (const segment of code.split(/[;|\n(){}]|&&?/u)) {
    const words = segment.trim().split(/\s+/u).filter(Boolean);
    const { at, timed } = peel(words);
    if (at >= words.length) continue;
    const program = programOf(words[at]);
    const args = words.slice(at + 1);
    if (INTERPRETER.test(program) && !held && !timed && readsStdin(args)) out.push({ kind: "stdin", what: `${program} reading stdin` });
    if (SHELL.test(program)) {
      const flag = args.findIndex((a) => /^-[A-Za-z]*c$/u.test(a) || /^-c(ommand)?$/iu.test(a));
      const holder = flag === -1 ? null : /^["']\u{1}(\d+)\u{1}["']$/u.exec(args[flag + 1] ?? "");
      if (holder) out.push(...findings(strings[Number(holder[1])], { held: held || timed, background: detached, depth: depth + 1 }));
    }
  }
  return out;
}

const raw = await readStdin();
let payload = {};
let input = {};
try {
  payload = JSON.parse(raw) ?? {};
  input = payload.tool_input ?? {};
} catch {
  process.exit(0); // Unparseable payload is not a reason to block a command.
}
const command = input.command;
if (typeof command !== "string") process.exit(0);

const found = findings(command, { held: false, background: input.run_in_background === true });
const loops = found.filter((f) => f.kind === "loop");
const stdinRuns = found.filter((f) => f.kind === "stdin");
// In PowerShell `timeout` is the Windows wait command, not a bound.
const powershell = (payload.tool_name ?? "") === "PowerShell";
const reasons = [];
if (loops.length) {
  reasons.push(
    `A background command holds a loop with no bound (${loops[0].what}): nothing reads it again, so nothing ends it. ${
      powershell
        ? "Count against a limit in the loop (`$i -lt 30`, a deadline compared with `-gt`), "
        : "Run it as `timeout <seconds> bash -c '...'`, count against a limit in the loop (`[ $i -lt 30 ]`, `$SECONDS`, a deadline compared with `-gt`), "
    }or state the bound with a comment \`# bounded: <how>\` on the command.`,
  );
}
if (stdinRuns.length) {
  reasons.push(
    `An interpreter reads its program from stdin (${stdinRuns[0].what}); a heredoc that fails to parse leaves it waiting on the tool's stdin forever. ${
      powershell ? "Write the script to a file and run the file, or state the bound with a comment `# bounded: <how>`." : "Put `timeout <seconds>` in front of it, or write the script to a file and run the file."}`,
  );
}
if (reasons.length) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reasons.join(" "),
    },
  }));
}
process.exit(0);
