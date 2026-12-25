#!/usr/bin/env python3
"""The session board: one page in three lists (waiting on the owner, in progress,
done since the owner last looked), with what only the sessions need folded under
them. It is derived from the tools that already coordinate the work, so no
session writes it.

Sources, all read and none written: the git refs (main against origin, topic
and parked branches, worktrees, the version against its tag), the landing
lease (`<git dir>/acks-lease/landing.json`), the edit ledger
(`<git dir>/acks-ledger/<session>.jsonl`), the e2e reporter's results
(`aia-tmp/live/walk-results.json`), the specs running now (a marker a spec file
keeps in `aia-tmp/live/running/` while it runs; a marker whose pid is gone is
ignored, never deleted), the seats joined and the last use of each node (the
e2e seats' records in `<git common dir>/acks-seats/`, which name a
session and a user and are read the same way), the test nodes (LOCAL-ONLY list, `ACKS_TEST_NODES`
else `test-servers/instances.json` on the machine's rules shelf, read where
it exists; each node's `/api/status` is asked at most once per REFRESH_S, and
no node address reaches the page, only its host name), the bug-intake ledger
(LOCAL-ONLY, read where it exists; its titles reach the page served on
127.0.0.1 and never the file), the changelog fragments added on main, the last
unit-test coverage report (`aia-tmp/coverage/coverage-summary.json`, written
by c8 under `tools/coverage/`; with none, the page shows none), and each
session's own task list, which the `feed` command records from
a PostToolUse hook on the plan tools (`.claude/settings.json`).

Commands:
  ensure  start the daemon where none is alive; returns at once (SessionStart)
  feed    record a plan-tool call read from the hook's stdin, then ensure
  run     the daemon: rebuild on any source change and serve the page on
          127.0.0.1 (port: ACKS_BOARD_PORT, else the one it last held, else
          any free one)
  once    render the page once and print its path
  stop    stop the daemon
  status  print the daemon's pid, url and page path

The page this machine serves carries buttons, and a published copy none. A
button on a running session writes an order file that the session's own hook
reads (`.claude/hooks/session-orders.mjs`); the daemon runs nothing itself.
Start, Release and Push open a new session in the app with its prompt filled in
and not sent, so each is the owner's own message.

State lives in `<git common dir>/acks-board/`; the page is written to
`aia-tmp/session-board.html` in the main checkout, self-contained, so one
Artifact publish carries it whole, with ledger ids alone.
"""
from __future__ import annotations

import csv
import datetime as dt
import html
import http.server
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
TEMPLATE = HERE / "board.html"

#: Plan tools whose calls the feed records.
PLAN_TOOLS = {"mcp__ccd_turn__update_plan", "mcp__ccd_turn__wrap_up", "TodoWrite", "TaskCreate", "TaskUpdate"}
#: Seconds between source checks, between forced rebuilds (ages move), and between remote reads.
POLL_S, REFRESH_S, REMOTE_S = 3, 60, 300
#: A daemon with no source change for this long exits; the next session start brings it back.
IDLE_EXIT_S = 8 * 3600
#: A session whose task list has not moved for this long is shown as quiet, and dropped after a day.
QUIET_S, DROP_S = 2 * 3600, 24 * 3600
#: Bounds on any git call the daemon makes.
GIT_TIMEOUT_S = 20
#: Seconds a test node has to answer its status call before it is shown as down.
NODE_TIMEOUT_S = 3
#: How far back a node's last use is shown: the newest session that joined a seat on it within this long.
USE_S = 3 * 3600
#: How far back finished work reaches the page; the reader's own last look narrows it there.
DONE_S = 7 * 24 * 3600
#: The orders a button writes for a running session, and those that clear one.
ORDERS = {"pause", "stop", "check", "commit", "report"}
#: The sentence of a ledger note that says what a row waits for.
NEEDS = re.compile(r"\b(needs?|waits?|waiting|question for|unknown|owner('s)? (design )?(call|ruling|decision))\b", re.I)


# --------------------------------------------------------------------- paths

def git(args: list[str], cwd: Path, timeout: float = GIT_TIMEOUT_S) -> str:
    """Run git with no prompt and a timeout; an error or a timeout answers ""."""
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_OPTIONAL_LOCKS": "0"}
    try:
        out = subprocess.run(["git", *args], cwd=cwd, env=env, capture_output=True, text=True,
                             encoding="utf-8", errors="replace", timeout=timeout, stdin=subprocess.DEVNULL,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return out.stdout.strip() if out.returncode == 0 else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


def locate(start: Path | None = None) -> dict:
    """The main checkout, its git common dir and the board's state dir, from any checkout of the repo."""
    start = Path(start or os.environ.get("CLAUDE_PROJECT_DIR") or Path.cwd())
    common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"], start)
    if not common:
        raise SystemExit("session-board: not inside a git checkout")
    common_dir = Path(common)
    root = common_dir.parent
    state = common_dir / "acks-board"
    return {"root": root, "common": common_dir, "state": state, "sessions": state / "sessions",
            "page": root / "aia-tmp" / "session-board.html", "daemon": state / "daemon.json",
            "lock": state / "daemon.lock", "stop": state / "stop", "log": state / "daemon.log"}


def write_json(path: Path, data) -> None:
    """Write through a temporary file, so a reader never sees half a document."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def read_json(path: Path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


# ---------------------------------------------------------------- processes

def pid_alive(pid: int) -> bool:
    """Whether a process with this id is running. Never signals it: on Windows `os.kill(pid, 0)` sends CTRL_C."""
    if not isinstance(pid, int) or pid <= 0:
        return False
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.OpenProcess.restype = wintypes.HANDLE
        handle = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return False
        try:
            code = wintypes.DWORD()
            return bool(k32.GetExitCodeProcess(handle, ctypes.byref(code))) and code.value == 259  # STILL_ACTIVE
        finally:
            k32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def kill(pid: int) -> None:
    if os.name == "nt":
        import ctypes
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        handle = k32.OpenProcess(0x0001, False, pid)  # PROCESS_TERMINATE
        if handle:
            k32.TerminateProcess(handle, 1)
            k32.CloseHandle(handle)
    else:
        import signal
        os.kill(pid, signal.SIGTERM)


def daemon_alive(p: dict) -> dict | None:
    info = read_json(p["daemon"])
    return info if info and pid_alive(info.get("pid", 0)) else None


def ensure(p: dict) -> dict | None:
    """Start the daemon detached where none is alive, and return at once; a race between two starts is settled by the daemon's lock."""
    alive = daemon_alive(p)
    if alive:
        return alive
    exe = Path(sys.executable)
    windowless = exe.with_name("pythonw.exe")
    runner = str(windowless if os.name == "nt" and windowless.exists() else exe)
    kwargs = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL,
              "cwd": str(p["root"]), "close_fds": True}
    if os.name == "nt":
        kwargs["creationflags"] = 0x00000008 | 0x00000200 | 0x08000000  # DETACHED_PROCESS | NEW_PROCESS_GROUP | NO_WINDOW
    else:
        kwargs["start_new_session"] = True
    subprocess.Popen([runner, str(Path(__file__).resolve()), "run"], **kwargs)
    return None


