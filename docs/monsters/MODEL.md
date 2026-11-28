# Data Model & Storage Map

This module is **storage-only**. It reuses the ACKS `monster` actor and the
system's own item documents wherever they already fit, and stores only the
genuinely-new stat-block data in flags. Consumer modules read these to add
behavior.

## Where each stat-block line lives

| Stat block line | Storage | Path |
|---|---|---|
| Name / image | core | `name`, `img` |
| Armor Class | core | `system.ac.value` / `.mod` (authored on the header; core's `computeAC()` hard-returns for non-character actors, so nothing carried on Inventory derives or changes it; a Defend action's thrown, missile and Blast terms read an equipped shield item there, lib MODEL "A Defend reads the shield at the roll") |
| Hit points (rolled) | core | `system.hp.hd` (formula — rewritten from the Hit Dice rating on submit whenever the rating's count, die or bonus changes, via `lib/actor-read.mjs` `hdFormula`; the rating's dice button submits and calls core `rollHP`), `.value`, `.max`, `.bhr` |
| Saving throws (values) | core | `system.saves.{paralysis,death,blast,implements,spell}.value` |
| Morale | core | `system.details.morale` |
| XP | core | `system.details.xp` |
| Alignment | core | `system.details.alignment` (Lawful/Neutral/Chaotic) |
| Treasure type / table | core | `system.details.treasure.type` / `.table` (RollTable link) |
| Number appearing (primary) | core (mirrored) | `system.details.appearing.d` / `.w` |
| Retainer / henchman | core | `system.retainer.{enabled,loyalty,wage,managerid,category,quantity}` |
| **Type(s) / sub-type** | extras | `flags.acks-extras.extras.types` (Set) / `.subtype` |
| **Size / mass** | extras | `.size`, `.mass.{stone,lbs}` |
| **Body form** | extras | `.bodyForm` |
| **Hit Dice rating** | extras | `.hd.{count,bonus,asterisks,dieType}` |
| **Saves-as class/level** | extras | `.saveAs.{class,level}` |
| **Attributes** | extras | `.scores.{str,int,wis,dex,con,cha}` (optional; an entered score feeds the module's throws, see the default-score paragraph below) |
| **Speeds (multi-row)** | extras | `.speeds[]` = `{type,combat,run,hover}` |
| **Vision / senses** | extras | `.vision` (Set), `.lightlessRange`, `.otherSenses[]` |
| **Normal / max load** | extras | `.load.{normal,capacity}` |
| **Noncombatant** | extras | `.noncombatant` |
| **Secondary characteristics** | extras | `.secondary.*` (expeditionSpeed, supplyCost, trainingMonths, intelligence, trainingModifier, battleRating, lifespan, oviparous, reproduction, untrainedValue, trainedValue[]) |
| **Encounter (rich)** | extras | `.encounter.{lairChance, dungeon, wilderness}`; each context `{wandering, lair}`, each side `{noun, number, unit}` |
| **Immunities / resistances / susceptibilities** | extras | `.defenses.{immunities,resistances,susceptibilities}` = `{damage:Set, effects:Set, conditions:Set, mundane, extraordinary, silverFlaw, note}`; a susceptibility also carries `factor` (the multiple of damage it takes) and `save` (its saving-throw modifier), blank until read from the creature's entry or typed on the sheet's Defenses tab, where a blank one's tooltip is the creature's page reference. `silverFlaw` is RR ch.6's common flaw — silver counts as magic against this defence — and rides immunities and resistances only, never a susceptibility. The import reads all of it (`docs/importer/MODEL.md`, "Defenses"); `lib/defenses.mjs` applies it (`docs/lib/MODEL.md`, "Damage against defenses"). |
| **Spellcasting** | extras + items | `.spellcasting.{class,level,note}`, read off the prose at import; the repertoire is `system.spells` slots plus embedded `spell` items — copies of the imported documents the prose names, or a draw to the slots (`docs/magic/MODEL.md`, Repertoires) — `usage`-flagged where the page prints a frequency beside the name |
| **HD / save ranges** | extras | `.hd.countMax`, `.saveAs.levelMax` (e.g. hydra "5 to 12") |
| **Related stat lines** | extras | `.variants[]` = `{label, uuid}` |
| **Entry prose** | extras | `.description.{appearance,combat,ecology,encounterText,lore,notes}` |
| **Attacks** | items | `weapon` items (`system.damage`, `counter`) + flags below; a stack above one prints `×N` beside its name, from lib `countView` as on the Inventory tab |
| **Proficiencies / special abilities** | items | `ability` items (`rollTarget`, `proficiencytype`) + flags below |
| **Spoils / harvestable parts** | items | `item` items (`weight6` = N/6 stone, `cost` = gp) + flags below |
| **Active effects** | core | actor `ActiveEffect`s |

## Encounter lines

`scripts/lib/encounter-line.mjs` reads a printed line for both importers. A
side's `number` is a formula core's `Roll` takes; `unit` names what it counts
when that is not bodies, and is blank otherwise. A line of one side is wandering
only.

Core's `details.appearing.{d,w}` holds `appearingFormula` of the matching line:
the first side stating a count, blank when that count is in units. So a count of
units never reaches a roll: the follower card shows no die for it, the Statblock
reads it with its unit and offers no roll, and `sizeFromEcology` gives nothing.
The Ecology tab edits all three fields, and its submit keeps core's field in step
(`appearingChanges`).

A stack's own Roll does not walk a unit to the bodies it holds; the recipe engine
does ("The organisation roll", below).

## The encounter recipe

`extras.encounter.recipe` is a list of parts saying what a group of this
creature is made of. The importer writes it, at the same two places
`extras.encounter` travels: the imported creature, and the variant option of a
family template. `scripts/importer/ecology-recipe.mjs` reads the creature's
Combat and Ecology paragraphs and its parsed encounter lines; shipped locators
find each structure, and every figure and every creature word is the page's.
The evaluator that rolls a recipe into a tree of units is "The organisation
roll", below; the Judge's editor for it is "The recipe editor", below.

A part carries `key`, `origin`, `label` (the word as printed), `role`,
`source`, `count`, `chance` (percent; null for always), `when`, `branch`,
`moraleWhileAlive`, `cite` (the page) and `basis`.

- `origin` is `register` on a part the importer wrote and blank once a hand has
  changed it; what a repair does with each is
  `docs/importer/MODEL.md`, "A monster's recipe parts ride the same per-row
  mechanism".
- `role` is one of `RECIPE_ROLES` (`config.mjs`, each with a label): the seven
  the reader writes (`body`, `unit`, `leader`, `dependant`, `guard`,
  `captive`, `caster`) and the three it never writes, which a Judge adds:
  `young`, `mount` and `beast`. A `mount`
  or `beast` part names its creature by `source.uuid`, the link to that
  creature's own imported entry, whose figures and recipe are read there and
  never copied in. The roll treats both as a part that is no body: one stack
  each, never counted in a share of bodies and never ridden.
- `fixedHp` is a hit-point figure every body of the part's stack takes in place of a roll: a whole number from 1 that a Judge types, never written by the import, blank (null) where the bodies roll. It wins over the figure a prototype's own page prints, for a labelled stack and an entry's alike, and typing or clearing it moves the part's `origin` like any other figure.
- `source` is the creature the part is made of: `templateCell` names a Role
  cell of the family template (`variant|role`, never a copy of its figures),
  `name` a creature as printed, and `uuid` and `stat` are for a Judge's own
  part. The variant is the key the family files the creature under; an entry in
  no family takes the key `mintLeaderTemplate` files its own leaders under.
  A Roll mints a part from its cell only where the template holds that cell
  (`planOrganisationRoll`'s `hasCell`); a part naming a cell no printed role
  sentence built stands as a labelled stack under its label, since the Role
  axis would otherwise fall back to Standard and mint it as the rank and file.
- `count` is `dice` or `literal`. A share of another part is `ratioOf` with
  `percent` and `round`: `ratioOf` is a part's key, or `unit`, a share of the
  units the sentence names counted in whole units (the gangs of a warband, the
  warbands of a lair or village), rounded as printed. `perUnit` names the unit
  a count is rolled once for. `forEvery` is a count printed for every so many of
  something: with `ratioOf` (a part's key, or `bodies`, every body of the unit
  whatever kind each took) and one of `dice` or `literal`, the figure is thrown
  once for each block of `forEvery` of what `ratioOf` counts. It is no share, so
  it carries no `percent`, and `round` (blank where the page prints none) rounds
  the number of blocks.
- `when.units` are the unit words the part applies to, as the stat block's
  lines print them; `state` and `place` are set only where a line fixes them, or
  where a guard sentence names one place. The roll reads `place` of a size part
  alone; on any other part it is the editor's Found in and the description.
- Parts of one `branch.group` are alternatives. `band` names a die's share
  where a page prints one, and no reader invents it.
- `basis` is `page` for everything the reader writes. `table` is for a part
  that cites a printed table, which is the evaluator's to choose over the page
  and never a correction of it.

| Part | Role | Reads |
|---|---|---|
| `archers`, `warriors` | `body` | each share (`ratioOf: unit`) of the gangs or warbands the sentence names, in whole units, with its printed rounding |
| `leader-<role>` | `leader` | the rank that leads or rules each unit and how many (words between the count and the rank are allowed); the chieftain's part carries `moraleWhileAlive`, the printed bonus while that rank lives |
| `dependant-<word>` | `dependant` | one part per dependant word the page uses (`drudge`, `whelp`, `egg`, `child`, `female`, `noncombatant`, singular in the key): each share of the warriors, archers or males (a percent, `ratioOf` the printed word), or a die or figure for every so many of the creature's own kind (`forEvery`); the rounding stays blank where the page prints none |
| `guard-<creature word>` | `guard` | a guard's chance, dice and creature (guarded by it, or kept in a kennel), the key made from the creature word as printed (a numbered suffix where the same word is named again); beasts joined by "or" share one `branch.group`; `when.place` is the one place the sentence names, blank for none or two (the roll ignores it, so the part rolls in both) |
| `chieftain-guard` | `guard` | the chieftain's escort worded "defended by", pointing at the Role cell the page says it is equivalent to |
| `escort-<noun>` | `guard` | one part per item of an "accompanied by" list: its die or count word, the rank's Role cell or the creature as printed, and `perUnit` for "for every <unit>"; units are the paragraph's "encountered in" unit, else the rank's leader part's, and none means no part |
| `captives` | `captive` | chance and dice per unit |
| `caster-shaman`, `caster-witchDoctor` | `caster` | each caster's chance, pointing at the Role cell that holds its level die |
| `size-<place>-<state>` | `body` or `unit` | what each side of the encounter lines counts: bodies, or the unit it counts and how many |

A sentence no locator reads adds no part, and a failed read is no recipe: the
import goes on. A creature whose prose yields no part has no recipe, and the
size parts join only a recipe the prose started. A morale sentence with no
leader part to carry it adds nothing. Any creature whose pages state the same
structures gets the same read, so the recipe is not limited to one family.

The unit words a sentence may name are the fixed four of the beastman pages and,
once those have started a recipe, every other word the creature's own encounter
lines name as a side's noun or unit: the evaluator treats each such word as a
unit, so a part a sentence scopes to it applies to it. A creature whose
sentences name only such words has no recipe.

A whole repair merges the recipe it reads by origin: the parts the import
wrote are rewritten or dropped as the page now reads, and a part a hand changed
or a Judge added stays. A refill that rewrites only the stat leaves does not
touch it. `readEcologyRecipeWithSentences` returns the parts beside a
`sentences` map (part key to the `{field, paragraph, sentence}` of each
sentence that stated it) for a surface that marks the prose read and unread;
`readEcologyRecipe` is its parts alone. The extras schema
declares the field, so a sheet submit keeps the parts it does not render.
`tools/importer/check-ecology-recipe.mjs` reads the local Monstrous Manual
through the importer's path and reports the parts read per breed.

## The recipe editor

`scripts/monsters/recipe-editor.mjs` is the Judge's window over the stored
recipe `extras.encounter.recipe`. It edits one recipe at a time, one field per
write, against the recipe read again at the write, and nothing waits on a Save:
a change lands as it is made. Its tabs are the encounter states (wandering, in
lair, either); the Units table lists the size rows the recipe holds and the
Parts table the parts, the part in edit opening under its row. A **Found in**
control filters the Parts table and changes nothing stored.

**Which document each door writes.** Three doors open it, and each writes the
one document it opens from, never a second (`recipe-editor-view.mjs`
`doorOf`; the window's header names the document):

| Door | Where it is | Writes |
|---|---|---|
| Organisation… | the monster's Ecology tab, in the Encounter section | the actor's own recipe |
| Recipe… on a variant option | the family template's edit mode (**Edit structure**), on each option of the variant axis (`recipe-doors.mjs`) | that option's recipe |
| Recipe… on the chart | the org chart's tool row, beside Roll at random | the option the host's Roll record names |

The variant axis is the template axis `rollOrganisation` reads through
`variantOptionOf` (`organisation-run.mjs`), named by its key. A roll reads the
variant option's recipe and never the actor's, so the Ecology door edits a
recipe no roll of a family reads; the chart's Recipe… is the door that edits
what a roll reads. Groups already rolled keep the recipe they were rolled with.
The window is read-only for a seat Foundry's ownership does not let update the
document, and every write path tests that again; the doors add no gate of
their own.

**What a Judge can do.** A part changed by a hand wears the edge the origin mark
draws: `origin` blank, the tooltip naming what the import read (the merge that
keeps it is `docs/importer/MODEL.md`, "A monster's recipe parts ride the same
per-row mechanism"). **Reset this part to the import** puts one part back to the
import's stored copy of it. **Reset all to the import** writes the copy back
whole at once, asks nothing and has no undo: a part a Judge added is gone with
the rest, and with no copy (nothing imported) it does nothing. The reading pane
shows the paragraph from the world's own import with each sentence marked read
into a part or read by none, and a sentence pressed starts a part.

The Role select offers the shipped roles and Mount and Beast. A Mount or Beast
part names its creature by a link to that creature's own entry (**Link**, then
**Change…**): its figures and its own recipe are read there and never copied in.
A word the import read for it is written into the part only on Link. A part with
no link is the labelled stack, and a Roll for a Mount or Beast part with none
writes that stack named by the part's Label and lists an `unlinked` finding on
the Judges' card ("The organisation roll"). A part with no source at all is the
labelled stack too, whatever its role.

`fixedHp` is edited as "Hit points fixed", a whole number or blank, validated
where it is typed. A blank-label part shows its role in the list.

The Count box takes a figure, a die, or blank. On a share it also takes a
percentage and keeps what the share is of. On a count for every so many (`forEvery`)
a typed die or figure is the one thrown per block, and what it counts and the block
size stay; a percentage is refused. The row reads such a count as the die for every
block ("3d5 for every 6 of the bodies"). The block size, what is counted, the
rounding and the unit a count is rolled per are shown and never edited here.

## Item flag metadata (`flags["acks-extras"]`)

Set via the "ACKS Monster" group injected into monster-owned item sheets
(`scripts/monsters/item-annotations.mjs`): the last group of one tab, inside
the sheet's scrolling body, so it shows on no other tab. A weapon or item opens
on the extras item sheet, which takes it in the Details panel (the body's end
when the sheet shows no tabs); an ability opens on the abilities sheet, which
takes it in the Description tab, where an ability's properties that are not
rolls live. The system's own item sheet, picked by hand, takes it in its
`details` part.

- **weapon**: `naturalWeapon` (enum) is the one flag. Its damage type and extraordinary
  mark are core's own fields, `system.damage.base.types` and
  `system.damage.base.extraordinary`, which core's attack roll reads; the group's
  Damage Type select and Extraordinary checkbox edit those through `item.update`
  and write no flag. The select shows the weapon's own first type and names no
  fallback, so it shows what it writes; a pick replaces the whole set and a blank
  pick clears it. The monster sheet's attack rows read the same fields through
  `lib/damage-type.mjs` `damageTypeOf`, which answers core's types alone: a weapon
  with none shows a blank type.
- **ability**: `abilityCategory` (enum), `usage` (lib's `SPELL_LIKE_FREQ`, re-exported as `USAGE`), `xpAsterisks` (optional)
- **item (spoil)**: `component` (bool), `researchEffects` (string[])

## Empty vs. 0

Every numeric extras field is nullable with `initial: null`. A blank input is
stored as `null` (unspecified) and is **never** coerced to `0` — so "morale 0"
and "lair 0%" (real values) are distinct from "not filled in". Number `<input>`s
submit `null` when empty via FormDataExtended.

## Consumer API

```js
const api = game.modules.get("acks-extras").api.monsters; // also globalThis.acksExtras.monsters
api.getExtras(actor);      // → MonsterExtras (typed view of the flag)
api.MonsterExtras;         // the DataModel class
api.config;                // all enum tables (MONSTER_TYPES, SIZES, …)
api.FLAG_EXTRAS;           // "extras"
api.openRecipeEditor(subject, {axisKey, optionKey}); // the recipe editor onto a monster, a template's variant option or a chart host ("The recipe editor"); resolves to the window, or null with a notice
```

Read raw: `actor.getFlag("acks-extras", "extras")`.

## Enums

All enumerations live in `scripts/monsters/config.mjs` (pure data, English
labels: MM ch. 1 Monster Overview, Monster Creation and Monster Rules). A row
carries its label and no printed figure; the tables the sheet reads figures
from are imported.

## The sheet

`FullMonsterSheet` (`scripts/monsters/monster-sheet.mjs`) subclasses the
system's monster sheet and is drawn on the lib's frame — the band in the
header, the rails, the fold, the pins, the read-only seat and the rail menus
are docs/lib/MODEL.md, "The sheet frame". The system's own header and tab
parts are replaced by the frame's `band` and one `body` part that includes
the frame's partials and this feature's tab templates; the system's Spells
and Effects templates are included as partials of that body, so their
actions keep working while they sit inside the frame's panels. What the
monster's band and rails show is this feature's, decided on plain data in
`statblock.mjs` from a snapshot the sheet reads off the actor, and pinned
by `tools/test-monster-sheet.mjs`.

**The band** carries the body form's glyph (`BODY_FORM_ICONS`; the paw where
no form shows; a click goes to Classification, and the glyph's tooltip names the
form, or the field's provenance where none shows), the Hit Dice rating before
the name (`hdRating`, falling back to core's roll formula), the name field,
an in-service chip naming the employer while `system.retainer` names one (a
click goes to Service; a dot on it says a calamity's loyalty throw is owed),
and the XP award as a plain reading in the bar's place.

**The rails.** Left: the reaction roll, then the five saves with their
targets (a click rolls through the system's `rollSave`, resolving `blast` and
`implements` onto the `breath` and `wand` keys the system stores). Right:
the heart (the current total inside, filled to the fraction, red at zero; a
Judge opens the hit-point tool, a player goes to Classification), the shield
with the armour class, the map with the speed row in force (a menu picks
another; `#ui.moveRow`), the fist with the attack throw (a click rolls it),
the eye with the lightless range (a menu lists every sense, read only), and
the group cell: ×N of this creature's tokens on the current scene, a click
selects them all and pans to the first; in service it is the handshake and
opens the employer instead.

**The art row** shows the portrait, the types · size · form · alignment as
an overline, the appearance prose (enriched; the pen on the tools rail turns
it into the editor, and it is edited HERE alone — the Description tab holds
the other channels, since two editors on one field would submit the name
twice) and the tags: alignment, size, lair chance, treasure type,
intelligence, saves-as. The tools rail: edit the appearance, change the
portrait, alignment and XP award (a prompt), ownership, the Source dialog
(only on an imported creature), Make Encounter (a Judge's alone; it opens a new
group holding this creature, `docs/lib/GROUPS.md`) and the system's Actor Tweaks.

**Statblock** is the first tab and the dashboard: three columns of
rule-headed groups. Saves, reactions (morale, loyalty in service, reaction,
initiative, surprise both ways) and encounter (the number appearing by side,
the lair chance, the treasure — drawn from the linked table) roll; attacks
roll the weapon item with its throw, damage and counter beside it; hit points
roll from the rating and the dice row posts; an ability with a throw rolls it
and one without posts its card. The third column reads: speeds, senses, the
load bar (`loadReading`: the normal-load tick, amber past it, red past the
maximum), the defence pills (immune · resist · susceptible) and, for a
caster, the slot pills with a chip to the Spells tab. Row ids are stable
strings (`statblock.mjs` header) because the pins are stored by id; the
folded card's bar shows the starred rows.

**Classification** is the pen for what the frame reads: the types as pills,
the identity fields, the rating (count and range, bonus, asterisks, die, the
roll formula core keeps in `system.hp.hd`), saves-as, the five save targets
with their roll glyphs, the normal and maximum load, the attributes, and the
**Figures** rule holding the core fields the system's own header shows:
hit points, armour class, attack throw, morale, initiative, surprise, XP
award, alignment, movement base and details. The senses and the speed rows
have their + chip and bin on the rule. Loyalty and the wage live on Service
alone, which holds core's retainer fields and the manager picker, and under
them, while the actor serves, the henchmen feature's Service panel
([henchmen MODEL](../henchmen/MODEL.md) §4d) with its actions bound to this
sheet's `service*` and `toggleCompensated` handlers. The number appearing
stays on Ecology, mirrored into core's `appearing.d/.w` on submit.

**On the Follower Card.** A monster hired opens on the lib's card, and its
compact card on an employer's sheet reads the saves-as line in the saves row:
this feature answers the lib's `FOLLOWER_CARD_HOOK` (`module.mjs`) with
`ctx.savesAs` from the extras' `saveAs`, the class label and the level or
its range ([lib FOLLOWER-CARD](../lib/FOLLOWER-CARD.md), "What a feature
adds"). A creature with no saves-as class leaves the row to the stored
targets.

**Unlinked tokens.** The fold is a user flag keyed by the document id and
the pins are the actor's sheet flag, so every unlinked token of one actor
shares one fold state and one set of pins.

### A figure the import left unread

An adventure creature whose picture read left a figure unread
(docs/importer/MODEL.md, "The Judges Journal's scenarios") holds core's value
for it, and the actor's `flags["acks-extras"].extras.derived.unread`
(`MonsterExtras`, `[{path, held, cite}]`) names it with the value core gave it
and the page reference. In `_prepareContext` the sheet calls `blankedFigures`
(`monsters/unread-figures.mjs`) with that list and a reader of the actor's
paths, which answers each figure whose actor still holds `held`, with its
`cite`, then `blankUnreadRows` over `statblockColumns`' columns. A blanked row
draws no figure (`value` and, on the hit dice row, `line`, empty), takes the
`cite` alone as its tooltip (`valueTip`) and is marked `blank`. The rows are
the five saves, morale, the attack rows, the hit points row and the hit dice
row; the attacks group's note goes with an unread attack throw and the hit
points group's with unread hit dice. Once a Judge changes a figure it no
longer equals `held` and draws as any figure. Armour class, movement and
experience are listed too and no row draws them blank; the rails, the band and
Classification still show core's value. A creature with no list is untouched.

## Animal tab

Shown only on an `acks-extras.animal`, whose DEFAULT sheet this is. It carries
the two facts the mounted and vehicle rules ask of a beast and that no other
surface renders — `system.animal.training` and `system.animal.mountable` —
bound by `name` so the sheet's own submission writes them. An import that
supplied them is marked with the `.acksm-cat-tag` badge.

**The tab is gated in `_prepareTabs`** (`#animalData`), and the body renders
a panel only for a tab the strip holds, so a plain monster gets neither the
nav entry nor the section — whose `system.animal.*` inputs would otherwise
submit that path against a schema with no such subtree.

What the beast CARRIES is deliberately absent here — it is edited on
Classification and drawn on Inventory. The data-side ruling behind that one
store is `docs/vehicles/DECISIONS.md`.

## Family templates: the Role axis

A family template (`importFamily`) has a Variant axis of complete members and,
where a member's prose prints them, a **Role** axis: champion, sub-chieftain,
chieftain, shaman, witch doctor, drudge, whelp. `scripts/importer/leader-roles.mjs`
reads the sentences (shipped locators; every figure is the page's) into one
cell per variant×role, keyed `variant|role`; a role is on the axis only where
some variant has its cell.

**The family's picture.** The template's picture is the art its overview
entry reads, or none: a variant's portrait is that option's, never the
template's. An overview whose picture has a shape the kind's pick criteria
refuse widens them in its register row (`assists.artSelect`); the pick is by
size, never by an image's name, which differs from one read of a page to the
next. Each variant option keeps its own portrait. A repair in place writes the
family's picture, or the type's default where the family prints none, over
whatever the library's copy holds; a template held outside the library gives
way only where it holds a variant's portrait. A picture whose read failed
leaves the held one as it is. An art file already uploaded under the entry's
id is reused, not read again. The picture shows in the compendium list; the
template's sheet draws none.

**The family's plate.** The overview's register row may name a second page
(`assists.platePage`); `compileMonster` writes it as the entry's `plate` field,
an art instruction with the kind's pick criteria and no `box`. `importFamily`
uploads the page's placed image under `<member id>.plate` (the strip's file is
the member's own id) and the template's `flags["acks-extras"].plate` holds its
path. `img` is untouched. A read that finds no image leaves the key out and a
held plate stays; only a repair in place writes it onto an existing template.
Two readers use it: the organisation chart's plate (`chartContext`,
`lib/org-chart-ui.mjs`) and Generate, which gives the root group it makes the
plate as its `img` (`generateHost`). A template held in a pack is read through
the Actor compendium index, which lib adds the flag to at `init`. Why a page
and no box: DECISIONS, 2026-11-25.

**What a leader cell writes.** From its sentence: AC, the fixed hit points,
the Hit Dice rating (as `hp.hd` and as the extras `hd` the band shows), and the
damage bonus as a **total** on `system.damage.mod`, melee and missile alike (a
sentence with no damage clause totals 0, so the member's own modifier does not
leak onto a leader whose page drops it). From the member's own block, moved by
the procedure that relates them: the attack throw, the member's printed throw
moved by what the Judge's imported attack-throw ladder adds between the
member's row and the leader's (a hit-point bonus rounds the dice up a row; 1-1
and fractions are the rows below 1); the save class at the member's save
level moved by the levels the two ratings differ by (whole dice, less one for
a hit-point penalty, none below 1 HD), as the system's save rows and the
extras `saveAs`. XP is the role's own figure from the member's XP cell, read
whole at import ("N (role)" in either order); a role the cell does not list
writes none and keeps the member's.

**The attack-throw ladder** is the Monster HD column of RR ch. 6, Attack
Throws by Level and HD, imported with the rulebook's tables into the registry
document `monsters`, table `attackThrowByHd`, one row per ladder row
(`half`, `oneLess`, `hd1` …; a rating past the last row takes it, as the page
prints it open-ended). The Judge edits it in the Ruledata Browser like any
imported table, and the override wins. With no ladder in the world a leader
cell writes no throw, so the member's own stands, and a grid template row with
no printed throw keeps the actor's default; nothing is guessed. The same
ladder gives a grid row its throw where the row prints none.

**The size frontage** is the Frontage (5'-squares) line of the Monster Size
table (MM Overview p. 11), imported into registry document `monsters`, table
`sizeFrontage`: one row, `squares`, with a cell per size category (`small` …
`colossal`, the keys of `config.mjs` `SIZES`) holding the page's own text.
`scripts/monsters/sizes.mjs` `sizeSquares(key)` reads a cell as `{w, h}`
squares: the first printed pair, else a lone figure or fraction, each side held
to one square at the least (a body never occupies less than a token square).
What one of its squares is worth in feet, the unit the row's label names, is
stated in source and not imported: `SQUARE_FEET` of `lib/distance-units.mjs`
(MM p. 11), which `sizes.mjs` re-exports. `sizeSquareFeet()` answers the `feet`
of the world's `sizeSquare` table, row `squares`, where it holds a positive
figure, read through `lib/tables.mjs` `getDoc` so a Judge's override layer wins,
and `SQUARE_FEET` otherwise, never null. No recipe produces the table and
`expectTables` does not declare it, so a world holds one only from an import
made while the square was imported, which the rules-table import carries
forward with every table its layer already holds (`tables-binding.mjs`
`importTables`). The Ruledata Browser lists a table a world layer holds and
no other, so it lists `sizeSquare` there, and an override of that row is the
Judge's control over the square. Two readers take the frontage: the battlemap's `footprintFeet`, which
multiplies it by the square (`docs/battlemap/MODEL.md`, "Token sizing"), and
the importer, which sets a monster's prototype token to the squares. The Judge
edits the frontage in the Ruledata Browser like any imported table, and the
override wins. A world with no table, an unread row, or a cell holding no
figure answers null for that category, so the battlemap leaves the token as it
is and a monster is imported with Foundry's default token. The weight, length
and feet lines of the same table are not read.

**The body forms** are the Monster Body Form table (MM Monster Creation p.
389), imported into the same `monsters` document as table `bodyForms`: one row
per form, `{label, example}`, the key minted from the printed name by the
importer's `gridRows` `keyByLabel` (so the table names no form in source) and
the sample monsters beside it as the row's `example`. The columns past the
samples are not read. `scripts/monsters/body-forms.mjs` reads them:
`bodyFormRows()` in table order, `bodyFormOrigin()` (imported with its page,
the Judge's override, or missing) and `bodyFormView(stored, loc)`, which gives
the Classification tab's Body Form select its options (`name — sample
monsters`) and its tooltip, and the band its form's name. `bodyForm` in the
extras schema is a plain string, so any stored key survives validation. A
stored key the table does not hold gets an option of its own showing the raw
key, so a submit from another field cannot erase it; the band names no form for
it and wears the paw. With nothing imported the select is blank and `disabled`,
its tooltip is the page reference alone, and the stored key is untouched: a
disabled field is left out of the form data, and `_prepareSubmitData` merges
the submit over the stored flag. The Judge edits the list in the Ruledata
Browser, where an override replaces the table whole. The band's glyph map
(`statblock.mjs` `BODY_FORM_ICONS`) is keyed by `printKey` of the form's key,
the hash of its folded letters, so it names no form either.

**The load rule and the default score** are two more `monsters` tables, read
by `scripts/monsters/load-rule.mjs`. `loadRule` is the Normal Load entry (MM
p. 13): `maxMultiple`, the creature's maximum load as a multiple of its normal
load, and `speedShare`, the share of its speed it keeps above the normal load.
`defaultScore` (`score`) is the figure MM p. 349 starts every attribute at.
`loadRule()` and `defaultScore()` answer null for a figure that was not
imported or is no figure (a multiple at or below one, a share outside zero to
one, a score that is not a whole number above zero), and a Judge's override
layer wins. `loadStanding` places a load against the normal load and a ceiling,
which is the creature's own Max Load, else `maxMultiple` times its normal load;
the Inventory tab's `computeEncumbrance` and the Statblock bar's `loadReading`
both take it. With no ceiling a load past normal is Encumbered and never
Overloaded, the bar scales to the larger of the two loads, and the Statblock
note names no maximum. The Encumbered speed readout shows `speedShare` and shows
nothing where none is imported. A blank attribute stays blank on the Classification
tab and shows `defaultScore()` as its placeholder, or none. A blank is the
default specimen and gives no modifier. An entered score gives the acks
system's modifier for it (`lib/actor-read.mjs` `abilityMod`, `enteredScore`),
and the module's throws take it for a monster: the swim breath, the squeeze
push, a door bash, a night's Endurance, an ability's score term, the Wisdom
part of a throw against magic (`lib/saves.mjs` `saveSpec`), and a jump's
Dexterity, in place of the creature's assumed score. A monster's armour class,
the henchman allowance and the follower card's attack figure read none, and the
system's own monster rolls add none. The rules MM ch. 3 gives a monster's
scores apart from a character's are not applied (ROADMAP), except Strength on
a monster's attacks (below).

**The Strength modifier of a natural attack.** One more `monsters` table,
`strengthAttack` (MM p. 349, Attributes for Monsters), read by
`scripts/monsters/strength-attack.mjs`: rows are attribute scores, columns are
bands of an attack's average damage, each cell the attack-throw and damage
modifier. `strengthBands()` parses the stored header row (`header: true`, cells
`col1`...) into ordered `{key, min, max}` bands, an open edge null, and answers
null when the table is absent or a header cell reads as no band.
`strengthBandFor(average)` is the one place an average finds its band: an
average between two printed bands falls in the lower, and one below the first
band or past the last is in none. `strengthAttackBonus(score, average)` answers
`{value, band, cite}` from the score's row in that band's column, and null where
the table is absent, the score has no row, the average is no finite number or in
no band, or the cell is blank or not a number. A Judge's override wins, and
carries no page, so its `cite` is null.

`scripts/monsters/strength-contributor.mjs` puts the figure on the attacks a
monster makes, as a contributor to lib's attack seam
(`lib/patches/attack-throw.mjs`, registered at `init` and answering to no
setting). It acts for an attacker that is a `monster` with a Strength entered
(`enteredScore`); a blank Strength, a character and every other actor type get
no row. The kinds follow the system's character model: the throw takes a row
for a `melee` attack, the damage roll for a `melee` or `thrown` one, a missile
attack neither, and a spell carrier's attack is never asked. The weapon's
`flags["acks-extras"].naturalWeapon` mark picks the figure. A weapon marked
`weapon` is a wielded arm and takes `abilityMod(actor, "str")`, the system's
modifier for the score. Any other mark, or none, is a natural attack, since the
system's own monster pack and older imports carry no mark: it takes
`strengthAttackBonus(score, average)`, the average read from the weapon's base
damage formula (`system.damage.base.formula`) by lib `formulaAverage`, whatever
grip the damage dialog opens on. Where the formula has no average (a "By weapon"
text) or the table answers null, no row is added and nothing is reported. The
row is the system's own `{label, value}`, added whenever the value is a finite
number, a zero included. Its label, `ACKS-MONSTERS.strength.natural` or
`.wielded`, names the score, the natural attack's average damage and the page
the table was read from, or the shipped reference where a Judge's override gives
none; the system's dialog and card have no tooltip slot, so the label is the
provenance. A monster sheet's own attack figures do not show the row, because
the seam asks its contributors only while an attack is in flight.

**Natural weapons and extraordinary damage.** Two more `monsters` tables, from
the Damage entry of the Monster Overview (MM p. 12), read by
`scripts/monsters/natural-weapons.mjs`. `naturalWeaponDamage` is one row per
damage type the page files natural weapons under (keyed by `DAMAGE_TYPES`),
each holding the list of weapon words (`weapons`); `naturalWeaponDamageMap()`
folds it to weapon word against type, and a weapon key of
`lib/vocab.mjs` `NATURAL_WEAPONS` takes the type of the word that equals it.
`NATURAL_WEAPONS` itself carries keys and labels only, so a weapon the page does
not list (and a key the module adds beside the printed ones) has no type.
`extraordinaryRule` holds the rule's three edges: `animalHd` and `otherHd`
(`{count, bonus}`, the hit dice a monster must exceed) and `animalSize` (the
size category an animal must reach); `extraordinaryEdges()` answers each as
read or null. Which types each rule covers is the importer's procedure
(`stats-map.mjs` `extraordinaryNatural`). The Judge edits both tables in the
Ruledata Browser like any imported table, and the override wins. Without them
an imported natural attack carries the damage type its stat block's icon
names, or none, and writes no extraordinary mark where the monster's type
needs an edge, which the sheet reads as unticked; an incarnation, an enchanted
creature and a humanoid are decided without any edge.

**Provenance.** Each derived throw and save row stores its parts on the
generated actor (`extras.derived`: the figure written, the member's figure
and rating it moved from, the rating it moved to, the ladder rows between, the
ladder's citation, or `missing` where the ladder was not imported). The
Statblock's attack and save figures carry a tooltip naming them
(`derivationTips`), shown only while the actor still holds the figure written,
so a throw a Judge has since typed is not explained by parts it no longer
comes from.

**Derived leaders (the AXIOMS procedure).** Where the Judge has imported the
AXIOMS Compendium (book `axc`), the family pass also builds champion,
sub-chieftain and chieftain cells for every variant from the member's own
block (`derivedLeaderRoles`, `scripts/monsters/leader-derive.mjs`). Two
tables carry the procedure's content, both in registry document `monsters`:
`leaderLadder`, the column of Hit Dice ratings the procedure climbs (AXIOMS
44), and `leaderSteps`, how many rungs each role climbs, the Hit Dice the
member needs before its hit-point bonus carries, the factor a chieftain's
carried bonus is multiplied by (`bonusFactorChieftain`, read as a word), and
each role's armour and damage additions. The leader's rating is the member's
rung moved up by its role's step (a member whose rating is on no rung, or a
role that would climb past the last rung, gets no derived cell), the member's
hit-point bonus carried where the member qualifies: whole for a champion and a
sub-chieftain, for which the page prints no factor, and multiplied by the
imported factor for a chieftain (`BONUS_FACTOR_ROLES`). The leader record
keeps `carried` (`"carried"` or `"multiplied"`) and `bonusFactor`, which the
tooltip names. AC and the damage total add
the role's figures to the member's.
Throw and saves move by the attack-throw ladder and the save rule above, from
the member's figures to the derived rating. A derived leader's hit points are
not printed, so the cell carries `rollHp` and Generate rolls them from the
derived dice. A procedure missing any of its figures builds no derived cell:
half a procedure would write numbers no page prints. The rung printed as a
bare `N+` is read as `N+1`, as `hdOf` reads it (importer DECISIONS,
2026-11-04). The procedure does not reach
casters, drudges or whelps; those roles stay printed-only.

**Leader figures axis.** Where a variant has a printed leader and the
procedure also applies, the two are options of an axis `leaderSource`
("Leader figures"), placed before Role: **As printed** is the default and
**AXIOMS procedure** is the alternative, and the cells are keyed
`variant|role|source`. A variant whose page prints no leaders has only the
derived cells, keyed `variant|role`, so the procedure is the only source there:
with that variant pinned the builder leaves the axis off (an axis with at most
one option available is no choice, `axisOffersChoice` in
[../lib/API.md](../lib/API.md)), and the leader's tooltips name the procedure.
The Statblock's hit-point note names the
source: the printed page for a printed leader; for a derived one, the
member's rating, armour and damage, the role's additions, the rungs climbed,
whether the bonus carried whole or multiplied and by what factor, and the
AXIOMS citation. It names the
parts only while the actor still holds the derived armour and damage; once a
Judge has changed either, it says the figures were edited and keeps only the
citation. The rail's armour class cell names the leader's armour class alone
(`derivationTips` `acTip`): as printed with its page, or the member's figure
and the rank's addition with the AXIOMS citation, again only while the actor
holds it; a printed leader's cell records the armour class its sentence
prints (`extras.derived.leader.ac`) so the check has something to compare.

**Leaders outside a family.** A stat-block entry that is no family's member
gets a template of its own beside the creature when its prose prints a
leader, caster or dependant, or when the procedure is imported and the
creature's type is beastman (`entryLeaderTemplate`, minted by
`mintLeaderTemplate` in the importer). Its Variant axis holds the creature
alone, as its default, so the builder leaves that axis off; its Role axis and
cells, and the Leader figures axis where both sources apply, are built exactly
as a family member's. It is named for the creature with a "(leaders)" suffix
from the importer's lang, and answers for the cookbook id
`<entry id>.leaders` (`leaderTemplateId`), which no entry carries, with the
creature's id under `leadersOf`: the creature keeps its own id to itself, and
a family import never adopts the template as a family's. An entry whose page
names no leader, and a type the procedure does not build for, mint nothing.
The import, a Rebuild and a repair of the creature each write the template
held under that id over in place, or mint it where none is held.

**Casters** copy the cell of the rank they are "equivalent to" and add
`extras.spellcasting {class, levelDie}`. Generate rolls the level die
(`rollDice`, logged as `casterLevel`), and the magic listener takes that class
document's slots at that level and draws the repertoire. With no such class in
the world, the caster has no slots and the class word stays on the sheet.

**Dependants.** A line printing their figures gives a noncombatant cell (speed,
AC, hit points, morale, damage total 0, `extras.noncombatant`), which drops the
member's weapons (`dropItemTypes`), so it generates with no attack. "Drudges fight
as KIND" gives the named member's combat block whole (AC, hit points, rating,
throw, saves, damage total, morale, XP).

**Choosing.** The axis's `default` is Standard: an unpinned role generates the
rank and file and a leader appears only when picked. A role with no cell for
the chosen variant is unavailable — listed with its marking words on the
builder, never rolled, and a pin of it is kept as the Judge's call (`optionAvailable`,
[../lib/API.md](../lib/API.md)).

`roleAxis` writes that default on every write: it lists Standard first and
gives the axis Standard as its default when it has none, and a default already
set stays. A repair of a family template keeps a default a Judge set
(`keepHeldRoleDefault`) where the rebuilt axis still lists it. A body's mint
(`mintPrototype`) pins Standard where the axis has no default, and passes
`noRoll` for the Role axis (`chooseAxes`, [../lib/API.md](../lib/API.md)), so a
template with neither a default nor an available Standard option gives a body no
role, never a leader's.

**Members.** An overview member (named as the family is) whose every stat
field reads another member's page and box is the family's description, not a
variant: its prose becomes the template's own description
(`overviewIsLore`). In the MM this drops the generic Beastman (a bugbear's
block) and the generic Lycanthrope (a werebear's).

**The "by weapon" modifier** of every monster stat line moves at bind time out
of the weapon item's formula into `system.damage.mod`, where core adds it to
every melee and missile damage roll; the item keeps "By weapon". A weapon the
binder mints beside that modifier with a die of its own (a converted equivalent
or a natural attack) takes the modifier back on its own `system.bonus.damage`,
so core's addition nets to the die; a weapon that still says "By weapon" keeps a
bonus of 0 (`takeBackWeaponModifier`). Every binder
that writes a monster does it: `bindMonster`, the legacy stat line
(`bindLegacyMonster`), the person block (`bindNpc`), and a grid template's row
and form cells (`templateOption`, `weaponsFromRoutine`). A die with its own
modifier ("1d6+1") is a natural attack's and keeps it. A refill clears a
modifier the re-read no longer finds (`REFILL_STAT_PATHS`). The Statblock's
attack tag shows the die, the modifier and the weapon's own damage bonus
together (what core adds to the roll) and its tooltip names each part. A
leader generated from the leader table gives the marker a die of its own
("The organisation axes", step 1).

**Repair.** A family is built only by its importer; a repair in place
(`withRewrite`) runs that build and writes it over the held template whole,
carrying over the variants another book merged into it. A held variant that is
the family's own overview, which the build reads as its description, is never
carried back. The template a family merges into, rewrites or puts back is the
library's: a copy dragged out of the library (`isWorldCopy`) is never found by
the lookup (`importedActorsOfType`) and never written, so it keeps the shape it
was copied with.

**The organisation tables**, in registry document `monsters` (MM pp. 54-55, 57;
`scripts/monsters/organisation.mjs` `importedOrganisation`): `beastmanVillage`,
the village makeup, a row per kind of inhabitant with a cell of printed text per
breed; `beastmanLeaders`, the leader grades, a row per rank with a cell per
breed holding the armour class, the armour words, the Hit Dice, the hit points,
the damage die and the modifier a weapon adds (`{ac, armour, hd, hp, die,
dmg}`, `dmg` null where none is printed); `beastmanSpecialTroops` and
`beastmanTraits`, a row per troop role or trait with, per breed, the band of
the die roll that picks it, `{min, max}` of whole numbers (a single printed
value is both). The leader table is a distinct, tougher and better-armed grade
than the breed pages' own leaders and does not replace them. No row or breed is
named in the recipe: row keys are the slug of the printed label (`keyByLabel`),
the label kept as the row's `label`, and column keys are the slugs of the
printed header words (`headerColumns`), which are the family template's Variant
option keys (the family's overview variant has no column). A breed the page
prints a dash for, or no cell, is **null** on its row, never an absent key or a
zero. The reader returns each table's rows in print order and its page for
`citeOf`; a table not imported reads no rows and no page, and a Judge's
override of a table, which wins, reads its own rows and no page. A cell that
does not read whole is null. The Judge edits any table in the Ruledata Browser.
The importer's mechanic is in `docs/importer/MODEL.md`.

**The paragraph tables**, in the same document (MM pp. 47, 54-57): the figures
the section's prose prints, read from the Judge's own copy so the standing
figures, the gated, ranged and activated parts and the organisation generator
read them and never a constant. Each is a row per paragraph, `{label, ...figures}`
(`importedOrganisation()` returns `{key, label, figures}`), and a figure the
paragraph does not print is an absent key, never a zero; a row whose paragraph
the page lacks holds its label alone. Rows sit under keys the page's tables
already mint, so no troop, trait or item name is in source:

- `beastmanTroopRules` (MM p. 55): a row per row of `beastmanSpecialTroops`, under
  its key. Fields: `attack`, `vulnerableAttack`, `initiative`, `avoidSurprise`,
  `opponentSurprise` (bonuses read with their sign), `acReduction`,
  `targetCondition` and `targetBand` (the words the vulnerable-target figures
  wait on, as printed), `waivesCharge` and `waivesRun` (a movement's word where
  the paragraph waives its Armor Class loss; its presence is what is read),
  `armourBump`, `damageDiceTimes`, `overrunPenaltyCut`, `opponentSave`,
  `xpAbilities` (the special-ability count counted for XP), `proficiency` (the
  words printed beside "as the proficiency", for a consumer to fold against a
  proficiency name), `carry` (`{equipmentKey: percent}`, the keys
  `beastmanEquipment`'s), and, on the mounted role, `mounts` and `alongside`
  (`{breedKey: creature text as printed}`; a breed that rides no creature is
  absent from `mounts`).
- `beastmanEquipment` (MM pp. 55-57): a row per optional equipment paragraph,
  keyed by `slugLabel` of its run-in heading. Who may carry: `ranks` (role
  keys), `troops` (`beastmanSpecialTroops` keys), `kinds` (unit kinds);
  `carry`, a list of `{pct, perHitDie?, scope?}` (`scope` one of gang, warband,
  village, lair, where the paragraph says "each"). Figures: `riderDice`,
  `wearerLevel`, `sizes` (`{breedKey: size}`), `blast` (a list of `{lb, dice,
  radius}`), `throw`, `fuseDice`, `fumble`, `saveKind`, `saveMod`,
  `saveFraction`, `radius`, `damage`, `immunityTurns`, `condition`, `penalty`,
  `healDice`, `successHealDice`, `swigs`, `ac`, `reductionPerDie`,
  `delayTurns`, `bonus`; radii are feet and a turn count whole turns. A
  paragraph `hookedWeapon` reads its maneuver figures from carries `figuresFrom:
  "hookedWeapon"` and only who and how often; the figures are read there.
- `beastmanTraitRules` (MM p. 57): a row per row of `beastmanTraits`, under its
  key. Fields: `damage` (a bonus), `naturalDice` (`{breedKey: [printed die
  text per attack]}`, the natural attacks a marked cell mints), `attack`, `morale`, `armourBump`, `outnumber` (`[allies,
  opponents]`), `round`, `strategy`, `proficiency`, `proficiencyRanks`,
  `treasurePct`, `beastDice`, `saveKind`, `condition`, `immunityTurns`,
  `durationTurns`, `durationMinutes`, `subjectKinds` (the words naming who the
  save is asked of, read as printed and folded onto kind keys at generation),
  `whileEngaged` (present where the paragraph holds the subject to being
  engaged by the bearer), `outnumberedMorale` (the morale figure of
  a clause that prints no ratio), `targetCondition` (the word an attack bonus
  waits on) and `waivesRun`.
- `beastmanOrganisation` (MM pp. 47, 54, 55): one block per page, `split`
  (`archerShare`, `archerRound`, `warriorShare`, `warriorRound`, `specialShare`,
  `specialRound`: percentages and "up" or "down"; `moraleWhileChieftain`),
  `speech` (`commonWarrior`, `commonLeaderPerHd`: percentages) and `elite` (the
  sidebar: `wageExtra`, `wageEvery`, `wageMin` in gp, `battleAttack`, and
  `battleCite`, the Revised Rulebook page the sidebar points at, read as a
  citation `"RR p.N"` and not a figure). The reader returns them as one flat
  `{figures, cite}`, whether an override stores blocks or a flat map.

A condition or a save is read as the printed word (`condition`, `saveKind`,
lowercased) for the consumer to map to its own key. The reader drops a figure
that is not a plain number, text, list or map, and an override of any table wins
and reads no page. The importer's mechanic is `rowsFrom` in
`docs/importer/MODEL.md`.

## The Kit axis

A beastman template (a family, or an entry's leader template) gains a **Kit**
axis where the Judge's tables hold its kinds' troop rows
(`kitPresets`, `scripts/importer/kit-presets.mjs`). It is built after the Role
axis and chosen last; its default, **Stat block**, is the member as printed,
so nothing changes until a kit is picked.

**The tables**, all in registry document `monsters`
(`scripts/monsters/kits.mjs` `importedKits`): `beastmanTroops`, RR ch. 9
Beastman Troops, one row per troop type per kind with its armour class, move,
Hit Dice, damage cell and morale, and the kit's own words read off the label's
brackets; `beastmenByType`, AXIOMS 2 Beastmen by Type, each kind's natural
armour class; `damageDieConversion`, the same issue's conversion of a weapon's
die and a damage modifier to another die, its header row read as a row so
each column's modifier is the page's. Mounted troop rows (a rider's and its
mount's figures in pairs) are not read. The AXIOMS move, encumbrance and
damage columns are not read either: the Monstrous Manual prints each kind's.

**What a troop row writes.** A row stands for a variant only where the variant
is the row's kind (its option key) and its Hit Dice rating is the row's, so a
row read under the wrong heading dresses nobody. For the rank and file
(`variant|standard|kit`, or `variant|kit` on a template with no Role axis) the
cell writes stat cells only, never an item: the row's armour class, its damage
as the total on `system.damage.mod`, its move as `system.movement.base`, and
its morale. The kit rides on `extras.kit`: the troop type, the kit's words,
the row's figures and its citation. The Full Monster Sheet's speed rows are
the stat block's and are not rewritten.

**A kit no page prints a figure for** is worked out at generation, by the
monsters feature's listener on the template engine's resolved hook
(`applyGeneratedKit`, which calls the pure `kitArmourClass`); core's
`computeAC`, which returns early for a monster, is not wrapped. Two cases, both
cells carrying `extras.kit.compute`:

- **A leader in a troop's kit** (champion, sub-chieftain, chieftain, and the
  casters equivalent to them): it takes the row's move and morale, its armour
  class is the row's plus the leader's armour class over its warrior's (the
  leader cell's figure less the member's), and its damage modifier is the
  row's plus the leader's modifier over its warrior's (`memberDamage` on the
  leader's cell, the member's own modifier), written to both the melee and
  the missile modifier. A printed leader and a procedure-derived one alike
  keep their advantage.
- **Unarmoured**: the kind's natural armour class, plus that same difference
  for a leader. It changes the armour class alone. The natural figure is read
  from the world's table at generation (the cell names the kind), so a Judge's
  override counts without a rebuild, and a kind the table no longer holds
  keeps the stat block's armour class.

The figure written goes to `ac.value` and its parts to `extras.derived.kit`
(the base figure and where it came from, the leader's and the warrior's armour
class, the citation). A part missing (the member's armour class, a natural
armour class not imported) leaves the armour class the cells wrote.

The leader's damage modifier is a signed integer, so "over" is a subtraction,
and a sum that comes to none is a worked-out 0. Its parts go to
`extras.derived.kit.damage` (value, base, step, the leader's and the
warrior's). A part that is not a number (the row's, the leader's, or a warrior
the cell recorded none for) leaves the modifier null on both sides and records
`{missing: true}`: core's field is nullable and its attack path adds a null as
no modifier. A modifier a page does not print reads 0, so an unprinted figure
is an input and not a missing one. On
generation the kit's words are added to both prose channels, the biography
and the Full Monster Sheet's notes, with the row's citation.

**Availability.** Kit options carry no patch of their own, so a kit is offered
only where a cell matches the chosen variant and role (`optionAvailable`): a
kind that fields no bowmen is not offered them, and a dependant takes no kit.

**Tooltips.** The rail's armour class names the troop row for a printed kit,
or the parts and the row's or the natural table's citation for one worked out
(`derivationTips`, where a kit's armour class outranks the leader's own); the
morale row names the troop row; an attack's damage tag adds the troop row
where the modifier is the row's, and the die the conversion table makes of the
attack's die and the figure core adds to it (the creature's modifier and the
weapon's own damage bonus) where the table is imported and prints a cell for
the pair. A worked-out leader's damage tag names the modifier,
the row's figure, the leader's modifier over its warrior's, and the page; with
the modifier left blank the tag is the die alone and its tooltip the row's page. Each is shown only
while the actor still holds the figure, and a derived leader's tooltip stays
whole while its armour class and its damage modifier are the ones the kit
worked out from it.

**Merging.** A variant another book adds to a held template brings its kit
cells, and the held template gains the Kit axis where it had none
(`unionKitAxis`); a repair in place carries a kept variant's kit cells and the
axis with them, in the canonical order ("The organisation axes").

## The organisation axes

A beastman template (a family, or an entry's leader template) whose variants
are columns of the imported organisation tables gains three axes and a third
source of leaders (`scripts/importer/organisation-axes.mjs`, built after the
Kit axis from `importedOrganisation()`, "The organisation tables"). **The
canonical order** is Variant, Leader figures, Role, troop, Kit, trait, gear
(`orderAxes`); a build, a merge and a repair each restore it, and each unions
the axes a kept variant's cells are keyed by (`unionOrganisationAxes`: a
repair takes the rebuilt table's options, a merge widens them). A held template
with none of them gains them on the repair, since the build is whole.

- **Special troop** (`troop`): one option per row of `beastmanSpecialTroops`,
  its key the row's and its label the imported one, after a default, **No
  special troop**. It takes its bands from the registry by variant
  (`bandsFrom`, [../lib/API.md](../lib/API.md)) and names no die of its own, so
  a roll throws the one the variant's bands imply. An unpinned generation takes
  the default; a pin of Roll on the table (`ROLL_PIN`, one more entry in the
  builder's select on a banded axis that names a default) rolls it. A troop
  the variant has no band for is listed disabled. It reaches the rank and file
  and the leaders (a champion shares its gang's role); a caster, a dependant
  and a noncombatant take none of its figures.
- **Tribal trait** (`trait`): the same over `beastmanTraits`, default **No
  trait**, placed after the Kit axis. Every option carries a marker flag, since
  a trait with `variant|trait` cells would otherwise stand only where a cell
  matches.
- **Optional equipment** (`gear`): a multi axis keyed by the rows of
  `beastmanEquipment`, after the trait, with no bands. Who may carry a piece is
  the organisation roll's carry roll ("The organisation roll"); a Judge's pin is the Judge's call.
  The template sheet marks a tick the table's `ranks` or `troops` do not give the
  chosen role or troop (`gearCarryOf`, registered with lib as `registerTemplateCarry`),
  names nothing where the row prints neither or nothing is imported, and a ticked
  piece is given at generation whatever the role.
- **Leader table** (`table`, the third option of Leader figures, labelled with
  the page): never the default, the breed page stays it. Its cells,
  `variant|role|table`, exist for each breed and rank `beastmanLeaders` holds a
  cell for, and mark variant and role only. The axis is added where the template
  had none (AXIOMS not imported), and so is the Role axis.
- **Natural attacks** (`variant|trait` cells): a trait whose table row lists a
  die per attack for each breed has a cell for each breed with a non-empty list,
  marking variant and trait.

**What generation writes.** The template carries structure and imported labels;
every figure is read at generation by the monsters feature's listener on the
template engine's resolved hook, in this order:

1. `applyGeneratedLeaderGrade`, **before the kit** (the kit reads the leader's
   armour class and damage modifier): a leader generated under a `table` cell
   takes the grade's armour class, hit points, Hit Dice rating and damage
   modifier as a printed leader's cell writes them (`leaderCell`: the throw and
   saves move from the variant's own block by the attack-throw ladder and the
   save rule). The armour words, the row's label, the modifier and the page go
   to `extras.derived.leader` (`source: "table"`); the role's XP stays the
   printed leader's. The cell's die is the leader's damage with its arms, the
   grade's modifier already in it, and it is recorded on
   `extras.organisation.grade` whatever follows. **Without a troop kit it
   becomes the formula of the by-weapon attack** (each weapon item whose
   formula is the bare marker, "The "by weapon" modifier"), keeping its damage
   types and extraordinary mark, and that item's own damage bonus takes back
   the grade's modifier, so core's addition of the actor's modifier nets to the
   die; the actor keeps the modifier, so a kit, a trait's damage and a natural
   attack read what they read for a printed leader. The die is read from the
   imported cell and never worked out from the modifier. A troop kit
   (`extras.kit` with a troop other than Unarmoured, set before the grade is
   applied) leaves the die recorded alone, since the kit states the leader's
   damage as a modifier over its troop row's; Unarmoured is no troop kit and
   keeps the die. A die that does not read whole as dice writes nothing, and no
   item is added where none holds the marker (`extras.derived.leader.die` names
   the die only when it was written). The Statblock's attack tag shows the die
   alone (or with a trait's figure), and its tooltip names the row, the page,
   the modifier and the take-back while the attack still holds the die and the
   take-back. A grade the table holds no cell for writes nothing.
2. `applyGeneratedKit` (above).
3. `applyGeneratedOrganisation`, **after the kit**. It **writes** only the
   standing figures: a troop's attack bonus (`attack.mod`, melee and missile),
   armour reduction and armour bump (`ac.value`, net), initiative
   (`initiative.mod`), avoid-surprise bonus (`surprise.avoidsurprise`) and
   proficiency grant; a trait's damage (both modifiers) and morale (held to the
   core field's range) where its row has no gate (`outnumber`, `round`,
   `condition`, `saveKind`, `targetCondition`, `outnumberedMorale`), its armour bump for a fighting rank, and, for a
   chieftain, its proficiency ranks; and a natural attack for each die a marked
   cell's list holds. A damage modifier left blank by the kit stays blank, an
   armour class that is not a figure is left alone, and a figure the table did
   not import writes nothing. A proficiency is granted as copies of the world's
   library ability whose folded name equals the folded printed word or, failing
   that, differs from it only by an English inflectional ending (`matchProficiency`:
   a stem of at least four letters plus one ending from a short fixed set, either
   way round) and does so for exactly one folded name; a miss or an ambiguity
   writes none and is logged.

**The gated figures ride on ability items.** For a fighting creature (a standard
rank, a champion, a sub-chieftain, a chieftain, and no noncombatant, caster or
dependant) the chosen troop and the chosen trait each mint at most one `ability`
item (`organisationAbility`), pushed onto `resolved.items` as a proficiency
grant is: named by the row's imported label, carrying the row's page
(`cookbook.cite`, which the attack card prints) and a cookbook id built from
the kind and the row key (`organisation.<kind>.<key>`, so a copy counts once),
its typed specs on `extras.effects`. A row that yields no spec mints none. The
specs are built from the recipe's VALUE keys, never from a row key, which is
minted from a printed label and cannot be branched on:

| Value key | Spec |
|---|---|
| `opponentSurprise` | the surprise part against the opposing side, ungated |
| `vulnerableAttack` | `attackThrow` under `allOf[targetCondition, rangeBand]` |
| `damageDiceTimes` | `damageDice` under the same `allOf` |
| `outnumber` with `attack`, `damage` | both under `outnumbering {ratio: a / b}` |
| `outnumberedMorale` | `morale` under `outnumbering {side: "against", strict: true}` |
| `round` with `attack` | `attackThrow` under `combatRound` |
| `targetCondition` with `attack` | `attackThrow` under `targetCondition` |
| `waivesCharge`, `waivesRun` | `acWaiver` for `charging`, `retreating` |

A trait row that carries more than one of the three gate keys gates its attack and
damage figures by all of them (`allOf`); a conjunction never applies where one
alone would not. A figure is a standing field or a gated spec, never both: a
troop's `attack` is the field, a trait's `attack` and `damage` under a gate are
specs (and the standing damage and morale are held back by every gate key the
row carries). `rangeBand` is melee plus the `targetBand` word where that word is
a range band; a ratio is stored `[a, b]` and written `a / b`. The surprise part
is ungated because the matrix asks a creature's gates with no context. The
waiver keys are structural: the charge is the catalogue's `charging`, and the
run is its `retreating`, the one state that moves at running speed and carries
the disorder through `implies`; `disordered` itself is never waived, so a bare
run toggled by hand, and a withdrawal made without declaring it, stay with the
Judge and are two lines in the notes (`organisation.kind.run`,
`organisation.kind.withdrawal`, with the page) wherever `waivesRun` is read.

**An engaged reach rides on the trait's ability, for every role.** A trait row
that holds `saveKind` calls a save of the creatures the bearer engages, and its
ability item (the same `organisationAbility`) gains one more row beside any
gated specs: `{key: "engaged", type: "conditionGrant", appliesTo: "opponent",
conditions: [id], reach}`. The reach is `{engaged: true, pulse:
"turnStart+enter", showReach: false, filter: {kinds, exceptKinds: [], side:
"opposing", unit: "any"}, save, immunity, lasts}`: `kinds` is `subjectKinds`
folded onto kind keys with lib's `matchKinds` (the race categories and
`MONSTER_TYPES`), `id` is `condition` folded with `matchCondition`, and
`save`, `immunity` and `lasts` are live references `{doc: "monsters", table:
"beastmanTraitRules", row, figure}` to `saveKind`, `immunityTurns` and
`durationTurns`, read at use and blank where the import left them blank. The
row names no activation, so the item runner raises its reach whenever the
bearer is a combatant and never on a press. A body that takes no trait figure (a
caster, a dependant, a noncombatant) takes this row alone, no gated spec or
waiver; a fighter takes it beside them. A part that does not resolve (a
qualifier unread or naming a word that matches no key, a condition word that
folds to none, a paragraph that does not hold its subject engaged) writes no row
and is listed on `extras.organisation.unresolved` as `{kind: "trait", key,
figure, word}` and passed to `warn`. The trait stays on
`extras.organisation.trait` and keeps its note line either way. A troop row's
`saveKind` is no engaged reach.

**The fold.** A condition word is imported text (`targetCondition`, read
from the page by the recipe), and `matchCondition` folds it at generation: a
catalogue id answers itself, then an exact fold of an id or of a `/`-part of a
label, then `matchProficiency`'s inflection rule, which answers only for one
entry. The Judge's correction is the registry's override layer, which may
replace the word with a catalogue id. A word that does not fold, a band outside
the range bands, a ratio that is no pair of positive numbers and a gate word the
import did not read each write no spec and are listed on
`extras.organisation.unresolved` (`{kind, key, figure, word}`) and passed to
`warn`; an unresolved gate on one figure leaves that row's other, ungated
parts (the surprise part, the waiver) in place. The gates are read at the roll
(`roll-gates.mjs`), at the morale page (`influence/ability-effects.mjs`) and at
the Armor Class (`conditions.mjs`); see [../lib/API.md](../lib/API.md),
"Typed modifiers".

**Equipment** (`gearPayloads(gear, resolved, {variant})`) writes from a row's
figure keys and its `figuresFrom`, never its key, for a creature of any role
that was given a row: a creature with no equipment row stays stat-only and a
blank figure writes nothing. A piece reaches a generated creature only by a
Judge's tick, so a caster or dependant is given a ticked piece too.

| A row with | Writes |
|---|---|
| `reductionPerDie` | an ability item named by the row with a `damageReduction` spec `{perDie, value, gate: weaponMundane}`, read by `actorReductions` and staged at the Apply of a weapon hit |
| `ac` | a standing bump into `ac.value`, the `gear` part of `extras.derived.organisation.ac`, and `extras.derived.organisation.gear` (`[{label, cite}]`) for the hover |
| `riderDice` | an ability item with a `maneuverRider` spec `{maneuvers: [overrun, wrestling], dice}`, read by `damageRows` in `equipment/attack-mods.mjs` |
| `figuresFrom: hookedWeapon` | the module's `hooked` item flag on each melee weapon item (a missile weapon stays unflagged) |
| `healDice` | one item (type `item`) named by the row, its page on `cookbook.cite`, its figure references on `flags["acks-extras"].drink` (below) |
| `delayTurns` and damage dice | the `onHit` flag (below, figure references) on the stack of ammunition the creature's launcher shoots, which is also declared nocked |

**A reach item** (a row with `radius`) is minted by `monsters/gear-run.mjs` from the value keys the row holds, never its key, and carries only references to the row's figures. The printed qualifier of who it meets resolves onto module kind keys with lib's `matchKinds` over the race categories and `MONSTER_TYPES` (the key, its `s` or `es`, the `men` plural of a `man` key); a word that matches no key writes no item and is listed in `unresolved` as `{kind: "gear", key, figure: "reachKind", word}`. The bonus item's filter is `unit: under`: a body in the bearer's own group is admitted, and a body of any other group is undetermined (neither admitted nor refused) until a unit ancestry is registered, which nothing does yet. Where the page names a circumstance and a qualifier for a saving-throw bonus, `resolveSaveWhen` folds the circumstance onto the conditions catalogue and the qualifier onto the magic flag and the item's rows gain `save` with `reach.saveWhen`; a word that does not resolve writes no save part and is listed (`saveCircumstance`, `saveQualifier`). The import writes `reach.showReach` false.

**A fuse item** (a row with `fuseDice` and `blast`) needs no `radius`: `gear-run.mjs` `fusedItem` mints a `fuse` activation holding references to `throw`, `fumble`, `fuseDice`, `proficiency`, `sizes` and `blast`, and the bearer's variant key (`gearPayloads` is passed `choices.variant`; `""` where the body has none), with one `burst` row whose reach names the save and its `fraction`. The burst's dice and radius are joined from the variant at the moment it goes off (lib `blastOf`). The monsters feature registers lib's proficiency reader (`fuse-proficiency.mjs`), which reads whether the bearer holds the imported proficiency.

**A consumable to drink** carries `drink = {healDice, saveKind, condition, successHealDice, swigDice, ownKind}`.
Each figure slot is a live reference `{value: "", doc, table, row, figure}` to the
row's figure in the equipment table (`swigDice` to the `swigs` figure), written
whether or not the import read it and resolved at use by lib's `readDrink`
(`lib/swig-logic.mjs`): a Judge's override of the row in the Ruledata Browser, or a
re-import, reaches an item already handed out, and a blank figure reads null. A slot that
holds a plain stated value instead (an item written before the references, or a
figure a Judge typed on the flag) reads as that value; nothing rewrites stored
items. `ownKind` is stored: `BEASTMAN_KIND` (the `MONSTER_TYPES` key the kind
reader carries). `condition` holds the printed word, which `readDrink` folds onto a
conditions-catalogue id with `matchCondition` (`lib/conditions.mjs`) at use; a word
that folds to none reads null. At generation the word is folded once only to
report it: one that folds to none is listed on `extras.organisation.unresolved` as
`{kind: "gear", key, figure: "condition", word}` and passed to `warn`. The item also carries a
`consume` activation for lib's item runner, `{kind: "consume", uses, left: null,
bearerUuid: ""}`, `uses` a live reference to the row's swigs figure: the count
is rolled by lib when the item is handed on (`docs/lib/MODEL.md`, "The consume
item"). `swigOutcome({drinkerKind, drink, saved})` (`lib/swig-logic.mjs`, pure) says
what one swig does: the bearer's own kind heals `healDice`; a human or demi-human
(`DRINKER_KIND.human`) with no result owes a save of `saveKind`, then heals
`successHealDice` on a pass or takes the condition on a fail, with a turn-life
record `{edge: "end", count: 1}`; any other kind answers null, for the Judge; a
blank figure is null in the outcome and nothing is substituted. Lib's consume
runner calls it. **The grog breaks** with a beastman bearer
(`grog-breakage.mjs`, installed at init): on the primary GM's window, an Active
Effect created or updated carrying the defeated or dead status on an actor whose
kinds hold `beastman` deletes each item on it whose drink flag's `ownKind` is
beastman (`grogToBreak`, pure) and whispers the GMs one line naming them (MM p.
56). Hit points are never read; a second status event finds nothing and posts
nothing.

**Ammunition whose hit asks a save** carries `onHit = {saveKind, saveMod, formula,
delayTurns, source, cite}`, written only where the row has a whole turn count of
one or more and damage dice. `saveKind`, `saveMod`, `formula` (the row's `damage`
figure) and `delayTurns` are live references of the same shape as the drink's,
resolved at the hit by `onHitOf` (`equipment/ammo.mjs`) with the same stated-value
rule; `source` (the row's label) and `cite` (its page) are stored. The
stack is the one `shotStack` names for the creature's first launcher, which is the
stack its shot spends, and it is declared nocked so the archer fires it. A creature that
holds no launcher with a stack gets nothing written and keeps the row on
`extras.organisation.gear`: a generated rank-and-file creature holds neither until a
kit writes them. `gearPayloads` returns, beside its four keys, `consumables` (the
items to add), `onHit` (the count of stacks flagged) and `unresolved`.

The rider and the hooked part follow the equipment feature's `overlayManeuvers`
world setting, since both are parts of a manoeuvre: `damageRows` adds the rider
as a signed dice fragment, labelled with the carrier's name and page, only for a
manoeuvre declared with the attack (`acksLib: {maneuver}`), and `maneuverMods`
adds the hooked part to a disarm. A monster's weapon lists the manoeuvre rows on
its Rolls tab from the same rows as a character's, and a row's press is that
attack call (`acksLib: {maneuver}`). The weapon's own damage on those manoeuvres is unchanged. The save
part of the hooked figures reaches the Rolls tab's tooltip only: no path rolls a
manoeuvre's save.

Everything else ranged, activated or generated (the rest of a row's figures) is
not applied: `extras.organisation` records the chosen troop, trait and gear with
each row's label, page and figures, and every piece is named with its page in
both prose channels, for the later slices to read. The parts of every figure
written go to `extras.derived.organisation` (the value, the base it moved from
and each source's part). Their tooltips (`derivationTips`) name the parts with
the actor's own numbers and the page, only while the actor still holds the
figure, and are unwound first, so the kit's and the leader's own tips stand
beside them.

## The organisation roll

**Generate on a family template** whose variants carry an encounter line makes no creature:
`generate-host.mjs`, registered as lib's `template-generate` service (docs/lib/API.md), makes
a root group (never a faction card) holding one empty top row whose `gen` names the template, and the
template sheet opens it on its Organisation section. A village is a faction: a Roll whose top unit holds
units that hold units, and holds no body part of its own, makes the faction card first and writes the
village onto it, the warbands and the parts as the faction's top rows and the chieftain as its
`leaderUuid` (the provider, below); the root group is then deleted, so Generate's window shows the
faction. A gang or warband roll makes no card and stays on its root group (`generate-host.mjs`
`needsFactionCard`, `holdsUnitsOfUnits`). The Judge rolls from that tab (docs/lib/ORGANISATION.md, "The
chart's tab"). A template with no encounter line is answered "not mine" and generates as before.
A faction card's picture is the family's `plate` flag where one was imported.

`scripts/monsters/encounter-recipe.mjs` (the evaluator),
`organisation-logic.mjs` (the optional rules, `planOrganisationRoll`) and
`outside-reference.mjs` (the resolver and the table-cell readers) make a rolled
tree of units from a variant's recipe, pure and with `rng` injected. The write
plans that carry the tree out are lib's
([../lib/ORGANISATION.md](../lib/ORGANISATION.md), "The Roll, Add and Edit
plans"). **Roll** fills an empty row and re-rolls nothing; the Judge edits or adds
by hand from there.

**The unit rolled.** The Roll takes lib's own `context` and `state`
(`group-encounter-logic.mjs`), `state: "chance"` throwing the lair chance first.
The line of that context and side names the unit (its noun), and the line's count
is how many of the unit it counts it holds, or its bodies where it counts no
unit. A line that counts exactly one unit by a fixed figure, no dice, is **lowered**:
the counted unit stands at the root, its group is the roll's top, the line's own
leader comes first among the root's leaders (so it is the group's officer) and the
line's non-body parts join the unit's camp. A count of dice is never lowered, whatever
came up. A sub-unit is sized by whichever line carries its noun, in either context.
A `size-*` part of the recipe stands in for the line it was read from, so a
Judge's correction counts. Nothing is named a lair: the state alone decides which side is read and
whether treasure is dealt (`treasure.deal`, with `hoards`: one for each unit the line
counts, one for a unit that counts bodies; a Roll of a row below the top deals none,
its ancestor's roll having dealt for it). A side with no count
rolls nothing (`reason: "side"`).

**Shares.** The recipe's `ratioOf: "unit"` parts (or, with the optional split on,
the shares the imported split figures give) divide the units of the first level,
going down from the top, that holds more than one unit and whose unit words the
sentences name; a tree with none divides its deepest level. Each share takes its
percent of the units, rounded as the share prints, never more than are left
(`apportion`), and everything under a unit takes its kind. The page does not say
what to do where the printed roundings leave a unit over, or where a unit stands
alone, so these are the Judge's choices, kept in the root row's `gen.choices`
with a default the roll returns: `remainder` (`largest`: one each to the shares
that dropped the largest fraction; `none`), `loneSplit` (`printed`: the shares'
own roundings; `roll`: a percentile over the shares), `unprintedRound` (`nearest`,
half up; `up`; `down`, for a share the page prints no rounding for, a dependant
included) and `branch` (which alternative of a branch group is present, the first
unless named). The evaluator never asks; the surface that shows the choices does.

**Parts.** A leader attaches to each unit of its word (`leaders`; the chieftain's
`moraleWhileAlive` rides on it). A chance is one throw of 1d100 for the part, or
for its branch group's chosen alternative. A count `perUnit` is rolled for each
unit of that word under the unit, after one chance throw. A dependant is its
percent of the bodies of the part it names under the unit. A dependant counted for
every so many bodies is thrown once for each block the bodies make, rounded as the
part prints or by the Judge's `unprintedRound`. Where no split is in force every
body has one key, so a share's base, whatever word names it, is all the bodies under
the unit. A part that is no body
(guards, captives, dependants, casters) goes to the unit's **camp**, a node of its
own under the unit that holds those stacks, so the unit's group holds its bodies
and its leader. The village is the exception at its own level: its parts are not gathered
into a camp but are a node each (`whole`), one stack, labelled as the entry imported it and
written beside the warbands, so the faction's chart has one row per part. The village level's
trait beasts are a part row of their own. A warband's or a gang's own camp child stays, in a
village or alone, and so does the camp of a village whose top unit holds a body part of its own.
A part row is told by `gen.part` (the part's source) and has no unit shape: it draws and takes no Roll,
and it draws an officer line where its group names an officer or where the seat may add one or drop one on it,
with every control of a unit row's line but Make (the entry names no leader role for it, so the line offers
**＋ Officer** instead and names the actor alone: docs/lib/ORGANISATION.md, "＋ Officer and a dropped actor"). A figure the recipe lacks leaves the part at zero and is listed in
`findings` (`what: "missing"`); nothing throws.

**Leaders.** A unit's first leader is made an actor and named as its group's
officer; the others are actors too. A leader is never a stack. The officer carries
its `moraleBonus` when that is a whole number the group field holds (-4 to 4), else
null and a `morale` finding.

**The optional rules** (`planOrganisationRoll`), each read from the imported
tables and listed in `findings` where a figure is missing:

- *Special troops* (`rules.troops`): the split figures give three shares and the
  third's units each roll a troop on the variant's bands (`rollBanded`: the die the
  bands imply, a throw outside every band a `gap`). The units under it, its
  leader and its gangs take the troop; a leader above special units takes the
  first one's. A mounted troop (a troop row holding `mounts`) has its bodies ride
  one beast each and each unit above has its leader ride; a row holding
  `alongside` is a finding and writes no stack, since the page prints no count
  for beasts beside riders.
- *Trait* (`rules.traits`): one for a unit that holds units, rolled on the
  variant's bands and taken by everything under it. A Roll of an empty row below
  the top takes `inherit.trait` from the nearest ancestor's `gen`, and the
  `shareKind` and `troop` its own `gen` holds, and rolls none of them again.
  A trait row that adds beasts (`beastDice`) adds them only where the Judge named
  the creature (`choices.traitBeast`, a word, resolved like any outside
  reference); until then the question is a `traitBeasts` finding.
- *Gear* (`rules.gear`): who may carry a piece is the equipment table's, by rank,
  troop and scope. A leader carries a piece by its row's `carry` entries when the
  row names its rank and, if it names troops, its troop; a unit-scope entry is
  thrown for each unit of that word; a chance per Hit Die needs the leader's Hit
  Dice (`hdOf`) and without them is an `hd` finding. A troop's `carry` figures
  give the number of bodies in a stack that carry a piece (`stack.carry`). A piece
  the table does not give a leader is listed on it (`gearNot`) and never rolled
  onto; a Judge may still add it by hand.
- *Speech*: the imported speech figures give the speakers of Common among each
  body stack (`stack.speakers`) and whether a leader speaks it, by Hit Die.
- *Village source* (`villageSource`): `page` (default) reads the breed's parts;
  `table` replaces the page's guards and captives with the village table's cells
  (`withTableVillage`). Cells are read by their grammar, never by their row key.
- *Leader source*: `table` marks each leader prototype with the leader table's
  grade (`grade: "table"`) for the Leader figures axis; blank is the variant's own.

**Outside references.** A part that names a creature outside the family (a
village's guard beasts, a table cell's beasts, a mount) keeps the printed word in
`source.name`, and the library's entry exists only once the Judge has imported it,
so the match is made at generation: `resolveOutside` folds the word and each
entry's name to sorted singular tokens (case, punctuation, order and plurals fall
away; qualifier words such as a training adjective are dropped from the page's
side) and answers an entry only when its tokens equal the word's and no other
entry's do. Two entries of one fold are `ambiguous`; an entry that carries every
word the page prints and more (a qualifier or a category word the page leaves out)
is `partial` and never resolves; both come back with their candidates, and a word
nothing answers is `none`. A resolved reference is a stack built from that entry
(its own figures and picture) and an unresolved one a labelled stack; each is a
`reference` finding the Judge links by hand. A count of no named kind (captives)
is no reference. The table cells are read at generation over the imported rows,
so a Judge's override counts without a repair: `readBeastCell` reads a chance, a
count and a word, or an extra leader rank, or a count per unit, and any other cell
is null; `readMountCell` reads the creature a breed rides or has fight beside it.
Against this machine's own Monstrous Manual (`C:\Proj\acks-rules\acks-monsters\beastman-outside-refs\`,
local only) the resolver resolves every reference the phase 1 census named
resolved and leaves every one it named unresolved a finding.

A `mount` or `beast` part names its creature by `source.uuid`. One built as a
labelled stack (no link, and no word the library resolves) is also an `unlinked`
finding, `{part, label, role}`, listed once however many units the part applies
to; the stack is written as before and the card says what to do (link the part in
the recipe editor, or give the stack its creature by hand). A part with a printed
word the library cannot resolve carries the `reference` finding as well. No other
role is listed.

**Shared prototypes.** A creature is a prototype spec (`kind` `cell`, `entry` or
`label`, with its variant, role, part, troop, trait and grade), and `protoKey`
is its fields in a fixed order, so identical creatures across the whole roll share
one prototype. The write plan mints each key once.

**The `gen` record.** Only what a later Roll of an empty row needs rides on the
row where a roll began: `template` (the family's uuid), `variant`, `context`, `state`, which optional rules are
on, the leader and village sources, the trait, and the Judge's `choices`. An empty
row a one-level roll leaves keeps its own `shareKind`, `troop` and `trait`. There
is no roll key, no pin and no log.

**The provider** (`organisation-run.mjs`, `api.monsters.rollOrganisation`). A Roll names a
host (a faction or a root group, or none: the top unit's group is then the host, except a
village, below), an empty row or none, the family template and the breed, lib's `context` and `state`, and
the rules on. For an empty row below the top the template, breed, state, rules and
choices are read from the nearest ancestor row whose `gen` holds them. The provider
rolls, plans with lib's `planRoll` and hands the ops to lib's `org.runPlan`
([../lib/ORGANISATION.md](../lib/ORGANISATION.md), "The executor"), supplying two callbacks.

A village rolled with no host, on a Generate root group, or at the top of a faction is written
with `planRoll({topIsHost})`: the faction card is made first (named and pictured as the root
group, else the family), the village's own record is written to the faction's
`flags["acks-extras"].organisationGen`, and the Roll deletes the root group when its rows' groups
have taken its place: each warband group and part group joins the roster rows the root stood on
(with the row's owner, note and hidden mark) and the group the root stood inside. `created` holds
the card and `deleted` the root group, which is kept where another group stands inside it. A
Roll on a faction that already holds the card writes onto it, makes no card and deletes nothing.
A Roll on a part row is refused (`part`). The two callbacks:

- **`mint`** makes the world actor of a prototype spec by generating from the family
  template with every axis the roll decided pinned (troop and trait `none` where the
  roll chose none), so a mint never rolls beside the evaluator. The actor is marked
  `flags["acks-extras"].organisationPrototype` with its key: a later Roll finds it by
  the key instead of making a second, and Delete may remove only an actor that
  carries it. A prototype is minted when a stack first names it.
- **`makeLeader`** generates one actor for each leader, directly, with its rolled gear
  as the Gear axis's pins; a unit's first leader is its group's `unit.officerUuid` and a
  village chieftain also the faction's `leaderUuid`. The mount a leader rides and
  whether it speaks the common tongue are recorded on it, `flags["acks-extras"].leaderRoll`;
  no second actor is made for the mount.

A stack's mount, how many of its bodies carry each piece and how many speak the common
tongue are stored in its `gen` (`mount`, `carry`, `speakers`). The result lists every id
the run made (`created`), on a failure too, so a walk can track them.

**The treasure hand-off.** A Roll whose `treasure.deal` is true adds one row to a staged
treasure pot's deal list for the first creature the roll made that carries a treasure type,
its hoards raised by `treasure.hoards`: to the pot given, else to a new staged pot.
A roll that made no creature with a type deals none.

**The Judges' card** (`organisation-card.mjs`, `templates/monsters/organisation-card.hbs`,
board 1e) is whispered for each Roll: the throws, each with a tooltip naming the part and
its page; a row for each unit with its bodies, share and troop; the findings (references
with their candidate counts, a table gap, a missing Hit Dice figure, a trait's unnamed
beasts, beasts that fight beside riders, a morale part out of range, a missing figure);
the treasure line; what was written; and links to the group and the pot. It has no
re-roll, pin or confirm.

**Remove** is lib's `org.unlistRow`: it takes one row off the chart and deletes nothing (docs/lib/ORGANISATION.md). `org.deleteRow(host, key)` is what the card form's Delete… calls, and removes: the row, every row beneath it, the group
each holds and every prototype carrying the marker that no remaining stack names
(its `template` or its `gen.mount`). A group comes off every roster that held it and the
faction's leader is cleared where it was a deleted group's officer. The leaders stay in
the world. Bodies on a map are a whisper to the Judges and no refusal.

Verification: `tools/test-encounter-recipe.mjs`, `tools/test-organisation-logic.mjs`,
`tools/test-org-write.mjs`, `tools/test-organisation-card.mjs` and lib's
`tools/test-org-run.mjs`, all on invented recipes, tables and creature words. The live
recipe is TESTING.md, "The organisation roll through the API".
