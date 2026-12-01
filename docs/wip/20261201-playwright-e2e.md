# E2E tests through Playwright

The owner, 2026-12-01: "ask it to setup E2E tests via Playwright, it can run them directly in Foundry"; "Why wouldn't playwright improve the maintainability? It could still use my test servers as needed."; "Yes now. Finish what is in flight and setup the correct testing. Include retrieving the parked work in the branch before the recent trim."; "The line budget remains (and probably lowers) for bespoke tests that require independent maintenance."; "Budget for playwright tests is not declared yet. If it net saves tokens it can grow with the codebase, just avoiding a repeat of tests creating zero value add additional work".

Goal: a spec stands in for a hand walk of a surface, runs from one command with no agent watching, and is deleted when it only costs. Non-goals: a required list beyond the smoke, CI runs (no Foundry there), restored walks or suites.

## 1. Shape

- One exact devDependency, `@playwright/test` 1.65.1, `channel: "msedge"`, headless, `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`. No install script runs.
- Everything sits in `tools/e2e/`. The zip denylist covers `tools/*`; a root `tests/` or root config would ship and would enter the runtime tree id. Output goes to `aia-tmp/e2e/`, which is ignored and excluded from that id; anywhere else, the smoke changes the id it is recorded on.
- Specs are `tools/e2e/<feature>/<surface>.spec.mjs`, with the doc feature slugs. `npm test` globs `test-*.mjs` and never sees them. Script: `npm run e2e -- <feature>`.
- Built in `main`'s tree: it changes no user surface, and a worktree's `node_modules` is a link to `main`'s.

**Per test, automatic.** Every window is closed first. The test fails on a thrown or logged error (exact-text allowlist in `fixtures.mjs`), a raw `ACKS-X.y` key visible in a window or card, or a dialog left open. Fixtures are swept or kept by marker (`flags.world.fixture`), as `live-testing.md` says.

**Writing rule** (its mechanical half is `tools/validate-specs.mjs`):
1. A spec imports `fixtures.mjs` alone. No `evaluate`, dynamic `import(`, `/scripts/`, `acksExtras`, `waitForTimeout`, `.only`, `.skip`, or a class or nth selector for layout.
2. It acts as a user does: by `data-action`, field `name`, or role with `label(key)` read from `lang/en.json` in the test process, so a wording pass never touches a spec and a removed key fails `validate` offline. The menu path from Foundry's own surface is part of the test where the surface has one.
3. It asserts a visible result and the stored document, on the seat that should see it and, where ownership matters, on the seat that should not.
4. Setup is one of three: schema `system` fields through the ledger, which reads back what was stored and blocks with the path of a field the model dropped; presses in the UI; a kept marker fixture the spec itself built earlier. Module flags are never written. State held in a flag (a stocked hex, a strip, a lock) is made by its own dialog.
5. Every test is annotated `replaces`: a `T-` row, or a parked walk by name.
6. No printed value, name or sentence. A figure is read from the world and compared with what the surface shows. Absent import: `blocked("needs import: <kind>")`, never a seeded figure.
7. Proof of birth, not committed: one run with `E2E_FAULT=<commit>`, where the seat's page routes the module's files to `git show <commit>:<path>`, shows the spec red on the code before the fix. A fault run is never recorded as a result. Templates travel by socket and cannot be routed: such a fix is proven by a hand-planted fault on an unshared node.

**Traces** hold page text, so they are LOCAL-ONLY: `aia-tmp/e2e/`, never quoted, never attached. The console prints titles, states and a log path only.

**Safety of `world-wide`.** A spec whose press reaches documents it did not make (the strip macro) lives in that project, runs by name only, and blocks unless nobody else is seated. After it, the node's fixtures rebuild themselves from their specs.

## 2. What it replaces

| Today | Becomes | When |
|---|---|---|
| `window-contract.mjs` (807) | `smoke.spec.mjs`: load, every module window and settings menu opens and closes, every sheet type opens, the player seat loads and opens its own sheet, welcome window once | S2 |
| `importer-forced-places.mjs` (434) | dropped with S6: it needs staged books and calls internals | S6 |
| `_capture.mjs` remainder, `_driver`, `_env`, `_walk`, `run`, `README` | deleted | S6, after one release cut on the new smoke |

