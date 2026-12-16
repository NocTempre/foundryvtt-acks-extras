/**
 * Claude Code hook carrying the session board's buttons to a session
 * (`tools/session-board/`): an order is a file the board's daemon writes in
 * `<git common dir>/acks-board/orders/<session>/`, named for the button.
 *
 * - `PreToolUse`: `stop` refuses the call and ends the turn. `pause` holds the
 *   call until the file goes or the hold runs out, which ends the turn instead.
 *   `check`, `commit` and `report` are handed to the session once as context.
 * - `Stop`: one of those three still waiting sends the turn on to do it.
 *
 * It also leaves `alive/<session>` saying whether a turn is running, which is
 * how the board knows a button can reach it: nothing wakes an idle session.
 * The orders are this fixed list and the words are here, so nothing written
 * on the page reaches a session. None of them pushes, tags or releases.
 */
import fs from "node:fs";
import path from "node:path";

/** Milliseconds between looks at a held call, and the longest hold; the hook's own timeout in settings.json is past it. */
const LOOK = 2000;
const HOLD = Number(process.env.ACKS_BOARD_HOLD_MS) || 55 * 60 * 1000;

const ASKS = {
  check: "Check what you have changed so far: run the unit suites that cover the files you touched, not the full gate, and say what passed and what did not. Then go on with your work.",
  commit: "Commit the finished part of your own work now through the acks-commit skill, locally and without pushing. If nothing is finished, say in one line what is left. Then go on with your work.",
  report: "Say in two or three plain sentences what you are doing, what is done and what you are waiting for. Then go on with your work.",
};

/** The git common dir of the checkout at `root`, read from the files git keeps, since a git process for every tool call costs more than the hook. */
function commonDir(root) {
  const dot = path.join(root, ".git");
  if (fs.statSync(dot).isDirectory()) return dot;
  const gitDir = path.resolve(root, fs.readFileSync(dot, "utf8").replace(/^gitdir:\s*/, "").trim());
  const common = path.join(gitDir, "commondir");
  return fs.existsSync(common) ? path.resolve(gitDir, fs.readFileSync(common, "utf8").trim()) : gitDir;
}

/** Takes an order's file away, and answers whether this call was the one that took it. */
function take(file) {
  try {
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

const say = (answer) => process.stdout.write(JSON.stringify(answer));
const endTurn = (reason) => say({ continue: false, stopReason: reason, hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
const words = (verbs) => `The owner pressed ${verbs.join(" and ")} for this session on the session board. ${verbs.map((verb) => ASKS[verb]).join(" ")}`;

async function carry(event) {
  const session = String(event.session_id ?? "").replaceAll(/[^\w-]/g, "");
  if (!session) return;
  const board = path.join(commonDir(process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd()), "acks-board");
  const orders = path.join(board, "orders", session);
  // An agent's calls carry its session's id: it is held and stopped with it, and takes no order meant for it.
  const own = !event.agent_id;
  const asked = () => (own ? Object.keys(ASKS).filter((verb) => take(path.join(orders, verb))) : []);
  const mark = (state) => {
    if (!own) return;
    fs.mkdirSync(path.join(board, "alive"), { recursive: true });
    fs.writeFileSync(path.join(board, "alive", session), state);
  };

  if (event.hook_event_name === "Stop") {
    const verbs = event.stop_hook_active ? [] : asked();
    mark(verbs.length ? "working" : "idle");
    if (verbs.length) say({ decision: "block", reason: words(verbs) });
    return;
  }
  mark("working");
  if (!fs.existsSync(orders)) return;
  const stop = path.join(orders, "stop");
  const pause = path.join(orders, "pause");
  const until = Date.now() + HOLD;
  while (fs.existsSync(pause) && !fs.existsSync(stop) && Date.now() < until) {
    mark("paused");
    await new Promise((resolve) => { setTimeout(resolve, LOOK); });
  }
  const stopped = fs.existsSync(stop);
  if (stopped || fs.existsSync(pause)) {
    if (own && stopped) for (const file of [stop, pause]) take(file);
    mark("idle");
    endTurn(`The owner ${stopped ? "pressed Stop for" : "paused"} this session on the session board. Nothing is undone; it goes on when the owner writes to it.`);
    return;
  }
  mark("working");
  const verbs = asked();
  if (verbs.length) say({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: words(verbs) } });
}

try {
  await carry(JSON.parse(fs.readFileSync(0, "utf8") || "{}"));
} catch {
  // A board that cannot be read holds no session up.
}