# ---------------------------------------------------------------------- feed

def _apply_advance(items: list[dict]) -> None:
    for i, it in enumerate(items):
        if it.get("status") == "in_progress":
            it["status"] = "completed"
            nxt = next((j for j in range(i + 1, len(items)) if items[j].get("status") == "pending"), None)
            if nxt is not None:
                items[nxt]["status"] = "in_progress"
            return
    nxt = next((j for j, it in enumerate(items) if it.get("status") == "pending"), None)
    if nxt is not None:
        items[nxt]["status"] = "in_progress"


def _response_text(resp) -> str:
    if isinstance(resp, str):
        return resp
    if isinstance(resp, list):
        return " ".join(_response_text(x) for x in resp)
    if isinstance(resp, dict):
        return str(resp.get("text") or resp.get("content") or "")
    return ""


def apply_feed(state: dict | None, event: dict, now: float | None = None) -> dict:
    """Fold one plan-tool call into a session's recorded task list. A call carrying no list moves the list it has; with none stored, the step the tool reported is kept."""
    now = time.time() if now is None else now
    st = dict(state or {})
    st.setdefault("items", [])
    st["session"] = event.get("session_id") or st.get("session")
    st["cwd"] = event.get("cwd") or st.get("cwd")
    if event.get("agent_id"):
        st["agent"] = event.get("agent_type") or "agent"
    st["updated"] = now
    tool, inp = event.get("tool_name"), event.get("tool_input") or {}
    items = [dict(x) for x in st["items"]]
    if tool == "mcp__ccd_turn__update_plan":
        if isinstance(inp.get("items"), list):
            items = [{"content": str(x.get("content", "")), "status": x.get("status", "pending")} for x in inp["items"] if isinstance(x, dict)]
            st.pop("wrapped", None)
            st.pop("recap", None)
            if inp.get("scope"):
                st["scope"] = inp["scope"]
        if inp.get("advance"):
            _apply_advance(items)
        for n in inp.get("done") or []:
            if isinstance(n, int) and 0 < n <= len(items):
                items[n - 1]["status"] = "completed"
        start = inp.get("start")
        if isinstance(start, int) and 0 < start <= len(items):
            for it in items:
                if it.get("status") == "in_progress":
                    it["status"] = "pending"
            items[start - 1]["status"] = "in_progress"
        m = re.search(r"step (\d+) of (\d+)", _response_text(event.get("tool_response")))
        st["step"] = [int(m.group(1)), int(m.group(2))] if m else st.get("step")
    elif tool == "mcp__ccd_turn__wrap_up":
        for it in items:
            if it.get("status") != "completed":
                it["status"] = "completed"
        st["wrapped"] = now
        st["recap"] = str(inp.get("recap") or "")[:400]
        st["ask"] = str(inp.get("ask") or "")[:200] or None
    elif tool == "TodoWrite" and isinstance(inp.get("todos"), list):
        items = [{"content": str(x.get("content", "")), "status": x.get("status", "pending")} for x in inp["todos"] if isinstance(x, dict)]
        st.pop("wrapped", None)
    elif tool == "TaskCreate":
        text = inp.get("subject") or inp.get("title") or inp.get("content") or inp.get("description") or ""
        m = re.search(r"#?(\d+)", _response_text(event.get("tool_response")))
        items.append({"content": str(text)[:200], "status": inp.get("status", "pending"), "id": m.group(1) if m else None})
    elif tool == "TaskUpdate":
        tid = str(inp.get("taskId") or inp.get("id") or "")
        for it in items:
            if tid and str(it.get("id")) == tid and inp.get("status"):
                it["status"] = inp["status"]
    st["items"] = items
    return st


def feed(p: dict, raw: str) -> None:
    """The hook's half: record the call and make sure the daemon runs. Never raises, so a hook failure cannot touch the tool call."""
    try:
        event = json.loads(raw or "{}")
        if event.get("tool_name") not in PLAN_TOOLS or not event.get("session_id"):
            return
        sid = re.sub(r"[^A-Za-z0-9_-]", "", str(event["session_id"]))
        path = p["sessions"] / f"{sid}.json"
        write_json(path, apply_feed(read_json(path), event))
        ensure(p)
    except Exception:  # noqa: BLE001 - the hook must exit cleanly whatever happens
        pass


# -------------------------------------------------------------------- orders

def session_state(p: dict, sid: str) -> str:
    """How a session stands for the buttons: its hook's last word, or `idle` where it has left none."""
    try:
        return (p["state"] / "alive" / sid).read_text(encoding="utf-8").strip() or "idle"
    except OSError:
        return "idle"


def pending_orders(p: dict, sid: str) -> list[str]:
    folder = p["state"] / "orders" / sid
    return sorted(f.name for f in folder.iterdir() if f.name in ORDERS) if folder.is_dir() else []


def give_order(p: dict, verb: str, session: str) -> list[str]:
    """Write one button's order for a session, or for every session with a turn running where `session` is `all`, and answer which took it. `stop` and the asks go only to a running turn, since nothing wakes an idle session."""
    if verb not in ORDERS | {"resume"}:
        raise ValueError("no such order")
    known = [f.stem for f in p["sessions"].glob("*.json")] if p["sessions"].is_dir() else []
    alive = p["state"] / "alive"
    known += [f.name for f in alive.iterdir() if f.name not in known] if alive.is_dir() else []
    if session != "all" and session not in known:
        raise ValueError("no such session")
    took = []
    for sid in known if session == "all" else [session]:
        folder = p["state"] / "orders" / sid
        if verb == "resume":
            if (folder / "pause").exists():
                (folder / "pause").unlink(missing_ok=True)
                took.append(sid)
        elif session_state(p, sid) != "idle":
            folder.mkdir(parents=True, exist_ok=True)
            (folder / verb).write_text("", encoding="utf-8")
            took.append(sid)
    return took


