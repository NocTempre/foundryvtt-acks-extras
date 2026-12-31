# Extras (acks-extras)

Foundry VTT module for the ACKS II system (`acks`), part of the NocTempre ACKS
module family. Conventions and toolchain: read `docs/TOOLCHAIN.md` before
changing build/release plumbing, and `docs/DECISIONS.md` before a structural
change.

## Where a lesson lands

When something worth keeping is learned, walk down and stop at the first match:

1. It recurred despite being written down → a longer note is not a fix. In
   order: remove what causes it; make it a **gate** (a validate rule, a hook, a
   preflight check) and delete the prose it replaces; attach it to a moment;
   or tell the owner it cannot be enforced. `repeat-correction.mjs` refuses a
   note that records a recurrence with none of these named.
2. True of the toolchain or of all work here, durably → `docs/TOOLCHAIN.md`,
   or a `.claude/rules/` file.
3. True of one feature → a comment at the code it governs, or
   `docs/<feature>/DECISIONS.md` where something was ruled.
4. True only of this machine → the rules shelf's `TEST_ENVIRONMENT.md` (`node tools/local-paths.mjs` prints the shelf).
5. Tentative or unconfirmed → auto-memory, until it earns a tier above.

Never state it in a second place — write a pointer. Promoting a lesson means
**moving** it, not copying it.

## Sizing the task

Four agents (`.claude/agents/`) carry the model/effort routing —
`scout` (haiku: search/inventory), `implementer` (sonnet: scoped changes),
`architect` (opus: design/diagnosis, read-only), `doc-scribe` (haiku: docs
chores).

- Typo, doc line, pointer fix → do it inline; no plan, no subagent.
- Lookup or inventory ("where is X", "list all Y") → `scout`; never spend a
  frontier model on grep.
- Docs-tree chores (gallery rows, changelog drafts, index fixes) →
  `doc-scribe`.
- Mechanical multi-file change → `scout` enumerates, `implementer` applies;
  the enumeration is the review.
- Runtime-surface change → implement; the kept Playwright specs that reach it
  run once over the batch. A walk for one change needs the owner's ask (`walk-guard.mjs`).
- Any change a user can see → read `.claude/rules/ui-style.md`, then
  `.claude/rules/design-language.md` and `.claude/rules/ui-layout.md`, first.
- A change to what the module does at the table → read
  `.claude/rules/judge-surfaces.md` first; to the importer → `.claude/rules/importer.md`.
- Offloading work to a script or a local model → read `.claude/rules/delegation.md` first.
- **Published tools measure, ours present.** The owner: "I want the content to use
  tools, consuming/presenting/dispatching can be new scripts/llm work". Code is
  measured by standard tools "on strict setting"; a script of ours that measures is
  "the nogo", asked for or not. `acks-commit` asks a new script for its source tool.
- **A check is used and thrown away; a document waits for the owner's ask.**
  The owner: "I said STOP WASTE producing more". The check that shows a change
  works is written in scratch, run, reported by its output and deleted. No new
  suite, test case, walk, recipe, guide or MODEL text is committed unless the
  owner asks for that one. For a new feature that ask stands: "Are the tests being
  built with the work to avoid go-backs? Probably a good pattern to have the
  designer write one suite and an antagonistic agent trying to find flaws". Its
  builder writes that suite with it. A kept check must "catch errors not found otherwise
  and not require agent supervision", and that check is a Playwright spec
  (`tools/e2e`): it stands in for a live walk, is written with the fix or slice
  that touches its surface, names what it `replaces`, is red once on the code
  before the fix, and is never deleted for its record: `results.mjs worth` lists
  what it needs, a run or a fix. What a change makes false, a test case or a
  sentence, is corrected or deleted.
- **Finished work leaves the tree.** The owner: "Git can manage remembering
  history." A plan holds what is not built: a landed slice's text leaves it in
  the landing change, nothing is appended as results, and a finished plan is
  cut to what it left open and deleted once that is empty. The commit tool
  holds checks, documents and plans to a budget of lines
  (`.claude/skills/acks-commit/upkeep-budget.json`): past a ceiling, something
  finished is deleted first, and only the owner's ask raises one.
- New feature → its plan or brief names `topic/<slug>` before the first
  edit; each slice is built there, landed, and walked on `main`
  (`.claude/rules/shared-tree.md`, "Topic and parked branches").
- Architecture, cross-feature design, reversing a documented decision, or a
  bug that resists first diagnosis → `architect` or plan mode first; the
  write comes after the ruling.

How much one agent and one session carry:

- **One slice, one agent.** A finished agent is not resumed with new work; the
  next slice gets a fresh agent and a fresh brief.
