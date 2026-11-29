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
| 3 | Importer gear | T-0971, T-0972, T-0973, T-0977, T-0991, T-0992 | `importer/gear-prices`, `adventure-maps`, `adventure-places`, the PDF import | `implementer` | `main` |
| 4 | Library reads, phase 2a | S5a, S5b-1, S5b-2, S6 and T-0925 (`docs/lib/wip/20261127-library-index-reads-plan.md`) | `lib/library`, abilities, scene-search, magic, classes readers | `implementer` per slice; briefs are written | `topic/library-index-reads` |
| 5 | Library reads, phase 2b | S7a to S7d | variations, classes, abilities and spells, the generation seam | `implementer` | same |
| 6 | Library reads, phase 2c | S8a to S8c, S9, S10 if its bar is met; closes T-0528 | cast claim, twins, castable register, the warm | `implementer` | same |
| 7 | Dungeon batch 3 | S20a with S24a, S20b with S24b, S24c, S25a, S25b | `lib/typed-modifiers`, `formation/obstacles`, `crossing*`, `swimming`, `jumping`, the importer's formation binding | `implementer`; `architect` briefed S20, S24, S25 (dungeon plan §12) and the three boards are approved | a new `topic/dungeon-crossing` |
| 8 | Dungeon sheet, phase 3b | U5, U7 to U13, then U6 (`architect` reads the page's count, then builds) | party sheet templates, `formation-view`, `frame-view` | `implementer` | `main` |
| 9 | Formation printed values | dungeon §7 rows 8, 9, 10; the combat ratio where U13 left it; navigation failure band, `frontShift`, `weatherToll`, `ROLE_GEAR` (formation ROADMAP §6a) | `trap-rules`, `encounter-scaling`, `encounter-zone`, `district-zone`, `travel`, `weather`, `provision-day`, `constants`, the importer's formation windows | `implementer` by `acks-printed-value` | `main` |
| 10 | Beastman kits | S13, then S14 (canvas 2 approved), then the template sheet's picture (canvas 5 approved) | `monsters/kits`, `lib/apps/template-sheet`, a Kits window | `implementer` | `topic/beastman-kits` |
| 11 | The night and a day's rest | T-0051's two unblocked slices: the night refreshes castings, a day of rest restores hit points (formation ROADMAP, "The night") | `classes/casting`, `formation` rest, the importer's healing die | `implementer` | `topic/rest-recovery` |
| 12 | Generic ability throw on the turn plan | T-0487's `abilityThrow` slice (formation ROADMAP, the turn-plan rows) | `formation/turn-plan`, `abilities` | `implementer` | `topic/turn-plan-throw` |
| 13 | Adventure link on demand, base | T-0388 and T-0389: S0 to S3a (`docs/importer/wip/20261104-adventure-link-on-demand.md`) | `importer/adventure-*`, `scene-*` | `implementer`; S0 probes first and stops the session on a bad answer | `topic/adventure-link` |
| 14 | Gnosis invocations | S5c, then S5a (`docs/magic/wip/20261127-bta-gnosis-plan.md`) | `lib` effect field, magic plan, range, gate and relay readers | `architect`, then `implementer`; the design step stands before S5c | `topic/bta-gnosis` (sync first) |
| 15 | Monster page flow | "A monster whose entry runs past its first page" (importer ROADMAP), then the unclaimed Spoils blocks | `importer` flow reader and register | `architect` on the widening, then `implementer` | `topic/monster-flow` |
| 16 | The attack dialog follows the target | T-0967 (answer 1) | the wrap of the system's attack dialog, beside the module dialogs' own target re-read | `architect` first on where the wrap lives and what breaks it, then `implementer` | `main` |
| 17 | Doors on the turn plan | dungeon §7 rows 5 and 6 (answer 10) | `formation/turn-plan`, a door reader | `implementer`; a new surface, so its design step first | `topic/turn-plan-doors`, in the formation lane after 12 |
| 18 | The Rescuer list's marks | answer 12 | `formation/crossing`, `formation-actions` | a board first, then `implementer` | `main`, in the formation lane after 8 |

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
16. The system's attack dialog rolls against the target current when it is
    pressed, and T-0967 is at `fixed-unreleased`.
17. A door within reach is a turn-plan choice, and a secret door is never
    listed to a Player.
18. A down, detached or busy member is marked in the Rescuer list as its board
    drew it.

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

### The owner's answers

Nothing in the batch waits on the owner. The owner, 2026-11-28, on Q4: "Yes,
keep 1A"; and to the other sixteen questions, each put with its options and
the first one recommended: "All recommended".

| Q | Ruled | Work it opens |
|---|---|---|
| 1 | The module wraps the system's attack dialog so it re-reads the target; a system change can break the wrap | session 16 |
| 2 | A rest prompt for each seat owning a member | T-0051's rest prompt, after session 11 |
| 3 | Everyone sleeps from Make camp, on journeys and in cities only | T-0051's camp night, after session 11 |
| 4 | An import makes no maps | S3b to S7 follow session 13, boards first |
| 5 | The old gear entry is left | none; T-0975 is `wontfix` |
| 6 | The chapter-level harvest figures are imported now, the procedure after the monster audit | T-0487's figures, after session 12 |
| 7 | T-0393, T-0278, T-0432, T-0652 and T-0286 stay held | none |
| 8 | T-0957, T-0969 and T-0970 are closed; the other tool, test and document rows stay held, T-0913 with them, since one of its two suites is still on `main` | none |
| 9 | The money enters the place's own till, pressed by any seat owning the place | none; Pay the house shipped in v2026.11.26 and T-0834 is `released` |
| 10 | Formation registers key and lockpick | session 17 |
| 11 | The Player's drowning row keeps Rescuer, Sinks and Vulnerable shown | none, as built |
| 12 | The Rescuer list marks a down, detached or busy member | session 18 |
| 13 | A thrown weapon from a stack that is not drawn is spent | none, as built |
| 14 | `lib.legacyEffectKeys` is removed | none; removed 2026-11-28 (`docs/lib/DECISIONS.md`) |
| 15 | A kit dropped on a group reaches its nested groups | session 10's S14 |
| 16 | The upstream reports are filed | none; all seven drafts were filed on 2026-11-25, as the system repository's issues 283 to 287, 289 and 290 |
| 17 | The smaller rulings are asked when a session needs each | none |


### Left out

Held by measurement or cause not found: T-0593, T-0594, T-0729, T-0869, T-0871,
T-0926, T-0990. Wait on nothing: item grants as effects
(`docs/importer/wip/20261029-item-grants-as-effects-design.md`, seven slices
from lib's worn gate), the party sheet's phases 4 to 6, dungeon §7 row 7,
U17 (`architect` first), S21 to S23, S27 and S28, the vehicles, henchmen and classes printed values, and the
ownership rows: each a later session, by its ROADMAP row or plan. Tools, tests and documents stay
held (answer 8).

## Start prompt

"Read `CLAUDE.md` and `docs/wip/20261128-work-queue.md`. You are session N of
the batch: do its row and nothing else, in its tree, as 'What a work session
does' says."
