---
name: acks-analyze
description: Work with the static analysis of acks-extras - clear recorded lint or type findings, put a file under `// @ts-check`, apply the tools' own fixes, add or change a rule or a tool, re-record after either. Use when the commit gate's `npm run analyze` stage fails, when the user asks for linting, typing, strict checks, dead code or "the backlog", or when a session is about to write a script that checks code. Not for unit tests or coverage (docs/TOOLCHAIN.md §5), and not a hygiene audit (acks-hygiene-sweep).
---

`npm run analyze` is the gate's stage: `analysis/gate.mjs` runs the published
tools and its header lists them. The rulings are in `docs/DECISIONS.md`,
2026-12-16. Commands run from the root, with `npm ci --prefix analysis` done
once on Node 24 or later.

**A check nobody here has is found, not written.** A published rule or plugin
comes first, then a setting of one, then `no-restricted-syntax` with a
selector. A script of ours that measures is never added (`CLAUDE.md`,
"Published tools measure").

## 1. Let the tools fix first

- `npm run analyze:fix -- <paths>` before any finding is fixed by hand. Read
  its diff: a typed rule's fix trusts the type it was given.
- A fix over many files is made on a topic branch (`acks-branch`), committed
  before and after each pass, so a bad one is reverted and nothing is copied.
  It is checked against
  `node tools/importer/check-ratchet.mjs --diff <from> <to>`: a file whose
  listed code it touches is left out.
- A rule whose fix can change a result is not applied in bulk. Known ones:
  Unicorn's `explicit-length-check` (the system's `size` is a word) and
  `no-unnecessary-global-this` (`globalThis.game` may be undefined).

## 2. Clear findings by hand

- `node analysis/gate.mjs --tally` counts what is left by subsystem. Start
  with what others import: one shared type settles its callers' findings, and
  `@param {object}` is the commonest cause of them.
- `any` is not a type here unless the design is that anything goes; then
  `unknown`, narrowed where it is read.
- Read every diff for a meaning that moved: `x?.y` to `x.y`, `||` to `??`, a
  dropped null or NaN test. Agents do this while tidying, and the tests miss it.
- A runtime change is walked live (`.claude/rules/live-testing.md`); a change
  that only types is not.

## 3. Type errors that mislead

- **TS2559, no properties in common:** an all-optional parameter type refuses a
  real document. Type what is read, or take `object` and read by `getPath`
  (`scripts/lib/dotted-path.mjs`).
- **TS2321 on a document sheet class:** the check overflows on Foundry's types.
  One `// @ts-expect-error TS2321` above the class; its body is still checked,
  and a static action takes `@this {TheSheet}`.
- **TS2769 on `Hooks.on`:** a hook of ours is declared in
  `analysis/types/foundry.d.ts` (`HookConfig`); for a core hook the handler's
  parameter type is wrong.
- **`no-unsafe-class-instance-assignment`:** type the parameter `Actor.Stored`
  or `Roll.Evaluated`, as the caller holds it.
- **A shape that names itself** refuses a real document and reports the cycle.
  `/** @type {X} */ const probe = document` prints the field at fault.
- **A field Foundry has and its types lack** is read by `getPath`, not cast.

## 4. Records

A record holds old findings; it never takes a new one to make a change pass.

- ESLint: `node analysis/gate.mjs --prune` after a clean-up lands and before a
  release, when the Checks run's summary says the record can drop findings. It
  reads imported types, so it runs in a topic worktree on a commit with no
  uncommitted change, and the pruned record is its own commit. `--suppress-all` adds to
  what stands, so delete the entries of the files being re-recorded first, and
  of files that no longer exist. It is for a rule joining the set.
- `eslint-tree-suppressions.json` is written with `--no-inline-config`, as the
  gate reads it, and must match exactly.
- knip has no record, only the count `UNUSED` in `gate.mjs`: lower it when it
  falls. A finding that is wrong is fixed in the code, so the tool reads it: a
  module published whole on `acksExtras` is exported from its feature's
  `published.mjs`, and an export something outside the code loads is `@public`.
- markdownlint has none at all: its findings are fixed.

## 5. Add a rule or a tool

Pin the exact version in `analysis/package.json`. Run its strictest set, let it
fix what it can (1), record the rest (4), and turn a rule off only with the
reason beside it in the config. The change carries a dated entry in
`docs/DECISIONS.md` with the count it found.
