# Rule tables as Foundry documents, and one source stamp

The owner, 2026-12-09: "Make rolled tables RollTables, starting with wounds.
Make non-rolled tables Tables where they can be viewed and edited. If that is
markdown in journal or a new "rolltable" that doesn't roll, want to
deduplicate how this data is stored and reuse Foundry UI"; "Upgrading roll
tables with more columns, data type validation, etc all within scope"; "This
can also be an opportunity to add a source id into these objects for
simplifying import/repair/source tracing etc"; "Extend this study to all
object types instead of the scattershop (deduplication effort)"; "Compendium
is intended for instanced data like an actor, equipment, ability, journal or
scene. It was a misuse to shelve rules there"; "Do it then".

A survey found no Foundry module (v13/v14) with typed, multi-column, validated
RollTable results, so it is built on core's RollTable with no dependency. The
architects' detail is local, in `main`'s tree:
`aia-tmp/20261209-rule-tables-architect-report.md` (storage, codecs, sheet,
layers, re-import) and `aia-tmp/20261209-source-stamp-architect-report.md`
(inventory of stamps, the shape, readers, gate). This plan wins where they
differ.

## The design in one paragraph each

**Tables.** Every imported rules table is a world RollTable in the RollTables
tab (folders: root, document, table) and that is its only copy. A table that is
not rolled is a RollTable flagged `rolled: false`, formula kept, Draw hidden.
Typed columns live at `TableResult.flags["acks-extras"].row`, declared once per
table in a pure codec (`lib/table-codecs.mjs`), validated on preCreate and
preUpdate of TableResult and RollTable, and edited in `AcksRuleTableSheet`
(extends core's RollTable sheet). `lib/tables.mjs` stays pure and becomes an
index hydrated at `init` from `game.data.tables`, rehydrated per document on
every client. OVERRIDE, the `importedTables` setting, `materializeAll` and the
Ruledata Browser's drop-back retire; a re-import rewrites an unedited row and
holds an edited one (`held-edits.mjs`).

**Stamp.** Every importer-written document carries
`flags["acks-extras"].cookbook {id, book, kind, cite, run}` (built by a new pure
`lib/source-stamp.mjs`, `sourceStamp`/`sourceOf`), plus the existing record keys
(`sum`, `sums`, `read`, `printed`, ...) and relation keys. A gate
(`tools/importer/check-source-stamp.mjs`) holds every writer to `STAMP_KEYS`.

## Seams, ruled here (the orchestrator's, not the owner's)

- A table's id is `table.<docId>.<tableId>[.<subKey>]`. A row carries `part`
  (its engine key or ordinal) and its digest as the record key `sum`; `book`
  and `cite` only where its read differs from its table's. No `from` key:
  `rawTablesOf` stays a fact computed by code. `run` sits on documents, never
  rows, and is written only by a write made for another reason.
- "Overridden" means a row's `sum` differs from what the import wrote, or the
  row is unstamped.
- The `jj` shelf-routing rule applies to shelved claims; tables are not shelved.

## Slices, in build order

| # | Phase | What | Agent | Board / probe |
|---|---|---|---|---|
| P1 | 1 | `lib/source-stamp.mjs`, `stampForEntry`, `run` in `createDoc`, `withoutStats` strips `run`, the gate (stamp report S1) | implementer | gate red once |
| T0 | 1 | codecs, hydrator, provider v2, `AcksRuleTableSheet`, validation | implementer | D-T to the owner; probe: Player seat, nested-flag submit, init timing |
| T1 | 1 | wounds: 11 d20 tables, 88 d6 band tables, scarring (`rolled: false`), stamped; `woundJoin` reads ranges | implementer | D-T; measured gate: ready time on both seats, decides T2 onward |
| T2 | 2 | encounters, rarity, people | implementer | probe: formation |
| T3 | 2 | treasure, magic items, harvest | `architect` review, then implementer | probe |
| T4 | 2 | the remaining extraction documents | implementer | sample |
| T5 | 2 | retire the setting, OVERRIDE, browser editing; contract v2 | implementer | browser board |
| P3 | 3 | folders: hashed id, `kind.folder` | implementer | Remove all imports |
| P4 | 3 | `system.source` becomes the Judge's slot; class cite placeholder | implementer | board; class sheet |
| P5 | 3 | posts' `book`; delete `bookLabel`, `unaudited`, `group`; fold `kit.cite` | scout, then implementer | credit link |
| P6 | 3 | remaining writers through the builder, one type per slice, Adventure last | scout, then implementer | Repair everything, Adventure not STALE |

Phase 1 is `topic/source-stamp` (P1) then `topic/rule-tables` (T0, T1). Phase 3
may run beside phase 2 on `topic/source-stamp`, except P6, which waits for T5.
Each phase is one clean session (Opus: it runs boards and reviews agent work)
and sends one done message to its starter. Each slice lands with its DECISIONS
entry (the supersessions both reports list) and a `changelog.d` fragment saying
where it is found. Each table slice's upgrading sentence (re-run Import
Everything; Ruledata Browser overrides are not carried) is put to the owner at
its landing, as is P4's Repair question.