- **A session works about ten ledger rows** and reports to the owner. What is
  open, waiting and done is the session board's (`tools/session-board/`).
  Findings made on the way are
  registered, and are fixed by the session that picks them up. A printed value
  found in source is the exception: the work that finds it fixes it
  (`.claude/rules/ip-doctrine.md`).
- **Every agent and session starts on a model chosen for its work.** The
  owner: "always select agent model intentionally". Picking one of the four agents
  by the work is that choice: it is started with no model override, and work
  that needs a stronger model than `implementer`'s is design, and goes to
  `architect`. A start no definition covers names its model: a session
  started from another, a general-purpose, search or planning agent, a
  workflow's agents. Left unnamed, it runs on the starter's own wherever
  nothing else sets one. A fork
  takes no other model, so it is for work that needs this one. A plan and
  each brief say which agent or model takes each slice, and why.
- **An owner ruling reaches an agent in the owner's words.** The brief quotes
  it, and the agent's report restates it with one example before anything is
  built on it.
- **A new phase is a clean session, its own orchestrator.** The owner: "when
  launching a new phase, launch a clean session as orchestrator. End these
  long chains once the plan is architected". A planning session ends once its
  plan is written. A phase session reads the plan, runs its own agents and
  reports to the owner; it starts no session that reports back to it. What it
  built is its commits and the ledger's rows: it writes into the plan only
  what the next phase cannot read from those.

## Layout

- `scripts/` — ESM runtime, entry `scripts/module.mjs`; `templates/` — .hbs;
  `styles/`; `lang/en.json` — flat i18n keys under root(s) `ACKS-CLASSES, ACKS-LIB, ACKS-ABILITIES, ACKS-EQUIPMENT, ACKS-FORMATION, ACKS-HENCHMEN, ACKS-INFLUENCE, ACKS-DOMAINS, ACKS-FACTIONS, ACKS-LOCATION, ACKS-MONSTERS, ACKS-MARKETS, ACKS-BATTLEMAP, ACKS-VEHICLES, ACKS-IMPORTER, ACKS-CHARACTER, ACKS-MAGIC, ACKS-TREASURE, ACKS-MAGICITEMS, ACKS-JUDGESCREEN`
- **Finding code:** `node tools/index.mjs` prints one line per feature,
  `node tools/index.mjs <feature or path>` each file's size, header and
  exports, and `--find <word>` every file that names the word. It reads the
  code when asked, so run it before grepping a subsystem you do not know.
- `packs/` — compiled LevelDB compendia. **Build output: gitignored, rebuilt
  by CI, shipped in module.zip.** Never committed, never hand-managed.
  Foundry cannot read `packs/_source` at runtime, so the compiled dirs must
  stay in the zip.
- `packs/_source/` — JSON pack sources (committed). **Also GENERATED:**
  `build:packs` deletes and rewrites them from `tools/pack-data.mjs`, so
  editing them directly is silently undone. Edit `tools/pack-data.mjs`.
- `tools/` — dev harness. A change to a toolchain tool (`validate.mjs`,
  `ip-scan.mjs`, `ip-quarantine.mjs`, `logs.mjs`, `release-preflight.mjs`,
  `walk-results.mjs`, `e2e/ledger.mjs`, `session-board/board.py`) runs
  the suite that covers it, `tools/toolchain-tests/test-<name>.mjs` (the
  board's is `test-session-board.py`); those suites stay out of
  `npm test`. `pack-data.mjs` (and the data files it re-exports) holds the
  pack content.
- `.claude/skills|rules|hooks|agents/` — this repo's own. A change to a hook
  or to the commit and branch tools runs its suite in `tools/toolchain-tests/`.
- Canonical ACKS II rules extracts: `<feature>/RULES.md` on the machine's rules shelf —
  **LOCAL-ONLY, never committed or shipped** (licensed book text). Cite it
  instead of re-deriving rules.
- **No `ruledata/`, no rules WORDS, no page VALUES.** The procedure ships;
  every number read off a page, every table of options, and every sentence of
  the book's prose arrives through the importer (acks-extras'
  `scripts/importer/`) from the GM's own copy.
  `ip-scan.mjs` gates the mechanical cases; the value rule needs a reviewer.
  The full line — it is finer than it looks — is
  `.claude/rules/ip-doctrine.md`; read it before shipping any constant,
  table, or user-visible rule text.
- `docs/` — not shipped. Doctrine: `.claude/rules/docs-doctrine.md`. **A
  repo's `docs/README.md` is its surface map — read it before working an
  unfamiliar subsystem**; repo-specific toolchains (e.g. the importer's PDF
  extraction pipeline) are indexed there, not here.

## Commands

- `npm ci` and `npm ci --prefix analysis` once, then `npm run build:packs`. The
  first arms the git hooks, which hold a commit and a push to the IP and
  local-details checks.
