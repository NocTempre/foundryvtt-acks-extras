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

## Before a release, and what is held

**A check before any release.** The rows the batch marked `fixed-unreleased` were
walked on test nodes 2026-11-28 (the ledger's notes), except in part: T-0848,
T-0866, T-0936, T-0943, T-0954, T-0959, T-0960, T-0973, T-0977, T-0985 and
T-0988. Not looked at for the library
reads: the PDF import's preview counts, a scroll or wand's spell row, the offer
card, the seal, the sacrifice victim and grog breakage.

**Held by the owner's answers (2026-11-28).** T-0393, T-0278, T-0432, T-0652 and
T-0286 stay held; T-0975 is `wontfix`; the tool, test and document rows stay held,
T-0913 with them; the harvest procedure waits for the monster audit; the smaller
rulings are asked when a session needs each.

## Left out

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
