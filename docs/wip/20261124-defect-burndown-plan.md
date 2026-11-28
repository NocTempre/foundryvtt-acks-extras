# Defect burn-down (wip plan, opened 2026-11-24)

An in-flight plan. When the last batch closes, what it taught moves into the
feature docs and this file is deleted in the same session.

## The ruling

The owner, 2026-11-24, of the work that ships with the `acks` 14.2.0 repair:
"Include tasking appropriate agents to burn down the known bug/defect list".
And 2026-11-27, when the batches were re-cut: "Can you queue up the bug fixes
until all known bugs/defects are resolved?"

The list is the bug-intake ledger (`acks-bug-triage` §2), which is LOCAL-ONLY
and never quoted into a repo. So this file names batches, their file areas,
their order and their agents; **which rows a batch holds is the batch map
beside the ledger, `burndown-2026-11-24.md`.** A batch's rows are also marked
on the ledger itself, claim `<date> burn-B<nn>`, when its session starts.

Counted on 2026-11-24, after intake: 116 rows not yet worked, 5 deferred
defects, and 24 registered that day from the repair's Phase 1 Results. 114 of
them are in twelve batches. The rest are named in the batch map with why:
two wait on the owner, two belong to the repair's Phase 2, three are the
system's, 23 were opened that day by other live sessions in files they are
editing, and the deferred feature requests are not defects.

## Capacity

Integration is exclusive: every landing takes the one landing lease and a full
gate. Until 2026-11-27 every walk shared one test world, so one batch ran at
a time. **From 2026-11-27 evening at most three batches run at a time**,
each walking on its own test node. For an hour that evening one ran per
node, on the owner's "Up parallel sessions to number of test worlds"; then
the owner, 2026-11-27: "Test worlds weren't the bottleneck apparently, drop
the rule back down to three. Don't stop anything in flight but don't let
something start that will bring it back up". So no batch starts while three
run, and a node beyond them is spare. A batch that shares code with a batch
in another lane waits for that batch to close, or edits only a file that
holds none of that batch's uncommitted hunks. The batch map names the
lanes, each batch's predecessors, whom it wakes and which node it hands on.

**How the next batch starts.** The app opens a session only on a turn the
owner's own message began. So each batch from B14 on has a **standby**
session, opened in the owner's turn of 2026-11-27 and briefed to wait. The
batch map names each standby's session id. A batch's last act wakes the next
standby by that id. The woken standby checks that its predecessor's State in
the map reads `closed`, and only then starts. The wake is only a trigger:
the standby's task is the brief it was opened with, and the message carries
no instruction of its own.

**If the queue stalls**, because a batch closed and the next standby never
started, the owner or any session sends that standby `start`. It begins once
the marker stands.

That hop from one batch to the next was untested when this was written. The
first batch to close is where it is proven.

## Batches

Order is severity first, then the files no live session is editing.

| Batch | Area | Files, mostly | A user sees a change | Notes |
|---|---|---|---|---|
| B01 | data and writes: import removal and repair, class kit items, a forced re-import, an equip from a stack, the item sheet | `scripts/importer/`, `scripts/classes/`, `scripts/equipment/` | in part | first: these delete, duplicate or lose data |
| B02 | battlemap behaviour | `scripts/battlemap/` | in part | |
| B03 | walk scripts, first half | `tools/live/` | no | not runtime; needs a quiet seat lane |
| B04 | walk scripts, second half | `tools/live/` | no | includes the walk drift the repair's Phase 1 traced |
| B05 | seats, timing and short windows | `tools/live/`, `scripts/importer/`, `scripts/lib/` | in part | mostly diagnosis: `architect` before any fix |
| B06 | battlemap setup window | `scripts/battlemap/`, `templates/`, `lang/` | yes | one design board for the batch |
| B07 | battlemap palette and controls | `scripts/battlemap/`, `templates/`, `lang/` | yes | one design board for the batch |
| B08 | tooltips: item sheet, doors, crossing, class sheet; the bash throw | `scripts/equipment/`, `scripts/formation/`, `scripts/classes/` | yes | `ui-tooltips.md`; `acks-printed-value` where a figure is in source |
| B09 | tooltips: character sheet, henchmen, template sheet, location | `scripts/character-sheet/`, `scripts/henchmen/`, `scripts/lib/`, `scripts/location/` | yes | after the repair's S7c lands: both edit the stats tab |
| B10 | formation, markets, monsters | `scripts/formation/`, `scripts/markets/`, `scripts/monsters/` | in part | check the Beastman sessions' dirty paths first |
| B11 | importer and toolchain, small | `scripts/importer/`, `tools/`, `.claude/skills/`, `docs/` | no | a toolchain tool's change runs its own suite |
| B12 | what 14.2.0 left | `scripts/equipment/`, `scripts/formation/`, `scripts/monsters/`, `docs/` | in part | |

**Re-cut 2026-11-27.** B05 to B12 had gone stale: other work had fixed,
released or moved many of their rows since 2026-11-24. Their open rows, and
every defect registered since, now run as B13 onward in this order, in up
to three lanes from 2026-11-27 evening (Capacity). The batch map holds the rows, and it lists each row left out with the
reason.

| Batch | Area | Files, mostly | A user sees a change | Notes |
|---|---|---|---|---|
| B13 | the first ten after T-0907: walk teardowns, a conversion rename, a ruling's DECISIONS entry, monster sheet coverage, a burst tooltip, a labelled stack, a roll table's ceiling, three battlemap wordings | `tools/live/`, `scripts/importer/`, `scripts/monsters/`, `scripts/magic/`, `scripts/lib/`, `scripts/battlemap/`, `lang/` | in part | it was already running when the batches were re-cut, under the claim `batch:2026-11-27b`, which it keeps |
| B14 | the owner's reports of 2026-11-27 (a character import's hand warnings; the camp's provisions), then importer, toolchain and the walk runner | `scripts/character-sheet/pdf/`, `scripts/equipment/`, `scripts/formation/`, `tools/`, `.claude/skills/`, `scripts/importer/` | in part | the owner's two reports go first. A change to a toolchain tool runs that tool's own suite. Two rows were filed against the retired template, whose code now lives in this repo |
| B14b | the casting strip's power icons (T-0923), then weapon sets switched at the book's draw cost (T-0912) | `scripts/classes/`, `scripts/magic/`, `scripts/equipment/`, `scripts/character-sheet/`, `scripts/importer/`, `templates/`, `lang/` | yes | its plan: T-0923 first, on `topic/power-optional`, with directions in the batch map. Then a release of what `main` holds, which the owner asked for on 2026-11-27: "After that batch of work is done with that specific fix, please release what is done by then before finishing the rest". Weapon-set slices not yet landed stay out of it. Then T-0912, a feature the owner ordered into the queue on 2026-11-27 ("Build in queue"): built on `topic/weapon-sets` with a design board; the switching costs are printed values, imported |
| B15 | tooltips: item sheet, item loss, doors, template sheet, lair | `scripts/equipment/`, `scripts/formation/`, `scripts/lib/`, `scripts/location/`, `templates/`, `lang/` | yes | `ui-tooltips.md`: a field with nothing imported shows its page reference alone |
| B16 | tooltips: character sheet, henchmen, influence | `scripts/character-sheet/`, `scripts/henchmen/`, `scripts/influence/`, `templates/`, `lang/` | yes | as for B15 |
| B17 | magic, conditions, markets, monsters, influence, theme faces | `scripts/magic/`, `scripts/lib/`, `scripts/markets/`, `scripts/monsters/`, `scripts/influence/`, `styles/` | in part | a condition's printed odds arrive through `acks-printed-value`; one row waits on the owner's word (batch map) |
| B18 | battlemap: the palette, setup tooltips, controls, a brush size (the owner's request), the hex fit | `scripts/battlemap/`, `templates/`, `lang/` | yes | the hex-fit rows carry the architect's measurements in their notes; one design board |
| B19 | seats, timing and short windows | `tools/live/`, `scripts/importer/`, `scripts/lib/` | in part | rows seen once or confounded by other runs: reproduce each on a quiet tree first, and `not-reproducible` is a valid close |
| B20 | the module clock and performance | `scripts/lib/`, `scripts/magic/`, `scripts/location/`, `scripts/importer/` | in part | design work, so `architect` rules on the clock first. This is the post-release clock pass the hub named on 2026-11-26. Each measured lead is timed again, then closed, built, or left deferred with its numbers |
| B21 | found on the way | wherever they fall | | every defect row registered while B13 to B20 ran |
| B22 | the camp's provisions and the item sheet's provision controls: what B14's T-0911 work found | `scripts/formation/`, `scripts/equipment/item-sheet/`, `scripts/importer/`, `tools/live/` | in part | written by B21 at its close; the shelter list has no control, so its fix is a design call under the owner's three principles. One row is the parked formation-day walk's 24 red checks: walk drift or product, read each against the code first |
| B23 | the importer's repair and its runs, the henchmen's market log and influence row, a group's labelled stack, three tooltips and a recipe | `scripts/importer/cookbook/`, `scripts/henchmen/`, `scripts/lib/`, `scripts/location/`, `scripts/character-sheet/`, `docs/equipment/` | in part | written by B21 at its close; the repair row is T-0950's cause on the monster path, and the market-log row joins the hire writers to the chain T-0945 built. The two Import Everything rows were seen once on a fresh node: read them first, on a node whose world does not hold the import |
| B24 | toolchain and the walk runner: a flaky suite, a recipe trial, a suite's flag, the capture driver's port, the landing lease, the grip menu, a vendored caps seam | `tools/`, `tools/live/`, `.claude/skills/`, `vendor/acks-design/`, `scripts/character-sheet/` | in part | written by B21 at its close; the lease row is a design question, so `architect` rules first; the caps seam is in the design system's vendored copy. B22 added the walks' card dating (T-0969), which the lesson ladder makes a driver helper or a gate |
| B25 | docs, recipes and wording, a followers tooltip, throw durations, a press card's names | `docs/`, `lang/`, `scripts/formation/`, `scripts/importer/`, `scripts/henchmen/` | in part | written by B22 at its close: the rows feature sessions F1 and F2 registered, with B22's recipe and escaping rows |
| B26 | a Judges' card on a player's seat, a hand-picked flank, the party sheet's second scroller, four gear-import rows | `scripts/lib/`, `scripts/formation/`, `styles/`, `scripts/importer/` | in part | written by B22 at its close. The repair row (T-0975) weighs two owner rulings, both quoted in its notes: no migrations for alpha data, and repair imports cover a fix rolled forward |

**When the queue ends.** It ends when the ledger holds no `new` or `claimed`
row outside the batch map's exclusions. B21 takes about ten of what is left.
If more remain, it writes their batch into the map and its start prompt here.
Only an owner's turn can open a session, so B21 then puts the next start to
the owner as a card.

B21 closed on 2026-11-28 with 29 defect rows open past it, 27 of them in no
exclusion: they are B22, B23 and B24 in the map. Each runs from the start
prompt below for "B22 on", opened from a card the batch before it puts to
the owner, since no standby waits for them. A batch that closes with rows
still open past it does the same for the next. A batch that finds none open
past its own, counting what it registered, is the last: it cuts the release.
B23's and B24's rows are theirs although neither has started, so no batch
takes them as rows registered since.

B22 closed on 2026-11-28 with 18 defect rows open past it, none in an
exclusion: one joined B24 and the rest are B25 and B26 in the map, which run
after B24 in that order. B23 to B26's rows are theirs although none has
started. A batch whose card is not yet started
does not archive itself, since the card lives in its session; if the card
lapses, the start prompt below opens the next batch.

**Three lanes again from 2026-11-28, 13:45.** Asked "Start B24 and B25 now on
spare nodes, beside B23?", the owner answered "Start both now". The queue
orchestrator opened B24 on F-Test-1 and B25 on F-Test-4, beside B23 on
F-Test-3. B24 and B25 do not wait for the batch before them to read closed,
and no batch puts B24's or B25's start to the owner. The first of B23, B24 and
B25 to close puts B26's start to the owner as a card; the other two put none.
The release is cut by the last batch to close: the one that finds no row open
past its own and every other batch row in the map closed. A batch that closes
with another still running writes that into the map and leaves the release to
it. Where two running batches reach the same file, each edits apart from the
other's uncommitted hunks or waits for them to land (the batch map's lane
rules).

