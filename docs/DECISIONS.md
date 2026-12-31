# Decision record — repo level

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- undated — [The merge (0.1.0, 2026-07)](DECISIONS-through-v11.14.5.md#the-merge-010-2026-07)
- undated — [1. Flag key collisions — RESOLVED (flat namespace)](DECISIONS-through-v11.14.5.md#1-flag-key-collisions--resolved-flat-namespace)
- undated — [2. `EFFECT_PREFIX` collapse — RESOLVED](DECISIONS-through-v11.14.5.md#2-effect_prefix-collapse--resolved)
- undated — [3. `stackSignature` — NOT NEEDED (namespace stayed flat)](DECISIONS-through-v11.14.5.md#3-stacksignature--not-needed-namespace-stayed-flat)
- undated — [4. `Actor.location` declared twice — RESOLVED](DECISIONS-through-v11.14.5.md#4-actorlocation-declared-twice--resolved) — superseded in part by "The merge (0.1.0, 2026-07)", its 2026-08-02 addendum
- undated — [4b. Import cycles — pre-existing, not merge-caused](DECISIONS-through-v11.14.5.md#4b-import-cycles--pre-existing-not-merge-caused)
- undated — [5. `Item.attitude` had no type label — FIXED](DECISIONS-through-v11.14.5.md#5-itemattitude-had-no-type-label--fixed)
- undated — [6. The importer references a lang key it does not own — CORRECT AS IS](DECISIONS-through-v11.14.5.md#6-the-importer-references-a-lang-key-it-does-not-own--correct-as-is)
- undated — [7. `TYPES` labels lost a disambiguator — intentional](DECISIONS-through-v11.14.5.md#7-types-labels-lost-a-disambiguator--intentional)
- undated — [8. formation and influence had no `tools/pack-data.mjs` — RESOLVED](DECISIONS-through-v11.14.5.md#8-formation-and-influence-had-no-toolspack-datamjs--resolved)
- undated — [10. `npm run validate` — RESOLVED, and now carries merge guards](DECISIONS-through-v11.14.5.md#10-npm-run-validate--resolved-and-now-carries-merge-guards) — superseded in part by "The merge (0.1.0, 2026-07)", its 2026-08-02 addendum
- undated — [9. Macros — RESOLVED](DECISIONS-through-v11.14.5.md#9-macros--resolved)
- undated — [12. Single-branch development — RESOLVED (isolation off, guard on)](DECISIONS-through-v11.14.5.md#12-single-branch-development--resolved-isolation-off-guard-on) — superseded in part by "2026-11-12 — Topic and parked branches return, opened and landed by one tool" (acks-module-template docs/DECISIONS.md)
- undated — [13. The Patreon link — header icon and one footer line](DECISIONS-through-v11.14.5.md#13-the-patreon-link--header-icon-and-one-footer-line)
- undated — [14. The site's stale sections, and the two guards that end them](DECISIONS-through-v11.14.5.md#14-the-sites-stale-sections-and-the-two-guards-that-end-them)
- undated — [15. Domains at War: Battles is out of scope — interop, not resolution](DECISIONS-through-v11.14.5.md#15-domains-at-war-battles-is-out-of-scope--interop-not-resolution) — superseded in part by "2026-12-24 — The Revised Rulebook's own battles are fought on a place's sheet" ([formation](formation/DECISIONS.md)): Domains at War: Battles stays out
- undated — [16. The importer joins — RESOLVED (2026-09-01)](DECISIONS-through-v11.14.5.md#16-the-importer-joins--resolved-2026-09-01) — superseded in part by "2026-11-13 — Only what the module and the current system write is served"
- undated — [17. A free variable fails validate (2026-09-17)](DECISIONS-through-v11.14.5.md#17-a-free-variable-fails-validate-2026-09-17) — superseded in part by "2026-12-16 — ESLint holds the whole tree's names, and two home-made checks go"
- undated — [18. A guide links another by its file, and the site re-points the link (2026-10-01)](DECISIONS-through-v11.14.5.md#18-a-guide-links-another-by-its-file-and-the-site-re-points-the-link-2026-10-01)
- undated — [19. The settings reference names every feature that registers a setting (2026-10-01)](DECISIONS-through-v11.14.5.md#19-the-settings-reference-names-every-feature-that-registers-a-setting-2026-10-01)
- undated — [20. Prose names a compendium pack only while the manifest declares it (2026-10-01)](DECISIONS-through-v11.14.5.md#20-prose-names-a-compendium-pack-only-while-the-manifest-declares-it-2026-10-01)
- undated — [21. The compendia reference lists what an import leaves (2026-10-01)](DECISIONS-through-v11.14.5.md#21-the-compendia-reference-lists-what-an-import-leaves-2026-10-01)
- undated — [22. Prose names a macro only while the pack holds it (2026-10-06)](DECISIONS-through-v11.14.5.md#22-prose-names-a-macro-only-while-the-pack-holds-it-2026-10-06)
- undated — [23. Interface text and comments name a macro only while the pack holds it (2026-10-06)](DECISIONS-through-v11.14.5.md#23-interface-text-and-comments-name-a-macro-only-while-the-pack-holds-it-2026-10-06)
- undated — [24. The suites and the child checks run side by side (2026-10-08)](DECISIONS-through-v11.14.5.md#24-the-suites-and-the-child-checks-run-side-by-side-2026-10-08)
- undated — [25. The macro pack is launchers (2026-10-28)](DECISIONS-through-v11.14.5.md#25-the-macro-pack-is-launchers-2026-10-28)
- undated — [26. The module map and the API reference are generated, published and shipped (2026-11-10)](DECISIONS-through-v11.14.5.md#26-the-module-map-and-the-api-reference-are-generated-published-and-shipped-2026-11-10) — superseded in part by "2026-11-10 — The developer reference is on the site only"
- undated — [27. The developer reference is on the site only (2026-11-10)](DECISIONS-through-v11.14.5.md#27-the-developer-reference-is-on-the-site-only-2026-11-10)

Toolchain rulings made in `acks-module-template` before it was folded into this repo (2026-11-18), as its `docs/DECISIONS.md` held them at `a85dd50`:

- 2026-08-04 — [A shared check must report what it checked](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-08-04--a-shared-check-must-report-what-it-checked--in-force)
- 2026-08-01 — [Eight modules become one](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-08-01--eight-modules-become-one--in-force)
- 2026-07-19 — [No value read from a book ships in any repo](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-07-19--no-value-read-from-a-book-ships-in-any-repo--in-force)
- 2026-07-16 — [Rules extracts never enter a repo](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-07-16--rules-extracts-never-enter-a-repo--in-force)
- 2026-07-19 — [Compiled packs are build output, not source](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-07-19--compiled-packs-are-build-output-not-source--in-force)
- 2026-08-05 — [The worktree that renamed a repo, and the sync that ran ahead of the push](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-08-05--the-worktree-that-renamed-a-repo-and-the-sync-that-ran-ahead-of-the-push--in-force-except-the-single-branch-guards-scope-superseded-in-part-2026-11-12) — except the single-branch guard's scope (superseded in part 2026-11-12); its sync half superseded 2026-11-18 (the template is folded in)
- 2026-09-01 — [Two modules become one](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-09-01--two-modules-become-one--in-force)
- 2026-08-15 — [Math may ship; the book's words may not](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-08-15--math-may-ship-the-books-words-may-not--in-force-except-its-citation-clause-superseded-2026-09-03) — except its citation clause (superseded 2026-09-03)
- 2026-08-19 — [The soak rules are removed; the recipe walk is the whole gate](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-08-19--the-soak-rules-are-removed-the-recipe-walk-is-the-whole-gate--in-force) — except the gate itself, which is the smoke walk (superseded in part 2026-11-26)
- 2026-09-03 — [The page reference ships; removing it protected nothing](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-09-03--the-page-reference-ships-removing-it-protected-nothing--in-force)
- 2026-09-07 — [The window contract gates what a caption can reach, not only what a window can scroll](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-09-07--the-window-contract-gates-what-a-caption-can-reach-not-only-what-a-window-can-scroll--in-force)
- 2026-09-23 — [A template calls only helpers something registers](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-09-23--a-template-calls-only-helpers-something-registers--in-force)
- 2026-09-23 — [The namespace check reads helpers through §2b's reader](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-09-23--the-namespace-check-reads-helpers-through-2bs-reader--in-force)
- 2026-09-23 — [The namespace check reads globals and hooks where they are written](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-09-23--the-namespace-check-reads-globals-and-hooks-where-they-are-written--in-force)
- 2026-09-24 — [The long-literal warning measures literals](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-09-24--the-long-literal-warning-measures-literals--in-force)
- 2026-09-24 — [`tokenizeJs` tells a regex from a division by the scanner's rules](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-09-24--tokenizejs-tells-a-regex-from-a-division-by-the-scanners-rules--in-force)
- 2026-10-01 — [The capture driver keeps its page in front and its tray out of frame](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-01--the-capture-driver-keeps-its-page-in-front-and-its-tray-out-of-frame--in-force)
- 2026-10-01 — [A DOM node is not told by `instanceof`](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-01--a-dom-node-is-not-told-by-instanceof--in-force)
- 2026-10-07 — [A commit on a shared tree is one session's hunks, gated as the tree it commits](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-07--a-commit-on-a-shared-tree-is-one-sessions-hunks-gated-as-the-tree-it-commits--in-force)
- 2026-10-07 — [A worktree or a branch per session is rejected, and what is left lands as tools](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-07--a-worktree-or-a-branch-per-session-is-rejected-and-what-is-left-lands-as-tools--in-force-except-the-rejected-trial-for-sessions-that-walk-nothing-live-superseded-in-part-2026-11-12) — except the rejected trial for sessions that walk nothing live (superseded in part 2026-11-12)
- 2026-10-07 — [A retired update key fails where it is written and passes where it is read](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-07--a-retired-update-key-fails-where-it-is-written-and-passes-where-it-is-read--in-force)
- 2026-10-07 — [A release push the remote rejects is repeated whole, inside a bound](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-07--a-release-push-the-remote-rejects-is-repeated-whole-inside-a-bound--in-force)
- 2026-10-07 — [The edit ledger and the shared-tree guard](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-07--the-edit-ledger-and-the-shared-tree-guard--in-force-except-a-line-changed-and-changed-back-and-a-division-that-keeps-no-added-line-superseded-2026-10-13-a-tie-of-added-lines-the-ledger-can-place-superseded-2026-10-14-and-a-tie-each-of-whose-places-names-this-change-superseded-2026-10-17) — except a line changed and changed back, and a division that keeps no added line (superseded 2026-10-13), a tie of added lines the ledger can place (superseded 2026-10-14), and a tie each of whose places names this change (superseded 2026-10-17)
- 2026-10-08 — [The landing lease, and a gate whose serial work runs side by side](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-08--the-landing-lease-and-a-gate-whose-serial-work-runs-side-by-side--in-force)
- 2026-10-10 — [The commit-time gate judges what the commit would hold, and the quarantine has a suite](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-10--the-commit-time-gate-judges-what-the-commit-would-hold-and-the-quarantine-has-a-suite--in-force)
- 2026-10-10 — [The pre-commit hook is committed as an executable file, and the commit tool, the sync and the scaffolder each hold it there](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-10--the-pre-commit-hook-is-committed-as-an-executable-file-and-the-commit-tool-the-sync-and-the-scaffolder-each-hold-it-there--in-force) — the sync's and the scaffolder's halves superseded 2026-11-18 (the template is folded in)
- 2026-10-13 — [A session that changed a line and changed it back has no claim on it, and a line a peer wrote over is not carved into a removal](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-13--a-session-that-changed-a-line-and-changed-it-back-has-no-claim-on-it-and-a-line-a-peer-wrote-over-is-not-carved-into-a-removal--in-force-except-a-line-its-own-writer-took-out-before-it-landed-superseded-2026-10-14) — except a line its own writer took out before it landed (superseded 2026-10-14)
- 2026-10-13 — [A commit the hook is not asked about is read by nothing, and no reader is built for it](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-13--a-commit-the-hook-is-not-asked-about-is-read-by-nothing-and-no-reader-is-built-for-it--in-force)
- 2026-10-14 — [A ledger record names the commit HEAD was at, and a line withdrawn before it landed has no claim on one that landed](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-14--a-ledger-record-names-the-commit-head-was-at-and-a-line-withdrawn-before-it-landed-has-no-claim-on-one-that-landed--in-force)
- 2026-10-14 — [A hunk of added lines that ties across another writer's line is one session's where the ledger shows its lines unlanded and the rest HEAD's](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-14--a-hunk-of-added-lines-that-ties-across-another-writers-line-is-one-sessions-where-the-ledger-shows-its-lines-unlanded-and-the-rest-heads--in-force-except-its-cost-line-on-a-tie-it-cannot-settle-superseded-2026-10-17) — except its cost line on a tie it cannot settle (superseded 2026-10-17)
- 2026-10-14 — [The commit tooling is frozen, a landing is one command, and a release reads git](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-14--the-commit-tooling-is-frozen-a-landing-is-one-command-and-a-release-reads-git--in-force-except-ruling-2s-push-superseded-2026-10-17) — except ruling 2's push (superseded 2026-10-17)
- 2026-10-17 — [A session commits finished work unasked, and a commit stays local until the owner says push](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-17--a-session-commits-finished-work-unasked-and-a-commit-stays-local-until-the-owner-says-push--in-force)
- 2026-10-17 — [A tie the ledger cannot place is this change's where every place is, and refused where every place holds a line of it beside another's](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-17--a-tie-the-ledger-cannot-place-is-this-changes-where-every-place-is-and-refused-where-every-place-holds-a-line-of-it-beside-anothers--in-force)
- 2026-10-17 — [The commit tool lists a removed path under its own name, whatever git would pair it with](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-17--the-commit-tool-lists-a-removed-path-under-its-own-name-whatever-git-would-pair-it-with--in-force)
- 2026-10-24 — [Every figure carries a tooltip that says where it came from](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-24--every-figure-carries-a-tooltip-that-says-where-it-came-from--in-force)
- 2026-10-26 — [A fixture, once built, stays; only a check of setup deletes one](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-26--a-fixture-once-built-stays-only-a-check-of-setup-deletes-one--in-force)
- 2026-10-28 — [The driver finds a kept fixture by its marker; a session's own is the recipe's marker with `@<tag>`, and a marker on two documents stops the run](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-28--the-driver-finds-a-kept-fixture-by-its-marker-a-sessions-own-is-the-recipes-marker-with-tag-and-a-marker-on-two-documents-stops-the-run--in-force)
- 2026-10-29 — [A run's own leavings are its own to remove; the 2026-10-26 ruling relaxed the asking and preserved nothing](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-10-29--a-runs-own-leavings-are-its-own-to-remove-the-2026-10-26-ruling-relaxed-the-asking-and-preserved-nothing--in-force) — except its limit to a run's own leavings (superseded 2026-12-02)
- 2026-11-06 — [The disclaimer carries no registration number](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-06--the-disclaimer-carries-no-registration-number--in-force)
- 2026-11-10 — [The developer reference is published, not shipped](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-10--the-developer-reference-is-published-not-shipped--in-force)
- 2026-11-12 — [One slice per agent, about ten ledger rows per session](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--one-slice-per-agent-about-ten-ledger-rows-per-session--in-force)
- 2026-11-12 — [Unpushed commits are named at the end of a turn](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--unpushed-commits-are-named-at-the-end-of-a-turn--in-force) — the template beside the checkout superseded 2026-11-18 (the template is folded in)
- 2026-11-12 — [The release workflow scans the tree once](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--the-release-workflow-scans-the-tree-once--in-force)
- 2026-11-12 — [A release is versioned by its day](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--a-release-is-versioned-by-its-day--in-force)
- 2026-11-12 — [Changelog fragments, and a major rolls the logs](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--changelog-fragments-and-a-major-rolls-the-logs--in-force) — except that a roll is run on the owner's ask and no release waits on it (superseded in part 2026-11-26)
- 2026-11-12 — [A later roll carries the live index forward](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--a-later-roll-carries-the-live-index-forward--in-force)
- 2026-11-12 — [A tag needs a recorded walk result for every required walk](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--a-tag-needs-a-recorded-walk-result-for-every-required-walk--in-force) — except that the smoke walk is the only required walk, and it alone is held to the runtime tree (superseded in part 2026-11-26)
- 2026-11-12 — [A release commits before its live session and tags its docs commit](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--a-release-commits-before-its-live-session-and-tags-its-docs-commit--in-force-r15s-by-procedure-qualified-2026-11-15-a-topics-landing-is-guarded) — R15's "by procedure" qualified 2026-11-15 (a topic's landing is guarded); there is no docs commit, and the tag is on the release commit (superseded in part 2026-11-26)
- 2026-11-12 — [Topic and parked branches return, opened and landed by one tool](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--topic-and-parked-branches-return-opened-and-landed-by-one-tool--in-force-except-which-work-takes-a-branch-superseded-in-part-2026-11-15) — except which work takes a branch (superseded in part 2026-11-15)
- 2026-11-12 — [A new phase is a clean session, its own orchestrator](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-12--a-new-phase-is-a-clean-session-its-own-orchestrator--in-force)
- 2026-11-14 — [A field with nothing imported stays blank](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-14--a-field-with-nothing-imported-stays-blank--in-force) — superseded in part by "2026-11-28 — A surface that cannot work without an import may say, in one line, which book to import"
- 2026-11-15 — [Every agent and session starts on a model chosen for its work](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-15--every-agent-and-session-starts-on-a-model-chosen-for-its-work--in-force)
- 2026-11-15 — [A new feature is built on a topic branch](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-15--a-new-feature-is-built-on-a-topic-branch--in-force)
- 2026-11-15 — [A topic is synced between landings, and `land` keeps its lease and the release window](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-15--a-topic-is-synced-between-landings-and-land-keeps-its-lease-and-the-release-window--in-force)
- 2026-11-16 — [A UI element is designed and approved before it is built](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-16--a-ui-element-is-designed-and-approved-before-it-is-built--in-force)
- 2026-11-18 — [Work is checked twice: its unit suites, and the land's gate](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-18--work-is-checked-twice-its-unit-suites-and-the-lands-gate--in-force-its-measured-paragraph-superseded-in-part-2026-11-18) — its "Measured" paragraph SUPERSEDED IN PART 2026-11-18
- 2026-11-18 — [A change.json key the tool ignores, or a file it leaves, is refused](https://github.com/NocTempre/acks-module-template/blob/a85dd503534ec040653930309ad6a2860944c23d/docs/DECISIONS.md#2026-11-18--a-changejson-key-the-tool-ignores-or-a-file-it-leaves-is-refused--in-force)

## 2026-11-13 — 28. The walk runner records every walk; suites are discovered

**Problem.** The template's release preflight now refuses a tag while a
required walk has no current result in `aia-tmp/live/walk-results.json`
(template DECISIONS, 2026-11-12, "A tag needs a recorded walk result for every
required walk"). This repo's runner kept no verdict past the console, 52 of
its 65 walks set their exit status as `passed === checks.length ? 0 : 1`, so a
walk that ran no check exited 0, and `run-tests.mjs` named its 205 suites by
hand.

**Ruled.** The module's half, built to that entry's contract:

- `tools/live/run.mjs` records each attempt through the synced
  `tools/walk-results.mjs`, and exits 0 only when every walk it ran reduced to
  `passed`. Before, a walk that exited 0 with no FAIL read green whether or
  not it reached its end. `--list` shows each record and whether it is still
  current; `--classify` puts a ledger row on a non-pass, reading the ledger
  from `ACKS_BUG_LEDGER`, a machine variable, so no ledger path enters the
  repo.
- `partial` is set for every walk of a run whose environment carries a
  variable that narrows a walk (`PARTIAL_VARS` in `run.mjs`), even a walk that
  ignores it: a subset recorded as the whole costs more than a whole recorded
  as a subset.
- Each walk prints `WALK END` through `tools/live/_walk.mjs` `walkDone()` as
  the last statement of its `try`, and `WALK BLOCKED:` through `blocked()`
  where a seat is not its own. Only that condition was converted: a missing
  seat user, an unimported book and a fixture in the wrong shape stay errors,
  because each can also be the code's fault. `validate-extra.mjs` §4b fails a
  walk that does not call `walkDone()` exactly once.
- `run-tests.mjs` finds its suites by glob (`tools/test-*.mjs`,
  `tools/importer/test-*.mjs`, `discord/test/*.test.mjs`) beside an exclude
  list whose entries must name files that exist. Discovery added three
  discord suites nobody had listed. The eight OSE importer suites are
  excluded, since `tools/importer/validate-extra.mjs` already runs them.
- The owner's R17, "The local-only rules tests run once on the working tree
  after step 5's precheck, by a `run-tests` flag P2 adds": `--rules`, as
  `npm run test:tree`, fails when `tools/rules-tests/` is absent or empty.
- `audit-imports.mjs` runs as validate-extra §11 and fails validation.
  `audit-styles.mjs` runs as §12 and reports its count without failing. It
  carries 54 open findings, and its header had claimed a validate run that
  never existed.

**Cost.** A run with `STAGE` set reads partial, and three walks cover less
than the whole by default: henchmen's second stage and monsters-leaders'
stages 4–7 run only with `STAGE` set, and markets with `STAGE` set prints no
`WALK END`. That is ledger row T-0523. Exit 4 is new: the runtime tree could
not be read or a result could not be recorded. A peer's runtime edit during
a walk marks it as changed during its run.

## 2026-11-13 — 29. Only what the module and the current system write is served — SUPERSEDED IN PART 2026-11-28

**Ruled** (owner, 2026-11-12, for the Public Beta release): "Legacy support
out." It follows the owner's 2026-11-11 words for the close-out, "cancel any
new time on tools designed to repair previous versions" and "Repair broken
imports is not the same as fix previous versions of imports. The former is
still approved." Amended the same day, after the `acks` 14.1.0 migration
runner was found to write only its stamp: `lib/patches/legacy-source.mjs`
and the `lib.stampedRecords` repair check stay, because worlds on the current
system still hold the old record shape. **Superseded 2026-11-24** (this
amendment only): both are deleted, since `acks` 14.2.0's migration repairs the
record itself; the lib ruling of that date, in `docs/lib/DECISIONS.md`, names
the evidence.

**The test.** Each item was read, not judged by its comment: who calls it,
and whether anything the current module or the current `acks` system still
writes the shape it handles. What only an earlier version of this module (or
one of the standalone modules merged into it) wrote is removed, with no
migration in its place. What the current system or the current module still
produces stays, under whatever name it carries.

**Removed:**

- The carry-over from the retired standalone importer (`migrate.mjs`,
  `legacy.mjs`, the `importerScopeMigrated` and `shelf` settings and the
  guard that kept the built-in importer off while the old module was
  enabled); `module.json` still declares the conflict, since the two would
  write one library.
- The `@PdfText` placeholder repair (`legacy-text.mjs`, its step in Import
  Everything and its api key): no current writer makes the tag. Ledger row
  T-0368, a placeholder that step left, closes with it.
- The `effectsFrom` stamp's repair check; `effectsOriginOf`, which every
  current writer calls, stays.
- The retirement of per-map Adventures (`retireMapAdventures`,
  `kind.settlementAdventure`): nothing has written one since the book
  Adventure replaced them.
- The location data model's fold of the standalone module's loose market
  fields into `market` (`location-migrate.mjs`), and the henchmen ready-time
  sweep that cleared market postings on a location below schema version 2,
  with its `schemaVersion` setting, which nothing read.
- The two previous-version tools built on 2026-11-11, which the owner had
  asked to see walked: the class builder's correction of a saved racial value
  of 0 with no race to -1 at load, and the `henchmen.monsterEmployers` repair
  check. Asked on 2026-11-13 whether they go, the owner answered "Remove both
  (Recommended)". That is the new evidence the classes entry of 2026-11-11,
  under seven days old, is superseded on.
- The ability flag migration (`thiefSkill`, `levelFactor` onto the throw) and
  the language migration (ability-typed `def.language.*` items, carrier entry
  names); the formation entry of 2026-11-11 that names the first is
  superseded in part on the owner's 2026-11-12 ruling.
- The battlemap's hand-declared routes (`hexRoutes`) and the scene control
  that converted them to road walls; roads are walls.
- Markets' `hubShift` ordinal and `dmKnowledge` with its move into report
  items; a location's string argument to `slanderCountFor`; the table
  documents' lookup of a table or folder by name from before it was stamped.
- `passengerCost`'s unread vehicle argument, `travelMultiplier`'s `road: true`
  and a settlement board's pre-`hour` night flag, read from a stored board
  and accepted by `patchSettlement`.
- Equipment: `isLegacyImport` (an offline run of the importer's weapon path
  over the printed grid bound 25 melee weapons, every one with a size and none
  with a tag), the `thrown`, `handy` and `hands` item flags nothing writes, a
  named item's stored `max`, and the `equipment.railClothing` repair check for
  garments written before the clothing hooks.
- The importer's repairs of what an earlier importer wrote wrong: the four
  equipment sweeps (`repairEquipmentAbilities`, `repairAnimalItems`,
  `repairShieldVariations`, `repairPricedSubtypes`), `repairAmmoWeapons` and
  `repairClassLadderKeys`; the language import's retype of an ability-typed
  language; the location store's read of a bare handle; and an ability with
  no `effectsFrom` stamp read as unverified for its `unaudited` tick. The
  current importer writes none of these shapes, so each was a fix of a
  previous version's import, which the owner's 2026-11-11 words set apart from
  the repair of a broken one. Prune (`danglingAbilities`) stays: it reads the
  world against the cookbook as it stands.
- Lib: the `lib.mountPairs` check and the read of the rider and mount pair
  from before mounts were attachments, with the cleanup that converged it;
  the `lib.mergeResidue` check and its macro, Clean Up After the Merge (GM),
  which §11 ruled for the separate modules' leavings; the `embeddedBundles`
  check's market purchase from before purchases unpacked; the group data
  model's fold of a single-stack group into `stacks`; this module's earlier
  status id for Hidden; and the two ready-time sheet sweeps, the monster
  landing-sheet pin and the one-time release of hirelings from the Follower
  Card, with its `retainerCardsReleased` setting.
- Formation: `mergeFogCopies` with its macro, Merge Fog Copies on This Scene
  (GM), and the complete-snapshot flag a lost party's fog restore read for
  snapshots taken before it; the `hexStock` check's ids for stocked points
  written without one; and the `partyActors` check's report and fix of a member
  held by two parties, which the current membership writers refuse. The
  formation api is version 23.

**Kept, as current-version paths:**

- `migrateDefenseBands` (monsters): the importer still writes a monster's
  defence-band effects as a joined string, and this sweep is what turns them
  into the set the data model stores.
- `lib.legacyEffectKeys`: Active Effects authored under `acks` 14.0.x still
  carry the old field names, in the worlds `legacy-source.mjs` is kept for.
  Asked, the owner answered "Keep it (Recommended)". Removed 2026-11-28, see
  `docs/lib/DECISIONS.md`.
- The chargen "legacy row path" (`grantRowEntries`), the whole grant for a
  template row with no bundle; the equipment setters on the Construction tab;
  the base-type guess every item depends on; `WALL_DOOR_TYPES`, core 14's
  plain constant; `canEnter`'s boolean `road`, which its one caller still
  passes from the country reader.

**Cost.** A world built on an earlier version and never repaired or
re-imported keeps whatever shape that version left; the release notes say so
once, and a repair or a re-import is how such a world catches up.

## 2026-11-13 — 30. A major's gate is 47 walks, and the rest are suites — SUPERSEDED IN PART 2026-11-26

**Problem.** A major requires every walk in `tools/live/` (§28), and the set
had grown to 69 walks, about 265 seat-minutes of one world, with no recorded
reason for most of them to be walks. The owner, on seeing the audit: "I am
skeptical these test walks are necessary or doing more than proving import
value = import value." Most of what the retired walks asserted was a value
read back from a document the same code had just written.

**Ruled.** The owner took the audit in two steps, "B in prep for A" and then
"A: full apply". A check stays a walk only where a real server, a real seat or
a real browser is the thing under test. Everything else runs offline on
invented values, and a check that needs the Judge's own copy of a book lives in
the local-only `tools/rules-tests/` and never in a repo.

- **Retired with nothing carried:** `importer-bookless`,
  `importer-item-repair`, `location-judge-owner`, `formation-live-findings`.
- **Retired after a fold into a kept walk:** `classes-hit-points` into
  `classes-level-cap`; `location-house-spoil` into `location-storage-intent`;
  `importer-adventure` and the AX1 table roll into `importer-ax1` §3;
  `lib-cast-seam` into `magic-cast-summon`; `lib-missing-images` into
  `window-contract`.
- **Merged:** `formation-mapper-vulnerable` into `formation-mapper-mapping`;
  `henchmen-search-steps` into `henchmen-blocked-classes`;
  `classes-levelup-roll` into `classes-hp-record`; `importer-everything` into
  `importer-force-repair`.
- **Moved offline onto invented values:** the equipment layer and weapon-row
  walks, `importer-ax1-markets`, `henchmen-cultures`, `formation-party-skills`
  (`tools/test-party-skills.mjs`), `importer-class-rows`
  (`tools/test-class-sheet.mjs`), `monsters-leaders` (the generated-repertoire
  and leader suites; the Player's pin without a write folded into
  `monsters-encounter`), and the bindings of `importer-characters` and
  `importer-ax1-text`.
- **The smoke walk grew.** `window-contract` re-reads its recorder after the
  windows open, fails on a logged error, lists warnings, and opens every
  registered settings menu, the storage manager and one compendium.

**Rejected.** Keeping a walk for each recipe section: a section whose steps no
check drives stays a by-hand pass in its recipe, which says so, since a walk
that only repeats an offline suite costs a seat-minute per run and proves
nothing the suite does not. Trimming the kept walks' redundant checks in the
same change: each trim is a live-surface edit nobody can verify without a
world, so it waits for whoever next touches that walk.

**Cost.** Coverage the audit judged redundant is no longer checked by any
walk or suite: a Player seat's hand-out and shelf visibility of imported
characters, the Books-tab census row, a deleted carried item coming back under
its id, and the system's own cast with no claimant. Every edited walk is a
live-surface edit that nothing offline ran; the first major's gate walks them,
and a red result there is a finding, not a regression of the retirement.
`equipment-weapon-nulls` and `location-notes-tab` are red and stay on the
ledger (T-0531, T-0532), unfixed here; T-0533 and T-0534 carry two IP notes
the audit found in walks.

## 2026-11-14 — 31. A call meant for callers is published from its own file, and the docs are held to the namespace

**Problem.** The formation guide documented seven saved-marching-order calls
for macros, and none had ever been on `acksExtras.formation`: each feature
hangs a hand-written object on the namespace, the reference (§26) mirrors
those objects, and nothing collects a function from the file that defines it.
A front-door rewrite found the gap and deleted the guide section. Asked "The
formation saved-order calls (saveTemplate, applyTemplate, getTemplate,
deleteTemplate, reconcile) were documented as a macro API but are not on the
public acksExtras.formation api; the guide section was deleted. Keep them
internal or publish them?", the owner answered: "These should get grabbed by
the api publisher, if not that needs fixed, not this canary case".

**Ruled.**

- **A file publishes its own calls.** A file holding calls meant for a macro or
  another module ends with `export const publicApi = { … }`, identifiers only
  (a `key: identifier` entry renames on the way out), with a docstring naming
  the namespace that holds it. The feature's entry imports it and places it,
  as a group (`marchingOrders: marchingOrdersApi`) or spread at the top. The
  extractor reads it like any other literal, so the API page prints each
  call's own docstring.
- **Five checks, in the reference's problems.** R1: a `publicApi` no namespace
  reaches. R2: a file with a `publicApi` reached any other way (a hand key, a
  namespace import), so the manifest is the whole of what its file publishes.
  R3: a call in a manifest with no docstring. R4: a key reached twice where one
  route is a manifest. R5: an `acksExtras.<namespace>.<path>` in the README or
  `docs/` (the logs, `wip/`, `releases/`, `site/` aside) that the namespace
  does not hold; a first segment that is no namespace is a hook name and is
  skipped. They fail `tools/test-reference.mjs` in `npm test`, the site sync
  in `validate`, and the pages build.
- **The 18 hand-written objects stay.** A file converts whole or not at all,
  and R2 fails a conversion that leaves a hand line behind.
- **Where the formation calls live.** Asked where the seven live, with A
  grouped under their source names (recommended), B at formation's top level,
  or C grouped and renamed, the owner answered "C: grouped and renamed":
  `acksExtras.formation.marchingOrders` holds save, apply, get, list, delete,
  formUp and reconcile, and the guards name the call a macro typed.

**What the checks cannot see.** An unmarked function written in a doc by its
bare name: the canary was written exactly so, and no rule can tell
`saveTemplate(formation, name)` from prose. The convention closes it: a doc
names a call by its full `acksExtras.` path, which R5 then holds to the
namespace. A function nobody marks and nobody documents stays internal, which
is the intent: 3,210 exports under `scripts/` reach no key.

**Rejected.**

- *A docstring tag (`@api`) read at runtime.* A function's source text at
  runtime excludes its leading comment, so collecting tags needs generated
  code in `scripts/`, which the shared tree's edit ledger never attributes.
- *Hand assembly plus a gate on documented-public exports.* Doc mentions alone
  cannot define the set (bare names), and adding a tag states "public" twice.
- *A runtime `publish(fn)` registry.* It depends on import order and turns
  declarations into values the extractor cannot follow.
- *A whole-file namespace import.* Right for a file whose every export is
  public; for the saved orders it would also publish six exports nothing
  documents as calls.

**Cost.** The ten formation keys the entry hand-published from
`formation-model.mjs` moved into that file's manifest under the same keys (R2).
Two repeats with no manifest involved, `henchmen.rules.arrivalSplit` and
`vehicles.OFFICER_STATIONS`, are still settled by last-wins and not gated;
generalising R4 waits on their owners. A recipe that reached an unpublished
function through an `acksExtras` path now imports the function's file in page
context instead.

## 2026-11-14 — 32. Four one-time conversions go, one slice per feature

**Ruled** (owner, 2026-11-13, plan §31.11, on the four readers left after
entry 29): "Delete, slice per feature (Recommended)". Each went in its own
commit on 2026-11-13, under entry 29's test: nothing the current module or
the current `acks` system writes still holds the shape it handled.

- battlemap: `foldPaintedClimate` (with `paintedClimateOf` and
  `PAINTED_CLIMATE`) and `settleRegionsOnly`. The brush paints no climate
  regions, and `paintHexAt` makes every region on a regions-only layer already
  settled. This supersedes in part "The climate is the map's" and "The map
  shows one mode at a time".
- location: `storage-intent.mjs` whole, with `clearDefaultStorageOnce` and the
  `storageByIntent` world setting. Storage on a place is only what a GM
  switched on. This supersedes in part "Storage is switched on by intent".
- equipment: `resolveWeaponGroupPick`'s branch that read a bare category key.
  No current path stores one. This supersedes in part "A Martial Training pick
  grants its option's own weapons".
- vehicles: `normalizeTeamRows` and the sheet's `_onRender` that called it.
  This supersedes in part "The team has two halves: abstract rows, real
  attachments".

**Cost.** A world that still holds one of those shapes is not converted: it
starts new, or deletes its imports and imports again (the Beta's upgrading
note).

## 2026-11-14 — The Discord bridge leaves `main` for a parked branch — SUPERSEDED IN PART 2026-12-01 (how it is restored)

**Ruled by the owner** (2026-11-14): "Can you park the discord bot as well,
similar to the OSE imports? I'm not ready to release that beyond personal
testing".

**Ruled.** The whole bridge line leaves `main`: `scripts/bridge/`, its
templates and stylesheet, the `discord/` service and its `discord.js`
dependency, its suite and walk, the `ACKS-BRIDGE` lang keys, and `docs/bridge/`
and its guide, with the rows and links in the docs and the docs site that
named them. What stays is what a world already wrote: its settings and flags
remain in that world as stored data nothing reads, and the module ships
nothing for them. The line lives on `parked/bridge`, which holds `main` as it
stood with the feature whole; restoring it is a merge of that branch.

**Rejected:** keeping the module half on `main` behind a switch, because its
two settings menus would show with no client behind them.

*Cost:* a dev install junctioned to `main` has no bridge, so the owner's own
testing runs from a checkout of the parked branch.

## 2026-11-18 — The template is folded into this repo

**Owner ruling.** "the release gates (full workflow toolchain really) need a
full audit. They are hold-over from when the repo was very different in scope
and structure. For example, module template seems redundant now." On the
audit's cut C1, fold the template into this repo: "Yes, plan it", then
"Implement".

**Evidence.** The template's `manifest.mjs` listed this repo as its only sync
target. A toolchain change was a template commit and push, a sync, a land here
under a full gate, and a push; this repo took 21 sync commits in the month to
2026-11-18. The live walks loaded their capture driver from the template's
checkout, and a tag was built by the template's workflow as its `main` stood
that day.

**Ruled.** The toolchain is this repo's own, and is edited here: `.claude/`
(skills, rules, hooks, agents, settings), `tools/validate.mjs`,
`build-packs.mjs`, `ip-scan.mjs`, `ip-quarantine.mjs`, `release-preflight.mjs`,
`logs.mjs`, `walk-results.mjs` and `.githooks/pre-commit`. The capture driver
is `tools/live/_capture.mjs`. The 14 suites that test those tools are
`tools/toolchain-tests/test-*.mjs`. They stay out of `npm test` and the land's
gate, as they were: one sequential run took 1,648 s. A change to a tool runs
the suite that covers it, and `.github/workflows/toolchain-tests.yml` runs
them on a push that touches what they cover. The release procedure is
`.github/workflows/release.yml`, whole. `docs/TOOLCHAIN.md` and
`docs/LICENSING.md` live here, TOOLCHAIN with its section numbers kept. The
sync tool, the scaffolder, the skeleton, the manifest, the drift workflow, the
nightly script and the skills `acks-sync-toolchain` and `acks-new-module` are
gone. No gate changed what it checks.

The template's `docs/DECISIONS.md` is not copied. The `## In force` index
above names each of its rulings that still governs, at the commit the fold
copied from. A new toolchain ruling is an entry in this file.

**Superseded**, among the template's rulings. Whole, so they take no index
row: "The template's own tree was outside every gate it publishes"
(2026-09-09), "The sync reads canon from a commit, holds what git cannot give
back, and fails a target it did not read" (2026-10-08), "`blank-template/` is
retired, and the scaffolder says whether the module it built is level with
canon" (2026-10-09), "This repo's hook runs the quarantine in `skeleton/`, and
no copy of it sits at the root" (2026-10-10). In part, as their rows say: the
sync's half of "The worktree that renamed a repo, and the sync that ran ahead
of the push" (2026-08-05), the sync's and the scaffolder's halves of "The
pre-commit hook is committed as an executable file" (2026-10-10), and the
template's checkout in "Unpushed commits are named at the end of a turn"
(2026-11-12). That last ruling is under seven days old; what it did not know
is the single consumer above.

**Cost.** No one-command scaffold for a second module. Toolchain commits enter
this repo's history. Nothing compares `LICENSE` or a toolchain file with a
second copy, so a hand edit to one is caught by review and by its suite.

## 2026-11-24 — A release is asked about when it is called, and at no other time

A plan for the `acks` 14.2.0 repair listed "The release. Its kind, and whether
it waits for every break slice" among its owner decisions. The owner: "Doesn't
matter for defining work package, asking this is a project bug that needs
squashed." The same ask had been stopped once before, on 2026-11-11: "Stop
asking about a release type." That ruling was kept as one campaign's, in a
session's memory, so the next plan asked again.

**Ruled.** The kind is asked when the owner calls a release without naming it
(`/acks-release`), and nowhere before. A plan, a brief, a report and a wrap-up
carry no question about a release's kind, its timing or what it waits for. A
work package is its slices; which release carries them is the owner's, said
when they want one. The rule is TOOLCHAIN §4, "Release kinds", and `CLAUDE.md`
points at it.

**Rejected.** A gate, which `CLAUDE.md` asks for when a written lesson recurs.
The question is asked in a session's own messages and in a plan's prose. A
Stop hook is handed the first and a docs check could read the second, and in
neither does a pattern tell a question about a release from a mention of one.
The rejection is the session's that wrote the rule, not the owner's.

**Cost.** A slice that carries a migration, a setting or a new surface is no
longer flagged for the owner's eye while it is built. The release that ships
it names them in one line when it is cut (`acks-minor` §1).

## 2026-11-25 — A minor's walk is run once, and again after a fix — SUPERSEDED 2026-11-26

**Problem.** A walk's result was bound to the whole runtime tree, so one byte
anywhere in the module made every recorded walk stale. A minor with a dozen
landings walked each surface after its own landing and then all of them again
after the last one. The owner: "A walk result goes stale on any runtime byte
changing, anywhere in the module = bad rule for anything non audit", then "one
walk for bug detection and a repeat post-fixes is enough" and "This is hobby
grade, does not need byte hardened".

**Ruled.** For a minor and a hotfix, a required walk's result is current when
its attempt started after the last release's tag. A walk that did not pass is
run again after its fix, and the latest attempt wins, as before. A major keeps
the whole-tree binding: it is the audit. In every kind a result is still
refused where the runtime changed during the run, where the walk's own file
changed since, where the run was partial, and where a non-pass is not
classified. `evaluate` in `tools/walk-results.mjs` takes the tag's time as
`since`; the preflight passes it for a minor and a hotfix, and the runner's
`--list` judges the same way.

**Rejected.** Binding each walk to the paths its feature can reach, by folder
or by import graph. It is the general answer, and the nine topics open on the
day all wrote `lang/en.json` and most wrote `scripts/lib/`, so a scope that
includes those two stales nearly as much as the whole tree, and one that
traces imports is a tool to build and keep. The owner's rule needs neither.

**Cost.** In a minor, a landing can break a surface that was walked before
it, and nothing marks that walk as owed again. A release's landings therefore
come before its walks where that is possible, and a session that knows a
landing reached a walked surface runs that walk again without being told to.

## 2026-11-25 — Each walk runs under the landing lease — SUPERSEDED 2026-12-02

**Problem.** Walks and landings shared one tree and one world, and kept off
each other by messages through the hub session: a landing waited for a word
that the walks were between runs, and a walk waited for a word that the landing
was done. A landing that moved the runtime tree in the middle of a walk made
the walk's result refused, and the word could be late or wrong.

**Ruled.** `tools/live/run.mjs` takes the landing lease of
`.claude/skills/acks-commit/lease.mjs`, the one `acks-commit` and
`acks-branch land` hold from their gate to their commit, around each walk: before
the walk's runtime tree id, given up after the closing id, on a pass, a failure,
a throw and a signal. The holder is named `walk:<name>` with the session. It is
one lease for each walk and never one for a batch, and the runner stands aside
for a moment between two walks, so a landing that waits (it looks again every two
seconds) goes in between them. A lease another run holds is waited for, the
holder named, for an hour at most; past that the walk and those after it are not
started, nothing is recorded and the runner exits 5. Nothing skips the lease;
`--list` and `--classify` take none. The runner already took several walks and
went on after one that was not a pass, so that stays. The owner: "Yes do the
workflow as you describe, implement the recommendations etc".

**Rejected.** A hub message as the hand-over between a landing and a walk
(the practice until now), and a lease held for a whole batch, which would keep
every landing out for the hour a batch takes.

**Cost.** A landing waits for the walk that holds the lease, a walk's length at
most, and a walk waits for a landing's gate, about six minutes. A session that
runs `acks-commit` while it runs a batch waits for its own batch's walk.

## 2026-11-26 — Tools follow Foundry's permissions; what is built ships, and the rest is on the roadmaps

**Ruled.** The owner, 2026-11-25: "Tool permissions are hardcoded (e.g. summons) by server role instead of
object ownership, only judge secrets are supposed to be an exception to this rule." The owner, 2026-11-26:
"role permission is out except the completed batches and the first wave that was scheduled for this release",
and "clean up what's built, roadmap rest". Standing: "follow foundry permissions, don't invent new ones"; where
the automation would refuse, a player is blocked and a Judge is warned ([lib](lib/DECISIONS.md), 2026-11-14,
"Where the automation would refuse, a player is blocked and a Judge is warned").

- **What ships.** Summons and spells, the party sheet, places and storage, hirelings and service, and the legacy
  ledger follow ownership. Each feature's 2026-11-25 entries say how.
- **What every later row follows**, as those entries applied it:
  - a press follows ownership of every document it writes;
  - a press from a seat that is not a Judge's runs on the Judge's client, through a relay that reads the
    sender's ownership there;
  - creating a document reads Foundry's own permission (`game.user.can`), never the role;
  - a Judge's secret stays the Judge's, and a control that hides something keeps hiding it when its seat changes;
  - a step the page gives the Judge by name stays the Judge's press, recorded as printed procedure;
  - a seat that can do nothing with a control is not shown it.
- **The owner's selection of 2026-11-25** (the session's wording, selected): all thirteen of the listed "the Judge's"
  rulings are reversed. Built, each in its feature's 2026-11-25 entry: sacrifice facts and the power ledger
  ([magic](magic/DECISIONS.md), "The sacrifice window follows ownership of the caster"; "The power line opens
  from a tag, and its controls are the character's owner's"); a trap on a place ([formation](formation/DECISIONS.md),
  "A member-owner presses the mode's own clock and day, and drops onto a place they own"); the water penalty and
  the crossing presses (formation, "The crossing, a member's landing and the Trapbreaking modifier follow
  ownership"); the dungeon haul's Search here ([scene-search](scene-search/DECISIONS.md), "A member-owner's
  Search here opens the session"). Not built, on the roadmaps: the treasure deal panel, deal toggles, roll mode
  per pot and arms select; the scene search screen; the Books tab's Remove; class choice at level-up. Class
  choice at level-up was selected while the owner answered "follow raw" twice in the same send, so the work
  that builds it puts it to the owner first.
- **Rejected.** Finishing a half-converted window in this release: the owner's words put it out.
- **Cost.** Some windows mix ownership and role controls until their rows are built. Each is a row in its
  feature's ROADMAP; the role reads that stand in for a permission Foundry lets a world grant are one row in
  [ROADMAP.md](ROADMAP.md).

## 2026-11-26 — One release path: kinds are retired, the smoke walk is the live gate, and no release waits on a document

**Problem.** One day after "A minor's walk is run once, and again after a
fix", a release session ordered every walk run again as a "release batch" on
a frozen tree before the cut, and told the owner the release waited on it.
The earlier ruling had changed one clause of the gate and none of what a
session reads first. The preflight still built a required list from every
walk a recipe names, so a walk written for a landing joined the gate by
itself: `tools/live` held 135 walks, 48 of them written in two days. A major
or a minor still owed a shot for every Added and Changed bullet, and 95
bullets carried none. Each session was still told to establish a release
kind, which chose among three tables of those obligations.

**New evidence.** The owner, 2026-11-26, on that order: "Why is release batch
reruning checks at all?", "THIS WAS ALREADY CALLED OUT AS A CRITICAL MISS",
"Only what changed needs checked, and that's part of the implement land", "A
rewalk is only needed when requested (bug hunt or audit) or fails a smoke
test on final inspection (throw errors, fails to capture snapshot, etc)", and
"The defects are mostly design and HMI, I need results faster and more
efficiently, checks are for stability/error detection only, not critical
stress test". On the list: "Why is there a required list?", and to "Remove
the required walk list and gate releases on the smoke test, starting with
this release?", "Yes, remove it". Then: "The documentation is a separate ask.
The whole concept of hotfix, minor and major are retired. We're going to
rolling release." and "So dropping mandatory screenshots for all surfaces is
removed. Do include the directions on where to find each feature using the
project vocabulary".

**Ruled.**

- A walk is there to find instability and errors: the surface opens, its
  presses run without throwing, and its writes land. It is not a stress test,
  and it does not judge design or handling, which the owner finds in use. A
  walk that fails for a fault of its own script is classified and left; it is
  not repaired in a loop to get a pass.
- There is one release path and no release kind. A release is cut from `main`
  when the owner calls for one, and `tools/release-preflight.mjs` takes no
  kind.
- The live gate is the smoke walk, `window-contract`: a real load with no
  thrown error, passed on the release's own runtime tree. There is no list of
  required walks, and a recipe that names a walk requires nothing.
- A change is checked on its own surface as part of its landing. A walk is
  run again only when the owner asks for it (a bug hunt, an audit) or when
  the smoke walk fails on its surface.
- No release owes a screenshot, a guide step or a gallery row. Documentation
  is its own task, done when the owner asks for it.
- A changelog bullet that names a feature says where it is found, in the path
  vocabulary of `.claude/rules/docs-doctrine.md`.

Two readings of those rulings are the release session's and not the owner's
words. What only a major did (rolling the logs, re-issuing each ROADMAP,
rolling the bug ledger, holding every walk to the tree) is done when the
owner asks for it and gated by nothing. A changed surface with no
`TESTING.md` recipe is a note in the preflight's output and no longer a
refusal.

This supersedes the 2026-11-25 entry whole, the gate of 2026-11-13's entry 30
(a major's 47 walks), and the 2026-08-19 ruling that the recipe walk is the
whole gate.

**Rejected.** Keeping three kinds with lighter tables. Each table is where the
obligations collected again after a ruling removed them. Keeping the
walk-file hash as the tie between a new check and its first run: it cannot
tell a new check from a comment, and it charged a rewalk for both.

**Cost.** A landing that breaks a surface is found before the tag only where
it throws at load or in a window the smoke walk opens, and otherwise in use
or by a bug report. Nothing rolls the logs by itself, so `CHANGELOG.md` and
each DECISIONS file grow until the owner asks for a roll. A screenshot in a
guide or the gallery goes stale with no check to say so.

## 2026-11-26 — The session board is derived, by a background daemon no session runs by hand — SUPERSEDED IN PART 2026-12-15

The owner, after an orchestrating session kept a hand-patched board page for a
day: "Save the session board. It should be a background python script that is
tied into the work coordination tools so agents don't need to remember to
update it."

**Ruled.** The board is computed, never written. `tools/session-board/board.py`
reads what the coordination tools already keep: git (main against the remote's
main, read with `ls-remote`; topic and parked branches; the version against its
tag), the landing lease, the edit ledger, the walk runner's results file, the
intake ledger and each session's task list. The task list is the one source no
tool kept, so a PostToolUse hook on the plan tools records every call
(`board.py feed`); an agent already keeps that list for the app, so feeding
the board costs it nothing it does not already do. A SessionStart hook starts
the daemon where none is alive.

- The daemon outlives the session that started it. That is the point of it,
  and it is the one process exempt from `shared-tree.md`'s "what you started,
  you stop": it holds a lock so one runs per repository, exits after eight
  hours with no source change, and `board.py stop` ends it.
- It is Python in a Node toolchain because the owner asked for Python. It uses
  the standard library alone, and the hooks swallow a missing interpreter, so
  a machine without Python loses the board and nothing else.
- The intake ledger is LOCAL-ONLY, so its titles and notes never reach the
  page: ids, statuses and counts only. The page is served on 127.0.0.1 alone.

**Rejected.** Sessions patching the board by hand. The board went 46 minutes
without a change while work moved ("No change in 46 min?"), because
republishing it was a step each agent had to remember. A Node daemon beside the
other hooks: the owner named Python.

**Cost.** A script cannot publish an Artifact, so the claude.ai copy of the
board is a snapshot taken whenever a session publishes
`aia-tmp/session-board.html`, and only the local page is live. A session that
keeps no task list shows only as its edits.

## 2026-11-27 — A release's smoke walk runs on a test node

**Ruled.** The owner reserved the machine's main Foundry server that day: "I'm
actually going to reserve the local client for my testing now, so it should
not be accessed anymore unless specifically directed". Asked where a release's
smoke walk runs, the owner answered "On the local server", then "Misclick,
test node". So the smoke walk (TOOLCHAIN §4a) runs on a test node nobody is
seated on (`.claude/rules/live-testing.md`, "Test nodes").

- The machine tool's pack install first carries the release's `packs/_source`
  and `module.json` to that node. It compiles them there and restarts the node,
  so the walk loads what the zip ships.
- The walk takes the node's origin, and the release report names the node.
- `acks-release` step 5, TOOLCHAIN §4a and the `live-tester` agent say so.

**Rejected.** The main server: it is the owner's while the machine file
reserves it, and no session joins, drives, shuts down or relaunches it.

**Cost.**

- A pack install restarts the node, so the release waits for a node with
  nobody seated.
- `build:packs` in the tree can still meet the main world's pack locks while
  the owner has it up. That asks the owner; no session shuts the main world
  down.

## 2026-11-28 — A surface that cannot work without an import may say, in one line, which book to import

**Ruled.** The owner, 2026-11-28: "Also a pattern, don't need to waste time
developing missing import cards. A simple "To Use This, Import from XXXX" book
(not verbatim) is fine. That is separate from making sure there should always
be a way to setup a feature manually."

- A surface that cannot work at all without an import may show one line, in
  the module's words, naming the book to import from. A page reference may go
  with it. Nothing more is designed or built for the unimported case: no card,
  no flow, no design board. The owner's sentence is the approved shape for that
  line, so the line takes no `/design` step of its own.
  `ACKS-MAGIC.gnosis.blocked.paceNotImported` already has the shape.
- A single field with nothing imported still stays blank, with the page
  reference alone in its tooltip ("A field with nothing imported stays blank",
  2026-11-14, In force above). Where the boundary falls between a field and a
  surface is the orchestrator's reading. An example: a blank price cell stays
  blank, with its page in the tooltip, while a market window with no imported
  price table at all may say which book to import.
- The line is allowed, not owed. The owner, the same day: "nothing already
  built gets retrofitted. and maintenance work triggers a retirement instead
  of additional work". So a missing-import surface built before this ruling
  stays until work reaches it. A defect, a wording fix or a change around it
  then retires it to the one line, or to the blank field where that is enough,
  and does not repair or extend it. An example: a report that a missing-import
  card's button is clipped removes the card; the button is not fixed.
- The second sentence restates a standing requirement: every feature has a
  hand path a Judge can set it up by (`.claude/rules/ip-doctrine.md`, "A
  printed value found in source is fixed by the work that finds it"). The line
  never stands in for it.

**Supersedes in part** "A field with nothing imported stays blank"
(2026-11-14). Only its clause that no words say a figure is missing is
superseded, and only for this one line; the blank field and its page reference
stand. **Evidence:** the owner's ruling above.

**Rejected.** Making the line a requirement on every surface. The owner's "is
fine" permits it, and a retrofit sweep is the effort the ruling cuts.

**Cost.** A Judge without the book learns which book a surface needs, not
where in it; the page reference, where one is given, is that pointer.

## 2026-11-28 — Checks are used and thrown away, and documents wait for the owner's ask

**New evidence.** The 2026-11-26 order ("park on a branch every walk and test
that is not justifiable"; "The documentation is a separate ask") was carried
out as a removal. Only its walk half was written as a rule, so the lines that
order new recipes stayed and every batch kept adding suites. From v2026.11.27
to adbe2217, 135 commits added 28,193 lines: 10,596 under `tools`, 5,775 under
`docs` and 5,484 of code in `scripts`. The owner: "I parked old tests and I
said STOP WASTE producing more", and "you are saving them instead of
disposing".

**Ruled.** `CLAUDE.md`, "Sizing the task", holds the rule. That the owner's
ask is what admits a kept check or a document is the orchestrator's reading.
What landed before it stays until the owner says. This supersedes the
2026-08-19 ruling's remaining clause, that a new surface's recipe is written
during its build.

**Cost.** A regression on a surface no kept suite covers is found by the next
change's own check, in use or by a report.

## 2026-11-28 — The high-upkeep suites, the walk scripts and the MODEL and TESTING documents are cut — SUPERSEDED IN PART 2026-12-01

**New evidence.** The entry above left what had landed "until the owner says".
The owner said, the same day: "prune main down", "Git history stays", "the
only thing that is repeatable is the import skin", and of the feature MODEL
documents, "Cut MODEL too".

**Ruled.** 193 files leave `main`: 70 suites outside the importer, picked by
how often they were rewritten beside the runtime they cover; 80 walk scripts
and their 2 kits; 21 TESTING recipes; 20 MODEL documents. They stand at
`parked/unjustified-checks` (857d6310). Kept: the importer's 154 suites, 218
others that cost little to keep, the toolchain's, the walk runner, the smoke
walk and one importer walk. How a feature works now is read from its code. A
pointer at a cut document is dropped by the work that next touches its file.
The commit tool refuses a change that adds more checks and documents than
product (`refuseUpkeep`).

**Cost.** A surface whose suite was cut has no offline check, and a reader new
to a feature has no prose account of it.

## 2026-11-28 — Checks, documents and plans are held to a budget, and finished work leaves the tree — SUPERSEDED IN PART 2026-12-01

**New evidence.** The count of a change's added lines, landed the same day,
passes growth that comes forty lines at a time, and nothing removed a plan
whose work had landed: three of the ten plans standing after the cut were
finished and still tracked. The owner: "make sure there are safeguard
procedures against test and documentation bloat (including finished work)
from reoccurring. Git can manage remembering history."

**Ruled.** The commit tool reads `upkeep-budget.json` and holds four counts of
lines to their ceilings: suites and walks, the importer's suites, documents,
and plans. No ask lifts a count over its ceiling; raising one is a change to
that file, which takes the owner's quoted ask, and the ask is in the commit
message too. A new suite, walk or document file takes the same ask. A plan
carries no results, and a finished one is cut to what it left open. The
decision logs and the rolled logs are counted nowhere: one is append-only and
the other frozen. That every ceiling starts at the day's count plus a small
slack is the orchestrator's choice.

**Rejected.** A validate rule: a change of documents alone runs no gate.

**Cost.** A session whose change needs room deletes something first, and a
ruling that needs a new document waits for the owner.

## 2026-11-29 — The owner's answers to the sweep's open rulings, and the order to build the queue

The owner, by the list's numbers: "1) yes, 2) weightless only, unstated is null (where does this come up?), 3) worn/sheath 4) need examples, 5) bump as needed, 6) abilities in general are not case sensitive afaik, when in doubt check RAW, 7) unclear, the template should be for an individual only, the group generator needs a UI rework and new access point, 8) unclear, what does RAW say?" Party sheet: "Sightings yes, feed kept until cleared, unclear about night answers, groups should be able to persist through different travel modes cleanly". And "Build the entire ready to build queue", "Build the deferred held by measurement and adventure effort".

**Ruled.**

1. An item search needs the trader at the market; a Judge is never refused.
2. Capacity 0 holds weightless things alone; an unstated capacity is null and limits nothing.
3. A weapon dropped on a slot that is not a hand is worn there, sheathed.
4. Dropped: read offline, no prose window of the three core books holds a range or a die minus at a signed take.
5. The vehicles API version moves with its surface; 4 stands.
6. A requirement names its attribute in any letter case.
7. The generator template makes one individual; the group generator gets its own window and access point. The class package's bold-cell role is not ruled by it.
8. Waits on the owner (RR ch. 8, *Solicit Buyers or Sellers in Merchandise*).

Sightings are every player's, kept until cleared; a group persists through every travel mode; the night's split is the design's.

## 2026-11-30 — The numbered list's items that change nothing

The owner answered a list of 27 items by number. Those named are in their
features' entries; these were not named and stand as proposed, so any may be
overruled. They keep what is built.

- 3a: a ranged attack shows the side it comes from and picks nothing for it.
- 9a: an unseen encounter stays hidden until the Judge reveals it.
- 10a: no *Walk there* for a journey's found point, which has no price on record.
- 14a: the day's choices are March, Forced march and Camp day.
- 15a: a map snapshot is the Judge's, since a player's fog can hold a distorted map it would mark accurate.
- 21a: the planned shelf locks are dropped.
- 22a: browse-and-load is as built for a seat that cannot make folders. (Superseded 2026-12-09: browse-and-load is retired, importer DECISIONS.)
- 23a: AX2's inferred zone tables are kept.

Items 7 (the bold-cell role) and 8 (a solicitation across a month's end) of the
2026-11-29 entry are closed by items 20 and 17 of this list
(`docs/classes/DECISIONS.md`, `docs/markets/DECISIONS.md`).

A request for a setting-language switch is answered by a roadmap section instead
(`docs/ROADMAP.md`, "SRD mode"); the owner: "Do not follow proposed fix, need an
SRD mode for the roadmap".

## 2026-12-01 — A parked line is restored by undoing its removal, not by a merge

Supersedes in part the parking entries of 2026-11-13 (`docs/importer/DECISIONS.md`)
and 2026-11-14, each of which says restoring its branch "is a merge of that
branch". New evidence: `parked/bridge`, `parked/ose` and
`parked/unjustified-checks` are all ancestors of `main`, so a merge of one
changes nothing. Restoring a line is a revert of the commits that removed it
(the bridge's are e6ef48630, 84db1f7e4 and 33887ea37; the OSE books' main one is
d470be579), or a checkout of its paths from the parked branch.

## 2026-12-01 — End-to-end specs run through Playwright, and only bespoke tests keep a ceiling — SUPERSEDED IN PART 2026-12-19

Supersedes in part the two 2026-11-28 entries on the cut checks and the budget.
New evidence, the owner's words of this day: "ask it to setup E2E tests via
Playwright, it can run them directly in Foundry"; "Yes now. Finish what is in
flight and setup the correct testing. Include retrieving the parked work in the
branch before the recent trim."; "The line budget remains (and probably lowers)
for bespoke tests that require independent maintenance."; "Budget for playwright
tests is not declared yet. If it net saves tokens it can grow with the codebase,
just avoiding a repeat of tests creating zero value add additional work". And a
measurement: the 70 parked suites, all green at the cut, read 40 green and 30 red
on 03785dee3, and no red one traced to a regression in the product (three are
undetermined, T-1147).

**Ruled.** A Playwright spec under `tools/e2e` stands in for a hand walk: it acts
through the surface a user sees, and asserts a visible result and the stored
document. Specs run on a test node, have no line ceiling, and one that only costs
is deleted. A bespoke suite, walk or driver keeps the ceilings, which go down as
specs replace it. The parked files stay parked: they are read for what they
checked, and no suite or walk returns as it was. The plan is
`docs/wip/20261201-playwright-e2e.md`.

**Rejected.** Restoring the 40 green suites (tens of thousands of bespoke lines
for no known defect); a line ceiling or a per-file cap on specs; the old walks
run under Playwright, which keeps the internals-driving that made them go stale.

**Cost.** A surface neither a spec nor a kept suite reaches is walked by hand
until its next change.

## 2026-12-01 — `tools/live` is deleted without waiting a release on the new smoke

The plan's default kept the old smoke walk one release after `smoke.spec.mjs`
took over. The owner moved that forward: "Playwright: it's built and in use, but
not finished. < prioritize this first". `tools/live` (the runner, driver, capture
driver, `window-contract`, `perf-leads` and `importer-forced-places`) is deleted
whole, with the two suites that existed for it. What the harness reuses stays:
`test-e2e-ledger` keeps the fixture-ledger and seat-record cases the capture
suite held, and `tools/walk-results.mjs` keeps the reducer, the tree id and the
verdict the reporter and the preflight read.

**Cost.** The first release's smoke is the spec alone; `perf-leads`' timing
marks (`perfMark`) have no reader until a spec reads the page's `performance`
timeline.

## 2026-12-01 — Where a figure has more than one source, one order answers

The owner: "Good global rule to remember: priority is hand-set, then import,
then system, then foundry, then safe-null".

**Ruled.** Every reader of a figure that more than one place can state takes
the first of these that holds a value: hand-set (typed on that document, under Foundry's edit permission), import
(from the Judge's own copy), system (stored or derived by `acks`), Foundry
(core's calendar or a document default), then null: shown blank, acted on as
"not known", never a stand-in figure.

Example: a character's healing rate reads a typed rate first, then the
imported rest die, then the system's derived figure, and is blank when none
holds one. The healing rate, creature stats and load slices of T-1104 build on
this order, and a feature's own ruling that orders sources differently is
superseded where it disagrees.

**Rejected.** An order chosen per feature: two readers of one figure then
disagree, which the owner has ruled a defect.

**Cost.** A system option a Judge turns on (such as a house figure) ranks under
an import that states the same figure.

## 2026-12-02 — The game-icons module is an optional top layer for every icon

The owner: "For icons, games-icons is an optional top layer to unify the icons
on one style".

**Ruled.** Where the optional `game-icons-net` module is active, a module icon
draws that module's file, referenced by path; where it is not, the icon falls
back to Foundry core's `icons/svg` or a Font Awesome glyph. One lib reader
answers which, so every surface switches together. Example: a timer's kind
glyph is a game-icons file with the module on and the Font Awesome glyph it
names with the module off.

**Rejected.** Each feature testing for the module itself (formation's door
window, the importer's ability pictures and magic's gnosis paces do today):
three tests drift, and a surface missed keeps the other style.

**Cost.** Every icon names two sources, the game-icons path and its fallback.

## 2026-12-02 — A spec run takes no landing lease (T-0941)

The owner, asked whether a spec run should hold no lease or a lease per node:
"whichever best follows the new parallelization rules". Supersedes 2026-11-25,
"Each walk runs under the landing lease". New evidence: the lease is one per
repository, so a spec on one test node held up every landing and every run on
the other three nodes, while the result ledger already refuses a run whose
runtime tree moved (`walk-results.mjs`, "the runtime changed during its run").

**Ruled.** `live()` in `tools/e2e/fixtures.mjs` takes no lease; it marks the run
on its node, and a seat whose tree moved since it loaded loads again. A landing
that lands mid-run leaves a stale result, which is run again, never recorded as
current.

**Rejected.** A lease per node: it still lets a landing move the tree under a
run, so the stale check stays and the lease adds only waiting.

**Cost.** A run that a landing overtakes is spent and run again.

## 2026-12-02 — A test world's documents are deleted freely, never without need

The owner, shown that core's own Playwright suite empties its world before
every test: "Clean world tests are important too. I don't even have a rule to
delete what was created. That is actually the opposite (delete freely, but
don't delete without need)". Supersedes 2026-09-05, "Teardown is by the run's
own ids" (its In force row is removed), and the 2026-10-29 ruling's limit to a
run's own leavings. The 2026-10-26 ruling stands: a kept fixture with no reason
to go stays.

**Ruled.**

- A check that needs documents gone deletes them, by whatever key finds them,
  and asks nobody; the report names what it deleted
  (`.claude/rules/live-testing.md`, step 4).
- A world emptied for a clean-world run is such a need.
- Example: a run of core's specs, whose `resetWorld` deletes every scene,
  actor, item, message and combat, runs in a node's clean world with no ask;
  run in a corpus world it would delete what other walks need for no need.

**Cost.** A broad delete in a world a peer is walking can take that peer's
fixture mid-walk; a peer driving a fixture still takes its own
(`FIXTURE_OWN`), and a seated peer is still found before a shutdown.

## 2026-12-02 — The language file stays one file, and each root is one block in it

**Ruled.** Offered a split of `lang/en.json` into one file per feature root, the owner first chose it and then, before any of it was built: "Wait no, just guard the one file", and "I don't want to spread language around the module". Example: an `ACKS-LIB` key added between two `ACKS-MARKETS` keys fails `tools/lang-groups.mjs` (run by `validate-extra.mjs` §10c), and `--fix` moves it to the `ACKS-LIB` block.

- *Why a block per root.* Two sessions adding keys for two features then edit different parts of the file, so neither's rebase conflicts with the other's. At adoption 59 keys sat outside their root's block; `--fix` moved them, and no key or value changed.
- *Rejected: one file per root.* It spreads the language through the module, and about 50 tools and tests read the one file.
- *Kept as it was.* A key that is both a string and a parent still fails §4.

## 2026-12-02 — Core's own specs run beside ours, on a node's clean world — SUPERSEDED IN PART 2026-12-02

The owner: "Including cores checks as part of the extra check suite sounds value add", after "Clean world tests are important too".

**Ruled.**

- `npm run e2e:core` (`tools/e2e/core-run.mjs`) runs the system's Playwright specs, read from its checkout at a ref, in a test node's clean world seeded with the system's sheets as defaults. The default ref is the release the nodes serve; a node serving another build is run at the commit it serves (`--ref`). A test red with acks-extras on reruns with it off: red in both is the system's or the environment's, red only with it on is ours.
- A system test this module fails by one of its rulings is listed in the runner's `BY_DESIGN`, with the ruling it follows, and is not counted as ours. Example: the system's Heavy Helmet test expects a shield's AC, and this module cancels it for a character without the Weapon & Shield style (`docs/equipment/DECISIONS.md`, 2026-11-24).
- The module's own specs run in the clean world too, seeded with this module's sheets. A test that needs a book imported is tagged `@corpus` in its title and left out there (`--grep-invert @corpus`); it still runs in the corpus world.
- It runs where a change touches a core method this module wraps, and before a new system release is adopted (on the node serving that build). Whether it also gates a release waits for the owner.

**Cost.** A run switches the node's world, so it waits for nobody to be seated, and takes about a quarter of an hour. On a release build the system's specs that import its source files fail with acks-extras off too, so they report nothing about this module.

## 2026-12-02 — Every release runs the system's own specs

**Ruled.** The owner, asked whether the system's specs gate a release or run only when needed: "Core's checks should get run unless I find them too slow later and reverse." A release runs `npm run e2e:core` beside its smoke walk (`acks-release` step 5), and a test the run counts as ours is a defect the release fixes before it tags (TOOLCHAIN §4). The runner's exit is 1 only for such a test, so the system's and the environment's own failures do not stop a release. Example: a release whose run lists only `BY DESIGN` and `CORE/ENV` lines tags; one with an `OURS` line does not.

**New evidence.** The owner's answer to the question the entry above left open. Supersedes in part "Core's own specs run beside ours, on a node's clean world" (its last ruled bullet).

**Cost.** About a quarter of an hour on a node per release, which the owner may weigh and reverse.

## 2026-12-03 — Nothing is built ahead for the system's unreleased branch

The owner, of T-1104 ("what the system's master branch will change for us"): "don't chase moving targets. Can use as a work priority filter (don't build something that master is already working on when there is other work to do) or a decision tipper when there are multiple valid solutions, but not as something to prebuild for".

**Ruled.** The system's unreleased branch decides two things only. It decides order: work the branch is already changing waits while other work is open. It breaks a tie: between valid solutions, the one that matches where the branch is going wins. Nothing is built, shimmed or designed in advance against it. Its changes are met when a system release that carries them is adopted, as any release is. Example: the encumbrance wrapper takes a guard so it stands down where its core target is missing (T-1229). It is not rebuilt on the branch's encumbrance model until a release ships that model.

**Cost.** A system release that changes a wrapped method is met after it ships, by the work it then forces.

## 2026-12-11 — A test passes on a console clean of warnings and errors

The owner, asking for the console to be kept: "Is playwright configured to capture console? that should help with a lot of these 'didn't work' issues instead of guess and check". Then: "FTR, I expect a console clean of warnings and errors for a test to pass. Even a test-fail should not warn/error at the system level." And of that line: "at the system/execution level".

**Ruled.** Neither the page's runtime (Foundry, the system, this module) nor the test run itself (Playwright, Node) may warn or error during a test. A failing test fails by its own assertion, never by a runtime warning or error. `tools/e2e/fixtures.mjs` fails a test whose seat logged a console warning as it already fails one that logged an error, `ALLOWED` (exact text) being the only exception; Foundry logs `ui.notifications` warnings to the console, so they count. Each seat keeps a ring of its console (`tools/e2e/seat.mjs`), attached to a test that ends other than expected and appended to the reporter's details log. Example: a spec that raises `ui.notifications.warn("x")` fails with `judge: warning: x` in its teardown, though its assertions held. A warning the Playwright or Node run itself prints is reported with its source and is not suppressed.

**Cost.** A warning Foundry or the system logs at load fails every test of the walk that opened the seat, until it is fixed or listed in `ALLOWED`.

## 2026-12-15 — A correction that came back is not answered with a note, and a push is put to the owner

The owner, of the workflow audit: "the biggest miss was "fixes" not sticking even after several attempts to address." Then: "Build both", and "Work through all of the recommended actions."

**Ruled.**

- **A recurrence leaves prose.** Over a month the corrections that held had become a hook or a gate, and the ones that came back had each been answered by a longer note. `repeat-correction.mjs` refuses a memory note that records a recurrence, or adds a dated owner correction to a standing one, until it says which of four things was done: the cause removed, a gate (its file named and present), a moment it is attached to, or the owner told it cannot be enforced. Example: "Recurred: due to become a gate after the release" is refused; "Fix: enforced: tools/validate.mjs" passes.
- **A push, a tag and a release edit are asked about.** The rule already stood (TOOLCHAIN §2) while `.claude/settings.json` allowed all three. `publish-ask.mjs` opens the permission prompt for any spelling it can read, the commit and branch tools' own pushes included.
- **An answer that names ledger rows by id alone goes back once** for a key of titles (`reply-check.mjs`), and only where the owner typed the message being answered. The 🤖 opening is a line added beside each prompt and is not sent back: the reply is on screen by then, and a second one costs more than the mark is worth.

**Settled, where two files disagreed.** The losing text is deleted.

- A release's live gates are TOOLCHAIN §4's table. `live-testing.md` named the smoke walk alone.
- The session that runs the work approves a design board; a major judgement call goes to the owner with the link in the question. `ui-layout.md` held every board for the owner, against the owner's word of 2026-11-25.
- A live check is a Playwright spec, kept or scratch, and the `live-tester` agent is retired (four starts in a month). The owner, 2026-12-03: "everything should move over to playwright that can".
- A test world's documents are deleted freely where a check needs it; a run's clean-up deletes only what that run made.
- The work queue file is deleted: its list was empty, and the board shows what is open.

**Cost.** Two more processes on each shell call and one on each edit (about 0.1 s, run beside the others). The recurrence check reads words, so a recurrence described without any of them passes.

## 2026-12-15 — New comments are held to the code they come with, a spec's catch is counted unasked, and the board is three lists

The owner: "Work through all of the recommended actions."

**Ruled.**

- **Comments.** The commit tool refuses a change that adds more net comment lines under `scripts/` than 20, or than a third of the code lines it adds where that is more. Net growth had held at 60 to 67 comment lines for 100 of code across four periods while the standard stood in a note. Of December's 520 commits 173 would have been refused, most of them for one file header of 15 lines or more; a limit at half the code would have refused a fifth and cut half as much. `asked` stands it down. Example: a new file of 172 code lines with a 42-line header is refused, and the refusal names the header.
- **Catches.** `results.mjs worth` counts a probable catch where a red spec passes unchanged on a changed runtime and nobody classified the red. It keeps such a spec from being marked for deletion as one that never caught anything. The run record cannot tell a runtime fix from a harness fix made between the same two runs, hence the word. Three runs so far qualify.
- **The board** shows what waits on the owner, what is in progress, and what is done since the owner pressed "I've seen these". A ledger row is shown by its title on the page served on 127.0.0.1. **Supersedes in part** 2026-11-26, "The session board is derived": titles were kept off the page because an Artifact may be published from it, so the file such a publish takes still carries ids alone (`redact`).
- **What nobody has started stands open below the three lists**: the ledger's new rows and each ROADMAP's open entries by their first words. The first cut folded the ledger away and showed no roadmap; the owner, the same day: "The board lost the roadmap/todo ledger?"

**Cost.** The comment ratio is a count and not a reading: short useless comments pass, and a change that is mostly a hard-won constraint has to quote an ask or cut.

## 2026-12-15 — The owner's standing rulings leave the private notes, and a new reader of a map's picture is refused

The owner: "Work through all of the recommended actions."

**Ruled.**

- **Where a ruling lives.** A session's private notes held 107 of the owner's corrections; no agent, no second machine and no reader of this repository saw them, and a ruling kept there was the kind that came back. Those still in force are `.claude/rules/working-with-the-owner.md` (every session), `.claude/rules/judge-surfaces.md` (sessions that read `scripts/` or `templates/`) and `.claude/rules/importer.md`, "How content is read". The notes they replace are deleted. What stays private is a trap of the machine or the tools, and work the owner set aside.
- **Maps.** `check-silos.mjs` gains `map-readers`: a file under `scripts/importer/` that reads a picture's pixels, or names a function for a flood, a component, a morphology pass or a solver, fails unless `silo-baseline.json` holds it. Ten uses ship today and the list only shrinks. The owner's ruling, "the goal is not to interpret the map at runtime", had been set aside twice by work that kept it in a brief. Example: a `floodRooms` added to the importer is refused; the same function in `tools/importer/` is not.

**Dropped.** A performance investigation at each release's close-out, said of one release on 2026-11-25: TOOLCHAIN §4's gates, ruled since, do not list one.

**Cost.** About 100 lines load with every session or with every session that reads runtime code. `map-readers` goes by names, so a solver under another name passes.

## 2026-12-16 — The session board has buttons, and none of them pushes or releases

The owner: "It would be nice to be able to manage (start stop pause check commit release etc) from the session board", and "Both global controls and per item/line".

**Ruled.**

- **Pause, Stop, Check, Commit, Report** reach a session through a hook that reads the order at its next tool call or at the end of its turn. Pause holds the call up to 55 minutes and Resume lets it go on. The verbs are a fixed list and their words are in the hook, so the page carries no text into a session.
- **Start, Release and Push are links** that open a new session with the message filled in. The owner sends it. The daemon runs no git and starts no session, because any process on this machine can press a button and a push waits for the owner's own word.
- **An idle session is not woken.** Claude Code documents no way for a page to do it. Its buttons are off, and the card says it waits for the owner.

**Rejected.** A link that opens one session: the app's only such link imports the transcript as a second session, so two would write one file. Keeping each session's message token on disk so the daemon could wake it: a credential outside the process it was given to.

**Cost.** One more process on every tool call, about 0.2 s measured on a busy machine. A command already running is not interrupted by Pause or Stop.

## 2026-12-16 — Static analysis is a gate stage, at the tools' strictest, with today's findings recorded

The owner: "Even style static analysis should be run. Full variable typing. Basically as strict as possible." "No shortcuts, this is an audit, trying to clean up tech debt. Once everything is analyzed and correctly typed it should be much faster." "These should be already mature tools."

**Ruled.**

- **The tools** are ESLint 10 with every core rule, typescript-eslint's strict and stylistic sets with types, `@stylistic` and `eslint-plugin-jsdoc`, and TypeScript 7 strict over the JavaScript, with Foundry's community types (`fvtt-types`) and types generated from the ACKS system's schemas. They live in `analysis/` with their own install, since the release runs `npm ci` on Node 20 and the JSDoc plugin needs 22.22. The code stays `.mjs`, typed in JSDoc. A rule is loosened in `analysis/eslint.config.mjs` only where it contradicts another rule or what Foundry makes a module write, and the group says which.
- **The gate** runs `npm run analyze` as its own stage after `validate:lang`. ESLint reads the `.mjs` files the change writes, and a finding passes only while the file's count for that rule stays within what `analysis/eslint-suppressions.json` records. The type check reads the whole program and reports each file that opens with `// @ts-check`, and a file a change adds must open with it. Example: a change that adds an unawaited promise to `importer/importing/target.mjs` is refused, and so is a new file without `// @ts-check`.
- **The record is the clean-up's list.** Each file that is cleaned leaves it and gains `// @ts-check`. The record is deleted once it is empty. A finding is closed by a correct type or a correct fix, never by `any`, a cast that hides it, or a disable comment without a reason.
- **Every variable is typed.** This supersedes the doctrine line that asked for `@param` and `@returns` "only where the type is not obvious" (`.claude/rules/docs-doctrine.md`). A line that only types something is not counted against the comment limit.

**Measured.** There are 305,134 lint findings in 1,774 of 1,857 files, recorded in 322 s, and 98,521 type findings with every file checked (`node analysis/gate.mjs --tally`). The whole-program check did not finish before `importedActor`'s return was typed and takes 18 s after. Of 20 sampled December commits that wrote source, 18 would have been refused, 17 of them by a rule outside the `no-unsafe-*` family that typing clears, and 5 added a file without `// @ts-check`.

**Rejected.** A home-made analyzer: "Why are you writing an analyzer? These should be already mature tools". Converting to TypeScript. `// @ts-nocheck` on every file not yet clean, which writes 1,300 files other sessions are changing. Linting the whole tree in the gate, which takes 322 s.

**Cost.** A finding is counted, not located, so a new one passes where the same change fixes another of the same rule in the same file. Lint reads only the files a change writes, so a better type in one file can raise a count in a file that imports it and the next change there pays for it; the clean-up records those importers again. Most commits written the way December's were would now be refused.

## 2026-12-16 — Published tools measure the code; scripts of ours consume, present and dispatch

The owner: "Asked for static analysis tools and coverage using the mature tooling and instead started building custom scripts to mock that behavior." "The report can have it's own UI, but the tool should be standard tooling on strict setting". "Said another way, I want the content to use tools, consuming/presenting/dispatching can be new scripts/llm work". Of a script that measures by itself, on approval: "no that's the part that's the nogo".

**What was found.** The coverage brief quoted the ruling and then listed outputs c8 does not print, so the script was the only way to meet it (the coverage entries below). The ruling stood in that brief and under "Rejected" in the static-analysis entry above, which nobody reads before writing code. The commit tool held new suites and documents to an ask and did not look at a new script.

**Ruled.**

- **What measures code is a published tool at its strictest, and no ask lifts that** (`CLAUDE.md`, "Published tools measure"). What reads, shows or dispatches its findings may be a new script or a model's work. The session board's coverage panel, which sums c8's figures by folder, stays; `coverage.mjs`, which counted lines itself, went.
- **`acks-commit` refuses a change that adds a script** under `tools/`, `analysis/` or `.claude/` until `"script"` and the commit message say which tool its content comes from and what it does with it. `"asked"` does not serve: the coverage change held a true ask, for a report.
- **`analysis/gate.mjs` stays.** It dispatches ESLint and the type check and tallies what they print.

**Measured.** Of 1,501 commits since 2026-11-28, 17 add such a script and would have had to say so, the coverage script's and `gate.mjs`'s among them.

**Cost.** The tool checks that the statement is made, not that it is true, and does not see lines added to a script that exists. `tools/importer/` is outside it. Home-made checks from before this date still stand.

## 2026-12-16 — ESLint holds the whole tree's names, and two home-made checks go

The owner, asked whether to replace the older home-made checks: "Start replacing". This supersedes the script of "17. A free variable fails validate" and the `audit-imports.mjs` line of the entry that put it in validate.

**Ruled.**

- **`analysis/eslint.tree.config.mjs`** runs `no-undef` and `eslint-plugin-import-x` (`named`, `default`, `namespace`, `export`, `no-unresolved`) over `scripts/`, `tools/`, `.claude/` and `analysis/`, inside `npm run analyze`. It records no finding and ignores disable comments. `free-variables.mjs`, its two lists and `audit-imports.mjs` are deleted. The globals are in `analysis/globals.json`, without the language's own and CommonJS's.
- **The release workflow runs `npm run analyze`**, on Node 22, because it ran the two scripts through `validate`.

**Why now.** Entry 17 rejected ESLint because the repository had no lint step. It has had one since today.

**Measured.** Of 15 planted faults the scripts caught 9 and ESLint 14: also an import through `export *`, a namespace's missing member, a missing default, and a missing file, imported statically or dynamically. Neither sees a missing name taken from a dynamic import. The tree has no finding, and the run takes about 15 s.

**Cost.** `npm run validate` alone no longer holds names, and the check needs `npm ci --prefix analysis`.

## 2026-12-16 — stylelint holds the stylesheets, and validate's three CSS checks go

Under the same order, "Start replacing".

**Ruled.**

- **`analysis/stylelint.config.mjs`** runs stylelint's published standard set over `styles/`, inside `npm run analyze`. The module's own rules are options of stylelint's: a fixed type size, a literal capital (the vendored design layer too), a top-level class outside `acks-*`, a property nothing declares, and a design token read with a fallback. `validate.mjs` 7d, 8c and 8h and the token and capitals halves of `audit-styles.mjs` are deleted.
- **What stands is recorded** in `analysis/stylelint-suppressions.json`, 1,084 findings, most of them blank lines. A count above a file's record for a rule fails.
- **What Foundry or a template's style attribute declares** is listed in `analysis/runtime-properties.css`.
- **An escape** is a `stylelint-disable-next-line` comment that names the rule and gives a reason. `px-ok` and `caps-ok` are gone; no declaration used either.

**Measured.** stylelint caught each planted fault the old checks caught, and also a size in the `font` shorthand or inside `clamp()`, and a foreign class nested in a rule or opening one on the same line as `@media`. It takes about 3 s.

**Cost.** Sixteen declarations read a design token with a fallback today, against "One token publisher", and are recorded, not fixed: some may draw outside the element that declares the token. stylelint calls its suppressions file experimental. Classes no sheet styles are still found by `audit-styles.mjs`.

## 2026-12-16 — ESLint holds four more of validate's JavaScript checks

Under the same order, "Start replacing".

**Ruled.**

- **`eslint.tree.config.mjs`** refuses, through ESLint's `no-restricted-syntax`, an `instanceof` against a DOM node interface, a whole-shelf library reader outside its owners, and a warning or error raised straight on `ui.notifications`. `validate.mjs` 8g, 9c, the `scripts/` half of 9d and `ratchet-held.mjs` are deleted.
- **The syntax check is deleted** (`validate.mjs` §1, one `node --check` for each file): the whole-tree pass parses every file and fails one that does not parse.
- **23 notification calls are recorded** in `analysis/eslint-tree-suppressions.json`. Each stands in a symbol the importer ratchet lists and converts with its row. ESLint fails while the record holds more than is there, so the change that converts one prunes it (`--prune-suppressions`).
- **`realm-ok` is gone.** Nothing used it, and the pass ignores comments that waive.

**Cost.** A class a file declares under a DOM interface's name is refused too; none does. A new raw call in one of the five recorded files passes where the same change removes another there.

## 2026-12-16 — html-validate and Biome check every template

Under the same order, "Start replacing".

**Ruled.**

- **`analysis/templates.mjs`** runs html-validate's published recommended set and Biome's `noUndeclaredClasses` over every template, inside `npm run analyze`. Interactive content in a `<summary>` and a literal id are options of html-validate's. `validate.mjs` 8d and 8f and `audit-styles.mjs` are deleted, and with them the `summary-ok` and `id-ok` escapes, which nothing used.
- **Both read HTML**, so `handlebars-html.mjs` replaces each Handlebars tag by text of its own length first. It judges nothing.
- **833 findings are recorded, not fixed**, in `analysis/template-suppressions.json`. 184 are uses of an `acks-` class no stylesheet declares, which `audit-styles.mjs` only counted; a new one fails now. html-validate's trailing-whitespace rule is off: a replaced tag leaves spaces.
- **`validate.mjs` 8e stays.** It fails a caption no runtime pass can bind. Biome's label rule fails every caption that is bound at runtime, which is the family's ordinary markup.

**Cost.** Both branches of a condition stand in what is read, so an attribute written once in each counts as written twice; those seven are in the record. `noUndeclaredClasses` is in Biome's nursery group, so an upgrade may change it.

## 2026-12-16 — ESLint holds the importer's book boundaries

Under the same order, "Start replacing".

**Ruled.**

- **`analysis/eslint.importer.config.mjs`** takes over from `check-silos.mjs`, which is deleted with its suite and its baseline: a book's id used as a book outside its folder, an import into a book's folder from anywhere but `books/index.mjs`, a picture's pixels read or worked out at import, another game's ids, and a computed import path. The rulings those rules serve stand (`docs/importer/DECISIONS.md`, 2026-11-17).
- **298 uses are recorded** in `analysis/eslint-tree-suppressions.json`: the 295 the baseline held and three a comment excused. The `silo-ok` comments are plain comments now.
- **That the book folders, `BOOK_CODE` and the registry agree** is checked in `test-book-registry.mjs`. It compares data, which no linter reads.

**Cost.** The record counts by file and no longer by book id. The rules for a silo's members, closure and stylesheet go: no silo has had a member since the `ose` branch was parked, and that branch brings its own when it returns.

## 2026-12-16 — The tools apply their own fixes, and four more rule sets join

The owner: "I think you should check if there is a linter solution that can auto-fill that backlog as well to avoid so much time on that change block too. The point was to lean into toolchains, not just pile up work." "Writing Any unless that is design intent is not time savong." "After running the automatic fixes, add all the recommended tools (knip, no-cycle, eslint-plugin-regexp, eslint-plugin-no-unsanaitized, sonarjs, etc), and the unicorn/markdownlint should be added if the tool includes a way to auto-fix".

**Ruled.**

- **ESLint and stylelint wrote their fixes over the whole tree**, and `npm run analyze:fix` does it for the files a change writes. A finding a tool can fix is not fixed by hand.
- **A fix is applied to the tree only where it cannot change a result.** Four typed rules keep their findings recorded, because their fix trusts a type most files do not state yet: `no-confusing-void-expression`, `no-unnecessary-boolean-literal-compare`, `prefer-optional-chain`, `no-meaningless-void-operator`.
- **Unicorn is a list of rules, not its set.** Its set reads `size` as a count, where the ACKS system stores a word: it wrote `if (row.size > 0)` over the line that gives an imported weapon its size. It also drops `globalThis.` from `globalThis.game`, which throws where nothing defines `game`.
- **SonarJS joins the strict rules.** `import-x/no-cycle`, `eslint-plugin-regexp` and `eslint-plugin-no-unsanitized` join the rules held over every file.
- **knip and markdownlint join the stage.** knip keeps no record per finding, so its 1,486 findings are held by count. The owner, of exports it wrongly called unused: "seems like the syntax or the checker is wrong and one needs fixed. A memory note is not sufficient". A module published whole on `acksExtras` is now exported from its feature's `published.mjs`, which knip reads as public, and one published any other way raises the count. An import names its file in full, which `no-restricted-syntax` holds over every tool and suite; 18 that load a file they are handed are recorded. `PRODUCES`, which `validate-producers.mjs` loads, is tagged `@public`. markdownlint keeps no record either, so its rules pass with nothing left, but for three that are off: line length, a first line that is a heading, and alternative text on the guides' pictures, 246 of which have none.
- **The type check takes TypeScript's remaining strict switches**: unused parameters, a missing `@override`, an import that resolves to nothing, and syntax that does not erase.
- **The workflows pin each action to a commit**, hold the token to the job that needs it, and are checked by zizmor in `toolchain-tests.yml`.
- **Lists stay packed on a line, and a string may use single quotes around double ones.** Both are how the code was written, and the rule against the first added thousands of lines.

**Rejected.** Filling in types with TypeScript's own "infer from usage" fix. With `any` left out it cleared 905 of 100,873 type findings on a sixth of the files: the fix cannot know what an `actor` is. Renaming `size`: the system owns the name on a weapon, and ours is stored in worlds.

**Measured.** The layout fixes were proved by comparing each file's syntax tree before and after. The rest passed every unit suite, after two suites that read source text were corrected. The 56 files whose code the importer ratchet lists keep their old layout until each row is moved. Unit tests reach half the code, so the release's smoke walk is the first check on the other half.

## 2026-12-16 — A hook refuses a copy of the repository

The owner: "We are using git so you don't have to spin copies to try something, you can always commit and repull", then "This should also be a hook or latch or gate or whatever. This is a big project, notes are not sufficient to keep all the rules straight without training the model."

**Ruled.** `.claude/hooks/repo-copy-guard.mjs` refuses, in Bash and PowerShell, a `git clone`, a `git archive` and a recursive copy of this repository or of a whole tracked folder at its top. Work is tried on a topic branch and reverted there. No comment waives it: a session would write its own.

**Measured.** Replayed over the 449,478 commands sessions here have run, it refuses 467: 233 `git archive`, 170 folder copies, 61 clones, 3 `checkout-index`. No false refusal stood in the 43 read.

**Cost.** Reading an old version whole, or probing a gate that needs a fresh history, takes a worktree now. A copy a script makes, or one whose source the shell computes, is not seen. The commit tool's gate clone is unaffected.

## 2026-12-16 — Everything runs on Node 24

The owner, asked whether the release and the workflows should leave Node 20: "Move to node 24."

**Ruled.** Every workflow pins Node 24, and `package.json` and `analysis/package.json` ask for it. The release sets Node up once: the analysis tools had needed a later one than the build. Node 20 is past its end of life.

**Cost.** A contributor on Node 20 or 22 is warned at install. The Release and Docs site workflows have not run on 24 yet; a hand-started Release run is the dry run.

## 2026-12-16 — Unit-test coverage is a c8 report on demand, and gates nothing — SUPERSEDED 2026-12-16 IN PART

The owner: "Is a static code analysis part of the must-use tools? That should definitely be added in addition to unit tests and tests coverage report." and "Why are you writing an analyzer? These should be already mature tools".

**Ruled.**

- **The tool** is c8 in `tools/coverage/`, with its own lockfile, so the root install and the release's `npm ci` do not change. c8 10.1.3 and 12.0.0 both carried four moderate advisories through `glob` and `minimatch`, so those two packages are overridden to patched versions.
- **The figure** is c8's line count over `scripts/`, as it comes: comments and blank lines are lines. On 2026-12-16 it read 63.5%, where code lines alone read 50.5%.
- **It runs on demand and at a release** (`acks-release`), shows on the session board, and blocks nothing: no threshold was ruled. It stays out of the commit gate, which holds a lease other sessions wait on.

**Measured.** A run takes 360 s against 64 s plain. `tools/importer/test-wall-trace.mjs` alone takes 342 s covered against 34 s, likely V8's block counters in the tracer's pixel loops (not profiled). Turning off the optimising compilers or inlining did not help, and running that suite uncounted would drop what it covers, so it is left.

## 2026-12-16 — Coverage counts code lines only, from tool configuration and no script of ours

The owner, on the first report: "I don't know any coverage that would consider comment lines either total or covered." and "Why are you using a custom script? All these languages are mature and have analysis tools". Both are new against the entry above, which took c8's count as it came and wrapped c8 in a script.

**Ruled.**

- **The count** is c8's Monocart mode, which leaves out comments, blank lines and lines that only close or continue a statement.
- **The tools** are c8 run from `tools/coverage/c8.json` and, for the lines a release added, `diff-cover`. `coverage.mjs` is deleted. The session board sums c8's per-file summary by folder, since no report of either tool gives folder figures as data.

**Cost.** Nothing now says that a file changed while the suites ran or that a suite failed; the run's exit status carries the second. `diff-cover` is a Python package, installed once per machine.

**Measured.** 49.34% of 134,368 lines on 2026-12-16, against 41.9% when assessed: that count wanted every character of a line run. The run took 614 s on a shared machine, 64 s of it writing the report. The figure is approximate: other sessions were editing `scripts/` while it ran, and one suite, over a module rewritten mid-run, failed there and passes alone.

## 2026-12-16 — Every push to main is checked as a release is, and the lint record is pruned from a clean tree

The owner, of the plan for the missing test tools: "Adopt this plan", and on its open questions: "Move to node 24. Add the ip-gate."

**Ruled.**

- **`.github/workflows/checks.yml`** runs on every push to `main`: the build, the release's tree IP scan with its three-way verdict, `validate` and the unit suites in one job; `npm run analyze` and the typed lint over every file in another. A leak takes the repository private with `IP_GATE_TOKEN`; a scanner crash fails the run and never does. The two steps that act on the verdict follow the scan directly, so no failing step before them can skip them. Weekly, it runs the c8 report into the run's summary.
- **The typed lint over every file reports and does not block** (`continue-on-error`) until it has been green for a week.
- **`node analysis/gate.mjs --prune`** lints every tracked file, or those named, and lowers `eslint-suppressions.json` to what it finds; it fails where a file holds more than its record. CI prunes its own checkout and its summary says how many recorded findings no longer occur. The pruned record lands as its own commit, run in a topic worktree, since the typed rules read the uncommitted files of every session in `main`'s tree. The commit gate keeps `--pass-on-unpruned-suppressions`.

**Why.** The toolchain workflow failed on `main` twice on 2026-12-16 and nobody was told. A commit is gated on the files it writes, so a typing change that lowers findings in the files that import it leaves their record high, and a new finding of the same rule there passes.

**Rejected.** Dropping `--pass-on-unpruned-suppressions` from the commit gate: every change would rewrite the shared record from a tree that holds other sessions' hunks.

**Cost.** Nothing has run yet: the first run is the next push. The typed lint over every file took 24 minutes on this machine, shared with other sessions. Without `IP_GATE_TOKEN` a leak only prints that the repository must be taken private by hand.

## 2026-12-16 — Tools and test suites keep the full set of rules against untyped values

The owner, asked "should tools/ and the test suites follow the same strict rules against untyped values as the module itself?": "yes".

**Ruled.** `tools/`, `.claude/`, `analysis/` and every suite take typescript-eslint's `no-unsafe-*` rules as the module's code does. Their findings stand recorded in `analysis/eslint-suppressions.json` and are cleared by typing, stand-ins for Foundry included. The suites' six relaxed rules (magic numbers, the length and complexity limits, console) are not these, and stay off for the reason beside them in `analysis/eslint.config.mjs`.

**Rejected.** Turning the family off for the suites (45,410 findings on 2026-12-16) or for the suites, tools and hooks together (about 68,800).

**Cost.** About 38% of the family's findings are in code that never ships, and a type added to a shared file raises findings in the suites' stand-ins, which the change re-records.

## 2026-12-16 — The Playwright walks run on a self-hosted runner, and the seats load the commit under test — SUPERSEDED IN PART 2026-12-16

The owner, on the plan's step 8: "Install the runner", then "If I need to do something manual must wait, work around that for now".

**Ruled.**

- **`.github/workflows/live-walks.yml`** runs the smoke and the specs on the runner labelled `acks-e2e`, beside a test node. The runner's own environment names the server, the seats and the browser (`CAPTURE_BROWSER`), so the repository names none. Never on a pull request; no artifact; the reporter prints only test titles.
- **`E2E_SERVE_TREE`** has the seats load the checkout's runtime files wherever a route reaches them (`routeTree`, `tools/e2e/seat.mjs`), since a node serves the laptop's working tree and not the pushed commit. The manifest, the packs and the templates are read by the server or travel by socket, so the global setup still holds those equal and a run where they differ is not judged.
- **A run that cannot judge ends as a notice, not a failure:** someone seated on the node, or templates or a manifest the node does not serve.
- **It is started by hand** until the owner rules on the job log: GitHub prints the runner machine's name in every job's set-up step, and that name is how the node is addressed at home.

**Rejected.** Pointing the node's module folder at the runner's checkout: the runner's account cannot reach Foundry's files by design, and the node would stop serving the working tree that local walks read.

**Cost.** Compendium content and templates come from the node's tree, not the commit. A job and a local walk share the node's world.

## 2026-12-16 — The Playwright walks run on every push to main that changes what they load

The owner, asked whether the walks may run on push with the runner machine's name in the public job log: "Yes, run on push". That answer is the new evidence; it replaces the entry above's "started by hand".

**Ruled.** `live-walks.yml` runs on a push to `main` that touches the runtime tree, the pack sources, `tools/e2e` or the workflow, and still by hand.

**Cost.** A push while a session walks the runner's node ends as a notice, and a session that starts a walk while a job is seated there is blocked until the job ends.

## 2026-12-17 — A walk for one change, and an architect's option against the owner's words, are refused by hooks

**New evidence.** The 2026-11-28 entry made a kept check the owner's ask and left standing the lines that order a walk per change, so the rule tables program wrote a red and a green walk for every slice. The owner: "so we're back to ignoring the edict to stop writing overcomplicated one-off tests? Most of the time goes to the bespoke red and green walk written for each slice, not to the code", then "And then working around very clear instructions on wasteful tests". The orchestrator also took three architect options that narrowed the owner's rulings (the per-cell table shape, the in-memory hand-off of the tables with no codec, the weapon library's deferral). The owner: "Your "fix" is to ignore the entire design migration?" The note that recorded it was a memory, and the owner: "Memories aren't durable. Hook I believe is the recommended fix?"

**Ruled.** `.claude/hooks/walk-guard.mjs` refuses a run with `E2E_DRAFT` or `E2E_FAULT` set and a new or scratch spec, unless it carries the owner's words as `owner-asked: "<words>"`. `.claude/hooks/owner-calls.mjs` refuses an architect's handback with no "Owner's calls" section. `CLAUDE.md`, `shared-tree.md` and `live-testing.md` no longer order a walk per change or per slice; this supersedes in part the 2026-11-12 branch model's "a feature is walked on `main`".

**Cost.** A surface no kept spec reaches is checked by the gate and its suites until a report or the owner's ask finds it. Both hooks read words: an `owner-asked:` line can be written without the owner, and no hook can tell whether an option narrows a ruling. The section makes the call visible; taking one stays a breach a reader has to catch.

## 2026-12-22 — Every value the module fills in can be edited, the final result included — SUPERSEDED IN PART 2026-12-23

**Problem.** Many throws and prices are computed and used at the press, and the
figure is first seen on the card, where nobody can change it. The owner declared
"a design architecture that will need audited across the whole module": "Imports
should store values in an editable object transparently, which may require UI
work. Automation should prefill the correct values, but the user should always
have the option to edit the inputs and the final result, such as the roll
modifier."

**Ruled.** The rule is in `.claude/rules/judge-surfaces.md`, "Filled in, never
fixed". It covers new work now; what breaks it today is fixed in an order the
owner picks.

**Cost.** A press that rolled at once gains a window, unless the system's
skip-dialog key is held.

## 2026-12-19 — A guide's steps are walked as written, in one form, and the walk takes its pictures

**Problem.** Nothing said when a guide stopped matching the module. The places
guide named a Parent field, a Stack count and a Roster that no sheet shows. The
owner: "every guide and .io explainer should get a matching playwright to
trigger a rewrite if they start to fail (and also force standardized
instructions", and "they can capture the updated screenshots for "free" when run
instead of requiring tokens".

**Ruled.**

- An instruction is a numbered step whose sentences are each in a form of
  `tools/e2e/guide-steps.mjs`. A guide's spec in `tools/e2e/guides` hands a
  section to `walkGuide`, which reads those steps and does them, so the guide
  is the script and no second copy of it is kept.
- A step the module no longer answers fails as `REWRITE <guide>#<section> step
  <n>`, and the guide is what is rewritten, unless the module is what broke.
- `npm run validate` holds a guide that has a walk to the form, refuses a
  section with steps its spec never walks, and lists the guides with no walk.
- A picture indented under a step is the window as that step leaves it. A run
  with `E2E_SHOTS` set saves it over the file the guide names; any other run
  saves it under `aia-tmp/guide-shots`.

**Cost.** A step's example names are the walk's fixtures, so a guide and its
spec change together where one is renamed. Prose outside the steps is unchecked.

## 2026-12-19 — A flaky check stays, and a guide's correction is its walk's catch — SUPERSEDED IN PART 2026-12-22

**Problem.** `results.mjs worth` marked a spec for deletion after two flakes, and
the commit tool then refused every edit of it. The run record held no guide, so a
walk that was red until its guide was corrected read as a flake, and the abilities
guide's walk was marked. The owner: "Why are we deleting "flaky" tests at all?
That's turning off the fire alarm", and "The point is the guides must match the
reality of the module."

**Ruled.** A flake marks no spec for deletion; `worth` lists it as FLAKY, and its
cause is found and fixed. A run records the guides its spec walks, and a red that
passes once the guide is rewritten is a catch. **Supersedes in part** 2026-12-01,
"End-to-end specs run through Playwright": the flake half of "one that only costs
is deleted". The marks for repairs, edits and a spec nobody runs stand.

**Rejected.** An exemption for guide walks: it would have loosened the check whose
point is strictness.

**Cost.** A flaking spec keeps costing runs until somebody finds why.

## 2026-12-22 — No check is marked for deletion, and the runner's results are runs

**Problem.** `results.mjs worth` still marked 27 specs for deletion, nearly all as
"no run since the second-last release", and the commit tool refused every edit of
them. New since 2026-12-19: the mark was false. The runner (`live-walks.yml`) had
run them on 2026-12-19 and 18 passed, but it works in its own checkout and its runs
never reached the record. Eight of the 27 were already gone, deleted on the mark in
ffece77e7. The owner, asked about the marks: "Why not run?", and on whose rule it
was: "I didn't make a rule about flaky tests, you did and got corrected".

**Ruled.** Nothing marks a spec for deletion and the commit tool refuses no edit of
one. `worth` reads the runner's finished runs into the record and lists what a spec
needs: a run, a fix, or its flake's cause. The eight deleted specs come back.
**Supersedes in part** 2026-12-19, "A flaky check stays, and a guide's correction is
its walk's catch": the sentence keeping the marks for repairs, edits and a spec
nobody runs. "One that only costs is deleted" (2026-12-01) was a session's sentence.

**Rejected.** Dropping only the "no run" mark: repairs and edits measure upkeep, and
a check that needed repair is one to mend.

**Cost.** A spec that never catches anything keeps its run time until the owner says
otherwise.

## 2026-12-23 — Playwright lines leave the checks ceiling, and the ceiling comes down

The owner, asked to raise the ceiling for the guide walks' harness: "Playwright
test lines don't count against the limit", and then "This should drop the lines
tremendously, and then the limit".

**Ruled.** The `checks` count in `upkeep-budget.json` leaves out all of
`tools/e2e`, the harness beside the specs included. The ceiling falls from 93,241
to 91,239, the count that is left. The specs were outside it since 2026-12-01.

## 2026-12-23 — A click rolls and shows its working; a right click opens the override board

**Problem.** The 2026-12-22 ruling was built as a window before every converted
throw, so each press cost two clicks whether or not a figure was wrong. New since
then, the owner's word on the click itself: "Normal click runs the automation with
a traceable result card (shows the values that fed into it and the result) right
click brings up the full override board, with and option to roll once and an
option to save changes".

**Ruled.** That is how a converted throw's control behaves. **Supersedes in part**
2026-12-22, "Every value the module fills in can be edited, the final result
included": its Cost, the window on a press. The rest is the session's:

- "Save changes" stores and does not roll. It keeps the difference from the
  worked-out figures on the character, item, party or vessel, so weather, level
  and conditions still count, and a relayed or automatic throw uses it too.
- The card names a saved change apart from one made by hand.
- A save's saved change is one per save, wherever the module throws it.
- A player whose throw is the Judge's secret is offered "Roll once" alone.

**Rejected.** Saving the typed figure itself: it would freeze a target that a
level or a hex should move.

**Cost.** The skip-dialog key no longer matters to these throws, and a throw not
yet converted keeps its own window until its code is touched.

## 2026-12-23 — One look, one meaning, changed from one place

The owner asked for a "design language in colors shapes button presses etc that
communicate the same ideas consistently", approved the board for every window
and chat card, and added: "Move all of it, but do it smartly so it can be
modified later from one style control board".

**Ruled.** The first rule of `styles/lib-parts.css` holds each meaning's colour
and shape and every other sheet reads it. The meanings are in
`.claude/rules/design-language.md`. On is burgundy everywhere; gold is only what
is given or changed by a hand.

**The session's.** The Font Awesome glyphs and which means what: the design
system had no icon set and asked for one to be decided and written down. One
button face in two sizes and one table head: windows had set their own.

**Rejected.** A class for each feature's icon button: seven stood for one idea.

**Cost.** A look change reaches every surface at once, so it is seen on the
board (`tools/board.mjs`) before it lands.

## 2026-12-24 — A guide's picture sits under a step, so a walk takes it

**Problem.** Of the guides' 245 pictures, 17 sat under a step, where the walk
takes them again. The rest were files from releases as old as v4.8.0, and
nothing said when one stopped showing the module.

**Ruled**, on the owner's "they can capture the updated screenshots for "free"
when run":

- A picture of a guide is indented under a numbered step. `walkGuide` takes it
  as the step leaves it: the chat card after `The chat shows`, the map after
  `The map shows`, else the window in front. No spec takes a picture itself.
- `npm run validate` refuses a picture outside a step, and one the gallery or
  the site shows that no step takes. The ones not moved yet are counted by
  `UNTAKEN` (`tools/validate-extra.mjs`), which only comes down.
- A walk's documents are made by hand and invented, so a picture shows no
  book's text or figures.

**Cost.** A picture shows a plainer character than a hand-composed one did, and
a feature no step reaches has no picture.

## 2026-12-25 — ESLint refuses an automation with no switch

The owner's rule and what a switch is stand in [the library's record](lib/DECISIONS.md#2026-12-25--every-automation-has-a-switch-in-one-form). `own/automations` (`analysis/automations.mjs`) reads every script and found 256 listeners and attack contributors older than itself, in 100 files. They are recorded in `analysis/eslint-tree-suppressions.json`, whose counts can only fall.

## 2026-12-30 — No file imports itself round, and the feature folders stand in one order

The owner: "Definitely need to strip all circular imports by next release, even if it's a sloppy refactor". Sixteen loops held 68 files. Functions moved unchanged into leaf files until none was left, loads in play counted, and 28 of the 47 pairs of feature folders that imported each other now read one way.

- **`import-x/no-cycle` records nothing.** Its 70 recorded findings are gone, so a new loop fails the lint.
- **A folder reads itself and the ones before it** in `analysis/folder-order.json`; `import-x/no-restricted-paths` refuses the rest. The order is the one with the fewest files read the wrong way. Those are listed by name in `stillRead`, which only loses rows.
- **What both sides of a pair use goes to `scripts/lib`.** The old file hands the name on where a test or a published file reads it there.

**Cost.** 25 pairs of folders still have a file read the wrong way: sheets that show another feature's tab, and the classes and equipment with magic. Ending those means changing how a sheet takes in a tab, which is a redesign. The moved code holds `*` types that its old files, never checked, left unsaid: they are recorded, and the lint's total fell.

## 2026-12-31 — A push runs a short set of walks, and a run that judged nothing is no success

**New evidence.** Of the last ten runs of GitHub's live walks none was a real pass: the 1,018 tests do not fit in the two hours a run had, and the one green run ended after fifteen seconds, not judged.

**Ruled**, a session's proposal the owner approved ("Do them all in recommended order"):

- A push runs the smoke and the project `push` (`tools/e2e/playwright.config.mjs`), files that need no book in the world. Every spec is run by hand, or on the test servers by what a change reaches.
- A run the node could not judge ends as cancelled. A runner that is lost leaves the lines it had printed.
- A new feature's own suite is written with it. This qualifies 2026-11-28, "Checks are used and thrown away", on the owner's later words in `CLAUDE.md`, "Sizing the task".

**Cost.** A push no longer says anything of the features outside the set.
