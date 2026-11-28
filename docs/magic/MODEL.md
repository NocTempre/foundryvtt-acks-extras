# Magic — Design Model

The magic feature is the spell primitive on the acks system's `spell` Item,
the vocabulary every magic surface shares, and, as each part lands, the
spell builder, the cast engine and the tracking of what a cast leaves behind.
A sibling feature, `magic-items`, builds on it; the research code lives in
`scripts/magic/`. What is not built is in [ROADMAP.md](ROADMAP.md).

## What exists now

**The vocabulary** (`scripts/lib/magic-vocab.mjs`, re-exported by
`lib/vocab.mjs` so every consumer keeps one import path). Sixteen families:
the thirteen spell types; the shapes a printed range line and a printed
duration line take; distance and time units; the two kinds of concentration;
casting-time shapes; target models and area geometries; the creature filters
a spell applies; save categories and what a passed save does; heal kinds;
control dispositions; summoning formats; and the one frequency table shared
with abilities and monster powers. Three of its members are `printed`
(`printedFreq1` to `printedFreq3`): the module acts on the frequency and the
book words it, so each has a neutral label and the importer's frequency scan
(`frequencyFieldsOf`) keeps the page's phrase beside the key, as an effect
row's `frequencyText` or a monster item's `usageText` flag. A window shows
that phrase through `printedFrequencyText` and falls back to the label; a
frequency a Judge picks by hand clears the phrase. Each family is a descriptor map with an
inline label. The label a window shows comes from
`ACKS-LIB.enum.<family>.<key>` through `vocabLabel` (`vocabChoices` builds a
select's options the same way), and `tools/test-magic.mjs` proves the lang
file complete in both directions. Which lists are families and which ship
empty is [DECISIONS.md](DECISIONS.md), "A code enum names a mechanism".

**The spell kinds in `EFFECT_TYPES`** — damage, heal, summon, control,
transform, wall, detect, dispel, ward, illusion, light, teleport, createObject,
structural, curse, ignite — carry `domain: "spell"`, and `effectTypesFor(domain)`
keeps them out of an ability's picker while a spell may carry every kind.
`ignite`, setting a thing alight, is a record-and-card-line kind like the
others that have no arithmetic of their own: it is a line on the cast card from
`describeSpellEffect` and nothing more is computed from it. Three more are the
same shape, each in `APPLY_KINDS` and `APPLIERS`: `afflictionDelay` holds back
the onset of the effects its row names (`effects`, picked from `EFFECT_KEYS`) on
its recipient for the row's duration, a line and the recipient's record;
`purify` takes a located quantity away at once, a line and nothing written to a
target; `seal` closes a way for as long as the row lasts, a line and the
caster's record ("Seal Portal", below).

**The tracked kinds** — illusion, detect, light, dispel, createObject, wall —
are the same record-and-card-line shape, and the register authors a row of one
for thirteen first-level spell entries (each reversed form its own row, marked
`reversed`). A row that lasts the spell's duration carries `lasts: "duration"`
and is one line on the cast card plus, where the spell's duration is timed or
held, the caster's one record (one record for several such rows); a row spent
in the cast carries `lasts: "instant"` and is a line and no record. Nothing is
rolled or applied for them: a row with no `delivery` is no throw row,
so a dispel row posts no section, no Throw press and no Apply. A spell with a
reversed row offers the cast dialog's reverse mode, and each form posts only
its own line and records its own cast. The register leaves their sizes and radii
blank.

**A light row sheds its light from the record.** A light row of the spell's own
form (not `reversed`, in a normal-mode cast) carries three radii, `lightBands`
(Daylight, Bright, Dim, in feet, each blank until the importer reads it from the
spell's page or a Judge types it in the effect-row editor; the importer's rules
are in `docs/importer/MODEL.md`, "Spell recipes"). Where it lasts the duration and names no recipient
(`cast-kinds.mjs` `lightRowsOnCaster`, the largest figure per band over several
rows), the caster's record carries lib's magic-light changes and the card's
page, `card.cite`, as the effect's `magicLightCite` flag (`spellEffectData`'s
`light`, lib `magicLightRecord`); a spell with no duration writes that record
bare, with no clock. A row aimed at a recipient puts the same on the
recipient's record (`cast-apply.mjs` `conditionRecords`). The record is then a
magic light by lib's reading (`magicLights`, lib MODEL, Senses), and ends with
it. A held (concentration) cast and a summoning write no light.

