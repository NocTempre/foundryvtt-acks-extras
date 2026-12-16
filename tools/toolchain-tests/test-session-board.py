"""Checks `tools/session-board/board.py` on what it exists to guarantee:

- the feed folds every plan-tool call into a session's task list, including a
  call that carries no list (an advance, a done/start, a wrap-up) and one that
  arrives before any list was seen;
- a malformed or foreign hook payload is ignored and never raises;
- the intake ledger reaches the written page as ids, statuses and counts only,
  its titles standing in the page this machine serves itself, and a claim from
  an earlier day is listed as not started, not as work;
- the walk table keeps today's walks, newest first;
- the test-node list is read from a local file (names invented here), a host
  is labelled as a node, the local server or another server, a marker whose pid
  is dead is ignored, and the node card, a session's `on`/`last walk on` chip
  and the walk table's node column come out right with a stubbed status fetch;
- one daemon holds the lock, and a lock whose holder is gone is taken over;
- `pid_alive` tells a live process from a gone one without signalling it.

Usage:  python tools/toolchain-tests/test-session-board.py [<board.py>]
        (defaults to the copy in this repository; pass a modified copy to
        confirm a case fails when the behaviour it guards is broken)
"""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
TARGET = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "session-board" / "board.py"
spec = importlib.util.spec_from_file_location("board", TARGET)
board = importlib.util.module_from_spec(spec)
spec.loader.exec_module(board)

PLAN = "mcp__ccd_turn__update_plan"


def ev(tool, inp, response=None, sid="s-1"):
    return {"session_id": sid, "cwd": "C:/repo", "tool_name": tool, "tool_input": inp, "tool_response": response}


def statuses(st):
    return [i["status"] for i in st["items"]]


class Feed(unittest.TestCase):
    def test_list_then_advance_done_start(self):
        st = board.apply_feed(None, ev(PLAN, {"items": [{"content": "a", "status": "in_progress"}, {"content": "b", "status": "pending"}, {"content": "c", "status": "pending"}], "scope": "first_task"}))
        self.assertEqual(statuses(st), ["in_progress", "pending", "pending"])
        st = board.apply_feed(st, ev(PLAN, {"advance": True}, [{"type": "text", "text": "Plan updated: step 2 of 3 is in progress."}]))
        self.assertEqual(statuses(st), ["completed", "in_progress", "pending"])
        self.assertEqual(st["step"], [2, 3])
        st = board.apply_feed(st, ev(PLAN, {"done": [2], "start": 3}))
        self.assertEqual(statuses(st), ["completed", "completed", "in_progress"])

    def test_advance_before_any_list_keeps_the_reported_step(self):
        st = board.apply_feed(None, ev(PLAN, {"advance": True}, [{"type": "text", "text": "Plan updated: step 3 of 7 is in progress."}]))
        self.assertEqual(st["items"], [])
        self.assertEqual(st["step"], [3, 7])

    def test_wrap_up_completes_and_a_new_list_reopens(self):
        st = board.apply_feed(None, ev(PLAN, {"items": [{"content": "a", "status": "in_progress"}]}))
        st = board.apply_feed(st, ev("mcp__ccd_turn__wrap_up", {"recap": "Done.", "ask": "Ship it?"}))
        self.assertTrue(st["wrapped"])
        self.assertEqual(statuses(st), ["completed"])
        self.assertEqual(st["ask"], "Ship it?")
        st = board.apply_feed(st, ev(PLAN, {"items": [{"content": "z", "status": "in_progress"}]}))
        self.assertNotIn("wrapped", st)

    def test_cli_task_tools(self):
        st = board.apply_feed(None, ev("TodoWrite", {"todos": [{"content": "x", "status": "pending", "activeForm": "X"}]}))
        self.assertEqual(statuses(st), ["pending"])
        st = board.apply_feed(st, ev("TaskCreate", {"subject": "y"}, "Task #4 created"))
        self.assertEqual(st["items"][-1], {"content": "y", "status": "pending", "id": "4"})
        st = board.apply_feed(st, ev("TaskUpdate", {"taskId": "4", "status": "completed"}))
        self.assertEqual(st["items"][-1]["status"], "completed")

    def test_feed_ignores_foreign_and_broken_payloads(self):
        with tempfile.TemporaryDirectory() as d:
            p = {"sessions": Path(d) / "sessions"}
            calls = []
            saved = board.ensure
            board.ensure = lambda p: calls.append(1)
            try:
                board.feed(p, "not json")
                board.feed(p, json.dumps(ev("Bash", {"command": "ls"})))
                self.assertFalse(p["sessions"].exists())
                board.feed(p, json.dumps(ev(PLAN, {"items": [{"content": "a", "status": "in_progress"}]}, sid="../x y")))
                files = list(p["sessions"].glob("*.json"))
                self.assertEqual([f.name for f in files], ["xy.json"])
                self.assertEqual(calls, [1])
            finally:
                board.ensure = saved


