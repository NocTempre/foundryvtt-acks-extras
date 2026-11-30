# Dungeon close-out: the open work

Opened 2026-11-16. Cut 2026-11-29 to what is not built, after an audit against
the code found the rest built, dropped, or superseded by its own DECISIONS
entry. The owner's words that opened this work are in
`docs/formation/DECISIONS.md`, "2026-11-29 — The owner's words the dungeon plan
held". Built rows left this file; git history holds them.

Each slice is built on a topic branch named when it starts
(`.claude/rules/shared-tree.md`), walked on `main` after it lands, and reported
built only after that walk. `implementer` builds each slice; a slice that turns
up a design question goes to `architect` (`CLAUDE.md`, "Sizing the task"). A
runtime slice carries its `changelog.d/` fragment and its lang keys
(`.claude/rules/docs-doctrine.md`).

This file is deleted when the last open piece lands: its rulings move into
DECISIONS and its unbuilt rows into ROADMAP.

## 1. Mapping's secret throw

| # | Row | Kind and tree | Size | Blocked on | Walk |
|---|---|---|---|---|---|
| 7 | ROADMAP §1: Mapping's secret throw. `def.prof.mapping` carries no `rolls` spec, so a `kw:mapping` check would resolve no target; the importer half comes first (RR ch. 3, Mapping), then a Judge-only `PARTY_CHECKS` entry for mappers who can work (`mappersOf`). | new surface, topic | M | nothing | "The mapper", "The audit roll", a new step |