**The record.** `reporter.mjs` calls `recordAttempt` with the spec's path under `tools/e2e` minus its suffix, the tree id at start and end, and the spec's blob. `listWalks`, `walksNamedBy`, `walkBlob` and `SMOKE_WALK` in `tools/walk-results.mjs` learn the spec path; `window-contract` becomes `smoke` at S3. The release preflight keeps `treeBound`.

| Run ended | State |
|---|---|
| every test passed, at least one | passed |
| an assertion or an invariant failed | failed |
| timed out, interrupted, seat lost | errored |
| `blocked(reason)` or global setup refused | blocked |
| nothing ran | stopped |
| `test.fail` naming a ROADMAP row | counted as a gap |
| grep, line, shard, last-failed, `E2E_FAULT` | not recorded |


**The release gate does not grow:** the smoke alone, on the release's own runtime tree.

## 3. Parked walks (80, and 2 kits that drop)

Read a parked walk or recipe with `git show 857d6310:<path>` for its fixtures and what it asserts; nothing is restored. The TESTING recipes are good spec input (fixtures, observables) and are read the same way.

**Convert, in this order** (what each catches that a bespoke suite cannot: two seats, ownership, a real write, a reload):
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
15. `formation-trapbreak` (+ `formation-turn-plan`, `formation-trap-sheet`).
16. `classes-hp-record`: a reload keeps the roll.
17. `lib-aura-swig` (+ `lib-aura-fuse`, `lib-aura-presses`): the second Judge window.

Merged into other specs: `lib-welcome-version` (smoke), `formation-hex` (`formation/survey-tell`), `character-followers-views` (`henchmen/dismiss`), `magic-rung-editor` with `magic-summon-list` (one editor spec: Cancel writes nothing, only if an edit to that editor makes it worth its run).

**Drop:** `animations` (other modules a node lacks); `battlemap-nav`, `close-form-mkt`, `close-light`, `close-map-import` (one-time closing checks); `equipment-weapon-rows-load` (a load race driven through internals); `formation-city-maps` (one imported adventure); `lib-aura-cards`, `lib-aura-engaged`, `typed-modifiers`, `monsters-beastman-recipe` (they import module files that are gone, and assert rules, which the offline suites hold); `formation-audit`, `formation-regions`, `formation-party-sight`, `formation-marching-picker`, `lib-aura-bearer`, `lib-conditions`, `lib-defend-shield`, `lib-group-initiative`, `lib-repair-checks`, `scene-search-lore` (one seat, no write a unit suite or the smoke does not already reach).

A walk is converted when a fix or a slice next touches its surface, or when an owner asks; the order above decides between two. No slice converts all seventeen.

## 4. Parked suites

None is restored: 615 commits after the cut 30 of 70 are red, none of them traced to a product regression, so restoring them buys 30 repairs and no known defect. When a defect is found in a function a parked green suite covered, that suite's case returns with the fix and an equal number of bespoke lines leaves in the same change.

## 5. Budget and the value test

**Bespoke ceilings go down. Specs have no line ceiling.** `tools/e2e` minus `*.spec.mjs` (the harness) joins `checks`; specs join no ceiling, and `UPKEEP` leaves them out so a spec needs no quoted ask.

| Ceiling (`upkeep-budget.json`) | Now: count / ceiling, slack | Proposed | By |
|---|---|---|---|
| checks | 98,387 / 98,587, 200 | about 95,500 (tools/live remainder −2,550, `test-foundry-capture` −470, `test-live-run-lease` −253) | S6 |
| checks | | about 89,700 once the 24 suites below are gone | S7, per spec |
| importerChecks | 33,734 / 33,934, 200 | about 33,200 if an import-window spec replaces `test-import-manager` 250, `test-book-lifecycle` 100, `test-book-handle` 383 (unread: confirm first) | S7 |
| docs | 18,311 / 18,320, 300 | unchanged: the wording in section 6 replaces lines | |