# ------------------------------------------------------------------- sources

def local_midnight(now: float) -> float:
    d = dt.datetime.fromtimestamp(now)
    return d.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()


def iso_ts(text: str | None) -> float | None:
    if not text:
        return None
    try:
        return dt.datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def rules_shelf() -> Path:
    """The machine's local-only shelf, named as `tools/local-paths.mjs` reads it; a folder that does not exist where none is named."""
    home = Path.home() / ".acks-extras"
    try:
        named = json.loads((home / "paths.json").read_text(encoding="utf-8-sig")).get("rules")
    except (OSError, ValueError, AttributeError):
        named = None
    return Path(os.environ.get("ACKS_RULES") or named or home / "rules-is-not-set")


def bug_ledger_path(p: dict) -> Path:
    env = os.environ.get("ACKS_BUG_LEDGER")
    return Path(env) if env else rules_shelf() / "bug-intake" / "ledger.csv"


def read_bug_ledger(path: Path, today: str) -> dict | None:
    """Ids by status and claim from the intake ledger, with each open row's title and what a deferred one waits for. The titles are for the local page alone (`redact`)."""
    try:
        with path.open(encoding="utf-8-sig", newline="") as fh:
            rows = list(csv.DictReader(fh))
    except OSError:
        return None
    by_status: dict[str, list[str]] = {}
    claims: dict[str, list[str]] = {}
    opened_today, touched_today = [], []
    text: dict[str, str] = {}
    for r in rows:
        rid, status = (r.get("id") or "").strip(), (r.get("status") or "").strip()
        if not rid:
            continue
        by_status.setdefault(status, []).append(rid)
        if status in ("new", "claimed", "deferred", "fixed-unreleased"):
            text[rid] = re.sub(r"\s+", " ", r.get("title") or "").strip()[:140]
        if status == "deferred":
            said = [x.strip() for x in re.split(r"(?<=[.?!;])\s+", r.get("notes") or "") if NEEDS.search(x)]
            if said:
                text[rid] += f" — {said[-1][:180]}"
        if status == "claimed" and r.get("claim"):
            claims.setdefault(r["claim"].strip(), []).append(rid)
        if (r.get("opened") or "").strip() == today:
            opened_today.append(rid)
        if f"[{today}" in (r.get("notes") or "") and status in ("fixed-unreleased", "released", "docs-only", "false-report", "duplicate", "wontfix"):
            touched_today.append(rid)
    return {"by_status": by_status, "claims": claims, "opened_today": opened_today, "closed_today": touched_today, "text": text}


def roadmap_files(root: Path) -> list[Path]:
    """The repository's own roadmap first, then each feature's."""
    return [f for f in [root / "docs" / "ROADMAP.md", *sorted((root / "docs").glob("*/ROADMAP.md"))] if f.is_file()]


