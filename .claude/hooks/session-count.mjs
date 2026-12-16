/**
 * Claude Code SessionStart hook warning when many sessions are already
 * writing this repository. A session counts as active when its edit-ledger
 * file, `<git common dir>/acks-ledger/<session>.jsonl` (written by
 * `edit-ledger.mjs` on every Edit or Write), changed within the window. Above
 * the cap it prints one line; it never blocks and never fails the start.
 *
 * The window and the cap are `session-count.json` beside this file
 * (`windowMinutes`, default 30; `warnAbove`, default 5).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

try {
  let conf = {};
  try {
    conf = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "session-count.json"), "utf8"));
  } catch {}
  const windowMs = (conf.windowMinutes ?? 30) * 60_000;
  const cap = conf.warnAbove ?? 5;

  const git = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  if (git.status !== 0) process.exit(0);
  const dir = path.join(git.stdout.trim(), "acks-ledger");
  const since = Date.now() - windowMs;
  const active = fs.readdirSync(dir).filter((name) => {
    if (!name.endsWith(".jsonl")) return false;
    try { return fs.statSync(path.join(dir, name)).mtimeMs >= since; } catch { return false; }
  }).length;

  if (active > cap) {
    const line
      = `${active} sessions have written this repository in the last ${windowMs / 60_000} minutes (cap ${cap}). `
        + "Check what they hold before taking work that may overlap.";
    process.stdout.write(JSON.stringify({
      systemMessage: line,
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: `WARNING: ${line}` },
    }));
  }
} catch {}
process.exit(0);
