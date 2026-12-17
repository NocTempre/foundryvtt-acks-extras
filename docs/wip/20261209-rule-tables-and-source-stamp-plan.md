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
shape, readers, gate). The redo's are
`aia-tmp/20261211-rule-tables-fable-architecture-report.md` (the classes, the
read contract, the catalog) and
`aia-tmp/20261211-rule-tables-entry-load-architect-report.md` (each group's
entries, what each deletes, what each stores). This plan wins where they differ.

## The design in one paragraph each

**Tables.** Every imported rules table is a RollTable in the world compendium
the import creates (`world.acks-extras-rules`; folders: document, table) and
that is its only copy; an update loads the tables its feature declares at its
entry, an object at rest reads what it stores (lib DECISIONS 2026-12-11),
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
not sequencing correctly"); `StoredFigure` keeps it. OVERRIDE, the `importedTables` setting, `materializeAll` and the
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
- The backend stays RollTables, held in the rules compendium (a module has no
  server side, so SQL would be a second store in every browser).
- The `jj` shelf-routing rule applies to shelved claims; tables are not shelved.

## Slices, in build order

| # | Phase | What | Agent | Board / probe |
| --- | --- | --- | --- | --- |
| R4 left | 2 | the formation's `expectTables` lists stay (the import manager's notice reads them); R11's monsters readers of `survival` and `formation` have no entry yet; the `peeking` reads that remain (`roadSurfaceKeys`, the rest prompt's rows) start their own load until R12; the combat bridge loads inside its lane; the henchmen's slice takes the wage reads a render makes (`wageBill`, `nextDueOf`, `stackBodyWage`); the party window's door path loads `light.lightSources` (B1b walk, on old and new code alike); the character sheet's render loads `characterSheetSets.frame` (formation, survival) | implementer | kept specs |
| R11 | 2 | on the kernel, codecs as catalog rows: classes (`acks.classBuilder`: built and unflipped, because the sheet's at-rest `getLoadout` reads `thiefLimits` through `armourLimitedAbilities`); lib miscellany (`influence`: the roller and the hiring market load it already, and its 29-table catalog row, drafted outside the tree, waits for the entries of the age effect and form, the loyalty change, the hiring offer, the irrefusable offer and the bribe tiers; `bookArt`: its fix reaches ratchet row U009, whose whole migration is owed with it, and its own slice; the rest is built); monsters. Readers R6–R8 found with no entry, all lenient: `monsters` (`monsters/troop-wage-row.mjs`, the kit logic, `henchmen` `ensureUnitWageTables`, the encounter card); the org chart's capability read in its render (`org-chart-ui.mjs`); the character sheet's `ensureSizeTables`. The four tables with a column per race or class (`wages.conscriptShares`, the minimum age, the starting proficiencies, the 0th-level hit dice) and the monsters' breed grids: the owner, 2026-12-17, "reshape so the data registers into one table by rows" | implementer per group | kept specs |
| R12 | 2 | refusing is every document's default, and a read no longer starts a load. Goes with it: the markets' `ensureMarketClass` callers (a place stores its class since R6), and `harvestCite`, which nothing calls. The `expectTables` lists are read from the catalog, which names every document's tables since R10 | implementer | kept specs |
| R13 | 2 | the documents with no codec and no row, which T5 would strand: `magicItems`, `magicResearch`, `gnosis`, `domain`, `weaponProse`, `languages`, `abilityVocab` (imported), `weaponLists`, `weapons` (built from library Items) and `economy` (its producer untraced). The owner, 2026-12-17, chose a sizing pass, then one slice, before T5 ("1A") | architect sizes, implementer builds | kept specs |
| T5 | 2 | retire the setting, OVERRIDE, browser editing; contract v2. Deletes `scripts/location/ruledata-browser.mjs` (244 lines), `scripts/location/table-docs.mjs` (493), `scripts/location/table-store.mjs` (319), `templates/location/ruledata-browser.hbs` (94) and `tools/test-table-docs.mjs` (762): about 1,900 lines out. Rewires that stay: the `isOverridden`/`optOrigin` callers in 16 files outside `lib/tables.mjs`, and `setOverride`'s two hand paths, `equipment/unarmed-keep.mjs` and `character-sheet/homeland-languages.mjs`. Builds the two time-count world settings (owner: "Two world settings (Recommended)", recorded in its DECISIONS here) and stores a recorded wound's join line and cite at record time | implementer | browser board |
| P6 | 3 | remaining writers through the builder, one type per slice, Adventure last; P1 left `bindClass` on `bookStamp`, `claimBook` off the importer api (ratchet U037), and `run` unwritten on repair and on imported languages; P5 left the ignored `bookLabel` argument at `domains.mjs` (M236); `kit.cite` is a Judge's input on the kit suit, so its fold is P4's shape and takes a board; P4 left a JJ race's stamp without `book` (`applyBuilderImport`, M207) | scout, then implementer | Repair everything, Adventure not STALE |

Phase 2 opens a topic of its own. Phase 3 continues `topic/source-stamp`
(kept open) and may run beside phase 2, except P6, which waits for T5.
Each phase is one clean session (Opus: it runs boards and reviews agent work)
and sends one done message to its starter. Each slice lands with its DECISIONS
entry (the supersessions both reports list) and a `changelog.d` fragment saying
where it is found. Each table slice's upgrading sentence (re-run Import
Everything, which writes the rules compendium; Browser overrides are not
carried) is put to the owner at its landing.
