# Rule tables as Foundry documents, and one source stamp

The owner, 2026-12-09: "Make rolled tables RollTables, starting with wounds.
Make non-rolled tables Tables where they can be viewed and edited. If that is
markdown in journal or a new "rolltable" that doesn't roll, want to
deduplicate how this data is stored and reuse Foundry UI"; "Upgrading roll
tables with more columns, data type validation, etc all within scope"; "This
can also be an opportunity to add a source id into these objects for
simplifying import/repair/source tracing etc"; "Extend this study to all
object types instead of the scattershot (deduplication effort)"; "Compendium
is intended for instanced data like an actor, equipment, ability, journal or
scene. It was a misuse to shelve rules there"; "Do it then". On board D-T,
2026-12-10: "Going to need edit tools for adding/removing columns, changing if
it is rollable, as well as turning on type validation.  Swapping the backend
for a more robust table management like sql is not out of line."

Built on core's RollTable with no dependency. The architects' detail is local,
in `main`'s tree: `aia-tmp/20261209-rule-tables-architect-report.md` (storage,
codecs, sheet, layers, re-import) and
`aia-tmp/20261209-source-stamp-architect-report.md` (inventory of stamps, the
shape, readers, gate). This plan wins where they differ.

## The design in one paragraph each

**Tables.** Every imported rules table is a RollTable in the world compendium
the import creates (`world.acks-extras-rules`; folders: document, table) and
that is its only copy; a reader loads a table when it reads it (`tables.ensure`),
and nothing is copied into the world (owner, 2026-12-10). A table that is
not rolled is a RollTable flagged `rolled: false`, formula kept, Draw hidden.
Typed values live at `TableResult.flags["acks-extras"].row`; the table's own
flags hold its column set (`columns`: key, label, type, choices, blank), the
`rolled` switch and the `validate` switch, all edited in `AcksRuleTableSheet`
(extends core's RollTable sheet; a Columns tab adds, removes and retypes). A
pure codec (`lib/table-codecs.mjs`) supplies the columns an import writes and
converts documents to the JSON readers parse; a reader reads a removed or
unfitting value as blank. With `validate` on, preCreate and preUpdate of
TableResult and RollTable refuse a value that does not fit its column. `lib/tables.mjs` stays pure and asks a
source (`location/table-source.mjs`) for a table it does not hold. A figure a
reader needs at load or in a prepare (the calendar, shield weight, a
condition's speed) is computed when its table or inputs change and stored where
that reader finds it (owner, 2026-12-10: "a calculator that demands on load is
not sequencing correctly"); T4's architect report designs it. OVERRIDE, the `importedTables` setting, `materializeAll` and the
Ruledata Browser's drop-back retire; a re-import rewrites an unedited row and
holds an edited one (`held-edits.mjs`).

**Stamp.** Built by P1: `lib/source-stamp.mjs` and its gate
(`tools/importer/check-source-stamp.mjs`); phase 3's slices move writers onto it.

## Seams, ruled here (the orchestrator's, not the owner's)

- A table's id is `table.<docId>.<tableId>[.<subKey>]`. A row carries `part`
  (its engine key or ordinal) and its digest as the record key `sum`; `book`
  and `cite` only where its read differs from its table's. No `from` key:
  `rawTablesOf` stays a fact computed by code. `run` sits on documents, never
  rows, and is written only by a write made for another reason.
- "Overridden" means a row's `sum` differs from what the import wrote, or the
  row is unstamped. A row's digest covers the codec's columns only, so a
  column the Judge adds, and its values, survive a re-import; the table's
  stamp carries the `sum` of its column set, and a changed set is held and
  asked about like a row.
- `validate` turned on, or a column retyped, over rows that do not fit is not
  refused: those rows stay and are marked. A deletion operator
  (`ForcedDeletion`; Foundry 14 deprecates `-=`) is never checked as a value.
  Imported tables arrive with `validate` on, hand-made ones off.
- The backend stays RollTables (a module has no server side, so SQL would be
  a second store in every browser), held in the rules compendium; the pack
  design is local, `aia-tmp/20261210-rule-tables-pack-architect-report.md`.
- The `jj` shelf-routing rule applies to shelved claims; tables are not shelved.

## Slices, in build order

| # | Phase | What | Agent | Board / probe |
|---|---|---|---|---|
| T3 | 2 | treasure, magic items, harvest, as T3a–c of the pack design | implementer per slice | walk |
| T4 | 2 | the remaining extraction documents; derived figures computed on change, the calendar among them | `architect`, then implementer per slice | walk |
| T5 | 2 | retire the setting, OVERRIDE, browser editing; contract v2 | implementer | browser board |
| P6 | 3 | remaining writers through the builder, one type per slice, Adventure last; P1 left `bindAbility` and `bindClass` on `bookStamp`, `claimBook` off the importer api (ratchet U037), and `run` unwritten on repair and on imported languages; P5 left the `group` and `unaudited` writes in `cookbookImportJournals` (M287) and `statLineCreature` (M105), so those two keys stay on `retiring`, and the ignored `bookLabel` argument at `domains.mjs` (M236) and `cookbookImportFactions` (M292); `kit.cite` is a Judge's input on the kit suit, so its fold is P4's shape and takes a board; P4 left a JJ race's stamp without `book` (`applyBuilderImport`, M207) | scout, then implementer | Repair everything, Adventure not STALE |

Phase 2 opens a topic of its own. Phase 3 continues `topic/source-stamp`
(kept open) and may run beside phase 2, except P6, which waits for T5.
Each phase is one clean session (Opus: it runs boards and reviews agent work)
and sends one done message to its starter. Each slice lands with its DECISIONS
entry (the supersessions both reports list) and a `changelog.d` fragment saying
where it is found. Each table slice's upgrading sentence (re-run Import
Everything; the tables move into the world compendium; Ruledata Browser
overrides are not carried) is put to the owner at
its landing.
