# Documentation

The document kinds, the dedup law, the `wip/` lifecycle and the
comment/docstring rules are `.claude/rules/docs-doctrine.md` —
this file only indexes what this repo has.

- [TOOLCHAIN.md](TOOLCHAIN.md) — build, release and dev-harness conventions,
  cited across the repo by section number; [LICENSING.md](LICENSING.md) — the
  license and disclaimer rules and the IP leak gates.
- [DECISIONS.md](DECISIONS.md) — repo-level: namespacing, flag scope, the macro pack,
  the docs site and its guards, and the toolchain's rulings.
- [ROADMAP.md](ROADMAP.md) — repo-level: magic, the domain-module family.
- [GALLERY.md](GALLERY.md) — one row per feature: guide, and the release its
  screenshot came from.
- [guides/](guides/) — user-facing how-to, one per feature area.
- [../tools/e2e/](../tools/e2e/fixtures.mjs) — the Playwright harness and its
  specs; the smoke, `npm run e2e -- smoke`, is the release gate's live half.

Per-feature, a `DECISIONS.md` and where work is open a `ROADMAP.md`: `abilities`, `battlemap`, `character-sheet`, `classes`,
`domains`, `equipment`, `factions`, `formation`, `henchmen`, `importer`, `influence`, `lib`,
`judge-screen`, `location`, `magic`, `magic-items`, `markets`, `monsters`, `scene-search`, `treasure`, `vehicles`.
The `lib` feature additionally splits by topic (API, GROUPS, ORGANISATION, PLACES)
because it is the shared surface every other feature reads. The `importer`
feature additionally splits by topic (COOKBOOK, PIPELINE, BINDING-FOUNDRY, EXTRACTION)
because it is the extraction pipeline with multiple independently-versioned surfaces.
`scripts/importer-stub/` is the part of it every join loads.

## `site/`

`docs/site/` is the published documentation site — Astro + Starlight, deployed to
<https://noctempre.github.io/foundryvtt-acks-extras/> by `.github/workflows/pages.yml`
after each release, or by hand. It is the user-facing front door; this tree stays the
authoring surface.

**It authors almost nothing.** `npm run sync` (which `dev` and `build` both run
first) stages the content it publishes:

| Page | Comes from |
| --- | --- |
| Guides | `docs/guides/*.md` |
| Feature gallery | `docs/GALLERY.md` + `docs/releases/**` |
| What this is / Install / Getting started | the matching `##` sections of the root `README.md` |
| Settings reference | the `game.settings.register()` calls in `scripts/`, joined with `lang/en.json` |
| Compendia | `tools/pack-data.mjs` + `module.json`; what an import leaves, from the shelf code in `scripts/lib/library.mjs` and `scripts/importer/` |
| Module map | the `import` statements of every file under `scripts/` |
| API (one page per `acksExtras` key) | the `acksExtras.<feature> = …` assignments in `scripts/`, and the `publicApi` manifests they place, each key followed to its declaration and that declaration's docstring |
| Theme | `vendor/acks-design/` tokens and fonts |

Every staged path is gitignored and carries a generated header, and each page's
"Edit page" link points at its real source. **Editing a staged copy is undone by
the next sync** — change the source instead. Only `index.mdx`, `start/buying.md`,
`start/report-a-bug.md`, `404.md`, the gallery template, the `Footer` override and the theme CSS are
authored in `site/`.

A guide links another guide by its file, `other.md#section`, which is the form
GitHub follows, and the sync re-points the link at the published page
([DECISIONS.md](DECISIONS.md) §18). Anything else in the repo is linked by its
full GitHub URL: a relative path out of `guides/` has no page on the site.

The sync exits non-zero where what it publishes no longer matches the repo: a
setting, screenshot, guide link, pack or macro name, import or namespace key
that resolves to nothing. `npm run validate` runs it; the conditions are ruled in
[DECISIONS.md](DECISIONS.md) §20–22, §26 and §31. A call meant for a macro or
another module is published through its file's `publicApi`, and a doc names it by
its full `acksExtras.<feature>.<path>`, since a bare name is invisible to the check.

## Not shipped

None of `docs/` is in `module.zip` — the release artifact carries the Foundry
runtime plus the root README and LICENSE, and Foundry never reads a markdown
file out of a module directory. These are read on GitHub.