- **A cloud session does not run `.claude/hooks/`**, so what a guard there
  refuses is refused by nobody: read their headers before a commit, a branch or a
  full gate. After committing, run the full gate on the commit:
  `node .claude/skills/acks-commit/commit-own-hunks.mjs postgate <sha> --change <dir>`,
  where `<dir>` is a scratch folder whose `change.json` holds `{}`.
- Run `build:packs` after cloning, or compendiums are empty. Commit
  `packs/_source` when it changes; compiled dirs are ignored.
- Foundry dev install (junction, not copy):
  `New-Item -ItemType Junction -Path "$env:LOCALAPPDATA\FoundryVTT\Data\modules\acks-extras" -Target (Get-Location).Path`

## Live testing

The go-live gate. Read `.claude/rules/live-testing.md` before any live test —
it is the canonical procedure (fixtures built once and kept, real player
seats, world-shutdown-before-build, what to report). The machine's servers are
defined in the rules shelf's `TEST_ENVIRONMENT.md` (LOCAL-ONLY — no port,
world id, user name or password ever enters a repo). Where that file reserves
the main server for the owner, live work runs on a test node
(`live-testing.md`, "Test nodes"). If the file is absent, this machine has no
test server — skip and say so, except for a release, which such a machine
cannot tag (TOOLCHAIN §4a). Offline green proves
nothing: `validate`/`npm test` run against mocked globals, and every
module-breaking bug in this family passed them.

## Release

**There is one release path and no release kind.** The owner: "The whole
concept of hotfix, minor and major are retired. We're going to rolling
release." A release is cut from `main` when the owner calls for one, and no
session asks for or names a kind. Its live gates are the smoke walk, a real
load with no thrown error on the release's own runtime tree, and the system's
own specs with no test counted as ours (TOOLCHAIN §4); no walk of the
module's own is required beside the smoke, and a walk is run again only on
the owner's ask. No
release owes a screenshot, a guide step or a gallery row: documentation is
its own task. A changelog bullet says where its feature is found
(`.claude/rules/docs-doctrine.md`). `/acks-release` walks the steps with
their commands. Never `gh run watch` (it hangs); never retag a published
release (the release is the day's next version).

**A release ships the JUDGE TOOLS for what it adds, unless the user says
otherwise.** A schema no importer writes and no sheet lets a Judge fill is a
surface nobody can reach: every imported document shows it empty, and the
feature exists only for the API. Shipping the dependency half first is right (TOOLCHAIN §10e) and is not
the same as shipping half a feature. **Shoot a screenshot from something a USER
can produce, never from an API-built fixture** — a fixture proves the code
renders and hides exactly this.

## Conventions

- **`main` is released and walked, and its tree never leaves `main`.** A new
  feature is built on `topic/<slug>` in a sibling worktree, through
  `acks-branch`; everything else is written in `main`'s tree
  (`.claude/rules/shared-tree.md`, "Topic and parked branches").
  `worktree.bgIsolation` is `none` (read at daemon start — restart the app
  after changing it).
- `compatibility` minimum 14 / verified 14.364; system `acks` minimum 14.2.0.
- Every `relationships.requires` entry carries a `reason`; third-party entries
  also carry `compatibility.minimum` — intra-family acks-* entries do not
  (TOOLCHAIN §3 waiver).
- Declare a pack in `module.json` only once it has content.
- Namespacing (validate-enforced): globals/custom hooks/HB helpers start with
  the camelCased module id; top-level pack `_id`s start with the
  `flags["acks-extras"].idPrefix` key; lang keys under the roots
  listed under "Layout"; CSS classes with `acks-extras-`.
- Design doctrine: **reuse → extend → enhance → invent** — reuse core system
  documents; extend only via `flags["acks-extras"]`; enhance with alternate
  sheets/wrappers; invent nothing the system provides.
- **The `acks` system repo (the `core` folder of `node tools/local-paths.mjs`) is an unmodifiable
  reference.** Read it to learn what core already does; a module task never
  edits system source. **Overrides or extensions of core logic default to the
  shared `lib` subsystem** (`acks-extras/scripts/lib/` — its `README.md` is
  the index; check it before writing any helper). Patch core from a feature
  only when the behavior is unique to that feature's domain, and record why in
  `docs/<feature>/DECISIONS.md`. One owner per wrapped core method.

## Documentation

`docs/<feature>/{DECISIONS,ROADMAP}.md` + `docs/guides/` —
kinds, dedup law ("nothing is stated in two places"), wip/ lifecycle, and the
comment/docstring rules are all `.claude/rules/docs-doctrine.md`. Read it
before writing any doc, comment, or changelog prose.
