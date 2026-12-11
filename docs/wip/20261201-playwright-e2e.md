# E2E tests through Playwright: what is left open

The ruling is `docs/DECISIONS.md`, 2026-12-02. The harness says how it works: `tools/validate-specs.mjs` (what a spec must not call, `replaces`, lang keys), `tools/e2e/env.mjs` (`E2E_DRAFT`, `E2E_FAULT`), `tools/e2e/playwright.config.mjs` (projects, `world-wide`, output), `tools/e2e/results.mjs` (`worth`, the value test).

## Rules no code checks yet

- A spec selects by `data-action`, a field's `name`, or a role named with `label(key)`, never by a class or an nth for layout, and opens the surface from Foundry's own where it has one.
- It asserts a visible result and the stored document, on the seat that should see it and, where ownership matters, on the seat that should not.
- Module flags are never written; state held in a flag is made by its own dialog.
- A figure is read from the world and compared with what the surface shows; with no import, `blocked("needs import: <kind>")` and ` @corpus` in the title, never a seeded figure.
- Traces hold page text: never quoted, never attached.
- A fault common to several specs is the harness's, counted once there.
- A parked suite is not restored; when a defect is found in a function a parked green suite covered, that suite's case returns with the fix and an equal number of bespoke lines leaves in the same change.

## S7: conversions and suite swaps

One spec at a time, by `implementer`; none is started while its files hold a peer's uncommitted hunks. A swap trims or deletes its suite in the change that lands its spec, keeping the pure-logic cases, and the checks ceiling comes down after it.

**Suites left** (2,778 lines; read the whole suite first): class-sheet 248, class-tab 88; status-palette 533; battlemap-controls 219, battlemap-scene-nav 440; item-run-strip 167, item-run-hud 157; rewards-view 258; scene-screen 255; recipe-editor-view 413. The import window's `test-import-manager` 250, `test-book-lifecycle` 100 and `test-book-handle` 383 go last, under `importerChecks`, once the orchestrator confirms.

**Parked walks to convert**, when a fix or a slice next touches the surface or an owner asks; the order decides between two. Read one with `git show 857d6310:<path>`; nothing is restored.
1. `classes-legacy`: money and ownership on the heir.
2. `henchmen-owner-controls` (+ `close-owners`): what an owner may press, what another seat may not.
3. `location-place-owner` (+ `location-prune-keyed`): a place's owner writes, pruning keeps keyed places.
4. `treasure` (+ `treasure-faces`, `-party`, `-seeds`, `-deal`, `close-treasure`): split and deal move coin once.
5. `lib-row-verbs` (+ `lib-officer-line`, `lib-officer-assign`, `lib-org-join`): delete and undo on shared rows.
6. `formation-membership` (+ `formation-fight-line-up`, `-conveyance`, `-seat-frame`, `-seat-heads`, `-seat-forms`, `-seat-presses`, `-seat-crossing`, `-magic-light`, `close-role-side`): the player's party presses through the relay.
7. `combat-round` (+ `lib-combat-start`, `lib-initiative-tokenless`).
8. `markets-undetected`: what a player seat must not see.
9. `formation-hidden-place`: the same for places.
10. `group-encounter`: a group placed, deployed, recalled.
11. `magic-spell-die` (+ `close-magic`, `magic-conjure-rows`, `formation-summons`, `character-sheet-magic-tab`, `magic-items`): a cast card applied by its target's owner.
12. `character-sheet-add-proficiency`.
13. `scene-search-session` (+ `scene-search`, `-screen`, `-keying`, `-sheet-crossing`, `treasure-search`).
14. `equipment-weapon-stacks` (+ `equipment`, `equipment-add-effect`).
15. `formation-turn-plan` (+ `formation-trap-sheet`).
16. `classes-hp-record`: a reload keeps the roll.
17. `lib-aura-swig` (+ `lib-aura-fuse`, `lib-aura-presses`): the second Judge window.

Merged into other specs: `lib-welcome-version` (smoke), `formation-hex` (`formation/survey-tell`), `character-followers-views` (`henchmen/dismiss`), `magic-rung-editor` with `magic-summon-list` (one editor spec, only if an edit to that editor makes it worth its run).
