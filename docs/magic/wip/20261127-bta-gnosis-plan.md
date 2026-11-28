# By This Axe gnosis batch: what is left, S5

In flight: S1 to S4b and S6 are built and landed. When S5 lands its rulings move
into DECISIONS, its unbuilt rows into ROADMAP, and this file is deleted.

- **Tree:** `topic/bta-gnosis`, in the worktree `foundryvtt-acks-extras.bta-gnosis`,
  opened with `acks-branch`. Each slice is built there, landed with
  `acks-branch land`, and walked on `main` before it is called built. This
  plan stays in `main`'s tree and is committed there.

## The owner's word this batch builds on

The owner, 2026-11-27, while the defect queue runs: "See if you can closeout
some of the deferred work while waiting then. BtA batch?"

That lifts, for this batch, the owner's 2026-11-19 deferral of magic 3c
("BtA magic can get defered as simply needs more work later", magic DECISIONS,
"Gnosis and ceremony"). For example, the invocation throw (`resolveCeremony`)
has been a pure function read by no surface since 2026-11-19. Under this ruling
it gets a `gnosis` procedure on the cast seam. An earthforger's cast of an
invocation then opens the Invocation band with pace, implement set and
situational modifier, and posts the throw, marks and mishap sections on the
cast card.

## Walks

The local server is the owner's, so no walk runs there. A walk takes a node
that no lane holds and nobody is seated on (burndown lanes table, re-read
before each walk), with capture ports 9533, 9534 and 9535. Before each walk,
check that:
- `remote.mjs status <host>` reads in step;
- `/api/status` shows nobody seated;
- every capture port is free.

A runtime landing waits out a release window (exit 6) until the tag.

## Results

**State.** S5 is ruled, not built: the owner answered Q1 (b), so S5a is built
after S5c. `topic/bta-gnosis` stays open for S5 and is closed when S5 is
settled.

**Not walked.**
- A cast at a level with no grid row, which leaves the Target blank, and a
  GM's cast past the blank figure. Both need a world holding no import.
- The strip with nothing imported: the blank threshold, the blank cost, and
  the Purify card's blank rest and rite.
- The portrait's step on core's own character sheet. The world opens
  characters on the module's sheet, so only the shared hook covers core's.

**Hand-over: S5, the invocations' effect rows.** A scout checked the shelf's
per-level matrix (LOCAL-ONLY) against the spell-row vocabulary.
- Already present: the invocation-level gate, the invocation-level scale, pick
  groups and supersession by bounds.
- Seventeen gaps, among them:
  - a die scaled by level, and a step per so many levels;
  - an effect on a failed save only, and a save category per row;
  - a row's own duration and range;
  - wall geometry;
  - a hit-dice cutoff per row;
  - a summons' materials and a count from a roll;
  - the rules for an item an invocation makes;
  - damage multiplied by the defender's kind;
  - frequency and casting time per row;
  - placement along a path;
  - a corruption multiplier per invocation level.

Some of the matrix could be authored today as bounded fixed-dice rows. An
approximated partial set would resolve outcomes wrong, so S5 starts with an
`architect` ruling on the vocabulary, after which `implementer` authors the
rows. ROADMAP 3c, "What remains", carries the same row.

**S5 ruling, 2026-11-28** (`architect`, read-only; it read the shelf's matrix
and ran the shipping executor over the local copy, printing counts only).
- **What was checked.** All five invocations are registered: entries 1 to 5 of
  `register/bta/p129-p132-invocations.json`, none carrying `effects`. Every
  description holds four rising level markers for a locator to read.
- **A die that grows with invocation level is reuse.** `executor.mjs`
  `locateField` writes a ladder for `on: "invocationLevel"`. `cast-rows.mjs`
  `flattenAt` resolves it at the cast's level. `cast-instances.mjs` scales a
  bare die by it, and the relay reads the same rows. A missed rung leaves the
  count blank. A missed invocation bound drops the whole row, so bounded rows
  are the riskier shape. No register row uses an invocation ladder yet.
- **Description-only (the orchestrator's call).** Movement, geometry, placement,
  materials and a later entry into an area stay in the imported description,
  as they do for RR's spells. An effect the cast resolves for any spell is a
  row: damage, slaying, a summons, a modifier. The corruption multiplier per
  level is already built.
- **What each entry needs.**
  - Entry 1: reuse alone for its damage. Its exact count and reach need S5c.
  - Entry 2: a row's own duration, an item the invocation makes, and riders on
    its wielder.
  - Entry 3: a count from a roll for a summons, a frequency limit, and open
    readings.
  - Entry 4: S5c's Hit Dice bound and per-level step, an attack throw then a
    save on one row, an effect on a passed save, a recurring save whose pass
    restores what was taken, a Hit Dice pool summons, and open readings.
  - Entry 5: S5b for its blast; S5d for its wall, an option of the same pick
    group, so the entry waits for S5d.
- **Slices,** on `topic/bta-gnosis`:
  - **S5a** (`implementer`, register authoring only, no design step): entry 1's
    rows (a wall line, and one damage row with a located roll laddered on
    invocation level and its save), the spells cookbook recompiled book-scoped
    with the entry count unchanged, a new importer suite, and the recipes. Its
    walk: rebuild entry 1 through the entry picker, rig a successful throw, and
    cast below the ladder's second rung and at it. The damage formula is the
    stored roll times the stored rung, each target is offered its save, Apply
    writes, and a rigged failure posts no damage section.
  - **S5b** (`implementer`, import only, no runtime surface): an `until`
    switch on an invocation-level locator, and `meta.rowsWhole`, so an entry
    writes none of its rows when any one drops. Built with whichever of S5c
    and S5d first needs it.
  - **S5c** (`architect`, then `implementer`, design step): a row's own count,
    range and Hit Dice bound, and a step per so many levels. It touches lib's
    `effectField` and magic's plan, range, gate and relay readers.
  - **S5d** (`architect`, then `implementer`, design step): damage multiplied
    against a defender's kind; a kind the module has no key for is the
    Judge's case.
  - Entries 2 to 4 get no rows, and ROADMAP 3c names what each waits on.
- **Owner questions.**
  - **Q1, before S5a: may entry 1 ship with its printed count and range
    unchecked?** (a) Yes: a seat's own targets are the control. A Player can
    damage more creatures, or reach farther, than the level allows, unblocked.
    The range uses a target model the dialog does not measure, so no note says
    so. (b) No: hold entry 1 for S5c, and invocations keep the throw and the
    marks alone. The architect recommends (a). The strongest counter, MEDIUM,
    is answer B of "Gnosis and ceremony" (2026-11-18): skipping a printed
    procedure is a house rule by omission. Held for (a): that answer concerned
    the step deciding whether rows run at all, and (a) writes no wrong figure.
    **Answered (b), 2026-11-28:** the owner, "Hold it (b)" (magic DECISIONS,
    2026-11-28). S5a waits for S5c.
  - **Q2, at S5d:** entry 5's two readings the shelf marks ambiguous, decided
    with the page open.
  - **Q3, when entries 3 and 4 are scheduled:** their open readings, asked
    together.
- **Checked, not a defect.** The architect read magic MODEL ("Casting a
  spell") as promising a note when a target model has no range reading. The
  sentence covers a gap that cannot be measured, which `rangeVerdicts` reports
  as `unmeasured`. A model the range check never judges draws no note by
  design.
