# Importer ratchet backlog: migration waves
The owner, 2026-12-10: "Tackle the following as well: ... Importer ratchet (functions waiting for that migration): 311 rows at v2026.12.9, 296 now. By kind, 253 are migration rows and 43 are not yet audited. (guessing this is the fix to the way imports are cached?)" Of the 2026-11-30 ruling ("C save the rework for later, but don't build/repair anything new without the migration. Rolling change with a backlog to address when capacity is available."), the owner said: "review the ruling, if it was a work pause, that has lifted."

The orchestrator reads that as lifting the pause, so the backlog is work scheduled by these waves. "A shape bent to the gate is not a migration" (importer DECISIONS 2026-12-10) still stands, and so does the rule that a repair moves what it touches. What a Judge gains: fixed misreads; a compile warning where a printing no longer matches; blanks reported by entry and field; Repair on import's path.

The plan session reads the backlog as mostly not caching: only W26 and W28 touch caching. Cost: about 97 sessions summed; plan on about 120. Cut lines in sessions: W1 1, L 2, W27 3, W7 22.5, W13 41, W19 65, W25 85.5, W28 92.5. Each row's audit basis is LOCAL-ONLY, in `aia-tmp/20261210-importer-ratchet-architect-report.md`.

## How a row leaves (every wave)
- **The move.** A read moves into an adapter's staging records, and a transform reads only those records (PIPELINE.md, "Pipeline terms"). The shapes importer DECISIONS 2026-12-10 refuses stay refused, even where the gate passes them.
- **A null row takes two changes.** First fill `sources` (entry-id lists, never `"*"`, `kinds: []`) with the symbol untouched. Then the reads fall and the row goes. A `PURE` change landing while a row is still null strands it.
- **The gate (W0, landed at 454b80452 and 366be9ae4).** A `{"*":"*"}` row stands for every book the cookbook holds, and is treated as unaudited, like a null row. A `reads: "source"` row leaves once its code reads nothing, before and after the change, if it counted reads or was never audited. An audited zero-read row never leaves that way, and neither does a row that also reads records.
- **What the reviewer checks.** Where a row's `kinds` is empty, one entry released in a transform frees its whole book, so the reviewer checks that the transform builds all the row served. The waves holding M121, M122, M199, M235, M273 and M054 also correct those rows' books or kinds (report §10).