**The release follows the queue.** The owner was asked on 2026-11-27, "Cut a
release of the seven pushed fixes now, ahead of the queue?", and answered
"After the queue". So once no defect row remains, the last batch cuts one
release of everything on `main` with `acks-release`. That answer is the
owner's go-ahead for the release's tag and push. Every gate the skill names
still applies, and a red gate stops the release and goes to the owner.

## What every batch session does

One fresh session per batch, on a model its start names, working about ten
rows and no more. It follows `acks-bug-triage` §3 to §5 with these limits:

- **It stops at `fixed-unreleased`** unless its own plan holds a release the
  owner asked for, as B14b's and the last batch's do. Nothing else is pushed,
  and no report asks about a release; the owner calls releases. The skill's
  default that a fix ships as a hotfix does not apply here.
- **It is the one ledger writer for its own rows.** It re-reads the ledger
  before every write and writes no other batch's rows. A finding outside its
  rows is registered `new` and left for the batch map.
- **Agents.** Investigators diagnose and edit nothing.
  - A defect is fixed with no design gate in front of it. The owner,
    2026-11-25: "Bugs: just fix them … No architect pass needed first".
  - `architect` (opus) takes a cause that resists a first diagnosis, and
    B20's clock design.
  - A design choice inside a fix is the batch's own call. The batch states
    how the choice meets the owner's three principles: "every value has a
    control, everything has a manual override or entry point, and nothing is
    buried in a hidden table".
  - A scoped fix goes to `implementer` (sonnet), one fresh agent per fix,
    with the owner's words in its brief.
  - A lookup goes to `scout` (haiku).
- **Four dispositions.** A row closes as a false report, a docs gap or style
  feedback as readily as a fix, each with its evidence.
- **Design before build.** Every row in the batch that changes what a user
  sees goes on one board (`/design`). Rows with no visible change are built
  meanwhile.
  - The batch session reviews its own board against `ui-layout.md`,
    `ui-tooltips.md` and the design system, then approves it. It records the
    approval as its own, item by item, never as the owner's. The owner,
    2026-11-25: "Unless it's a major judgement call, I'll just try it and
    give feedback after testing."
  - A major judgement call goes to the owner, with the board's link inside
    the question itself. That covers what happens in play, who may do what,
    and a reversal of an owner ruling. The batch works its other rows
    meanwhile.
  - The batch's Results keep a "to try" list for the owner: each thing built
    on the batch's own approval, where it is in the UI, and its board link.
- **A printed figure found in source** is moved by `acks-printed-value`, in
  the batch that finds it.
- **Tree.** A fix is written in `main`'s tree through `acks-commit`, one batch
  per lane (`.claude/rules/shared-tree.md`). Where an edit falls in a file
  holding the other lane's uncommitted hunks, the batch edits apart from them
  or waits until they land. A change that spans several
  commits, none walked until the last, may take `topic/defects-b<nn>` through
  `acks-branch`.
