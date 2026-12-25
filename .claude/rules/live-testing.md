---
paths:
  - "tools/e2e/**"
---
# Live testing (canonical — every other statement points here)

Read this before any live test, live check, or release gate. What a release
owes live is the table in `docs/TOOLCHAIN.md` §4, and `/acks-release` walks it.
**A live check is a Playwright spec.** The owner: "everything should move over
to playwright that can". A surface's spec (`tools/e2e`) is written with the fix
or slice that touches it and runs in place of a hand walk; a check that is not
kept is a scratch spec run with `E2E_DRAFT`, and only on the owner's ask
(`.claude/hooks/walk-guard.mjs`). The browser pane is for what a
spec cannot reach. A passed run is repeated only where the owner asks.

## Why this is a gate

`validate` and `npm test` run against **mocked** Foundry globals: they verify
the author's assumptions, not Foundry's behaviour. Every module-breaking bug in
this family's history got through a green offline suite and was caught only by
a live install — one release shipped four versions in which the whole module
was dead at `init` while ~180 checks reported green, because nothing offline
ever *called* the entry point. Offline checks gate correctness of logic; only a
live run gates that the module loads and does anything at all.

## Environment

The machine's test server is defined in `TEST_ENVIRONMENT.md` on the rules
shelf (`node tools/local-paths.mjs` prints where that is) — server URL, world, users, the API
calls that drive it, and this machine's capture/driver gotchas. That file is
LOCAL-ONLY and machine-specific by design: every developer writes their own,
and **no port, world id, user name, or password ever goes into a repo, a
skill, or a memory.** Read it before live-testing; if it is absent, this
machine has no test server — skip live verification and say so in the report
rather than inventing one. A release is the exception: no machine without a
test server tags one (TOOLCHAIN §4a).

One of these that reached pushed history is corrected in the current file and
left in history, unless it is the server's external address: "If it is, it
needs purged."

## Procedure

1. Confirm the dev install is a junction to the working tree, so what you test
   is what you ship — not a stale copy.
2. **Shut down any running world before rebuilding packs.** A running world
   holds LevelDB locks on module `packs/`, so `npm run build:packs` fails on
   the LOG files. Order: shut down → build packs → launch world → test.
   (The locks no longer dirty the repo — compiled packs are gitignored — but
   the build still needs them released.)
3. Launch the world, enable the module, and verify at minimum:
   - it reaches `ready` with **no console errors** — check `init`, `setup`,
     and `ready` specifically; a throw in one leaves the rest silently dead.
     A clean console is a statement about a recorder: one attached after
     `ready` saw none of the three;
   - every registered setting appears in the settings UI AND gates something
     (an inert toggle is a bug, not a placeholder);
   - every shipped macro runs without throwing;
   - each declared compendium opens and its documents load;
   - **the feature you changed, exercised end-to-end through the UI** — not
     its unit test. Sheet/DOM integrations, drag-and-drop, and Active Effect
     writes are the surfaces mocks cannot reach; verify the write actually
     landed on the target field, not merely that the code ran.