## Rulings
- **Q1 and Q3 (the orchestrator's).** `"*"` rows leave through W0. A presence test is not a read: 1e09ce1d5 and a227b8d43 landed the ruling, and e0d4fc42b removed the fourteen rows it left with no reads.
- **Q2 (the orchestrator's).** Lifecycle or OCR code whose output only adapters read is adapter code, and it moves into an adapter file. Code that hands what it reads from a book to a non-adapter stays listed. The first case is M326's OCR closure (be49822be and 3fc87d90f). In W27: U022, U023, U027 and U028 pass. U031 passes only if `ingestBook`'s open and adopt move with it. U021 has no caller, so it goes in W1.
- **Q4 (the owner's).** Whether a book's record is kept past a run (M193 and the W26 store) is deferred to W26, which stays with W28 as the last waves.

## Waves (paths under `scripts/importer/` unless they say otherwise; A→I: architect designs, implementer builds)
| W | Rows (files) | Agent | Walk | Est. | Waits on / risk |
|---|---|---|---|---|---|
| 1 | Fill `{}`: U002, U016, U017, U020, U022, U029, U034, U038, U047; id lists: U009, U010. Remove U029, U034, U038, U047 (`PURE`) and M228, M229, M241, U021 (dead code) | implementer; architect reviews `PURE` | load | 1 | below |
| L | M207 (builder-binding): until it moves, a jj race's stamp names no book | A→I | jj | 1 | own design; W4 reuses it |
| 27 | U023 (importing/state), U027, U028 (module); U022's exit; U031 with `ingestBook`'s open | architect | rr | 1 | Q2 |
| 2 | M123, M234 (market-profile-binding), M121, M122, M233 (merchandise-binding), M235, M273 (faction-binding), M292 (importing/adventure-places) | A→I | ax3, ax1, rr, dtc | 2 | new organisation press |
| 3 | M113–M117, M185, M186 (adventure-item-binding), M284 (importing/adventure-maps) | A→I | ax2, cat | 2 | `topic/ax2-area-maps`; M113 holds a Judge override |
| 4 | M211, M247–M254 (survival, travel, voyages, foraging, searching, followers, conditions, light and flight bindings) | A→I | rr | 4.5 | beside rule-tables; count word patterns by hand |
| 5 | M208 (formation), M209 (weather), M210 (weapon), M246 (city-travel), M255 (delve-encounter), M256 (binding-parse) | implementer | jj, rr | 3 | W4 |
| 6 | M130, M131 (`scripts/formation/creature-link`), M212 (encounters-binding), M257 (`scripts/lib/encounter-line`) | architect | jj, rr, ax1 | 2 | `topic/rule-tables-2`; reuse `monster-stand-ins` |
| P | M313, M314, M323 (module; picture reads in `extract.mjs`) | A→I | ax1, mm; all three importers | 3 | the picture press: consumers take `{source, entry, field, value, in}` records, after `pressRegionPicture`; about 9 call sites (actor-import ×2, monster ×3, `uploadPageArt` ×2, `uploadSceneMap` ×1, book-art binding) |
| 7 | M258–M260, M139, M140 (`scripts/magic/`), M141, M142, M261–M264 (`scripts/markets/rules/`), M265 (`scripts/monsters/`), M138 (`scripts/treasure/`), M132, M136 (`scripts/equipment/`), M145 (`scripts/henchmen/`) | implementer | rr, jj, tt | 3 | rule-tables T4 (T3 for M138) |
| 8 | M005, M014, M016, M050, M073, M099–M104, M191 (character-binding, importing/actor-import, statline-attacks), for ax1, ax2, ax5, ax6; M083 (importing/classes) | implementer | ax1, ax5 | 2.5 | `person-facts` precedent; M083 is T-1295 and stays at rr (the orchestrator's ruling (c)) |
| 9 | M029, M039, M179, M180, M195, M196, M213, M268, M269 (executor), M280 (actor-import), M307 (rebuild); jj persons | A→I | jj, ax1 | 3 | W8; `rebuild.mjs` shared with HT-4 |
| 10 | M047, M048, M093, M094, M219 (prose-rows), M030 (ecology-recipe) | architect | mm | 2.5 | — |
| 11 | M040, M041, M074–M076, M181–M184 (leader-roles) | architect | mm | 2.5 | W10; T-1209's rule |
| 12 | M032, M036, M037, M070–M072, M175, M177, M178, M270 (executor), M090, M216 (importing/monster) | architect and a draft tool | mm | 4 | `draft-stat-cells` precedent |
| 13 | M046, M089, M091, M092, M277, M303–M305 (importing/monster), M056 (`scripts/magic/spell-names`), M198, M220–M222 (books/mm/table-extractions), M218 (organisation-axes) | architect | mm | 4 | W12 |
| 14 | M137 (`scripts/formation/turn-engine`), M124, M203, M239, M240 (`scripts/magic/spell-logic`), M238 (importing/variations) | architect and a draft tool | rr | 5 | `variations.mjs` free |
| 15 | M004, M022, M043, M044, M082, M085–M088, M294 (importing/classes); U010's exit | architect | rr, bta | 4 | `text-classes` precedent |
| 16 | M042, M079, M197, M293 (importing/classes), M143, M144 (`scripts/classes/template-packages`) | implementer | rr, bta | 2 | no caller may take lib's parser |
| 17 | M054, M109–M112, M199, M226, M227, M319 (importing/equipment), M133–M135 (`scripts/equipment/profiles`) | architect | rr | 3 | `equipment.mjs` free |
| 18 | M266, M267 (executor), M108 (importing/abilities), M281 (actor-import), M282 (abilities-import); U002's exit | architect | rr, jj | 4 | reuse `ability-press` |
| 19 | M031, M038 (executor), M053, M106, M107 (importing/abilities) | architect; may need the owner | rr, jj, mm | 6 | W8, W9, W15, W16, W18 |
| 20 | M051, M052, M105, M287–M289 (importing/adventure-places), M223–M225 (poi-binding) | A→I, one book a session | le, ax1–ax6, jj | 8 | reuse `region-press`, `region-places` |
| 21 | M283, M285, M286, M317, M318, U005, U008 (importing/adventure-maps) | architect | ax1, ax2 | 4 | narrow `"*"` scene books first; `topic/ax2-area-maps` |
| 22 | M128, M129, M187–M189, M194, M206, M243–M245 (table-extract) | architect | rr, jj | 3 | W4, W5 |
| 23 | M214 (executor), M204, M242 (extract); U009's exit | implementer; architect for art | mm, jj | 3 | 11 books lack a page band |
| 24 | M119, M120, M231, M232 (treasure-binding), M055, M118, M192, M230 (magic-item-binding) | implementer | tt, jj | 2 | rule-tables T3 |
| 25 | M237, M272 (importing/variations) | implementer | jj | 0.5 | `variations.mjs` free |
| 26 | M315, M326, M330 (module), M324, M327, M328 (book-handle), M325 (parsed-book), M329 (book-save), M331 (picture-text), M333 (extract), M334 (book-text), M335, M336 (book-rows), M340 (apps/import-manager) | architect, then the owner | ax1, jj | 4 | Q4; P |
| 28 | M193 (executor), M274, M278, M316 (importing/read), M279 (actor-import), M306 (rebuild), M320, M321 (import-dialog) | architect, then the owner | every book | 3 | Q4 |
| RT | U039–U046 (tables-binding), M339 (module); exits for U016, U017, U020 | the rule-tables session | — | ~1.5 | its T3–T5 |

- **Held by importer-dedup-end (5 rows):** part B's M271, M301 and M200–M202. M326 moves to W26: its consumers move in W8, W9 and W20 for jj and in W15 and W28 for cat.
- **Changes the pause parked, and where each is now done:** M326's directory loop (W26). In the same change as their row's migration: M313, M314, M323: the copied picture upload (P). M303: the borrowed names (W13). M197: the dead gear code; M293: the full load (W16). U002: the unread `requires` flag, T-1161 (W18). M289: the copied tail (W20). U040: the page search (RT). The source-stamp plan's P6 writes the stamp after each row moves: `claimBook`: now. M292 (W2), M207 (L), M197 (W16), U002 (W18). M287 and M105 (W20, about 73 sessions in). Books on no row (importer DECISIONS, "Not built") join their reader's wave: M043 W15, M244 W22, M204 W23.
- **W1:** A: the fills, each noting its audit basis. B: delete `captionKeys` and `hopOf` (only their own suite calls them) and `cookbookSessionDoc` (nothing calls it), and move `detectColumns` to `tools/importer/page-anchors.mjs`. Every compile must diff empty. C: `PURE` gains `releaseDoc`, `storeyCrops`, `TYPE_LETTERS`, `useTypography` and `verifiedDoc`; the architect reviews it first.
- **How a wave runs:** It uses as many clean Opus sessions as its estimate, with a fresh agent for each slice. It is written in `main`'s tree through `acks-commit`, or on `topic/ratchet-w<N>` while another session is repairing the importer. The walk is on a test node, and its documents must match those written before the wave. Waves that add an ADAPTERS line run one at a time: W2, W3, W9 and W13, and P if it adds one. A wave lands with its DECISIONS entry and `changelog.d` fragment, and its row leaves this plan.
