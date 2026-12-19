# Documentation & comments doctrine (canonical)

## The documents

One question each — a repo's `docs/README.md` indexes its own. How a feature
works now is its code and the comments in it: no MODEL document and no
live-test recipe is kept (`docs/DECISIONS.md`, 2026-11-28).
**Nothing is stated in two places:** a fact lives at the deepest level where
it is entirely true, and rises only when a second sibling needs it (symbol →
file → feature → repo). A fact owned by one feature stays there and the
other points at it; a pointer is not duplication. A refusal by the line budget
is answered by deleting stale text: "link chains is a disapproved workaround".

- `docs/<feature>/DECISIONS.md` — dated: what was ruled, what was rejected,
  what it cost. Each entry opens `## YYYY-MM-DD — <title>`. Append-only; a
  superseded entry stays, its heading marked `— SUPERSEDED <date>` (or `IN
  PART`). **Superseding
  an entry less than 7 days old requires the new entry to name the new
  evidence** — what was learned that the original ruling did not know.
  Reversals stay possible; silent ones do not: a decision flipped twice in a
  week with no stated cause is the signature of deciding by mood. **The
  logs are rolled when the owner asks** (`tools/logs.mjs roll`; no release
  waits on it): `CHANGELOG.md` and each DECISIONS file, as the last
  release shipped them, become `<name>-through-v<version>.md` beside the live
  file, byte for byte, never edited again. The live DECISIONS opens with
  `## In force`, a row (date, title, link) per archived ruling that still
  governs; an archived ruling governs only while its row stands, and the entry
  that supersedes one removes or qualifies the row in the same change.
- `docs/<feature>/ROADMAP.md` — what is not built. A roll re-issues it: built
  rows go, the rest carry, under `Re-issued <date>.`
- `changelog.d/<YYYY-MM-DD>-<row-id or slug>.<upgrading|added|changed|removed|fixed>.md`
  — one changelog bullet, written with its change; the release compiles and
  deletes them (`tools/logs.mjs compile`), and nothing is written into
  `CHANGELOG.md` by hand before then.
- `docs/guides/<feature>.md` — user-facing how-to, where screenshots land
  when the owner asks for them. `docs/GALLERY.md` indexes them. **A guide step or a changelog
  bullet that names a control says where it is**, as a path from what Foundry
  itself shows: a sidebar tab, a scene control, a sheet, or
  `Settings tab → Game Settings → <module title> → <menu name>` (core 14's
  labels). A tab inside a window names the window. A guide states a window's
  path once and later mentions name the window; a changelog bullet carries
  the path itself, since it is read alone.
  **An instruction in a guide is a numbered step** in a form of
  `tools/e2e/guide-steps.mjs`, and the guide's spec in `tools/e2e/guides` walks it.
- `docs/<feature>/wip/` — in-flight audits/plans/proposals only. When the
  work lands, its rulings move into DECISIONS, its unbuilt rows into ROADMAP, and **the artifact is
  deleted in the same session** — a wip file that outlives its work reads as
  design intent when it is history. A plan carries no results (`CLAUDE.md`,
  "Sizing the task"). Nothing permanent is named AUDIT, PLAN or PROPOSAL.

**One feature-slug vocabulary**, shared by `docs/<feature>/`,
`docs/releases/v*/<slug>.png` and `docs/guides/<slug>.md`. Never "henchmen"
in one and "hirelings" in another.

None of `docs/` ships in `module.zip`.

## Comments and docstrings

- Comments explain **mechanics**: what this does, what it guards, why the
  shape is forced. Present tense, no dates, no attribution, no change history.
- **A docstring is short.** What the symbol does or returns, one or two
  sentences of contract for a caller, and one clause for a guard or a forced
  shape. The owner: "Still seeing tons of comments added in the code base". The
  commit tool holds new comment lines under `scripts/` to the code they come
  with (`acks-commit`).
- Intent, rulings and rejected alternatives → `DECISIONS.md`. Unbuilt work →
  `ROADMAP.md`. **No TODO/FIXME in source.**
- **A constraint stays in code; the incident that taught it goes to
  DECISIONS.** Write the guard as a present-tense rule ("never gate this
  on…"), not as the story of the day it broke.
- Never restate a ruling in a second file. State the local mechanic; the
  ruling lives once.
- Every exported symbol carries a docstring, including classes and
  non-obvious constants. Prose first. In a single-class file the file header
  *is* the class docstring — do not write both.
- **Every variable is typed.** The owner: "Full variable typing." A
  parameter, a return and a value the type check cannot infer carry a JSDoc
  type (`@param {T} name`, `@returns {T}`, `@type {T}`) in a file that opens
  with `// @ts-check`. The tag's description is written only where the name
  and the type do not say it. A line that only types is not counted against
  the comment limit (`acks-commit`).
- **Treat existing comments and docs as unverified.** They drift: a
  "deferred migration" that already happened, a referenced test file that
  does not exist, a resolved collision still described as open. Check the
  claim against the code before relying on or relocating it.
