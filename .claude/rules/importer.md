---
paths:
  - "scripts/importer/**"
  - "tools/importer/**"
  - "cookbook/**"
  - "register/**"
  - "docs/importer/**"
---
# Working in the importer (canonical)

The root `CLAUDE.md` governs; this page adds what a session working here must
not change on its own, and where sessions working here at the same time meet.
The subsystem's map is `docs/importer/README.md`. This page loads when a
session reads a file under the paths above.

## Ids that never change

- **Cookbook entry ids** (`def.<kind>.<slug>`) are a document's identity in
  every world that imported it: never renamed, never reused. A merged entry's
  id is recorded in `cookbook.merged`, never dropped
  (`docs/importer/DECISIONS-through-v11.14.5.md`, "A merged id is recorded,
  not discarded").
- **Book ids** are a promise that connecting that PDF unlocks something; one is
  retired only with what it unlocked.
- **The cookbook instruction set** is frozen per schema version
  (`docs/importer/COOKBOOK.md`); a new op is a new version.
- **Errata ids** are declared once in `docs/importer/ERRATA.md`.
- **Ticket ids** (`T-nnnn`) are minted only by
  `.claude/skills/acks-bug-triage/ledger.mjs`.

## How content is read

- **"Recipes are dumb but with full book knowledge."** A design is held to
  `docs/importer/PIPELINE.md`, "Governing principles", before it is approved. No
  entry is left out because a reader cannot take it: its spans are stated. New
  work has both stages, and an existing breach is not extended.
- **A map is worked out offline and replayed at import.** "The goal is not to
  interpret the map at runtime, the goal is to understand the map now to give
  the runtime simple instructions." The tools that work it out are in
  `tools/importer/` and only the traced answer stays off the repo.
  ESLint (`analysis/eslint.importer.config.mjs`) refuses a new picture reader
  under `scripts/importer/`.
- **Maps aim for** "best result, least seed clues, simplest codebase in that
  order". The map is turned square and its grid fitted before any wall is
  traced; a constructed map's walls are squared and snapped to the printed grid
  by default, a cave's are not, and a point turns it off where it is wrong. A
  base that replays comes before any polish.

## Contracts with the features

- **What the importer writes for each module type** is
  `tools/importer/write-contract.json`, held to the code by
  `tools/importer/check-write-contract.mjs` (validate). A field added to a type
  the importer creates, or a writer added or moved, edits that table in the
  same change.
- **Book-specific code** stays in its book's folder (the same ESLint rules), and
  a read of a book outside a source adapter is on `ratchet.jsonl`; both only shrink.
  The ratchet is just-in-time migration: a change that reaches a listed
  symbol does that row's whole migration, and nothing works around it (no
  waiver asked, no symbol left alone to dodge it, no wave waited for, no
  shape bent to the gate). Importer DECISIONS 2026-12-11.
- **A feature's helper** is imported from the feature, never copied here; a
  broken import name fails `npm run analyze`.

## Where parallel sessions meet

- `docs/importer/DECISIONS.md` and `ROADMAP.md`: append at the end, never edit
  a peer's entry; a rebase keeps both, `main`'s first.
- `cookbook/*.json` is generated: never hand-merged; take `main`'s side and
  rerun the compile.
- `lang/en.json`: this subsystem's keys are under `ACKS-IMPORTER` only, in
  that root's one block (`tools/lang-groups.mjs`).
- **Two repair sessions at once each take a topic branch.** A fix that spans
  more than one commit may take one (`.claude/rules/shared-tree.md`, "Written
  in `main`'s tree"); while another session is repairing the importer, take
  it, through `acks-branch`. A session on the owner's machine commits through
  `acks-commit` like any other, never by hand.