LEDGER = """id,opened,source,repo,title,status,fixed_in,dup_of,claim,notes
T-0001,2026-11-20,paste,extras,SECRET TITLE ONE,new,,,,"[2026-11-20] SECRET NOTE, with a comma"
T-0002,{today},walk,extras,SECRET TITLE TWO,fixed-unreleased,,,,"[{today} batch] fixed abc1234"
T-0003,2026-11-25,paste,extras,SECRET TITLE THREE,claimed,,,2026-11-25 old-batch,"[2026-11-25] claimed"
T-0004,{today},paste,extras,SECRET TITLE FOUR,claimed,,,{today} new-batch,"[{today}] claimed"
"""


def git(cwd, *args):
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, stdin=subprocess.DEVNULL)


class Build(unittest.TestCase):
    def test_ledger_reaches_the_page_as_ids_only(self):
        today = time.strftime("%Y-%m-%d")
        with tempfile.TemporaryDirectory() as d:
            root = Path(d) / "repo"
            root.mkdir()
            git(root, "init", "-q", "-b", "main")
            git(root, "config", "user.email", "t@example.invalid")
            git(root, "config", "user.name", "t")
            (root / "module.json").write_text(json.dumps({"version": "1.0.0"}))
            git(root, "add", "module.json")
            git(root, "commit", "-q", "-m", "first")
            ledger = Path(d) / "ledger.csv"
            ledger.write_text(LEDGER.format(today=today), encoding="utf-8")
            os.environ["ACKS_BUG_LEDGER"] = str(ledger)
            try:
                p = board.locate(root)
                b = board.build(p, time.time(), None)
                page = board.render(b)
                served = board.render(b, local=True)
            finally:
                del os.environ["ACKS_BUG_LEDGER"]
            self.assertNotIn("SECRET", page)
            self.assertIn("T-0001", page)
            self.assertIn("SECRET TITLE ONE", served)
            self.assertNotIn("SECRET NOTE", served)
            titles = [i["title"] for i in b["working"]]
            self.assertIn(f"Bug reports being worked: {today} new-batch", titles)
            self.assertNotIn("Bug reports being worked: 2026-11-25 old-batch", titles)
            self.assertIn("Claimed on an earlier day and not fixed: 2026-11-25 old-batch", [i["title"] for i in b["idle"]])
            self.assertIn(["?", "commits only on this PC"], b["strip"])
            self.assertIn("A release is half done: v1.0.0 has no tag", [i["title"] for i in b["waiting"]])

    def test_render_escapes_a_closing_script_tag(self):
        page = board.render({"repo": "r", "asof": "x", "strip": [], "working": [{"title": "</script><b>"}], "done": [], "waiting": [], "idle": [], "machine": [], "walks": []})
        self.assertNotIn("</script><b>", page)


class Walks(unittest.TestCase):
    def test_today_only_newest_first(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "walk-results.json"
            now = time.time()
            iso = lambda t: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))
            f.write_text(json.dumps({"schema": 1, "walks": {
                "old": {"state": "passed", "tally": {"pass": 1, "fail": 0}, "startedAt": iso(now - 90000), "endedAt": iso(now - 89000)},
                "a": {"state": "failed", "tally": {"pass": 3, "fail": 1}, "startedAt": iso(now - 600), "endedAt": iso(now - 500), "partial": "restricted"},
                "b": {"state": "passed", "tally": {"pass": 5, "fail": 0}, "startedAt": iso(now - 300), "endedAt": iso(now - 200)},
            }}))
            rows = board.read_walks(f, now - 3600)
            self.assertEqual([r["walk"] for r in rows], ["b", "a"])
            self.assertEqual(rows[1]["secs"], 100)


def make_repo(d):
    root = Path(d) / "repo"
    root.mkdir()
    git(root, "init", "-q", "-b", "main")
    git(root, "config", "user.email", "t@example.invalid")
    git(root, "config", "user.name", "t")
    (root / "module.json").write_text(json.dumps({"version": "1.0.0"}))
    git(root, "add", "module.json")
    git(root, "commit", "-q", "-m", "first")
    return root


