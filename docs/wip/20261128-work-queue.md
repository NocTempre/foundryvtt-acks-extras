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

## Carried over

- The owner's four open questions on F2:
  `docs/formation/wip/20261128-feat-f2-plan.md`.
- The fixes landed on 2026-11-28 from T-0908 to T-0974 have had no live look.
- Feature batch F1 left two things unchecked: Hire as Group's officer command
  level through its window, and the followers level gate with nothing imported.
- T-0928, T-0929 and T-0941 hold work their ledger notes point at.
- `tools/test-class-registry.mjs` refused one landing and passes alone.
- `tools/release-preflight.mjs` check 2 still lists a recipe for each changed
  surface. None exists now; the check and its suite cases are to be removed.

## Start prompt

"Read `CLAUDE.md` and `docs/wip/20261128-work-queue.md`. Claim about ten `new`
or `deferred` rows on the ledger and work them as the note says."