- **Live check.** Each landing's live check runs at the landing, on a test
  node serving `main`'s tree. It never runs on the local server, which the
  owner reserved on 2026-11-27 (`.claude/rules/live-testing.md`, "Test
  nodes"; the batch map holds the node directions). It
  is a short look at the changed surface: no thrown error, and the observable
  the row names. A kept walk runs only where the feature's recipe already
  names one, and no fix gets a new walk script. The owner, 2026-11-26: "Only
  what changed needs checked, and that's part of the implement land".
- **Before a walk:** the node is linked and in step, nobody else is seated on
  it, no import is running there, and the capture ports are free. With no
  node free, the batch lands its fixes and keeps its walks queued, and it
  does not close until they are walked.
  **Before a runtime landing:** `main`'s version has its tag.
- **A finding outside its rows** is registered `new` on the ledger, and B21
  takes it.
- **Its last acts, in order:**
  1. each row's status and sha on the ledger;
  2. a Results entry below: what was walked live, what was checked offline
     only, what was not checked, and the "to try" list (no row titles);
  3. any topic it opened, closed;
  4. its State in the batch map set to `closed <date>`;
  5. the next standby woken by the session id the map gives it;
  6. `archive_session` on itself.

## Start prompt, per batch

"Read `CLAUDE.md`, `docs/wip/20261124-defect-burndown-plan.md` and the batch
map `C:\Proj\acks-rules\bug-intake\burndown-2026-11-24.md`. You are batch
B<nn>. The owner: 'Include tasking appropriate agents to burn down the known
bug/defect list' (2026-11-24) and 'Can you queue up the bug fixes until all
known bugs/defects are resolved?' (2026-11-27). Check that the batch before
yours reads `closed` in the map. Claim your rows on the ledger if they are
not already yours, then work them as 'What every batch session does' says.
Stop at `fixed-unreleased`; push nothing; ask nothing about a release. Your
last act wakes the next standby."

**From B22 on**, B21's own prompt with the batch number changed. The session
runs on Opus, as B21 did: it orchestrates agents and makes the design calls
inside its fixes.

"Read `CLAUDE.md`, `docs/wip/20261124-defect-burndown-plan.md` and the batch
map `C:\Proj\acks-rules\bug-intake\burndown-2026-11-24.md`. You are batch
B<nn>. The owner: 'Include tasking appropriate agents to burn down the known
bug/defect list' (2026-11-24) and 'Can you queue up the bug fixes until all
known bugs/defects are resolved?' (2026-11-27). Check that the batch before
yours reads `closed` in the map. Your rows are your row of the map, with any
`new` row registered since outside the map's exclusions and outside any open
batch. Claim them, and work them as 'What every batch session does' says,
pushing nothing while you do. If more remain past yours, follow the plan's
'When the queue ends' paragraph and stop there. When none remain: 1. Write
the queue's close into the map and the plan. 2. Cut one release of
everything on `main` with the `acks-release` skill. The owner was asked on
2026-11-27, 'Cut a release of the seven pushed fixes now, ahead of the
queue?', and answered 'After the queue'. That answer is the owner's
go-ahead for this release's tag and push. Every gate the skill names still
applies, and a red gate stops the release and goes to the owner. 3. Flip the
released rows on the ledger as `acks-bug-triage` §6 says. 4. Report to the
owner, then archive yourself."

## Results

Appended by each batch session.

### 2026-11-24, intake

Both GitHub queues were empty. The repair's Phase 1 findings were registered
or joined to the rows they repeat, one stale claim was closed against the tag
that shipped its work, and B01's rows were claimed. Two ledger rows parse to
a field count other than the header's, before and after; not repaired.

### 2026-11-24, B01

Eleven rows worked. Eight are fixed, and one more found on the way is fixed
with them: 0f9fcdfb, d3a2b1f1, 5ffb241a, ac846dc9, e63dc295, 3e572086,
74a05be2, 43f6a2b8, and the item sheet's dead Uses row in 8c979fd0, e29ceb3f
and this commit. One is a docs gap (907159e5), one is deferred, and one is a
false report. The Uses row was removed on the owner's ruling, "Remove the
row", which also approved its design board (option B). Four more findings
were registered and left `new` for a later batch. All on `main`, not pushed.

Walked live on `main`, lane A:

- 5ffb241a and d3a2b1f1: `equipment-weapon-stacks` passed 19 of 19, after a
  first run that errored at the GM seat's login. The same recipe's steps 7
  to 9 were run as a scripted check, 9 of 9. Step 9 drove the character
  sheet's drop handler, not a pointer drag.
- ac846dc9: `importer-forced-places` passed 28 of 28, after the same login
  error, and `importer-book-actors` passed 16 of 16.
- The Uses row: a scripted check passed 7 of 7. A plain item with charges and
  a weapon both render the Durability tab with no Uses row and no page error.
  The key is gone from the loaded strings, and the item's charges are still
  stored.
- 43f6a2b8, in part: an ability created with the unattended option reaches
  `createItem` carrying it, and the picker offers no slot. A plain create
  still offers one. The probe saw no picker window open in either case, so
  the dialog itself is not observed.

Checked offline only: 0f9fcdfb, e63dc295, 74a05be2, 907159e5, and 3e572086.
3e572086 is Remove ALL imports: walking it would come close to emptying the
shared world, which is the owner's call.

Not checked: the companion picker's dialog opening or staying shut, as
above.

### 2026-11-24, between B01 and B02

The four findings B01 registered are in the batch map: one in B05, three in
B12, so 118 rows are in the twelve batches. B02's eleven rows are claimed and
its session is proposed to the owner as a card.

### 2026-11-25, B02

Eleven rows worked, built on `topic/defects-b02` and landed on `main` in one
land. Seven are fixed: T-0595 and T-0632 (999759b1, with f85dea09, which the
walk found and is written in `main`'s tree), T-0630 and T-0633 (bcb811ab),
T-0602 (1e3bc714), and T-0599 and T-0600 (e9bd6d27). Their recipe steps are in
7dd564cf and e9bd6d27. Two were already released: T-0627 and T-0631 shipped in
v2026.11.19 (ec5b05c4, aad8121f) before the batch reached them. Two are
deferred with the architect's numbers on the ledger: T-0593 and T-0594. One
finding was registered `new`: T-0768. All on `main`, not pushed.

T-0599, T-0600 and T-0602 were built from a design board on which the owner
ruled "A on all three" (2026-11-25). The battlemap DECISIONS entry of that date
records the ruling for T-0599 and T-0600.

T-0593 is deferred because none of the variants measured separates a bias
shared by every box from an honest small-hex set. Every one that catches the
misplacement also breaches an acceptance bound or fires on honest sets.
T-0594 splits three ways:

- (a) is a lattice-gate change measured with no case made worse. It supersedes
  the earlier fit's three-box threshold and rewords
  `ACKS-BATTLEMAP.warn.familyAmbiguous`, so it needs a DECISIONS entry and a
  wording board, and is left for the batch that picks the row up. Its change
  list is in the row's ledger notes.
- (b) is deferred.
- (c) waits on a ruling about the hex shape tolerance.

Walked live on `main`, lane B (Gamemaster 2), alone on the server:

- Battlemap TESTING steps 19 to 22:
  - Pressing the group again arms nothing (DOM clicks), and a scripted
    activate still arms.
  - Ctrl+Z removes the newest sample of any kind, in order.
  - A field change renders once on square and on hex.
  - A scene spelled `Miles` keeps `Miles`. Re-walked after f85dea09, the row
    reads the same spelling.
- Map modes steps 7 and 8:
  - Closing the palette disarms, the group rests, and a press reopens the
    palette. A brush armed from a sheet closes to null with the toolbar's tool
    left alone.
  - A Terrain pick and a handout tick each hold until the next real pointer
    stroke, which shows Territory with the handout off. A Terrain-layer stroke
    leaves the view.
- The water step 5 addition: the Coastline preset marks a coast. Paved road
  then Alley marks a paved alley.
- The released pair re-confirmed: the map-cell field shows on scale-only with
  boxes, and a custom size pressed once sizes the token.
- No page error was recorded from the walk's own listener, installed after
  `ready` on each run.
- Kept fixtures: `battlemap/unit-spelling`, `battlemap/b02-brush@b02` and
  `battlemap/b02-custom-size@b02`. Regions and walls drawn on the brush
  fixture were deleted by their own uuids (2 regions, 2 walls).

Checked offline only: the six battlemap suites on each fix. T-0593 and T-0594
were measured offline by the architect at the fit's interface.

Not checked: the ordinary-preset branch of the two marking tools, live (unit
tests only); the erase stroke, live (unit tests only); `init`/`setup`/`ready`
console (the walk's listener attached after `ready`).

### 2026-11-25, between B02 and B03

T-0594 and the finding B02 registered are in the batch map under B06, and the
two findings the repair's Phase 2 registered are under B09, which no longer
waits: the repair's S7c is on `main`. T-0593 stays deferred. B03's ten rows
are claimed and its session is proposed to the owner as a card.

### 2026-11-25, B03

Ten rows worked, all in `main`'s tree (walk scripts and recipes only, so no
topic branch was opened). Four are fixed in 0f44b0ba: T-0533, T-0562, T-0563
and T-0564. Five were already released in v2026.11.14: T-0532, T-0566, T-0567
and T-0568 (1838c199) and T-0565 (bb051e26). Their walk checks pass in the
three or four runs from 2026-11-15 to 2026-11-25 that each ledger note names. T-0534 is a false
report: its walk was retired in 546248b1, and the id it named belongs to a
coined monster, whose name the owner ruled on 2026-11-18 ships. Four findings
were registered `new`: T-0771, T-0772, T-0783 and T-0784. All on `main`, not
pushed.

- The guards are gone. The importer walks' setup deletes a standing import of
  the book by the uuids it reads back, through `track` and
  `sweepTracked({only})`. That follows the owner's 2026-11-11 ruling: "tests
  always may clear away items on the test server as needed". `HELD_OK` and
  `TAKEOVER_OK` are removed. importer-ax1 remakes the AX1 import and keeps it;
  the world held 17 AX1 scenes and 219 AX1 actors before and after.
- importer-typography reads every count from the cookbook. Its paragraph
  oracle is replaced by a check on page shape: a paragraph closes unless it is
  a list or stat line, and none is cut mid-sentence.
- Walk drift fixed on the way:
  - The typography setup missed the monster's leaders template.
  - importer-ax1 had a table roll on an Adventure's data-model tables.
  - Its zone checks predated region-wide zones.
  - Its link count read one cookbook where the importer reads all of them.
  - force-repair's No observer counted every user's writes. It now keeps the
    GM seat's own writes and counts other users' apart. A setup check proves it
    still records the seat's own edit. That a peer's writes made the earlier
    run's 10 is inferred, not shown: the subject's modifiedTime did not move,
    and a peer disclosed holding a seat in that window. The passing runs saw 0
    writes by other users.
- An architect diagnosed importer-ax1's backlog: one module finding (T-0772,
  the pair block's stale register list) and two walk drifts, both fixed.

Walked live on `main`, lane B (Gamemaster 2 / Player 2):

- importer-typography 20261125-112211: passed (49 pass, 0 fail).
- importer-force-repair 20261125-112211: passed (54 pass, 0 fail). With the
  observer's own-write check added, 20261125-120036 passed (55 pass, 0 fail).
  The run between them, 20261125-114842, errored: the GM page stopped
  answering after Keep all, a step that passed on both sides of it. Its own 10
  items were swept by uuid afterwards (all removed), and the shelf it opened
  was deleted once empty.
- importer-ax1 20261125-112211: failed (98 pass, 1 fail). It reached WALK END,
  and the one FAIL is T-0772.
- formation-column 20261125-113354, with FIXTURE_OWN=b03, so the entry is
  partial: 117 pass, 2 fail. Every step-20 check passes, including the trap
  die's import check. The two FAILs, at steps 1 and 2, passed on 2026-11-24 and
  are T-0784. The earlier run 20261125-110733 is not counted: lane B's kept
  fixtures are owned by lane A's player, and a peer held lane A's Judge, the
  active GM, from 11:11 to 11:16 UTC.

Deleted and kept, from each log's ledger. Every sweep quoted here ended with
nothing missing and nothing failed:

- The typography setup sweep removed nothing (the shelves were already
  clear). Its teardown swept its own Adventure, maps, actors and shelves.
- The force-repair 120036 teardown removed its 10 items and one actor, and
  deleted the shelf it opened. It reused `importer/token-art-wildcard`.
- importer-ax1 deleted the world's AX1 maps, places, creatures and plans by
  read-back uuids and remade them as the standing import: 17 maps, 219 actors
  copied. It reused `importer/lamplighter`, and its own token sweep found its
  tokens already gone with their maps.
- formation-column built and kept 13 `@b03` fixtures:
  - `formation/column-scene`, `column-party`, `column-lead`, `column-torch`,
    `column-lantern` and `column-watcher`
  - `formation/column-party-token`, `column-trap-item` and `column-trap`
  - `formation/cadence-party`, `cadence-member`, `rest-party` and
    `rest-member`

Checked offline only: the cookbook-derived counts, and the shape rule against
an offline `executeEntry` run on the two six-box prose entries.

Not checked:

- formation-column's re-import branch for the trap die, because the world
  already held it.
- A formation-column run that is not partial.
- Typography step 1's announcement on opening the book: the seat had it open
  before the run.
- force-repair's steps 2, 3, 5, 6 and 7: no active module ships a monster
  compendium with token art.
- `init`/`setup`/`ready` console beyond each walk's own load-to-ready check.

### 2026-11-25, B04

Thirteen rows worked: the batch's eleven, T-0822 added by the hub, and
T-0802, which the batch found. All the work was in `main`'s tree. The walk
fixes and recipe steps are in b8c75769, 646fba4b, b5a48ff3 and b39d0e86, and
8b1dbb88 adds instrumentation.

- Fixed:
  - T-0680, T-0693, T-0694, T-0753 and T-0754 (b8c75769).
  - T-0756 (646fba4b).
  - T-0757 (646fba4b with f1edbe02).
  - T-0685 and T-0704 (b5a48ff3).
  - T-0822 (b39d0e86).
  - T-0695, in the local rules suite, which is not tracked.
- One runtime fix, on the hub's ruling: T-0802 (f1edbe02). An unarmed strike
  never asks for a damage formula. The equipment DECISIONS entry of
  2026-11-25 records it and marks the 2026-11-17 entry superseded in part.
- T-0569 was already released in v2026.11.19 (f5f530d6).
- One finding was registered `new`: T-0808. It failed once during a run that
  three landings crossed, and passed on the rerun with none crossing. It is
  left for the batch map.
- All on `main`, not pushed.

Cause, where the batch found it:

- T-0822 was the walk's own reading. The wall create answers in its own
  order, and the walk took the fourth wall for the locked one. The
  instrumented run showed no door-state write at all.
- T-0685 and T-0704 were the treasure walk's press, which landed on a control
  that moved under the pointer. The step 5 order check also predated the
  replace card's slot. The press now refuses when the control moves and
  records it. T-0685 failed one press in 25, so one clean run cannot rule out
  a recurrence. A recurrence now reads as a refused press, not as a missing
  window.

Walked live on `main`, lane A (Gamemaster / Player), alone on the server,
kept fixtures:

- Half 1, 20261125-124649, started after f1edbe02 landed:
  - magic-sacrifice passed (32 pass, 0 fail).
  - magic-cast-summon passed (92 pass, 0 fail).
  - formation-steps passed (58 pass, 0 fail).
  - scene-search-session passed (49 pass, 0 fail).
  - location-prune-keyed passed (7 pass, 0 fail).
  - formation-day failed (184 pass, 1 fail). The FAIL is T-0808, and step 6
    (T-0756) passed.
  - equipment-printed-figures passed (51 pass, 0 fail).
- Half 2, 20261125-155804, main feac8b6a:
  - treasure passed (77 pass, 0 fail).
  - treasure-faces passed (51 pass, 0 fail).
  - treasure-seeds passed (34 pass, 0 fail).
  - treasure-deal passed (59 pass, 0 fail).
  - treasure-magic-deal passed (41 pass, 0 fail).
  - treasure-party passed (36 pass, 0 fail).
  - treasure-search passed (48 pass, 0 fail).
  - scene-search-sheet-crossing passed (70 pass, 0 fail).
  - formation-day passed (185 pass, 0 fail).
- magic-cast-tracked 20261125-163409, on feac8b6a with b39d0e86: passed (163
  pass, 0 fail).

Deleted and kept, from each log's ledger. No sweep failed anything:

- What was not found: Cards piles, combats and their combatants, and
  documents embedded under actors.
- The treasure walks swept 10 to 19 documents each, and kept their
  `treasure/*` fixtures.
- The scene-search walks kept their `scene-search/*` fixtures, and
  formation-day kept its `formation/day-*` fixtures.
- formation-steps built and kept 19 `formation/steps-*` fixtures.
- magic-cast-tracked reused 25 `magic/tracked-*` fixtures. It built one Combat
  and swept 71 documents.

Checked offline only:

- T-0802's suite, `tools/test-weapon-damage-blank.mjs`.
- T-0695's local rules suite.

Not checked:

- The import notice that T-0812 asks about: no walk in the batch captures it.
- A second treasure run to bound T-0685's rate.
- `init`/`setup`/`ready` console beyond each walk's own load-to-ready check.
- A world relaunch after S12's new stylesheet.

### 2026-11-27, B13

Ten rows worked under the claim `batch:2026-11-27b`, all in `main`'s tree,
each landed through `acks-commit` with its full gate. `main`'s version
(2026.11.26.1) carried its tag throughout. Nothing pushed.

- Fixed:
  - T-0825 (3d642f6d).
  - T-0846 (d279f36e).
  - T-0852 (44d0dd94; its recipe step 8ef907f1).
  - T-0853 (3ba77031). The follow-up that lands with this correction names
    the rounding after the defense, which the resistance probe below found
    missing.
  - T-0904 (fb6cb8f1).
  - T-0543 (26ca0d1a).
  - T-0628 and T-0603 (e318e507; the same follow-up wraps the card head and
    names the street for Alley alone), on a board
    (https://claude.ai/artifact/SxK4Y3zRJxXnw7sXJjnJsF) approved by the
    planning session, not by the owner or this batch, item by item:
    - T-0628: "image px" on the card head, the residual, the box rows and
      the scale bar; "canvas px" on the size field label and the Measured
      line.
    - T-0603: the Alley notice names its street; the Coastline button
      becomes Coast; the earthen preset gets fa-mound, gravel fa-braille,
      and paved keeps fa-road; the Walls control's mark tool becomes
      fa-road-circle-check.
- T-0771, docs-only: 078a5ac6 had already recorded the ruling in importer
  DECISIONS. Noted and not changed: that entry says the owner's exact words
  survive nowhere else, and the local adjudication file of that day holds
  them. The entry is append-only, so it stands.
- T-0626, released: 29c02bb7 fixed it, and v2026.11.19 shipped it.
- One finding registered `new` for B21: T-0908, seen live in T-0852's check.
- T-0904 and T-0543 change nothing an import writes today: no table the
  importer holds carries either shape they fix.

Walked live on `main`, lane A (Gamemaster / Player), alone on the server,
kept fixtures:

- equipment passed (31 pass, 0 fail) and close-role-side passed (40 pass,
  0 fail), run 20261127-145941 (T-0825). Each kept its marked fixtures and
  swept only what it built without a marker.
- lib-aura-fuse passed (83 pass, 0 fail) on 3ba77031, then a one-off probe
  built from its setup passed 13 of 13 (T-0853). An immune near body's Damage
  tooltip named the defense and the figures it moved, before the page, on the
  GM seat and on the Player seat that owned it. The stored entry kept the
  stage. The tooltip stood after Apply and after the defense was taken off;
  undefended rows named none, and no cell carried a `title`. The same probe
  with a resistance (the world holds the imported figures) passed 13 of 13,
  but its tooltip ended on the defense's fractional figure beside a rounded
  one: the stored rounding step was not named. After the follow-up a second
  run passed 13 of 13 and named the rounding before the page, on both seats
  and on the applied row. Both probes wrote the defense flag directly, not
  through the Defenses tab. lib-aura-fuse passed again on a350a77b (83 pass,
  0 fail), its passed-save rows among them; it checks their amounts and no
  tooltip's tail, so a passed save's rounding, which the same change names,
  is pinned offline only.
- A one-off driver for T-0852, through the group sheet's Individuate press.
  The labelled stack stored its figure, the press added no record, and one
  body took the figure once a monster was dropped on the row; a `createActor`
  observer recorded nothing.
- A read for T-0543: the one imported city map's after-dark figure equals what
  the landed code recomputes from its table.
- A look at Map setup and the presets for T-0628 and T-0603. Every new word
  rendered. At the window's minimum width (200 px) the hex card head's unit
  first overflowed its box, held on one line. After the follow-up the head
  wraps to two lines at 200 px and three at a 20 px type base, with no
  overflow. The size labels and the Measured line wrapped. Each re-glyphed
  control kept its accessible name, shown by an empty `data-tooltip`. Real
  presses noticed "Paved road.", then "Paved road, Alley.", then "Coast.". On
  a settlement scene Paved arms an avenue and its notice reads "Paved road."
  alone.

Deleted and kept:

- close-role-side built and kept five marked actors and swept four unmarked
  documents (a seal item, two walls, a token). equipment kept
  `equipment/ac-sum`; its sweep found one unmarked item already gone.
- The fuse probe reused the walk's 13 kept fixtures. Its claim-based teardown
  swept nothing, so its one burst card was listed afterwards and swept by
  id. It restored the near body without the defense and the walk's figures
  without fire. The two resistance runs left one burst card each, listed and
  swept by id (removed 2, missing 0, failed 0).
- T-0852's driver built and kept `lib/labelled-hp-group` and reused
  `lib/org-monster`. The group keeps the one labelled stack and its record.
- The battlemap look wrote nothing to the world except the GM seat's armed
  wall preset, which it left on Coast.

Checked offline only:

- T-0904 (`tools/importer/test-executor.mjs`) and T-0846 (its own suite).
- The unit suites each fix touched, and each landing's full gate.

Not checked:

- A square map's card head ("image px cell"). The hex label, the longer of
  the two, was measured.
- The Measured line on a fitted map. It was seen on the scale-only map only.
- A defense given through the Defenses tab before a burst; the probes wrote
  the flag.
- T-0904 on a real import, since no table holds either alternative.
- Map setup's apply notices and summary rows still say a bare "px"; the
  board did not cover them.

To try (approved by the planning session, not the owner; board
https://claude.ai/artifact/SxK4Y3zRJxXnw7sXJjnJsF):

- Map setup's pixel words: Battlemap scene control → Map setup.
- The road presets' glyphs, the Alley notice and the Coast preset: the
  Battlemap scene control.
- The mark tool's glyph: Walls scene control → Mark the selected walls as
  roads.
- The rounding at the end of a burst row's Damage tooltip, a wording no board
  drew: Chat tab → a fuse's burst card → the Damage figure of a row.

### 2026-11-27, B14

Eight rows held under the claim `burn-B14`, all worked in `main`'s tree, each
landing through `acks-commit` with its full gate. `main`'s version
(2026.11.26.1) carried its tag throughout. Nothing pushed.

- Fixed:
  - T-0909 (2a192aa5).
  - T-0867 (ae6ad208).
  - T-0911 in four landings: d81a360b (one reader for what an item
    provides), 9f4ae46b (sizes from the page or a hand), a526d375 (End day
    spends what it deals) and 603766e6 (the Camp section's half, and
    dehydration now ends only on a full day's water). The
    orchestrator made two calls under the owner's three principles. Water
    vessels keep what is left and End day draws from them. Food or water
    with no size holds the ladder and is named on the toll card. Both are
    quoted in formation DECISIONS (2026-11-27). They rest on a board
    (https://claude.ai/artifact/Ukr95yfa3ddjdsaCkPGkXb) the orchestrator
    approved; the Camp artboard gained the vessel list and Refill press from
    the water call.
- Released earlier: T-0840, T-0525, T-0573.
- T-0783: false report.
- T-0837: docs only.
- Nine findings registered `new`: T-0914 to T-0922 (shelter read off item
  names, a gear price row's name cell, where the Provision controls show,
  the Game kind, slow item-sheet saves, a press that feeds only part of a
  day, an End day pressed while the last one is still settling, Refill on a
  foraged water stack, a press mark that names no party).

Walked live on `main`, lane A (Gamemaster / Player), kept fixtures:

- T-0909: an official-sheet import onto `character-sheet/b14-hands` held the
  hands through placement and settled them once; the Player seat owns it.
- T-0867: the monster entries reimported and their recipes read the new
  wordings. The organisation chart's Roll panel was not opened.
- T-0911 slice A: the iron ration and the waterskin reimported through Manage
  imports → the entry picker. Both library copies then carried their read
  sizes, and a fresh copy on `formation/b14-provision` read sized from the
  page. On a hand-made ration's sheet (Details tab, armed) Days per unit
  wrote the flag through the form, read "set by hand", and cleared with a
  forced deletion back to unsized with the page reference. A waterskin
  showed Left with what is left as its placeholder. No console error.
- T-0911 slice B, on `formation/b14-spend-a` and `formation/b14-spend-b` in
  a formation-shaped record (no stored formation). The press fed A alone,
  emptied its one-unit stack (kept at zero) and marked it. End day counted A
  fed and spent nothing for it. B was dealt none, carried only unsized bread,
  kept its ladder (no run moved) and was named on the whispered toll card
  with the page. Each member drew its own day of water; the five-vessel stack
  read as exactly one day, emptied to zero and kept its quantity. On the
  Player seat, `refillVessels` with `actor.isOwner` filled B's flask (owned)
  and left A's stack (not owned).
- T-0911 slice C, on the party actor `formation/b14-camp-party` (its record
  made through the party's own path, the two spend characters added with
  `addMember`, journey picked through the band's mode select). On the GM
  seat the Food and Water figures carried their parts tooltips: each item
  with its size and source, the unsized bread with the page alone. Hovered
  through core's tooltip manager, the water tooltip drew its three lines.
  Vessels read "empty" and "0.5 of 1 days left". Refill showed, and both rows
  had menus with their names spoken. At 420 px the section and table did not
  overflow. On the Player seat, which owns B and observes the party, A's
  row showed words only and B's row showed menus. Refill filled B's flask
  (now "1 of 1") and left A's stack empty. B's hunger set to Hungry wrote the
  rung with runs reset and the mark. The open table redrew it with "set by
  hand", and so did both seats on a fresh render.
- T-0911 on the stored formation of `formation/b14-camp-party`, through the
  party sheet's own buttons (Wilderness tab) on the GM seat, packs and
  ladders reset first. The Supplies press fed A (its one-unit loaf to zero,
  marked with the day counter, 0) and its card named B, whose only food was
  unsized, as having no rations. End day then counted A fed, drew each
  member's day of water from the waterskin stack and the flask (both to
  zero, quantities kept), held B's food ladder, and named B, the bread and
  the page on the toll card. The counter went from 0 to 1, and the Camp read
  Food 0 and Water 0 days. A second End day found A's mark stale and dealt
  it nothing: A went hungry, both went dehydrated, B's food ladder stayed
  held, and the Going without rows read the same. That press came 8 s after
  the first, while the first's day change was still writing. Its
  provisioning, toll card and clock jump all happened, but the counter and
  log kept the first day's (registered T-0920). It is pre-existing by reading
  only, since nothing was run on the tree from before B14. A third End day
  pressed alone moved the counter from 1 to 2 and wrote a second log row 3 s
  after the press. It jumped the clock a day, and the night card came about
  20 s after the press. A console.error wrapped in for that press recorded
  nothing. The three End days moved the shared world clock about 60 hours,
  to a dawn, while a Player seat that was not this session's was connected.
  The jumps raised two Wages due cards on other sessions' fixtures, which
  were left in place.

Deleted and kept:

- Kept: `character-sheet/b14-hands`, `formation/b14-provision`,
  `formation/b14-spend-a`, `formation/b14-spend-b`,
  `formation/b14-camp-party` (with its formation record, now at day 2 and put
  back in delve). The sheet walk left every vessel empty, A's loaf at zero and
  B's bread unsized, with the ladders as its End days stepped them. Their
  recipe is the formation TESTING section "Provisions spent, held and
  refilled".
  `b14-press` was swept earlier in the batch.
- Slice B's walk swept its two posted cards by id (removed 2, missing 0,
  failed 0). The sheet walk swept the seven cards its fixtures posted, by id
  (removed 4, 2 and 1, missing 0, failed 0); the last was a night card the
  second End day posted after the run stopped listening.

Checked offline only:

- The unit suites each landing touched, and each landing's full gate.
- A part-day `uses` on a multi-day unit, the triage policy's spend, and a
  short day after a dry one leaving dehydration standing (test-survival).

Not checked:

- A water forage deposit raising what is left: no suite covers
  `forage-run.mjs`, and no forage was run live. Refill on such a stack gives
  back every day found (registered T-0921, by reading).
- A press that feeds a member only in part. Review found that member is
  listed both fed and out and gets no mark, so End day deals them again
  (registered as T-0919).
- Keyboard reach and a large type size on the new Camp controls. Narrow
  width was measured.
- The guide's Camp screenshot still shows the old section; documentation is
  its own task.

To try (approved by the orchestrator, not the owner; board
https://claude.ai/artifact/Ukr95yfa3ddjdsaCkPGkXb):

- The import report's Hands line: Actors sidebar tab → a character → its
  sheet → Import official sheet.
- An item's Provision controls: Actors sidebar tab → a character → its
  sheet → Inventory tab → the item → its sheet, armed with the pencil →
  Details tab → Provision.
- What End day takes out of packs and vessels, and the toll card's line for
  food or water with no size: Actors sidebar tab → a party actor → its
  sheet → Wilderness tab → End day.
- The Camp section's parts tooltips, Vessels with Refill, and the Going
  without menus: Actors sidebar tab → a party actor → its sheet →
  Wilderness tab → Camp.
- The import report reads oddly when the character carried only an item from
  before the import: the same Import official sheet path.

### 2026-11-27, B14b

Two rows held under the claim `burn-B14b`, and the release the batch map
asked for between them. T-0912 was built on `topic/weapon-sets` and landed on
`main` slice by slice, each through the branch tool's full gate. Nothing is
pushed after the release.

- Released in v2026.11.27: T-0923 (3c7738c6, 0c579507, 8873e12b), with
  20 other rows flipped to released.
- Fixed, unreleased: T-0912 in S1 335e3bd7 599579a1 (the switch costs are read
  from the Revised Rulebook), S2 601a8ea2 (Fighting Style Specialization's
  waiver read from its own text), S3 250fd368 fbed3a56 ae07f75a (sets and the
  switch), S4 19629165 837addee (the module sheet), S5 a54349dc (core's sheet),
  764877cd (the Recover Thrown Weapons macro), and 24a5ef01 with this entry's
  commit (docs). The orchestrator ruled the architect's questions and approved
  the board (https://claude.ai/artifact/AfEVSxFnayWyTcgmuW2sAb) under "Design
  before build"; the rulings and the owner's words are in equipment DECISIONS
  (2026-11-27).
- Four findings registered `new`: T-0927 to T-0930 (two spellings of one page
  reference, a recipe trial that misses, a suite that needs a node flag run
  alone, and grip-cell clicks that opened no menu).

The release, v2026.11.27: release commit eb7ff5a7, tagged and pushed with its
tag in one atomic push. Preflight at eb7ff5a7 clear. The Release and Docs site
workflows succeeded on it; Toolchain check did not fire (no toolchain path
changed). The manifest resolves 2026.11.27. Smoke walk `window-contract`:
248 pass, 0 fail, from a real load with the recorder attached before `init`
(its first run stopped on an unset browser path, an environment fault). The
working-tree `npm test` exited 0. Left stale by the release: the generated
API reference and the site's architecture page.

Walked live on `main`, lane B, the Judge seat and a Player seat that owns the
fighter. All of it ran before this session learned of the owner's reservation
of the local server ("I'm actually going to reserve the local client for my
testing now, so it should not be accessed anymore unless specifically
directed", relayed by a peer). Its driver port also collided with a peer's
import browser, so the runs opened their tabs there. Nothing was run on the
local server after that.

- S1 and S2 (8 pass, 0 fail): every switch step was blank before the import.
  After Import Tables (equipment) four steps answered a cost and a lone sheathe
  stayed blank, with the page recorded. Update Abilities gave the
  specialization's library copy its two waiver rows, read as waived, and a
  specialist's waivers named the ability and its page.
- S3 by the api (18 pass, 0 fail): remember, both gestures planned and
  switched, a dropped bow picked up, a stack slot drawing one javelin and
  folding back, the specialist's switch free, and under a condition that stops
  movement the Player refused with nothing moved and the Judge warned and
  switched.
- S4 on the module sheet, real clicks (20 pass, 1 miss): two set rows with the
  one in hand marked; every control named and none with a title; totals with
  page tooltips. Drop and draw dropped the sword, slung the shield and
  posted a notice. The dropped row read On the ground with a Pick up naming its
  page, and Pick up cleared it. In a started combat a public card spoken by the
  fighter listed the steps. The Player was refused under the condition, and the
  Judge was warned and switched. The specialist's buttons read Free. A Main
  select stored its pick and the sheet stayed open. The miss was a grip-cell
  click about two seconds after a switch that opened no menu. One earlier run
  opened it at the same step, and a probe on a newly joined seat missed twice
  before opening it. Three later probes opened it on the first click, with both
  switch entries naming a page. The cause was not found (T-0930).
- S5 on core's sheet, real clicks (14 pass, 0 fail): the Worn & Wielded strip,
  its switches, the dropped row's tag and Pick up with the Draw control back
  after it, the strip with empty hands, and no strip on a character with no set.
- No error logged on either seat in any walk.

Deleted and kept:

- Kept: `equipment/weapon-sets-fighter` and `equipment/weapon-sets-specialist`
  (with this batch's own tag), left with the melee set in hand, nothing away
  and no condition. Their recipe is the equipment TESTING section "Weapon
  sets".
- Swept by id: each S4 run's card (removed 1, missing 0, failed 0, twice;
  the combat was deleted at its step's end and read missing). S5's throwaway
  character was also swept by id (removed 1). The macro check threw at its
  start, before it wrote anything.

Checked offline only:

- The unit suites each slice touched (`test-weapon-sets` 230 checks, the
  importer's recipe and prose suites, the equipment, equipment-tab and
  character-sheet suites), and each landing's full gate.
- A sheet with nothing imported, every total blank. Live, the blank cell was
  seen only for a step with no read (a sheathe with nothing drawn): that button
  showed no total and named the page in its tooltip. Before the import the
  switch steps were blank by the api (S1).
- The Recover Thrown Weapons macro: its regenerated command parses and reads
  the new notice. It was not run live, because the world's compiled pack was
  not rebuilt (a peer seat was joined, then the server was reserved).

Not checked:

- A Judge's override of the switch table carrying a sheathe cost, through the
  Ruledata Browser.
- A seat that observes the fighter without owning it: no such seat was free.
  The owner gate is in the code on both sheets.
- Keyboard reach, a large type size and narrow widths on the new rows and the
  strip; a sheet in a detached window.
- The single Draw label the design notes mention for a set with nothing to put
  away: not built. Both buttons show the same draw.

To try (approved by the orchestrator, not the owner; board
https://claude.ai/artifact/AfEVSxFnayWyTcgmuW2sAb):

- Saving and switching sets: Actors sidebar tab → a character → its sheet →
  Equipment tab → Weapon sets.
- A dropped weapon and Pick up: the same tab, the weapon's row in Carried.
- The switch from the rail: the same sheet → the grip cell on the right rail.
- The sets on the system's own sheet: a character's core sheet → its inventory
  → Worn & Wielded.
- A specialist's free switch: Items sidebar → Update Abilities, then the same
  Weapon sets rows on a character holding the specialization.
- The card in a fight: start a combat with the character in it, then switch.

### 2026-11-27, B15

Eight rows held under the claim `burn-B15`, lane A. Every change was written
in `main`'s tree and landed through the commit tool's full gate. Nothing is
pushed.

- Already released, no build: T-0637 (3e9fe506, in v2026.11.19) and T-0546
  (53ce5b0b, in v2026.11.14).
- Fixed, unreleased: T-0544, T-0545, T-0547 and T-0548 in 16c35086, with
  ba41347c (the walk's correction, below); T-0558 in 01642aea; T-0559 in
  3b854232, which adds `cookbookCite(id)` to the importer's api. The recipes
  are this entry's commit.
- One finding registered `new`: T-0935 (the lair section's refusal still
  says, in words, that the monster is not imported).
- The design board (https://claude.ai/artifact/LLFNpYGaS9CiCSyksEjyYU) was
  approved by the batch, item by item, not by the owner. Three of its cards
  are now stale. Two "no page" claims were wrong, and the walk corrected both
  in ba41347c. Container capacities print with each container's entry, across
  several pages, so a container that states no size shows its own entry's page
  where its import recorded one. Silver prints on a page of its own, apart from
  masterwork. The maneuver card names two pages, and the build names the page
  of each table a part is missing from.

Walked live on lane A's node, from the Judge seat in the browser pane, in two
visits. No capture driver ran, so no capture port was used. The first visit
ran after 16c35086, 01642aea and 3b854232 had landed. The second ran after
ba41347c.

- Containers. On the first visit, a hand-made container's Capacity label and
  Contents line hovered the shipped page. The character sheet's container row
  read the load alone and hovered the shipped page. After ba41347c, a library
  container copied with its capacity removed hovered its own entry's page, in
  the import's spelling. The second visit hovered the hand-made container's
  label and line again, and both still showed the shipped page.
- A weapon with no grid row and no die (first visit): the Rolls tab's attack
  row read its throw alone and hovered the grid's page. The Details tab's type,
  class, size and grips carried the same page, read from the DOM, not hovered.
  On the second visit, a library sword's figures cited the weapon table on that
  page.
- Maneuvers (second visit). A library sword was carried by the holder, with
  the overlay on. One field of the shared penalty table was blanked at
  override priority, in this client only. The Rolls tab's knock-down row then
  showed no figure, kept its save line and hovered the shared table's page.
  Blanking the disarm field the same way made the disarm row hover its own
  table's page. No raw lang key showed. A reload dropped the override, and both
  fields read again. Nothing was written to the world.
- Templates (first visit): all 62 imported templates' axis labels carried their
  own recorded page, with no mismatch. On two templates, pinning one axis
  marked an option unavailable on the other. That axis's label hovered the page
  and had no `title`. A hand-made template carried no tooltip.
- Lairs (first visit): on a place whose monster the cookbook knows and no
  Actor holds, the Monster row was blank, with no link, and hovered the monster
  entry's page. With an id the cookbook does not know, the row had no tooltip.
  An imported lair's row kept its link and the link's tooltip, with none on the
  row.
- Read beside the blanks: the imported maneuver tables cite the five pages the
  blank's tooltip names.
- The recorder was the pane's console. On the first visit it was attached from
  the page's load, and it showed no error from the module at `init`, `setup`,
  `ready` or during the walk. The other errors there were canvas errors from a
  hidden 0×0 pane, and one validation error from the walk script's own first
  embed attempt, which wrote nothing. On the second visit, 242 messages from
  before its closing reload were dropped unread, so that span is not vouched
  for. The load after the reload logged no error.

Deleted and kept:

- Kept: `equipment/b15-container-no-size`,
  `equipment/b15-imported-container-no-size`, `equipment/b15-weapon-no-row`,
  `equipment/b15-layers-unstated`, `equipment/b15-holder`,
  `lib/b15-template-by-hand` and `location/b15-lair-not-imported`. Their
  recipes: equipment TESTING, "Blank figures and their page"; lib TESTING, "A
  template's axis and its page"; importer TESTING, the lair step.
- Swept: nothing.

Checked offline only:

- The unstated silver and masterwork lines: both layers are imported on the
  node. Their read lines were seen live, which is how the page error was
  found.
- A maneuver with a part other than its base unread, and every table unread
  at once: offline only.
- Each landing's full gate, and the suites each slice touched:
  `test-equipment`, `test-equipment-tab`, `test-weapon-nulls`,
  `test-languages`, `test-lib` (315), `test-lair` (26 cases),
  `test-import-page-cache` (39) and `test-import-kinds` (553).

Not checked:

- An unavailable option on a multi-choice axis: pinning reached none.
- A Player seat. The template sheet and the lair section are Judge surfaces,
  and the item and character sheet tooltips were seen from the Judge seat
  only.
- A lair's sheet opened in the seconds before the importer's api lands: offline
  only, where the row carries no tooltip.
- Keyboard reach, a large type size and narrow widths.

To try (approved by the batch, not the owner; board
https://claude.ai/artifact/LLFNpYGaS9CiCSyksEjyYU):

- A container with no size: Items sidebar → the container → its sheet →
  Details tab → Capacity, and the same sheet's Contents tab.
- The same container carried: Actors sidebar → a character → its sheet →
  Equipment tab → the container's row.
- A weapon the grid has no row for: Items sidebar → the weapon → its sheet →
  Rolls tab (the attack row) and Details tab.
- The price ledger: Items sidebar → a silvered or masterwork item → its sheet
  → Details tab, on a world where those variations are not imported.
- A maneuver row: a carried weapon's Rolls tab with Special maneuvers on, on a
  world where the maneuver tables are not imported.
- A template: Actors sidebar → a template actor → its sheet → an axis. Pin
  another axis to mark an option.
- A lair: Actors sidebar → a lair place whose monster is not imported → its
  sheet → Contents tab → Lair → Monster.

### 2026-11-27, B18

Nine rows held under the claim `burn-B18`, lane B: the eight the map gave and
T-0936, which the batch registered. Built on `topic/defects-b18`, landed
through the branch tool's full gate (575688e3, b542b5ee, 16b71e94), walked
on `main`, and the topic closed. Nothing is pushed.

- Fixed, unreleased: T-0601, T-0910, T-0635 and T-0623 in 575688e3; T-0866
  and T-0936 in b542b5ee.
- T-0594: its row of four fixed in b542b5ee. Part (b) is a limit of one box
  by construction, and the lone-box line already asks for a second. Part (c)
  stays deferred: the batch measured a wider `HEX_SHAPE_LEAN` and kept 0.12
  (battlemap DECISIONS 2026-11-27). The entry point past the bound is a
  per-box "this box is one hex" control, battlemap ROADMAP row 11, which
  needs a design first.
- T-0593 stays deferred, re-measured (battlemap ROADMAP row 9).
- T-0782: not reproducible on a quiet node.
- One finding registered and claimed: T-0936 (a two-hex strip drawn first
  could set the hex under a hand's noise). It is fixed here because the lean
  measurement needed it; the lean was then kept anyway.
- The design board (https://claude.ai/artifact/7VM5ZyVJobBdytZwDSFMCn) was
  approved by the batch, item by item, not by the owner. Three built details
  differ from it. The chosen size button carries the chosen swatch's outline,
  not a tint. A held grid size's tooltip reads "Empty: {px} canvas px." with
  the held sentence, since "keeps the map at the size it is now" is false once
  held. The Map modes group is named by its caption alone.

Walked live on F-Test-2, lane B's node (linked, in step, nobody else
seated), through the capture driver on ports 9503 to 9505 from the Judge
seat, after 16b71e94 landed. Each run's boot line read "init, setup, ready
reached; no error in init, setup or ready", and the console recorder the
probe attached at install logged no error during any run.

- The palette: the caption "Brush paints"; both groups labelled by caption
  ids seeded from the part id; the layer tab square, with the burgundy band.
  The size buttons read 1 hex, 7 hexes and 19 hexes, and pressing 7 hexes
  set the radius and moved `aria-pressed`.
- Brush size, with real pointer events on the board: 7 of 7 hexes in one
  create; on the top row 5 of 7, exactly the 5 whose centres lie inside
  `sceneRect`; erase at 7 hexes cleared all 7 in one update; 19 of 19 in one
  update.
- Escape, a real key press over CDP: a brush armed from the toolbar went down
  and the toolbar rested at "off", with the palette on its disarmed hint and
  the Map modes window both still open. With the chat input (a
  contenteditable DIV) focused, the brush stayed armed.
- Map setup on a square family, samples drawn with real pointer drags: the
  corner rows, the map-cell and output chips (tooltip and spoken name), the
  three fields' empty figures and the across and down inputs carry their
  tooltip text, and the toolbar tools read Remove samples (`fa-xmark`) and
  Clear all samples. Clear all samples gave "Cleared 2 boxes · 3 corners ·
  scale bar. Map setup can restore them." and the Cleared line; Restore
  brought back the same six sample objects. After a second clear a new box
  took the line away, and a press with nothing left said "No samples to
  clear."

Deleted and kept:

- Kept: `battlemap/b18-brush`, a hex scene (pointy, odd rows, 100 px hexes),
  reused by this walk. Its recipe: battlemap TESTING, "Terrain painting",
  steps 8 and 9.
- Swept: the one terrain region the size walk painted
  (`Scene.UwSfO0LBdteIYuWk.Region.NNMk5g1THcUYT6o0`): removed 1, missing 0,
  refused 0.

Checked offline only:

- The hex fit: T-0866, T-0594's row of four and T-0936 at the fit's
  interface, 400 seeded draws per set, each with a failing-first test; the
  lean at 0.12, 0.2 and 0.25 over 448 layouts. Battlemap TESTING step 14d's
  new check is not walked.
- The scale-bar row's and the clamped warning's tooltips, in the panel suite.
  The footprint on the other three hex types, in the unit suite over a cube
  adjacency; live on one type only.
- Suites: `test-battlemap`, `test-battlemap-setup-plan` (108),
  `test-battlemap-panel`, `test-battlemap-controls`, and each landing's full
  gate.

Not checked:

- The tooltip manager's hover box: the text was read from the DOM.
- A Player seat: the palette and Map setup are Judge surfaces.
- Keyboard reach, a large type size and narrow widths of the palette and Map
  setup.
- Stale: the guide's palette screenshot
  (`docs/releases/v2026.11.14/battlemap-country-brush.png`) still shows the
  pills.

To try (approved by the batch, not the owner; board
https://claude.ai/artifact/7VM5ZyVJobBdytZwDSFMCn):

- The tabs and the brush size: Battlemap scene control → Country brush → the
  palette's Brush paints tabs and Brush size row, on a hex map.
- Escape with the brush armed: Battlemap scene control → Country brush, then
  Esc.
- Remove samples and Clear all samples: Battlemap scene control; then the
  Cleared line and Restore in Map setup (Battlemap scene control → Map setup).
- Map setup's tooltips: Battlemap scene control → Map setup → hover a corner
  row, a chip, an empty field.
- The caption over the modes: Battlemap scene control → Map modes.

### 2026-11-27, B16

Nine rows held under the claim `burn-B16`, lane C: T-0549 to T-0557. Each
fix was written in `main`'s tree and landed through the commit tool's full
gate. Nothing is pushed.

- Fixed, unreleased: all nine in 8eb5a2f9. This entry's commit holds the
  recipes and the corrected changelog path.
- Three findings registered as `new`:
  - T-0937: a lightless sense's reach that holds a value carries no tooltip,
    because only the shadowy kind's value is given one.
  - T-0939: the henchmen slander row leaves the influence window entirely
    while its penalty is unread, where a blank row with its page would stay.
    This is the only henchmen surface T-0557's sweep took; the badge keys it
    removed were both influence keys.
  - T-0940: two stale "no tooltip" steps in the equipment recipe, on B15's
    surfaces.
- The design board (https://claude.ai/artifact/QMFpKJDGPvzTXDU9KrPR8N) was
  approved by the batch, item by item, not by the owner.
- The walk corrected one fact. Worn & Wielded is drawn on the system's own
  character sheet, in its Inventory tab, and the module's sheet has no such
  section. The equipment fragment's location said Equipment tab and now says
  Inventory tab.

Walked live on lane C's node from the Judge seat, through the capture driver,
after 8eb5a2f9 had landed. The node was serving the tree through its link and
read in step, with nobody seated.

How the walk was run:

- Each figure was blanked in this client only, by registering every
  registry layer that held its table again as a copy without it. The
  original layers were registered again after each surface, and the figure
  read back present every time. An override at priority 30 could not stand
  in for two of the surfaces, because it reads as the Judge's own (equipment
  and influence TESTING now say so).
- Each check dispatched `pointerenter` to the element and read core's tooltip
  on that element. The text was compared with the string the page builds
  from the lang keys.
- 16 checks, 16 pass.

What each check saw:

- Stats tab, Vision: with the light table removed, the torch, lantern and
  candle rows were blank, and each label hovered the light page. A shadowy
  and a lightless character, each with its sense's radius removed, showed a
  blank reach, and both rows hovered that kind's own page.
- Stats tab, Training: an Armour Training ability with no step showed a blank
  line, and its label hovered the shipped page. No table was removed for this
  check.
- Training → Edit, with the weapon lists removed: no buttons, and one Printed
  groups caption hovering the three pages.
- Spell book sheet, Contents: with the capacity removed, the Pages title
  hovered the capacity's page.
- Weapon Finesse Dexterity row, with the finesse sizes removed: a weapon the
  grid knows hovered one page. An invented weapon with no size hovered two
  pages, joined.
- The system sheet's Inventory tab, Worn & Wielded: with the class-builder
  limits removed, the status line hovered the limits' page.
- Service tab, Share: with both shares removed, the label hovered both pages,
  joined by the split.
- Henchmen roster count line: with the limit removed, it hovered the limit's
  page. The template puts that one in `data-tooltip`, already localized.
- Influence window, Diplomacy: with the attitude table removed, the line under
  the ladder was blank and hovered the tone's page.
- The recorder was the driver's boot recorder, attached before the page's
  first script. It saw `init`, `setup` and `ready` reached with no error, and
  still none at the walk's end.

Deleted and kept:

- Kept: `b16/stats-char`, `b16/vision-shadowy`, `b16/vision-lightless`,
  `b16/finesse-char`, `b16/spellbook`, `b16/employer`,
  `henchmen/share-henchman`, `b16/influencer` and `b16/influence-target`. The
  walk script was the session's own and is not committed.
- Swept: nothing.

Checked offline only:

- Influence, an external mode's page: the unread typed row's tooltip, and the
  mode page citing the mode's page rather than the default tone's.
- The relationship line with the attitude table read: its figure, its origin,
  and the case where the page prints none.
- An Armour Training ability carrying its own recorded page.
- The weapon grid's page for a gridded weapon whose proficiency stays
  undecided.
- The landing's full gate (build:packs, validate, `npm test`, all exit 0) and
  the suites each slice touched:
  - `test-character-sheet` (107)
  - `test-weapon-shortcuts` (59)
  - `test-equipment` (OK; it prints no count)
  - `test-item-sheet` (64)
  - `test-armour-limits` (61)
  - `test-influence` (60)
  - `test-influence-bribe` (13)
  - `test-service-share-tip` (5)

Not checked:

- A Player seat: every tooltip was seen from the Judge seat only.
- Keyboard reach, a large type size and narrow widths.

Noted, not registered: the vision tab's Daylight and unlit rows read a
constant and carry no tooltip. That is left for the hygiene sweep's tooltips
lens.

To try (approved by the batch, not the owner; board
https://claude.ai/artifact/QMFpKJDGPvzTXDU9KrPR8N). Each is on a world where
the figure is not imported:

- Vision and Armour Training: Actors sidebar → a character → its sheet →
  Stats tab → Vision (a light's row, the dark sense's row), and Training (an
  Armour Training line).
- Printed groups: the same tab → Training → Edit.
- A spell book: Items sidebar → a spell book → its sheet → Contents tab →
  Pages.
- Weapon Finesse: Actors sidebar → a character → a melee weapon → its sheet →
  Effects tab → the Dexterity row.
- Armour limits: Actors sidebar → a character → the system's own character
  sheet → Inventory tab → Worn & Wielded.
- A hireling's Share: Actors sidebar → a hireling → its sheet → Service tab →
  Share.
- The henchmen limit: an employer's sheet → Followers tab → Roster →
  Henchmen.
- The relationship line: a character's sheet → the Roll Influence button in
  its header → the line under the attitude ladder.

### 2026-11-27, B19

Eleven rows held under the claim `burn-B19`, lane B on F-Test-2: the ten the
map gave and T-0938, which the batch registered and fixed. Written in
`main`'s tree; no topic opened. Two commits landed through the commit
tool's full gate: d97d9630 (build:packs 3 s, validate 208 s, test 279 s) and
258b311a (2 s, 143 s, 206 s). Nothing is pushed.

- Fixed, unreleased: T-0938 in d97d9630, a tool change. The release smoke
  walk now builds the town, hex scene, party, party token and formation it
  reads, under `lib/window-*` markers, and takes the window that the import
  manager's menu raises. Without it the walk errored on a test node's fresh
  world (79 pass, 8 fail), and a node is where B21's smoke walk runs.
- Fixed, unreleased: T-0739 in 258b311a. The primary GM's item hook found the
  edited actor's tokens by reading every token's actor, which builds a
  synthetic actor for every unlinked token in the world on the first item
  edit after a page loads. It now matches on the stored actor id.
- Not reproducible on a quiet node: T-0570, T-0784, T-0808, T-0758 and
  T-0529. Each red had been seen in the one shared world, beside another
  lane.
- False report: T-0537. Its reds counted controls folded in a closed
  disclosure as lost. b609e5d5 (2026-11-26) opens them before measuring, and
  this batch's rerun settled it. T-0759: its four checks were run; three
  passed and the fourth is T-0942.
- Wontfix: T-0736, as the owner ruled (no code change; a repair covers it).
  Its recipe walked: leave and restore behave, and after restore the next
  repair finds the character unchanged. The rewrite answer does not, which is
  T-0950.
- Deferred: T-0528, measured (below). Its largest share is a canvas frame
  callback (pixi), not traced into any module's ticker. Its second is the
  library warm's whole Item load, which the library-index-reads plan's phase
  2 removes and which the map bars this batch from touching.
- Findings registered `new` for B21: T-0942, T-0949 and T-0950.
- No design board: no row changed what a user sees.

Walked live on F-Test-2 (lane B's node, linked; nobody else seated; capture
ports 9503 to 9505). The walks held the landing lease, so no landing moved the
tree mid-run. Every boot line read "init, setup, ready reached; no error in
init, setup or ready".

- window-contract: 251 pass, 0 fail, twice on `main`'s tree before the land.
  The second run had six shelf journals kept, so Manage imports held six
  shelf rows in a closed disclosure; at 740×300 all 50 of its controls stayed
  reachable.
- Parked walks, from `parked/unjustified-checks`, run untracked against the
  current driver:
  - follower-card 58/0;
  - formation-column 119/0;
  - formation-day 322 pass, 24 fail: its day-change checks passed, and the
    rest are T-0949;
  - henchmen 156 pass, 2 fail. The one red check (section 10, a new group's
    `isNew` read as true) is walk drift: T-0749 clears that flag on the
    module's sub-types by design;
  - importer-repair-pregen 16 pass, 3 fail. All three come from the rewrite
    answer (T-0950), and no console error appeared on the GM seat from the
    first repair on (recorder armed before the page's first script).
- T-0759's four checks ran on the spare F-Test-4, borrowed 20:44 to 21:05,
  with one relaunch and nobody seated. They covered the manifest's 14.2.0
  minimum after a relaunch, a drag of a goods row by its name on the system's
  sheet, module markup inside the system's sheets, and the equip control on a
  stack's own item sheet, which failed (T-0942).
- Probes (`aia-tmp/b19`, not committed):
  - 192 generations from the 64 templates the world and its Actor packs
    hold. 16 came back casters; none had slots with the block off, and none
    had the block on with no spell.
  - A fresh Player page had about 10 s of long tasks in the first 12 s after
    `ready`. Long-animation-frame entry points attribute them to the canvas's
    first frame (5.2 to 6.0 s), a socket message ending as the warm's whole
    Item shelf load returns (3,522 documents; 2.5 to 3.5 s), and a core timer
    (0.9 to 1.4 s).
  - On the GM seat the first unequip took 1.5 to 2.3 s; the next took 66 to
    92 ms. Made 48 s after `ready`, it still took 1,751 ms, so it was not
    the load window. A CPU profile put 1,315 ms of it in
    `lib/token-sync.mjs`, reading every token's actor (T-0739).
  - With 258b311a served, the first unequip took 89 ms and token sync left
    the profile. Over the world's 80 scenes and 418 tokens (417 unlinked),
    the new match picked the same tokens as the old for all 411 actors, and
    every synthetic actor's id equals its token's actor id.

Deleted and kept:

- Kept on F-Test-2:
  - the window walk's `lib/window-*` fixtures, among them T-0938's four
    (`lib/window-town`, `lib/window-hex-scene`, `lib/window-party`,
    `lib/window-party-token`) and the formation record tied to the party;
  - `b19/shelf-ax1`, `-ax2`, `-ax3`, `-axc`, `-cat` and `-tt`, shelf journals
    of one page each;
  - `b19/sheet-redraw`, a character holding one weapon;
  - what the five parked walks keep under their own markers.
- Kept on F-Test-4: T-0759's `b19/*` fixtures, among them `b19/stack-actor`
  and `b19/veto-actor`.
- Swept, by tracked uuid: the repertoire probes' generated actors, 3 then
  192 removed, 0 missing, 0 refused. Each walk swept its own tracked
  documents in its teardown.

Checked offline only:

- Both landings' full gates, and `test-lib` (316 passed) for T-0739, whose
  new case fails on the old match.

Not checked:

- T-0942, T-0949 and T-0950 are registered, not fixed.
- Untraced: the canvas's 5 s first frame, into any module's ticker; and the
  system sheet's double draw per update (130 to 170 ms apart).
- A Player seat's first unequip. The hook T-0739 fixed syncs tokens on the
  primary GM only, so the 3.3 s the library-index-reads census records for a
  Player has another cause.
- The parked walks' own drift: henchmen's section 10 expectation and
  formation-day's 24 failures stay on the parked branch.
- Keyboard reach, a large type size and narrow widths: no window changed.

To try: nothing was built on the batch's own approval, since no row changed
what a user sees.

### 2026-11-27, B17

Nine rows held under the claim `burn-B17`, lane A on F-Test-1. Written in
`main`'s tree; no topic opened. Two commits landed through the commit tool's
full gate: cbcd1788 (build:packs 5 s, test 254 s, validate 422 s) and
2cdff718 (2 s, 235 s, 422 s). Nothing is pushed.

- Fixed, unreleased, in cbcd1788: T-0865 and T-0850.
  - T-0865: a market's venture, extended-search and import writes run on one
    writer, in order. While a GM is connected they are relayed to that GM's
    client.
  - T-0850: beastman gear holds references to the equipment row's figures and
    resolves them at the swig and the hit, so a Judge's edit or a re-import
    reaches gear that was already generated.
- Fixed, unreleased, in 2cdff718: T-0643, T-0807, T-0854, T-0681 and T-0893.
  - T-0893: a condition can put a failure throw on a cast. The die and the
    band come from the conditions import. The recipes are in
    `importer/books/rr/`, so the silo gate's book-roles baseline did not
    grow. lib's apiVersion is now 104.
  - T-0854: the level-only henchman kind follows Foundry's permissions. The
    owner's words of 2026-11-27 supersede in part the 2026-11-25 henchmen
    ruling.
- Docs only, in 2cdff718: T-0731, measured over a full import, with nothing
  to change. Influence's MODEL and DECISIONS record why its kind reader stays.
- Released before this batch: T-0901. Its slice shipped in 09d7c239
  (v2026.11.26), and the kept walk confirmed it.
- Findings registered `new` for B21: T-0945 (market writes still outside the
  write chain) and T-0951 (the vendored design system's rules with no caps
  seam).
- Design choices made inside fixes, and how each meets the three principles:
  - The failure figures are imported slots that a Judge can override in the
    Ruledata Browser. With nothing imported, the row is blank and carries its
    page reference.
  - Each casting figure's tooltip names its parts. A typed maximum is marked
    as typed and names the class's figure it replaced.

Walked live on F-Test-1 (lane A's node; nobody else seated; capture ports
9483 to 9485):

- T-0901: magic-spell-die, 30 pass, 0 fail, GM and Player seats, no console
  error on either.
- T-0865: probe 8/8 on the GM, Player and Assistant GM seats. The unchained
  control write lost one write, as reported, and the chained writes all
  landed in order.
- T-0850: probe 5/5, then lib-aura-swig 102 pass, 0 fail.
- T-0731: the measure ran over the node's full import (1,982 actors).
- T-0893: probe 40/40 on the GM and Player seats, no console error. The
  conditions import ran from the staged book, and the die and band it read
  equal the page's. That comparison was done locally and is not recorded
  here.
- T-0643: probe 2/2 on the GM seat. T-0807: probe 5/5 on the GM seat; the
  data and the drawn tab agree.
- T-0681: GM seat, character sheet. Under System style the seamed labels draw
  in the body face. Under Book style they keep the display face.
  `--acks-font-display` resolves to core's `--font-h1` under System style, so
  headings keep Foundry's heading face.
- T-0854: henchmen-owner-controls 45/45, then a Player-seat probe 10/10. The
  probe covered a blank level refused with nothing posted, and the Player's
  level-only post for its own character naming the employer and charging its
  purse. Its only console lines were the notices' own echoes.

Deleted and kept:

- Kept on F-Test-1: `magic/fail-class`, `magic/fail-caster`,
  `magic/fail-divine`, `magic/fail-arcane`, `classes/ladder-class`,
  `classes/ladder-caster`, `character-sheet/levels-class`,
  `character-sheet/levels-caster` with its three spells, and
  `markets/b17-relay-probe`.
- The world's conditions document was re-imported from the staged book.
- `henchmen/owner-market` keeps one closed posting from the probe.
  `henchmen/owner-employer`'s purse was funded by the mint and then sunk back
  to its starting figure.
- Swept, by tracked uuid: each probe's cards (the T-0854 probe's one card: 1
  removed, 0 missing, 0 refused).

Checked offline only:

- Both landings' full gates.
- For the move of the conditions recipes: `check-silos` ok,
  `test-conditions-binding` 295, and `test-recipe-pages` 3698 against the
  staged books.

Not checked:

- T-0893: concentration still ends before the throw. The condition's end on
  prayer or study is unbuilt (`docs/lib/ROADMAP.md`).
- T-0681: the vendored rules (T-0951).
- T-0945 and T-0951 are registered, not fixed.
- The generated site reference's architecture page was already stale before
  this batch and was not regenerated.
- Keyboard reach, a large type size and narrow widths. No window's layout
  changed. The batch added one card row, some tooltips, and an option that a
  Player's search window now shows.

To try, each built on the batch's own approval from the board
<https://claude.ai/artifact/MZDeaNcY7kf4eaiYadrBRo>:

- A cast by a Disfavored caster (a divine spell) or a Forgetful caster (an
  arcane spell), with the conditions import run: the cast's card in the Chat
  tab gains a "Failure throw" row. Hover it for the throw's parts.
- The system's character sheet, the casting strip under the class field:
  hover a capacity-only tradition's figure.
- The module's character sheet, Magic tab, for a class with levels-mode
  slots: hover a level's Slots count. Type a maximum over the class's figure
  and it is marked as typed.
- A place's sheet, Post a search window, seated as a Player who owns a
  character there: "Henchmen by level" is offered, and posting it charges
  that character's purse.
- `Settings tab → Game Settings → ACKS II — Extras → ACKS look` set to
  System style: the module's labels drawn in the display face take
  Foundry's body face.

### 2026-11-27, B20

Nine rows held under the claim `burn-B20`, lane C on F-Test-3: the eight the
map gave, and T-0943, which the batch registered and fixed. Written in
`main`'s tree; no topic opened. Eight commits landed through the commit tool;
the seven that touch runtime passed its full gate (validate 120 to 208 s, test
191 to 287 s), and the docs commit took no gate. Nothing is pushed. The
module clock's design was ruled by an architect read before the first edit.
That ruling holds both clocks for T-0848 and measures first for T-0870.

- Fixed, unreleased: T-0848, in four commits. 3b70b0ca: a press on a subject
  in a started fight writes lib's turn-life beside `dueAt`, and the fight's
  end moves what is left onto the clock. f224531e: a record written before
  the fight takes the turn-life at the subject's first turn. 01be8c4b: the
  "In reach of" strip reads rounds while the fight is live (design board
  approved by the batch). 7aa2562c: the docs.
- Fixed, unreleased: T-0870 in 93e68ab2 and 998ef64c, docs in 7aa2562c. The
  clock listeners built every unlinked token's actor at a page's first
  advance; lib's new `actorsHolding` builds one only where a record stands.
  The first advance in a fight went from 1765.5 ms, building 414 actors, to
  34.8 ms. The 25 actors still built that time came from T-0943's writes.
  Measured again after T-0943's fix: 62.6 ms, with 1.8 s of long tasks
  against 5.4 s before, and 27 places written by the markets' import sweep
  (T-0953).
- Fixed, unreleased: T-0943 in 173bf002. A market anchored at the clock's
  start read as never rolled, so every advance in a world's first calendar
  month re-rolled every market.
- Fixed, unreleased: T-0872 in d47700e5. A lord's sheet reads its roster
  once per render, through the render's memo. Its roster reads fell from
  about 8 to 2 per render, and the render time did not move beyond noise.
- Released already: T-0535 (v2026.11.27). The bestiary's rebuild measured
  149.2 s against 77 to 113 minutes on 2026-11-13; the curing commit is not
  identified. T-0811 (v2026.11.26): a second Deal took 2027.5 ms against
  5635.7.
- Docs only: T-0810. The committed walks poll for the api, and the importer
  recipe records that.
- Deferred, re-timed and no longer plainly bad: T-0869 (glyph pass 5.2 ms
  with 3602 chat messages) and T-0871 (12-row org chart 53.8 ms).
- Findings registered `new` for B21: T-0944, T-0946, T-0947, T-0948,
  T-0952 and T-0953. T-0953 came from the last measurement: the markets'
  import sweep writes every market place at every forward advance. T-0952 came from the walk: lib begins no turn on the step from no
  current combatant to turn 0, which a `nextTurn()` at round 0 produces. It
  was reached by script; whether the tracker offers a Next at round 0 is
  unchecked.
- Docs refreshed by the change: lib TESTING's T10 steps 6 and 7 and the
  monsters guide's strip line, which read turns where a fight now reads
  rounds.

Walked live on F-Test-3 (lane C's node, linked and in step; nobody else
seated; capture ports 9513 to 9515). Every boot line read "init, setup, ready
reached; no error in init, setup or ready".

- T-0848's recipe, lib TESTING "A timed record on a combatant counts its
  subject's turns": 13 of 13 on the fourth run. The first runs failed on the
  walk's own driving, which the recipe's drive mechanics now record: the
  system's Begin is a surprise dialog, and initiative resets at every round.
  The sweep removed 3 records; 2 records and the combat read as missing,
  lifted by the run itself. Its records were written through the press's own
  builders (`immunityRecordData`, `fightTurnLife`), not by a press. The two
  fields the press finds the fight by were read on real documents.
- T-0943: three advances at world time 180 to 360 on 27 places wrote no
  market. Before the fix, each advance wrote 25. No card posted either, but
  slavery is off on the node, so that proves nothing about the card.
- T-0870: the perf leads before and after S1 and S2, on 414 and 416 unlinked
  tokens with a fight of 20 begun.
- T-0872's sheet render with 20 henchmen, T-0535's bestiary rebuild, and
  T-0811, T-0869 and T-0871 re-timed.
- Leavings: the system's `nextRound` posts a round-start card at every round,
  and the five clock-walk runs left 32 of them, none tracked. They were listed
  by id, minute and seat and deleted by that list: 32 removed, none missing.
  The subject holds no record of the runs, and no combat stands on the scene.

Checked offline only:
- T-0848's press: its fight resolver and its three writes (test-item-run);
- the strip's rounds figure (test-item-run-strip, test-item-run-cards).
  Walking the press or the strip needs the aura-reach fixture chain;
- T-0943's month turn, its first contact and its slave-market card
  (test-market-anchor). Walking the month turn would move the node's clock
  out of its first month for good, and its only unrolled places have no
  market class.

Not checked:
- a party fight, where formation moves the clock each round, for T-0848;
- the second roster read that T-0872's commit message missed;
- the edge T-0943's implementer named. A posting made at world time 0 on a
  never-rolled place whose month rolls no segment writes no anchor, and its
  market reads as never rolled until `processLocation` logs its month.

To try:
- the strip in a live fight, from an item reach's aura over a subject that
  failed or passed its save;
- T-0952's fix in lib's turn edges;
- T-0944, the same zero-as-unset reading in the markets.

### 2026-11-28, B21

Ten rows held under the claim `burn-B21`, lane C on F-Test-3: ten of the 37
defect rows open at its start, being T-0932 and rows B17, B19 and B20
registered. Written in `main`'s tree; no topic opened. Four commits landed
through the commit tool; the three that touch runtime passed its full gate
(validate 119 to 149 s, test 193 to 224 s), and the docs commit took no gate.
Nothing is pushed. No row went to an architect first; the two calls made
inside the fixes are the batch's, below.

- Fixed, unreleased, in 12b8f8ba:
  - T-0942: a stack of weapons' own item sheet draws the split control where
    the stack can split, so its equip no longer equips the whole stack.
  - T-0952: Next at a round's opening with no current combatant begins the
    turn it lands on, and the status tracker ends the round's turns once.
  - T-0948: a condition with turns and no clock end takes a clock end from
    the turns it still counts when its fight is deleted. Lib DECISIONS
    qualifies T-0848.
  - T-0944: an unset till refreshes in a world's first month.
  - T-0953: a market sweep that resolved nothing writes no place, and a
    posting made at time 0 keeps its time.
  - T-0950: a repaired pregen's rewrite stamps the live actor, not a copy
    read apart from the pack's cached one.
- Fixed, unreleased, in f0bdc448:
  - T-0946: a spell's condition record whose turn end names a begun fight
    that still holds the bearer is ended by the turns, not the world clock,
    so a party fight's round step no longer lifts a next-turn condition
    before the bearer's turn. When the fight is deleted or the combatant
    leaves, the turns left become a clock end: the sooner of that and the
    end the record carries. Magic DECISIONS supersedes the 2026-11-17 race
    in part, and three cast-card tooltips say which end governs.
  - T-0947: the seal sweep at ready waits until the window knows it leads its
    seat, so a fresh primary-GM load ends a stamp whose cast is gone.
- Fixed, unreleased, in 83b3f2c1: T-0945. A purchase, a sale, an import
  order, a commission and an item search's creation and cancel run on the
  market's write chain, and their seat entry points relay to the connected
  GM's client. Markets DECISIONS records it, with the henchmen writers still
  outside the chain.
- Docs only: T-0932 in 4a3520c9. A release's smoke walk runs on a test node
  while the machine file reserves the main server.
- Calls made inside the fixes:
  - T-0946: a record whose clock end passed during a party fight lifts at the
    fight's end, not after the turns left. The clock has run the record's
    whole span, and turns granted afresh would let a one-round record outlast
    it. Magic DECISIONS' new entry records the call.
  - T-0945: a waived monthly cap returns as `capWaived` and is told on the
    seat that asked, since the write may run on another client.
- Findings registered `new`, both in B23: T-0954, a repair rewrite of a
  monster or an adventure person may stamp a stale document (T-0950's cause
  on those paths); T-0955, henchmen hire and recruitment write a market's log
  outside the chain T-0945 built.
- Read and dropped: two more zero-as-unset readings in the markets, the last
  rolled month and a known entry's entered time, give the right answer at 0.

Walked live on F-Test-3 (lane C's node, linked and in step; nobody else
seated; capture ports 9513 to 9515). Every boot line read "init, setup, ready
reached; no error in init, setup or ready".

- T-0942: 5 of 5 on the kept `equipment/weapon-stack` fixture, a single
  weapon's sheet included.
- T-0944 and T-0953: 27 places, 6 with a till, in the node's first month. The
  first advance wrote the six tills' refresh time and nothing else; the next
  wrote no place. B20 measured 27 places written at every advance.
- T-0948 and T-0952: 7 of 7 on lib's turn-life steps, Next at round 0
  included.
- T-0950: 19 of 19 on the pregen repair, with the GM seat's recorder armed
  before the page's first script: no console error across four repairs.
- T-0946: 10 of 10. The party round step was played as a clock advance, not
  through formation.
- T-0947: 2 of 2. A fresh primary-GM load cleared a stamp naming a cast no
  record holds and put the door back closed.
- T-0945: 6 of 7 on a Player seat with socketlib active. Two searches asked
  together both stand with their log entries, two cancels asked together both
  land, and every write to the town was the GM user's. The seventh check was
  the walk's own error: it asserted `ok: false` where the engine answers
  `{error: "notYours"}`, which is the refusal.
- Leavings: the system's `nextRound` posted 4 round-start cards, and a failed
  first T-0946 run left a combat. All five were listed by id and minute and
  deleted by that list: 5 removed, none missing.
- Fixtures kept: `markets/b21-chain-town` and `markets/b21-chain-buyer`;
  reused: `lib/clock-lasts-*` and `equipment/weapon-stack`. The walks moved
  F-Test-3's world clock forward, past 2100 s.

Checked offline only:
- T-0945's purchase, sale and import-order paths, a commission, the relay and
  the `capWaived` notice (test-market-write-chain);
- T-0946's conversion when the combatant leaves a live fight
  (test-cast-expiry-fight);
- T-0947's race before the fix (test-cast-seal-ready). The live check proves
  only that a fresh load clears the stamp.

Not checked:
- formation's own round step in a party fight, for T-0946.

To try:
- the three cast-card tooltips on a cast made in a begun fight.

### 2026-11-28, B22

Ten rows held under the claim `2026-11-28 burn-B22`, lane C on F-Test-3:
its row of the map. The ten rows registered after B21 wrote the map, and
the eight B22 registered, went past it into B24, B25 and B26 (below).
Written in `main`'s tree; no topic opened. Four commits landed through the
commit tool, each through its full gate (validate 112 to 127 s, test 187 to
200 s). Nothing is pushed. An architect read T-0949 and T-0920 before any
edit. The batch approved one design board:
https://claude.ai/artifact/SP4GJVdLwL4g2MpFXTRA7e (the item sheet's Weather
block and Provides, and the camp's Vessels with found water).

- Fixed, unreleased, in 07ff1362:
  - T-0919: the Supplies press records which party it fed, on which day and
    how much of the day, so a second press that day lists the member as
    already fed and spends nothing. Another party's press reads the mark as
    nothing.
  - T-0922: End day deals a member the press part-fed only the rest of the
    day, and counts a member fed in full as fed.
- Fixed, unreleased, in 02fb21f8: T-0915. A price printed inside an
  equipment row's name band goes to the cost cell, so the item's name no
  longer carries it.
- Fixed, unreleased, in 07e0104e:
  - T-0914: an item's or armour's Details tab has a Weather block, "Keeps out
    the cold" (as it reads, yes, no). End day, the night's rest and the
    sheet's note read cover through one reader that matches whole words, so
    a word inside another word no longer counts.
  - T-0916: provisions are read from an item's name, import stamp or
    foraging only on type item; a declaration counts on any type. Formation
    DECISIONS records it.
  - T-0917: Provides always offers Game.
  - T-0921: found water leaves the camp's Vessels and Refill, and drinking
    it lowers its quantity. Formation DECISIONS supersedes part of T-0911's
    entry.
- Fixed, unreleased, in 1374abb7: T-0920. The day change plans every party's
  settle and writes the ledger once, with the watermark checked inside the
  lock, so a second Judge's press no longer loses a day to about 90 writes
  racing it. Formation DECISIONS records it.
- Not reproducible: T-0918. A Days per unit change reaches the item in 14 to
  16 ms and the sheet redraws in 49 to 63 ms on a quiet node.
- False report: T-0949. 23 of the parked formation-day walk's 24 red checks
  are the walk: six date cards by the server's clock (now T-0969), four
  expect the player seat's view from before the T-0792 rulings (now
  T-0970). The 24th, a second scroller on the party sheet, is T-0968.
- Calls made inside the fixes:
  - T-0915: a printed range prices at its last amount with a unit, the
    reading the tool already had.
  - T-0917: a hand-declared Game item with Days per unit blank stays blank,
    as every kind does.
  - T-0921: Left shows on found water while a part-day stands, so a stored
    figure keeps a control. The board had it hidden.
  - T-0916: the type gate above.
  - T-0920: one batched write. Rejected: stamping only on entering journey,
    relaying the writes, storing formations apart, a version check, spacing
    the writes, routing presses to the primary alone (DECISIONS lists why).
- Findings registered `new`: T-0968 to T-0975. T-0969 is in B24; the rest
  are in B25 and B26.
- Two ledger rows (T-0653, T-0677) carry extra unquoted fields. A
  `csv.DictWriter` rewrite of the ledger stops at the first of them and
  leaves the file cut short; B22's first close write did that and was
  restored from its backup at once. Write the ledger with `csv.writer` over
  raw rows, through a temp file.

Walked live on F-Test-3 (lane C's node, linked and in step; nobody else
seated; capture ports 9513 to 9515). Every boot line read "init, setup, ready
reached; no error in init, setup or ready".

- T-0919, T-0922, T-0914, T-0917, T-0921 and T-0918's timing: 29 of 29
  (`aia-tmp/live/20261128-b22-walk-2.log`). The first run died on an eval
  that returned a document and swept the fixtures it had built; the second
  sweeps only its own cards.
- T-0920 before the fix: two End day presses from the Assistant GM seat 8 s
  apart moved the day counter 4 to 5 and dropped a log row, while the GM
  seat wrote the ledger 182 times. After: 5 to 7 with both rows, 2 writes.
- T-0915: with the rulebook connected for the seat only, Reimport One Shelf
  → Equipment (Repair in place, 256 documents, 26 s) read the meal row
  without its price. The old entry stays beside it under its old id: T-0975.
  The world's cookbook item pack now holds that one more entry.
- T-0916: the 16 imported rations and vessels in the node's world packs are
  all type item.
- T-0949: the node's clock read 1944 ms behind the page's, and the party
  sheet's second scroller went from 634 px to 0 with `position: relative` on
  the active panel.
- Sweeps: 5, 2 and 2 cards removed, none missing or refused.
- Fixtures kept: `formation/b14-spend-a`, `formation/b14-spend-b`,
  `formation/b14-camp-party`, `formation/b22-day-party`,
  `formation/b22-day-a`.

Checked offline only:
- T-0915's price reading (test-gear-prices);
- T-0916's type gate and a declaration on a weapon (test-provisions);
- T-0920's single write per day and none on a re-fired day
  (test-formation-flows).

Not checked:
- Refill from a Player seat with found water in the pack;
- a weapon or armour declared as provisions, live.

To try:
- an item's or armour's Details tab, Weather → Keeps out the cold, then End
  day on a cold night;
- Provides → Game on a plain item;
- the camp's Vessels and Refill with found water carried.

### 2026-11-28, B24

- T-0930: 925356e6; walked on F-Test-1, character and monster sheet; a detached window not checked.
- T-0951: 925356e6; the roll button read on F-Test-1 in both styles.
- T-0913 T-0928 T-0929 T-0931 T-0941 T-0969: held by the owner's stop; nothing landed.

### 2026-11-28, B25

- T-0958: 8dc8f9b9; ten cards read on F-Test-4, the Judge's override included; board https://claude.ai/artifact/HvDP8oHNYX8FuYmi6833hw (approved by the batch).
- T-0962: 8dc8f9b9; the warning read on a party sheet on F-Test-4; same board.
- T-0965: 8dc8f9b9; Update Abilities on F-Test-4 filled all nine throws; a chat card's time line not checked.
- T-0974: 8dc8f9b9; the supplies, notes and turn cards read on F-Test-4.
- T-0956 T-0957 T-0963 T-0964 T-0966 T-0970: held by the owner's stop; nothing landed.
