# Start context: load a rule when the work needs it

The owner, 2026-11-28, on moving the rule files that only some work needs out
of the always-loaded set: "Yes, plan it". Nothing below is built until the
owner says to build it.

## What this buys

Tokens read, and no wall-clock time. Every call re-reads what a session or an
agent started with: 45% of all context a session reads and 30% of an
implementer's (four days to 2026-11-28, 75 sessions, 510 implementers). What
made landings wait that day was the one landing lease and `validate`, and
neither is in this plan.

## Measured

`node aia-tmp/20261128-workflow-inspection/start.mjs <transcripts dir> <days>`
prints both figures every slice is held to: the characters of instruction
files attached before a transcript's first call, and that call's tokens.

| Starts | Instruction characters | First-call tokens (median) |
|---|---|---|
| A session | 96,050 | 112,644 |
| An `implementer` | 95,522 | 46,460 |

The same twelve files reach both, the memory index included. Characters, as
attached: `live-testing` 16,316, the memory index 16,778, `CLAUDE.md` 13,321,
`ip-doctrine` 10,483, `ui-layout` 9,240, `shared-tree` 8,531, the workspace's
two files 9,093, `docs-doctrine` 4,481, `ui-tooltips` 4,267, `rules-lookup`
2,309, `delegation` 2,107.

## Mechanism

A rule file whose frontmatter carries `paths:` (a list of globs) is not loaded
at start; it arrives when a file matching a glob is read, written or edited.
Probed here on 2026-11-28 in a `scout`: a scoped file of 17,832 characters was
absent at start and arrived whole after one Read of a matching file. The files
stay where they are, so no pointer at one moves.

## Slices

One concern to a commit, in `main`'s tree, each from a clean tree. A slice is
done when a fresh `implementer`'s instruction characters have dropped by the
file's size and an agent that reads a matching file shows the rule attached.

| # | Change | Reaches the work by | Characters off every start |
|---|---|---|---|
| 1 | `ui-layout` and `ui-tooltips` take `paths:` `templates/**` and `styles/**`; `CLAUDE.md` gains one line sending a change a user can see to `ui-layout.md`, "Design before build" | the globs, and that line for whoever writes the brief | 13,507 |
| 2 | `live-testing` takes `paths:` `tools/live/**` | the glob; `CLAUDE.md`, "Live testing", which already says to read it first; the `live-tester` definition, which says the same | 16,316 |
| 3 | `rules-lookup` and `delegation` take a glob over their own file; `CLAUDE.md` gains a pointer at `delegation.md` | the pointers (`rules-lookup` has one in "Layout") | 4,416 |
| 4 | The memory index: every line cut to its title and a hook of a few words; an entry goes only where what it names is gone | unchanged, each line still opens its file | about 9,000 |

After 1 to 3 an agent starts with about 61,000 instruction characters, after 4
about 52,000.

A fresh session on Sonnet does the four in order and reports the two figures
after each. The edits are a few lines apiece; a stronger model adds nothing.
A rule change reaches the next agent started, so each slice lands between a
build session's slices and that session is told.

## What would undo a slice

A session that drives a test node, or an agent that builds a window, with the
rule never attached and its procedure missed. One such miss is put right by a
pointer; a second makes the read a hook (`CLAUDE.md`, "Where a lesson lands").

## Left out

- `ip-doctrine`, `shared-tree` and `docs-doctrine` stay loaded at start: no
  gate stands behind them, and every agent that writes source works under all
  three.
- The workspace's two files are the owner's standards for every project.
- `omitClaudeMd` on `scout`: scouts read about one hundredth of what sessions
  do.
- A session's other 74,000 tokens are the app's prompt, its tool definitions
  and the skill listing. The listing, about 30,000 characters, is largely
  plugins this repo never uses, and is the owner's own setup: a plugin is
  turned off for one project with `claude plugin disable <name>@<marketplace>
  --scope local`. Not tried here, in the desktop app least of all.
