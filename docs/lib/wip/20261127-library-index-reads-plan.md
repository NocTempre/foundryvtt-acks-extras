# Library reads off the index: what is left (wip)

S1 to S9 of this work are built; their rulings are lib DECISIONS 2026-11-28 and the rest is git history. One
slice is open, and this file is deleted when it lands or is dropped (`.claude/rules/docs-doctrine.md`, wip
lifecycle). The row it serves is `docs/lib/ROADMAP.md`, "Library reads off the index: the busy mark".

## S10. Busy mark

The bar, ruling 6 of the planning session of 2026-11-27: "build the busy mark only if, after S9, a wait a user
meets on a fresh page or after an idle is still at least 1,000 ms."

- **Measured.** The census of a test node with S8c landed and the Item warm already empty gave a first cast
  (the whole cast, not an isolated read) of 2.6 s on the GM seat and 1.7 s on a Player's, and 1,122 and 1,118
  documents held at ready+60 s. The bar is met by the cast's wait. The deal's
  `armsSeam` load and a first Actor index are not measured after S9: re-measure them with the first cast
  (the census is the untracked `tools/live/perf-leads.mjs`, written from `parked/unjustified-checks` and kept
  out of git through `.git/info/exclude`; the owner parked it, so it is never staged).
- **What it is.** A loading state on the surface that waits (the cast window, the deal), shown while a
  narrow read is in flight. It starts with `/design` (`.claude/rules/ui-layout.md`); the board is approved
  before any build, and the build session approves its own board.
- **Rulings it touches.** It supersedes lib DECISIONS 2026-09-02's rejected loading state, whose reason was a
  wait nothing had measured as visible; the entry names this measurement as its evidence. The redraw helper is
  not that entry's rejected "re-running the injection": it re-renders module windows, and the stat page awaits
  instead.
- **Tree and agent.** A feature, so `topic/<slug>` before the first edit; `implementer` builds from the
  approved board.
- **Dropped if** the owner reads 1.7 to 2.6 s as no stall worth a mark: delete this file and the ROADMAP row.
