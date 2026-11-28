# By This Axe gnosis batch: plan and results

In flight. When this work lands, its substance moves into MODEL, DECISIONS,
ROADMAP and TESTING, and this file is deleted in the same session that lands
it (`.claude/rules/docs-doctrine.md`).

- **Tree:** `topic/bta-gnosis`, in the worktree `foundryvtt-acks-extras.bta-gnosis`,
  opened with `acks-branch`. Each slice is built there, landed with
  `acks-branch land`, and walked on `main` before it is called built. This
  plan stays in `main`'s tree and is committed there.
- **Orchestrator:** the BtA batch session, a feature track outside the defect
  queue (burndown lanes table, row "BtA").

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

## Scope, in order

1. Magic 3c, "What remains": the `gnosisProse` figures, the spell's corruption
   kind with the register rows that author it, the `gnosis` procedure with its
   lang and recipe, the invocations' effect rows, the surfaces D1 to D8, and
   the two unwalked importer TESTING steps.
2. The importer ROADMAP's three By This Axe cleanups: the `gnosis` group and
   `GNOSIS_GRID_COLUMNS` move into `books/bta/table-recipes.mjs`; the
   compiler's `entry.book === "bta"` cell gap becomes a field on the book's
   typography; `centered` is tried on the two `boxed` recipes, and `boxed` is
   dropped if the cells match.
3. The classes ROADMAP row on a class power worth several ranks: the three By
   This Axe awards (excavator, machinist, sporecaster).

**Out of scope:**
- By This Axe automatons (vehicles ROADMAP, a crafting economy).
- The markets bracket and Charter duty, which ride a consumer not built yet.
- Anything from HFH or Annals of the North.
- Extemporaneous invocations, trinkets and talismans, which wait on parts 1b,
  4a and 2, as the magic ROADMAP says.

## The design canvas: my approval, item by item

The canvas is https://claude.ai/artifact/DyscmRWo2r7x3fpzbSRMZT. The magic
ROADMAP names version `1794984538-829c`; I reviewed version `1795830868-131e`,
the live one on 2026-11-27. I reviewed it against `ui-layout.md`,
`ui-tooltips.md` and the ACKS design system. The approval is the orchestrator's,
on the owner's standing word: "Unless it's a major judgement call, I'll just try
it and give feedback after testing". It is not the owner's.

Build notes that hold for every item:
- A label reads `var(--acks-caps)`, never a literal `uppercase`.
- Type is a ramp step.
- A hidden radio keeps a visible focus ring on its label.
- An icon-only press has an `aria-label`, and its tooltip is core's
  (`data-tooltip`), never `title`.
- Every figure carries a provenance tooltip: the page `citeOf` gives, the parts
  with the actor's own numbers, or "set by hand".
- No art is drawn. Glyphs come from the game-icons pack by path when that
  module is active, else from core's Font Awesome.

| Item | Ruling |
|---|---|
| D1 cast dialog | Approved with one correction. The invocation level stays the built select (MODEL, "The Invocation band"), not the canvas's number box. The implement bucket is the built `implementsBucket`. New: the pace radiogroup (glyph and word; each option's tooltip shows its imported row and page), the situational modifier marked as set by hand, and the parts list. |
| D2 cast card | Approved. The three sections are Invocation throw, Marks and Mishap. A mishap result is shown and never run. The Mortal Wounds press opens core's window. Undo and Revert follow the caster's ownership (T-0888), not "the Judge's Undo". |
| D3 strip, stigma | Approved. A stigma badge with its threshold and three static steps. The steps are a display split, not a book tier, and drop out under forced colours. A step control is drawn beside the badge. Who sees it: see "The one owner question" below. |
| D4 Purify confirm | Changed. Purify acts at once and posts a card naming the set held and the imported rest and rite times, with an Undo for the caster's owners. There is no confirm window. Why: a confirm is a gate the owner never asked for (2026-11-24, "owner can use the controls"), and a card leaves a record the Judge reads to move the clock. |
| D5 strip, corruption | Approved. The wound-owed mark carries a text name beside its colour, and the badge's tooltip names the parts. |
| D6 implement set on the item sheet | Approved. The group goes on the Durability tab: level, damage, effective level, imported cost and Reset damage. It appears on the imported implements item, on any item carrying the flag, and, as the entry point, through a "Make an implement set" press on any item a gnostic caster holds. |
| D7 spell Overview | Approved. One corruption select (None, Creates, Souls), drawn where a list's source is gnostic or the value is set. Its tooltip shows the multiplier and page, or the page alone. |
| D8 verdicts | Approved. Each line states the state and what to do. A Judge's line ends "…anyway". The page is in the tooltip. `noSetHighEnough` dedupes against the bucket's `noSetReaches`. |

### The one owner question