def write_marker(root, pid, **kw):
    d = root / "aia-tmp" / "live" / "running"
    d.mkdir(parents=True, exist_ok=True)
    m = {"walk": "w1", "session": "sess-aaaa-1111", "host": "node-a:30999", "ports": {"gm": 1, "player": 2},
         "startedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 120)), "pid": pid}
    m.update(kw)
    (d / f"{pid}.json").write_text(json.dumps(m))
    return d / f"{pid}.json"


def iso_at(t: float) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def write_seat(common: Path, pid: int, port: int = 9411, host: str = "node-a:30999", user: str = "Seat One",
               session: str = "sess-aaaa-1111", started: float | None = None) -> Path:
    """A capture-driver seat marker, as `markSeat` writes it."""
    d = common / "acks-seats" / "seats"
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"{pid}-{port}.json"
    f.write_text(json.dumps({"host": host, "user": user, "session": session, "port": port, "pid": pid,
                             "startedAt": iso_at(started or time.time() - 60)}))
    return f


def write_use(common: Path, host: str, session: str, at: float, user: str = "Seat One") -> Path:
    """A capture-driver node record, as `markSeat` writes it."""
    d = common / "acks-seats" / "nodes"
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"{host.replace(':', '_')}__{session}.json"
    f.write_text(json.dumps({"host": host, "session": session, "user": user, "at": iso_at(at)}))
    return f


NODES = [{"name": "node-a", "origin": "http://node-a:30999"}, {"name": "node-b", "origin": "http://node-b:30999"}]
STATUS_A = {"active": True, "version": "14.999", "world": "w-test", "system": "acks", "users": 2}


class TestNodes(unittest.TestCase):
    def test_node_list_is_read_from_the_env_file_and_other_keys_are_ignored(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "instances.json"
            f.write_text(json.dumps({"remote": {"hosts": ["node-a", "node-b", "node-a"], "port": 30999, "user": "u", "key": "k"}, "local": {"port": 1}}))
            os.environ["ACKS_TEST_NODES"] = str(f)
            try:
                path = board.test_nodes_path({"root": Path(d) / "repo"})
            finally:
                del os.environ["ACKS_TEST_NODES"]
            self.assertEqual(path, f)
            self.assertEqual(board.read_test_nodes(path), NODES)
            self.assertEqual(board.read_test_nodes(Path(d) / "absent.json"), [])
            f.write_text("{not json")
            self.assertEqual(board.read_test_nodes(f), [])
            f.write_text(json.dumps({"remote": {"hosts": "node-a"}}))
            self.assertEqual(board.read_test_nodes(f), [])

    def test_default_path_is_the_rules_shelf_beside_the_repo(self):
        saved = os.environ.pop("ACKS_TEST_NODES", None)
        try:
            self.assertEqual(board.test_nodes_path({"root": Path("/x/repo")}), Path("/x") / "acks-rules" / "test-servers" / "instances.json")
        finally:
            if saved is not None:
                os.environ["ACKS_TEST_NODES"] = saved

    def test_host_label(self):
        label = lambda h: board.host_label(h, NODES)
        self.assertEqual(label("node-b:30999"), "node-b")
        self.assertEqual(label("node-a"), "node-a")
        for h in ("localhost:8080", "127.0.0.1", "127.0.0.1:1234", "foundry.localhost:9", "[::1]:5"):
            self.assertEqual(label(h), "local server", h)
        self.assertEqual(label("elsewhere.example:80"), "other server")
        self.assertEqual(label(None), "")

    def test_cache_asks_each_node_once_per_refresh_and_an_error_is_down(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "instances.json"
            f.write_text(json.dumps({"remote": {"hosts": ["node-a", "node-b"], "port": 30999}}))
            calls = []

            def fetch(origin):
                calls.append(origin)
                if "node-b" in origin:
                    raise OSError("refused")
                return STATUS_A

            nodes = board.Nodes(f, fetch)
            t = 1000.0
            got = nodes.get(t)
            self.assertEqual([n["status"] for n in got], [STATUS_A, None])
            nodes.get(t + board.REFRESH_S - 1)
            self.assertEqual(len(calls), 2)
            nodes.get(t + board.REFRESH_S)
            self.assertEqual(len(calls), 4)


class Running(unittest.TestCase):
    def test_a_dead_pid_marker_is_ignored_and_left_in_place(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            live = write_marker(root, os.getpid())
            dead = write_marker(root, 999999)
            (live.parent / "junk.json").write_text("{nope")
            got = board.read_running(root)
            self.assertEqual([m["pid"] for m in got], [os.getpid()])
            self.assertEqual(got[0]["walk"], "w1")
            self.assertTrue(dead.exists())
            self.assertEqual(board.read_running(root / "nowhere"), [])


class NodeBoard(unittest.TestCase):
    def build(self, nodes, markers=(), walk_entries=None, session=None, seats=(), uses=()):
        with tempfile.TemporaryDirectory() as d:
            root = make_repo(d)
            for pid, kw in markers:
                write_marker(root, pid, **kw)
            if walk_entries:
                (root / "aia-tmp" / "live").mkdir(parents=True, exist_ok=True)
                (root / "aia-tmp" / "live" / "walk-results.json").write_text(json.dumps({"schema": 1, "walks": walk_entries}))
            p = board.locate(root)
            for seat in seats:
                write_seat(p["common"], **seat)
            for use in uses:
                write_use(p["common"], **use)
            if session:
                p["sessions"].mkdir(parents=True, exist_ok=True)
                (p["sessions"] / "sess-aaaa-1111.json").write_text(json.dumps({"session": "sess-aaaa-1111", "cwd": "C:/x", "updated": time.time(),
                                                                               "items": [{"content": "task", "status": "in_progress"}]}))
            saved = os.environ.pop("ACKS_BUG_LEDGER", None)
            os.environ["ACKS_BUG_LEDGER"] = str(Path(d) / "none.csv")
            try:
                return board.build(p, time.time(), None, nodes)
            finally:
                del os.environ["ACKS_BUG_LEDGER"]
                if saved is not None:
                    os.environ["ACKS_BUG_LEDGER"] = saved

    def card(self, b):
        return next((i for i in b["machine"] if i["title"] == "Test nodes"), None)

    def test_no_node_list_means_no_card(self):
        self.assertIsNone(self.card(self.build(None)))

    def test_card_shows_up_and_down_nodes_and_the_walk_on_one(self):
        nodes = [{**NODES[0], "status": STATUS_A}, {**NODES[1], "status": None}]
        b = self.build(nodes, markers=[(os.getpid(), {})])
        lines = self.card(b)["list"]
        self.assertIn("node-b: down", lines)
        a = next(l for l in lines if l.startswith("node-a: up"))
        for part in ("Foundry 14.999", "world w-test", "2 user(s) joined", "walk w1", "session sess-aaa"):
            self.assertIn(part, a)
        self.assertEqual(len(lines), 2)
        chips = [c[0] for c in self.card(b)["chips"]]
        self.assertIn("1 up", chips)
        self.assertIn("1 down", chips)
        self.assertNotIn("local server in use", chips)

    def test_a_walk_on_the_local_server_is_flagged(self):
        nodes = [{**NODES[0], "status": STATUS_A}]
        b = self.build(nodes, markers=[(os.getpid(), {"host": "localhost:8123"})])
        card = self.card(b)
        self.assertTrue(any("local server" in l and "reserved" in l for l in card["list"]))
        self.assertIn(["local server in use", "warn"], card["chips"])

    def test_session_chip_on_a_live_marker_else_last_walk(self):
        nodes = [{**NODES[0], "status": STATUS_A}, {**NODES[1], "status": STATUS_A}]
        b = self.build(nodes, markers=[(os.getpid(), {"host": "node-b:30999"})], session=True)
        chips = next(i for i in b["working"] if i["title"] == "task")["chips"]
        self.assertIn(["on node-b", "ok"], chips)
        now = time.time()
        iso = lambda t: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))
        entry = {"state": "passed", "tally": {"pass": 1, "fail": 0}, "startedAt": iso(now - 300), "endedAt": iso(now - 200),
                 "host": "node-a:30999", "session": "sess-aaaa-1111"}
        b = self.build(nodes, walk_entries={"w9": entry}, session=True)
        chips = [c[0] for c in next(i for i in b["working"] if i["title"] == "task")["chips"]]
        self.assertIn("last walk on node-a", chips)
        self.assertFalse(any(c.startswith("on ") for c in chips))
        self.assertEqual(b["walks"][0][:2], ["w9", "node-a"])

    def test_a_seat_joined_now_names_its_session_and_users_on_its_node(self):
        nodes = [{**NODES[0], "status": STATUS_A}, {**NODES[1], "status": STATUS_A}]
        b = self.build(nodes, session=True, seats=[{"pid": os.getpid(), "port": 9411, "user": "Seat One"},
                                                   {"pid": os.getpid(), "port": 9412, "user": "Seat Two"}])
        card = self.card(b)
        a = next(l for l in card["list"] if l.startswith("node-a"))
        self.assertIn("joined now by session sess-aaa (task): Seat One, Seat Two", a)
        self.assertFalse(any(c[1] == "warn" for c in card["chips"]))
        chips = next(i for i in b["working"] if i["title"] == "task")["chips"]
        self.assertIn(["on node-a", "ok"], chips)

    def test_two_sessions_on_one_node_and_one_user_joined_twice_are_flagged(self):
        nodes = [{**NODES[0], "status": STATUS_A}]
        b = self.build(nodes, seats=[{"pid": os.getpid(), "port": 9411, "session": "sess-aaaa-1111"},
                                     {"pid": os.getppid(), "port": 9421, "session": "sess-bbbb-2222"}])
        card = self.card(b)
        a = card["list"][0]
        self.assertIn("joined now by session sess-aaa: Seat One", a)
        self.assertIn("joined now by session sess-bbb: Seat One", a)
        self.assertIn(["node-a: 2 sessions at once", "warn"], card["chips"])
        self.assertIn(["node-a: Seat One joined twice", "warn"], card["chips"])

    def test_a_dead_seat_is_not_shown_and_the_newest_use_names_the_node_holder(self):
        nodes = [{**NODES[0], "status": STATUS_A}, {**NODES[1], "status": STATUS_A}]
        now = time.time()
        b = self.build(nodes, seats=[{"pid": 999999, "port": 9411}],
                       uses=[{"host": "node-a:30999", "session": "sess-aaaa-1111", "at": now - 1200},
                             {"host": "node-a:30999", "session": "sess-bbbb-2222", "at": now - 300},
                             {"host": "node-b:30999", "session": "sess-cccc-3333", "at": now - board.USE_S - 60}])
        lines = self.card(b)["list"]
        a = next(l for l in lines if l.startswith("node-a"))
        self.assertIn("last joined by session sess-bbb, 5m ago", a)
        self.assertNotIn("joined now", a)
        bline = next(l for l in lines if l.startswith("node-b"))
        self.assertIn("no session joined it in the last 3h", bline)

    def test_node_use_merges_driver_records_and_walks_newest_first(self):
        with tempfile.TemporaryDirectory() as d:
            common = Path(d)
            now = time.time()
            write_use(common, "Node-A:30999", "sess-aaaa-1111", now - 900)
            write_use(common, "node-b:30999", "sess-bbbb-2222", now - 99999)
            (common / "acks-seats" / "nodes" / "junk.json").write_text("{nope")
            walks = [{"host": "node-a:30999", "session": "sess-aaaa-1111", "ended": now - 100},
                     {"host": "node-b:30999", "session": "sess-dddd-4444", "ended": now - 50}, {"host": None, "ended": now}]
            got = board.read_node_use(common, walks, now - 3600)
            self.assertEqual([(u["host"], u["session"]) for u in got], [("node-b", "sess-dddd-4444"), ("node-a", "sess-aaaa-1111")])
            self.assertEqual(round(got[1]["at"]), round(now - 100))
            self.assertEqual(board.read_node_use(common / "nowhere", [], 0), [])

    def test_a_seat_on_the_local_server_is_flagged(self):
        nodes = [{**NODES[0], "status": STATUS_A}]
        b = self.build(nodes, seats=[{"pid": os.getpid(), "host": "127.0.0.1:30000"}])
        card = self.card(b)
        self.assertTrue(any(l.startswith("A seat is joined on the local server") for l in card["list"]))
        self.assertIn(["local server in use", "warn"], card["chips"])

    def test_walk_table_node_column_is_blank_without_a_host(self):
        now = time.time()
        iso = lambda t: time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))
        entry = {"state": "passed", "tally": {"pass": 1, "fail": 0}, "startedAt": iso(now - 300), "endedAt": iso(now - 200)}
        b = self.build(None, walk_entries={"w8": entry})
        self.assertEqual(b["walks"][0][:3], ["w8", "", "full"])


class Daemon(unittest.TestCase):
    def test_lock_is_single_and_a_dead_holder_is_taken_over(self):
        with tempfile.TemporaryDirectory() as d:
            p = {"state": Path(d), "lock": Path(d) / "daemon.lock"}
            p["lock"].write_text(str(os.getpid()))
            self.assertFalse(board.take_lock(p))
            p["lock"].write_text("999999")
            self.assertTrue(board.take_lock(p))
            self.assertEqual(p["lock"].read_text(), str(os.getpid()))

    def test_pid_alive(self):
        self.assertTrue(board.pid_alive(os.getpid()))
        self.assertFalse(board.pid_alive(999999))
        self.assertFalse(board.pid_alive(0))


if __name__ == "__main__":
    unittest.main(argv=[sys.argv[0]], verbosity=1)
