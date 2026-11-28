# Classes — how it works

The `acks-extras.class` Item sub-type ([scripts/classes/class-data.mjs](../../scripts/classes/class-data.mjs))
holds a character class as a document: what an RR class spread prints, held as
structure. The module ships no values — a class document is filled by
the importer from the GM's own book, or typed by hand in the constructor
sheet. Both produce the same document and open in the same sheet.

## The document

- **Fixed fields** — requirements, key attributes, maximum level, hit die,
  the level-progression rows (`levels`: level / XP / title / printed Hit
  Dice), save and attack **bands** exactly as printed (`minLevel`/`maxLevel`
  runs), named numeric **ladders** for the spread's extra columns (damage
  bonus, AC bonus, backstab dice, caster level, the assassin/bard skill
  columns), cleaves as a lib LevelValue, racial traits, and `factored` —
  demi-human spreads print racial save modifiers already applied, and nothing
  may apply them again.
- **Chassis** — `saveChassis` / `attackChassis` name another class whose
  printed bands this class borrows ("Explorer (Fighter)"); they are
  independent because the priestess and witch borrow crusader saves but mage
  attacks. A class with its own bands leaves them empty. Save bands use the
  BOOK's vocabulary (`blast`, `spells`); translation to the released system's
  actor keys (`breath`, `spell`) happens only in
  [lib/actor-compat.mjs](../../scripts/lib/actor-compat.mjs) `savesUpdateData`.
- **Inventory** — the class's pool of available abilities (class proficiency
  list, powers, skills), as refs: a cookbook id (`def.prof.x`) resolved
  against the importer's stamp, or `uuid:<uuid>` for hand-made items. The
  sheet's lists **accept** drops; nothing is offered from a catalogue.
