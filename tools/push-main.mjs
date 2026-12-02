/**
 * Pushes the local `main` to origin's `main` without a release, so committed
 * work does not wait on the machine for the next one. Run hourly by a Windows
 * scheduled task (`docs/TOOLCHAIN.md` §2).
 *
 * It pushes the commit `refs/heads/main` names, whatever branch is checked
 * out, and nothing else: no tag, no other branch. It does nothing where:
 *
 * - origin's `main` already holds that commit;
 * - the version `module.json` carries at that commit has no `v<version>` tag,
 *   locally or on origin: a release is between its release commit and its
 *   tag's push, which sends its own sha with the tag and leaves later commits
 *   local (`.claude/rules/shared-tree.md`, "Versions, tags and pushes");
 * - origin's `main` holds a commit the local one does not: the push would not
 *   fast-forward, and it is never forced.
 *
 * Each run appends one line to `<git common dir>/acks-push.log` and exits 0
 * where it pushed or had nothing to do, 1 where it could not.
 *
 * The task is registered once per machine, in PowerShell:
 *
 *   Register-ScheduledTask -TaskName "acks-extras push-main" -Trigger (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 1)) -Action (New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless node C:\Proj\foundryvtt-acks-extras\tools\push-main.mjs")
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const git = (...args) => {
  const r = spawnSync("git", args, { cwd: REPO, encoding: "utf8", windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
};
const common = git("rev-parse", "--path-format=absolute", "--git-common-dir");
const finish = (code, line) => {
  if (common.ok) fs.appendFileSync(path.join(common.out, "acks-push.log"), `${new Date().toISOString()} ${line}\n`);
  console.log(line);
  process.exit(code);
};
const lastLine = (text) => text.split("\n").find((l) => /rejected|error|fatal/.test(l)) ?? text.split("\n").pop();

const head = git("rev-parse", "--verify", "refs/heads/main");
if (!head.ok) finish(1, "no local main");
const sha = head.out;
const short = sha.slice(0, 9);

const fetched = git("fetch", "-q", "--no-tags", "origin", "main");
if (!fetched.ok) finish(1, `fetch failed: ${lastLine(fetched.err)}`);
const remote = git("rev-parse", "FETCH_HEAD").out;
if (git("merge-base", "--is-ancestor", sha, remote).ok) finish(0, `main ${short} is on origin; nothing to push`);
if (!git("merge-base", "--is-ancestor", remote, sha).ok) finish(1, `origin's main ${remote.slice(0, 9)} is not in local main ${short}; a push would not fast-forward`);

let version;
try {
  version = JSON.parse(git("show", `${sha}:module.json`).out).version;
} catch {
  finish(1, `module.json at ${short} does not read`);
}
const tag = `refs/tags/v${version}`;
const tagged = git("rev-parse", "-q", "--verify", tag).ok || git("ls-remote", "--tags", "origin", tag).out !== "";
if (!tagged) finish(0, `v${version} has no tag: a release is in progress; not pushing ${short}`);

const pushed = git("push", "-q", "--no-follow-tags", "origin", `${sha}:refs/heads/main`);
if (!pushed.ok) finish(1, `push of ${short} refused: ${lastLine(pushed.err)}`);
finish(0, `pushed main ${short}, ${git("rev-list", "--count", `${remote}..${sha}`).out} commit(s) past ${remote.slice(0, 9)}`);
