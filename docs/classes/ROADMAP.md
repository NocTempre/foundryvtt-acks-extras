# Classes — not built

Re-issued 2026-11-14.

Rulings are [DECISIONS.md](DECISIONS.md).

## Starting templates, folded into the path group rather than pointed at

A class's starting templates are one of its PATH groups by REFERENCE
(2026-08-22, DECISIONS): `system.paths` names the group and points at
`system.templates[]`, which holds the rows, bundles and RollTable. That was the
deliberate choice — a rewrite of stored data to gain a selector stands between
a player and their starting kit.

The cost is two shapes for one idea: every consumer that walks a group has a
branch for "this group's options live somewhere else", and a template row's
`annotation` carries a path option's identity in a string field that knows
nothing about it.

Not built: the rows inside the group itself, so one shape serves every
consumer. It changes the stored shape of the class model, so it is its own
decision with a Foundry-free rules half under test at both answers, and not a
side effect of whatever comes next.

- **Points/ritual/ceremonial gnosis consumers** — the pool schedules and the
  strip already carry non-vancian kinds, and the gnostic classes name a
  level-cap ladder; their spend/refresh rules arrive with their books'
  extractions (HFH ceremonial; By This Axe's invocation throw is magic's `gnosis`
  procedure).
- **Builder cookbook, the rest of it** — magic types beyond the five read so
  far (gnostic, alchemy, fairie, each its own `magicTypes` row from its book);
  four value-0 halfling powers with no ability entry (JJ 302), named in the
  rung's note; spell-like powers priced by level (JJ 307) and what a race's own
  powers cost it (JJ 335).
- **Builder fidelity still open** — trade-off ELECTIONS are recorded as
  prose in `builder.notes` (the Ready-for-Play paragraphs name them; the
  Judge ticks the boxes by hand); attack bands generated from bare progression parameters
  (Monster/Hero) are flagged for verification against a printed table.
- **A kit spellbook's spells as linked spell items** — the cell's wording
  arrives as one description on the book; the spells it names are not read.
- **Retiring the party actor properly** — the authority question is RULED: the
  formation is the party and core's is deprecated
  ([location/DECISIONS.md](../location/DECISIONS.md)). Storage reach and XP
  dealing both honour it. What is left is the migration a deprecation earns —
  offering to build a formation from an existing party actor, so a world does
  not have to retype its roster to stop being a fallback case.
- **Re-opening a rung that was closed by a claim** — "already covered" closes a
  choice award without granting anything, which is an assertion the module
  cannot verify ([DECISIONS.md](DECISIONS.md), 2026-08-15). A Judge who wants
  the question asked again has to clear `flags["acks-extras"].classes
  .awardsTaken` by hand; nothing in the UI lists the rungs a character has
  closed or takes one back. Nor does anything list the ones left OPEN: a
  character with picks waiting reads exactly like one with none until the
  picker is opened on them.
- **A package that knows what the character already carries** — the picker
  offers a starting template and merges it, but `applyTemplate` grants a
  printed rank as N copies by design, so adding one to a character who already
  holds its proficiencies doubles them. The package is opt-in and says it adds,
  which makes the consequence visible rather than absent. Reconciling the two —
  a merge that recognises what is already there without breaking the rank-N
  convention — is unbuilt.

## Deferred with the 2026-08-29 hit-point and open-pick work

- **The RR's optional 1st-level hit-point rules.** The book offers three (max
  at 1st, no minimums, the 0th-level walk-up). The imported floor is
  unconditional; a campaign wanting one of the options has no switch. If this
  is wanted, it is one setting for the book's own options; the wizard ships no
  house rule (DECISIONS 2026-11-11, "The level-up wizard ships the rules'
  procedure only").
- **Whether a racial value of 0 should still carry its race's rates.** The
  books gate neither the racial XP increment nor the racial hit-point rate on
  points spent, but the derivation gates both (and the cap, traits and
  requirements) on `racialValue > 0`. The new hit-point term copies that gate
  for consistency; the whole question is one item, not five.
- **A re-import replaces a Judge's typing on a race.** It rebuilds a
  materialized race's `system` wholesale, so a hand edit is replaced rather
  than merged.
- **`templateItem.choice`** — an item a package offers rather than grants. The
  schema carries it; nothing writes or reads one, and no printed RR cell needs
  it yet.
- **Proficiency-cell offers from the books.** The open-pick surface handles an
  ability offer the moment something writes one, but no RR proficiency cell
  prints a pick — the only printed offer in the corpus is the spell clause. By
  This Axe has not been swept for one.
- **Retire the Class modifiers injection with the system sheet.**
  `class-modifiers.mjs` still dresses the SYSTEM sheet's Effects tab at class
  granularity; the module's own sheet edits training on Stats at the weapon.
  When the system sheet stops being a supported surface, the injector and
  `grantedKeys` go with it.
- **The other sync compendium readers meet the index row too.** The registry
  answers *unbound* for an evicted class (DECISIONS 2026-09-16), but
  `template-packages.mjs` reads a bundle's `system.itemList` and
  `class-sheet.mjs` its bundle and template table through `fromUuidSync`
  directly, and `training.mjs` reads an item the same way; on a cold shelf
  each sees a row with no `system` and degrades to an empty list rather than
  a crash. One stub-aware read in lib, awaited where a surface builds from
  the answer, would close them together.

## Deferred with the 2026-10-23 0th-level gate

- **Erosion on the calendar.** A marked proficiency is removed by the Judge;
  nothing watches world time to remove one on its cadence, and the mark's `since` is
  read by nothing yet.
- **A cap on a 0th-level gain.** The gate has one threshold, so nothing stops
  a single award from carrying a 0th-level character past 1st's band.

## A bundle row's document read from an index entry

`stripRepresented` reads each bundle row's document with `fromUuidSync`. On a
shelf that is not loaded that is an index entry with no flags, so a match by
ref or by `grantedFrom` falls back to the name match (inferred, not run: the
materializer awaits the bundle but not the documents it links).

## A press that asks the Judge to settle a will

Settling a will is the Judge's press (docs/classes/DECISIONS.md, 2026-11-25), so
the deceased's owner has no control for it. A button on the Legacy window for
that owner, asking the Judge to settle, is not built.

## A power field on a path option

`paths[].options` carries a label, a note and training, and no powers, so the
Swashbuckler's path powers (the community post's path headings, each with a
list) are offered as one level-1 choice award over all of them rather than as
what each path grants. A `powers` field on an option, granted when the path is
picked, would let the sheet give a path its own powers; the importer already
reads each path's list.
