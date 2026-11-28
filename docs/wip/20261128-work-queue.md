# Work queue (opened 2026-11-28)

The owner, 2026-11-28: "Then a fresh work batch can start picking up the
project work from hopefully a cleaner process."

The queue is the bug-intake ledger (`acks-bug-triage` §2, LOCAL-ONLY). Rows
that read `new` or `deferred` are the work. Rows that read `fixed-unreleased`
wait for a release, which the owner calls. The defect burn-down plan, its
batch map and its standby sessions are retired; the plan is in git history
at 857d6310.

## What a work session does

- Claims about ten rows on the ledger, re-reading it before each write.
- Fixes each row, an `implementer` per scoped fix with the owner's words in
  its brief. A check is written in scratch, run and deleted (`CLAUDE.md`,
  "Sizing the task"); the commit tool refuses a change that adds more checks
  and documents than product.
- Looks at the changed surface on a test node: no thrown error, and the
  observable the row names.
- Lands through `acks-commit`, then writes the row's status and sha.
- Ends with one report to the owner: rows done with their shas, rows left,
  and what there is to try and where it is. It writes no results file, wakes
  no session, cuts no release and pushes nothing unless the owner says.

## The batch, in order

Ordered by what unblocks most, then defects met in play, then features closest
to finished. Each session runs in the tree it names and lands through
`acks-commit` or `acks-branch`. "Done" is the row's observable seen on a test
node with no thrown error. A row's state is on the ledger.

Where a slice draws or changes a surface, its design step comes first
(`.claude/rules/ui-layout.md`).