Bespoke suites a spec replaces, each deleted in the change that lands its spec, with the ceiling lowered in that change (5,789 lines; heads were read, so read the whole suite before deleting and leave pure-logic cases): window-resize 78, window-title 218, monster-sheet-import 53 (smoke); press-focus 386, press-safe-change 96; skill-audit-window 441; trapbreak-app 433, trap-sheet-view 126; class-sheet 248, class-tab 88; item-sheet-quantity 185, item-sheet-style-grant 117; pay-house 114, service-share-tip 91; status-palette 533; battlemap-controls 219, battlemap-scene-nav 440; item-run-strip 167, item-run-hud 157; location-spoil 79; rewards-view 258; scene-screen 255; cast-dialog 594; recipe-editor-view 413.

**Value test.** The reporter appends one line per test to `<git common dir>/acks-e2e/runs.jsonl`: test, state, runtime tree, spec blob, harness blob, time. `results.mjs classify` appends its class to the same file. No one writes it by hand and nothing is documented beside it. `npm run e2e -- worth` derives, per spec:
- **catch**: `failed`, classified `defect` with its `T-` row, then passed with the spec blob unchanged.
- **repair**: the spec blob changed between a fail and the next pass, whatever the runtime did.
- **flake**: fail then pass with the spec unchanged and no `defect` class.
- **stood in**: a recorded run on a runtime tree it had not run on; each is a hand walk not made.
- **edits**: commits to the file since its first, from git; **seconds**, and its `replaces` rows.

**A spec that only costs is deleted.** Any one of: two repairs or two flakes with no catch; more edits than runs that stood in; no run since the second-last release tag and no catch. The third repair is a deletion. `acks-commit` refuses a change that edits a spec `worth` marks for deletion (about 20 lines, reads the file above); deleting it passes. A fault common to several specs is the harness's, counted once there. If the record is lost, its window starts again at its first line.

**When specs run:** the feature's folder after a slice lands on `main`, in place of the hand walk of those surfaces; the whole set only on the owner's ask. A red is classified and left to the session that takes its row; a spec is not repaired in a loop to get a pass.

**Safeguards that stay:** "A check is used and thrown away" binds bespoke suites; the ceilings; `asked` for a new bespoke file; a birth proof and `replaces` for a spec; `worth` for its life.

## 6. Text S6 makes false

- `docs/TOOLCHAIN.md` §4b (`shot.mjs` for `_capture.mjs`); `tools/live/README.md`; `.github/workflows/toolchain-tests.yml`; `test-foundry-capture`; the comments naming `tools/live/perf-leads.mjs` in `scripts/classes/registry.mjs`, `scripts/equipment/weapon-rows.mjs`, `scripts/lib/util.mjs`.

## 7. Slices

Each lands alone; none is started while its files hold a peer's uncommitted hunks.

| # | Slice | Agent, and why | Proven by |
|---|---|---|---|
| S5 | First batch B (two Judge windows, ownership, world-wide) | general-purpose on opus for the first two-seat spec, implementer after it | as S4 |
| S6 | After one release on `smoke`: delete `tools/live`, its suites and cases; ceilings | implementer, mechanical | gates; `git grep tools/live` empty but for logs |
| S7 | Conversions and suite swaps, one spec at a time, with the surface's next change | implementer | `worth` later |


**S5, first batch B:**
- `formation/survey-tell`, T-1108: stock the hex by its dialog, survey, press Tell on the card in both Judge windows; one public line, one sighting on the party sheet. Blocked with no imported survey figure.
- `equipment/strip-macro`, T-1076 (`world-wide`): ACKS Extras Macros, Uninstall — Strip Equipment Data, confirm; equipment data gone, every other feature's data on the same item and actor still shown. First its Cancel: nothing changes.

## 8. Risks

- Playwright upgrades with Edge: pin exact; a channel mismatch shows as `blocked`, never as a red surface.
- A node out of step with the tree: global setup refuses by hash.
- Spec rot: rules 2 and 4 remove the two causes found in the parked work (changed labels and internals, stale fixture shapes); `worth` removes the rest.
- Specs slow a landing queue: one lease per file, pause between, feature folder only.

## 9. Owner questions

None blocks. Defaults taken, to be reversed by a word: no parked suite restored; `world-wide` by name only; the old smoke kept one release; the whole set only on ask.