def read_roadmap(path: Path) -> list[list[str]]:
    """A roadmap's open work as [section, lead] pairs: each top-level bullet, numbered item and table row by its first words, and a section that holds none of them by its heading."""
    out: list[list[str]] = []
    section, empty, table = "", False, False
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return out
    def lead(text: str, whole: bool = False) -> str:
        bold = re.match(r"\*\*(.+?)\*\*", text)
        said = bold.group(1) if bold else text if whole else re.split(r"(?<=[.?!:])\s", text, maxsplit=1)[0]
        said = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", said).replace("`", "").replace("**", "").strip().rstrip(".:")
        return said if len(said) <= 160 else said[:157] + "…"
    for i, line in enumerate(lines):
        head = re.match(r"#{2,3} (.+)", line)
        if head:
            if empty:
                out.append(["", section])
            section, empty = lead(re.sub(r"^\d+\w?\.\s+", "", head.group(1)), whole=True), True
        row = re.match(r"\|\s*([^|]+?)\s*\|", line)
        if row and re.fullmatch(r"[\s|:-]+", line):
            table = True
            continue
        table = table and bool(row)
        item = re.match(r"(?:[-*]|\d+\.) (.+)", line)
        if item or (row and table):
            # A bold lead may close on the line below the one it opens on.
            text = row.group(1) if row else " ".join([item.group(1), *(x.strip() for x in lines[i + 1:i + 3] if x.startswith("  "))])
            out.append([section, lead(text)])
            empty = False
    if empty:
        out.append(["", section])
    return out


def read_shipped(root: Path, since: float) -> list[dict]:
    """What landed on main that a user can see: the first sentence of each changelog fragment added since `since`, newest first."""
    out, ts = [], 0.0
    log = git(["log", "main", "--diff-filter=A", f"--since=@{int(since)}", "--format=%x01%ct", "-p", "-U0", "--no-color", "--", "changelog.d"], root)
    for line in log.splitlines():
        if line.startswith("\x01"):
            ts = float(line[1:])
        elif line.startswith("+") and not line.startswith("+++") and line[1:].lstrip().startswith("- "):
            # The path to a control, in brackets, is for a reader at the control.
            said = re.sub(r"\s*\([^()]*→[^()]*\)", "", line[1:].strip()[2:].replace("**", ""))
            said = re.split(r"(?<=[.?!])\s", said, maxsplit=1)[0]
            out.append({"ts": ts, "text": said if len(said) <= 220 else said[:217] + "…"})
    return out


def claim_lease_s(root: Path) -> float:
    """The claim lease `ledger.mjs` applies, from `ledger-config.json` beside it: 24 hours where it names none."""
    conf = read_json(root / ".claude" / "skills" / "acks-bug-triage" / "ledger-config.json") or {}
    hours = conf.get("claimLeaseHours", 24)
    return float(hours if isinstance(hours, (int, float)) else 24) * 3600


def claim_stale(claim: str, today: str, now: float, lease_s: float) -> bool:
    """Whether a claim may be abandoned: a `<label>@<ISO time>` claim older than the lease, or a `<date> <label>` claim from an earlier day."""
    timed = re.match(r"^.+@(\d{4}-\d{2}-\d{2}T\S+)$", claim)
    if timed:
        try:
            at = dt.datetime.fromisoformat(timed.group(1).replace("Z", "+00:00"))
        except ValueError:
            return False
        if at.tzinfo is None:
            at = at.replace(tzinfo=dt.timezone.utc)
        return now - at.timestamp() > lease_s
    dated = re.match(r"(\d{4}-\d{2}-\d{2})", claim)
    return bool(dated and dated.group(1) < today)


def read_walks(path: Path, since: float) -> list[dict]:
    data = read_json(path, {}) or {}
    out = []
    for name, w in (data.get("walks") or {}).items():
        ended = iso_ts(w.get("endedAt"))
        started = iso_ts(w.get("startedAt"))
        if ended is None and w.get("state") != "running":
            continue
        if (ended or started or 0) < since:
            continue
        tally = w.get("tally") or {}
        out.append({"walk": name, "state": w.get("state") or "?", "pass": tally.get("pass"), "fail": tally.get("fail"),
                    "gap": tally.get("gap"), "partial": w.get("partial") or False, "ended": ended,
                    "secs": round(ended - started) if ended and started else None,
                    "host": w.get("host") or None, "session": w.get("session") or None})
    out.sort(key=lambda w: w["ended"] or 0, reverse=True)
    return out


def read_running(root: Path) -> list[dict]:
    """The walks running now: the spec files' markers in `aia-tmp/live/running/` whose pid is alive, oldest first. A dead marker is skipped and left where it is."""
    d = root / "aia-tmp" / "live" / "running"
    out = []
    for f in d.glob("*.json") if d.is_dir() else []:
        m = read_json(f)
        if not isinstance(m, dict) or not isinstance(m.get("walk"), str) or not pid_alive(m.get("pid")):
            continue
        out.append({"walk": m["walk"], "session": m.get("session") or None, "host": m.get("host") or None,
                    "started": iso_ts(m.get("startedAt")), "pid": m["pid"]})
    out.sort(key=lambda m: m["started"] or 0)
    return out


def coverage_path(root: Path) -> Path:
    return root / "aia-tmp" / "coverage" / "coverage-summary.json"


def read_coverage(root: Path) -> dict | None:
    """The last coverage report as the page shows it: the total, when it was written, and each folder under `scripts/` as [name, percent], lowest first. None where there is no report or it does not read as one."""
    path = coverage_path(root)
    data = read_json(path)
    try:
        groups: dict[str, list[int]] = {}
        for file, entry in data.items():
            if file == "total":
                continue
            parts = file.replace("\\", "/").split("/")
            group = groups.setdefault(parts[1] if len(parts) > 2 else "(top level)", [0, 0])
            group[0] += entry["lines"]["covered"]
            group[1] += entry["lines"]["total"]
        subsystems = [[name, round(100 * covered / total, 1) if total else 0.0] for name, (covered, total) in groups.items()]
        return {"pct": float(data["total"]["lines"]["pct"]),
                "when": dt.datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "subsystems": sorted(subsystems, key=lambda s: s[1])}
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError, OSError):
        return None


def read_seats(common: Path) -> list[dict]:
    """The seats joined now: the e2e seats' markers in `<git common dir>/acks-seats/seats/` (`markSeat` in `tools/e2e/seat.mjs`) whose pid is alive, oldest first. A dead marker is skipped and left where it is."""
    d = common / "acks-seats" / "seats"
    out = []
    for f in d.glob("*.json") if d.is_dir() else []:
        m = read_json(f)
        if not isinstance(m, dict) or not isinstance(m.get("host"), str) or not pid_alive(m.get("pid")):
            continue
        out.append({"host": m["host"], "user": m.get("user") or "?", "session": m.get("session") or None,
                    "pid": m["pid"], "started": iso_ts(m.get("startedAt"))})
    out.sort(key=lambda m: m["started"] or 0)
    return out


def read_node_use(common: Path, walks: list[dict], since: float) -> list[dict]:
    """`{host, session, at}`, newest first: when each session last joined or left a seat on each host since `since`, from the driver's `acks-seats/nodes/` records and the walks' own host and session. `host` is the bare name (`host_name`)."""
    last: dict[tuple, float] = {}
    d = common / "acks-seats" / "nodes"
    for f in d.glob("*.json") if d.is_dir() else []:
        m = read_json(f)
        at = iso_ts(m.get("at")) if isinstance(m, dict) and isinstance(m.get("host"), str) else None
        if at and at >= since:
            key = (host_name(m["host"]), m.get("session") or None)
            last[key] = max(last.get(key, 0.0), at)
    for w in walks:
        if w.get("host") and w.get("ended") and w["ended"] >= since:
            key = (host_name(w["host"]), w.get("session") or None)
            last[key] = max(last.get(key, 0.0), w["ended"])
    return sorted(({"host": h, "session": s, "at": at} for (h, s), at in last.items()), key=lambda u: u["at"], reverse=True)


def test_nodes_path(p: dict) -> Path:
    """The LOCAL-ONLY node list: `ACKS_TEST_NODES`, else the machine's rules shelf."""
    env = os.environ.get("ACKS_TEST_NODES")
    return Path(env) if env else rules_shelf() / "test-servers" / "instances.json"


def read_test_nodes(path: Path) -> list[dict]:
    """`{name, origin}` for each host under the list's `remote`; every other key in the file is left unread, and an absent or unreadable file answers []."""
    data = read_json(path, {})
    remote = data.get("remote") if isinstance(data, dict) else None
    if not isinstance(remote, dict) or not isinstance(remote.get("hosts"), list):
        return []
    port = remote.get("port")
    suffix = f":{port}" if isinstance(port, int) and not isinstance(port, bool) else ""
    out, seen = [], set()
    for h in remote["hosts"]:
        if isinstance(h, str) and h.strip() and h.strip() not in seen:
            seen.add(h.strip())
            out.append({"name": h.strip(), "origin": f"http://{h.strip()}{suffix}"})
    return out


def fetch_node_status(origin: str, timeout: float = NODE_TIMEOUT_S) -> dict | None:
    """A node's `/api/status` as a dict, or None when it does not answer in time with JSON."""
    if not origin.startswith("http://"):
        return None
    try:
        with urllib.request.urlopen(f"{origin}/api/status", timeout=timeout) as resp:  # noqa: S310 - http only, checked above
            data = json.loads(resp.read().decode("utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


class Nodes:
    """The test nodes and their status. Each node is asked at most every REFRESH_S, all at once so a slow one costs one timeout, and the fetcher is injected."""

    def __init__(self, path: Path, fetch=fetch_node_status):
        self.path, self.fetch, self.cache = path, fetch, {}

    def get(self, now: float) -> list[dict]:
        nodes = read_test_nodes(self.path)
        stale = [n for n in nodes if n["origin"] not in self.cache or now - self.cache[n["origin"]][0] >= REFRESH_S]
        if stale:
            with ThreadPoolExecutor(max_workers=len(stale)) as pool:
                for n, status in zip(stale, pool.map(lambda n: self._ask(n["origin"]), stale)):
                    self.cache[n["origin"]] = (now, status)
        return [{**n, "status": self.cache[n["origin"]][1]} for n in nodes]

    def _ask(self, origin: str) -> dict | None:
        try:
            return self.fetch(origin)
        except Exception:  # noqa: BLE001 - a node that errors is a node that is down
            return None


def host_name(host: str | None) -> str:
    """A `host` or `host:port` (a URL's host, as the runner records it) as its lower-case name without the port."""
    h = (host or "").strip().lower()
    if h.startswith("["):
        return h[1:h.find("]")] if "]" in h else h
    return h.rpartition(":")[0] if h.count(":") == 1 else h


def host_label(host: str | None, nodes: list[dict] | None = None) -> str:
    """Which server a recorded host is: a listed node by its name, "local server" for a loopback host, else "other server"; "" when no host was recorded."""
    name = host_name(host)
    if not name:
        return ""
    for n in nodes or []:
        if n["name"].lower() == name:
            return n["name"]
    if name in ("localhost", "127.0.0.1", "::1") or name.endswith(".localhost"):
        return "local server"
    return "other server"


def read_edits(common: Path, since: float) -> dict[str, dict]:
    """Per session: its last recorded edit and the files it touched since `since`."""
    out: dict[str, dict] = {}
    d = common / "acks-ledger"
    if not d.is_dir():
        return out
    for f in d.glob("*.jsonl"):
        try:
            if f.stat().st_mtime < since:
                continue
            files, last = set(), 0.0
            with f.open(encoding="utf-8") as fh:
                for line in fh:
                    try:
                        rec = json.loads(line)
                    except ValueError:
                        continue
                    ts = (rec.get("ts") or 0) / 1000
                    if ts >= since:
                        files.add(rec.get("file"))
                        last = max(last, ts)
            if files:
                out[f.stem] = {"files": sorted(x for x in files if x), "last": last}
        except OSError:
            continue
    return out


def read_branches(root: Path) -> dict:
    refs = git(["for-each-ref", "--format=%(refname:short)", "refs/heads/topic", "refs/heads/parked"], root).splitlines()
    worktrees = {}
    cur = None
    for line in git(["worktree", "list", "--porcelain"], root).splitlines():
        if line.startswith("worktree "):
            cur = line[9:]
        elif line.startswith("branch refs/heads/") and cur:
            worktrees[line[18:]] = cur
    topics = []
    for ref in refs:
        if not ref:
            continue
        ahead = git(["rev-list", "--count", f"main..{ref}"], root)
        topics.append({"ref": ref, "ahead": int(ahead or 0), "worktree": worktrees.get(ref)})
    return {"topics": topics}


def read_release(root: Path) -> dict:
    try:
        version = json.loads((root / "module.json").read_text(encoding="utf-8")).get("version")
    except (OSError, ValueError):
        version = None
    tagged = bool(version and git(["tag", "--list", f"v{version}"], root))
    return {"version": version, "tagged": tagged, "last_tag": git(["describe", "--tags", "--abbrev=0", "main"], root)}


class Remote:
    """The remote main's sha, read with ls-remote at most every REMOTE_S, so a stale tracking ref never miscounts what is pushed."""

    def __init__(self, root: Path):
        self.root, self.sha, self.at = root, None, 0.0

    def get(self, now: float) -> str | None:
        if now - self.at >= REMOTE_S:
            self.at = now
            line = git(["ls-remote", "origin", "refs/heads/main"], self.root, timeout=GIT_TIMEOUT_S)
            self.sha = line.split()[0] if line else (git(["rev-parse", "origin/main"], self.root) or self.sha)
        return self.sha


# --------------------------------------------------------------------- build

def short(sid: str | None) -> str:
    return (sid or "?")[:8]


def age(now: float, ts: float | None) -> str:
    if not ts:
        return "?"
    s = max(0, int(now - ts))
    return f"{s}s" if s < 90 else f"{s // 60}m" if s < 5400 else f"{s // 3600}h"


def node_card(nodes: list[dict], running: list[dict], now: float, seats: list[dict] | None = None,
              used: list[dict] | None = None, name_of=None) -> dict | None:
    """The "Test nodes" card: a line per node (state, version, world, how many users Foundry counts joined, the walk running on it, and which session holds it: the sessions with a seat joined there now, else the newest session to join one within USE_S), then a line for each running walk or joined seat on no listed node. Two sessions on one node at once, or one user joined twice on it, is flagged. `seats` and `used` are `read_seats` and `read_node_use`; `name_of(session)` names a session. None when there is nothing to say."""
    seats, used = seats or [], used or []
    name_of = name_of or (lambda sid: f"session {short(sid)}")
    if not nodes and not running and not seats:
        return None
    lines, local, claimed, warns = [], False, set(), []
    for n in nodes:
        st = n["status"]
        if st is None:
            line = f"{n['name']}: down"
        else:
            world = st.get("world") if st.get("active", True) else None
            line = f"{n['name']}: up, Foundry {st.get('version') or '?'}, {'world ' + str(world) if world else 'no world running'}, {st.get('users') or 0} user(s) joined"
        for m in running:
            if host_label(m["host"], nodes) == n["name"]:
                claimed.add(m["pid"])
                line += f"; walk {m['walk']} (session {short(m['session'])}, {age(now, m['started'])})"
        here = [s for s in seats if host_label(s["host"], nodes) == n["name"]]
        by_session: dict = {}
        for s in here:
            by_session.setdefault(s["session"], []).append(s["user"])
        for sid, users in by_session.items():
            line += f"; joined now by {name_of(sid)}: {', '.join(users)}"
        if len(by_session) > 1:
            warns.append([f"{n['name']}: {len(by_session)} sessions at once", "warn"])
        for user in sorted({s["user"] for s in here}):
            if len({s["pid"] for s in here if s["user"] == user}) > 1:
                warns.append([f"{n['name']}: {user} joined twice", "warn"])
        walking = any(host_label(m["host"], nodes) == n["name"] for m in running)
        last = next((u for u in used if u["host"] == n["name"].lower()), None)
        if not here and last:
            line += f"; last joined by {name_of(last['session'])}, {age(now, last['at'])} ago"
        elif not here and not walking and st is not None:
            line += f"; no session joined it in the last {USE_S // 3600}h"
        lines.append(line)
    named = {n["name"] for n in nodes}
    for s in seats:
        label = host_label(s["host"], nodes)
        if label in named:
            continue
        if label == "local server":
            local = True
            lines.append(f"A seat is joined on the local server, which is reserved for the owner: {s['user']} by {name_of(s['session'])}")
        else:
            lines.append(f"A seat is joined on a server that is no listed node: {s['user']} by {name_of(s['session'])}")
    for m in running:
        if m["pid"] in claimed:
            continue
        label = host_label(m["host"], nodes)
        who = f"{m['walk']} (session {short(m['session'])}, {age(now, m['started'])})"
        if label == "local server":
            local = True
            lines.append(f"A walk is running on the local server, which is reserved for the owner: {who}")
        elif label == "other server":
            lines.append(f"A walk is running on a server that is no listed node: {who}")
        else:
            lines.append(f"A walk is running with no server recorded: {who}")
    up = sum(1 for n in nodes if n["status"] is not None)
    chips = [[f"{up} up", "ok" if up else ""]] if nodes else []
    if len(nodes) > up:
        chips.append([f"{len(nodes) - up} down", "bad"])
    if local:
        chips.append(["local server in use", "warn"])
    chips.extend(warns)
    return {"title": "Test nodes", "list": lines, "chips": chips}


def build(p: dict, now: float, remote_sha: str | None, nodes: list[dict] | None = None) -> dict:
    """The board's data: the strip, the three lists, what nobody has started, the sessions' own detail and the walk table, from the sources alone. `nodes` is the node list with each one's status (`Nodes.get`); None shows no node state."""
    nodes = nodes or []
    root, common = p["root"], p["common"]
    midnight = local_midnight(now)
    today = dt.date.fromtimestamp(now).isoformat()
    main_sha = git(["rev-parse", "main"], root)
    ahead = []
    if remote_sha and main_sha:
        ahead = [l for l in git(["log", "--format=%h", f"{remote_sha}..main"], root).splitlines() if l]
    log_today = []
    for line in git(["log", "main", f"--since=@{int(midnight)}", "--format=%h%x09%ct%x09%s"], root).splitlines():
        parts = line.split("\t", 2)
        if len(parts) == 3:
            log_today.append({"sha": parts[0], "ts": int(parts[1]), "subject": parts[2]})
    lease = read_json(common / "acks-lease" / "landing.json")
    edits = read_edits(common, now - 3600)
    walks = read_walks(root / "aia-tmp" / "live" / "walk-results.json", midnight)
    running = read_running(root)
    seats = read_seats(common)
    used = read_node_use(common, walks, now - USE_S)
    bugs = read_bug_ledger(bug_ledger_path(p), today)
    branches = read_branches(root)
    release = read_release(root)

    sessions = []
    if p["sessions"].is_dir():
        for f in p["sessions"].glob("*.json"):
            st = read_json(f)
            if not st:
                continue
            idle = now - (st.get("updated") or 0)
            if idle > DROP_S:
                try:
                    f.unlink()
                    (p["state"] / "alive" / f.stem).unlink(missing_ok=True)
                except OSError:
                    pass
                continue
            sessions.append(st)
    sessions.sort(key=lambda s: s.get("updated") or 0, reverse=True)

    waiting, working, done, idle_rows, machine = [], [], [], [], []
    mark = {"completed": "✓ ", "in_progress": "▶ ", "pending": "· "}
    rows_of = lambda ids: [[rid, (bugs or {}).get("text", {}).get(rid, "")] for rid in ids]
    for st in sessions:
        sid = st.get("session")
        items = st.get("items") or []
        if st.get("wrapped"):
            if st.get("ask"):
                waiting.append({"title": st["ask"], "body": st.get("recap") or "", "chips": [[f"asked {age(now, st['wrapped'])} ago", "warn"]]})
            else:
                done.append({"title": st.get("recap") or "A session finished its task list", "ts": st["wrapped"],
                             "list": [i["content"] for i in items][:12]})
            continue
        idle = now - (st.get("updated") or 0)
        current = next((i["content"] for i in items if i.get("status") == "in_progress"), None)
        step = st.get("step")
        title = current or (f"Step {step[0]} of {step[1]}" if step else "Task list unknown")
        e = edits.get(sid or "", {})
        chips = [[f"moved {age(now, st.get('updated'))} ago", "warn" if idle > QUIET_S else "ok"]]
        if e.get("files"):
            chips.append([f"{len(e['files'])} file(s) edited in the hour", ""])
        on = next((host_label(m["host"], nodes) for m in running if sid and m["session"] == sid and m["host"]), "")
        on = on or next((host_label(m["host"], nodes) for m in seats if sid and m["session"] == sid), "")
        last = next((host_label(w["host"], nodes) for w in walks if sid and w["session"] == sid and w["host"]), "")
        last = last or next((host_label(u["host"], nodes) for u in used if sid and u["session"] == sid), "")
        if on:
            chips.append([f"on {on}", "warn" if on == "local server" else "ok"])
        elif last:
            chips.append([f"last walk on {last}", ""])
        if st.get("agent"):
            chips.append([st["agent"], ""])
        chips.append([short(sid), "sha"])
        working.append({"session": sid, "state": session_state(p, sid), "orders": pending_orders(p, sid), "title": title, "body": None if items else "Its task list has not been seen yet.",
                        "list": [mark.get(i.get("status"), "· ") + i["content"] for i in items][:14], "chips": chips})
    seen = {s.get("session") for s in sessions}
    for sid, e in edits.items():
        if sid not in seen:
            machine.append({"title": f"Session {short(sid)}: edits, no task list seen", "list": e["files"][:8],
                            "chips": [[short(sid), "sha"], [f"last edit {age(now, e['last'])} ago", ""]]})
    steps = {s.get("session"): next((i["content"] for i in s.get("items") or [] if i.get("status") == "in_progress"), None) for s in sessions}
    def name_of(sid: str | None) -> str:
        step = steps.get(sid)
        return f"session {short(sid)}" + (f" ({step[:48]})" if step else "")
    card = node_card(nodes, running, now, seats, used, name_of)
    if card:
        machine.insert(0, card)
    if lease:
        since =(lease.get("since") or 0) / 1000 if (lease.get("since") or 0) > 1e11 else lease.get("since")
        machine.insert(0, {"title": "Landing lease held: a gate or a walk is running",
                           "body": f"Change: {Path(str(lease.get('change') or '')).name or '?'}",
                           "chips": [[short(lease.get("session")), "sha"], [f"since {age(now, since)}", "warn"]]})
    for t in branches["topics"]:
        name = t["ref"].split("/", 1)[-1].replace("-", " ")
        if t["ref"].startswith("topic/") and t["ahead"] > 0:
            working.append({"title": f"Feature branch: {name}", "body": f"{t['ahead']} commit(s) built and not on main yet.", "chips": [[t["ref"], ""]]})
        elif t["ref"].startswith("topic/"):
            machine.append({"title": f"{t['ref']}: landed and open", "body": "Walk what it changed, then acks-branch close.", "chips": [["close", "warn"]]})
        elif t["ref"].startswith("parked/"):
            machine.append({"title": f"{t['ref']}: parked", "chips": [["parked", ""]]})

    if release["version"] and not release["tagged"]:
        waiting.insert(0, {"title": f"A release is half done: v{release['version']} has no tag", "body": "Only the release's own session lands runtime changes until it is tagged."})
    if ahead:
        waiting.append({"title": f"{len(ahead)} commit(s) are only on this PC", "body": "They go up in one push when you say so, or with the next release.", "start": "push"})
    if bugs:
        fixed = bugs["by_status"].get("fixed-unreleased", [])
        if fixed:
            waiting.append({"title": f"{len(fixed)} fix(es) are built and wait for you to call a release", "rows": rows_of(fixed), "start": "release"})
        deferred = bugs["by_status"].get("deferred", [])
        if deferred:
            waiting.append({"title": f"{len(deferred)} report(s) on hold for an answer or a decision", "rows": rows_of(deferred)})
        lease_s = claim_lease_s(root)
        for claim, ids in sorted(bugs["claims"].items()):
            if claim_stale(claim, today, now, lease_s):
                idle_rows.append({"title": f"Claimed on an earlier day and not fixed: {claim}", "body": "The session that claimed them may be gone.", "rows": rows_of(ids)})
            else:
                working.append({"title": f"Bug reports being worked: {claim}", "rows": rows_of(ids)})
        if bugs["by_status"].get("new"):
            idle_rows.insert(0, {"title": f"{len(bugs['by_status']['new'])} bug report(s) and small jobs nobody has started", "rows": rows_of(bugs["by_status"]["new"]), "start": "bug"})

    for f in roadmap_files(root):
        todo = read_roadmap(f)
        if todo:
            name = "whole module" if f.parent.name == "docs" else f.parent.name.replace("-", " ")
            idle_rows.append({"title": f"Roadmap, {name}: {len(todo)}", "rows": todo, "chips": [[f.relative_to(root).as_posix(), ""]], "start": "roadmap"})

    done += [{"title": f["text"], "ts": f["ts"]} for f in read_shipped(root, now - DONE_S)]
    done.sort(key=lambda d: d["ts"], reverse=True)
    if log_today:
        machine.append({"title": f"Commits on main today: {len(log_today)}", "list": [f"{c['sha']} {c['subject'][:140]}" for c in log_today][:25]})

    passed = [w for w in walks if w["state"] == "passed"]
    strip = [
        [str(sum(1 for s in sessions if not s.get("wrapped") and now - (s.get("updated") or 0) <= QUIET_S)), "sessions moving"],
        [str(len(ahead)) if remote_sha else "?", "commits only on this PC"],
        [f"{len(passed)} of {len(walks)}", "browser tests passed today"],
        [release["last_tag"] or "?", "last release"],
    ]

    walk_rows = [[w["walk"], host_label(w["host"], nodes), "partial" if w["partial"] else "full", w["state"],
                  f"{w['pass']} / {w['fail']}" + (f" / {w['gap']} gap" if w.get("gap") else ""),
                  f"{w['secs']} s" if w["secs"] is not None else "",
                  dt.datetime.fromtimestamp(w["ended"]).strftime("%H:%M") if w["ended"] else ""] for w in walks]
    return {"asof": dt.datetime.fromtimestamp(now).strftime("%Y-%m-%d %H:%M:%S"), "repo": root.name, "root": str(root),
            "strip": strip, "waiting": waiting, "working": working, "done": done, "idle": idle_rows, "machine": machine, "walks": walk_rows,
            "coverage": read_coverage(root)}


def redact(board: dict) -> dict:
    """The board with every ledger row down to its id, and without what its buttons need: what may leave this machine."""
    bare = lambda item: {k: v for k, v in item.items() if k not in ("session", "state", "orders", "start")}
    cut = lambda item: {**bare(item), "rows": [[rid, "" if re.fullmatch(r"[TM]-\d+", rid) else text] for rid, text in item["rows"]]} if item.get("rows") else bare(item)
    return {k: [cut(i) for i in v] if k in ("waiting", "working", "idle") else v for k, v in board.items() if k != "root"}


def render(board: dict, local: bool = False) -> str:
    """The page with the board's data inside it: one file, nothing fetched but the fonts. Ledger titles stand in it only where `local`, the page this machine serves itself."""
    data = json.dumps(board if local else redact(board), ensure_ascii=False).replace("</", "<\\/")
    return TEMPLATE.read_text(encoding="utf-8").replace("/*BOARD*/null", data).replace("{{REPO}}", html.escape(board["repo"]))


def fingerprint(p: dict) -> tuple:
    root, common = p["root"], p["common"]
    def mt(path: Path) -> float:
        try:
            return path.stat().st_mtime
        except OSError:
            return 0.0
    ledger_dir = common / "acks-ledger"
    newest_edit = max((mt(f) for f in ledger_dir.glob("*.jsonl")), default=0.0) if ledger_dir.is_dir() else 0.0
    newest_session = max((mt(f) for f in p["sessions"].glob("*.json")), default=0.0) if p["sessions"].is_dir() else 0.0
    return (mt(common / "refs" / "heads"), mt(common / "refs" / "heads" / "main"), mt(common / "packed-refs"),
            mt(common / "HEAD"), mt(common / "acks-lease" / "landing.json"), mt(common / "acks-lease"),
            newest_edit, newest_session, mt(root / "aia-tmp" / "live" / "walk-results.json"),
            mt(bug_ledger_path(p)), max(map(mt, roadmap_files(root)), default=0.0), mt(root / "module.json"), mt(common / "refs" / "tags"),
            mt(root / "aia-tmp" / "live" / "running"), mt(coverage_path(root)),
            mt(common / "acks-seats" / "seats"), mt(common / "acks-seats" / "nodes"),
            tuple(sorted((f.name, session_state(p, f.name), *pending_orders(p, f.name)) for f in (p["state"] / "alive").glob("*"))))


# -------------------------------------------------------------------- daemon

class Holder:
    def __init__(self):
        self.page, self.json, self.lock = b"", b"{}", threading.Lock()
        self.token = secrets.token_urlsafe(24)


def serve(holder: Holder, port: int, order=None) -> http.server.ThreadingHTTPServer:
    """Serve the page, its data and, where `order` is given, its buttons. A request is answered only under this machine's own name, so no other site's page can read the board through the browser, and a button also needs the page's token."""
    class Handler(http.server.BaseHTTPRequestHandler):
        def here(self) -> bool:
            if self.headers.get("Host", "").rsplit(":", 1)[0] in ("127.0.0.1", "localhost"):
                return True
            self.send_error(403)
            return False

        def do_POST(self):  # noqa: N802 - the stdlib's name
            if not self.here():
                return
            origin = self.headers.get("Origin")
            size = int(self.headers.get("Content-Length") or 0)
            if order is None or self.path != "/order" or size > 1000 or (origin and origin != f"http://{self.headers.get('Host')}") \
                    or not secrets.compare_digest(self.headers.get("X-Board-Token", ""), holder.token):
                self.send_error(403)
                return
            try:
                asked = json.loads(self.rfile.read(size) or b"{}")
                body, status = json.dumps({"took": order(str(asked.get("verb")), str(asked.get("session")))}).encode(), 200
            except (ValueError, AttributeError, OSError) as err:
                body, status = json.dumps({"error": str(err)}).encode(), 400
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):  # noqa: N802 - the stdlib's name
            if not self.here():
                return
            with holder.lock:
                body, kind = (holder.json, "application/json") if self.path.startswith("/board.json") else (holder.page, "text/html; charset=utf-8")
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    except OSError:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def log(p: dict, text: str) -> None:
    try:
        if p["log"].exists() and p["log"].stat().st_size > 1_000_000:
            p["log"].unlink()
        with p["log"].open("a", encoding="utf-8") as fh:
            fh.write(f"{dt.datetime.now().isoformat(timespec='seconds')} {text}\n")
    except OSError:
        pass


def take_lock(p: dict) -> bool:
    """One daemon per repository: the lock file is made exclusively, and a lock whose holder is gone is taken over."""
    p["state"].mkdir(parents=True, exist_ok=True)
    for _ in range(2):
        try:
            fd = os.open(p["lock"], os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode())
            os.close(fd)
            return True
        except FileExistsError:
            try:
                holder = int(p["lock"].read_text().strip() or 0)
            except (OSError, ValueError):
                holder = 0
            if pid_alive(holder):
                return False
            try:
                p["lock"].unlink()
            except OSError:
                return False
    return False


def run(p: dict) -> None:
    if not take_lock(p):
        return
    try:
        p["stop"].unlink(missing_ok=True)
        prior = read_json(p["daemon"], {}) or {}
        port = int(os.environ.get("ACKS_BOARD_PORT") or prior.get("port") or 0)
        holder = Holder()
        server = serve(holder, port, lambda verb, session: give_order(p, verb, session))
        url = f"http://127.0.0.1:{server.server_address[1]}/"
        write_json(p["daemon"], {"pid": os.getpid(), "port": server.server_address[1], "url": url,
                                 "page": str(p["page"]), "started": time.time()})
        log(p, f"started at {url}")
        remote = Remote(p["root"])
        nodes = Nodes(test_nodes_path(p))
        last_fp, last_build, last_change = None, 0.0, time.time()
        while not p["stop"].exists():
            now = time.time()
            fp = fingerprint(p)
            if fp != last_fp:
                last_change = now
            if fp != last_fp or now - last_build >= REFRESH_S:
                try:
                    board = build(p, now, remote.get(now), nodes.get(now))
                    page = render(board)
                    with holder.lock:
                        holder.page, holder.json = render(board, local=True).replace("{{TOKEN}}", holder.token).encode("utf-8"), json.dumps(board, ensure_ascii=False).encode("utf-8")
                    p["page"].parent.mkdir(parents=True, exist_ok=True)
                    tmp = p["page"].with_name(".session-board.html.tmp")
                    tmp.write_text(page, encoding="utf-8")
                    os.replace(tmp, p["page"])
                except Exception as err:  # noqa: BLE001 - a bad source must not end the daemon
                    log(p, f"build failed: {err!r}")
                last_fp, last_build = fp, now
            if now - last_change > IDLE_EXIT_S:
                log(p, "idle; exiting")
                break
            time.sleep(POLL_S)
        server.shutdown()
    finally:
        try:
            p["lock"].unlink()
        except OSError:
            pass
        info = read_json(p["daemon"], {}) or {}
        if info.get("pid") == os.getpid():
            write_json(p["daemon"], {**info, "pid": None, "stopped": time.time()})


def stop(p: dict) -> str:
    info = daemon_alive(p)
    if not info:
        return "no daemon running"
    p["state"].mkdir(parents=True, exist_ok=True)
    p["stop"].write_text("stop")
    for _ in range(20):
        if not pid_alive(info["pid"]):
            return f"stopped {info['pid']}"
        time.sleep(0.5)
    kill(info["pid"])
    return f"terminated {info['pid']}"


def main(argv: list[str]) -> int:
    cmd = argv[1] if len(argv) > 1 else "status"
    p = locate()
    if cmd == "feed":
        feed(p, sys.stdin.read())
        return 0
    if cmd == "ensure":
        ensure(p)
        return 0
    if cmd == "run":
        run(p)
        return 0
    if cmd == "once":
        now = time.time()
        page = render(build(p, now, Remote(p["root"]).get(now), Nodes(test_nodes_path(p)).get(now)))
        p["page"].parent.mkdir(parents=True, exist_ok=True)
        p["page"].write_text(page, encoding="utf-8")
        print(p["page"])
        return 0
    if cmd == "stop":
        print(stop(p))
        return 0
    if cmd == "status":
        info = daemon_alive(p)
        print(json.dumps(info or {"running": False, "page": str(p["page"])}, indent=1))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
