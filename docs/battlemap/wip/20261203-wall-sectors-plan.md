# Wall sectors: build plan (opened 2026-12-03)

The ruling is `../DECISIONS.md`, "2026-12-03 — A wall's sector is its own
colour on the Walls layer". The owner's words are quoted there; the design
around them is the architect's. This plan holds only what is not built.

**Tree:** `topic/wall-sectors`, opened by `acks-branch` before the first edit;
each slice is built there, landed, and walked on `main`. Slice 3 is a contract
with no surface and may land first. **Who:** a clean phase session on Opus runs
this plan as its own orchestrator, makes and reviews the board (slice 0) and
walks each landing: it reviews agent-written changes, which keeps Opus. Slices
1 to 3 take `implementer` (sonnet), with no model override: each is scoped and
its design is ruled. A slice that needs a
new design call stops and goes to `architect`. The live walk is the phase
session's own on the Browser pane or a scratch Playwright spec
(`E2E_DRAFT`), since `live-tester` recurses. Checks are written in scratch,
reported by their output and deleted.

## Slices

| # | Slice | Pass mark |
|---|---|---|
| 0 | `/design` board before slice 1 (`.claude/rules/ui-layout.md`): keys A to T in `keyColor` on core's black underlay beside core's eight category colours, at AX2's density; the Sector colours toggle; the wall sheet's Sector row with its swatch; the Set sector dialog. The phase session reviews it and approves it under its standing rules. | Approved; no sector tone reads as a core category colour; neighbouring letters distinct; the board fixes saturation and lightness. |
| 1 | **lib:** `color.mjs` `keyColor` and `keyOrdinal`; `patches/wall-tint.mjs` (the wrap, which always calls `wrapped()` first and replaces its result only for `normal`, so `WRAPPER` is its type (`docs/lib/DECISIONS.md`, 2026-11-26, T-0828); the `registerWallTint` seam, the `updateWall` redraw, `refreshWallTints`, a warning if the method is gone); installed in `lib/module.mjs`; `lib/README.md` rows. **battlemap:** `SECTOR_FLAG` in `constants.mjs`; `sectors.mjs` (`wallSector`, the tint, the client setting, the toggle tool with no `visible` key, the sheet row with no role test); wired in `battlemap/module.mjs`. `ACKS-BATTLEMAP` lang keys (`tools/lang-groups.mjs --fix`), `acks-extras-sector-*` styles on tokens, a changelog fragment naming "Walls scene control → Sector colours" and "the wall's configuration sheet → Sector". | Scratch: A to T at least 12° apart in hue, pairs under 20° apart differ in tone; the wrap returns core's colour for the seven other categories, every door state and the toggle off, and the sector colour for `normal` with it on; a set and an `unsetFlag` each refresh the line. Walk on `main`, Judge seat, a hand-drawn scene: set and clear through the row, recoloured without a reload; door, secret and terrain walls in a sector keep core's colours; the toggle repaints and survives a reload. Player seat: no Walls control, no error. Scale probe on a test node: 7,700 walls in 20 sectors, canvas draw within 10% of tints off, the toggle repaints in under 1 s. |
| 2 | `lib/wall-layers.mjs` `writeWallLayers(walls, key, value)`: one update, `ForcedReplacement` to set, `ForcedDeletion` to clear; README row. The Set sector… tool and its DialogV2 (a datalist of the scene's keys; the callback returns `false`, never nullish); lang keys; changelog fragment. | Box-select about 900 walls: one update, all recolour; clearing works; with nothing selected, a notice and core's preset unchanged. |
| 3 | `scene-binding.mjs` `wallSources`: a non-empty `sector` on a segment writes `flags[MODULE_ID][SECTOR_FLAG] = {key}`, inside the function only; its JSDoc and `importer/importing/adventure-maps.mjs`'s `walls` param say so. `tools/importer/write-contract.json` has no row for a core Wall's flag, so none is added. | Scratch: a tagged segment carries the flag, an untagged one no `flags` key; `tools/importer/test-wall-trace.mjs`'s `wallSources` cases pass; an AX1 walled recipe's `mapCreateData` byte-identical before and after. No walk: nothing emits a sector yet. |

## Who sets a sector at import

Not this plan. The map decoder's slice 7 (AX2 levels on one drawing) and the
AX1 backfill session only put `sector` on segments; neither edits
`wallSources`. The architect's recommendation for AX1, not a ruling: assign
sectors after the trace, from a recipe block beside `walls` (not inside it),
by each segment's midpoint inside a stated outline, so no saved trace is
re-keyed and the tracer's version stands.

## Open

- The palette's saturation and lightness: the board's (slice 0).
- Whether a Judge wants a legend, printed sector names, select-by-sector or a
  colour override: built only on the owner's ask.
