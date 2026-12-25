# Roadmap — repo level

Re-issued 2026-11-14.

Work that is designed but not built, and primitives that exist ahead of the thing
that will consume them. Anything here is deliberately absent from the code, not
missing from it.

Feature-scoped roadmaps live in `docs/<feature>/ROADMAP.md`.

---

## Open after the 2026-11-17 bug sweep

Unbuilt, found by the sweep:

- **Unverified against core 14** (core source was not on the sweep's machine): `lib/module.mjs` flip-face menu reads only `li.dataset.entryId`; `lib/conditions.mjs` `giverOf` assumes the shape of `effect.start`; `lib/patches/morale-roll.mjs` catches a synchronous throw only; `magic/cast-expiry.mjs` `calendarSeconds`; `formation/party-actor.mjs` and `lib/data/animal-data.mjs` default `movement.base` to 120 (a printed value unless it mirrors core's field default); `ApplicationV2.RENDER_STATES` (import manager) and `FogManager.reset()` (New Map).
- **Refactoring backlog** (decoupling, helper dedup, one character-sheet decorator pipeline, header-band, importer splits): take an item when it fixes a defect.

## SRD mode

Long term, after the module covers ACKS II's rules as written in full (the
owner, 2026-12-02). Ordered 2026-11-30 (the owner: "need an SRD
mode for the roadmap"), for a world
run in another setting than the default one. Not designed. One switch under
which nothing of the default setting is offered, granted or minted. The case it
came from (T-1063) is the languages, which deleting a row does not close: a
tables import mints them again, `resolveLanguage` (`scripts/classes/languages.mjs`)
falls back to the system's language pack, and an imported class grants the
common tongue by name.

No narrower fix for the languages alone is built: the owner ruled against it.

## Standing cleanup passes

- **A nightly walk run with no model.** `npm run e2e` already runs
  every spec unattended and writes the result file the release preflight
  reads. What is not built is the schedule around it: a job on the test
  machine that brings the world up, runs the whole list once a night against
  `main`, and opens one intake row per walk that did not pass. The schedule itself is
  machine-specific and belongs in the local test-environment file, never in
  the repo.
- **Rename the module-wide identifiers.** Low priority. The 18 lang key roots
  (`ACKS-CLASSES`, `ACKS-LIB`, and the rest of the list in `CLAUDE.md`) and the
  lib hook names (`MOUNT_HOOKS` in `scripts/lib/mount.mjs`, the storage hooks in
  `scripts/lib/storage.mjs`, `GROUP_HOOKS` in `scripts/lib/group.mjs`, and
  `acksLibGroupIsDerivedEffect` in `scripts/lib/group-logic.mjs`) are to become
  names inside the module's one namespace. `tools/validate.mjs` enforces the lang roots as they
  stand, so the rename changes its configuration with them, and every key
  consumer in `scripts/`, `templates/` and `tools/` moves in one change. The
  hook names need a check for external listeners first: another module may
  listen to them. Rename or ratify; do not rename without that check.
- **Comment sweep, strict cut: the unswept remainder.** Under `scripts/`, three
  files are not cut to the strict reading of `.claude/rules/docs-doctrine.md`:
  `importer/executor.mjs` and `importer/books.mjs` (changed by the JJ scenarios
  and JJ parties tracks) and `abilities/skill-ladders.mjs` (an unowned dirty
  line). The files the lair-maps track added or changed after the cut, under
  `scripts/` (`lib/lair.mjs` among them), have not been measured against it.
  Outside `scripts/`, `tools/`, the templates and the stylesheets
  are not in the cut. The pass's method: one agent per file list, with the
  comment-only gate proving each file's code token stream unchanged; each
  DECISIONS entry a job stages is read against the comment text it removed
  before it merges, since staged entries have invented counts, causes and costs.
- **Findings of the comment sweep, not yet fixed.**
  - *Printed values in shipped code:* the henchmen figures left in
    `scripts/henchmen/data/throws-data.mjs` (see
    [henchmen/ROADMAP.md](henchmen/ROADMAP.md)). The candidates the cut listed for its
    second and fourth waves are not yet judged structural or printed.
  - *Printed content in tracked, unshipped files:* a masterwork bonus and price in
    the pristine-snapshot ruling of `docs/equipment/DECISIONS.md`; printed
    item strings quoted in `docs/importer/DECISIONS.md`.
  - *Code:* `bindVariation` in `scripts/importer/importing/variations.mjs` spreads `data`
    and `dataFields` twice (harmless).
- **A namespace key reached twice.** The API publisher settles two keys by last
  write with no manifest involved: `henchmen.rules.arrivalSplit` and
  `vehicles.OFFICER_STATIONS`. The publisher's duplicate-key rule is generalised
  once both are gone.
- **Provenance tooltips: what is left.** `.claude/rules/ui-tooltips.md` asks
  every figure to name where it came from. Open: the number fields a Judge
  types into (about 234 in `templates/`), which say what they hold and not
  whether an import filled them; the total of the unconverted henchmen throw
  window, which waits for that throw's move to the editable window; a distance
  on the Sightings tab, the weapon switch card's total and an item chart's
  share mapped, whose parts their scripts do not hand to the template; and the
  tooltips that scripts assemble into `dataset.tooltip` or a frame's `title`,
  where a name or an imported word is still read as HTML. A figure whose
  tooltip cannot be written goes on the bug-intake ledger as the rule says,
  not into this list.

---

## Content

- **A monster heading that is a kind in one book and a name in another.** A
  monster heading the name scanner reports against an aliased book's ring ships
  as a monster id, name and display anchor in the MM, AX6, JJ and L&E
  registers. Whether a heading one book prints as a kind of creature, and
  another book's name audit knows as a name, ships under its own words or a
  neutral label is open across books. The owner ruled it stays for now ("leave
  on roadmap for further investigation into cross-book issues"); nothing is
  renamed and no register is recompiled.
- **The scenario plans' grid distance is read at import.** `scene.grid.distance`
  on the nine plan rows in `register/jj/` (and the scenes compiled from them in
  `cookbook/jj.json`) is a figure the page prints and ships as a literal; the
  importer is to read it from the Judge's copy, and a plan with nothing read
  stays blank.

---

## Experience beyond the character

**A will's items.** Settling a will pays coin into the heir's vault only;
bequeathing named items to the heir is by hand (docs/classes/DECISIONS.md,
2026-09-30).

**A monster henchman's advancement.** Deal XP credits a monster henchman's
share onto its own flag and the Service panel shows the total.
Not built: showing that the creature has enough
experience to advance, and advancing it. Both need the book's monster
advancement thresholds, which no importer extraction reads yet, so the panel shows
the credited figure alone. The importer reads the threshold first, then the
panel shows readiness as a figure with its page; applying an advance stays the
Judge's.

---

## Henchmen

**Candidate generation.** Rolled results are RECORDED today; generating the
people is a future module. The record is the interface between the two.

---

## Monsters

**Costing a spell-like ability by its usage.** The monster-creation table
that prices a spell-like ability by how often it can be used imports with the
creation tables when a monster builder consumes it. Nothing reads a factor
today, so none ships; the usage itself is the shared frequency vocabulary.

**The lair line reads the hex.** The Statblock's lair row rolls the chance;
what a stocked hex holds for this creature (`formation/hex-stock.mjs`) is not
read back onto the sheet, because the hex exposes no read keyed by actor. A
reading of the lair's stock and its place on the map waits on that read.

---

## Groups

What is not built between the encounter card and the aftermath (`docs/lib/GROUPS.md`):

**Stand Up, the rest.** The encounter card's **Stand up…** opens the Group generator on
the creature, and puts no token on the map: the card's flag already carries the
distance, so the group could be placed that far from the party. A stocked hex point
does not stand a group up: its lair would be a place holding the group as an
occupant (`point.creature`, `placeUuid`).

**The monsters' own ground in detection.** `monsterTerrain` has no caller: both sides are
read on the party's terrain.

**Scouting and the reveal.** A scouting result does not set the reveal. Nothing in
the module produces one for a group yet: the Judge's select is the control. The
first result that can reach it is `detection()`'s `partySees`, when an encounter
card stands a group up.

**Treasure by unit.** Only the organisation Roll hands a lair's hoards to a treasure
pot. A group sized by a stack's
own Roll deals none, and the monster sheet's draw is once per monster. The draw
would be made once for each unit the treasure line names, for a group in its lair
(JJ ch. 8 says so of dungeon rooms; the wilderness reading is unchecked).

**Base actors.** `ensureBaseActor` (`lib/group.mjs`) mints a hidden world actor for
a stack whose creature has none in the world, one for each such stack of each group.
None is reused by source or filed in a folder, and deleting the group leaves them
behind. The organisation chart's row delete removes only the prototypes the
organisation generator minted (`organisationPrototype`), not these.

**A line with no count to roll.** A side that states no count the parser reads (one
that says special, or varies by something other than its side) gives no Roll
(`lib/encounter-line.mjs`). A wandering band moved by the clock on a journey map is
not built either.

**What no creature's recipe states.** Elves print no share. Tribal warriors'
prose counts in other units than their encounter line, so a part could never be
rolled. Two ranks of the cairn dwellers are no role of the sheet. No imported part
has the `young` role. A Judge adds these in the recipe editor.

**A young body's own figures.** A creature's ecology prose can state a young
body's figures in a sentence. No importer code reads that sentence (`bindNpc` binds
a stat line), so a young body gets no figures of its own from it.

**Levelled people.** A recipe part's source is a creature, a family role cell, a
stat line or a word, never a class at a level. Building a person a line names that
way would join the henchmen and classes generators, and no feature owns it.

Supply cost and battle rating are documented in `group-data.mjs` and deliberately
unread, waiting on the domain work that would give them somewhere to be spent.

---

## Printed option lists are imported

The lists of options a page prints still ship as lang labels, as named row sets
in `scripts/importer/table-extractions.mjs` and as frozen tables under `scripts/`.
Each is to be imported: an ordinal id, a label read from the Judge's own copy, a
blank select where nothing is imported, and the page reference as its tooltip.
The design is LOCAL-ONLY (`salvage-20261201` on the rules shelf, §56). Six batches;
OL-1 goes first and alone, the rest follow it, and OL-5 follows OL-4.

- **OL-1, the shared helper and the monster sheet's four lists.** A new
  `scripts/lib/option-lists.mjs` (the locator and the id minting, once), then
  `SPECIAL_ABILITIES`, `AGE_CATEGORIES`, `TRAINED_ROLES` and `INTELLIGENCE` in
  `scripts/monsters/config.mjs`, with `ACKS-MONSTERS.*` and the monster
  extractions' stored keys; `TRAINED_ROLES` reads `monsters.trainingRoles`.
- **OL-2, henchmen.** The troop and specialist types (`MERC_ROWS`,
  `SPECIALIST_ROWS`, `ACKS-HENCHMEN.troop.*`, `.specialist.*`), class rarity
  (`RARITY_TIER_ROWS`, `.rarity.*`), occupations, slave types
  (`.slavery.type.*`) and the beastman troop matrix.
- **OL-3, markets.** Merchandise types and environments (`MERCHANDISE_TYPES`,
  `RARITIES`, `MERCH_ROWS`, `ACKS-MARKETS.merch.*`, `.merchandise.env.*`),
  moorage, stabling animals (`.ventures.stay.animal.*`) and workers
  (`.commissions.worker.*`).
- **OL-4, weather and sea.** `ACKS-FORMATION.travel.weather.temp.*`, `.precip.*`
  and `.cond.*`; `ACKS-VEHICLES.wind.*`, `.water.*` and the reason keys beside
  them.
- **OL-5, terrain and encounters (after OL-4).** `ENC_TERRAIN_ROWS`,
  `ACKS-FORMATION.travel.enc.terrain.*`, the vehicle `TERRAIN` list and the
  travel terrain multipliers, with the encounter and travel extraction blocks.
- **OL-6, classes and equipment.** The `ACKS-CLASSES.builder.magicHint`
  string, which copies an imported list, is reworded.

---

## Book text still in comments and lang strings

- **Comments that quote a book sentence.** The 2026-09-23 quote audit cleared
  equipment, formation and lib; what remains sits mostly in the importer, with
  a few each in classes, location, markets, henchmen and influence. Many
  importer hits are compile anchors, which are structural, so each hit needs a
  reviewer's call rather than a sweep.
- **Lang strings a user reads that print a figure.** Influence, henchmen,
  formation and equipment still hold keys whose text states a number. Each key
  is ruled printed (it moves onto the import, `acks-printed-value`) or
  structural (it stays), after a recount against the 2026-11-11 imports.

---

## Tool permissions that still read the seat's role

The rule is [DECISIONS.md](DECISIONS.md), 2026-11-26. Each feature's own rows are in its ROADMAP; this is the
one that crosses them.

- **One role test left standing on purpose, to rule first.** `formation/map-items.mjs` `saveFogAsMapItem` (the
  party sheet's Snapshot button) stamps the Map item `accurate` from the seat's own fog, which for a player holds
  any distorted map the party anchored; it opens to a seat that may create Items once the stamp no longer vouches
  for what the fog holds.

---