The canvas draws the stigma step (D3), the corruption step (D5) and Reset
damage (D6) for the Judge only. The 3c answer D says "the Judge's reset is how
a damaged set recovers". The owner's 2026-11-25 ruling says "follow foundry
permissions, don't invent new ones". These three presses are built behind one
predicate, which defaults to ownership of the actor or item. The question goes
to the owner with the canvas link.

## Slices

Each slice has its agent and model. A slice with a runtime surface carries a
`changelog.d/` fragment that says where the feature is found. No printed value,
book sentence or proper name goes into source, tests, briefs or commit
messages. Figures arrive through the importer, and test fixtures use invented
figures.

| # | Slice | Agent (why) | Walk |
|---|---|---|---|
| S1 | `books/bta/`: the `gnosis` group and `GNOSIS_GRID_COLUMNS` move, proven by a byte-identical dump of `TABLE_RECIPES.gnosis`. The `gnosisProse` tables (BTA pp. 121-123: stigma per failure, damage per botch, the two corruption multipliers, the rest and rite times) with `readGnosisProse` in `ceremony-tables.mjs`. The cell gap moves to `typography`. The `boxed`-to-`centered` trial. | `implementer` (scoped importer build from a fixed brief) | importer TESTING, "The gnostic tables", steps 1 to 4 plus the prose read |
| S2 | `SpellExtras.corruption` (`none`, `creates`, `souls`), the register rows that author it, and the D7 select | `implementer` | the imported invocation's Overview |
| S3 | The `gnosis` procedure (`cast-gnosis.mjs`): D1, D2 and D8, the un-mark mutators for revert, `lost` as a botch, the Mortal Wounds press, lang, and its recipe in magic TESTING | `architect` rules the seam mapping (read-only), then `implementer` builds | the new recipe; importer TESTING step 3 rewritten |
| S4 | D3, D4, D5 and D6 on the strip, the Purify card and the item sheet | `implementer` | the strip and the item sheet as a GM seat and a Player seat |
| S5 | The invocations' effect rows from the shelf's per-level matrix, using `from` locators and invocation-level gates | `scout` inventories the vocabulary gaps, `implementer` authors | a cast of each invocation at two levels |
| S6 | The three By This Axe class awards: a copy-count locator beside `from`, and the award writing that many rungs | `implementer` | import the three classes, then the award's ranks on a character |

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

**State, 2026-11-28.** S1, S2, S3, S4, S4b and S6 are built, landed and walked,
except the steps named under "Not walked" below. S5 is ruled, not built: the
owner answered Q1 (b), so S5a is built after S5c (below, "S5 ruling").
S5 is not built, and this file stays as its hand-over until S5 lands or is
dropped; everything else in it has moved into MODEL, DECISIONS, ROADMAP and
TESTING. `topic/bta-gnosis` stays open for S5 and is closed when S5 is
settled.

**Landed.** One land, `acks-branch land bta-gnosis`, fast-forwarded `main` from
`28e93163` to `469982d0`. The full gate ran green on that tip under the landing
lease. Nothing is pushed. The commits, oldest first:

| Sha | Slice |
|---|---|
| `32ca624b` | S1: By This Axe's own importer folder; the gnosis recipes move to `books/bta` |
| `6d5b240f` | S2: the corruption kind, its register rows, the Overview select (D7) |
| `efbc50da` | S1: the cell-gap glue width as a typography field |
| `75c6cca1` | S1: the gnosis prose figures and their reader |
| `cb72f18e` | S1: the silo baseline sheds the cell-gap entry |
| `6acef8b5` | S1: `boxed` dropped, its two recipes identical under `centered` |
| `1345bd99` | S6: a power worth several ranks grants every rank |
| `b2ff4ef0` | S3: the procedure's pure core |
| `71dd7f9b` | docs: award ranks and corruption kind into MODEL and DECISIONS |
| `5d10cc7c` | S3: the `gnosis` procedure on the cast seam (D1, D2, D8) |
| `78df16ff` | docs: the gnosis procedure |
| `d802df69` | S4: the strip's stigma and corruption, Purify, the item sheet's set (D3 to D6) |
| `ac21fedb`, `bff5ab99` | docs: who may press, and Purify's no-set split |
| `8506dc66` | test-classes: the capacity count after the ceremony section joined the strip |
| `8f8de0ac` | the lang root constants renamed `PREFIX`, so validate reads them as roots |
| `68a8fc99`, `469982d0` | S4b: the portrait's step and the sets list on the Magic tab, and its docs |

The slices before the landing were folded once on the unpushed topic under the
standing approval for wording fixes: `176b6aed` and `6c311e03` into `048fba10`
(identical tree), `4ca856ff` into `3d714146`, `2baed9e4` into `bbf3c8bf`. Two
syncs and the land then rebased every topic sha, so the table's shas are the
ones on `main`.