- **Award ladder** — flat per-level entries: a **fixed** award grants a ref;
  a **choice** award carries a ChoiceSpec
  ([lib/choice-spec.mjs](../../scripts/lib/choice-spec.mjs)) — "choose N from
  the class inventory / the general list / a listed set". One chooser shape
  serves the award ladder, template bundles, and any future pick-N grant.
  A class power the page equates to several ranks of a proficiency is several
  fixed rungs of its ref at one level: the register award's `copies` locator
  (one capture group, anchored on the proficiency's name and the power's
  closing parenthesis, read with the importer's number-word reader) gives the
  count from the Judge's own page, and `bindClass` lists one rung per copy
  (`awardCopies`, [cookbook/classes.mjs](../../scripts/importer/cookbook/classes.mjs)).
  A locator that reads nothing leaves one rung, noted "rank count not read".
- **Casting** — 0–2 traditions (2 only for class 20), each typed by kind
  (`vancian` now; `points`, `ritual`, `ceremonial`, `gnosis` are carried by
  the schema so later content lands without a break), with a printed slot
  grid or a pool schedule and a repertoire kind.
- **Templates** — the eight printed 3d6 templates. Each row holds the band,
  name, annotation, caste, coin (`gp`/`sp`) and encumbrance note, and either
  binds a materialized **package** (below) or carries its contents as plain
  entry arrays — abilities, items (with the printed skin descriptor), spells.
  Applied by chargen.

## The constructor sheet

`class-sheet.mjs` and `race-sheet.mjs` are the editable faces; what they
share at the DOM edge is `sheet-helpers.mjs`.

- **Name first.** A reference row renders the name of the document the ref
  resolves to (`findByRef`) as a link that opens it (`refOpen`), the ref
  itself in a narrow field that widens on focus, and a stored ref nothing
  answers with a warning mark. A template item's `name:` ref shows its name
  as text: it is matched at build time and names nothing yet.
- **Drop zones.** Every list is a `[data-accept-drop]` zone, lit under a drag
  by a delegated listener bound once per sheet element. The class sheet's
  `#onDrop` routes by the zone under the cursor: a template row takes a
  bundle (binds the package), an ability, a piece of equipment or a spell
  (fills the row of its kind under the cursor, else adds one); an award row
  takes an ability (a listed-options choice adds it to `choice.refs`, any
  other award becomes it); the awards fieldset appends a fixed grant at the
  last level listed; the inventory and builder lists append once. A drop a
  list does not take raises a notice naming what it takes. A row zone sits
  inside a list zone and both are bound, so the handler stops propagation.
- **Row controls** are `<button>`s named by `sheet.ctl.add`/`remove` with a
  `sheet.what.*` noun; a control carrying `data-confirm="<kind>"` asks
  (`confirmRowDelete`) before a compound row goes. Each submits the form
  first and writes its outermost list whole (`lib/sheet-rows.mjs`).
- **Training editor.** The Overview fieldset's three fields are named
  `training.*`, outside `system`: `_processFormData` drops them from the
  document update and `_processSubmitData` writes them through
  `setClassTraining` only when the changed control is inside the fieldset,
  queued so two quick edits land in order.
- **Layout.** The frame is in the scroll contract and the body
  (`.acks-extras-classes-body`) is the scroller under a fixed tab strip;
  fixed-shape lists are grids whose caption row reuses the row's column
  template, with fixed trailing columns so an empty control cell cannot
  shift the captions.

## Template packages

[template-packages.mjs](../../scripts/classes/template-packages.mjs) is the
sole owner of the materialized shape: each template row may bind a core
`bundle` Item — a container of uuid links to REAL documents — so a
Judge repairs one linked item (retype a mis-imported staff to `weapon`, fix
its damage) and every character generated from that template afterwards gets
the fix. A generated 3d6 RollTable per class (`system.templateTable`) links
the bundles as a VIEW; nothing in code reads it, so it cannot become a second
authority for the bands.

Ownership, one fact each: the class row keeps the printed band/name/coin/enc;
the bundle's `itemList` owns WHAT the package contains; each linked item
owns what one piece of it IS. `materializeTemplates(classItem, {stamp,
folder, sharedFolder, tableFolder, pack, tablePack})` builds all of it from the class
document alone (no book needed).

`buildGearData(entry, {base})` (on `acksExtras.classes`) answers
`{data, resolution}`: `data` is one item's create payload, its
`system.quantity` a whole number, the system's own quantity field.

**Resolution reads the world first, then the compendia** — `findSource` (a
ref via the importer's stamp in the pack index, then exact name) and
`resolveBaseDoc` (`resolveBase`'s fuzzy match — exact fold at any length,
word-boundary containment at 4–5 characters, plain containment at 6+ — re-run
over the index). The importer can be configured to import into a pack, and a
package that reads only `game.items` materializes empty in such a world. A
document in a compendium outside the library is **copied**, never linked (a
locked pack document is what a Judge cannot repair); one on the library's own
shelves or in the sidebar is linked.

So: gear that names its base plainly (`isPlainBase`: the base's name or its
plural, no skin name, no price but the base's) is LINKED — the base itself,
with the quantity on the bundle row. Any other gear becomes an already-skinned
copy, a SHARED part: `planKitEntry` looks its key up (`sharedPartKey`: the
base's ref, the skin name with its last word singular when the base's own name
variants say so (`skinNameKey`), the printed price) among the parts already minted
and mints one only when none answers, so every class printing the same
descriptor links the same document; a skin whose key was made singular is minted
under the singular name, and a row's represented-entry check compares by the same
key against the skin's `baseName`. With no base the copy is built from the
equipment root's strict name classification; gear nothing can
type stays on the row and is reported unresolved; a plain proficiency the WORLD defines is linked (one
shared document), one only a pack defines is copied, one with a printed
selection becomes a specialized copy stamped `grantedFrom` so `ownsRef` still
dedupes it (shared by the definition and the selection), and one **nothing
defines yet stays on the class row** and is
reported unresolved — it is not minted (DECISIONS 2026-08-24). A row that is
an OFFER rather than a grant also stays on the row and becomes a marker on the
character instead; see *Open picks*. Spells resolve the same way, a copy of a
spell only a foreign compendium holds being shared by its definition.
A spell a row still names in print — one no document answered for when the
bundle was built — gets its second chance on every pass (`relinkSpells`): each
named, non-offer entry with no uuid is planned again; what resolves is written
(a copy only on a create pass) and listed on the bundle, its `asImported`
snapshot following so the write does not read as a Judge's edit, and the entry
takes the uuid so the represented pass strips it; an edited bundle is skipped
and reported. Gear bases exclude every part this feature minted, so a skin
never becomes the base of a second skin.

**A package never consumes the imports.** A plain gear entry's base and a
world proficiency are LINKED, a skin is a COPY made from its base, and every
deletion — `detachTemplatePackages`' optional cleanup — is gated on a class's
own identity in this module's `templatePart` stamp. The imported Sword a
template names, and the shared Adventuring proficiency it links, carry no such
stamp and are never touched, and neither is a shared skin, which names no
class: the item library is a source, not a package's private contents.

**One owner, evidence-based.** `stripRepresented` removes from the row every
entry the bundle demonstrably carries (by ref, or by name for a name-only
cell, or for gear a plain name of a linked base) and nothing else, so the two lists are disjoint and neither the sheet
nor a grant can double them — while a package that could not carry something
leaves it printed on the row, still applying the old way. That is what makes
single ownership safe: a partial package can never silently shorten a
starting kit. `detachTemplatePackages` and the row's unbind first write what
the bundle carries back onto the row as printed entries (`unbindTemplateRow`,
the inverse of `stripRepresented`; a bold-cell `role` is not recorded by a
bundle and is not restored), then clear the link (documents kept unless
asked), and the class applies its printed entries again. Binding a dropped
bundle strips the entries it carries from the row the same way a build does.
A package on a library shelf is read from its loaded bundle. `templateContents` and
`templateGrantKeys` are synchronous, and a bundle on a shelf not yet loaded
answers `fromUuidSync` with an index entry that has no `itemList`, so they would
fall back to the row's emptied arrays. The class assignment window awaits
`warmTemplateBundles` before it builds, and the character generation page, whose
redraw cannot wait, starts it the first time it meets a package and draws again
once.
A package lands beside its class. A class on one of the library's shelves —
the importer's world packs — writes its bundles to that line's Item shelf under
`Class Templates / <Class>` and its 3d6 table to the line's RollTable shelf
under `Class Templates`; a class in the sidebar, a Judge's own, keeps its
parts in the sidebar under the same path, where Remove Imports (which deletes
the library's packs whole) cannot reach them. The shared skins and copies are
minted on that same side, in `Class Templates / Shared`, and are reused by
every class on the side: a shelf's parts by any shelf's class, whatever its
line, the sidebar's by sidebar classes. The shelves are opened through
`lib/library-target.mjs`; the importer passes its own cookbook folders
(`folder`, `sharedFolder`, `tableFolder`) and packs. Parts are read across the
whole library, so a part in the sidebar and a part on a pack shelf both stay
linked where they are. `findSource` answers `linkable` — a sidebar
document or one on a library shelf may be pointed at; a definition in any
other compendium is copied onto the class's shelf.

Identity lives on the created documents (`flags["acks-extras"].templatePart`),
never only on the row — an importer Update pass replaces the whole `system`,
so the row's `bundle` uuid is a cache the materializer re-derives from that
flag, then re-strips the freshly rewritten arrays (`stripRepresented`). A
bundle and a table carry the class (`{classUuid, classKey, kind, band?}`); a
shared part carries only what it is (`{kind, key}`), so no class's detach
reaches it and no list of classes is kept beside the bundles' own `itemList`.
Every created document carries an `asImported` snapshot; a pass that would
replace one compares live against snapshot first and skips-and-reports an
edited document, so a repair survives re-import. The importer calls the
materializer after class import/update and ships a standalone
`importTemplatePackages()` macro that builds packages for classes already in
the world.

`applyTemplate` is bundle-first: a bound bundle grants its LINKED documents
(then whatever printed entries the row still holds — the disjoint remainder)
(abilities as rank-N copies, stackables by quantity, spells; a money item a
Judge placed in the bundle IS the coin and the row's `gp`/`sp` is skipped),
with the Intellect shortfall taken on the bundle's own order and a missing
linked document reported, never silently dropped. No bundle — or one that
resolves to nothing — applies the row's printed entries directly, so a class
with no package still grants its template. The sheet's Templates tab shows the bound
package with its contents read-only (Build packages / open / unbind / drop a
bundle to rebind); core's own actor sheet also explodes a dragged bundle, so
the packages work even without chargen.

## Advanced mode — the builder

The class document carries the Judges Journal's builder workflow as INPUT
state (`system.builder`): a Hit Die value, Fighting and Thievery values with
their elections, **magic values as an open typed list** (each row keys a
`magicTypes` table entry — arcane, divine, ceremonial, gnostic, alchemy,
eldritch, fairie, or anything a world's tables define), a racial value spent
against the bound race document, trade-off elections and chosen custom
powers, plus a Judge's manual XP adjustment.

The engine ([builder-logic.mjs](../../scripts/classes/builder-logic.mjs),
pure; [builder.mjs](../../scripts/classes/builder.mjs) resolves documents)
turns that state into a PLAN:

- **XP schedule** — 2nd level costs the summed category values (a stacking
  race's discount applied); thresholds double through 8th with the budget's
  smoothing level rounded to its printed nearest; past 8th a flat increment
  keyed on the SAVES chassis, plus any racial increase the race document
  carries.
- **Maximum level** — read from the builder's racial value alone: -1 is no
  racial category and 0 to 4 is one. A racial class's is the budget's racial cap
  table row on its TOTAL build points (each row's total is the integer its
  label prints, JJ 299, read at import; a row whose label does not read answers
  no total) (a racial value of 0 adds none, -1 never
  enters the total); a class with no racial category takes
  `budget.humanMaxLevel`, read from JJ 297's class-list proficiency count (the
  count is a total less the maximum level, and the sentence after gives the
  typical count; that a typical class is a human one is this module's
  inference, DECISIONS 2026-11-11). No branch reads a race's name, species or
  document. A new builder stores -1. A cap
  the world lacks stays null: Derive writes no
  `maximumLevel` and no level rows, names `missingHumanMaxLevel` (or
  `missingRacialCap`), and the attack bands and traditions keep every row the
  imported grids hold.
- **XP thresholds** — `xpSchedule`: the 2nd level costs the base, each level
  through the imported level `budget.xpFlatAfter` (read from the JJ
  custom-class chapter beside the three increments, in the `xpRules` recipe)
  doubles, and each level past it adds the saves chassis's flat increment. A
  world without that level names `missingPostEight` and writes no level rows,
  since no threshold past the 2nd is known.
- **Hit-dice cells** — one die per level up to the last die level, then the
  printed flat accumulating at the chassis's per-level rate. Both the level and
  the rates are read from the JJ custom-class chapter into
  `budget.hpPastLastDie` (`afterLevel`, `crusaderMage`, `fighterThief`), each read
  on its own: without the rates the cells carry no flat and
  `missingHpPastLastDie` is named; without the last die level no level's dice
  count is known, so no cell is written and `missingLastDieLevel` is named.
- **Attack** — an imported attack-throw grid if one exists, else the chassis
  class the fighting row names (its printed table is already in the world),
  else the row's progression parameters based off the fighter chassis's
  first printed throw (flagged for verification).
- **Saves-as chassis** — largest category value; ties by the printed
  precedence. The racial value NEVER counts here, even when it stacks —
  the book is explicit.
- **Casting** — one tradition per magic value: the value row's own printed
  grid (the delayed variant when elected), else the type's 100% grid scaled
  by the fraction, halves up. A printed caster-level column that lags class
  level becomes a ladder the tradition names. A stacking race (elf → arcane)
  raises the effective value before the row is looked up.
- **Ladders** — mortal wounds from the HD row; the damage bonus borrowed
  from the fighter chassis's printed ladder when the fighting row grants
  one, keyed by the damage trade-off ticks (`damageBonusKey`: none → bare,
  one side kept → the election named on the builder or `elected` where it
  is blank, both eliminated → no ladder); each chosen thief skill's ladder
  copied from the progenitor thief.
- **Trade-off pricing** — only weapon narrowing costs experience: the
  `tradeoffPenalty` recipe (JJ 292) reads, from one sentence, the fighting value
  the penalty starts from and the experience added per power gained, and each
  weapon row's price is that figure times its own benefit. A weapon row is
  charged only when the build's fighting value reaches the imported one. With
  the penalty, that fighting value or the row's benefit unread, the row's
  `xpDelta` is null, the base cost carries no charge at any fighting value, and
  the power count takes nothing from a row whose benefit is unread.
- **Racial traits and requirements** — every power the race ladder grants
  up to the chosen rung, and the race's attribute floors.

The sheet's Builder tab shows the accounting (points, power picks, base XP)
and every issue the tables could not answer; **Derive** writes the plan as
one update after showing it. Derived fields are the SAME simple-mode fields
an import fills — nothing downstream reads builder state, and a field the
tables cannot answer is skipped, never zeroed.

Every number the engine consumes arrives per world as the
`acks.classBuilder` ruledata document (expected tables declared via lib
`expectTables`: budget, hd, fighting, thievery, magicTypes, tradeoffs) —
The importer extracts the raw JJ tables and assembles this shape
(its `builder-binding.mjs`), or a world hand-authors an OVERRIDE layer.
Extras ships none of it. The same import materializes race documents
(`def.race.dwarf`, `def.race.elf`) and stamps the JJ's Ready-for-Play
builds onto the twelve matching RR class documents, so every imported core
and demi-human class opens as a WORKING advanced-mode example whose derive
reproduces its own printed spread.

## Race documents

`acks-extras.race` ([race-data.mjs](../../scripts/classes/race-data.mjs))
holds a race as a document: the racial-value ladder (one rung per spendable
value — XP cost, level cap, the racial powers granted at that rung),
attribute minimums, always-on traits, and the same `factored` warning the
class carries. Rung power lists and traits accept ability drops on the race
sheet; nothing is offered from a catalogue.

A class binds a race by ref (`system.race`, cookbook id / uuid / key). The
builder spends the bound race's ladder; a simple-mode imported class may
bind one so its racial identity lives on the race document rather than
being restated per class.

A rung stores each power as a REF, and the sheet resolves it to a name for
display — so a rung may point at a definition the world has not imported yet
and light up when it arrives. Refs written by import come from the importer,
which resolves the name a race spread PRINTS ("Hardy") to the definition it
means (`def.power.hardyPeople`); a name it cannot place unambiguously stays
in the rung's note instead. Whatever a name means is that module's business,
recorded in its own DECISIONS.

## The registry

[scripts/classes/registry.mjs](../../scripts/classes/registry.mjs) publishes
class-derived rules tables into lib's layered registry at WORLD priority
whenever world class items change: `acks.classProgressions` (the four chassis
attack/save progressions) and `acks.class.<key>` per class with own bands or
ladders. `resolveLevelValue` completes lib's resolver: the `progression` kind
("as a fighter of half his level") reads the published chassis attack table —
the seam named in [abilities/ROADMAP](../abilities/ROADMAP.md).

Every publication is made from the class documents `readClasses` answers with:
`libraryDocsWhere` by type, from the shelves' indexes and one id load, never a
whole shelf, and never "the documents held" (after Foundry evicts a shelf only a
changed class is held, and a table built from it alone would be short). The
first publication is that read at `ready`, marked `CLASS_MARK_STARTED` and
`CLASS_MARK_PUBLISHED`. A class item's create, update or delete is read again
through `lib/republish.mjs` (docs/lib/MODEL.md, "A republished document is read
again from the index"): one read per burst, no later than `CLASS_REREAD_MAX_MS`
after the burst's first hook, and the published tables stand when a shelf could
not be read. A first publication from a read that missed a shelf, or that threw,
publishes what answered and is marked `publicationIncomplete()`: `materializeAll`
then writes and sweeps nothing, leaving every materialized table as it stands,
until a publication from a complete read clears the mark. `whenPublished()` resolves once the first publication has run or
failed, and at once where none is
pending. `materializeAll` (`location/table-docs.mjs`) awaits it before it reads
an entry: its stale-page sweep retires every page no entry names, and before
the first publication the `acks.class.*` docs are absent, not gone.

The same file is the one door to an actor's class: `classForActor` (sync)
answers the bound class document or `null`, and `findByRef` resolves a
reference by uuid, id or name. Neither ever answers an index row — the object
`fromUuidSync` returns for a compendium document the cache has evicted, which
carries a name and no `system`. Meeting one, they answer `null` and start the
pack's reload; `classForActorAsync` awaits that reload and is what a surface
that builds from the class in one pass (the character sheet's
`_prepareContext`, the level-up dialog) calls before it builds.

## Applying a class

`applyClass` ([scripts/classes/apply.mjs](../../scripts/classes/apply.mjs))
builds one batched update for the character's level — saves (released keys),
attack throw, title, XP-to-next, hit-dice formula, cleaves, the vancian slot
grid — and shows every change old → new before writing. Fields whose current
value differs from what the LAST apply wrote are marked hand-edited; the
written values are recorded at `flags["acks-extras"].classes.applied` so the
next apply can make that distinction again. Cells the book leaves blank are
skipped, never zeroed.

**The damage bonus, and who it applies to.** A class states its damage bonus as
a progression column, and the column's KEY says who it applies to:
`meleeDamageBonus` and `missileDamageBonus` are narrowed by the page, bare
`damageBonus` is unrestricted and writes both, and `electedDamageBonus` hands
the choice to each character. `damageBonusLadder` reads the key; the value at
the character's level is the highest rung at or below it, and it is written to
core's own `system.damage.mod.melee` / `.missile` — the only route by which a
class's bonus reaches a damage roll, since core pushes those onto the damage
parts. The loadout effect ADDS to them, so a base written here composes with
fighting-style specialization rather than fighting it.

**An elected column is asked, once.** The barbarian's column is printed like
the fighter's, and the paragraph beside it has the player choose melee or
missile at 1st level for good — so the importer keys that column `elected` and
the bare key is left meaning what it says. An elected column prompts once
(melee or missile) and the answer is recorded at
`flags["acks-extras"].classes.damageBonus` **against the class it was made
for** — one world's barbarians do not all specialize alike, and a re-apply must
not re-ask a permanent choice. Dismissing the prompt cancels the apply rather
than picking for the player. The prompt is its own small dialog rather than a
row in the confirm dialog, because chargen, the level-up wizard and the picker
all pass `confirm: false` — an election collected there would never be asked
at all.

**An import does not ask.** A cookbook import applies the class with
`unattended`: with no answer held, `readyToApply` returns `owed` instead of
prompting, the class binds with no damage bonus on either side, and the flag
carries no `damageBonus`, so the next apply by hand asks. Until then the
character sheet's Class tab shows the election as a Damage Bonus row with an
empty select; `electDamageBonus` takes the choice made there, writes the one
side's bonus at the character's level with its line in the `applied` ledger,
and records the answer. It refuses a class whose column is not elected, a
character bound to another class, and an election already made.

**A set level grants what it owes.** `{grantAwards: true}` — passed by the
picker and by a dropped class, the two paths that SET a level — also hands over
every award at or below it: Adventuring, each fixed award, and one pick per
choice award, granted after the level lands.
[grants.mjs](../../scripts/classes/grants.mjs) owns the granting for all three
consumers (`awardsThrough` reads the ladder for a level, `awardsAt` reads the
single rung a level-up climbs, `grantAbility` writes one item, deduped by ref)
— chargen builds its own 1st level and the level-up wizard has already granted
the rung it climbed, so neither passes the flag and neither has the whole
ladder handed over underneath it.

A rung the importer parked at level 0 because its level pattern missed is owed
at no level: `awardsThrough` reads rungs from 1 up, so neither a set level's
grant nor the picker's pick questions touch it, and a zero-level advance counts
only first-level rungs. It waits on the class's award list, with its "level
unresolved" note, for the Judge to give it a level.

**A character from the page holds its fixed awards.** `grantFixedAwards`
(`apply.mjs`) hands a character its class's Adventuring and every fixed rung
from level 1 up to its level, each up to the copies owed, with no choice rung,
no `awardsTaken` write, no dialog and no card. Only the importer's character
import calls it, through the sheet import's `fixedAwards`, and after the stat
line's own grants, so a power the line names is never doubled; a second run
grants nothing.

**A pick is the proficiency its rung asked for.** A definition on both the
class list and the general list is imported general, and the character sheet
files an ability by its `proficiencytype`. So a rung's pick is granted as the
type of the list the rung draws from (`rungProficiencyType`: the class's own
list grants class, the general list general, any other source the
definition's own). The wizard and an apply know each answer's rung; chargen's
picks arrive without theirs, and take the type every 1st-level rung offering
the ref agrees on (`offeredProficiencyType`), or the definition's where they
disagree. A copy the character already holds is not retyped.

**Experience follows the level.** An apply that changes the level moves the
experience into the new level's band (`xpForLevel`, `hitpoints.mjs`): up to the
new level's threshold where it stood below it, down to one short of the next
level's where it stood past that. A figure already inside the band stays. The
sheet importer binds the class first and writes the experience the sheet prints
after, so a printed figure wins.

**Answers travel by key, not by position.** `applyClass` takes `{answers}` —
award key → the ref chosen for it — so a surface that asked the questions
itself hands them over instead of having them asked again in a confirm dialog;
and `{answered}` for keys a caller closed without this call granting anything.
Every rung a surface closes is recorded at
`flags["acks-extras"].classes.awardsTaken`, by the level-up wizard and by
chargen as well as by the picker. That record is the whole reason a character
who levelled to 5th is not asked every choice they ever made a second time the
moment their class is re-applied.

## Class modifiers — editing the training

An imported class's training is read from the paragraph under its run-in label
(`training.runin` on the compiled entry). Where the page's reading order folds
that paragraph through the class's level table, the register bounds it with
`training.page` and `training.boxes`, and the compiler emits the box's text as
`trainingProse`: raw, with the hyphen merge dropped so a hyphenated name keeps
its hyphen, in a field of its own, not the `training` field the path grid's rows
arrive in. `bindClass` hands the field to the training reader first and falls
back to the body columns where it is absent, empty or reads to nothing.

`syncClassTraining` writes the class's combat training onto the character as an
Active Effect whose changes are three CSV strings (`weaponProf`,
`armourProficiency`, `styleProficient`); a class stated per path writes a second
such effect for the chosen option. An apply writes them IN PLACE
(`planTrainingSync`): the class already held writes nothing, a class change
rewrites the held copy under its own id, and nothing is removed before its
replacement lands — so no reader ever finds the character untrained mid-swap.
`training-logic.mjs` (Foundry-free) owns
the shape: `trainingChanges` builds the three changes for every writer — the
importer's class effect, `pathTrainingChanges`, the class sheet's editor —
`trainingOf` reads them back, `withTraining` rewrites them on an effect that
holds other changes too, and `normalizeTraining` turns CSV text or a cast
array into token lists (`ClassData.normalize` runs it on every path option).
`training.mjs` reads and rewrites the grants
inside them — `trainingEffects` finds them, an edit targets the one already
carrying the group's change — and answers where the rest of a character's
training came from:

- **`toggleTraining(actor, group, token, {create})`.** Weapons take ANY grant
  token — a weapon, `weapon:<key>`, a category, `melee:<size>`, `missile:all`,
  `all`: ON adds every unit the token covers, OFF removes them, and the grant
  is rewritten canonically through `equipment/training-view.mjs`. Styles
  toggle. Armour is a ladder: a rung sets the ceiling, the ceiling clears the
  grant. `shield` is the Weapon & Shield style by another name. With `create`,
  a character holding no training effect gets one, stamped
  `fromClass: "manual"` (`ensureTrainingEffect`), which the next class apply
  replaces like any effect it stamped. A token nothing recognises is kept as
  written through every edit.
- **`trainingProvenance(actor)`** — per group, one contribution per source:
  the class effects (`class`), any other effect carrying a training change
  (`effect`, by name), an ability item read through the abilities model or the
  bridge (`ability`, by name), the actor's own profile flag (`flag`). It
  explains; the lit state stays the profile's own answer.
- **`printedTraining` / `classTraining` / `editedSlots`** — what the class
  document prints (its own effect plus the chosen path options, read through
  the `fromClass` uuid), what the effects hold now, and the slots on which the
  two differ — the badge. Unknown, and silent, when the document is gone.
- **`resetTraining`** re-applies the training alone from the class document.
- **`setClassTraining(classItem, training)`** writes the CLASS document's own
  effect — rewritten in place when one carries a training change, created
  when none does, deleted when every group is blank — and answers what it
  did. Characters are untouched until the class is applied.
- **`grantedKeys`** is the class-granularity reading the system sheet's
  injected section (`class-modifiers.mjs`) still draws as chips, through
  `weaponTokenClasses`.

The module's own character sheet edits all of this on its Stats tab
([character-sheet/MODEL.md](../character-sheet/MODEL.md)); the system's sheet
keeps the injected **Class modifiers** section at the top of its Effects tab,
at class granularity. Applying a class REPLACES the effects wholesale, so a
re-apply discards every edit — which is what makes it the undo.

## Asking a rung

[picks.mjs](../../scripts/classes/picks.mjs) is the single owner of the
question every surface asks: of the abilities this rung offers, which does the
character take? An option the character already holds is **shown and
selectable**, grouped above the rest — picking it closes the rung and grants
nothing, because `grantAbility` declines to double what `ownsRef` recognises.
Beside the options sit two answers no ref can express: *already covered*
(`ANSWERED` — the rung is satisfied by something it never listed, so stop
asking) and *leave open* (the empty answer, the only one that closes nothing).
An open rung enters `awardsTaken` nowhere, so it comes back wherever the whole
ladder is asked — the picker, `awardsThrough` — and **not** at the next
level-up, which asks `awardsAt`, the rung of the level being climbed. The
wizard says so beside its picks, because the shared control cannot: the picker
renders the same one and would be naming itself.
`grantsFrom` and `closesRung` are two separate halves:
what a rung grants and what closes it are different questions. A rung is
asked FOR a level — `rungOptions(choice, classItem, actor, granted,
{level})`: the level-up wizard passes the one it climbs to, the picker the
one it binds, and without one the actor's own level stands, a character
still being generated counting as 1st — and a spell rung's offer is capped at
what the class casts there (*Casting*).

[panels.mjs](../../scripts/classes/panels.mjs) owns the boxes themselves — the
class box, the package box and the picks box — so the picker and the Scores
Generator render the same markup from the same code.

## The picker

The control beside the system's free-text class input, and the sheet's drop
target for a dragged class document, both live in
[assign.mjs](../../scripts/classes/assign.mjs); both open
[assign-app.mjs](../../scripts/classes/assign-app.mjs), which binds the actor
to a class document (`flags["acks-extras"].classes` + `details.class` for
system compat).

It is the Scores Generator's own layout with the column it has no use for
replaced: the attribute dice give way to the level being SET and the ladder
picks that come with it, then the class and its starting package, then the
opening choices and the Intellect bonus picks. Every question is asked in that
one window and handed to `applyClass` as `{answers}`, so nothing is asked
twice.

**The picker never wipes.** A starting package is offered here — the gap a
character bound from their sheet falls into otherwise — but it is opt-in,
defaults to none, and is applied through `applyTemplate`, the merging half of
chargen. `applyChargen`'s wipe belongs to generating a character, which is the
opposite act.

## Level cap

A class's cap is its own `system.maximumLevel`: an integer from 1, or null where
the class sets none. The importer reads it from the class's own page (RR ch. 2,
its "Maximum Level" line) and writes it only where
the page prints one; the class sheet's Maximum level field (Overview tab) types
or clears it. The schema holds no initial figure, so a class made by hand and
never given one has none. Every reader goes through
[level-cap.mjs](../../scripts/classes/level-cap.mjs): `levelCap` answers the
integer or null, `clampLevel` holds a level to it where there is one, and
`atLevelCap` is false where there is none. Nothing else in the module names a
cap, and nothing stands one in: the class apply, the sheet's hit dice roll, the
picker and the class tab clamp or refuse only at a cap the class carries, and
`nextXp` answers from the next printed row, or null where none prints.

A class with no cap is held to its rows by nothing but its rows: a level past
the last one prints is applied as asked, and the surfaces that need a row
(experience, titles, the throws) name what is missing as they do for any
level. The class sheet's field shows "not set" with a tooltip saying the class
sets no maximum, and the tooltip of a set field names the class's citation
(`source.cite`), or says it was set on the sheet.

A class document keeps the cap figure it stored; nothing rewrites it, so a
hand-made class that never typed a cap but stores a figure carries it until its
owner clears the field.

## Hit points

Three rules, all the book's, and each owned once in `hitpoints.mjs` because both
the picker (which rebuilds a whole total) and the level-up wizard (which adds one
level to it) need them.

**Constitution applies per die**, and a penalty cannot take any die below one
point. Applying the modifier to the total is different arithmetic wherever
Constitution is a penalty.

**The first hit die is read at a floor, and the floor is on the DIE.** The
minimum is raised first and Constitution lands after it. What the floor IS is
printed, so it is imported — `hitPoints.firstLevel.dieMinimum` — and passed in;
a world that has read no book gets 1, which is the arithmetic of no floor. It
reaches the first die only.

**Every level after rerolls the whole Hit Dice** and keeps at least one point
more than the level before. The cell for a level is `hdAt`, read from the
class's own level rows. Where the class's rows stop adding dice, the cell
prints a flat instead, which takes no Constitution; that level is derived, not
held: `lastDieLevel` is the last level whose row prints more dice than the rows
before it. An imported class carries the flat in its printed cell; a class
built through the builder has it computed from the imported per-level rate and
the imported last die level (see *Advanced mode*). A level whose row prints no
cell takes one die per level up to `lastDieLevel`, in the size that row prints. A class printing no cell at all
answers null: the wizard says the hit dice are not set and adds the one-point
minimum, the picker leaves hit points as they stand, and the sheet's roll falls
to the system's own.

**The old maximum is the stored one.** The prepared `system.hp.max` carries
whatever effects and modifiers add, and a climb or an apply that read it and
wrote the result back would compound them at every write. `storedMaxHp` reads
the document's source.

**The wizard rolls once per character and level.** The roll is kept on the
character (`flags["acks-extras"].classes.levelUpRoll`: level, mode, hit dice,
the faces as they fell, the Constitution modifier rolled under, formula and
totals) and answers every later open for the same target level, so cancelling
and reopening is not a second draw. A record that differs in level or hit
dice is replaced by a fresh roll, as is one whose mode is not `full` (kept
under the removed additive option). Constitution is applied to the kept faces at
every read (`hitpoints.mjs` `hitPointsFromFaces`: on each die, none below one,
RR ch. 1, Constitution), so a modifier that moved since — a temporary effect
included — changes the Constitution part and never the dice; a record without
its faces counts only for the modifier it was rolled under. The modifier read
is the prepared one, so an effect on Constitution at the moment of Apply is
written into the stored maximum with the rest. It is cleared when the wizard applies the level and by
`guardLevelWrite` whenever the held level moves. The class picker's rebuild
rolls afresh and keeps no level-up roll. A picker bind of the class the character
already holds, at the level it holds, rebuilds nothing and the hit points
stand (`apply.mjs` `rebindsHeldClass`); a bind at another level sets that level
and rolls it.

**The character sheet's hit dice roll rebuilds the total** (`levelup.mjs`
`rerollHitPoints`, the arithmetic `rollFullHitPoints`). A character holding a
class at 1st level or above is rebuilt level by level, as the picker rebuilds
it, and the climbs' record (`hpAt`) is replaced by the new figure. Any other
character rolls its own `system.hp.hd` once, Constitution on each die and, from
1st level, the floor on the first. One cell of dice is read in any spelling
Foundry rolls alike (`parseHd`: `2D6`, `d8`, a signed flat). Where nothing can
be read (a class with no hit dice set for the levels held, or a formula of two
dice terms) nothing is rolled or written, and `rerollRefusal` gives the reason
for the caller to show; the module never hands the roll to the system's own
`rollHP`, which applies no Constitution. Maximum and current are written
together, and the chat card lists each level's roll.

**Every roll the module makes is recorded per level**
(`flags["acks-extras"].classes.hpRolls`, built by `hitpoints.mjs`
`hpRollStep`). A step holds the level, its kind (`roll`, the level's whole
pool rolled, every level past the last die level included; `none`, a level
whose class prints no hit dice, which takes a fixed amount over the previous maximum),
the formula, the faces as they fell (null where the roll reported none), the
Constitution modifier applied, the printed flat, the 1st-level floor used
(present on a step rolled under it: the figure, or null where none was
imported, `importedDieMinimum`), the level's own figure, the maximum it left,
`prior` where that maximum is one over the previous rather than the roll, and
when. Its writers:

- a bind that rebuilds (`applyClass` with `rebuildVitals`: the picker, and
  chargen's 1st level) replaces the whole record with one step per level, in
  the same write as the maximum; leaving 0th level keeps one over the old
  maximum, and the last step then carries that figure with the old one as
  `prior` (`closeHpRolls`);
- the level-up wizard's Apply puts its level's step in place, dropping any
  step at or above it (`withHpRoll`); `levelUpHitPoints` builds the step from
  the figures behind the offered maximum, and a maximum held over the roll
  carries the stored one it was held over as `prior`;
- the sheet's hit dice roll (`rerollHitPoints`, the henchman hire's roll
  among its callers) replaces the record with its steps; a character with no
  class rolls its own formula once, and that one step is marked `whole`: it
  stands for every level up to its own;
- `guardLevelWrite` drops the steps above a lowered level, unless the write
  carries its own record.

A maximum typed by hand writes no step. The character sheet's Stats tab reads
the record against the stored maximum (`hitPointAudit`): the last step's
maximum is the stored one at the level held (`recorded`), or not (`differs`,
shown as the two figures side by side, since a hand edit, a level lowered by
hand and core's own roll all leave it), or the record ends at another level than the one held
(`level`), or there is none. Levels below the last step that carry none, and
above any `whole` step, are named. `hitPointAuditText` assembles the maximum's tooltip — each step's
formula, faces, Constitution part, flat and floor (the floor is left out where none
was recorded), its figure and the maximum, the citation RR ch. 1, Hit Points, and the
figure effects put in force — and the compact line shown under the field
(each level's faces and maximum, then the same notes). Nothing is derived to
fill a gap: a character built before the record reads "no roll recorded".

## Experience adjustment

A class's `keyAttributes` decide the percentage a character's experience is
adjusted by (RR ch. 1, Key Attributes; applied to the adventure's total, RR
ch. 6). `xp-bonus.mjs` owns it: the LOWER of the key attribute scores is read
against the imported `experience.keyAttributeXp` bands (`[{min, max, bonus}]`,
assembled by the importer's `experience-binding.mjs`). No table, no derived
adjustment; a score in no band earns 0.

The system has its own field, `system.details.xp.bonus`, typed in Actor Tweaks
and applied by core's `getExperience` on every gain. A non-zero value there
outranks the derived one — `xpBonusFor` reports it as `source: "tweaks"` — so a
Judge's hand-set figure is never doubled or overridden. The Class tab's XP label
carries the adjustment and where it came from; the formation's Deal XP applies
it (`formation/xp-shares.mjs`, recipe in docs/formation/TESTING.md, "Deal XP").

## Legacy — the reserve fund, funerals and a will

What a player keeps between characters (RR ch. 6, Experience).
`legacy-logic.mjs` does the arithmetic and `legacy.mjs` the writes and the
window; the Class tab's **Legacy** chip opens it, showing the player's fund
when it holds any.

- **The ledger is the player's.** It is a User flag (`legacy`: `entries`,
  `starts`). A character feeds the ledger of the player named on it by a seat
  that owns it (actor flag `legacyPlayer`; a GM names any non-GM user, an owner
  one of the character's own owners), else its first non-GM owner. The writes
  follow Foundry's ownership (`canLedger`: the seat owns the character and may
  update that User, which holds for the player themself and for a GM): the
  reserve fund, a strike and a start are the owning player's or a GM's. A heroic
  funeral stays the Judge's press (RR ch. 6, Heroic Funeral: whether a death
  qualifies is the Judge's), so a non-GM seat draws no Record funeral and
  `recordLegacy` refuses it with a notice.
- **An entry records its experience when made**, `floor(gp × rate)` from the
  imported `experience.reserveRate` / `funeralRate`, so a later re-import
  never rewrites history. With "pay from the purse" the coin leaves the
  character first (henchmen's `spendGold`, a sink), and nothing is recorded
  if it falls short.
- **Reserve entries sum to the fund and are never spent. A funeral entry is
  claimed once**, by the next character started. Starting a character raises
  its experience to the fund plus the open funerals, capped at the chosen
  prior character's experience (`startingXp`); a start that would not raise
  it is refused and claims nothing. The level-up wizard then climbs it.
- **A will lives on the character** (actor flag `will`: heir, estate in gp,
  note), written by the character's owner. Settling it is the Judge's press (RR
  ch. 6, Inheritance names the Judge's permission), so `settleWill` reads
  `isGM` and the window draws Settle estate on a GM seat only. The estate less
  `experience.bankFee` (rounded up to whole gp) is paid into the heir's vault
  (the location feature's `payIntoVault`, which makes the vault if the heir
  keeps none), and the will is marked settled so it pays once. A vault that
  cannot be made refuses the settlement whole. The deceased's own belongings
  are not moved.

## Level-up

[scripts/classes/levelup.mjs](../../scripts/classes/levelup.mjs) watches XP
cross the class document's next-level threshold and notifies — never applies.
The wizard rolls HP by the rules' procedure, and by no other (reroll the full
Hit Dice, Constitution per die and never on the printed flat bonus, minimum
one over the old maximum; see *Hit points*), lists the new level's fixed awards, opens
a rung control per choice award ([picks.mjs](../../scripts/classes/picks.mjs)),
then applies the class row for the new level, and only once that lands grants
the abilities, writes HP with the maximum on each side of the climb
(`classes.hpAt`) and the keys of the rungs it closed in the same write, and
posts a chat summary. A rung closes once its answer is on the sheet: a pick the
world cannot resolve, or a climb stopped before the HP write, leaves it open
for the picker to ask again. Each step is named, and a climb that throws stops
there with a notification saying which step and what stands
(`levelup.failed.<step>`). A fixed award is owed per rung: the Nth rung
printing a ref owes the Nth copy. One wizard per character is open at a time,
and one whose character's level moved while it was open applies nothing.

`guardLevelWrite` runs before every write to a bound character's experience or
level (DECISIONS 2026-10-15). A gain stops one short of the threshold two
levels up unless the write also sets the level or passes `uncappedXp()`; a
lowered level releases the rung keys above it, clears the ready notice and
restores the recorded maximum for the new level. Abilities stay on the sheet.
A level set by any write other than an apply, raised or lowered, carries the
class row for the new level (`followLevel`): the fields `applyClass` writes,
recorded in the applied ledger, except any the write sets to a value of its
own. Its experience moves into the new level's band as an apply's does, unless
the write sets a figure of its own. It rolls no hit points and grants nothing.

**Experience is tracked for player characters and henchmen.**
`earnsExperience` (`lib/actor-read.mjs`) answers it: a hireling by its kind (a
henchman's is tracked, a mercenary's or specialist's is not), and any other
character when a player owns it. The cap, the ready notice, the level-up
control and a Deal XP share belong to a tracked character. An NPC's experience
only follows its level. Ownership is read where Foundry states it, so a
character the Judge builds for a player counts as an NPC until a player owns
it.

## Leaving 0th level

A character whose level is written as 0 has no class to climb (RR ch. 6, 0th
Level Characters and Experience from Adventuring; JJ ch. 9, Advancement to 1st
Level). Core starts every character at 1st, so only a level written as 0
counts; the henchmen market's level-0 hires are the usual source.
`zero-level-logic.mjs` is the arithmetic, Foundry-free; `zero-level.mjs` reads
the actor and writes.

- **The threshold is imported** (`experience.zeroLevelXp`: `base`,
  `perProficiency`, `assumed`, assembled by `experience-binding.mjs`). It is
  the per-proficiency figure times how far the proficiencies held fall short
  of the base, or the assumed figure where the character holds none or the
  formula was not read. The guard writes it to `system.details.xp.next` beside
  every experience write, so both sheets show it. A 0th-level gain is not
  capped, having no class schedule to cap against.
- **The notice and the control.** A tracked character reaching the threshold
  gets the ready notice once (`notifiedLevel` 0). The level-up control shows
  to the Judge only, because the Judge chooses the class, and it opens the
  class picker at 1st. `openLevelUp` called for a player tells them so.
- **The advance is the picker's bind at 1st.** `applyClass` from 0th keeps the
  better hit points: the maximum is the larger of the one rebuilt for 1st and
  one more than the old, and current hit points rise by what the maximum
  gained. Attributes are not rerolled. Adventuring and the class's 1st-level
  awards are granted as for any set level, and the experience stays.
- **The proficiencies held are settled once the bind lands** (`settleAdvance`).
  One dialog row per proficiency held before the bind, each with a first
  answer from `settleProficiencies`. It is *replaced* where a power the class
  grants through 1st shares its ref or folded name; the held item is deleted
  unless it is itself that power. It is *lost* where it is a class proficiency
  the new class does not list. Every other one is *kept*. The Judge may change
  any answer, *erodes* included. The dialog opens with the general limit (the
  class's general picks through 1st, the Intellect bonus, and the imported
  `experience.implicitSlots`, RR ch. 3) and how many held general
  proficiencies stand past it. Dismissing it writes nothing; a chat card lists
  what was replaced, lost and marked.
- **Eroding is a mark**: `flags["acks-extras"].erodes = {since}` on the item,
  shown as a tag on its row on both sheets. Removing one a month is the
  Judge's; nothing deletes a marked proficiency.

## Chargen

Chargen happens on the system's own Scores Generator — the page that already
rolls the attributes, a 3d6 template die and starting gold.
[scripts/classes/stat-page.mjs](../../scripts/classes/stat-page.mjs) injects
the rest of it: a reset beside everything rollable, a class chosen once the
scores are known and before the template is rolled, the template die read
against that class under the printed at-or-below rule, whatever level-1 choice
the template does not itself answer, and the Intellect bonus general picks.
The count of those picks is the system's own Intellect modifier, never below
zero (`chargen.mjs` `intBonusPicks`): a character's prepared modifier where an
actor is in hand, else the system's modifier for the score being generated.
All of it rebuilds on every change, because all of it is downstream of the
scores — but only when the markup actually differs, so nothing flickers and
nothing loses focus. Picks are read at submit and applied at close: close is
the first moment core's own write of the scores is known to have landed, which
the Intellect count depends on, and the submitted page is re-read at that point
rather than trusted from an earlier pass.

**Nothing is cleared until the class can be applied.** `applyChargen` asks
`readyToApply` first (a stub class, an elected damage-bonus column with no
answer, asked then) and returns null on a refusal before its wipe; the answer
is passed to `applyClass` as `election`, so the question is asked once.

**The page is laid out in three columns**, in the order a character is built:
the attributes and the rule they are rolled under; the class and the template
die read against it (core's own die row is MOVED into that column, because a
die means nothing until a class is chosen); then what is left to choose, the
summary and the coin. The columns are built once and the moved row is
recognised by where it now lives.

A roll writes its result straight onto a readonly input, fires no event, and
does so only after awaiting the dice — an animation that can outlast any fixed
delay. The three roll actions are therefore wrapped on the application's own
options, which is where they hang and where they can be reached; awaiting the
original is what guarantees the value is on the page before it is read. The
page is also made resizable and given room, in `preRenderApplicationV2` —
the frame's resize handle is built once, from the option, before that hook's
successor runs.

**The campaign's attribute rule is enforced on the page** (`METHODS`, world
setting `chargenAttributeMethod`). `standard` is the printed method (RR ch. 1,
Attributes) held as an ALLOWANCE rather than an order, because the book lets the
player choose which attribute gets which dice. A spent formula's buttons are
struck through, and a row that claims a different formula gives its old one
back. The other three are the Judges Journal's options (JJ ch. 16) — one
formula for every attribute, no minimum. The formulas themselves are core's,
carried on its own buttons; nothing here decides how dice are thrown, only how
many times. The counts, floors and formulas in `METHODS` are printed values
held in source and are not yet imported (docs/classes/ROADMAP.md); the method
hints in `lang/` name the page and no figure.

**The page's other dice are read from core's buttons at render**
(`formulaOf`): the template die the automatic roll throws
(`state.templateFormula`) and the gold button's tooltip. A page whose button
carries no formula rolls nothing automatically and shows the plain label.

A score raised to its floor re-derives the modifier beside it by asking a
detached clone of the actor (`computeModifiers`), never by carrying a copy of
the book's table — no repo in this family ships a value read off a page.

Classes are listed as the books print them (registry `byBookOrder`): the book's
rank times a thousand plus the printed page, taken from `system.sortOrder` where
a class states its own place and derived from `source` where it does not.

**A class is offered unless the scores rule it out.** A score not yet rolled is
unknown rather than zero, so it disqualifies nothing; a class leaves the list
the moment the deciding die contradicts its requirement.

**One Judge unlock governs the page** (GM only, remembered on the Judge's own
user document): it offers every class and every template whatever the dice say,
and frees the rolled fields to be set by hand. The derived boxes stay locked —
the summary statistics are recomputed from the scores, and a score's modifier
box is a path under a field that submits.

[chargen.mjs](../../scripts/classes/chargen.mjs) applies what was chosen:
the class at level 1, then the template bundle — proficiencies as owned
abilities, equipment (a plain base, or a skin over one), coin, the spellbook's spells —
then Adventuring (free with every class, RR Ch. 3 §III.4) and the class's own
first-level awards (fixed grants counted against what the template carried, the
Nth 1st-level rung printing a ref owing the Nth copy, plus the chosen picks).

**A template's printed proficiencies ARE the character's level-1 picks.** RR
Ch. 2 hands a template over complete and ready for play, and the Intellect
bonus is chosen on top of what the template lists — so a level-1 offer drawing on the class inventory or
the general list is answered by the template and not asked again beside it. An
offer among named alternatives (a warlock's dark path, a witch's tradition) is
not something a template lists, and stays on offer.

**The template pays the starting coin**, in the denominations it prints — most
pay gold, and the rest pay silver. Each lands on the
character's own row of that name through the lib's `creditCoin`, which tops a
purse up and never makes a second; where the character keeps none, the row is
copied from the world's coin of that name (`coinTemplate`) so it keeps that
coin's valuation. A bundle's coin row lands the same way. The page's gold row
shows the figure that will be written and is cleared at submit, so the system
is never asked to pay it a second time.

**A build with no package** is the Judges Journal's option (JJ Ch. 16), reachable
only under the Judge unlock: no equipment and no spellbook, every level-1 choice
asked rather than answered, and the character's coin rolled on the gold row,
with the formula core's own button already carries. That row is the only
thing on the page whose die a package silences.

**Generating a character replaces the last attempt**, so a class rerolled is a
character rebuilt rather than one carrying two starting packages. Under the
Judge unlock a second control offers the additive behaviour instead.

**Intellect is netted against the template.** Most templates assume no bonus
(RR Ch. 2 §II.1), so the whole bonus is the player's to spend. The studious
spellcasters' templates assume one, recorded as `templatesAssumeIntBonus` on the class document
and filled by the importer, because it cannot be derived from the document
([DECISIONS.md](DECISIONS.md)). Below that band the two printed entries are
withheld and named in the chat summary; above it only the difference is
offered.

## Open picks

A printed package sometimes offers a choice rather than a thing — "and one spell
of character's choice". The importer records it as a template row whose `offer`
is set, carrying a ChoiceSpec for what may be picked and a stable key.

Materializing leaves such a row alone: it is not a document. Chargen mints it as
an item ON THE CHARACTER, named as a question and marked on the sheet; clicking
it opens the chooser, and the pick REPLACES the marker with the chosen document.
The offer's key is recorded on the actor when it is redeemed, so re-applying,
re-importing and re-running chargen never mint a second marker and never bring a
settled pick back.

Nothing here is ever written to the world library — that is the line between
this and minting a placeholder into the library (DECISIONS 2026-08-29).

## Casting

[scripts/classes/casting.mjs](../../scripts/classes/casting.mjs): the class
document is authoritative for CAPACITY (slot row or pool schedule at the
character's level); the actor stores only what is SPENT
(`flags["acks-extras"].classes.pools`), and `adjustPool` holds that count within
0..the slot's or pool's maximum, so the stored count is the figure shown. The system's character sheet gains a
per-tradition strip (`castingStripElement`) — slot pips to spend/refund, a +/− pair on a points
pool, a capacity line for a tradition whose `levelCap` names a ladder (the
gnostic invocation level; its tooltip names the ladder, the rung, the class and level it was read at,
and the class's recorded page), and a rest control that DELETES the pools key (update merges
objects, so writing an empty object resets nothing). The rest control is drawn
for a seat that owns the character, and a pip or the points pair answers that
seat alone. The module's own sheet
mounts the same strip with `{traditions: false}`, which leaves the rest
control and the power line: there the pips sit on the Magic tab, one row per
level under each list's heading, and write through the same `adjustPool`
([character-sheet MODEL](../character-sheet/MODEL.md), "The tabs", Magic). The
system's own `spells.1..6.max` grid stays the single-tradition compatibility
surface applyClass writes; the Magic tab reads it only for a character whose
class casts from no list.

A casting row carries two ladder keys on separate axes. `casterLevel` names
the ladder the cast engine reads for the caster level (blank: the class
level); `levelCap` names the ladder whose rung at the class level is the
highest level the tradition can reach, and only the strip reads it
([DECISIONS.md](DECISIONS.md), 2026-11-17). Both are edited on the class
sheet's Casting tab.

A tradition's `spellList` holds entry ids of the spells the class's own
printed repertoire lists — written by the importer from the repertoire pages
of the spell chapter ([DECISIONS.md](DECISIONS.md), 2026-09-25), empty for a
class the book gives a whole tradition — and the constructor's Casting tab
shows the count under the row. [grants.mjs](../../scripts/classes/grants.mjs)
`spellLanes` turns the rows into what the spell picker offers: per tradition,
the keys a spell's lists name it by; the cap — the highest spell level the
slot grid grants at the level asked, null with no level or no grid, 0 where
the grid grants nothing yet; and the narrowing, the documents the list
resolves to through the registry, null where none does. `admitsSpell` tests
one document against the lanes: an unlabelled spell under every lane; inside
the narrowing by document or by name, so a compendium namesake of a listed
spell still counts; at or under the cap by the level it holds under that
tradition (`spell-names.mjs` `levelUnder`). `choosableSpells(classItem,
{level})` walks the library and the loaded spell compendia through it, one
option per folded name.

## Languages

[scripts/classes/languages.mjs](../../scripts/classes/languages.mjs). RR §I.10:
a class and a race each print tongues a character simply knows, and the two
ADD; each may also allow free picks; an Intellect bonus buys that many more,
which may be left OPEN and filled during play; an Intellect penalty costs
literacy, never tongues.

**A known tongue is a `language` document on the actor** — the system's own item
type. That is what its Languages sheet section lists and the only thing the
Polyglot provider the system registers will look at. `languageGrant` is the
pure counter (testable without a world); `grantLanguages` writes the result.

**A named language is found before it is built.** `resolveLanguage` tries a ref
(`uuid:…` or an importer cookbook id), then the world's languages by name, then
the system's `acks.acks-languages` compendium — so a character ends up holding
the world's document, description and art included. A class's
`languages.granted` is a ref list whose sheet field is free text, so an entry
may be either. Only when nothing answers is a bare language minted.
`ensureLanguage` is idempotent by name: re-applying a class hands back what is
already there.

**A proficiency or power buys slots too, by the figure its own page prints.**
`languagesFromAbilities` sums `flags["acks-extras"].languageGrant` over the
actor's items, and an item with no such flag buys none. Rank needs no special
case because rank IS the count of same-named items, so summing per item
multiplies. The importer writes the flag: the Language proficiency (RR p. 115)
and the Bonus Languages power (JJ p. 313) each carry a register `values` spec
(`field: "languageGrant"`) whose locator reads the count from that ability's
own passage, so each ability grants what its own page says and no count ships
in source. `bindAbility` sets the flag on a new item; the ability update
(`cookbookUpdateAbilities`) fills it through `languageGrantPatch` only where the
document holds none, and never overwrites or unsets a figure a Judge set. A
Judge sets or clears it in the "Languages granted" field of the ability
sheet's Mechanics tab; blank unsets the flag and no 0 is stored, so an
ability whose page was not read, or whose figure did not locate, grants
nothing and shows the field blank. Re-importing refills a cleared field.
Never gated on the Intellect bonus.

**One carrier ability holds the OPEN slots**, because "may still choose two
more" is a thing the system cannot say. Its flag is
`flags["acks-extras"].languageSlots = {capacity, filled, source}`, where
`filled` is the ids of the languages chosen against it. `filledLanguages` reads
those back as documents and drops any that no longer exist, so deleting a
language off the sheet frees its slot with nothing to reconcile; `freeSlots` is
`capacity` minus that live count. Capacity never shrinks below what has been
spent. The picker and drop live in
[abilities/language-slots.mjs](../../scripts/abilities/language-slots.mjs);
clearing a slot deletes the document the slot bought.

Which languages exist is never shipped: they arrive through the importer from
the GM's own books, or a Judge writes their own. Telling Polyglot about those
imported ones is [lib/polyglot.mjs](../../scripts/lib/polyglot.mjs).

## Sheet category tabs

[scripts/classes/sheet-tabs.mjs](../../scripts/classes/sheet-tabs.mjs)
filters the character sheet's ability list by bucket — fighting (the
training flag), thief skills, general and class proficiencies, class
powers, and racial (whatever the bound class awards with a racial-trait
note) — and the spell list by tradition (`system.class`), so new tradition
tabs appear the day such spells exist. A skinned item's sheet carries a
badge naming what it is an instance of, with the embellishment parsed
apart from the base at grant time (`flags.skin.embellishment`).

## The system's character sheet: layout under the marker

`assign.mjs` adds `acks-extras-classes-charsheet` to a system character
sheet its viewer owns — the module's handle on a window whose classes are
the system's, put there for the class drop and the picker. Two layout rules
hang off it in `styles/classes.css`, because core's own sheet hides what it
cannot fit: the active tab is the scroller under a pinned header and tab
strip, so a short window scrolls instead of clipping its tab; and on the
Notes tab the rows and the displayed editors size to their text, where core
gives each row an even share of the tab and each editor a fixed floor with
the text scrolling inside it. An open editor keeps core's box. A viewer who
does not own the character is given no marker and sees core's layout.

## Save-reference repair

`repairSaveReferences` (lib/actor-compat.mjs) finds references to save keys
the released schema does not carry — stray dev-schema `saves.blast` data,
ability items whose `save` names a book key, Active Effect change keys — and
remaps them, dry-run by default. It is also the future migration seam for the
system's breath→blast rename.

## Paths — a class's groups of mutually exclusive options

`system.paths` is a list of GROUPS, each holding options of which a character
takes exactly one: a Barbarian's region, class 21's dark path, a dwarven caste,
and the eight starting templates. `paths.mjs` resolves them; the resolution is
pure and takes a class's `system` plus a selection map.

A group's `source` says where its options live. Empty means they are stated on
the group, in `options`, and an option may carry its own `training` — the same
three parts a class states, for a class whose training differs per option and
which therefore states none of its own. `"templates"` means the options ARE the
class's `system.templates` rows, POINTED AT: the rows, their bundles and the 3d6
table stay exactly where they are, so the selector needs no copy of them.
Folding them in is ROADMAP's.

A variant table a class's spread prints imports as a group of the first kind,
one option per row. The group's key and label are the table's printed heading,
which the compiler carries onto the entry as `training.labelHeader`
(`bindClass` reads it there); a table that prints no heading gives the group
the label "Variant" under the key `variant`.

A character's choices live on the class ledger flag (`paths`, keyed by group).
`applyClass` asks for any group with options, pre-selecting what the character
already chose, and writes the chosen options' training as one more actor effect
stamped `fromClass` — so it is replaced on re-apply and removed with the class,
exactly like the class's own training. An unanswered group grants nothing:
choosing for the player would hand them a training nobody selected.

Applying a TEMPLATE answers the group its annotation names, and only if that
group is unanswered — "Pit Fighter (<region>)" chooses that region, while a row
printing no variant chooses nothing and a choice already made is never
overwritten.