| # | Session | Rows or slices | Files | Built by | Tree |
|---|---|---|---|---|---|
| 1 | Seats, lib and henchmen defects | T-0959, T-0960, T-0976, T-0978, T-0979, T-0982, T-0983, T-0984, T-0988, T-0989 | `lib/roll-audience`, `lib/conditions`, `lib/org*`, `lib/bundles-logic`, `henchmen`, `influence`, `character-sheet` | `implementer` per row; `architect` first on T-0959 (which seat whispers what) and T-0989 (reproduce, then rule) | `main` |
| 2 | Formation words and small fixes | T-0968, T-0980, T-0981, T-0985, T-0986, T-0987; dungeon U4, U18, U19 | `lang/en.json` formation root, `trap` sheet and zone, `formation-actions`, `walls` | `implementer`; the session reads each rewritten string itself (no gate sees a rule sentence) | `main` |
| 3 | Importer gear | T-0971, T-0972, T-0973, T-0977, T-0991, T-0992; T-0975 on its answer | `importer/gear-prices`, `adventure-maps`, `adventure-places`, the PDF import | `implementer` | `main` |
| 4 | Library reads, phase 2a | S5a, S5b-1, S5b-2, S6 and T-0925 (`docs/lib/wip/20261127-library-index-reads-plan.md`) | `lib/library`, abilities, scene-search, magic, classes readers | `implementer` per slice; briefs are written | `topic/library-index-reads` |
| 5 | Library reads, phase 2b | S7a to S7d | variations, classes, abilities and spells, the generation seam | `implementer` | same |
| 6 | Library reads, phase 2c | S8a to S8c, S9, S10 if its bar is met; closes T-0528 | cast claim, twins, castable register, the warm | `implementer` | same |
| 7 | Dungeon batch 3 | S26a to S26c on `main`, then S20a with S24a, S20b with S24b, S24c, S25a, S25b | `lib/typed-modifiers`, `formation/obstacles`, `crossing*`, `swimming`, `jumping`, the importer's formation binding | `implementer`; `architect` ruled S26 and briefed S20, S24, S25 (dungeon plan §12) and the three boards are approved | `main`, then a new `topic/dungeon-crossing` |
| 8 | Dungeon sheet, phase 3b | U5, U7 to U13, then U6 (`architect` reads the page's count, then builds) | party sheet templates, `formation-view`, `frame-view` | `implementer` | `main` |
| 9 | Formation printed values | dungeon §7 rows 8, 9, 10; the combat ratio where U13 left it; navigation failure band, `frontShift`, `weatherToll`, `ROLE_GEAR` (formation ROADMAP §6a) | `trap-rules`, `encounter-scaling`, `encounter-zone`, `district-zone`, `travel`, `weather`, `provision-day`, `constants`, the importer's formation windows | `implementer` by `acks-printed-value` | `main` |
| 10 | Beastman kits | S13, then S14 (canvas 2 approved), then the template sheet's picture (canvas 5 approved) | `monsters/kits`, `lib/apps/template-sheet`, a Kits window | `implementer` | `topic/beastman-kits` |
| 11 | The night and a day's rest | T-0051's two unblocked slices: the night refreshes castings, a day of rest restores hit points (formation ROADMAP, "The night") | `classes/casting`, `formation` rest, the importer's healing die | `implementer` | `topic/rest-recovery` |
| 12 | Generic ability throw on the turn plan | T-0487's `abilityThrow` slice (formation ROADMAP, the turn-plan rows) | `formation/turn-plan`, `abilities` | `implementer` | `topic/turn-plan-throw` |
| 13 | Adventure link on demand, base | T-0388 and T-0389: S0 to S3a (`docs/importer/wip/20261104-adventure-link-on-demand.md`) | `importer/adventure-*`, `scene-*` | `implementer`; S0 probes first and stops the session on a bad answer | `topic/adventure-link` |
| 14 | Gnosis invocations | S5c, then S5a (`docs/magic/wip/20261127-bta-gnosis-plan.md`) | `lib` effect field, magic plan, range, gate and relay readers | `architect`, then `implementer`; the design step stands before S5c | `topic/bta-gnosis` (sync first) |
| 15 | Monster page flow | "A monster whose entry runs past its first page" (importer ROADMAP), then the unclaimed Spoils blocks | `importer` flow reader and register | `architect` on the widening, then `implementer` | `topic/monster-flow` |

What each session is done when:

1. Each named row is at `fixed-unreleased` with its sha, and a Player seat has
   pressed the two whose surface is a seat's (T-0959, T-0979).
2. No string in the touched keys states a rule or a printed figure, and the
   party sheet's Wilderness panel draws one scrollbar.
3. The priced rows import with their printed name, price and weight, and a
   re-import adds nothing twice.
4. The readers named in the slice answer without loading the Item shelf.
5. As 4, for variations, classes and the generation seam.
6. The first cast after a cold load meets the plan's bar, and T-0528 closes.
7. Each slice's board is drawn as approved and its tooltips carry parts and page.
8. Every figure on the party sheet's dungeon tabs has its tooltip, and each
   refusal says why.
9. Each named field is blank with its page in the tooltip where nothing is
   imported, and reads the imported value where it is.
10. A kit drops on a group and its figures move, and the template sheet shows
    the actor's picture.
11. A night and a day of rest write what they restore, once a day, and blank
    figures restore nothing.
12. An ability's throw can be locked into a plan and resolves at its round.
13. A map can be taken out and restored by api with the same ids.
14. Entry 1 casts with its count and range bounded by level.
15. Each listed monster's imported text ends where its page entry ends.

**A check before any release.** 24 of the `fixed-unreleased` rows have had no
live look: T-0601, T-0848, T-0854, T-0866, T-0893, T-0908, T-0919, T-0921,
T-0922, T-0935, T-0936, T-0937, T-0939, T-0942 to T-0948, T-0951, T-0954,
T-0955, T-0961. A session with a `live-tester` walks them on a node when no
runtime slice is landing, and with them Hire as Group's officer command level
through its window and the followers level gate with nothing imported.

### Running at the same time

- 1, 2, 3 and 4 can run together. They share only `lang/en.json`. 2 and any
  other session that writes it lands one at a time.
- 7, 8, 9, 11 and 12 share the formation files and run one after another. 2
  comes first in that lane: it edits the same views.
- 4, 5 and 6 are one lane on one topic, in order. The library plan's phase 2
  prompt is one prompt for all three and names walks that are gone: this note's
  split and "What a work session does" govern over it. 10 starts after 1 (both
  write lib's organisation code); 13 and 15 can run beside 4 to 6.
- 3, 9 and 13 write the importer, so one waits for another's landing; 15
  follows 3.
- 6, 14 and 11 touch the casting code: 6 first, then 11, then 14.

### Waiting on an owner answer

| Work | Waits on |
|---|---|
| T-0975 | Q5 |
| S4 to S7 of the adventure link | Q4 |
| T-0051's rest prompt and camp night | Q2, Q3 |
| T-0487's harvest | Q6 |
| T-0967 | Q1 |
| T-0834 | Q9 |
| Session 10's S14, nested groups | Q15 |
| T-0393, T-0278, T-0432, T-0652, T-0286 | Q7 |
| Dungeon §7 rows 5 and 6 | Q10 |

### Left out

Held by measurement or cause not found: T-0593, T-0594, T-0729, T-0869, T-0871,
T-0926, T-0990. Wait on nothing: item grants as effects
(`docs/importer/wip/20261029-item-grants-as-effects-design.md`, seven slices
from lib's worn gate), the party sheet's phases 4 to 6, dungeon §7 row 7,
U17 (`architect` first), S21 to S23, S27 and S28, the vehicles, henchmen and classes printed values, and the
ownership rows: each a later session, by its ROADMAP row or plan. Tools, tests and documents are
in Q8, with the release preflight's recipe check, whose recipes are gone.

## The owner's questions

Answer with the letter. The first is recommended.

- **Q1, T-0967, the attack dialog.** May the module make the system's attack
  dialog follow the current target? A: yes, a wrap that re-reads the target,
  which a system change can break. B: no, it stays for the system.
- **Q2, T-0051, the rest prompt.** A: a prompt for each seat owning a member.
  B: one seat's Rest rests the party. C: no prompt.
- **Q3, T-0051, the camp night.** Who sleeps when an encounter comes? A:
  everyone from Make camp, on journeys and in cities only. B: each member's
  owner marks who is awake. C: nobody is marked and the Judge applies it.
- **Q4, adventure link (T-0388, T-0389).** With 1A an import makes no maps:
  organisations stay on the shelf, and a lair with a plate is not rolled until
  its map is taken out. A: keep 1A. B: an import also takes out plated lairs'
  maps. Blocks S4.
- **Q5, T-0975.** A gear row whose printed name a fix shortened has a new id.
  A: leave the old entry, as the standing rule on earlier-version data says. B:
  the repair removes it.
- **Q6, T-0487, harvest.** A: import the chapter-level figures now and the
  procedure after the monster audit. B: build it now. C: keep it deferred.
- **Q7, held feature rows.** T-0393 (beastman classes), T-0278 and T-0432
  (kept creatures), T-0652 (colourblind mode), T-0286 (Discord formatting, its
  bridge is parked). A: keep all held. B: name the ones to start. C: close.
- **Q8, thirteen tool, test, picture and document rows.** A: close T-0913, T-0957, T-0969
  and T-0970, whose files the prune deleted, and keep T-0688, T-0928, T-0929,
  T-0931, T-0941, T-0956, T-0963, T-0964 and T-0966 held. B: close all thirteen.
- **Q9, T-0834, paying a place without a sale.** Whose purse does it enter? A:
  the place's own till, pressed by any seat owning the place. B: the Judge
  alone presses. C: not built.
- **Q10, doors and the turn plan (BQ1).** A: formation registers key and
  lockpick. B: equipment extends its lock rules to wall doors and formation
  registers the activities. C: neither, and the row goes.
- **Q11, dungeon, the Player's drowning row (S13).** A: keep Rescuer, Sinks and
  Vulnerable shown. B: hide them as the board drew.
- **Q12, dungeon, the Rescuer list.** Mark a down, detached or busy member?
  A: yes, by a small board. B: no.
- **Q13, a thrown weapon from a stack that is not drawn.** A: spent, as built.
  B: divided off and marked thrown away.
- **Q14, `lib.legacyEffectKeys`.** A: remove it, as alpha data needs no bridge.
  B: keep it.
- **Q15, beastman S14.** Does a kit dropped on a group reach its nested groups?
  A: yes. B: the group alone.
- **Q16, the upstream reports.** File the five held reports? A: yes, all. B: no.
- **Q17, the smaller rulings** in `docs/ROADMAP.md` ("Open after the
  2026-11-17 bug sweep"), the dungeon plan (BQ2 to BQ5) and the magic ROADMAP
  (level 1 spells, Research presses). A: ask each when a session needs it. B:
  go through them now.

Q1 to Q4 block the most: Q4 four slices, Q2 and Q3 the camp work, Q1 a defect
met in every fight.

## Start prompt

"Read `CLAUDE.md` and `docs/wip/20261128-work-queue.md`. You are session N of
the batch: do its row and nothing else, in its tree, as 'What a work session
does' says."