**The spell primitive** (`scripts/magic/spell-extras.mjs`, `SpellExtras`) is
a DataModel read through `flags["acks-extras"].spell` on the acks system's
own `spell` Item; `fromItem` reads it and `normalize` coerces a raw object
into it. Its fields: `lists[]` — one row per list the spell prints on,
`{source, level, classes, note}`, `source` an open magic-type key; `type`, a
`SPELL_TYPES` member; `schools`, `elements` and `components`, open strings;
`range` and `duration`, a shape from the vocabulary with a value, a unit and
a note; `castingTime`; `target` (model, count, area, filters) and `save`
(category, what a passed save does); `reversible`, `reverseOf` (a spell
reference) and `reversedName`; `ritual`; `corruption`, an invocation's
`CORRUPTION_KINDS` member (`none`, `creates`, `souls`; blank reads as `none`),
naming which imported corruption multiplier its cast uses; `effects`, the `effectsField()` rows
in the shared vocabulary; `notableUse`; `cite`; `unaudited`. Core's `lvl`,
`class`, `range`, `duration` and `save` are written from the flag by
`spell-logic.mjs` `coreFieldsFrom` ([DECISIONS.md](DECISIONS.md), "Core's
strings are derived"), so the system sheet, the character sheet and every
consumer keyed on the strings keep reading.

A spell's effect row carries the fields a cast reads beside the shared
vocabulary's own (`lib/fields.mjs` `effectField`): `saveEffect`, `delivery`,
`extraordinary`, `lasts`, `recur`, `pick` and `reversed`; `max`, the ceiling of
an instance count; and six that name where a row belongs or how it runs:
`pickOption` (rows sharing a `pick` and a `pickOption` are one option of a choice
group), `recurAt` (the caster's turn, or the start or the end of the bearer's),
`recurSave` (blank, or a save whose pass ends the row's record or the whole
cast), `recurTarget` (blank for the bearer, or a target the caster picks each
time), `rounds` (the dice formula a `lasts: rounds` row counts, located from the
page) and `exemptSizeFrom` (the monsters size key at or above which a target is
exempt from that row). `lasts` is `instant`, `duration`, `nextTurn`,
`followingTurn` or `rounds` ("A record that lives", below, for the last three);
`recur` is `none`,
`eachRound` or `laterRounds`. A recurring row's moment, save and target are read
by the recurring prompts ("Recurring rows", below).

**The sheet** (`spell-sheet.mjs`, `createSpellSheet(Base)`) is built at
ready as a subclass of the system's registered spell sheet and registered as
the default for `spell` Items. Three tabs: Overview, the stat line as
structure — a shape picker with its value control per line, the lists, the
reversal pair, and the two Hit Dice figures a cast gates on, `target.hdCap` and
`save.exemptBelowHd`, each a level-value control whose tooltip is the spell's
page reference alone while it is blank, and a Corruption select in the Kind
fieldset, drawn on a spell with a gnostic list or a stored kind
(`spell-corruption.mjs` `corruptionShown`), whose tooltip is the imported
multiplier with its page, "set by hand" where a Judge overrode the table, or the
page alone; Description, core's own part with its
strings editable and following the flag; Mechanics, the effect rows through the
shared row editor (`lib/apps/effect-row-editor.mjs`, over a store the sheet
supplies; `fieldsForType` lists per kind which fields it edits, every cast field
above on the kinds that read it and `pick` and `pickOption` on every kind) with
the system's Active Effects folded in below. Each row of the Mechanics list
shows its kind, its reading from `describeSpellEffect`, its option where it has
a `pickOption`, a mark for where it came from (the register's, or a hand's: a
Judge's edit clears `origin`), and each field the import left blank (`unread`)
beside the spell's page reference, which is also that blank's tooltip. A summon row names its creature
as the seat reads it: `describeSpellEffect(e, {nameOf})` takes the sheet's
lookup (lib's `seatNameOf`), which answers the name where the seat can open the
creature and the neutral label where it cannot, and a Judge's ref nothing
resolves prints as written; with no lookup the ref prints. A spell's summon rows
are edited as a list of creatures in the row window (lib MODEL, "A spell's
creature list"). `acksExtras.magic` exposes the
model, the stat-line readers and writers, the traditions and dedupe key the
class picker uses, and `stripModuleData`.

**Importing spells** (`register/_kinds/spell.json`, `kind.spell`; the
register rows under `register/rr/`). One row per printed entry of the RR's
spell descriptions and of its sample rituals. The row's anchor is the
heading; a proper-name heading carries a locator hash instead of the words,
and `assists.columns` states the page's two column lefts, because a long
entry that fills one column defeats column detection. The compiler
(`tools/importer/compile-cookbook.mjs`, the sub-heading branch) emits three
fields: `name`, an `expect` or `heading` op over the heading box; `stat`, one
raw `value` op over the two-line block beneath it; `description`, text
paragraphs to the next heading, flowing across the column and the page. At
import `cookbook/variations.mjs` `bindSpell` parses the block (`parseStatBlock` →
`spellFromStat`), reads the asterisk and the reverse's name off the prose,
and writes one core `spell` Item: the flag, core's strings, the prose as the
description with its cite, the row's icon, the cookbook stamp. `importSpells`
is the entry — `acksExtras.importer.importSpells()`, the *Spells* shelf of
Reimport One Shelf, and the getting-started step that runs before the classes
so a template's spellbook finds what it names. A row carrying authored `effects` and `values`
recipes (the importer's "Spell recipes", docs/importer/MODEL.md) also writes
the effect rows, each `origin: "register"`, and the figures and captured
words its locators read into `target` and `save`; a row with none writes no
effect rows. A missed capture leaves its field blank and the row's `unread`
names it. `REPAIR.spell` (`refresh.mjs`) keeps `cast`, `memorized`,
`favorite` and a description the Judge wrote across a repair, and holds the
rows and `values` leaves a Judge changed (docs/importer/MODEL.md, "Spell
recipes"). Each row carries a `key` (`effectField`), which is how a repair
matches a stored row to the register's; the row editor's add mints a Judge's
own, its edit clears `origin`, and its delete adds a register key to
`SpellExtras.retired`, so a repair does not write the row back. A damage-type mark in the prose lands as its word through the
shipped `damageGlyph` table (executor `glyphWords`); the mark's colour does
not, so the extraordinary mark of a damage row is not read from text.

**An area's measure** (`target.area`: `shape`, `measure`, `size`, `width`, `unit`,
`height`). A page prints an area's size as a radius, a diameter or a length by a
width, so the spell keeps the figure as printed and which measure it is
(`AREA_MEASURES` in `lib/magic-vocab.mjs`); the importer's recipe states the
measure and locates the size and the width, and `unit` is a `DISTANCE_UNITS`
key, feet unless set. `cast-area.mjs` `areaExtent({measure, size, width, height,
unit})` is pure and stores nothing: it turns the resolved figures into one extent
in feet (a radius gives its diameter and the reverse; a length carries its width),
and a size with no known measure gives no extent, since the figure alone does not
say which one it is. The Overview's Measure, Unit and Width controls edit the
fields, and the Extent in feet beside them carries a tooltip naming its parts: the
measure, the figure and unit as printed, the unit's worth in feet, and the page
reference, which stands alone where nothing could be normalized. A size that
varies by level shows no extent on the sheet.

**The rung editor** (lib `rung-view.mjs`, draft and model `rung-ladder.mjs`). A
figure that is a level value takes a kind switch drawn as a button group (Flat,
By caster level, By invocation level; `aria-pressed`), and "By invocation
level" is a UI choice, never a stored kind: it stores `{kind: "conditional",
on: "invocationLevel", breakpoints}`, and a figure the importer wrote as that
ladder opens on it. The switch is on each of the Overview's eight figures
(`LEVEL_VALUE_PATHS`) and on a row's `value` and `max` in the effect-row
editor. The ladder's rungs (a level and the figure from it up) are edited
inline, under the switch, in the row editor and on the Overview alike. They are
a DRAFT (`RungDrafts`), held on the window and keyed by figure, apart from the
form: a rung box has no `name` and its `change` is stopped below the form, so
neither the row editor's apply-on-change nor core's submit-on-change sees it,
and the draft outlives every redraw those make. Only a ladder is drafted. Every
other field of the window, and a figure that is no ladder, keeps writing on
change. Levels are whole numbers and rise strictly, a figure left blank is null
and resolves to no figure, and a ladder's bar (the verdict, Cancel, Save) is
disabled while the draft is invalid, so no invalid ladder is ever written. The
row editor's bar is a pinned footer part, "Save row", over every ladder the row
holds (a row's `value` and `max` save in one write); the Overview draws the
bar under each figure's rungs, "Save rungs". Save writes once. A kind button
applies at once and drops the figure's draft; closing a window drops its
drafts, except across the close and reopen an Add or a Remove of a summon
row's creature list makes, where the new window takes them up unsaved. The Overview's store (`spellFigureStore`) writes the figure's flag
path through the spell's normalisation and lets core's strings follow, as a
sheet submit does; a row writes through the row's own `store.write`. The write
is whoever may edit the document's: the Overview reads the sheet's `isEditable`, the row editor its
store's `editable()` (not in a locked pack, and `isOwner`), each checked in every
draft mutator and in Save. A seat that cannot edit sees the ladder read-only,
with no bar and the kind buttons off the invocation scale, and no write is sent;
the Provenance section's Unaudited mark is drawn on the same `editable`. A rung
a hand changed or added carries `hand`, and an edit keeps the figure and level
it replaced (`was`, `wasAt`): the gold edge and the tooltip read them, and the
page the spell cites stays on every imported rung's tooltip, alone where the
import left the figure blank. "Restore imported" puts edited rungs back and
drops added ones; a rung a hand removed is not kept anywhere.

**A row's scope.** A modifier or ward row scopes itself with `lib`'s scope fields
(docs/lib/API.md, "Scoping"): kinds, an alignment fixed or the source's, an enemy
test and an `anyOf` of branches. A spell's rows author them as structure, and
the importer's recipe ships them with the row; the row editor edits the flat
fields and shows an `anyOf` as text, keeping it as stored. A cast's record
carries them on its parts, and lib settles them against the other party at the
roll (lib MODEL, "A record's modifiers at the roll").

**Printed names** (`spell-names.mjs`, pure). `titleIndex(pairs)` resolves a
printed title whole, in the singular, or from a column's closing abbreviation
— over the register's entries at import, over the world's documents at bind
(`repertoire.mjs` `spellsByName`). `splitSpellNames(text, known)` splits a
printed list on commas, semicolons and conjunctions and rejoins an "and"
that is a title's own word ([DECISIONS.md](DECISIONS.md), "An "and" can be a
title's own word"); the importer's `liftBookSpells` reads a starting
spellbook through it. `scanMonsterSpells` reads a creature's prose four ways
— "(as the spell X)", "X (as the spell)", a spell-like-abilities list opening
on a frequency or closing each group on one, a printed repertoire by level —
and
`castsAsClass` / `castSourceOf` read what it casts as; `levelUnder` gives a
spell's level under a tradition off its lists, else core's own.

**Repertoires** (`repertoire.mjs`). A slot count read off a template's cell
(`slotsFromCells`) or a class's grid at a level (`slotsOfClass`) is written
onto core's `spells` block (`coreSlotsPatch`) and read back
(`slotsOfSystem`); `drawRepertoire` draws as many distinct spells of each
level as the slots say, and `repertoireFor(source, slots, {level})` draws
from the class picker's own list for a class document, a class name or a
bare tradition ([DECISIONS.md](DECISIONS.md), "A creature's repertoire is
drawn to its slots"). The importer's monster binder carries the result as
embedded copies (`spellPayload`; `docs/monsters/MODEL.md`), and
`fillGeneratedRepertoire` does the same for a generated creature on the
generator's `acksExtras.templateResolved` hook (`lib/constants.mjs`
`TEMPLATE_HOOKS`), registered at init. `acksExtras.magic` exposes all of it.

**Casting: durations and the cast record.** Two pure files shape what a cast
leaves on an actor; neither casts. `cast-duration.mjs` `castDuration(duration,
{casterLevel, roll})` reads a spell's duration object (the flag's, shape plus
value, unit, dice and the plus pair) into the `{value, units}` pair a Foundry
Active Effect stores, or `{none: <reason id>}`. Every figure comes from the
object and the caster: `fixed` is its value, `perLevel` the value times the
caster's level, `basePlusPerLevel` the base plus the per-level figure times the
level and only when both are in one unit, `dice` the injected `roll(formula)`
(synchronous; Foundry's `evaluateSync` serves). A caster's level is never
defaulted: a shape that needs one without it answers `noLevel`. Instantaneous,
every concentration, perpetual, indefinite, permanent and special have no time
to count and answer `untimed`. The unit map has one row per `TIME_UNITS`
member: rounds stay rounds, an ACKS turn becomes seconds through
the turn's length (`turnSeconds()`, `lib/time-unit.mjs`; Foundry's `turns` is a combat turn), a week becomes seven days,
and minutes, hours, days, months and years pass through. Core 14's effect
duration has no seconds-only shape beside `{value, units}`, so a `seconds`
count is a `value` in the `seconds` unit. A `rounds` duration is correct data
that Foundry ages only through a combat's round counter: the world's
round length is zero, so outside combat it does not run down on the clock.
The turn and the round are the module's own time unit (RR p. 263), owned by
`lib/time-unit.mjs`.
`spell-effect.mjs` is the cast record: `spellEffectData({spell, caster, castId,
role, duration, changes, transfer, name})` returns Active Effect creation data
with `origin` the spell's uuid, the spell's name and image, the cast's
duration, and `flags["acks-extras"].spellEffect = {spellUuid, castId,
casterUuid, role}`, role `caster` or `recipient`. One `castId` (`newCastId`)
ties the caster's record to each recipient's. `spellEffectOf(effect)` reads the
flag back or answers null. The record is not a managed effect
(`lib/managed-effects.mjs` locks only markers a feature registers), so its
owner may delete it.

**Summon spells** (`summon-spell.mjs`, pure apart from injected lookups).
`isSummonSpell(item)` is true for a `spell` item on an actor of type
`character` whose flag carries a `summon` effect row, or whose type words
(`schools`, which keeps every word a stat line printed) or primary `type` name
the summoning type; a spell on a monster or on no actor is never summonable.
`summonOptionsOf(spell, {twin})` turns each `summon` row into `{ref, name,
amount, value, max, summonFormat, control}` (`value` is the row's LevelValue
object and `max` the count's ceiling at the caster level, both passed through
unresolved; `name` is the creature's imported name where the row carries one,
else empty); a spell with no rows of its own reads its library twin's, and no
rows at all is `[]`, which the cast dialog reads as an open pick. An empty
`ref` is an open pick within a row. `libraryTwin(spell, {byCookbookId,
fromUuidSync})` finds the twin by the cookbook stamp, else by the document
`_stats.compendiumSource` names. `resolveSummonRef(ref, {fromUuid,
byCookbookId})` resolves a uuid first (a `uuid:` prefix is dropped), else a
cookbook id on the Actor shelf, else null.

**Uninstall** (`uninstall.mjs`; the *Uninstall — Strip Spell Data* macro)
strips the flag from every spell item in the world, on world actors and on
unlinked token actors; core's strings stay, so a spell keeps its stat line.
The importer's provenance stamp is the importer's to strip.

**Casting a summoning spell** (`cast-summon.mjs` reads the rows; the cast is
`castSpellRun`, "Casting a spell", below). The spell cast claims every summoning
spell on a `character` this seat owns, a spell with no row too, whichever door
the player pressed (the system's sheet button, the Magic tab's Cast, a macro).
Its order puts the clicks before the spend, so a closed dialog or a cancelled
click costs the cast nothing:

1. *The dialog and its verdicts.* The Summon band stands where the Targets band
   would, which a summons hides. Its creature select offers each row's creature
   by its imported name, else `Creature n`. Where the rows name no creature (a
   spell with no row, or only open rows) the band is lib's inventory bucket
   instead, holding one creature dropped on it: an Actor of a summonable type
   or a family (`acks-extras.template`), from the Actors tab or a compendium,
   or a token's creature (an unlinked token's world actor). Cast is blocked
   (`summonNone`) until one is dropped, on every seat. No shelf list is
   offered. The count opens on the row's amount and shows
   its ceiling at the caster level: the row's `max` read through `castAt`, else its
   `amount`, with a provenance tooltip, and a blank ceiling leaves the page
   reference alone. The placement line says within the spell's range of the
   caster's token, called from where it stands (a `calling`), or arrives on its
   own. Where the caster marches inside a party token with no fight holding it
   (`joiningParty`, read when the dialog opens and again on its answer, which
   decides the branch), the line reads `summonJoins`, naming the party, ahead of
   the calling and range lines, and the footer reads no range. The footer judges the pick before Cast: `summonCount` blocks a Player and
   warns a Judge, and a Player with no GM connected is refused
   (`summonRefused`), since the GM's client makes the tokens.
   A family picked for a cast that places now is made one creature first, at
   the confirm and before lib's checks: the seat picks its variant in the group
   sheet's dialog (`GroupSheet.askVariantPins`) and lib's `summonVariant` has
   the GM's client generate it (relay op `variant`), making a Player an
   observer of what it chose. That creature is what is checked and placed; a
   closed variant dialog ends the cast with nothing spent. A declaring keeps
   the family and makes its creature at the turn. A row naming a family names
   every creature made from it (the generated flag's `templateUuid` or
   `templateRef`).
2. *The clicks* (lib `pickPlacement`, which makes nothing). A point for a
   creature beyond the range from the centre of the caster's token is refused to
   a Player and warned to a Judge as it is clicked; a calling and a range the
   spell does not state are exempt. The GM's policy measures the same points
   again. A cast that joins a party has no clicks and no range: nothing is
   placed, so it reads no caster token either. Lib's checks still answer before
   the spend, but for the canvas: a join waives `noCanvas` as a declaring does,
   while `paused` and a missing GM still refuse it.
3. *The spend and the pool.* A summons is declared like any cast
   ("A declaration", below): `ANSWER_FIELDS.summon` (`{ref, count}`) joins the answer, a
   time over a round is a long cast, and a declared summons clicks at its turn,
   where a cancel leaves the declaration standing.
4. *`endHeld`, the cast id, `perform`,* and then the creatures, made by the GM's
   client from the picked positions (`placeSummons`, with the cast id and
   `cast {castId, casterLevel, invocationLevel}`, whose levels the GM trusts as
   the apply relay does) only when the cast proceeds. A cast that joins runs the
   same step with the party in place of the positions: lib's `joinSummons` makes
   the creatures members of the party and no token on any scene (lib MODEL,
   "Summons"), and the made count is the members joined. A refusal after the
   spend is a line on the card, and the spend stands.
5. *The card:* the summoning is stored as a record, `card.summoned`
   (`{sourceUuid, name, n, short, duration, party}`: the creature's uuid, its
   name, how many stand or joined, how many asked for were not made, the spell's
   printed length and the party they joined, `{id, name}`, none where tokens
   were placed), and is no worded line. The summon row's
   own line (which prints its creature ref) is not on the card. `castCardView`
   words the line from the record for the seat reading it: the creature's name
   for a Judge and for a seat that can open the creature (`creatureOpens` on
   the stored uuid, which the render hook asks), else lib's neutral label; a
   record that names a party adds a line naming it (`line.summonedJoined`) to
   every seat, the party being no creature to hide. The
   stored `content`, which a client with the module off reads, is drawn for a
   seat that opens nothing and carries the neutral label. A card stored with a
   worded line and no record renders that line as it was. The record's `name`
   stays readable in the message's flag.

A summons held by concentration writes the record every held cast writes
(`heldRecordData`); a `conjuration` row with a duration that is not a
concentration is held too, its printed duration the cap. Any other summons is
core-timed with no `startTime`, so `cast-expiry` ends it. A cast that holds a
concentration first ends the caster's held one, as any cast does. The system's
`use()` does not await `_useSpell`, so `castSummon(spell, options)` (also on
`acksExtras.magic`) awaits the wrapped `_useSpell` for a caller that must wait.

*Control ends as the spell's row says.* A summon row's `controlEnd` is one of
lib's `CONTROL_ENDS`: `stays`, `gone` or `hostile`, and a blank, an unknown word
and a summons with no row read as `stays`. The GM's client resolves it from the
summoner's own spell, found through the creatures' recorded `spellId` (`cast-control.mjs`
`applyCastControl`), never from a card or a request, and lib's `applyControlEnd`
carries it out on the creatures the cast's own record names: each is stamped
`lost`, then `gone` deletes it as a dismissal does, `hostile` empties its
ownership and turns its disposition hostile, and `stays` leaves it with its
owners. A creature stashed in a party is written the same way through the party
roster's `amendSummons` (`stashAfterControlEnd` is the edit): `stays` stamps it
and `hostile` also sets its owners to NONE and its disposition hostile. A
`stays` creature stays a member until it is dismissed; one that turns `hostile`
leaves the party in the same pass, through the roster's `ejectSummons`, and
stands as a hostile token (lib's MODEL, "A temporary ally that turns hostile
leaves its party"). A creature stamped `hostile` is
refused to a seat that is no GM (`controlLost`); one that stays is its owner's to
dismiss as any other is. With no GM connected nothing is applied. It runs at both
ends of a cast. At the *held end* (every `HELD_CAUSES` but `dismissed`) the funnel's card
(`templates/magic/cast-held-card.hbs`) lists the cast's standing creatures
(`castSummons`) with a Dismiss each and Dismiss all, drawn for an owner of the
caster and, after a hostile end, on a GM seat only (display only; the render hook
removes the rest, and lib's dismissal decides), the line of the outcome
(`controlLostLine`), and Restore, which puts the records back and nothing else
and is drawn for an owner of the caster on every outcome ("Concentration's end",
below). At the *timed end* a `gone` summons is removed by the module with no
card, and `stays` and `hostile` keep their card, whose Dismiss follows the same
test ("A cast's end", below). Each spell's outcome and its page are
[DECISIONS.md](DECISIONS.md), "A summons' control ends as its page says (1d.7)",
and who may press which control is the entry "A summons' Dismiss and Restore, and
a cast card's Undo and Revert, follow ownership".

**The five built summons** carry a `summon` row in the register: a calling and
a summoning that each name their creature by cookbook id (`ref`), a conjuration
whose creature is a template actor and so names none, and two animation spells
that name none. Each row carries `control`, read from its own page, `controlEnd`, the
end the spell's page gives its creatures (DECISIONS, "A summons' control ends as
its page says (1d.7)"), and `summonFormat` where the page names the kind; a count and Hit Dice are located
from the page and stay blank on a miss. A count that scales with the caster level
is carried as `max` (unresolved) with no `amount`, because the policy caps a
count at `amount` and would otherwise cap it at one.

*The casting user must observe the creature.* A row's `ref` is a uuid or a
cookbook id, and a row grants no level on what it names: lib refuses a creature
the casting user holds less than Foundry's Observer on, a Judge excepted (lib
MODEL, "Summons"). A seat that cannot open the creature's shelf still offers the
row when its ref reads as an id, labelled by the row's `name` or else "Creature
N"; lib's verdict, asked when Cast is pressed, then refuses the cast before its
slot is spent, and the seat is warned in lib's words. A creature dropped on the Summon band that the
seat's user does not observe is warned of and not taken (`#dropOnSummon`). A
declared cast whose row names a family has no creature to weigh until its turn,
so the cast asks the seat's level on the family itself (`familyReadable`), as
the relay does at the turn.

*One rule rides lib's registry* and reads the summoner's spell item on both
sides. The policy (`registerSummonPolicy`) refuses `notNamed` (the rows name
creatures and this is not one: a non-empty row names a creature when its ref
equals the creature's uuid, its cookbook id or its name), `badCount` (a Player's count over the ceiling every fitting row states at the request's `cast.casterLevel`: the row's `max`, else its
`amount`; a Judge's count is the cast's warning and is never refused here)
and `badSpell` (a seat that may not summon bare naming a spell that is no
summoning spell). A row with no ref is an open pick that fits any creature; a
row stating no amount sets no limit; a spell with no rows asks nothing. It
reads the spell item the player owns, so it holds a player to what the spell
says; what a player may reach at all is the level check above, which no row
moves.

**A cast's end** (`cast-expiry.mjs`, registered at `init`). On each forward
step of the world clock, read on the one GM window lib's `onWorldTimeAdvanced`
fires on, the cast records of the actors holding one (lib's `actorsHolding`,
with `inherited`, so an unlinked token's actor is built only where its delta or
its base actor holds a record) are checked against their end: the record's `start.time` plus its stored duration, a calendar unit
converted by the world's calendar the way core converts one, `rounds` at
the round's seconds (`roundSeconds()`, read when checked). A record with no
duration, or one in a unit the clock cannot count, never ends here. Core's own
`duration.expired` is not read (DECISIONS, 2026-11-11). A record the cast
engine timed itself carries its `duration` and `startTime` in the flag and is
read from there first; it is not announced but deleted by id when its end
passes, so the status it held ends with it and a second record of the same cast
keeps its own end (`endAction`: announce, delete or nothing). A record past its end
is stamped `ended` (the world time, in the `spellEffect` flag; `spellEffectOf`
reads it back) and only then, where its cast still has creatures standing on
any scene, one card is whispered to every GM and every other owner of the
caster: the spell, the caster, the count, and a Dismiss button, drawn for an owner
of the caster (`bindCard`, display only), that runs lib's
`promptDismiss` on that cast's tokens and the summons held in a party token
(`castSummons`, matched by the summons' `castId`); the count the card states
includes the held. The card's flag carries the cast's `outcome`, and where it is
`hostile` only a GM seat keeps Dismiss; a card posted with no outcome draws it for
owners and lib's dismissal still refuses a hostile creature to a non-GM. Before it
is posted the GM's client reads the spell's `controlEnd`
("Casting a summoning spell", above): a `gone` cast is removed by its recorded
creatures with no card, and any other keeps its card, which tells while the
creatures stay until Dismiss is pressed. A
recipient's record is never announced, since it carries the same cast. A plain
fight does not move the clock, and a fight holding a deployed party moves it at
each round boundary (formation's `combat-bridge`), so a record anchored to turns
is aged by turns while its fight holds it and by the clock otherwise ("A record
that lives", below).

**A record that lives** (`cast-life.mjs`, pure; `cast-apply.mjs`). A condition
row whose `lasts` is `nextTurn`, `followingTurn` or `rounds` writes its
condition record with two ends, and the one that governs deletes the record by
id. The clock end is the record's own flag `duration` and `startTime` (above): one
round for `nextTurn`, two for `followingTurn`, the rolled rounds for `rounds`,
counted at `ROUND_SECONDS`. The turn end is lib's `turnLife` flag,
`flags["acks-extras"].turnLife` beside the `spellEffect` mark,
`{combatId, combatantId, edge, count, seen}` with `seen` zero, which lib lifts
at its edge (lib MODEL, "A record that lasts turns"): `nextTurn` is
`{edge: "end", count: 1}`, the end of the bearer's next turn; `followingTurn` is
the start of the second of the bearer's turns to begin after the record was
written; and `rounds` is `{edge: "start", count: rolled}`, the start of the
bearer's turn that makes that many begun since the cast. It is written only where the writing client finds the
bearer a combatant of a begun fight (`cast-moment.mjs` `fightHolding`, over the
viewed fight and every other, matching a token by its id before an actor, with
`begun` the notion `castMoment` reads, and a fight on a scene counting only
where the bearer's token stands on it: "A declaration", below),
through `deps.fight`; with no fight, a
bearer who is no combatant, or a fight that has ended, the clock alone ends the
record. `lifeOf(row, {count, fight})` answers the kind, the rounds, the flag and
the row's formula; `spellEffectData` takes the flag as `turnLife` (a malformed
one is not written) and `spellEffectOf` reads it back.

*Which end governs.* While the fight the flag names has begun and still holds the
flag's combatant, the turn end governs: `endAction` returns nothing for the record
whatever the clock reads (`turnGoverns`, `cast-life.mjs`, over the world's fights),
so a step of the clock a party fight moves lifts no
record before the bearer's turn. The record stays on the bearer's effects, and a
Judge's deleting it is the override. When the fight is deleted or the combatant
leaves it, the primary GM's window (`settleFight`, `cast-expiry.mjs`, on
`deleteCombat` and `deleteCombatant`) writes the turns left as the record's
clock: its `startTime` becomes now and its `duration` the turns left, `count`
less `seen` and never below none, in rounds (`clockAfterTurns`,
`convertEndedFight`). The sooner of that and the clock end already written is the
record's end, so a record whose written end the clock passed during the fight
(a party fight that ended before the bearer's turn) is lifted at once; the same
handler then sweeps the actors it wrote, since nothing steps the clock when a
fight ends. Outside a fight, the clock alone ends the record.

The count of a `rounds` row is rolled once per target's record, on the casting
client, as `buildTargets` opens the entry: `life {kind: "rounds", count,
formula, detail}`, the roll on the message, a total below one held to one round.
`requestOf` carries `rounds` in the apply request, and `checkApplyRequest` holds
it to the reach of the spell's own formula (`roundsBounds` over Foundry's
extremes; `badRounds` for a count that is absent, not whole, or out of reach, or
sent for a formula that cannot be read). A blank formula, a missing or invalid
count and a formula that will not roll leave the record untimed; the card then
carries the page reference alone. A modifier or ward row's `lasts` of either kind
times nothing. A condition record lives, and so does the recipient record of an
`ignite` row (below), written status-free with the same `life`. A condition the
row lists in `untimed` is written with no clock and no turn end.

*What else ends a record.* A row's `endsOn` (`damage`, `attack`) rides every
condition record the row writes, and the buff record takes the causes of all the
rows that feed it (`modParts`). Lib ends such a record (`ends-on.mjs`; lib
README): a drop in the bearer's hit points is marked before the update, and the
updating client deletes the records that end on damage and then lifts the states
damage costs; an attack of the bearer's own, a spell carrier's included, ends
those that end on `attack` on the attacker's client.

**The apply kinds** (`cast-kinds.mjs` `APPLY_KINDS`; `cast-apply.mjs`
`APPLIERS`). A row type with no amount of its own is keyed in these two tables by
its type: where its row goes on the card, whether it opens an entry per target,
whether a saving throw governs it, what its entry starts with, the write
(`apply`) and what the relay holds a request for it to (`check`). A new kind is
one entry in each, and a kind that takes a step of its own in place of an apply (a
summoning) is in `APPLY_KINDS` alone. A passed save that negates writes nothing;
a save the module cannot price as whole or nothing makes the entry the Judge's.
- *Removal* (`conditionRemove`) lifts the conditions the row names through lib's
  `lift` on the writing client, and the entry stores the lifted effects whole so
  that Undo recreates them under their ids (only what has left the actor is
  stored). `liftPlan` lists on the entry, and leaves standing, an effect with a
  status the lifted id does not bring; a feature-managed or held effect blocks
  its id altogether, since the lift ends every effect carrying the id.
- *Slaying* (`slay`) has no defense stage. It takes the hit points to zero through
  `adjustHp` with `floorAtZero`, leaving a creature already at zero or below where
  it is, and writes a record holding the dead status; Undo restores both. A target
  whose hit points cannot be written is the Judge's.
- *Destroying a weapon* (`destroyItem`) takes one weapon of its holder on a failed
  save: the pick the cast window made for that holder (`chosenWeapon`), else the
  equipped one, else the first live one (`pickWeapon`). Equipment's
  `setDestroyed` marks it and never deletes it, and Undo clears the mark. The
  spell's target count caps the weapons destroyed across the cast (`overCount`
  past it); a weapon gone, not a weapon or already destroyed is refused
  (`badItem`); a holder with no weapon is an applied entry that names none. The
  relay holds the card's weapon to one the target still carries.

**A ruling-14 kind with a recipient writes the recipient's record.** A kind with
no arithmetic is a card line and a record. `writesRecipientRecord(row)`
(`cast-kinds.mjs`, `RECORD_KINDS`) names the rows whose record is the
recipient's: `ignite`, with a recipient (`appliesTo` not `self`), and the six
tracked kinds and `afflictionDelay`, which count only where `appliesTo` is
`recipient`, so a row aimed at an area or a target stays a line; `RECORD_KINDS`
is derived from `APPLY_KINDS`. Each needs a `lasts` of `duration`, `rounds`,
`nextTurn` or `followingTurn`, the clocked values. Such a row is a section of the card
with an entry per target, beside its `describeSpellEffect` line, and applies as a
condition does but with no status: `conditionRecords` leaves one status-free
recipient record carrying `rowKey` and `startTime`, timed by the row's `lasts`
(the cast's duration, or the `life` of a `rounds` or `nextTurn` row, with its
rolled count in the request, held to the formula's reach as a condition's is). The
save is not rolled for it. An `ignite` row that lasts once (`instant`) or is the
caster's own stays a line. Every other ruling-14 kind stays a line until its own
row asks for a record.

**Seal Portal** (`cast-seal.mjs` the model, `cast-seal-live.mjs` the world, lib
`door-pick.mjs` the pick). A spell with a `seal` row asks for a door before the
spend, at the slot a summons asks for its clicks (`APPLY_KINDS.seal`, the cast's
`deps.pickDoor`). The pick arms lib's pointer catcher over the board, so no
click toggles core's door control. Only the door controls the seat sees are
offered, and a secret door is never offered to a Player. A left click on a door
answers it; Enter answers no door, since a portal need not be a wall, and the
cast goes on with the spell's own record and line; a right click or Escape
cancels, and a cancel costs nothing. The range is the spell's figure at this
cast, measured from the centre of the caster's token to the nearest point of the
wall: a Player's click beyond it is refused where it lands, a Judge's is warned
and written, and a blank range is not measured. A Player with no GM connected
is refused before the pick, as a summons is.

The write comes after the spend. A GM seat writes the wall directly, and a
Player's seat relays through `SEAL_HANDLER`; `checkSealRequest` holds the
request to the world's own facts: the attested sender owns the caster, the spell
has a seal row, the wall is a door (a secret one for a GM only), it is on the
caster token's scene, and it is in range. The write sets the door's `ds` to
LOCKED and stamps the wall `flags["acks-extras"].sealedBy {was, casts}`: `was` is
the state the first seal found, and `casts` lists the cast ids holding it, a
second seal appending its own. The caster's record carries `seal {sceneId,
wallId}`, and the wall's stamp is the truth the end reads. The card gets a line
that says what was sealed and what its end does. A refused write is a card line
and a notice, and the spend stands.

The end is the active GM's: when the caster's record is deleted (the clock's end
among the causes), `sealEndPlan` drops the cast id from the stamp, and once the
list is empty clears it and sets the door to CLOSED only where `ds` is still
LOCKED and `was` was not. A door a hand unlocked or opened, and a door locked
before the seal, are left as they are. A GM `ready` sweep ends the stamps whose
record is gone, and with no GM connected a door waits for the next GM `ready`.

**Recurring rows** (`cast-recur.mjs`, `cast-rows.mjs` `recurringRows`, registered
at `init`). A row's `recur` is `eachRound` (resolved at the cast like any row, then
recurring) or `laterRounds` (a damage or heal row is withheld from the cast: no
roll, no entry, a card line says it waits; a condition row is applied at the
cast). `recurAt` names the moment (`casterTurn`, `bearerStart`, `bearerEnd`;
blank names none), `recurSave` what the bearer throws first (`row`: a pass ends
that bearer's records of the row; `cast`: a pass ends the cast), `recurTarget`
whom it meets (blank, its bearers; `pick`, a target the caster picks). A row
recurs while its anchor stands: a caster-turn row on the caster's record of the
cast, which `castSpellRun` writes for a timed cast (its `timed` test counts
`castersTurnRecurs` beside a row that lasts the duration; flag-timed). An untimed
cast writes the record only where a caster-turn row asks `recurSave: cast`, whose
passed save ends it (`endCast`); that record carries no start and no duration, and
an untimed cast with no such row writes none, since the record would never end. A bearer row on a
recipient record of the cast the bearer holds. Where the cast writes the bearer no
such record, `anchorsNeeded` names the row and `applyOnTarget` writes a status-free
recipient record carrying `rowKey`, `startTime` and the row's life (its `lasts`,
else the cast's duration); a row `recurSave: row` stands on a record carrying its
own key, so it writes one of its own, and the rows that ask only a record of the
cast share one. A save that negated the row, a judged entry and a pick row write
none; a prompt's own entries are never anchored. The anchor is named among the
entry's `recordIds`, so Undo takes it off. A `laterRounds` damage or heal row has
no entry at the cast, so it writes no anchor of its own: it prompts only where
another row of the cast leaves the bearer a record (a condition row, an `ignite`
row, an `eachRound` row).

*The prompt.* On lib's `acksExtras.turnBegan` and `acksExtras.turnEnded`, which
fire on the primary GM's client alone, `duePrompts` answers the prompts the
combatant's turn raises: at a start, the caster-turn prompt of each cast whose
caster it is (while the caster's record stands; it meets every bearer of the cast)
and the bearer-start prompt of each cast it holds a record of; at an end, the
bearer-end prompt. The cast is found by the `castId` on the actor's records, its
card by the message holding that `castCard` and no `recurOf`, its rows by the
card's mode and picks; with the card, spell or caster gone nothing is posted. The
GM's client posts, through `postCastCard`, one card per cast, moment, round of the
fight and bearer (`samePrompt` skips a repeat): a `castCard` model
(`promptModel`: the cast's spell, caster, level, mode, picks and save, a row each
with nothing rolled, a target per bearer, a pending entry for each row a bearer
meets, `recur {moment, round, combatId, bearer, pick}`) and the message flag
`recurOf {cardId, castId, round, combatId, moment, bearer}` (`bearer` is the
actor's uuid, blank for a caster-turn prompt and a Next round's, which meet them
all; the prompt's targets are actors, so the presses read a target's actor from
an actor or a token alike). A prompt asks damage
and heal rows, and condition rows that ask a save. Outside a fight the cast
card's **Next round** (the caster's owners and GMs, through `magicCastNextRound`)
posts each moment of the round in turn for every bearer, counting rounds on the
card (`recurRound`); the GM's client refuses it while a begun fight holds the
caster. With no GM connected no prompt is posted on the hook, and Next round
answers no GM.

*The presses* roll on the presser's seat and are applied on the GM's client. A
prompt's entries have no Apply: **Save** (`magicCastSave`; the bearer's owners and
GMs) rolls the bearer's saving throw against what the row resists
(`resistedDamage`), and where the pass does not negate the amount (`saveFractionOf`)
rolls the row's damage or healing too; **Roll** (`magicCastRoll`; the caster's
owners and GMs) rolls the row and applies it, with no save, to the bearer. A **pick
row** has one line with Roll: the presser's one targeted token must be within the
spell's range (`pickRange`, a Player blocked and a Judge warned; the relay does not
measure again), and the relay adds it to the prompt as a target. Nothing is ever
auto-rolled, an NPC's save included. The relay (`relayRecur`) requires a prompt a
GM authored, the requester owning the bearer for a Save and the caster for a Roll,
a row the prompt asks that recurs, an anchor that still stands, and a Save only on
a row that asks one and a Roll only on one that asks none; a pick row is pressed
once and only with a target named, any other with none (`checkRecurRequest`).
Level, mode, picks, rows and duration come from the original cast card
(`worldFor`'s `source`), and the rest is the cast relay's own check
(`checkApplyRequest`): the save's target and total recomputed, the amount within
the row's bounds, the gates. A passed save that negates carries no figure
(`settleEntries`). The damage or healing goes through `applyOnTarget` as a cast's
does (defenses, rounding, instances, a failed save's loss path). A pass then ends
what the row asks: `recurSave: row` deletes that bearer's records of the row;
`cast` deletes the caster's held record with `endCause: "saved"`, so the one
funnel ends the cast and its card lists what ended (cause "A passed saving
throw"), and a cast not held ends its own records and the caster's. The entry
keeps `ended {kind, count}`. Entries and Undo live on the prompt card.

**Casting a spell** (`cast-spell.mjs`, registered at `init`). The claimant
(key `acks-extras.magic.castSpell`) takes the cast of a flagged spell item on an
actor this seat owns when the spell has effect rows of its own or of its library
twin's (`cast-rows.mjs` `rowsOf`, the copy's rows winning) and no summon row, is
a character's summoning spell (rows or none), or whose tradition has a
registered procedure ("A tradition's procedure", below), rows or none; it
declines a rowless spell with no procedure, an actor the seat does not own and
any item that is no spell, so a monster's attack item stays the system's. The cast runs in this order, and a
cancel at any point before the spend costs nothing:

1. *The dialog* (`apps/cast-dialog.mjs`, `apps/cast-dialog-model.mjs`,
   templates `cast-dialog.hbs` and `cast-dialog-footer.hbs`): an
   ApplicationV2 with a scrolling body and a pinned footer, the `acks-extras-cast`
   class on its root. The model file is Foundry-free and shapes the answer
   state and the render context; the window captures its named controls into
   that state before every render, so a re-render keeps what was typed. It holds
   the form of a reversible spell, the pick of each choice group, a kind select
   where a spell's rows offer `vsKinds` choices, the caster level where
   nothing resolved one (marked as set by hand in its tooltip), the spell's own
   save modifier as a toggle (off by default; the figure is the import's, read
   at the caster level, and joins the throw as one part named by the spell), a
   situational save modifier, the card's visibility, the targets bucket and each
   verdict. A verdict that blocks a Player disables Cast for that form. Each
   effect row leads with a cell in the character sheet's tone (`is-neg`,
   `is-pos` or the neutral one) holding a condition's status image or a glyph.

   *The targets bucket* is the seat's own `game.user.targets`, not a list of the
   window's. A row's X is `setTarget(false, {releaseOthers: false})` on that
   token; the Add my token button is `setTarget(true, {releaseOthers: false})`
   on the caster's canvas token; T on the canvas and the key on the board change
   it too, and the window re-renders on `targetToken` (this user's, debounced)
   and unhooks on close. A drop on the bucket's strip is a Token (targeted) or an
   Actor: one active token on the scene is targeted, none gives a notice, several
   a notice that asks for the token itself. Targets are per user, so the bucket
   uses no GM-only call and works at a Player seat. Each row shows the measured
   distance (tooltip: the parts, from `cast-range.mjs`), the weapon pick for a
   holder of a gated row (a pill per live weapon of that token's actor, each
   marked magic where lib's `isMagical` says so; the pick is stored per token
   uuid and the default is the equipped weapon, else the first), the throw split
   input per token, and chips for the verdicts that name it. The engine reads
   the seat's tokens and gaps again after the answer, so a target changed while
   the window was open is the one cast on. `wait()` resolves null on close. A pick option is one or
   more rows: rows sharing a `pick` and a `pickOption` are one option, a row
   with a `pick` and no `pickOption` is its own option keyed by its row key
   (`cast-rows.mjs` `optionTokenOf`), and the choice stores the option token.
   Its label joins the `describeSpellEffect` reading of each of its rows. Where
   a range could not be measured the dialog says so beside the targets. A
   thrown row whose count is above one, with several targets, offers a split of
   its throws: a number per target, round-robin by default, its tooltip naming
   the count's parts; the total is read as it is typed, and a total over the
   count shows its verdict and stops a Player (a split shown for a choice's
   option or a form not chosen is hidden and answers none).
2. *The verdicts* (`cast-plan.mjs`), a Player blocked and a Judge warned: the
   spell on a list and on none the class casts from (`offList`, which stands
   in place of the slot verdict), no
   slot at the spell's level, several targets for a thrown row whose count is
   one or blank, a split of throws over the row's count (`tooManyInstances`,
   judged on the answer, before the spend), a
   condition that forbids casting, and `oneBearer` where a kept row is gated on
   the weapon and the seat has not targeted exactly one token; in a begun fight,
   `declarationLost`, `noDeclaration` and `declared` ("A declaration", below);
   and `concentrating`, which is always a warning. `outOfRange` and
   `tooManyTargets` are not judged at a declaring, since the gap is measured at
   the turn, on the declared targets. They are checked after the dialog and
   before anything is spent.

   *Range* (`cast-range.mjs`) is measured per target, centre to centre. The
   spell's `range` gives a figure in feet only for a distance, a touch-or-
   distance, or a distance per caster level (the figure times the level, read
   once a level is known); every other shape and a blank figure judge nothing.
   `readWorld` measures each targeted token against the caster's token with
   lib's `tokenGapFeet` (the scene grid's `measurePath`, in the scene's unit).
   A creature, recipient, Hit Dice pool or object target must be within the
   range; a target of an area spell within the range plus the area's reach
   (`cast-area.mjs` `areaExtent`: its radius, else its length). A model with no
   such reading, a blank area extent, no caster token and a target on another
   scene give no verdict, and the dialog notes that the range was not
   measured. The verdict line names the targets out of range; its tooltip gives
   each one's measured distance, then the range's parts (the figure, the caster level, the
   reach) and the spell's page reference, all from the world's figures. The
   relay does not measure again. *A target count* the import read (`target.count`,
   at the caster level) caps the targets, and `tooManyTargets` says how many are
   over; a blank count caps nothing.
3. *The spend*, once: the seam's `spend()`, and `adjustPool` for a vancian
   tradition (`cast-capacity.mjs` `spellCapacity`: the tradition the cast was
   pressed under where the spell stands on it (`options.tradition`, which the
   Magic tab's row sends), else the first of the class's traditions whose key
   or label a list of the spell names; its slot at the level that list gives
   the spell less what the actor spent; a
   points tradition is shown and not spent; a spell whose own flag names a list
   and none of the class's (`isOffList`; the system's class field never puts a
   spell off list) has no tradition, spends no slot and is not
   read against core's count; with no tradition otherwise, core's
   `system.spells` count less the summed `cast`; else unknown and no verdict).
   The spend also ends what the caster holds by concentration (`concentrating`
   always warns and never refuses): the caster's held records are deleted by id,
   naming the cast as the cause, after the spend and before any record of the new
   cast, and the cast waits for each end's card ("Concentration's end", below). A
   cast that resolves a declaration spends nothing ("A declaration", below).

   *The failure throw* (`cast-fail.mjs`) follows the spend and the cast's id and
   comes before the tradition's procedure and every row. A caster who is
   Disfavored makes it on a divine cast and one who is Forgetful on an arcane
   cast (`castFail` in `lib/conditions.mjs`; the catalogue is "Conditions" in
   `docs/lib/MODEL.md`). The cast's kind (`spell-logic.mjs` `castMagicKind`) is
   its tradition's: the key, then the label, that reads `divine` or `arcane`; a
   tradition of any other kind has none. A cast through no tradition is of the
   kind of the one list the spell prints on, and a spell on both lists or on
   neither has none. With no kind there is no throw. The die and the top of the
   band of low results on which the spell fails are printed figures, read from
   the `conditions` document (RR Appendix B), and with either unregistered the
   throw is not made, the cast goes on, and the card's row stays blank. The die is
   rolled through `deps.rollDie`, a real `Roll`, which rides on the card's message
   so its dice show. A result in the band fails the spell: the slot or point
   stays spent, the card posts with the throw's section and nothing else (no row
   rolled, no target, no record, no creature, no seal), and the run returns
   `failed: true`. A result above the band shows the same row and the cast goes on.
   The card stores the throw as `card.castFail`, `{condition, die, edge, rolled,
   failed, cite}` (with `judge: true` where a Judge's override in the Ruledata
   Browser holds the condition's row), or `{condition, blank: true}` where none
   was made, and `castCardView` draws it as the first section: the condition's
   name, the result and "Failure" or "Passed", its tooltip naming the die, the
   result, the band's top and the page (the one the importer recorded, else the
   module's own reference to the condition's page), or, for a Judge's figures,
   that the Judge set them. The condition ends by the Judge's hand at
   the condition palette: nothing here ends it.
4. *The caster level* (`cast-level.mjs`): the typed figure, else the matching
   tradition's caster-level ladder at the class level (the class level where the
   ladder is blank), else a monster's spellcasting level; never defaulted. It is
   asked for only where the duration, the range, the target count, the area's
   size or a row (its `value` or `max`) scales with it.

   *The invocation level* (`cast-level.mjs` `invocationLevel(ctx, answer)`) is a
   second figure, apart from the caster level and never defaulted from it. A
   spell reads it two ways: a row bounded by `invocationFrom` and `invocationTo`
   (both counted in, a blank side open), and a LevelValue keyed on the
   `invocationLevel` scale. It is offered where the tradition has a cap
   (`traditionCapAt`, the classes feature's, read through `castReading`'s `capAt`
   and left on the register call's `caps` by spell; with none every level is
   open) or where a raw row or figure reads the scale (`readsInvocation`, judged
   before a gate drops a row, since with no level set the kept rows show no sign
   of it). The answer is `invocationLevel`, a whole number from one up; the
   result is `{value, source, cap}`, `source` being `chosen` under a cap and
   `hand` without one. `overCap` (above the cap) and `invocationUnset` (a row or
   figure reads the scale and none is set) are verdicts: a Player is blocked, a
   Judge warned. A cap that no row reads never makes the level missing.

   `rowsOfMode`, `rowsForMode` and `pickGroups` take `at = {invocationLevel}`.
   They drop a bounded row outside its range, and every bounded row when no level
   is set, and return the standing rows with the scale's conditionals flattened
   (`flattenAt`: a rung's value, null below the first rung or with no level).
   `castFiguresOf` and `castGateExtrasOf` flatten the target and save figures the
   same way. A row keeps the key and position it has in the whole spell, so a
   `#<index>` key does not move with the level. Only conditionals on this scale
   flatten: a figure on any other scale comes back as written. A range, a duration
   and a casting time are `num()`, so they do not follow the level. A flattened row
   is a copy and is never written back to the spell. The level rides
   `card.invocationLevel` (with `card.invocation {source, cap}`, which the note's
   "Invocation n" and its tooltip read), each record's `invocationLevel` and
   `pending.invocationLevel`, and every place that turns a card back into rows
   reads it as `castAt(card)`: the relay, the recurring prompts' rows and presses,
   the card's Apply and Throw presses. The register's `makeSelfReach` reads gated
   rows at the spell's cap, found on that call, since lib hands the reach a
   rebuilt entry that carries none.
5. *The rows*: the mode's rows less the rows of each choice group's unpicked options.
   A damage row with no throw and a heal row are rolled once for the cast; a
   damage row is asked through lib's `magicDamageSpec`, so the caster's
   modifiers that opted in apply and no melee row does. A damage row with a
   `delivery` is thrown through the system's own pipeline as the `magic` attack
   type on a carrier (lib MODEL, "A spell's damage on the attack seam"), once
   per instance (below); a hit's `damageTotal` is that instance's amount. A modifier or ward
   row is a buff part where it waits for a roll (`cast-mods.mjs`, below) and a
   section of the card with an entry per target; any other row kind, and a
   modifier that stands, is a line on the card from `describeSpellEffect`.

   *Instances* (`cast-instances.mjs`, `cast-throw.mjs`). A damage or heal row's
   `value` is its instance count, a LevelValue read at the caster level
   (`modifierFigure`, never a defaulted level) and held to its `max`; a row that
   never authored one acts once, and `instanceCount(row, level)` answers
   `{value, parts}` with the figure, the level and the cap as the parts. A
   count the import left unread (`value` or `max` in `unread`), one that needs a
   level none resolved, and one that resolves below one are blank
   (`value: null`): nothing is rolled or thrown and the card carries the page
   reference alone. A row with no throw rolls once for its count: its roll is
   `scaledRoll(roll, count)` (a single `NdM` term takes `count` times its dice,
   any other formula repeats joined with " + "), derived in `rowSpecOf`, which
   the cast and the relay's bounds both read. A row with a throw is thrown
   `count` times, split among the non-self targets: the seat's typed split by
   target position, else `allocate` (round-robin, the first targets taking the
   remainder), kept on the card as `allocation[rowKey][targetKey]`. A count of
   one is the first target's alone (a Judge warned of the rest, as
   `severalTargets` says). Each target and row has one entry, `instances:
   [{state, throw, rolled, critical}]`, thrown in turn with one core
   `makeAttackThrow` each. Before a throw the seat's targets are set to that
   instance's one token (`canvas.tokens.setTargets([id], {mode: "replace"})`,
   `withOnlyTarget`) and restored in `finally`, so core aims the throw and its
   card at the token the instance is for; a token off the viewed scene is not
   thrown at, its instance stays at Throw and a notice says so. A cancelled
   core dialog stops the sequence: that instance and those after it wait at
   Throw, and the entry with them, so it applies whole when a Throw press has
   thrown them all. The Throw press narrows the targets the same way, and with
   no target on the card takes all the row's throws at the presser's first
   target. A request to apply an entry carries its hits (`requestOf`); `amountOf` runs
   per hit, so each hit rounds and meets the target's defenses alone, the
   amounts are summed, and the entry writes one `adjustHp` and takes one Undo; a
   hit the module cannot price makes the whole entry the Judge's and writes
   nothing.

   *A buff.* A recipient's modifier and ward rows are one record, which carries
   lib's flag `flags["acks-extras"].rollMods` and holds no status and no change.
   `modParts` turns a row into a part (`{key, on, value, itemId, gate,
   stacksWith, notStacksWith, provides}` and the row's scope fields) only where
   `modifierDisposition(row, {bearer: true})` says it waits for a roll and its
   target is attack, damage, AC or a save; a ward row is a part with no figure.
   A figure is the row's flat value, or its level-scaled value where the cast
   has a caster level, and a blank one writes no part and shows its page
   reference alone. Every part provides `SPELL_RECORD_CAP`, so two spell
   records never add and the larger applies. A row gated on the weapon names it:
   the seat's one targeted token and the weapon it picked are `card.item`, the
   part carries the weapon's `itemId`, and lib's item gates (`weaponMundane`,
   `weaponMagical`) are read at the roll, so a magic weapon is never refused at
   the pick. With no weapon named such a row is a line, written for nobody. The
   record is timed by the cast's duration only where the cast is timed and the
   rows last, carries its own `startTime`, names the caster's alignment as
   `sourceAlignment`, and is read by lib at the attack, the attack against its
   bearer and the bearer's save (lib MODEL, "A record's modifiers at the roll").
   A dry run at the cast reads which of the weapon's parts would yield to the
   weapon's own bonus (`registerItemBonusSource`; equipment registers masterwork)
   and tells it on the card; the roll decides again.
6. *The resists*: where the spell saves (`save.kind` blank or `save`, a category
   other than none), each target rolls lib's `saveThrow` once for the cast, with
   the situational figure, the roll kept as labelled parts. The throw is rolled
   only where the save governs an entry the cast opens on the target: a damage,
   heal or condition row with a figure, aimed at the target and decided by no
   attack throw, and that no gate exempts (below). A buff, the caster's own row, a thrown row and a row that is
   only a card line call for none. A row's `saveEffect`
   wins over the spell's. A passed save leaves nothing (negates) or half (half);
   any other effect is left to the Judge (`saveFractionOf`).

   *The gates* (`cast-gates.mjs`, pure). `targetGate({actor, extras, row,
   level})` answers `{affected, noSave, why: {key, parts}, immune?}` for one
   target and one of the spell's own rows. Every figure is read from the world and
   none is shipped. `target.hdCap` is the most Hit Dice a target may have for the
   spell to touch it, so a target over it is unaffected on every row (the cap is
   inclusive: a target at it is affected), and `target.hdBelow` is a strict bound
   a target must stay under. `save.exemptBelowHd` is the Hit Dice below which a
   target makes no save and takes the effect as on a failed save. A row's
   `exemptSizeFrom` exempts a target of that size or larger from that row only,
   and its `exemptSizeOver` one strictly larger, both on the monsters feature's
   size ladder (lib's `actor-read.mjs` `sizeKeyOf` and `rankOfSize`, which lib's
   conditions also read through `sizeRank`).

   `target.filters` gate through the target's creature kinds (`kindGate`,
   `KIND_RULES`): `living` fails on undead alone and is a condition of its own;
   `undead`, `enchanted`, `humanoid` (humanoid, beastman or character), `animal`
   and `plant` are alternatives, any one of which admits a creature. A creature
   with no known kinds is not gated, a list holding a filter no rule decides
   cannot exempt on its alternatives, and every other filter is shown on the card
   and gates nothing. A target's own records can also exempt it (lib's
   `recordImmunity`): a record that grants immunity to the spell exempts it from
   every row, and one that covers every condition a row writes exempts it from the
   row; a row covered in part stays affected, with the covered conditions listed
   as `immune`, which the row's applier leaves unwritten.

   A target's Hit Dice are `hitDiceOrLevel` (a character's class level; a
   monster's rating with its bonus ignored). Both Hit Dice figures are
   LevelValues read at the card's caster level through `modifierFigure`, so one
   that scales by level and meets no level gives no gate, a blank one gates
   nothing, and a target whose Hit Dice are unread (blank or none) is gated by no
   Hit Dice figure. The cap and the bound are checked first, then the kinds, then
   immunity, then the sizes, and a target that is unaffected makes no save to
   skip. `why` names the gate that decided (`hd`, `kind`, `size`, `immune`,
   `noSave`; `GATE_KEYS`) with its parts: the target's own figure or kinds, the
   threshold, and the caster level where the threshold scales. `levelNeeded` reads
   `hdCap` and `exemptBelowHd`, so the dialog asks for a level where either
   scales. The spell's figures come from one reader, `castGateExtrasOf` (`target`
   from the copy or its twin as `castFiguresOf` reads it, `save` from the copy),
   on the casting client, the card's presses and the GM's relay alike.

   `buildTargets` asks the gate per token and row. A row the target is exempt
   from has the entry `{state: "exempt", gate: why}`, a thrown row's and a
   modifier row's included, and nothing is rolled, thrown, written or recorded
   for it: the cast's throw loop skips the target, dealing the default split
   among the others, and a throw a typed split assigns to an exempt target is
   spent. A save is rolled only for a target with a governed row left. For a
   target below `exemptBelowHd`, `rollResist` rolls nothing and returns a failed
   save marked as no save (`noSaveResist`: `success` false, no `total` or
   `target`, `noSave: why`), so the application reads it as a failure: the whole
   amount where the save would have halved it, the loss a failed save runs
   (`loseStates`), the record's `resist`. The caster's own target is gated by
   none. The card prints Exempt, or No save in the target's save column, each with a
   tooltip naming the target, the parts and the spell's page reference; the Throw
   press with no target on the card reads the gate before it throws.

   The relay recomputes it on the GM's client. `worldFor` builds `gateOf(row)`
   from the target's actor, the spell's own figures and the card's caster level;
   `checkApplyRequest` refuses an entry the card holds as exempt, or the
   recompute exempts, whatever state the card calls it (`exempt`); a no-save
   failure stands only where the recompute says the target makes no save, and a
   rolled save never stands for a target that makes none (`badResist`); and
   `applyOnTarget` skips an exempt entry (`skipped: "exempt"`) and applies a
   no-save target as a failure whatever resist the card carries.

   *The save meets the target's defenses.* The throw is made against the damage it
   resists: `resistedDamage` is the union of the types of the spell's own damage
   rows for the mode and picks that the save governs (no throw decides the row and
   it is not the caster's own), and its extraordinary mark where every such row
   states the same one, else none. A condition alone resists no damage and the
   throw meets no defense. `lib/saves.mjs` adds the target's defenses against it
   (lib MODEL, "Damage against defenses"): a creature immune to every type passes
   with no roll (the resist is `{success: true, total: null, auto: {label,
   source, types, cite}}`), a resistant one gains resistance's save modifier as a
   labelled part, and a case the module does not price (a blank figure, a defense
   covering only some of the types dealt, an unstated quality a band waits on) is
   listed on the resist as `defensePending` and changes nothing in the number.
   A spell whose rows deal different types is thus saved by a defense only when
   the target's defenses cover all of them.
7. *The card* (`cast-card.mjs`): lib's roll card, one section per rolled row, one
   row per target, one entry per target and row in `flags["acks-extras"].castCard`,
   rewritten per seat by a `renderChatMessageHTML` hook. The caster's own record
   is written first. For a concentration (`castDuration`'s `held`, with its `cap`
   and `tail`, which leave the duration untimed for every caller that tests
   `none`) it is written whatever the rows are: status-only, `concentrating` or
   `concentrating-and-stationary` by the kind held, with `held` and `tail` in the flag,
   flag-timed by the cap where there is one. For any other duration it is written
   only where the duration is timed and a row lasts, or where a row recurs on the
   caster's turn ("Recurring rows", below).
8. *The application* (`cast-apply.mjs`), where the seat had targets, for each
   target on the right client. The amount is the roll through the save's fraction,
   then the target's defenses, then `amountAfter`'s one rounding, to `adjustHp`
   with multiplier 1. The defense stage is `defenseStage` over `actorDefenses` of
   the actor the writing client resolves (read there, as it stands) and the types
   and extraordinary mark of the spell's own keyed row; a heal row takes no stage
   and neither does a condition row. An immune target is 0 and writes nothing; a
   case the module does not compute (lib MODEL, "Damage against defenses") is the
   Judge's, in the state the partial save already has: no amount is written, and
   the entry keeps `defense {label, band, types, source, cite, why}`. An entry
   stores every step (`steps`: the fraction, each defense, the rounding). The
   card's tooltip on an applied figure lists the roll, each step and the amount
   applied; a defense is named there, on the save's part and on the line of a
   Judge's case to a Judge and to the target's owners, and every other seat reads
   "a defense" with the figures. A Judge's case reads the defense and its page
   reference on the line, with the page reference alone as the tooltip. A
   condition row writes one record per condition, the effect Foundry builds for
   that condition (`statusEffectData`, `lib/held-condition.mjs`: `fromStatusEffect`,
   the registered entry where it cannot): the condition's status, the statuses
   its entry brings, and its `system.changes`, whole, and never the entry's
   static `_id`. A record names one condition and `spellEffectData` holds it to
   what the builder returned; a buff or a pending record still holds no status
   and no change. A figure counts once however many effects carry its condition
   (`countsOnce`, `lib/roll-mods.mjs`), so a second carrier writes no change
   out. A condition with no changes in the system's list writes its status
   alone. The record is timed by the row's `lasts`: from the cast's
   duration for `duration`, and for `nextTurn` and `rounds` by the record's life
   ("A record that lives", above), the entry keeping what was written (`life
   {kind, count, formula, detail, turn}`) for its line and tooltip, which name
   the count, the roll and which end was written; a failed save runs `loseStates` first, so the cast's own grant is
   not what is lifted. Two casts of one condition leave two records and one
   condition, which stays while either record stands. A target's modifier and
   ward entries are one group: they are applied in one request, write one buff
   record, and each entry names that record, so Undo on one of them
   takes the record off for all (its tooltip says so). A buff is not resisted
   and has no amount, so the save is not rolled for it and the amount bounds
   skip it.

*The relay.* A seat writes the targets it owns and sends any other to the GM's
client through `magicCastApply` on lib's socket transport. The handler
authorizes against `requestUserId`: the message's author is the requester and
owns the caster, the card's spell is an item of the caster, each row is in the
spell's rows for the card's mode and picks, each amount is within the bounds of
the row's own roll as recomputed there (a thrown row keeps the system's floor of
one and doubles its dice on a critical; a modifier or ward row has none; a
thrown row's hits are each checked against that one roll's bounds, the row's
count is recomputed from the spell's row at the card's caster level and the
card's split of it may not exceed it, a target's hits may not exceed the hits its
entry holds, and an entry that holds instances is applied by hits alone:
`tooManyInstances`, `badAmount`, `badRow`; a condition row's rolled rounds are
within the reach of the spell's own formula: `badRounds`), the
target's save is recomputed against the caster and the caster's token the card
keeps (`casterTokenUuid`, read only where it is a token of that caster) and the
damage its save resists (`resistedDamage` over the spell's own rows), so the
target's defenses join the recomputed throw as they joined the rolled one, and its
total lies within its formula (a save the card keeps as an `auto` pass has no roll:
it stands only where the GM's client recomputes the same pass from the target's
defenses, and neither the card's word nor the request's is enough), a weapon the card names is a weapon of the
target's actor (`badItem`), a request naming one entry of a modifier group
names every open entry of it (`badGroup`), and the entry is neither written nor
in flight. Every record is built from the spell's own rows for the card's mode
and picks, never from the card's display rows, on whichever client writes: the
GM's client recomputes the duration from the spell and the card's caster level
(a `dice` duration cannot be recomputed, so the card's figure stands where it
lies between the formula's extremes, else the shortest), and reads the spell's
id, page and the caster's alignment from the documents, and the amount is the one
the seat's path makes, with the defenses read from the target's actor on the GM's
client (step 8); nothing of it is taken from the request but the rolled figure within
its bounds. With no GM connected the entry stays
pending and the card's Apply stays. A card cast with nothing targeted posts the
rolls and an Apply that takes the presser's targets; a thrown row waits on a
Throw press. Apply on a target's entry (`canPressCard`) is for a GM, the user who
cast, and any user who owns the caster: a seat that cannot edit the card asks the
GM's client, whose `checkApplyRequest` tests the asking user's ownership of the
caster and not the card's author. Throw is drawn to a GM and to a seat that owns
the caster, and the Apply that takes the presser's targets to `canPress`. A press
runs on the presser's client (a Throw opens its dialog there), and the card's write
goes there too where the seat can edit the card (`canWriteCard`: a GM or the user
who cast). Any other seat asks the GM's client through `magicCastWrite`, one
handler whose payload's `op` is `throw` `{messageId, rowKey, targetKey | null,
tokenUuid, instances, row}`, `targets` `{messageId, tokenUuids}` or `revert`
`{messageId}`. Its pure checks (`checkThrowRequest`, `checkTargetsRequest`,
`checkRevertRequest`) read the caster, rows and gate from the documents and the
sender's ownership from the asking user, and the write takes only a throw's own
figures. A seat asks first whether a GM is connected (`gmReachable`), since a throw
and a revert are spent before their write is asked for, and a second press of the
same entry on that client passes while the first is open. The refusals are in
DECISIONS, "A cast card's Throw, Apply to my targets, Undo and Revert follow the
caster's ownership through the GM's client".

*Undo* (`entryActions`, `undoBy`) is offered to a seat that owns the target's
actor (`"target"`) and to a seat that owns the caster (`"apply"`), and
a GM is both: the hit points return to what they were, the records the entry made
are deleted, lifted effects are recreated and a destroyed mark is cleared. The
apply seat is drawn none for an entry that lifted effects, marked a weapon
destroyed or timed a life, since those sit on a target it does not own. A seat
that can write both the card and the target's actor takes the entry back itself;
any other asks the GM's client through `magicCastUndo` `{messageId, targetKey,
rowKey}`. `checkUndoRequest` (pure) refuses `noCard`, `badTarget`, `notUndoable`
and `notOwner`; for a requester who does not own the target it also refuses
`needsOwner` (an entry that lifted, destroyed or timed something, or whose row has
no bound), `moved` (the target's hit points are not where the entry left them)
and `overBound` (a change against the row's direction or beyond its reach, from
`boundsOf` over the spell's own rows). On every client `deleteRecords` deletes
only the target's effects whose spell-effect mark carries the card's `castId` and
`casterUuid`, and an in-flight set keyed by message and entry passes a second
press by. A press kept by the check is told `undoKept`, one refused for ownership
`undoRefused`; with no GM connected the transport says so.

**Caster abilities** (`cast-abilities.mjs`, pure; `cast-ability-use.mjs` the
live side; `cast-ability-tips.mjs` the tooltips). A caster's `spellcastingMod`
rows, gathered by lib's `spellcastingRows`, buff a cast at three places, named by
a row's `target`: the caster level, the save and the damage. The importer's half,
authoring the rows from the Judge's copy, is `docs/importer/MODEL.md`.

*Which rows match.* A row narrows on schools (the legacy `school` string with
them, matched against the spell's type and schools), elements, `bySelection` (the
ability's own `selections` against the spell's elements, type and schools), save
categories, and a named spell (told by cookbook id, else uuid, else folded name).
The fields AND, the members of one field OR, and a word matches in its folded
form, singular or plural. A row with no narrowing field matches nothing, and a
row's `ifHas` must be held. The spell's facts come from the copy and, where it
holds none, its library twin (`spellFacts`). A row with a blank figure is kept
and applies nothing, so its tooltip can still carry the page reference.

*Stacking.* Two abilities add unless a row names the pair (lib's `stackingPart`
and `resolveStacking`), and the rows of one ability never add to each other: the
one best for the caster stands, the most negative for a save. A part that lost
is kept, marked `yieldsTo`.

*Where they land.* The caster-level parts go onto the level (`castAbilityLevel`;
a level typed by hand takes none and lists them, and a level nothing resolved
stays null). A save part joins the target's own throw, keyed `ability:<row>`
(`castSaveParts`). A damage part is added by an attack contributor on the spell's
carrier (`abilityDamageContributor`), a `perDie` part once for each die of the
scaled formula. Every site gathers live from the caster, so the cast, its presses
and the relay read one answer; an ability's per-day uses and slots are never read.

**A cast the window does not take** (`cast-gate.mjs`, registered at `init`
after the cast claimant, so it is offered only what that one declined). The
gate takes the cast of a spell item on an actor the seat owns whose bound class
casts from at least one list (`listTraditions`): in practice a spell made by
hand, with no effect rows, reached from any cast door. It reads the standing
with `castReading`, the list the cast was pressed under included, and judges
it with `listGate` (`cast-plan.mjs`), as the Magic tab's row does: `offList`,
or `noSlot` where the capacity read is a list's own slot row and never where
it is the system's count. A Player's blocked cast shows the reason as a
notification, and the seam's `spend()` is never called, so no count rises and
nothing is written. A Judge's shows the warning and goes on. The cast itself
stays the system's (`spend()`: its count and its card), and where it ran and
the cast spends from a list's slots (`spendsFromPool`) the list's used count
rises by one, the write the cast window makes. No window opens. A spell that
names no list is read against no list: it is never refused here and writes no
pool. Where the world holds no slot maximum for the list nothing blocks. A
character with no class bound, a class that casts from no list and a monster
are declined, so the system's cast runs as it did. The gate takes every cast
the window declines on an actor it answers for, so a claimant registered after
it is not offered one.

**What a caster can cast now** (`repertoire.mjs`, the castable-spell source)
reads the same `castReading`, so a spell that is off the class's lists is not
in the register.

**A declaration** (`cast-moment.mjs`, `cast-declare.mjs`, registered at `init`).
`castMoment({combat, combatant, castingTime})` answers where a cast falls: `free`
where no begun fight (`started`, or core's `acks.initDone`) holds the caster's
combatant, `long` where one does and the casting time is longer than a round,
`resolve` where the tracker's current combatant is the caster's and its
initiative is rolled, `declare` at any other moment. A time is longer than a
round by its unit and with no conversion figure: a `timed` time of more than one
round, or of any other `TIME_UNITS` unit (`longerThanRound`). The time is the
procedure's `castingTime(ctx, answer)`, else the spell's own (its library twin's
where the copy prints none), and it is read again from the dialog's answer in the
dialog and from the final answer in the cast. Which fight holds a creature is
`heldFight` (`cast-fight.mjs`), which the cast's reading of the world, the
bearer's turn count and the recurring Next round all ask: a begun fight on a
scene holds it only where that scene is one a token of it stands on, and a begun
fight with no scene holds it wherever it stands (`fightHolding`'s `scenes`;
`combatSceneId` reads a fight's scene from its stored id, else its scene
document). The creature's scenes (`casterSceneIds`) are read from every scene's
tokens and never from the canvas in view: a given token's scene, else a
synthetic actor's token's, else each scene holding a linked token of the actor,
and none at all leaves only a sceneless fight to hold it. A `long` cast is never declared:
`longCast` blocks a Player and warns a Judge, whose cast resolves at its confirm
and whose card names the time (`card.castingTime {value, unit, source}`). A
declaration being resolved stays `resolve`. A summons is declared like any other cast ("Casting a summoning spell", above). At `declare` the dialog's
button reads Declare and, at its confirm, the cast checks capacity, spends once,
ends the caster's concentration, writes a status-only `casting` record and a
status-free pending record (`pending {spellUuid, <the answer's fields>, combatId,
round, declaredRound, at}`), and posts no card. The answer's fields include the list the
cast was declared through (`tradition`), and the resolving cast reads the world through that list
again; a record stored with none resolves through the first list the spell stands on. The dialog's pinned footer carries
a note at `declare`, left of Cancel and Declare, that names the fight, says what the
caster's turn does (a summoning's creatures are placed, any other cast is cast) and
says the slot is spent at Declare; the body holds no such line. `ctx.fight` feeds it:
`declaredFightOf` (`declared-fight.mjs`, Foundry-free) turns a fight and a round
into `{state, scene, round}`, `fightPhrase` words it ("the fight on <scene>", "a
fight with no scene", each with ", round <n>" where the round is known), and the
note reads empty where no fight answers. A Judge's seat at `declare` also reads a
warn line in the footer's verdict list naming that fight and has a **Cast now**
button between Cancel and Declare; the press answers with `castNow: true`, which
`castSpellRun` honours only from a GM seat, taking the `declare` moment to `free`
(the cast is then judged, spent and posted as one no fight holds, and writes no
declaration or hand-flag clear). The line and the press are severity by the seat's
role, the way `castVerdicts` reads `isGM`, and not a permission; a Player has
neither. `castNow` is read by the run alone and is not one of the stored fields.
The answer's fields are one table,
`ANSWER_FIELDS` in `cast-declare.mjs`: mode, picks, casterLevel, invocationLevel, situational,
visibility, pickKind, items, saveMod, the uuids of the seat's `targets` at the
answer, the throw `allocation` by row key and token uuid, the tradition's
`procedure` answer and the `procedureKind` it belongs to. A later field is
added to that table and nowhere else. `round`
is the round whose turn of the caster's takes the declaration back (`lapseRound`:
this round where the caster's turn is still to come or its initiative unrolled,
the next once it has passed); `declaredRound` is the fight's own round at the
declaration, and a record written before it was stored reads as "round unknown".
The pending record alone is the declaration. The caster's Magic tab shows it
(character-sheet MODEL, "The Magic tab"): `declarationShown` picks, of the spell's
records, the latest that is not lost (a lapsed declaration is deleted with its
records at the caster's turn, so one that stands waits for it); a record whose fight
no document answers is still shown, naming no fight.
Core's combatant flag `acks.prepareSpell` follows it, written by the GM's client:
a Player cannot update a combatant, so a seat asks through `magicDeclareFlag`,
which accepts it from a user who owns the combatant's actor (and, to set the flag,
while a declaration of that actor names the fight); with no GM connected the flag
is left alone and nothing depends on it. A flag set by hand with no record to
explain it counts as a declaration for the missing-declaration verdict, and its
cast runs fresh, asks and spends. At `resolve`, an unlost pending record of this
spell and fight resolves with its stored answers on the targets it declared,
whatever the user's own targets are at the turn: no dialog, no capacity check, no
spend, the other verdicts still checked. The cast runs on the client of the user
who presses it, the caster's owner or a Judge casting for it, and no turn hook
casts. That client finds each stored token again by uuid (`declaredSeat`; a
deleted token, scene or actor is gone), makes the found ones its user's targets
and no others (`retarget`: `setTarget(true, {releaseOthers})`, on a token with a
canvas object, so one on another scene is in the seat and not on the canvas) and
holds that seat to the end of the cast without reading the user's targets again.
A record with no `targets` (written before they were stored) reads the user's
targets as they stand; one with an empty list resolves on nobody. The dialog
opens, spending nothing, where a declared target is gone or a stored weapon is not
a weapon of the one target: it opens prefilled with the stored answer (`ctx.initial`,
which `initialState` merges, copying it) and the remaining targets, after a notice
naming what changed, and the cast reads the bucket again at its answer as any
dialog cast does. The flag is cleared and both records deleted at the resolution.
Lib's `STATES_LOST_HOOK`, for ids that hold `casting`, stamps the caster's pending
records `lost {cause, at}` and clears the flag; a stamped record gives
`declarationLost` at the turn, no record `noDeclaration`, and each blocks a Player
and warns a Judge, whose cast then runs fresh with a spend. A second declaration
gives `declared`, blocked for a Player; a Judge's replaces the first, which stays
spent. The primary GM deletes the records of a caster's declaration (and clears the
flag) when that caster's turn that reaches its `round` ends with it unresolved
(`turnEnded`: the round advances, or the tracker moves forward to another
combatant; the tracker re-sorting after an initiative roll ends no turn), and when
the fight is deleted. A Judge's fresh cast through a lost declaration ends it. The
spend stands. The client that saw the loss also runs the tradition's `lost` for
a record that names a `procedureKind`, once for each cast.

**A tradition's procedure** (`cast-procedure.mjs`, Foundry-free; magic's api
exports `registerCastProcedure` and `procedureOfKind`). A casting tradition's
kind registers one procedure; a second registration of the kind replaces the first
and the first's handle then does nothing. Every member is optional: `fields(ctx,
answer)` (field specs, `lib/field-spec.mjs`), `band(ctx, answer)` (`{template,
context}`, a partial for what a field cannot say), `verdicts(ctx, answer)`
(`[{key, notice, warn?, tip?}]`: `warn` the words a Judge's warning reads, `tip` the
page), `castingTime(ctx, answer)`, `perform(ctx, answer)`,
`lost(ctx, declaration)`, `revert(ctx, undo)` and `buckets(ctx)`, and a `label`, a
lang key the tradition owns that names the band's heading (a string, never a
function; the registration refuses any other). The `ctx` is
`{actor, spell, tradition, classItem, invocationLevel, casterLevel, moment,
combat, source, roll, now}` (`castId` too for `perform`), and carries no role: a
procedure reads the actor and the documents, never the seat's server role. A ctx
whose `source` is not `spell` is given no procedure. The procedure is found by the kind of the
tradition that cast the spell (`world.tradition`), and the claimant finds it the
same way, synchronously, through the classes feature's `classForActor` injected at
registration (`registerCastSpell({classFor})`). The answer to a procedure is one plain
object, `answer.procedure`: the field values coerced to the specs, the controls of
its band (named `procedure.<key>`), and the reserved key `buckets`,
`{bucketKey: [{uuid, qty, fit}]}`. A member that throws is logged and left out.
The buckets' key belongs to no field and no control: a field spec keyed `buckets`
is left out, the dialog's read of `procedure.<key>` skips it, and a value in its
place that is not a list per bucket reads as no entries. An entry exists only by
a drag of a real document (lib's `bucket.entryFromDrop`); nothing typed makes one.

The dialog draws the fields and then the band in one band between the spell and
the saves, and loads the band's partial before it renders; a partial that cannot
load is left out. The band's heading names the tradition (`procedureHeading`): the
procedure's `label` localized, else the tradition's own label, else the generic
Invocation heading for a tradition with neither. The cast hands the dialog both in
`ctx.procedure` (`label`, `traditionLabel`). The cast's verdicts add the procedure's
findings, each taking the plan's severity (a Player blocked, a Judge warned) and
reading in its own words (`notice`), and add `ritualPending` for a spell whose
`ritual` flag is set (no ritual is cast from the dialog yet).

An item a stored answer's buckets name that leaves its holder before the cast uses
it is struck from every pending record's answer (`stripLostItem`,
`cast-declare.mjs`). The `deleteItem` hook, and `updateItem` where the item's stack
is left empty (`hasStock`), run it on the client that made the change. An item's
uuid names its holder, so a move to another holder is a delete and the new uuid is
another entry. The records are every actor's and each unlinked token's; one this
client may write (`canUserModify`) is written, every bucket keeping its key so a
write that merges objects lands, and the rest are asked of the GM's client once
(`magicLostItem`), which re-reads the world and writes them only for an item that is
gone. Nothing is gated on ownership, a repeat writes nothing, and with no GM
connected the records stay. At the cast, declared or run fresh, each uuid still in
the answer is read again and an entry the world no longer holds is dropped without a
word (`withoutMissing`; a `power:` entry names no document and stays). The dialog
does not reopen, no notice names it and the plan has no verdict of its own for it.
What remains is judged by the verdicts of the bucket the procedure supplies: a
Player is blocked and a Judge warned. `perform` runs after the cast has its id and the caster's
concentration has ended, before the first row, at every moment but `declare`; a
declaration stores the answer and the kind and the turn performs on them.
`perform` returns `{proceed, sections, rolls, undo}` (a lone `section` is still
read as one): the card draws the sections above the rows' sections, `rolls` ride
the message and `undo` is data on `card.procedure {kind, sections, undo}`.
`proceed: false` posts a card with only the sections, with no row, record or
application, and a throw posts a card with no section and a line saying the step
did not complete. Where the procedure's `castingTime` stood, the card names it
(`card.castingTime`) at every moment, not only a long cast's. The `lost` ctx
carries the declaration's `castId`, `invocationLevel` and `casterLevel` (a blank
stored level is left out, never read as 0), `moment: "resolve"` and `resolve`
(`cast-declare.mjs` `lostContext`). A Revert button
(`magicCastRevert`, shown to a seat that owns the caster, for a card with
`undo` not yet reverted) calls `revert(ctx, undo)` with that data and marks
`card.procedure.reverted`. The procedure's revert runs on the presser's client,
which owns the caster it writes: `runRevert` takes the seat's answer
(`ownsCaster`) and refuses `notOwner` unless it holds, before the procedure runs,
and does not pass it on. The stamp is written there where the seat can edit the
card, and by the GM's client through `magicCastWrite` `{op: "revert"}` where it
cannot.

**The Invocation band** (`apps/cast-dialog-model.mjs`, `apps/cast-dialog.mjs`,
`templates/magic/cast-dialog.hbs`). One band between the spell and the saves, headed
by the tradition (`procedureHeading`; a tradition with no procedure still has its
own label, `ctx.traditionLabel`). It holds, in this order: the invocation level, the
procedure's buckets, its fields, then its band partial. The level is ONE select named
`invocationLevel`, offered where the tradition has a cap or a kept row or figure reads
the scale (`invocationOffered`). Its options are every whole level from 1 to the top
of the cap ladder (`traditionCapLadder`: the ladder the casting row's `levelCap`
names, its highest whole rung) or the cap if that is higher. A Player's options above
the cap are disabled and say so on their own face, with the cap named beside the
select and its tooltip naming the ladder and the class level; a Judge's can be chosen,
the select and the cap take the warn tone, and `overCap` joins the footer. With no
cap read every level is offered; with no ladder at all the level is a number box
marked as set by hand. The dialog opens on the cap (R.1), never on a default the cast
invented: `initialState` holds it, `answerOf` answers it as a whole number or null,
and a declaration stores and reopens on it. Every question the dialog asks of the cast
is asked at the level the seat holds: the verdicts, the reach, the gates, the pending
own-saves, the moment, the procedure's view and the pick groups and splits, through
`ctx.invocationAt`, `groupsAt`, `instancesAt` and the trailing level argument of
`verdictsAt`, `reachAt`, `gatesAt`, `pendingAt`, `momentAt` and `procedure.at`.

A procedure's `buckets(ctx)` are drawn as lib's inventory buckets (`bucketView`,
`templates/lib/bucket.hbs`) in the same band. `bucketStates` (cast-procedure) reads
each against the answer: its rows are the stored list, else its `initial`, each uuid
read synchronously through `ctx.resolve`, and a uuid the world cannot resolve is left
out; the answer carries the list (`buckets[key]`) and, for a `pick: "one"` bucket,
the pick (`picked[key]`, a reserved key like `buckets`), so a seat that never touches a
bucket still answers what the cast reads, and a declaration stores both. The pick is
the seat's while that row is still held and usable, else the policy's `opens`. The
window holds a drop zone on `[data-bucket-drop]` (lib's `entryFromDrop`: a real
document, once, of a kind the policy takes; no typed entry exists), and the three
`BUCKET_ACTIONS`: X removes a row, the chip cycles a fit, a radio picks. It holds only
the seat's own picks on the answer, so a pick the cast opened on follows the level and
the rows. A bucket's findings (`policy.verdicts`) join `castVerdicts` through the
procedure's own list, so a Player is blocked and a Judge warned, at the dialog and at a
declared cast's turn alike.

The implement-set bucket (`cast-implements.mjs`, exported on the magic api as
`implementsBucket` and `IMPLEMENTS_KEY`) is the first user. It opens holding the sets the
caster carries (items with an implement level, `ceremony-state`), takes a dragged set,
and picks the set used: the pick opens on the LOWEST set whose effective level (level
less damage) reaches the chosen level (`usableSets`). A row is drawn from its entry
alone, as "Level N · effective M" with diamonds (filled for the effective level, hollow
for the levels lost), tagged Used when picked; a set too low is listed, its picture and
name dimmed and its reason in full ink, its radio disabled. With no set reaching the
level the finding is `noSetReaches`, with a Judge's warning of its own. A set the seat
does not own (`doc.isOwner === false`) is dimmed as `notOwned`, is never the pick and
does not count toward `noSetReaches`. A procedure that wants the line returns
`implementsBucket(ctx, {cite})` from `buckets` and reads the pick from
`answer.picked.implements`; the page its figures answer to is the procedure's `cite`.
A pick whose set was lost before a declared cast's turn is dropped with the entry
(`withoutMissing`), and the pick opens on the lowest set that still reaches the level.

**The gnosis procedure** (`cast-gnosis.mjs`, Foundry-free; `cast-gnosis-words.mjs`
words it; `cast-gnosis-live.mjs` `registerGnosis` registers it at `init` with the live
dice and documents). A tradition of kind `gnosis` casts through it, so an invocation
is claimed by the cast even with no effect row. The band
(`templates/magic/cast-gnosis-band.hbs`) asks the pace (a radiogroup; a fight's cast
opens on hasty, else regular), a situational modifier set by hand, and the implement
set (the bucket above), and lists the throw's parts, each with where it came from: the
target from the performance grid (row and column with the grid's page, and what the
grid already counts), the character's Wisdom modifier, the pace's modifier with its
row and page, the situational figure as set by hand. The findings are `resolveCeremony`'s
blocks less `noRoll` and `noSetHighEnough` (the bucket's `noSetReaches` says that one):
`stigmaAtThreshold`, `paceNotImported`, `nonHastyInCombat` and `targetBlank`. The pace's
time cell, where it reads as a time, is the cast's casting time. `perform` throws every
die the resolver asks for (the d20, then a mishap's throws, a face the table gives no
die for staying pending) before its first write, then writes in order, each keyed by
the cast: the stigma a failure or a botch marks (`recordStigma`), the damage a botch
marks on the picked set where the seat owns it (`markItemDamage`), and on a success the
corruption the spell's kind sets (`recordCorruption`: the imported multiplier for the
kind times the invocation level, with the Wisdom score and the tradition's cap at the
character's level). A figure not imported writes nothing for its mark, and its row is
blank with the page alone in the tooltip. A blank target or pace modifier leaves the
outcome open (`ceremony.mjs`): nothing is written and the cast does not go on. The card's sections are Invocation throw, Marks (stigma against its
threshold, damage, corruption with the wounds now due) and, on a botch, Mishap (the
degree and the imported result, shown and never run); a Marks row with wounds due
draws a press opening core's Mortal Wounds window for a seat that owns the caster.
`revert` takes back, by the cast's id, its stigma entries, its corruption points and
wounds (`unrecordCast`) and its damage on the set (`unmarkItemDamage`).
`lost` is a botch thrown hurt: it writes the stigma and damage, no corruption, and posts
a card with the sections and a line saying the invocation was lost.

**Stigma, corruption and the implement set by hand.** Every control here is drawn and
honoured on one predicate, `ceremony-state.mjs` `mayWriteCeremony(doc)`: the seat's
ownership of the document the press writes, asked at the draw and again at the press.
The casting strip (`classes/casting.mjs`) hosts the ceremony section
(`ceremony-chip.mjs`) beside the power chip, for a character whose class has a casting
row of a ceremonial kind (`ceremony-tables.mjs` `ceremonyRowOf`) or whose ceremony flag
holds stigma, points or wounds. The stigma badge is the count against the threshold
(the tradition's cap at the character's class level), with three static steps that
split the threshold for display only; the corruption badge is the points, with the
wounds due written beside a colour mark. Each figure's tooltip names its parts and the
page. An owner's seat gets a step down and a step up on each badge and Purify.
`stepStigma` adds a `hand:` entry or takes the newest entry off, whichever cast wrote
it. `stepCorruption` up adds one point by the wound rule a cast follows; down takes one
point off, taking a step up back whole where it is the newest entry and otherwise
logging a `hand:` entry of one point less with the wounds left standing. Purify
(`purify-card.mjs` `purifyAndPost`) needs stigma to clear and a set carried (an item
holding an implement level): without one a Player's seat is refused and a GM's purifies
with a warning. It empties the ledger at once and posts a card speaking as the caster
with the sets carried, the imported rest and rite times (blank with the page alone where
not imported), the marks cleared, and, kept on its flag (`purifyCard.removed`), the
entries it took. A render hook draws Undo per seat for an owner of the caster while the
card is not undone; `unpurify` puts the entries back once, ahead of any newer one, and
the card is stamped undone where the seat may write the message.

Under the badges the section lists the sets the character carries (`implementsModel`,
`cast-implements.mjs` `carriedSets`): each set's picture, name, level and effective
level, with a filled diamond per effective level and a hollow one per level lost to
damage, the parts and the page in the line's tooltip. A ceremonial caster carrying none
reads one line in the spot colour. The list only reads, reaches every seat, and is drawn
only inside the section. The portrait frame takes the badge's own step
(`stigmaStepOf`, the lit steps of `ceremonyModel`): the strip host's character-sheet
render hook (`casting.mjs` `paintPortraitStep`) puts `acks-extras-stigma-step-1` to `-3`
on the module sheet's art frame or core's portrait on every render and clears the
others, so a clean record, a blank threshold or a character with no section carries
none. The darkening is an overlay that takes no pointer event, and it drops out under
forced colours and a raised contrast preference, where the badge's count carries the
meaning.

On the item sheet's Durability tab (`equipment/item-sheet/implement-set.mjs`) an item
holding an implement level shows its group: the level (a box for an owner), the damage,
the effective level, the imported cost for its level (`readImplementCosts`, the page in
the tooltip, blank where not imported), and Reset damage for an owner. An item a
character of a ceremonial class holds, coin aside, is offered Make an implement set,
which sets level 1; the offer is drawn only for an owner, so it brings the Durability
tab only to an owner's sheet.

*A dismissal is the concentration's own act.* Dismissing a held cast's
creatures through lib's `dismissSummons` (the character sheet's Dismiss, a
card's) fires lib's `SUMMONS_DISMISSED_HOOK` on the asking client with the
casts it took; `cast-held.mjs` answers there, and each held caster record of
those casts with no creature left standing (`dismissalEnds`; what the
dismissal named counts gone unless the GM's client refused part of it) is
deleted naming `dismissed`. The funnel below then runs with nothing to read:
no creature, no control end and no outcome, and its card names the cause.
A held cast with a creature still standing keeps its concentration.

**Concentration's end** (`cast-held.mjs`, registered at `init`). However the
caster's held record goes (damage or a failed save through lib's loss path, the
status's own toggle, a hand delete, another cast, the cap running out, a
dismissal) the client that deleted it ends the cast, in one funnel on `deleteActiveEffect` for its own
user's delete, because the cause exists only there. The cause, read before
anything awaits: the cast's own delete names `cast`, `time`, `saved` (a
recurring prompt's passed save, below) or `dismissed` in the operation's
options (`{"acks-extras": {endCause}}`); else lib's `lossInFlight(actor)` gives
`damage` or `save`; else `removed`. `heldEndPlan` sorts the cast's recipient
records, found by `castId` over every actor and unlinked token, by the caster
record's `tail`: none, deleted by id; a tail, re-timed from now (the earlier start
and duration kept for Restore); a tail the import did not read, kept and listed
with End. A record the client cannot write goes to the GM's client through
`magicHeldEnd` `{casterUuid, castId, cause}`; the GM's client takes the tail from
the spell, never from the request, and accepts the request only from a user who
owns the caster once no held record of the cast remains. With no GM connected those
records stay and are listed with End. One card is posted after the relay answers,
whispered to the GMs and the caster's owners, in plain HTML: the cause, what ended,
what runs on (each figure with a tooltip carrying the page reference), what still
stands with End (the record's owners and GMs), and Restore (an owner of the caster,
on every outcome), which puts
back the caster's record and each ended one with its own id and undoes the
re-timings. Its flag `castHeldEnd` holds the cause, those lists with each ended
record's data, and the caster record's data. Restore keeps only the keys this
module writes of a record whose mark carries the card's own cast and caster, with
an empty change list; the press then sets a condition record's statuses and
`system.changes` from the builder (`restoredAs`), never from the card. A seat that
owns the card and every actor in the plan writes it itself; any other asks the
GM's client through `magicHeldEnd` `{op: "restore", messageId}`, dispatched before
the end request's own check. That client reads the caster and the records from the
stored card, refuses `noCard`, `restored` and `notOwner` (`checkRestoreRequest`),
and for a card whose author is not a GM writes only the actors the presser owns
(`restoreSplit`), since such a card is the seat's own word. It stamps the card
`restored {by}` only when nothing was left over, and answers `{ok, restored,
refused}`; a partial restore is told `restorePartial` and the card keeps its
Restore. A cast's recipient records are not found when the caster's
whole actor is deleted, since Foundry fires no per-record hook for it
([ROADMAP.md](ROADMAP.md)).

**A cast's control end set by hand** (`cast-control-hand.mjs`). Both cards a cast's
end posts, the held-end card (`castHeldEnd`) and the time-end card (`castEnded`),
record the outcome the end gave the creatures (`outcome` in the flag, absent where
no GM applied an end), and each draws its body from that flag: the time-end card's
`endedContent` and the held card's `heldEndContent`, so a Judge's hand redraws a card
by writing a new flag. The render hook (`bindControlSelect`) adds an Outcome select
to either card for a seat that is an owner, by Foundry's own `isOwner`, of every
creature the card lists that still exists (`mayPickControl`): the held-end card
lists them in its flag (`summons`), the time-end card reads them live
(`castSummons`), and with none left the caster's owner is asked instead. A GM is an
owner by Foundry's rule, so no role is read. A card that lists no creature, and one
whose outcome is `gone` (the creatures were deleted), draws no select, and a
time-end card then draws no Dismiss either. A time-end card posted before its flag
kept the spell's and the caster's names cannot be redrawn from it and draws none. The select
takes the outcome line's place (`data-acks-extras-control-line`), so a seat reads
the line or the select and never both; a seat that owns not every creature reads the
line. Its options are `CONTROL_PICKS` (lib's `UNDER_CONTROL`, then `stays`, `gone`
and `hostile`), each worded as the whole outcome, the recorded one selected, with
one unpickable `Not recorded` first where the flag records none. The select carries
one tooltip (`data-tooltip`) and an `aria-label`; a hint line under it says what the
chosen value did to the creatures, which a tooltip on an `<option>` cannot, since
core's tooltip manager never hovers one.

A pick goes to the GM's client as `magicHeldEnd` `{op: "setControl", messageId,
outcome}`, dispatched like Restore before the end request's own check. That client
reads the card and its creatures from the world, validates the value against
`CONTROL_PICKS`, re-tests the sender's ownership of each creature
(`setControlOnCard`), and applies the value through lib's `applyControlEnd` on the
cast the card names ("Setting control back by hand", lib's MODEL). It then writes
the card's flag (`outcome`, `setBy` the user's name, `left` and `kept` as the end
answered, the stashed creatures that left a party listed by their new tokens) and
its drawn content in one update. A creature that left a party stays listed as having
left; the roster line is not drawn once the creatures are under control. Creatures
that no longer exist are skipped and counted, a card whose creatures are all gone
changes only its record and says so, and a refusal reads in the presser's words
(`ACKS-MAGIC.castControl.refused.*`). The decision is in
[DECISIONS.md](DECISIONS.md), "The Judge's hand on one cast's control end".

What is not built yet is in [ROADMAP.md](ROADMAP.md).

**A damage row that states no die** (`spell-die.mjs`, `spell-die-prompt.mjs`).
A damage row whose `roll` is blank asks for one when the cast reaches it. A
row with no throw asks as its cast rolls it (`cast-spell.mjs`, before
`rollRow`; `cast-apply.mjs`'s re-read of a card never asks); a thrown row asks
at its first instance's throw, through a `prepare` contributor on lib's attack
seam, and the other instances read the answer. A cast asks once for a row
(`castId` and row key), and a closed window cancels the throw or leaves a
no-throw row unrolled. The window takes whatever the row's own roll field
holds and the dice roller parses (`Roll.validate`), a flat figure included, and
refuses the rest on the window. A heal row never asks.

A recurring damage row asks at the cast, where its line is written, and never at
a later turn. The die typed is stored as the cast card's `dice`
(`{ [rowKey]: formula }`, the formula as typed and never written from a
constant); `castAt(card)` returns it and `rowsOfMode` fills the blank row with
it, so the presses in `cast-recur.mjs`, the relay and Apply read one row. A card
holds no `dice` key when nothing was typed. The card's stored keys: `castId`,
`spellUuid`, `spellName`, `casterUuid`, `casterName`, `mode`, `picks`,
`castingTime`, `casterLevel`, `invocationLevel`, `invocation`, `abilities`,
`save`, `situational`, `saveMod`, `cite`, `duration`, `casterTokenUuid`, `rows`,
`order`, `targets`, `entries`, `allocation`, `lines`, `pickKind`, `procedure`,
`summoned` and `dice`.

A die is kept for a row key in the copy's
`flags["acks-extras"].spellDie` (`{ [rowKey]: formula }`), and `cast-rows.mjs`
`withKeptDice` reads it into the row, so the cast, its relay and its throws see
one row. A copy that follows its library twin reads its own kept die first and
the twin's second, and keeps following the twin for everything else. A copy has
a die for a row when its effective row states one or one is kept for it.

What the window offers to keep depends on the seat. A seat with `SETTINGS_MODIFY`
may save on every copy: the spell's source entry (its library twin, else the
spell) and each spell item in the world that is a copy of it, a world item or
an item of a world actor, matched by the cookbook id both carry, else by the
copy's `_stats.compendiumSource` naming the source. Only copies that have no die
are written. A source entry in a locked compendium is not written, and the
blank copies still are; an unlinked token's own copy is not reached. A seat that
may update the spell item saves on that copy alone and whispers the Judge's
seats an offer card (`spellDieOffer` flag) whose one press does the every-copy
save from the Judge's seat. The card holds no state and is drawn from the world:
the press while a copy or the entry is blank, a line once none is. Any other
seat has the field and Attack alone.

## The research tables

The printed figures magic research, ritual casting and blood sacrifice run on
are imported into the `magicResearch` registry document (importer MODEL, "The
magic research tables") and read by `scripts/magic/research-tables.mjs`,
which is Foundry-free and takes the registry as an injectable lookup, as
`ceremony-tables.mjs` does. Each reader answers `{present, ..., cite, byHand}`:
`present: false` and every figure null when nothing is imported, `cite` the
page the table was read from, and `byHand: true` with no page when a Judge's
override replaced it. What ships is the procedure the helpers apply to the
figures: the research rate by rung, project and footnote (`researchRateAt`), the pro-rated
substitution penalty (`substitutionPenalty`), assistant capacity, a facility's
minimum by level and the bonus its surplus buys, divided among the researchers
sharing it (`facilityMinimum`, `facilityBonus`), a library's share of a
research's spend, ritual costs by level and the sacrifice bonus. Each helper
answers null when a figure it needs is unread, and nothing here falls back to
a default. The power ledger below and the research project's facility panel read these; the
crediting, outcome, ritual and sacrifice slices consume the rest.

## The power ledger

An actor's divine and arcane power is `flags["acks-extras"].power`, `{divine: {entries},
arcane: {entries, count}}`, magic's own and not the classes' pools (`classes.pools`),
which a rest clears. The pure model is `scripts/magic/power-ledger.mjs`; its live half
(the flag, the calendar, the imported lifetimes, the write and the relay, and the API on
`acksExtras.magic.power`) is `power-ledger-live.mjs`; the chip is the classes feature's
(`scripts/classes/power-chip.mjs`), drawn on the casting strip.

An entry is `{id, amount, day, name, img, ref, by, user}`: a positive amount is power
gained, a negative one spent, `day` the calendar day it was written (lib `world-time`
`dayOfWorldTime`), `name` and `img` the source's (a victim, a ritual), `ref` the cast
that caused it, `by: "judge"` the mark of a figure set by hand (the stored value is the
mark, whoever pressed) and `user` the id of the user who pressed, blank on an entry
stored before the key existed. A gain marked `stays: true` is a lot that stays: it has
no lifetime, never expires and is never due to fade; the key is written on such a gain
only. A spend marked `fromStays: true` draws on the lots that stay alone; the key is
written on such a spend only.

Entries append in the order they happened, with one exception: a press by hand folds
into the kind's last entry where that entry was itself written by hand by the same user,
on the same day, with the same sign and the same mark (`stays` for a gain, `fromStays`
for a spend). The folded entry keeps its id and its day and its amount is the sum, so no
lot's expiry moves. An entry with no user never folds, and a write that is not by hand (a
cast, a sacrifice, a project) never folds and is never folded into.

The balance and the expiry are a pure function of `(entries, today, span)` and nothing
is written when time moves. Spent power takes from the lots that fade before the lots that
stay, each group oldest first, and only from a lot that still stands on the spend's own
day (the order follows the mark, so it holds with no lifetime imported too); a fading lot
expires once `span` whole days have passed since its day. The
span is the imported lifetime (`readDivineLifetime`, `readArcaneLifetime`) converted to
days by the calendar the world runs: a day is one, a year the calendar's days per year, a
month that over its months (rounded up, as core converts an effect's month) and a week
the calendar's list of weekdays. A lifetime that is not imported, a unit the calendar
cannot say, or an arcane count left blank is no span, and nothing expires; no figure
stands in. Arcane power's page names the unit and no count, so the count is
`arcane.count`, a field written by hand on the chip, blank until set.

The API (`acksExtras.magic.power`) answers `{ok, ...}`. `balance` and `expiry` read;
`gain({amount, name, img, ref})` and `spend(...)` write (`gain` may add `stays: true` and
`spend` `fromStays: true`, and `by: "judge"` marks either as a press by hand); `undo(id)`
takes back a spend, or a gain none of which was spent (`reason: "spent"` otherwise), and
removes a folded entry whole; `setCount(n)` writes the arcane count;
`row(actor, kind, {amount})` is the bucket's power row, lib's `powerEntry` capped by the
whole power held and absent where none is held (lib's `powerEntry` counts one under a cap
of nothing); `settle(actor, step)` spends what `applySettlement` handed back for a power
row. A Player's spend beyond the balance is refused (`short`) and a Judge's takes what is
held and answers `warn: "short"`: a block for a player and a warning for a Judge, which is
the one place the ledger's answer turns on the role.

Every operation is the character's owner's, and nothing in the ledger asks for the GM
role to allow one. A write is made where Foundry lets the seat write the actor
(`canUserModify`), which holds for an owner and for a GM, and records that client's user.
A seat that cannot write asks the GM's client under the handler `magicPower`, which
authorizes on the sender Foundry attested (`runRelayed`) by Foundry's own ownership test
and refuses a sender who does not own the actor (`reason: "owner"`); an entry it writes
records that sender. No GM connected means not written (`reason: "noGm"`).

The chip sits on the casting strip, on the character sheet's Magic tab and on the system's
sheet alike (`castingStripElement`). It is one icon button for each power the character has,
for every seat alike: a power is shown where the character's class casts that kind (a casting
row whose key folds to `divine` or `arcane`), where its ledger holds entries, or, for arcane,
where the sacrifice record marks the class power (`power-ledger-live.mjs` `chipModelFor`
reads the three, `castsKind` being the per-kind reader the sacrifice's own divine test shares).
A character with none draws no ledger. While the balance is above nothing it is drawn over
the icon as a badge; the icon's tooltip carries the entries, the next to fade and the page,
and its name (`aria-label`) the power and its balance. The icon is the disclosure of that
power's panel (`aria-expanded`, `aria-controls` the panel's
id, which is built from the window's own id). The panel's head names the power and reads its
balance as text, and the panel lists the entries as rows, newest
first, each led by its source's picture (else a glyph); an entry by hand is named for the
user who pressed where the world still has them. A lot that stays is a row led by a pin
(Font Awesome, where it has no picture of its own) with the caption "stays until removed",
and its part of the chip's tooltip says so; it is never dimmed for a lifetime.

A seat that owns the character (`actor.isOwner`, true for a GM) reads a line of controls in
the panel: a Fades / Stays switch, an amount box, Add, Remove and, on the arcane panel, the
arcane count; and Undo on each row the model calls `undoable` (a spend, or a gain none of
which was spent). A gain partly spent carries no Undo and says why in a line of its own on
the row (`undoRefused`). A seat that sees the sheet without owning the character reads the
icons, the badges and the rows and no control. Add and Remove send the
typed amount in one request, marked `by: "judge"`. The Sacrifice button is drawn in the head
of each shown panel under the sacrifice's own seat rule (see "The opener" below), and nowhere
on the strip line.

The switch is two pills in a group named for the power, Fades pressed by default, and sets
what that panel's Add and Remove do. On Fades the Add writes a gain with no mark and the
Remove is the ordinary spend. On Stays the Add writes a gain marked `stays: true` and the
Remove writes a spend marked `fromStays: true`, which draws on the lots that stay alone,
oldest first, and never on a fading lot; its row reads "Removed a point that stays", and
the Remove is labelled for what it does (`aria-label` swapped when the switch moves). With
no point that stays held the removal writes nothing and warns `staysShort`; asked for more
than they hold it takes what they hold. The API's own `spend` and `settle` keep the order
fading lots first, then the ones that stay.

What a window keeps is a per-window record, `powerSwitchOf(app)` in `power-chip.mjs`: per
power, whether its switch is on Stays, whether its panel is open and the text in its amount
box, with the base of the panel ids, held in a `WeakMap` keyed by the application that
hosts the strip. Each render of the strip draws from it and wires its controls to it, so
all three survive the re-render every write causes. A window that has set nothing reads
Fades, closed and an amount of one; two windows on one actor hold two records; and the
record ends when its window closes (`closeApplicationV2`, `forgetPowerSwitch`), since a
document keeps one sheet instance for as long as the world runs. It is never written to
the actor, and opening a panel, pressing a pill or typing an amount writes nothing.
A rest does not touch the ledger.

## Research projects

A research project is a record on a `location` actor, `flags["acks-extras"].magic = {facilities,
projects}`, magic's own. The pure model is `scripts/magic/research-project.mjs`; its live half
(the flag, the characters linked to the place, the imported tables, the write and the relay, and
the API on `acksExtras.magic.research`) is `research-project-live.mjs`; the tab on the location
sheet is `research-tab.mjs` and `templates/magic/research-tab.hbs`. The researcher's sheet links
to a project and does not own it (`projectsOf`, derived, nothing written on the character).

`facilities` is `{library, workshop}`, a gold value the place's owner writes for each (null while unset,
counted as nothing). A project is `{id, kind, subject, level, costs, researcher, assistants, paid,
posted, credited, dueDays, bucket, throw, status, opened, closed}`: its kind (spell, item, identify or ritual) and
subject (`{uuid, name, img}`, blank for none); the level of effect the facility's minimum is read
by; the three costs as due (material, component, research), blank until the researcher's owner enters them; the
researcher and assistants, uuids of the characters on the place's roster (stored occupants and
scene tokens); the material paid at the start with its day; the days posted and not yet credited as
`[{day, pace}]`; the research credited so far as `[{day, amount, by}]`, which only crediting writes;
the `dueDays` entered by hand; the components bucket as lib stores an answer, `[{uuid, qty, fit}]`; and
`throw: {target}` where one is written. A finished project also holds `outcome`, `{result, die, total, target,
day}`, written in the same write that closes it (Finish, below); an open project has none.

A kind reads one or two facilities (`KIND_FACILITIES`): the library, the workshop, or for a ritual
both, each against its own imported passage (`readFacility`). The minimum is `facilityMinimum` by
the project's level (an identification reads the imported research figure instead), the share is
the value divided by the number of open projects reading that facility, and the bonus is
`facilityBonus` over the same share. A share below the minimum blocks a Player's project and warns
a Judge's (`facilityGate`); a figure not imported, or no level, is `unknown`, which blocks and
warns nothing and draws a chip carrying the page reference alone. Everything that is a figure is
read through `research-tables.mjs`; nothing here holds one.

Writes (`create`, `update`, `close`, `setFacility`) run where Foundry lets the seat write the
location (`canUserModify`) and otherwise are asked of the GM's client under the handler
`magicProject`, which applies the sender's rule (a Judge's is Foundry's attested GM, never the
payload's; ownership is the sender's, read through `testUserPermission` on the document). A
facility's value follows ownership of the place (`apply`'s facility op refuses `owner` where the
sender does not own the location). Everything on a project follows ownership of its researcher:
a user who owns the researcher may start the project and change its subject, level, costs, material
paid, throw, days due, assistants and components. Only the common mark (`JUDGE_FIELDS`), Post days…
and a Player's past-day post stay a Judge's. The Judge's role reads severity alone (`facilityGate`,
`assistantGate`: a Player blocked, a Judge warned). A project is closed and kept, never deleted.

The Research tab is `{id: "research"}` in the location sheet's `TABS.primary`, after Storage, on
every place whether or not it has a market. It draws the facility values (inputs for an owner of
the place, `facilityEditable`, text for anyone else, with how many open projects use each), then per open project its
researchers, level, costs, material paid, credited against due, the throw, one chip per facility
verdict and the components bucket (lib's bucket, with a drop zone for those who may change it).
A strip of day cells, a day chip and a rate on each participant's chip show the days (below). Finish
throws and writes the result (below); where it cannot be made it is drawn disabled with its reason beside it.

### Research days

A day is posted, then credited once world time has passed it, the shape of a venture day. `post`
writes `{day, pace}` to the project's `posted`: the day is the calendar day the world clock stands in
(`dayOfWorldTime`), the pace is dedicated, ancillary or both (overtime), and one day stands once. A
Player posts today and no other day; a Judge posts any day. A facility share below its minimum, or an
assistant who does not count, blocks a Player's post and warns a Judge's (`facilityGate`,
`assistantGate`).

`postRange` is a Judge's alone, refused to anyone else where it runs: `{pace, from, days}` posts `days`
consecutive calendar days (a whole number from one to `RANGE_MAX`) from `from`, today unless named, in one
write. A day already posted or credited is skipped and keeps what it had, and the answer names the days
posted and the days skipped (`posted`, `skipped`); where every day is skipped nothing is written. The
facility and assistant gates are read once for the range, so a warning is told once. `withdraw` takes one
posted day back: a Judge any, anyone else a posted day of a project of a character they own (the rule every
write on a project uses, applied to the sender the relay attested). A credited day is refused (`credited`),
tested before the posted list, so a stale write that left a day in both changes nothing; a day not posted is
`notPosted`.

`credit` takes the posted days whose day is before today. Each leaves `posted` and adds one
`credited` row per counted participant, `{day, amount, by}`, valued by the rates read at that moment,
`amount` always a figure above zero. A day is credited whole or not at all (`creditableDay`): while any
counted participant's rate at the day's pace is unread, or an assistant's counting is (their rate
could join the day later, and a credit written without it could never be corrected), the day stays in
`posted`, as posted and held, and writes nothing; a later sweep with the rates read credits it at the
pace it was posted. It runs on the primary GM's client alone: on each forward step of the
world clock (lib `onWorldTimeAdvanced`) and once at `ready`, over every location, and writes a place
only where a day is due. It is a function of the record and today, and a (day, participant) is credited
once (`cleanCredited` keeps the first row of a key), so a second sweep, a clock dragged back and forward
again, or a request from another seat finds nothing due. The API's `credit` serves the same function to
a seat, relayed under the sender's authority; a requester credits the projects of the characters they own,
and a Judge every project.

Who counts and what a day is worth (`weighParticipants`, `dayAmounts`): the researcher's rate is the
ladder's rate for the class level (`system.details.level`). The ladder's footnote is read from the page
at import: which rungs carry its mark (`marked` on each rung), the projects it names (`markedProjects`,
the phrases of its sentence) and the rate it gives every other project (`otherProjectsRate`). An
unmarked rung is its printed rate for every kind. A marked rung is the printed rate for a kind the
footnote names and `otherProjectsRate` for any other, and is unread (null) where the mark, the list or
that rate it needs is. A kind is named when a word of a listed phrase opens with the kind's own
name (`footnoteNames`, `PROJECT_KIND`), so the page's words are matched at run time and no list of
them is in source. A table imported without marks reads every rung's mark as unknown, never as
unmarked, and a Judge's override of the ladder carries `marked` on its rows or leaves them unread. An
assistant counts when at or above the imported level that aids a researcher and within
the imported number the researcher manages, which is the base plus one per point of Intellect bonus; one
whose figure is not read does not count. A pace's share of the rate is 1, the imported ancillary fraction,
or both added. A participant is paid the rate at the pace, the participants add, and the sum is a day.

The due (`progressOf`): while the research cost and every counted rate are read, and no assistant's counting
is unread and no passed day is held, it is the days credited and posted plus the days the remaining cost
takes at a dedicated day's rate (`dueBy` "ladder"). Otherwise it is the Judge's `dueDays` (`dueBy`
"judge"), and with neither it is unknown. `complete` is true once the credited gold reaches the cost, false
while the rates are read and it has not, and, where they are not, whether the credited days reach the
Judge's days. Only credited days count there: a held day is posted and not credited, so it meets none of
the Judge's days, and it is no pending day when `dueDay` is counted. `dueDay` is the calendar day the last
needed day falls on were each remaining day worked in turn from today. `unread` counts the held days.

The tab's strip draws one cell per due day (at most 60), the credited ones first, then the posted in day
order, a held day among them as a waiting cell (a dashed warning border on the tokens, no pattern); the
posted row's tooltip names the held days and the page of the rate they wait on. Under the strip each posted
day not yet credited is a row, "Day N · Pace", with a tag (posted, or waiting, whose tooltip names the page
of the rate) and an X that withdraws it; anyone reads the list, and the X is drawn only where the viewer may
withdraw (`canWithdraw`). The chip reads the day worked (credited plus posted) against the due. The due
sits in the project's parts under the credited row: a number box for a viewer who may act on the project
(`dueDays`, written through the update field, its tooltip carrying the ladder's page) while the due cannot be
computed (`dueBy` is not "ladder"), and text otherwise, the computed due once it can be, the days entered by
hand for anyone who may not act on it. The pace is a
radio group per project, held per window and never written. A Player's Post posts today at that pace. A
Judge's Post reads "Post days…" and opens a prompt, in the module's dialog classes, for the days, the first
day (today) and the pace (pills, `aria-pressed`, starting on this window's pace), then calls `postRange`;
it is never disabled by today's post, and its result is told as a notification naming the days posted and
skipped. A radio belongs to no form, so the sheet's own submit never carries it. The pace is worded for
the pills and the posted list by `paceName.*` ("Dedicated", "Ancillary", "Both") and for the radios by the
lowercase `pace.*`; one string cannot serve both, since capitalising the radio's would read "Both (Overtime)".

### Finish

`finish(location, id)` (`projectOps`, on `acksExtras.magic.research`) throws the research throw and writes its
result. The pure model decides the order and holds no document; the world's half is `research-outcome-live.mjs`
(`outcomeDeps`, injected as `deps.outcome`). The order is fixed so a refusal costs nothing:

1. the facility and assistant gates (a Player is blocked, a Judge warned, as for a post);
2. the state (`finishState`): refused as `ritual`, `notComplete` (the research cost is not credited),
   `throwUnread` (no target is read), `bonusUnread` (a facility's bonus is not read), `penaltyUnread` (a
   substitute is held and the penalty's size is not read) or `subject` (an identification with no item, or a
   subject whose document does not suit the kind). A ritual is refused outright: its result is stored as a charge by the
   ritual slice, not here;
3. a Player's request is held to what the sender owns: every component in the bucket (`bucketOwner`) and an
   identified item (`subjectOwner`). A Judge's is not. This is the rule of the attested sender, never an
   `isOwner` gate on the control;
4. the natural die (`THROW_DIE`, a d20, rolled where the request runs) and `throwResult`;
5. one write closes the project and stamps `outcome`, so a second press finds it closed and throws nothing;
6. the result is written (below), then the bucket is settled, then the card is posted. A writer that throws
   is listed in `failed` and stops nothing after it.

The throw (`throwPlan`) is the natural die plus a modifier against a target. The target is the stored
`throw.target`, else the ladder's rung for the researcher's class level, null where unread (then Finish is
disabled and the API refuses). The modifier is the sum of the facility verdicts' bonuses plus the penalty a
substituted share takes (`substitutionPenalty` over `substitutedShare`: the value of the rows fitted as
substitutes over the component cost). The throw is never made with a figure missing: a facility's bonus
that cannot be read (its table, its figures or the project's level) holds Finish (`plan.bonusUnread`), and so
does a substitute in the bucket whose penalty's size, or share, cannot be read (`plan.penaltyUnread`; an
unread penalty holds nothing while no substitute is held). The held button shows the reason as text and
its tooltip names what is unread with the page of the facility passage or of the research prose. A die in the imported automatic-failure band fails whatever the total. The
penalty's size, the minimum and the band all come from the imported research prose (`researchProse`), and
nothing here holds them. Botch is not produced: no imported procedure defines one.

A bucket row's fit is lib's: `matched` where its own names or the names its effects answer to are the
subject's (`preselectFit`, the subject's name), else `substitute`; the tab's fit chip steps a stored row
between them (`nextFit`) and a power row is a substitute unless its stored row says otherwise.

On success, by kind: a known spell is added to the researcher's repertoire (`spellPayload`; skipped, and
reported held, where they already carry it), a known item is delivered (lib `deliverDrop`), an identification
marks the item fully identified (`markIdentified`, on the `markets` flag, and the markets' identified hook is
called so its mask lifts), and a subject no document answers to becomes a blank world item (the project's name
and picture, a spell's level), its sheet opened on a Judge's client. A failure writes nothing.

The formula is `flags["acks-extras"].magic.formulas` on the researcher, `[{kind, key, name, uuid, cookbookId,
day, project}]` (`cleanFormulas`), recorded on a spell's or an item's success and not an identification's. A
subject is the same by cookbook id, else uuid, else folded name (`sameSubject`). The next throw for it reads the
formula as known; it is applied only where no substitute is held (`throwPlan`'s `formula.used`), and the tab's
chip and the throw's tooltip say which. What a known formula is worth is not set: no imported row prints a
figure for it, so it adds nothing to the throw.

The bucket is settled on every outcome with the one settle map (`COMPONENT_SETTLE`: rows are spent; a creature
is marked, never deleted; a power row is spent from the researcher's ledger through `powerApi.settle`). The
card is lib's `renderRollCard`: the die and its modifier in the total's tooltip, the target and where it came
from, the throw's parts, what was written and what failed.

A seat writes everything directly only where `canFinish` holds (a Judge; else Foundry lets it modify the
location, the researcher, the identified item and delete every component, and a spell or item subject
resolves); any other seat's Finish is relayed under `magicProject` and applied on the GM's client with the
sender's rule.

A cast ritual's closed project waits for its placement (`pending: "placement"`), answered through the tab's
Choose… prompt by the researcher's owner (op `place`). A charge goes into an item held by an actor, and the item
follows ownership of the requester: `chargeRefusal` takes `ownsItem`, the dropped item's `isOwner` on the seat and
`who.owns(item.parentUuid)` where the op runs, so an item on another character the user owns takes it and the
researcher need not hold it (RR ch. 8, Ritual Spells: the stored effect goes on a scroll or in a charged item).
An item nobody holds is `chargeHeld`; one the user does not own is `itemOwner`.

## Blood sacrifice

The window (`apps/sacrifice-window.mjs`) draws one shared record per caster. The model of the act is `sacrifice.mjs`
(`panelModel`, `planOf`, `performSacrifice`), the model of the record `sacrifice-record.mjs`, and the world's half
`sacrifice-live.mjs` and `sacrifice-record-live.mjs`.

**The record.** `flags["acks-extras"].magic.sacrifice` on the caster holds `{site, power, list}` while a sacrifice is open,
`{site: false, power: true, list: []}` between sacrifices on a caster an owner marked with the class power (the mark is
the caster's, so a clear keeps it), and nothing otherwise. `site` and `power` are the two facts of the act (a qualifying site, the class power); `list` is the
victims in drop order, each `{uuid, willing, helpless, young, traits, value}`. The flag shares `magic` with a researcher's
`formulas`, so a clear unsets the `sacrifice` key alone. Every write is an op (`add`, `remove`, `judge`, `clear`; `judge` is the
facts op) that the GM's client applies to the freshest flag through the `magicSacrifice` handler, which a GM's own seat runs
directly and any other seat reaches by the relay. The handler decides from the sender Foundry attested: an owner of the
caster, a GM included, may make every op, the facts too, and a non-owner is refused `owner`. An `updateActor` hook
(registered once at init) draws every open window for the caster again when the key changes, so one owner's tick reaches
another seat's open window live. The record ends when a sacrifice that yielded something is made and when an owner of the
caster closes the window, and that clear keeps the class-power mark (`OP.clear` in `applyOp`).

**The window.** A seat that owns the caster, a GM included, draws each victim's checks inside its bucket row, through lib's
`extra` slot and `templates/magic/sacrifice-victim.hbs`: helpless or willing and the imported traits, then young (a
creature's) and a value box that carries the gold edge when set by hand; the site and the class power are controls on the
same seat. A seat that cannot edit, an observer of the caster, reads the same facts as text, and its footer adds one "Waiting
on the caster's owner" line naming what an owner has yet to settle; its Sacrifice stays disabled until nothing blocks it.
Severity still reads the role (`judge` in `panelModel` and `planOf`): the findings a Judge is warned of block a Player,
and the opener's draw for a GM on every caster is unchanged. Whether a control is drawn reads `editable`, ownership of
the caster, and nothing else.

**The opener.** A Sacrifice button inside each shown power panel on the casting strip (`classes/power-chip.mjs`) opens the
window: a Judge sees it on every caster the strip draws, a Player on a divine, chaotic caster or one whose record marks the
class power. The button reads the role; the controls in the window it opens read ownership of the caster. A caster the
rule allows the button for but who has no power shown (a Judge's seat on a caster whose only casting key is neither
`arcane` nor `divine`, with no entries and no class power) draws no panel and so no button; the window opens through
`acksExtras.magic.sacrifice.open(actor)`.