**Walked**, all on F-Test-4, the batch's lane, with main's tree served through
the node's link. Before each run the node was in step with the tree, nobody was
seated, and ports 9533 to 9535 were free. The node was restarted after the land
because `module.json` gained a stylesheet.

- Before the land: the two unwalked importer steps ("The gnostic tables" step
  4, BTA closed by a real reload; "By This Axe invocations" steps 1 to 3). All
  passed. Log: `aia-tmp/live/20261127-bta-unwalked.log`.
- After the land, a scratch walk covered:
  - magic TESTING's "The invocation throw", steps 1, 2 and 5 to 8;
  - "Stigma, corruption and the implement set", steps 1, 2, 4, 7, 8 and 11, the
    first half of step 5, and the GM's Purify from step 3;
  - importer TESTING's gnostic tables with the prose read, and the corruption
    select;
  - the three class awards.

  The first run passed 44 of 50 checks (log
  `aia-tmp/live/20261127-bta-landed.log`). Four failures were the walk's own
  checks:
  - a stylesheet probe that missed core's nested import;
  - a window probe defeated by core's minified window class;
  - the cost fact read at the wrong index;
  - an overlay read on a frame that has no overlay at step 0.

  The fifth was the corruption select on invocations imported before S2. A
  rebuild through the entry picker, with By This Axe open, wrote every kind
  under the same ids. The rerun passed 51 of 51 (log
  `aia-tmp/live/20261127-bta-landed-2.log`), with no console error on either
  seat after the recorders attached at `ready`. Every card the runs posted was
  swept by id: 6 and 6 removed, none missing, none refused. The fixtures were
  kept: `importer/bta-gnostic-caster`, `magic/gnosis-implements` and
  `magic/gnosis-plain-item`.
- The walk's award check was too wide. It bucketed rungs by their ref, so the
  classes' refless rungs passed as one repeated rung, and the world's three
  classes, imported before S6, held no repeated rung at all. A probe (log
  `aia-tmp/live/20261127-bta-s6-reset.log`) rebuilt the three classes through
  the entry picker with By This Axe open. Each then held several rungs of one
  proficiency at one level. Applying one class to a new fixture,
  `classes/bta-award-ranks`, granted one copy per rung, and a second grant
  added none. The same probe pressed Reset damage as the owning Player (step 9):
  damage 0, an empty log, the level kept.
- 2026-11-28, a second walk took the steps the first left (log
  `aia-tmp/live/20261128-bta-gaps.log`):
  - the throw recipe's steps 3, 4 and 10;
  - the strip recipe's step 3, the second half of step 5, and step 6;
  - the award ranks pressed through Class tab → Choose class, twice.

  It passed 29 of 31. Both failures were step 4 and neither was the module's:
  - the check wanted `p. <n>` where the pace row's imported citation reads
    `p.<n>`;
  - the recipe named a casting time in the dialog's footer. The built surface
    puts each pace's imported time on its own label. A pace slower than a round
    adds the long-cast finding, and the confirm reads Cast, since a long cast is
    never declared.

  A probe (log `aia-tmp/live/20261128-bta-pace.log`) passed 3 of 3: every pace
  label shows its time in and out of a fight; out of one no pace is blocked; in
  one only the first pace is free. The recipe's step 4 now says what the
  surface does. The run kept one new fixture, `magic/gnosis-world-set`, and
  swept its fight and two cards by id: 3 removed, none missing, none refused.
  No console error on either seat after the recorders attached at `ready`.
- Not walked:
  - the throw recipe's step 9. Every level the dialog offers has a grid row on
    this world, so the blank Target needs a world holding no import.
    `tools/test-cast-gnosis.mjs` checks the blank Target, its page-only
    tooltip and the findings offline. A GM's cast past the blank figure is not
    checked;
  - the strip recipe's step 10, which needs a world with nothing imported.
    `tools/test-ceremony-strip.mjs` checks the blank threshold and the blank
    cost offline. The Purify card's blank rest and rite are not checked;
  - the portrait's step on core's own character sheet, a `<div>` the overlay can
    draw on. The world opens characters on the module's sheet, so only the
    shared hook and its selector cover core's.

**Findings on the way.**
- F1, fixed in S3: a gnostic class set neither the spell switch nor a pool, so
  its character sheet drew no Magic tab (`snapshot.mjs` `castsByGnosis`).
- F2, not this batch's: one GM boot recorded a syntax error in a peer's file the
  node had caught mid-save; every script parsed a minute later.
- Reimport: a world that imported the invocations before S2, or the classes
  before S6, needs them reimported to carry the kind or the ranks. The changelog
  fragments say how, and the importer recipe's step 1 records it for the
  invocations.

**Owner question, settled 2026-11-28.** The stigma step, the corruption step
and Reset damage stay with any owner, as built. The owner's standing ruling on
Foundry permissions decides it (DECISIONS, "Stigma, corruption, Purify and the
implement set follow the owner of what they write", "Settled").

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