4. **Build whatever fixtures the check needs — that is part of the check.**
   The test world holds the actors, items, or documents a feature touches
   only once some check has built them. "No data existed to exercise it" is
   not a limitation to report; it is test data you were expected to build.

   **A fixture, once built, stays.** The next check of the same surface
   reuses it instead of building it again; a sweep at the end of every walk
   spends the next walk on setup that is already proven. A fixture is found
   again by its **marker**, `flags.world.fixture` set to the
   `<feature>/<name>` the check that built it gave it, and never by its
   document name, which two sessions spell alike as a matter of course. The
   specs' `ledger.fixture(marker, kind, data)` is the
   lookup: it returns the one document carrying the marker, or builds one
   from `data` carrying it and tracks that, and it throws on two, since a
   twin is two runs that both missed and both built. A document with no
   marker is work nobody recorded: read it, never drive it.

   **A step that needs a known shape asserts it at its start.** A kept
   fixture carries whatever the last walk left, and nothing restores it at
   the end. A rollback is a second write with all the failure modes of the
   first: it can report success and not apply (an ownership rollback did
   exactly that), it cannot restore state nobody snapshotted, and an
   exception mid-test strands it half-done. Where a fixture cannot be brought
   to the shape a step needs, rebuilding it is setup, below.

   **A fixture you drive is yours alone while you drive it.** One that a walk
   only reads or renders serves every session at once. One a walk moves,
   fights, bills or edits has two writers the moment a peer walks the same
   surface. Before driving one, find out who is seated (Concurrency, below);
   where a peer is on the same surface, build your own: set
   `FIXTURE_OWN=<tag>`, and every marker the run looks up or builds becomes
   `<feature>/<name>@<tag>`, which never meets the plain marker or a peer's.

   **Delete a fixture only where setup is the subject.** A check of how a
   document comes to exist or stops existing needs it absent: a create path
   or create hook, an import's first run (a standing import blocks the fresh
   create), the DELETE path (Driving techniques, below). That check deletes
   the fixture first, under the seated-peer rule above, with `ledger.retire(marker, kind)`, which tracks the
   lookup's one document and sweeps it alone. It then runs the setup under
   test, and what the setup produced is the fixture from then on:
   `ledger.mark(uuid, marker)` puts the marker on it.

   **Delete freely, never without need.** The owner: "delete freely, but
   don't delete without need". A test world is a test world: a check that
   needs documents gone deletes them, by whatever key finds them, and asks
   nobody. A world emptied for a clean-world run is such a need ("Clean
   world tests are important too"). What a delete needs is a reason the
   check has; a kept fixture with no such reason stays, as above. The
   report names what was deleted. The fixture ledger (`tools/e2e/ledger.mjs`)
   is the convenient record of what a run built: `ledger.create(kind, data)`
   and `ledger.track(uuidOrId, kind)` record uuids, and
   `ledger.sweepTracked()` deletes that list and returns what it removed,
   what it could not find and what refused. A clean-up at the end of a run deletes
   only what that run made, which is that list: a sweep by name, folder, type
   or time window takes other sessions' fixtures with it.

   Seats are provisioned: the world carries one user of every permission
   level, so verify player-facing behaviour by **joining as that player**.
   Rendering a template with `isGM: false` proves the template branches; it
   does not prove the API under it refuses a real player.

5. Leave the world running or shut it down as you like — compiled packs are
   gitignored, so a running world can no longer dirty the repo.
6. **Report what you exercised, and name what you did not.** "Live-verified"
   with no list is not a result. If a surface could not be reached, say which
   and why — a gap you could have closed by creating fixtures is not a gap;
   close it. Quote the ledger, with each fixture's marker, as the record of
   what the run built and kept, and a setup check's sweep result — removed,
   could not find, refused — as the record of what it deleted. A release's
   smoke is recorded in the result file and judged by the
   preflight's `live-walks` check (TOOLCHAIN §4a).

   **A claim is as wide as the check behind it.** Sort the report three ways:
   exercised live, checked offline only, not checked. A count is quoted from
   the output that produced it, never from recall. "No console errors" names
   what recorded them and when it was attached. Name what the change made
   stale and did not refresh: a screenshot, a guide step, a generated
   reference.

## Driving techniques (scripted checks)

- **Probe a dialog's computation without rendering it**: construct the app
  and `await app._prepareContext({})` in page context — it returns exactly
  what the template would render, reachable where private fields and
  screenshots are not (a backgrounded browser pane cannot composite frames).
  Still finish with one real UI interaction; the context object does not
  prove the form handler and the roll path agree with it.
- **Pass `{animate: false}` to token updates you read back.**
  `tokenDoc.update({rotation: 180})` animates, and an immediate read returns
  a mid-tween angle — only scripted sequences ever hit this, and it presents
  as a heading/position bug in the feature under test.
- **Exercise the DELETE path, not only repeat-use.** A cache keyed by
  identity needs an invalidation story for deletion; the family shipped a
  claim-cache that answered for deleted documents because the live check only
  repeated the import. Delete the artifact and run the path again.
- **The live gate only counts if the REAL trigger fires.** Browser-lifecycle
  behaviour needs real `File`/OPFS handles (not `fetch()`-built stand-ins),
  a real `location.reload()` (not automation navigation), and a foreground
  timed wait with the measured elapsed seconds logged — a synthetic trigger
  proves the handler, not the lifecycle.

## Sub-types need a world relaunch

`module.json` `documentTypes` is read by the SERVER at world launch, not on
F5. After adding a sub-type, a browser reload picks up the JS (data model
registers, sheet works) while `Actor.create`/`Item.create` with the new type
**silently returns falsy** — "not a valid type" on the console, nothing
persisted. Check `game.documentTypes.<Doc>.includes(type)` to tell the two
states apart; fix by shutting down and relaunching the world. The silent
falsy return also means a wrong-type create path produces **no documents at
all** — there is never a malformed population to migrate from that path.

## Test nodes

A machine's `TEST_ENVIRONMENT.md` may define test servers beside the main
one. Each node is its own Foundry server with its own world. That file names
every node's origin and state, the tool that drives the nodes, and how each
gets the module; this section is what holds wherever nodes exist. No node's
address, port or login enters a repo, the main server's included.

- **A node is a lane of its own.** Its world carries the plain seat names,
  its own active GM and its own fixtures. A walk there takes the node's
  origin in place of the main server's and needs no `own` tag. A shutdown or
  relaunch drops that node's clients and no other server's. Two sessions on
  one node are peers again, and Concurrency, below, holds between them.
- **A server the machine file reserves is the owner's.** No session joins
  it, drives it, shuts it down or relaunches it unless the owner directs
  that piece of work there. Where the main server is reserved, a session's
  live work is done on a node.
- **Take the node nobody is on.** Read who is seated on it first, as on the
  main server, and name the node in the report: a walk's result is a
  statement about one server.
- **A node serves the working tree through a link, and where it holds a
  copy, the copy is compared before it is trusted.** A junction is a link,
  and so is a mount of the tree on another machine: the node serves each
  file as it is saved, a peer's in-flight edits included, and step 1's check
  is that the link is in place and readable. A linked node serves no module
  while the machine holding the tree is out of reach. A copy is checked with
  the machine tool's comparison of the node's files with the tree, with a
  push where they differ; a walk on a copy that has drifted verifies code
  nobody is about to ship.
- **`module.json` and the packs reach a node at its next launch.** A node
  compiles its own packs from the tree's `packs/_source`, so installing a
  pack change there is the machine tool's job and restarts that node. No
  node's locks hold up `npm run build:packs`, and the main world's hold up
  no node.
- **A node's world starts empty.** Its fixtures are built by the first walk
  that needs them and kept under their markers (step 4); an imported corpus
  is per node. A check whose subject is setup, such as an import's first
  run, belongs on a node whose world does not hold the result yet. A node's
  clean world, emptied and seeded by the machine tool, runs core's own specs
  (`npm run e2e:core`) and the module's specs not tagged `@corpus`
  (`docs/DECISIONS.md`, 2026-12-02, "Core's own specs run beside ours").
- **A node is kept like the main server.** Its Foundry build and its `acks`
  system match the main server's before a result from it is compared with
  one from there. Its licence and its passwords are the owner's. The staged
  books on it are LOCAL-ONLY on the footing of the machine's own.
- **This moves no gate.** A release's smoke walk is still TOOLCHAIN §4a's,
  on the release's own runtime tree.

## Concurrency

Parallel sessions share this working tree, this test world, and these
settings. Expect another session's fixtures and failures in the world log.
A delete follows step 4's rule; the only files a session acts on are its own,
and committing beside a peer is `shared-tree.md`. **A shutdown or a relaunch drops every client, a peer's
included.** Find out who is seated before either, and where a seat is not
yours, ask its owner. Two more rules that
exist because they were broken: **never modify an in-force canonical doc
outside an explicitly authorized phase** (a proposal doc opens with a
NOT-IN-EFFECT banner until adopted), and **shared ledgers are re-read
immediately before every write, with rows matched by title, never by id** —
ids are the thing two sessions mint in collision.

**A create-hook ledger records the WORLD's creations, not a run's.**
`Hooks.on("createItem", …)` fires for every session on the server. It proves
a run created nothing; it is not a list of what the run made. Where a feature
reports counts rather than ids, `ledger.track` the ids read back from the
action's own result, read the moment it resolves: a presence claim is per
CLIENT, so two sessions handed the same not-yet-imported id both miss and both
build.
