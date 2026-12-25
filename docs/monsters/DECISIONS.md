# Full monster stat block — decision record

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- 2026-08-02 — [the Full Monster sheet is the DEFAULT, not an alternate](DECISIONS-through-v11.14.5.md#full-monster-stat-block--decision-record)
- 2026-08-02 — [the animal sub-type gets it too](DECISIONS-through-v11.14.5.md#full-monster-stat-block--decision-record)
- 2026-08-02 — [REJECTED: unregistering the system's monster sheet](DECISIONS-through-v11.14.5.md#full-monster-stat-block--decision-record)
- 2026-08-02 — [REJECTED: a replacement character sheet](DECISIONS-through-v11.14.5.md#full-monster-stat-block--decision-record)
- 2026-08-02 — [the base-class lookup ignores this module's own sheets](DECISIONS-through-v11.14.5.md#full-monster-stat-block--decision-record)
- 2026-08-14 — [Defence bands adopt the shared shape; capacity answers once](DECISIONS-through-v11.14.5.md#2026-08-14--defence-bands-adopt-the-shared-shape-capacity-answers-once)
- 2026-08-19 — [SIZES frontage structured into numeric footprints](DECISIONS-through-v11.14.5.md#2026-08-19--sizes-frontage-structured-into-numeric-footprints) — superseded in part by "2026-11-11 — SIZES keeps a label and a footprint; the unread printed columns go"; "2026-11-11 — The size footprint is imported, and a category with none is left alone"
- 2026-08-28 — [The animal's fields are a tab on this sheet, not an injected panel](DECISIONS-through-v11.14.5.md#2026-08-28--the-animals-fields-are-a-tab-on-this-sheet-not-an-injected-panel)
- 2026-09-04 — [The Hit Dice rating writes core's roll formula](DECISIONS-through-v11.14.5.md#2026-09-04--the-hit-dice-rating-writes-cores-roll-formula)
- 2026-10-23 — [The monster sheet is drawn on the lib's frame](DECISIONS-through-v11.14.5.md#2026-10-23--the-monster-sheet-is-drawn-on-the-libs-frame)
- 2026-10-31 — [One encounter-line parser, and a count of units is no headcount](DECISIONS-through-v11.14.5.md#2026-10-31--one-encounter-line-parser-and-a-count-of-units-is-no-headcount)
- 2026-11-11 — [SIZES keeps a label and a footprint; the unread printed columns go](DECISIONS-through-v11.14.5.md#2026-11-11--sizes-keeps-a-label-and-a-footprint-the-unread-printed-columns-go) — superseded in part by "2026-11-11 — The size footprint is imported, and a category with none is left alone"
- 2026-11-11 — [The size footprint is imported, and a category with none is left alone](DECISIONS-through-v11.14.5.md#2026-11-11--the-size-footprint-is-imported-and-a-category-with-none-is-left-alone)

## 2026-11-14 — The body-form list is imported

**Ruled (owner).** Asked: "The monster sheet's Body form dropdown ships 40
body-form names in code, each with an example creature in brackets ("\<name>
(\<sample>)"), taken from the Monstrous Manual's body-form table. What should
happen to that list?" with the options "Import it (Recommended)", "Trim the
examples" and "Leave it, roadmap it", the owner answered **"Import it
(Recommended)"**. And, the same day: **"Missing imports stay blank with page
reference as a subtle clue on where they could get that info. Fields that
require imports stay blank period. How a feature behaves without imports is not
really a concern for this project as long as long as it fails in a non-breaking
way"**. (The example in the question is left out of this quotation: a printed
name is the book's, and this file ships.)

So `BODY_FORMS` is gone from `config.mjs`. The table is read from MM p. 389 into
`monsters` / `bodyForms` (MODEL, "The body forms"), the select offers what was
read, and a Judge's override replaces the list whole. With nothing imported the
select is blank and disabled and its tooltip is the page reference; no text
says "not imported". The one thing a missing import must not do is lose data, so
`bodyForm` is a plain string field, a stored key the table lacks keeps an option
of its own, and the disabled select is left out of the form data so the stored
key never meets a submit. `acksExtras.monsters.config.BODY_FORMS` goes with it,
and the lib API version moves to 43.

**Glyph locator.** The band's glyph map keeps its 32 assignments, keyed by
`printKey` of each form's key (the hash of its folded letters,
`importer/printed-name.mjs`), because the map is a second place a printed name
would ship. A glyph is looked up by hashing the key, and a form with none wears
the paw. `test-recipe-content` holds every glyph hash to a row the local book
reads, so a hash that matches nothing fails there.

**Rejected.** Trimming the examples and keeping the names: the names are the
table of options the doctrine says is registered, not shipped. A list of named
row specs in the recipe: it ships the names. Keeping a `choices` list on
`bodyForm`: validation would drop a stored key the imported table spells
differently, and one of the forty stored keys does differ from the print.

**What it cost.** A monster that stored the spelling that differs from the print
shows its key as an orphan option and no band name until the Judge picks the
printed form. A world without the Rules tables imported shows a blank Body Form.

## 2026-11-14 — An attack throw that is not a number shows no figure — SUPERSEDED IN PART 2026-11-14

**Ruled (owner).** "Caught printed values are fixed on the spot" (2026-11-04);
"a figure a page prints is imported; stop asking" (2026-11-14); and "Missing
imports stay blank with page reference as a subtle clue on where they could get
that info. Fields that require imports stay blank period." (2026-11-14). The
readers of an actor's attack throw fell back to one printed row of the attack
throw column when the field held no number. Nothing needs reading for this one:
each reader now shows no figure.

**Calls made here.** The statblock's `N+` cell and the rail's attack figure are
empty, the group's caption reads without its figure, and the rail button's
tooltip says what the button does (`frame.rail.attackNoThrow`). The caption's
tooltip is the page reference where the import marked the throw missing and
none otherwise: the code that builds it is unchanged. The Rolls tab shows an
attack's bonus alone, the Stats tab's field is blank, and the follower card
prints a row's bonus without a target.

**The roll with no throw.** Core builds an attack's target as the actor's own
throw plus the target's armour class (`attack-throw-builder.mjs`), so a blank
throw rolls against the armour class alone and an absent one against NaN. The
rail button is disabled, and an attack row on the monster sheet, a Rolls tab
attack (`atk:`, `unarmed`, a weapon's attack mode) and a Follower Card attack
refuse with a warning, as a monster's missing save does
(`ACKS-MONSTERS.notify.noAttackThrow`, `ACKS-CHARACTER.rolls.noAttackThrow`,
`ACKS-LIB.followerCard.noAttackThrow`). Two computations that subtracted the
throw are dropped while it is absent: the non-proficient package's difference
against the imported throw (`equipment/attack-mods.mjs`) and a follower card's
typed target, which is a difference from the shown throw. Neither has anything
to measure against.

**Rejected.** Leaving the buttons live: they would post a roll whose target is
the armour class alone.

**What it cost.** A weapon rolled from its own item sheet or the character
sheet's Equipment tab is not refused and takes core's target. Core declares the
field with a default and no null, so a sheet may clean a blank back to a number;
the blank face is reached by an actor whose data holds none, and no live walk
has made one (monsters TESTING, "An actor with no attack throw").

## 2026-11-14 — Core's attack throw holds a blank

Supersedes in part the entry above: its "What it cost" sentence that core
declares the field "with a default and no null, so a sheet may clean a blank
back to a number". **New evidence, since that entry is under a week old:**
core declares `attack.throw` as `NumberField({ required: true, initial: 10 })`
(`actor-common-template.mjs`), and Foundry 14's `NumberField` is nullable unless
told otherwise. Probed against the installed common code: `nullable` true,
`clean(null)` null, `clean("")` null, `validate(null)` passes; only an absent
value (`clean(undefined)`) takes the initial. So clearing the Classification
tab's field stores null, and the blank face is reachable from the sheet. The
same default is what let a hire's loyalty be blank (henchmen DECISIONS,
"2026-11-14 — A hire's starting loyalty is the figure an import read, or
blank").

**Ruled.** The correction only: nothing in the attack-throw fix is rebuilt on
it now. That an item sheet's or the Equipment tab's weapon roll is not refused
while the field is blank stays as that entry's cost, and is a ROADMAP row.

## 2026-11-17 — The ACKS Monster group lives in the Details tab

**Ruled.** The group injected into a monster-owned item's sheet goes inside
the sheet's scrolling body, last in its Details tab (the extras sheet's body
when it shows no tabs; the abilities sheet's Description tab, which has no
Details and holds an ability's properties that are not rolls), headed like
that tab's own groups. A reporter asked for it to be removed because it blocked
the sheet; the owner chose: "Move into scroll". The placement was drawn and
approved before it was built; the drawing put abilities on the system's sheet,
and the walk found them on the abilities sheet.

The extras item sheet's window content also takes `min-height: 0`: a flex
column's automatic minimum is its content, so in a window resized shorter the
scroll region kept its capped height and the window clipped it, the group's
old place included.

**Rejected.** Removing the group: it is the only editor of eight flags (natural
weapon, damage type and extraordinary on weapons; category and usage on
abilities; spoil, component and research effects on items), and the monster
sheet's hints send users to it. Keeping it under `.window-content`: outside
every part's scroller it kept its full height on every tab and took that height
from the body, and at the viewport cap its lower part fell outside the window.

**What it cost.** The group is added after core restores each part's scroll
offset, so an offset inside it is clamped to the shorter body; the hook reads
the offset before the render and puts it back. The weapon's damage type and
extraordinary fields still write flags beside core's own fields, which the
attack roll reads; that is its own change.

## 2026-11-17 — A monster weapon's damage type and extraordinary mark are core's fields — SUPERSEDED IN PART 2026-11-19 AND 2026-12-09 (its cost: applying stats again no longer refills a browse-filled monster)

Superseded in part by lib's 2026-11-19 "A weapon's damage type is core's alone"
(the fallback "Calls made here" leaves to lib).

**Ruled.** The ACKS Monster group's Damage Type and Extraordinary damage
controls read and write the weapon's `system.damage.base.types` and
`.extraordinary`, the fields the attack roll and lib's damage stage read. They
wrote flags beside those fields, so an edit in the group never reached the
roll. This is the change the entry above left for later; the group now edits
six flags and these two fields. The controls are the approved ones, so nothing
was redrawn. The importer stops writing the two flags on both monster paths:
the cookbook import already wrote core's fields beside them, and Apply Stats
wrote only the flags, with the damage as a bare formula that core reads as
untyped and mundane. The monster sheet's attack rows read lib's
`damageTypeOf` and `extraordinaryOf`, and equipment's silver answer reads the
same mark (equipment DECISIONS, 2026-11-17). Natural Weapon stays a flag: core
has no such field.

**Calls made here.** A pick replaces the weapon's whole type set and clearing
empties it, so a weapon given two types on the system's sheet keeps one after
a pick. The select shows `ownDamageType`, core's alone, so the control shows
what it writes; the attack row and the Rolls tab show `damageTypeOf`, which
falls back past core. An old flag is not cleared on write. The owner: "cancel
any new time on tools designed to repair previous versions". The `damageType`
key is also equipment's per-item override, so it is not this feature's to
clear. The group's change stops at the group, so the host sheet's
submit-on-change never posts the form's own copies of the same fields.

**Rejected.** Keeping the flags and copying them into core's fields on write:
two stores of one fact. A flag for a type core does not accept: core accepts
all thirteen. Clearing the old flags on write: a repair of what earlier
versions wrote.

**What it cost.** A monster given stats by Apply Stats before this change
holds its type and mark only in flags. Its attacks rolled untyped all along,
and its attack row stops showing the mark. Applying stats again replaces its
minted weapons with core-typed ones. Where such a weapon holds a type flag and
no core type, the attack row still names the flag's type through lib's
fallback while the roll carries none; that fallback is lib's to settle.

## 2026-11-18 — The Apply Stats fix tells users to apply stats again — SUPERSEDED 2026-12-09 (Apply Stats refills only what the cookbook imported)

**Ruled (owner).** The entry above leaves a monster that Apply Stats filled in
v2026.11.14 with its type and mark in flags no reader uses for the roll. Asked
"Should the Apply Stats changelog tell users to re-apply stats?", the owner
answered **"Yes, add it"**. The public beta wrote that data itself, so the
2026-11-14 ruling of one start-fresh line for alpha worlds does not cover it.
The fix's changelog bullet says to apply stats again, which replaces the
monster's natural attacks with typed ones. A line is all it gets: no check, no
warning and no repair tool.

## 2026-11-24 — A beastman's special troop, tribal trait and optional equipment are template axes, banded per breed and read at generation

**Ruled (owner).** "I want the beastmen template fixed with special attention
towards capturing everything in this document mechanically (plus arranging art
correctly, etc)." On the two leader sources, asked whether the breed page or
the leader table is the default: **"Breed is default, Table 54 shows leaders
who are both better equipped and tougher (higher HD)"**. On the overview
page's five heads, asked whose they are: **"They are tribes, neither"**, then
"Can reuse for roles" and at once **"Wait no you can't"**.

**Ruled (this change).** The family template gains three axes beside Variant,
Leader figures, Role and Kit, in the order Variant, Leader figures, Role,
special troop, Kit, tribal trait, optional equipment (`orderAxes`). Troop and
trait are single axes whose options take their roll bands per breed from the
registry tables (lib DECISIONS, "A template axis can take its bands from a
registry table"); optional equipment is a multi axis that is only pinned. The
template holds keys, labels and cells; every figure is read at generation from
the imported `monsters` document (`applyGeneratedOrganisation`), so a Judge's
override counts with no repair. The leader table is a third Leader figures
option, a better-equipped and tougher grade, applied before the kit
(`applyGeneratedLeaderGrade`); the breed page stays the default. A share of
missile troops in a breed's encounter recipe (`ratioOf: "unit"`) counts whole
units, the gangs of a warband or the warbands of a lair or village, rounded as
printed. No head from the overview strip is placed on a trait, a variant or a
role.

**Rejected.** Bands on cells: every patch duplicated per breed, and an
option's own patch defeats the blank handling. Bands copied onto options at
import: an override would need a repair. A registry with no axes: the builder
could not make one creature with a troop or a trait. The share read as a share
of bodies: the sentence divides units. A trait head: the heads are tribes'.

**What it cost.** The axis order is fixed, since the variant merge splices the
Kit axis at its place. A figure the page makes conditional (a first round, an
outnumbering, a target's state) is recorded on the creature and its notes and
applied by nothing until the roll gates exist. A proficiency a troop or trait
grants lands only where the printed word folds onto one of the world's
proficiency names; elsewhere the creature gets none and the console says so.

## 2026-11-24 — A leader-table die is the by-weapon attack's formula

**Ruled (architect).** The leader table's die cell states the leader's damage
with its arms, the grade's modifier already folded in. It is not an unarmed or
natural attack. Core has no monster damage formula (the actor holds a modifier
only), and an attack's damage is its weapon's formula plus the actor's
modifier, so the die becomes the formula of the leader's by-weapon attack, that
item's own damage bonus takes back the grade's modifier, and the actor keeps
the modifier (a kit, a trait's damage and a natural attack read what they read
for a printed leader). The die is read from the imported cell and never worked
out from the modifier. A troop kit leaves the die recorded alone, since it
states the leader's damage as a modifier over its troop row's; Unarmoured is
no troop kit. A die that does not read whole as dice writes nothing, and no
item is added where none holds the marker. The Statblock and the Follower Card
show what core rolls, the weapon's own damage bonus included.

**New evidence** (the die had only been recorded on the creature, as a printed
leader's cell records none, and no entry ruled on it; the ledger row T-0714
found that nothing read it): the companion arms article pairs a weapon's modifier form with a
converted die for the same arms, so the die is a second statement of the same
damage and not a second attack; by the architect's own hand count over the local extracts, not re-checked,
the conversion fits 16 of the 18 cells, the two misses being the plan's 2e
damage-conflict cells, so a computed die is wrong where the printed one is
right; and a by-weapon marker is no formula a roll can read, so a leader with
only the marker had a modifier and nothing to add it to.

**Rejected.** An unarmed or natural die: it is not what the cell says, and the
creature already fights by weapon. A labelled take-back row at the lib seam:
the roll's rows would show a figure that is no modifier of the weapon. Zeroing
the actor's modifier: the kit, the trait and the natural attacks read it, and
the Tweaks reading would stop saying what the grade is. A second item at mode
0: two attacks for one routine. The status quo: the table's die reached no
roll. Reverse-computing a die from the modifier: the conversion does not fit
every cell.

**What it cost.** The grade's die sits in two places on the creature, the
formula and the take-back, and an edit of either ends the sheet's naming of
the table. A creature generated under a troop kit shows the kit's modifier and
the marker, as before. The Follower Card's shown damage now includes a
weapon's own bonus on every body, which changes a figure a character's card
showed.

## 2026-11-24 — A beastman's equipment rows write by figure key, as abilities, a stat bump and an item flag — SUPERSEDED IN PART 2026-11-30, 2026-12-16 (a monster reads a loadout, with no effect)

**Ruled.** A chosen equipment row writes what its figures say, branching on the
figure keys and `figuresFrom`, never on the row key (`gearPayloads`). A marking
is an ability item (a per-die reduction gated on a mundane weapon) plus a
standing Armor Class bump (the `gear` part); an armour's rider is an ability
item with a `maneuverRider` row, read at the damage roll by equipment's
`damageRows`; a hooked weapon is the module's `hooked` item flag on the melee
weapons, which `classifyWeapon` reads with core's `hooked` tag. A creature with
no equipment row stays stat-only (the owner: an equipment inventory is optional,
not used for basic entries). A caster and a dependant carry none of it, as they
take no armour bump from a trait.

The rider and the hooked part follow the `overlayManeuvers` setting, since both
are parts of a manoeuvre. A monster has no loadout, so `attackThrowRows` answers
its manoeuvre row from the weapon item alone; the Rolls tab still lists
manoeuvres for a character's weapon only.

**Rejected.** Armour as an inventory item: whether armour is an item on a
monster is not ruled, so the rider rides an ability named by the row and S14
moves the spec if it is. Suppressing the weapon's own damage on an overrun or a
wrestle: applying it stays the Judge's call.

**What it cost.** Nothing rolls a manoeuvre's saving throw, so the hooked
figures' save part reaches only the Rolls tab's tooltip. The penalty a human or
demi-human takes from wearing the armour is not built.

## 2026-11-25 — The organisation roll: references fold to one entry or stay findings, shares divide the first level with more than one unit — SUPERSEDED IN PART 2026-11-25

The slice that builds the evaluator, the optional rules and the write plans
(`docs/monsters/MODEL.md`, "The organisation roll") ruled what the plan left open.
Owner words it follows: "Make sure to include the outside references such as to
[two creatures a section names]" (a stack built from the other creature's own entry), "Just drop
the reroll entirely. You can roll some or all of the org chart up to village and
you can manually edit or add from there" (Roll fills an empty row and nothing
re-rolls), "Don't overcomplicate. A lair is just an encounter flag for size and
loot when RNG generated" (nothing is named a lair), and "Look at how languages can
be left undecided until needed" (an empty row waits).

- **A reference resolves on equality with exactly one entry, and on nothing less.**
  The word and each entry's name fold to sorted singular tokens, a training
  adjective dropped from the page's side (`QUALIFIERS`). Two entries of one fold,
  or an entry that carries every printed word and more, are findings with their
  candidates, for board 1j's hand link. *Rejected:* taking the first of two
  entries; resolving a lone entry that merely contains the word (it would invent
  the category word the page leaves out); dropping leading words until something
  matches (it turns a qualified creature into its plain kin). Measured against
  the phase 1 census on this machine's Monstrous Manual: every row it called
  resolved resolves, every row it left unresolved stays one.
- **Cells are read at generation, not written to parts at import.** The village
  makeup and the mount row are registry tables a Judge can override; reading them
  when a roll runs makes the override count without a repair and keeps the import
  path out of this slice. A cell is read by its grammar and never by its row key.
- **Shares divide the first level, from the top, that holds more than one unit.**
  The page says "gangs or warbands" without saying of what. A unit that holds
  exactly one unit (a side whose noun is a unit holding one) would otherwise take
  one kind for its whole warband, so the division passes down to the first level
  with several. Where the printed roundings leave units over, the largest dropped
  fraction takes them (`remainder`), and a unit alone in its level takes the
  shares' own roundings (`loneSplit: "printed"`); both, and the default rounding of
  a share the page prints none for (`nearest`), are the Judge's choices in `gen`.
- **A unit's non-body parts go to a camp node of its own.** The unit's group
  holds its bodies and its leader, the camp (dependants, guards, captives,
  casters) is a row and group under it, as the plan's section 3 draws it. A chance
  `perUnit` is thrown once and its count once for each unit of that word.
- **A side whose noun is a unit holding one unit is a unit.** The line that
  counts one warband under a lair-noun is evaluated as printed, with its own
  leader and the warband beneath. The adopted example reads it as "a warband's
  group with its gangs inside"; a surface may collapse the single-child level. A
  rule that collapsed it in the evaluator would drop the leader the recipe gives
  that unit.
- **A trait goes to the top unit when it holds units**, and everything under it
  takes it ("one trait per warband or village"); a lone gang rolls none. A Roll of
  an empty row below reads the ancestor's from `inherit`.
- **A mount beside its riders writes no stack.** The page prints no count for
  beasts that fight beside a rider, so the roll lists the finding and a Judge adds
  them. A trait's added beasts need the Judge's word for the creature.
- **A piece a leader's table does not give is listed on the leader (`gearNot`)
  and never rolled onto** (T-0720); a Judge may add it by hand.
- **Coverage rows 11 and 24, and section 2b, re-read on "a leader is an actor".**
  Row 11: the chieftain part's morale goes to the group's `unit.officerMoraleBonus`
  and the shipped walk (`moraleFromUnitsAbove`) carries it down; no provider reads
  a leader stack. Row 24: a leader per unit is the officer actor of its unit's
  group, made from a Role cell prototype; no leader is a stack. Section 2b's need
  of a printed leader's fixed hit points in `rollBodyHp` falls with it. `fixedHp`
  stays for a part that is a stack and prints its hit points (an escort
  statistically equal to a rank).

Superseded in part by "The organisation provider" below: the bullet "A side whose noun is a
unit holding one unit is a unit", for a fixed count.

## 2026-11-25 — The organisation provider: a lone counted unit is the root, prototypes are marked, Delete takes the subtree

The slice that carries the roll out (docs/monsters/MODEL.md, "The organisation roll", "The
provider") ruled what the plan left open.

- **A line counting one unit by a fixed figure is lowered to that unit.** *New evidence for
  superseding the same day's reading:* the adopted shape's own example, "a warband's group,
  gangs inside" ("A wandering warband is Warband 1's group with its gangs' groups inside
  it"), is the counted unit at the root with no wrapper above it. The wrapper's leader comes
  first among the root's leaders, so it is the group's officer; the wrapper's non-body parts
  join the unit's camp. The test is the line's count formula having no dice: a count of dice
  that came up one is not lowered, since the dice could as well have made several.
  *Rejected:* lowering on any single child (a village that rolled one warband would lose its
  chieftain's level); a wrapper group kept (the owner: "only group needed"); a Judge's Add
  makes a row above where one is wanted. For the owner: this reverses the evaluator's reading
  recorded above for fixed counts.
- **A Roll of a row below the top takes the share and troop its ancestor fixed.** The empty
  row's `gen` keeps `shareKind`, `troop` and `trait`; without them a lone unit would be split
  again and a special unit would throw its troop again, which is a re-roll.
- **The template rides on the root row's `gen`.** A later Roll of an empty row cannot find
  the recipe otherwise.
- **A minted prototype carries its key as a flag.** The flag is how a later Roll reuses it and
  the only mark that lets Delete remove an actor, so a library entry and a hand-made actor
  are never removed. A prototype is minted only when a stack names it; each leader is
  generated directly, one actor, not a prototype and a copy.
- **A stack's mount, carried pieces and speakers live in its `gen`.** The stack schema had no
  field for them, and with no re-roll a figure dropped by a roll is gone for good. *Not done:*
  materialising the carriers as roster members, and binding a mount actor to a leader (the
  leader records the mount; no second actor is made).
- **Delete takes the subtree.** A group nests inside its parent row's group; a row taken
  alone would leave its subtree's groups inside a deleted one. *Rejected:* lifting the
  children to the parent row. The leaders stay in the world, since the plan's sentence names
  the row, its group and the prototypes only. Both are readings and are put to the owner.
- **The treasure hand-off is one row for the first creature the roll made that carries a
  treasure type**, raised by the hoards the line counts, to the pot given or a new staged
  pot. A row for each creature would deal a hoard for every kind of beast in a camp.
- **`officerLevel` is not written.** It drives the command-capacity rule of a personally led
  unit, and nothing here gives a beastman leader a command level.

## 2026-11-25 — Generate makes a root group; a Roll that makes a village makes its faction card — SUPERSEDED IN PART 2026-11-25 and 2026-11-29

The owner: "The specification is the faction card is optional for groups, but it's not a
strict only, rather an only group needed", and, of a village, "Village always has one".
Generate on a family template had been built to make a faction card every time, which broke
the first: a wandering or lair roll of a gang or a warband got a card nobody asked for.

- **Generate makes a root group** holding one empty top row that names the template in its
  `gen`, and opens it on its Organisation section. Nothing is rolled and no card is made.
- **A Roll that makes a village ends with lib's Make its own** (`org.makeFaction`): the
  faction card is named from the group and the rows move onto it. A village is read from the
  evaluated line, never from a unit word: the top unit holds units that hold units
  (`holdsUnitsOfUnits`). A roll of a gang or a warband makes no card; a roll below the top of a
  chart makes none; a chart already on a faction, or whose group a faction already lists
  (`orgHostOf`), is given no second card (`needsFactionCard`, tested for each case).
- **Make its own writes two documents**, the faction and then the group's rows, and the sheet
  redraws on the first; whatever reads afterward waits for the second write and its notice.
- **The Roll on a Generate-made root group fills the top row with that root group itself**
  (hub ruling, corrected in place on 2026-11-25; the bullet it replaces read "Open, for the
  hub"). The group's own top row names it, the chieftain is its officer, and `makeFaction`
  takes that officer as the card's leader and the group's picture as the card's: no shell is
  left in the Actors tab. A Generate-made root group is recognised from what Generate wrote and
  nothing else (`isGenerateRoot`): one row, the top, empty, whose `gen` is the template's uuid
  alone, on a group with no stack and no officer. **No new flag.** A faction host, a row below
  the top, a group already holding stacks or a second row, and a row a pick or a record has
  touched are unchanged. Row (a), "a thing does not nest itself", stands: the plan emits no
  `parent` op for the top unit, and `wouldCycle(x, x)` still refuses a group under itself.
  *Cost:* the root group's own row now names its own host, so `orgHostOf` answers the group
  itself; `listedElsewhere` compares the host's uuid so the village still earns its card.
  `unlistRow` of that top row writes the host's rows twice, and the second write empties the
  chart: reported for the hub, not changed here.

## 2026-11-25 — The family plate is an assist on the overview row, page only, no box — SUPERSEDED IN PART 2026-11-25

The owner, on art: "You can use any part or whole of the images, they are not getting
redistributed they are getting imported by the book owner" (`ip-doctrine.md`, Art, item 1).
The plate is the section's full-page picture, imported from the Judge's own copy; the repo
ships its page number and nothing else.

- **An assist on the overview's register row, `assists.platePage`**, not a row of its own and
  not a new kind. The plan said a register row of its own; a new kind would need exclusions in
  the import dialog, the claim census and the target list for a document that is only a
  picture. `compileMonster` adds `fields.plate`, an art instruction on that page under the
  kind's own pick criteria, and `executeEntry` runs it like any field. Departure from the
  plan's wording; the owner's ruling is unchanged.
- **No box.** The hub's earlier wording was "the page and the box". `uploadPageArt` takes the
  page's placed image first and renders the page only where the recipe carries a `box`, so a
  box lets a missed image object fall back to a render, and a render carries the page foot.
  Without one the plate is the image's own samples or nothing. A test pins that the compiled
  op has no `box`. A box matters only to a later crop of the plate, which is taken from the
  image's placement and linted as a crop.
- **A file of its own.** The strip is uploaded under the member's id and an uploaded file is
  reused by id, so the plate goes under `<member id>.plate`. `img` stays the strip.
- **`flags["acks-extras"].plate`** is written by `importFamily` on the template, and a repair
  in place writes it through the actor policy's flags (every key but `cookbook` and `minted`).
  A read that fails leaves the key out, so a held plate stays; a plain re-import returns early
  and only Repair in place delivers it.
- **The plate is on the compendium index** (`CONFIG.Actor.compendiumIndexFields`, at lib
  `init`): `fromUuidSync` on a pack document answers the index entry after a reload, which
  carries only indexed fields.
- *Open:* the Variant list read through `system.axes` may be empty from the index in the same
  way; it is inferred from the code and is reproduced after a reload before it is fixed.
- *Cost:* the second art op runs on every `executeEntry` of the overview, so a direct import
  of that row decodes the plate page too; a caller that skips the `art` op skips it.

## 2026-11-25 — The Roll panel reads what a roll will make and where the page is silent; Design by selection maps what a Roll reads — SUPERSEDED IN PART 2026-11-29

Hub rulings, whole: "BUILD in S12, through the service pattern. Both are held to the doctrine: the panel names what the Judge
decides and what will be made, with page references, and carries no sentence of the page." And: "BUILD the mapped slots in S12
(troop and share as the row's gen; variant, rules and choices as rollOrganisation args). The unmapped inputs ... are NOT
rendered, since an input with nothing behind it is a bug."

- **`org-roll`**, a service monsters registers (`docs/lib/API.md`), reads the family's recipe for the panel: lib never learns
  what a part is. "This roll will make" lists the line and each part as its imported expression, chance and page reference;
  nothing is thrown (no preview roll, the owner dropped them).
- **Departure from board 1a, for the hub:** the board draws Generate disabled until the open choice is answered. The evaluator
  asks nothing and defaults every choice (`DEFAULT_CHOICES`), so each select starts at the default or at what an earlier roll of
  the chart recorded, and Roll is never held.
- **Design by selection is the same Roll.** A unit's share and troop are written to its empty row's `gen` through `org.editRow`
  (`planEdit` takes a `gen` patch), which `rollOrganisation` already reads as `inherit`; variant, rules and choices are its own
  arguments; a slot's die is a Roll of that one row. A troop select is offered only where the troops rule is on and the
  unit's share is the special one, since the evaluator reads the pick under no other condition.
- **Not rendered, with what each would need (for the owner):** a per-unit trait (the Roll reads a trait for the unit that holds
  units only through `inherit.trait`, written by an ancestor's roll: a slot needs the evaluator to honour a trait on a unit it
  rolls itself); the village row (a `villageSource` per row, today one for the roll); guard, caster and dependant counts (no
  `inherit` field carries a count: each needs the evaluator to take a count override per part); bodies typed on an empty row (a
  `count` in `inherit`; a count is set by hand on a filled row, Edit); 1b's Build (a Roll writes at once, there is nothing to
  build).

## 2026-11-25 — The chart reads a pack template through `getIndex()` and loads the whole template for its Variant list — SUPERSEDED IN PART 2026-11-26

Supersedes in part "The family plate is an assist on the overview row" (its bullet that the plate on
`CONFIG.Actor.compendiumIndexFields` is what `fromUuidSync` answers after a reload). New evidence: the
S12 live walk read a pack template after a reload and got an entry with the keys name, type, folder,
img, _id, sort, uuid and pack, and 0 variants where the loaded document has 6. The server builds a
world pack's startup index from the document class's own core fields; `CONFIG.Actor.compendiumIndexFields`
is applied by a client `pack.getIndex()`, which core never calls at startup.

- **The plate:** the chart awaits `game.packs.get(<pack id>).getIndex()` before the sync read
  (`readAfterIndex`); it answers at once once a pack is indexed, one request per pack per client, never a
  whole document.
- **The Variant list** reads `system.axes`, which no index carries: a Roll loads the template whole with
  `fromUuid` on the press (`familyOfRows`). This closes the *Open* note of that entry.
- **Not changed:** `place.mjs` `packPlaces` reads its index fields the same way and has the same gap;
  an index per pack at ready is a cost the hub weighs.
- **A Recall is drawn only where it can succeed** (`recallOffered`): a top row has no row to go back
  under and `recall` refuses it with `topRow`, so a card or chip there draws none; so does a row whose parent row holds no group. A parent holding a lone actor still refuses, with its reason.

- **A body is minted as the rank and file.** A body's spec names no role, and a Role axis with neither
  a default nor a pin rolls among every option, leaders included. A body's mint pins the rank-and-file
  key (`STANDARD_ROLE`) when the template's Role axis has no default and lists that key; an axis that
  names its own default is left to it. A pin is honoured only where a cell names the option (an option
  is available when it is the axis default or a cell names it), so an axis with no default and no
  rank-and-file cell still rolls a leader: its remedy is the default, written where the importer's
  `roleAxis` adds the axis, and is not made here. The key is the importer's structural name for the axis's
  first option, not a printed figure. Whether the walk's champion came from such an axis is not
  established offline; the test pins the procedure.

## 2026-11-25 — Remove takes one row

The owner (k): "the org chart tree is nested, removing from a level does not automatically delete the structure
beneath - these are stacking containers inventory of references to one source of truth objects". Remove from chart
now takes only the pressed row and lifts the rows directly beneath it to its parent, writing the host alone; before,
it handed the whole subtree to the removed row's group. Rejected: keeping the hand-off to the group, which moved
documents the pressed row did not name. Cost: a removed top row takes its `gen.template` with it, so the rows lifted
from it read no template until one is set.

## 2026-11-25 — A village is a faction with one row per part — SUPERSEDED IN PART 2026-11-25

Supersedes in part "Generate makes a root group; a Roll that makes a village makes its faction
card", which moved a village's rows onto a card made after the Roll and left the root group as the
top row's holder. New evidence, which that ruling did not know: the owner's A, "Village is a level
above warband, and is a faction by default/possibly definition", and the owner's sentence on the
parts, "They need the same controls as warbands, they just happen to be druges, whelps, prisoners,
females, beasts etc some of which are non-combat". Of group depth, the owner: "follow raw, it's
clear about up to two levels (group, and group of groups) for random encounters (aka wandering and
in-lair)".

- **The village is the faction.** Its warbands are the faction's top rows, with gangs inside them;
  the chieftain is the faction's `leaderUuid`; the village's own record (template, tier, leader
  role) rides on the faction, `flags["acks-extras"].organisationGen` (docs/lib/ORGANISATION.md),
  since no row carries it. Nothing is written to the faction's `strength`. A Roll makes the card
  first and writes onto it with `planRoll({topIsHost})`, then deletes the now-empty root group;
  the root group's roster rows and its parent group pass to each group that took its place.
  Undo of that Roll restores what it restored before, with the tracked lists the result carries
  (`created` the card, `deleted` the root).
- **Each part that is no body is a row of its own** beside the warbands, one stack, labelled as
  imported; there is no camp wrapping them at the village level. The village-level trait's
  beasts are a part row of their own. No combatant or non-combatant flag, gate or sort exists.
- **The split below the village level was not ruled on**, so a warband's or a gang's own camp
  child stays as landed, in a village or alone. A village whose top unit holds a body part of
  its own keeps the landed shape too, and a part-row plan refuses it (`topHoldsStacks`), since a
  faction holds no stacks.

The phase session's and the hub's rulings on what the build left open, on the owner's words
above and "No shipping house rules please":

1. **A part row's officer line is a warband row's line without Make.** Where a part row's group
   names an officer (`system.unit.officerUuid`, set by any path), the card draws the line with
   the portrait frame, Open, Clear, "Delete actor…" and Delete's linked-actor handling (the
   warning's tick, Undo). Make is absent: no disabled button and no words saying it is missing,
   since the imported entry carries no leader role for a part that is no body. A part row whose
   group names no officer draws no officer line in this slice, since the entry cannot feed a Make and this
   minor has no hand-assign path (superseded in part by lib's "An officer line that cannot make a leader adds an
   actor, and an actor dropped on any line replaces the officer", the same day: the line is drawn with
   **＋ Officer**, and a part row's line names no role word). The owner, of that empty state: "Just add an officer button solves this
   issue, user can manually drop one if they want as a replacement instead". A "+ Officer" button and an
   actor drop on every row's officer line are built in the next slice, not in this one.
2. **The village level's trait beasts are a part row of their own.**
3. **A village with a body part of its own keeps the landed shape**; the live walk reports
   whether the real beastman village has one.
4. **A part row offers no Roll.** The row's `gen.part` names the part's source, which the Roll
   writes for a part and for nothing else; the chart draws no Roll on such a row and Roll, given
   one, is refused as `part` (`ACKS-LIB.org.roll.refused.part`). It was already refused as
   `filled` while its group stood; the new refusal covers a row whose group was deleted. Slice
   (g)'s count die later becomes the part row's reroll; nothing is built for it here.
5. **"+ Make the chieftain" also shows when the faction's leader is blank** (after a Clear, say),
   as board 1q draws for any line with no officer. The seat test is unchanged.
6. **Every control on a part row keeps Foundry's ownership tests only**, as on a warband row, and
   no other gate is added.

Rejected: a flag marking a part combatant or not (the owner: "Add no combatant or non-combatant
flag, gate or sort"); a camp row under the village. Cost: a village whose top unit holds bodies is
the old shape until it is ruled on.

## 2026-11-25 — The recipe editor (S4b)

The editor is `scripts/monsters/recipe-editor.mjs`; what it does now is `MODEL.md`, "The recipe
editor". Ruled and picked while it was built:

**The Role select (the hub's approval of frame 1t).** "The Role select offers the shipped roles
plus Mount and Beast. A Mount or Beast part names its creature by a link to that creature's own
imported entry: its figures and its own recipe are read there and never copied in. 'Label' is not
a role: a part with no source is the labelled stack." This **reverses the S4b brief's pick 1**
(no mount, beast or label role), which was the phase session's pick and not an owner ruling.

**A Roll for a part with no link (the hub's ruling).** "A Roll for a Mount or Beast part with no
link writes a labelled stack named by the part's Label, with a finding on the Judges' card." The
finding is `unlinked` (`MODEL.md`, "The organisation roll").

**Five departures from canvas 3, by the orchestrator.**

1. The Units table shows the recipe's size rows; the village, warband and gang chain is not
   derived.
2. No caster Level field (the owner: "A recipe part carries no grade").
3. "Hit points fixed" is the new `fixedHp` field on a part.
4. Each door edits its own document, and the window's header names it.
5. A blank-label part shows its role.

**The editor's own picks.** No Save and no confirm, and Reset all writes at once; When is a
checkbox per unit word; Found in is a view filter and stores nothing; a share is edited as NN%;
a Mount or Beast word the import resolved is written into the part only on Link; unticking and
reticking a unit word reorders `when.units` and reads as a hand change.

**The doors.** Which document each of the three writes is `MODEL.md`, "The recipe editor".

Strongest counter-argument to departure 4 (medium): a Judge who edits a monster's Ecology tab may
expect a roll to change. The header names the document, and `MODEL.md` says which one a roll reads.

## 2026-11-25 — A grog breaks on its beastman bearer's defeated or dead status, never on its hit points (gear S9b-2)

The page breaks a beastman's own flask when the beastman is slain (MM p. 56).
**Ruled by the release hub** (its ruling 3): the break follows the defeated or
dead status only, and only where the bearer's own kind is beastman. A beastman
at no hit points with no status keeps its grog, since the Judge has not called
it slain; a body of another kind carrying a beastman's grog keeps it. The
listener reads the status on the actor itself, never lib's bearer-down hook,
which fires only for a reach's bearer and names hit points before the status.
The drink flag names beastman as the grog's own kind (`ownKind`), the closed
monster-type key the kind reader carries.

Rejected: breaking at no hit points (the Judge's call, not the hit-point
track's); breaking any bearer's grog (the page names the beastman's own).

## 2026-11-26 — An imported die takes the by-weapon modifier back off its own damage bonus (T-0724)

A stat line that prints a die or "by weapon ±N" moves the ±N onto the actor's
`system.damage.mod`, and core adds that modifier to every weapon the creature
rolls. A die that is the converted equivalent of the by-weapon damage counted
the modifier twice, and a natural attack beside a by-weapon one gained a bonus
it should not have. **Ruled** (the release scope's call, the route the beastman
phase 2 architect named): every weapon the binder mints beside a lifted
modifier whose formula is a die takes the modifier back on its own
`system.bonus.damage`, so core's addition nets to the die. The actor keeps the
modifier, which stays where a Judge edits it, exactly as for a leader-table die
(2026-11-24). It is applied where a die item and a lifted modifier meet:
`bindMonster` (the modifier is known only after every mode is read, so the
take-back is a second pass over the weapons), a form's attack routine
(`weaponsFromRoutine`) and a person block that prints routines beside a damage
clause. The legacy stat line, a grid row's single Strike and a person's single
weapon carry only the marker beside a lifted modifier, so they have nothing to
take back.

A weapon whose formula still says "by weapon" keeps a bonus of 0, including one
printing a different modifier than the first (it keeps that text, as before): a
by-weapon attack is what the actor's modifier is for, and nothing the page
prints would say what its bonus should be.

**Rejected.** Zeroing the actor's modifier, for the 2026-11-24 reasons. Writing
the difference onto a differently-modified by-weapon segment: it would invent a
figure for a case no page forced and cross the grade-die take-back, which reads
a bare marker.

**Cost.** The take-back is written at import against the modifier then on the
actor. Where a later stage rewrites the actor's modifier (a leader's printed
bonus, a kit, a trait), a die weapon nets to the change from the imported
figure rather than to zero. A repair in place replaces a creature's minted
weapons, so it writes the take-back too. The Statblock and the Follower Card
already add the weapon's bonus, so a converted die shows alone with no
modifier part and no converted-die note, and a natural die beside a by-weapon
attack shows its die alone.

Strongest counter-argument (medium): the take-back is a figure on each weapon
that a Judge who edits the actor's modifier must change too. The weapon's own
Damage bonus field (Item sheet) shows it.

## 2026-11-26 — A Role axis always has a default, and a body never rolls its Role (T-0826)

Supersedes in part "The chart reads a pack template through `getIndex()` and loads
the whole template for its Variant list", in its bullet "A body is minted as the
rank and file" (2026-11-25, under 7 days old). New evidence: a Role axis with
neither a default nor an available rank-and-file option still minted a leader,
since `chooseAxes` treats a pin of a key the axis does not make available as
absent and falls through to a roll; the bullet's remedy ("the default, written
where the importer's `roleAxis` adds the axis") reached only an axis the build
created, and `roleAxis` leaves an axis it finds as it is.

**Ruled** (the release scope's call; the owner: "Design choices (T-0798, T-0818,
T-0826 and similar): make the call yourself and build, as long as it follows the
repo's design rules"):

- **`roleAxis` writes the default on every write:** Standard is listed first
  where the axis lacks it, and an axis with no default takes it. A default
  already set is left, since the Judge's is the override.
- **A repair keeps a Judge's default.** A repair writes the build over the held
  template whole, and the build's Role axis starts on Standard, which would
  replace a default a Judge picked. `keepHeldRoleDefault` carries the held default
  onto the built axis where the built axis still lists that option.
- **A body never rolls its Role.** `pinsOf` pins Standard wherever the Role axis
  has no default, listed or not, and `mintPrototype` passes `noRoll` for the axis,
  a new option of `chooseAxes` and `generateFromTemplate`: an axis it names that no
  pin, derive or default settles stays unchosen. A body then takes the Standard
  cell where one exists and no role where none does. A template imported before
  this change needs no migration: the roll-time half covers it, and a repair writes
  the default.
- **Not built:** the template sheet's axis default select (the Judge's control for
  this default) goes to the BM-SURFACES lane.

Rejected: a sentinel pin value for "no option" (`pinsOf` cannot tell an available
Standard from a listed one, so it would drop a Standard cell that exists), and a
held-edit offer for the default (the held-edit machinery keys on read stamps and
register-row origin, which an axis default has neither of, and a Judge's pick is
the override, not a conflict to ask about). Cost: a repair never moves a Role
default a Judge chose, and a body from a template with no available Standard cell
has no Role choice, so a kit cell keyed by Standard does not apply to it.

Strongest counter-argument (medium): `noRoll` is a lib option for one axis's sake.
It is generic and defaults to none, and a `$none`-style pin cannot express "the
pin if available, else nothing", which is the case that matters.

## 2026-11-26 — A count for every so many bodies, and a creature's own unit words (T-0722, T-0721)

A page that prints a die of dependants for every so many of the creature's own
kind is a count the shape could not hold: one block per N is not a percent once
rounded (a third of nine bodies, rounded down, is two where nine holds three
blocks of three), and `ratioOf` with `dice` already means a share and fails
`validatePart`. So `count.forEvery` joins `perUnit` and `round`: with
`ratioOf` and one of `dice` or `literal`, the figure is thrown once per block.
The reader writes it for a `drudge`/`whelp` sentence worded "for every N \<word>"
where the word is `archers`, `warriors` or the plural of the creature's own
name; any other word adds no part.

What a block count rounds by: the page prints none, so the part's `round` stays
blank and the evaluator takes the Judge's `unprintedRound`, the choice a
percentage with no rounding already has (the Roll panel lists it for a for-every
part too). The throws follow `perUnit`: one throw of the expression per block,
recorded as the sum, so a repeat of the roll throws the same number of dice.

What the blocks count: a recipe with no split keeps every body under one key, so
the printed word names nothing the evaluator can match. `RECIPE_BODIES` is the
reserved `ratioOf` word for every body of the unit, and with no split in force
any `ratioOf` a share names resolves to all of them. Before this a share of
"warriors" on a creature the page never splits made zero, silently.

The reader's unit words: the fixed four started every recipe, and a creature
whose lines count in another group (a side's noun or unit) had its scoped parts
read with no unit, which the evaluator never applies. The words the lines name
now scope the parts once a fixed word has started the recipe. They do not start
one: taking them as a start would give four more creatures a recipe, from one
leader or guard sentence each, that no walk has seen. Whether the Role cells those
leader parts name exist for them is unmeasured (the leader locator in
`importer/leader-roles.mjs` names no unit, so it likely does).

Rejected: a percent with a rounding (inexact, above); overloading `ratioOf`
with a die (`validatePart`, the editor's count text and the preview's formula
all read that pair as a share); a start from the lines' words (above).
Cost: the editor shows a for-every count and edits its die or figure, but the
block size, the base and the rounding have no control; that needs a design board
and is on `ROADMAP.md`.

Strongest counter-argument (medium): "bodies" is a word the evaluator reads
beside the printed keys, and a creature whose bodies are split could mean one
kind by it. A split creature's page names the kind (`archers`, `warriors`), which
keeps its own key, so the reserved word only ever means all of them.

## 2026-11-27 — A monster's ability scores are optional and feed the module's throws; a blank gives no modifier (T-0906) — SUPERSEDED IN PART 2026-11-27

The owner, 2026-11-27: "optional raw monsters can have scores with bonuses
default assumes flat 9s".

Read: a Judge may enter a monster's six scores on the Classification tab
(`flags["acks-extras"].extras.scores`), and an entered score gives its modifier
through the acks system's own attribute table. A blank is the default specimen,
the flat score the page starts every attribute at, whose modifier is none, so the
module adds no part for it and writes no figure for the 9. A monster with
Constitution 13 entered takes the system table's modifier for 13 on its swim
breath; one with the field blank takes no Constitution part.

Built: `lib/actor-read.mjs` `abilityMod` answers for a monster from
`enteredScore` through `attributeModifier` (the one reader of the system's table,
which `formation/jumping.mjs` now imports instead of its own copy), and 0 where
the field is blank. Every caller of `abilityMod` follows: the swim breath, the
squeeze push, a door bash, a night's Endurance allowance, an ability's score
term, and the influence, henchmen and languages readers. The swim row names the
Constitution part for a monster only where a score was entered, so a blank keeps
the tooltip T-0645 gave it.

Rejected: writing the default score into a blank (a printed figure in the
world's data, and a Judge could no longer tell entered from assumed); reading a
monster's `system.scores` (the system's monster model has none, and a stand-in
sheet modifier would be a second source); changing `equipment/attack-mods.mjs`,
whose ability reads sit behind `weaponContext`, which answers null for a
non-character, so no monster reaches them. The module computes no attack total:
`lib/patches/attack-throw.mjs` appends its rows to the modifier list the
system's own `getAttackThrowModifiers` returns, and the system sums them. The
system's monster model adds no Strength or Dexterity to an attack, so a row for
an entered score would be a modifier no monster attack carries today.

Cost: a monster's entered score moves figures beyond the crossing (a monster
target's Wisdom in an influence throw, a monster henchman's Charisma), which is
what an entered score is for, and the system's own monster attack and damage
rolls still ignore it.

Strongest counter-argument (medium): the system declares that monsters have no
ability scores, so a module reading one for a monster departs from the system's
model. The score lives in this module's own flag and is read only by this
module's throws, none of which the system makes for a monster.

## 2026-11-27 — An attack row shows its stack's count (T-0905)

The owner, 2026-11-27: "show count".

Read: a monster carrying several of one weapon (three spears as one item of
Quantity 3) shows the figure on the Attacks tab, where it is used, as the
Inventory tab already shows it. A Spear row of Quantity 3 reads `Spear ×3`; a
Claw of Quantity 1 reads `Claw`.

Built: the sheet's context carries `weaponCounts` from lib `countView`, the one
list rule S11 made for every count, and the Attacks row draws it as the
Inventory row does, with the provenance tooltip. No design board: the count
reuses the approved S11 look on one more list.

Rejected: a count control on the row (the Inventory tab and the item sheet
already edit the Quantity, and `offersCount` is a separate question); reading
the count into the round's attack counter, which the Attacks tab already
carries and which counts attacks, not weapons.

Strongest counter-argument (weak): a natural weapon is never stacked, so the
count serves only carried arms. Those are the rows the report was about, and a
natural weapon of Quantity 1 draws nothing.

## 2026-11-27 — An entered score reaches the jump and a throw against magic; the rules MM ch. 3 gives a monster's scores wait (T-0906)

New evidence: the entry "A monster's ability scores are optional" was built from
the owner's words and the callers of `abilityMod`, before MM ch. 3's section on
a monster's ability scores was read. That section gives a monster's score the
character's bonus or penalty on the rolls and throws its ability governs, except
where it says otherwise. Two module throws read an ability without `abilityMod`
and are such throws: the jump's Dexterity and the Wisdom part of a throw against
magic. Both now read an entered score (`crossing.mjs`, the jump row's options;
`lib/saves.mjs` `saveSpec`). A monster with Wisdom 16 entered throws against
magic with the system table's modifier for 16 as a Wisdom part, and with the
field blank it has none; a jump with Dexterity blank still takes the creature's
assumed score.

Superseded in part: that entry's reason for leaving attacks alone. The same
section gives a monster's Strength on attack throws and damage a figure of its
own, read from a table against the natural attack's average damage, not the
character's modifier. No module change to attacks follows from the character
table, and whether the module builds the monster's own is put to the owner. The
section's other departures from the character rules each rest on a printed
figure or table and are ROADMAP: Strength on maximum load, Dexterity on a
non-humanoid's speeds, Constitution on each Hit Die roll, Charisma on morale,
and Intelligence on a sapient monster's proficiencies, languages and
repertoire or a bestial one's tricks.

Unchanged: a monster's armour class (its printed figure is the creature's;
`roll-mods.mjs` `armourLift` takes Dexterity out of a character's alone), the
henchman allowance (`henchmen/acks-adapter.mjs` `chaScoreMod`, null for a
monster), and the follower card's attack figure, which mirrors the system's own
monster attack roll.

Strongest counter-argument (medium): the departures for Strength, Constitution
and Charisma touch the figures a fight shows (attacks, hit points, morale), so
applying the character table to a swim breath while leaving those out can read
as half a rule. The throws changed are the module's own and take the
character's bonus as the section says; the departures need tables the importer
does not read yet, and the ROADMAP row names each.

## 2026-11-27 — A monster's entered Strength adjusts its attacks through the MM ch. 3 table (T-0907)

The owner was asked: "Should a monster's entered Strength adjust its attacks and
damage, using the MM table?" and answered: "Yes, build it".

Read: a Judge who enters a monster's Strength on the Classification tab sees the
attack throw and the damage roll of that monster's attacks carry one more
labelled row, the table's cell for the score and the attack's average damage.
For invented figures, a monster with Strength 11 whose claw deals 1d6+2 (average
5.5) takes the cell of row 11 in the column whose band holds 5.5, and the row
reads "Strength 11, 5.5 average damage (page)". A monster with the field blank
takes no row, and a monster that wields a sword marked `weapon` takes the
modifier the system gives a character of Strength 11.

Built: `monsters/strength-contributor.mjs` joins lib's attack seam. It acts only
for a `monster` with an entered Strength, adds the throw row for a melee attack
and the damage row for a melee or thrown one (the system's character model's
own split, never missile, never a spell carrier), and picks the figure by the
weapon's `naturalWeapon` mark: `weapon` takes `abilityMod`, anything else or no
mark takes `strengthAttackBonus` at the average of the weapon's base damage
formula. The average is lib `dice-bounds.mjs` `formulaAverage`: Foundry's own
`Roll` minimized and maximized, null where a formula has no finite extremes. A
formula with no average, an absent table or a blank cell adds nothing and
reports nothing.

Gap ruling: an average between two printed bands falls in the lower band
(`monsters/strength-attack.mjs` `strengthBandFor`), on the basis that the same section rounds a
positive half down for its load adjustment, so a half beyond a band's edge stays
in the band it passed.

Rejected: requiring the mark for the table, which would send every unmarked
natural attack (the system's own monster pack and older imports carry no mark)
to no row, so the rule would fail on the commonest case; a second dice parser in
the monsters feature, when `Roll` already reads every formula the system rolls;
reading the damage mode, which never reaches the attack's context (`ctx` carries
the weapon, and the base formula is the weapon's own); moving cast-apply's own
bounds onto lib's, whose callers expect a throw and a non-finite total passed
on, which would change what a cast does with such a formula.

Cost: a monster sheet's own attack figures do not show the row, because the seam
asks its contributors only with an attack in flight; the dialog's modifier list
and the posted card show it (ROADMAP). A wielded arm the Judge left unmarked
takes the table's cell, and the Judge corrects it by marking the weapon
`weapon`.

Strongest counter-argument (medium): an unmarked weapon counts as natural, so a
monster's carried sword the Judge never marked takes a figure from the natural
table where the chapter intends the character's. The mark is one select on the
weapon's ACKS Monster group, and the label names the average damage it was read
at, so the Judge sees which rule was applied.

## 2026-11-27 — The recipe reader's five under-reads on non-family pages (T-0867)

T-0721/T-0722 left five wordings unread on the pages of creatures outside the
beastman family. They are read now, each as a part shape the recipe already has.
The count is the local corpus: every monster entry of the books on this machine
read through `executeEntry` and `monsterProseChannels` (335 entries), the old
reader against the new, part by part.

Read:

- **A share of the males.** The dependant locator takes "males" as a base beside
  `archers` and `warriors`, with or without "of", after "\<unit> will have" or
  after "there will be" (the unit then being the one the sentence ends on; a
  sentence naming none adds no part, so it cannot start a recipe). `ratioOf` is
  the printed word, as for warriors, so the roll counts every body of the unit
  today: the evaluator resolves any share word to all bodies where the creature
  has no split. A creature with both a split and a share of males would count
  none; no page in the corpus is both.
- **Dependant words.** `drudge` and `whelp` joined by `egg`, `child`/`children`,
  `female` and `noncombatant`, each in either number, with a bracketed note after
  a word allowed and dropped from the label. Part keys are the singular
  (`dependant-egg`, `dependant-child`). Females are a dependant here because the
  one page that words its females as a share of males puts them beside its eggs;
  a page that wrote them as bodies would need the locator revisited.
- **Leaders.** "Ruled by" reads as "led by", with up to three words (adjectives,
  commas) between the count word and the rank. The morale sentence then finds the
  chieftain part it was waiting for. An escort listed after "accompanied by" or
  "escorted by" (the subject a rank) is one `guard` part per item, key
  `escort-<noun as printed>`: a die or count word, "additional" ignored, a rank
  noun pointing at that rank's Role cell, any other noun a creature as printed,
  and "for every \<unit>" the part's `perUnit`. Its units are the paragraph's
  "encountered in" unit where it names one, else the units of the rank's own
  leader part; with neither, no part is written, since a part with no unit is
  never rolled and would otherwise start a recipe. `partKind` counts it as a
  chieftain's guard.
- **A kennel clause.** "will have a kennel with \<die> \<beasts>" reads as a guard
  clause beside "will be guarded by", alone or as the second clause of a sentence.
- **A guard's place.** A guard sentence that names exactly one of the stat
  block's two places before its own clause keeps it as `when.place`. The
  evaluator still ignores `place` on a part that is not a size part, so the guard
  rolls at its unit in both places; the field is what the editor's Found in
  filter and the part's description show.

What it did on the corpus: the entries with a recipe stay 13 (six beastman
breeds and seven others), and no entry gains or loses one. 331 of 335 recipes are
byte-identical; the four that change are the creatures whose parts are gained.
Parts gained: 13, on those four entries; changed: 1 (a guard's place); lost: 0.
Every part passes `validatePart` and every part but a size part holds a unit.
Lines carrying each wording, read with a pattern wider than the locator (the
census pattern reads "carry" more widely than the locator does, so the last
column is the measure):

| Wording | Lines | On an entry with a recipe | Gain a part |
| --- | --- | --- | --- |
| a share of the males | 3 | 2 | 2 |
| "ruled by" | 4 | 1 | 1 (the only one naming a rank) |
| "accompanied by" or "escorted by" | 32 | 2 | 2 (the only two with a rank as subject) |
| eggs, children, females or noncombatants as a share | 7 | 3 | 3 |
| a kennel clause | 1 | 0 | 0 |
| a guard sentence naming one place | 1 | 1 | 1 changed |

Having a unit is not being rolled. Of the 13 gained parts, 9 are made by some
side of their creature's own encounter lines in the organisation roll (run with
a fixed die). The other 4 are one creature's, whose sentences place them in a
unit its lines never count, so no side of it reaches them. The page's scoping is
kept: the same mismatch already leaves that creature's caster parts unrolled, and
the fix, if it is one, is the owner's.

Still not read, and why. The five wordings also sit on pages whose recipe nothing
has started: the 2026-11-26 entry rejected starting one from the lines' own
words, and these pages state no leader or guard sentence the fixed unit words
reach, so their share, their kennel and their escort stay unread. The kennel
clause is the case in point: its one line is on such a page, so it gains nothing
on today's books and is read on any page a fixed word has started. Whether
those pages should start a recipe is the owner's call, and it is still open. A
word such as "juveniles", or a creature's own name in a dependant list beside
"eggs", is no dependant word and adds no part. A Role cell exists only for what a
role sentence prints with its figures. None exists for the chieftain a "ruled by"
sentence names (the page prints no hit points), for the new dependant words, or
for a sub-chieftain a page names only in an escort, so those parts stand as
labelled stacks; `leader-roles.mjs` is unchanged.

Rejected: writing "males" as `RECIPE_BODIES` (the editor and the tooltip would
name "bodies" where the page says males, and the evaluator reads both alike);
widening "encountered in" to "their" and "its" (it reaches every captive and
caster part's unit, which this change does not measure); reading the place into
the evaluator (a behaviour change to every guard, caster and captive part).

Strongest counter-argument (medium): a part that names a unit is written even
where nothing rolls it, so 4 of the 13 parts are in the recipe and the editor
and never in a Roll, which reads as a reader that works. The page's own word is
what the part holds, the creature's other parts already behave so, and moving a
part to a unit the page does not name would be the reader's guess; the Judge sees
the unit on the row in the recipe editor and can change it. The measure above is
what keeps the claim honest.

## 2026-11-28 — A kit is a core bundle given to a stack, a body or a group

**Ruled (owner), 2026-11-24.** "Humanoids, including beastmen, should have an
(optional, not used for basic entries, used for advanced beastmen rules) equipment
inventory. A kit can ALSO include stat bumps or abilities", and "The Roll at Random
and Design by selection are tools for the tab". A take-off undoes a kit's items,
stat changes and abilities only.

- **A kit is a bundle** flagged `flags.acks-extras.kit` (`{stat, suits, cite}`): one
  minted per troop row, or a Judge's own bundle offered by a box on its sheet.
- **A kit makes a body its troop type, so the troop type is the kit's stat side and
  no condition on who may wear it** (ruled 2026-11-28; example: a plain stack of a
  variant draws among every troop kit minted for that variant). A minted kit lists
  its variant and ranks in what it suits and leaves the troop types empty, which
  reads as any. A troop list on a Judge's kit holds the special-troop keys of the
  organisation's troop axis and nothing else. A bundle minted earlier keeps its old
  troop list until a repair rewrites it, and suits no plain stack until then.
- **A stack's kit lands on a base actor of that stack's own.** Minted prototypes are
  shared by every stack of a kind and a library creature may be the base, so the
  first kit copies it. Item ids, the stat paths' old values and the base the kit was
  laid on are recorded. The copy keeps the organisation prototype mark, so the chart
  still reads the stack's troop, and carries a mark of its own that keeps the
  generator from handing it to another stack. A record whose base the stack no
  longer stands on (a troop Edit re-pointed it) is no kit the stack wears. A moved
  stack takes its kit off exactly: the copy is the stack's own while no stack the
  mark names still points at it, which a duplicated group's shared copy fails.
- **One body's kit is a record on its stack:** its delta adds the kit's items, hides
  the stack kit's with tombstones and carries the stat changes. No stack is split.
  The tombstones follow the stack's kit: a new kit hides its own ids and a take-off
  lifts the old ones.
- **A kit bundle dropped on the group's sheet** is the Kits window's give at the
  scope of the row it lands on (body, stack, else the group), by the same functions
  and the same words.
- **A leader's armour class and damage** come from the family's leader cell through
  `kitArmourClass` and `kitDamage`, else stay as they are.
- **Controls, not gates:** a kit that does not suit is given and the row is marked;
  a stack with bodies on the map waits for a recall. 2026-11-28, "All recommended" (Q15,
  yes): a group's kit reaches every nested group's stacks; one the seat does not own is skipped.

Supersedes in part importer DECISIONS-through-v11.14.5, "2026-11-04 — A beastman's
kit is a preset of stat cells…", its no-items bullet. New evidence: the owner's
words above. Rejected: pinning a kit against a re-roll, and weapons riding along at
generation (it meets the "By weapon" marker ruling).

## 2026-11-29 — The owner's answers the beastman plan held

The beastman organisation plan, retired 2026-11-29, quoted the owner's words
below, and no DECISIONS file held them. Each is verbatim under its own date.

- 2026-11-24, on the group actor type: "Fixing the group actor type to handle
  generating a warband, assigning special troop types, equipment packages, spell
  casters, etc. Seems like the right approach. Many of these items generate
  ranged aura effects or require an action to activate. All of that game surface
  is in scope."
- 2026-11-24, on kits: "Furthermore, creating kits (including random ones suited
  to matching roles and custom as a group, as a unit type, or as an individual)
  is desired."
- 2026-11-24, on pictures: "Use the template picture for the template, use the
  specifics for each where available. Use the art splash (pg 56) for the warband
  generator."
- 2026-11-24, answering the planning session's questions 3 and 4 on the
  template's picture: "3) no, see previous answer" and "4) yes, template should
  show a unique template image or none at all".

## 2026-11-29 — The template's Generate makes one individual, always

The owner: "The monster templates is a major regression, again they should be the
tools to create an individual. The beastman/warband/village tool is separate." And,
earlier the same day: "the template should be for an individual only, the group
generator needs a UI rework and new access point".

- **Supersedes in part** "Generate makes a root group", its Generate bullet. Evidence the
  ruling did not have, inside its seven days: the press handed the template to the
  `template-generate` service and returned before the sheet's axis picks, ticks and base
  actor were read, so every family whose members carry an encounter line, and every
  one-creature leader template, made an empty group whatever was picked.
- **The sheet's Generate has one path**: `generateFromTemplate` with every pick. The
  `template-generate` contract and its registration are gone, and so are the Recipe…
  buttons the sheet's Edit structure listed; the recipe editor is reached from the chart.
- **Generate and the base drop follow `ACTOR_CREATE`**, since they write nothing to the
  template; Edit structure stays the template's own edit right. A seat that may not make a
  folder files the creature at the top level.
- **Kept:** `generateHost`, `isGenerateRoot`, `retireRoot` and `needsFactionCard`, so a
  root group already in a world still Rolls, and the group generator's window uses the host.
- *Example:* a beastman family with a kind and a leader role picked makes that one
  creature, its `generated.choices` the picks, and no group.

## 2026-11-29 — The chart opens the group generator; the Roll panel and Design by selection go

The owner: "the template should be for an individual only, the group generator needs a UI rework
and new access point". The approved boards (Generator, GeneratorDoors) draw the chart's one
button.

- **Supersedes in part** "The Roll panel reads what a roll will make…": the panel and Design by
  selection as dialogs of the chart, and the `org-roll` contract. Evidence the ruling did not have,
  inside its seven days: on a fresh root Design by selection was Roll at random under another title (its
  slots need a row beneath the top, and the press always rolled the whole chart, so none was left to
  design), and a hand-added row had no way to name a family. What the panel read stays, now in
  the window: the monsters feature reads its own recipe, and lib never learns what a part is.
- **One door on a chart:** **Generate…** replaces Roll at random and Design by selection, is drawn on an
  empty faction chart, and opens the window with the chart's family fixed. A press into the chart fills the
  cards listed at the press, so a top-unit roll's empty cards are not filled at once; they are the window's
  Units, whose share and troop are picked there before the fill. A card's Roll stays one press where the chart
  recorded a variant, and otherwise opens the window on that card.
- **A press into a chart deletes nothing**: the host is the Judge's, and a Roll that refuses has already cleaned up
  after itself. Only a press that made a new group deletes what it made.
- **Seats are Foundry's:** the button needs ownership of the host and Create Actors; a seat that does not own the
  chart opens the window read-only with the reason.
- *Example:* a faction chart with three empty cards opens the window reading "Fill 3 cards"; with Top unit only
  it rolls three units, each leaving its own empty cards beneath, and a second opening lists them as Units.

## 2026-11-29 — The generator stands a creature up; a lone monster is a group of one

The owner: "The monster templates is a major regression, again they should be the tools to create an
individual. The beastman/warband/village tool is separate." The approved door board
(GeneratorDoors) draws one new door, the encounter card's **Stand up…**, and none on a template, a
monster sheet or their right-click.

- **The card opens the window on its creature** (`group-generator` `open({source})`, the creature's uuid, with
  the wilderness line). The window resolves it (`stand-up.mjs`): a member of a family opens on the family and
  its variant, a one-creature leader template's creature on that template, and any other creature is a lone
  monster. A variant option's cookbook stamp is the whole link; the window never matches by name.
- **A lone monster is a source too** (the design's answer A, the orchestrator's pick, not an owner ruling): the
  press makes its encounter group (`makeEncounter`) and Rolls its one stack (`rollEncounter`) on the line the window
  shows, and deletes the group on a refusal. It has no variant, units, choices or place; Make an
  encounter group on the monster sheet stays as the shortcut. Its own recipe stays unread (monsters ROADMAP).
- **The card names no state**, so the window opens on its own default, Wandering; the card gives the line only.
- **The button is the viewer's**: kept on the card for a seat with Create Actors where the generator is registered,
  taken off the card for any other, since a whispered card reaches every Judge seat.
- *Example:* a throw whose creature is a family's member opens the window on that family and variant; one whose
  creature is a lone monster opens it on that monster, and Generate makes its group.

## 2026-11-29 — The monster sheet's Deal button is drawn to a seat that may create Cards

The button beside Treasure Type opens a treasure pot, and creating the pot is Foundry's Create Cards permission (`newPot` asks `game.user.can("CARDS_CREATE")`, 2026-11-29 treasure, "The pile's owner stages the pot"), so the sheet reads that permission and no longer the role. The owner, 2026-11-25 (selected): tools follow Foundry's permissions ([../DECISIONS.md](../DECISIONS.md), 2026-11-26). A Judge holds the permission on every world, so only a seat a world grants it to is added; the button stays idle while the sheet states no letter, and nothing is rolled until Deal is pressed in the pot.

## 2026-11-29 — A generation's speakers and mount are chips on the count line

## 2026-11-29 — A generation's speakers and mount are chips on the count line — SUPERSEDED IN PART 2026-11-29 (the mount is paired at deploy, below)

The board (MonstersShown, approved by the orchestrator; not an owner ruling) draws two chips on the line that
already holds a count, on the chart card and on the group row, drawn only where the generation wrote the figure.
The owner's standing line for the queue is "Build the entire ready to build queue." and the generator stays
apart from the template: "The monster templates is a major regression, again they should be the tools to create
an individual. The beastman/warband/village tool is separate." Nothing here touches a template.

- **Lib draws them, from `stack.gen`.** `gen.speakers` and `gen.mount` are lib's own schema, so the chips
  are lib's (`gen-chips-logic.mjs`, `gen-chips.mjs`, the `gen-chips.hbs` partial) and no feature registers
  them. A chart card sums its holder's stacks' speakers and lists each mount once; a group row shows its own stack.
- **A mount opens where its creature can be found**: the recorded uuid, else a library creature of the same name
  (`libraryRows`), through `orgOpen`. With neither it is text. A count of nought draws no chip.
- **The tooltip carries the stack's page** (`gen.cite`, the recipe part's), which is the page of the count the
  figure was thrown beside and may not be the page of the speech or mount row itself; `gen` records no other.
- **Any seat that sees the row sees the chips**; no role is read.
- **The picture of a carried gear row.** A group row's carry line (the one that reads "{n} carry {item}") now draws
  the item's picture, which is core's item bag (`icons/svg/item-bag.svg`, by path) wherever the item has none or
  wears the one the importer mints with: every gear item the importer mints today. The minted item's `img` and the Token HUD's aura fallback
  (lib 2026-11-25) are untouched.
- **Not built: pairing a mount at deploy**, for the open question in the ROADMAP row. Options put: (1) the mount
  token is removed with its rider at recall, named by a flag on it; (2) the mount becomes a roster record of the
  stack; (3) it is left on the scene.
- *Example:* a stack rolled with 5 speakers and a mount the library holds draws "Speakers 5" and "Mount: \<creature>"
  beside its count, and the second opens the creature's sheet.

## 2026-11-29 — A generation's mount is paired at deploy and gathered at recall — SUPERSEDED IN PART 2026-12-01 (what counts as fallen at recall)

The orchestrator ruled it (not an owner ruling), answering the open question of the entry above, which put three
options for the mount's token: (1) removed with its rider at recall, named by a flag on it; (2) a roster record of
the stack; (3) left on the scene. New evidence over the entry of the same day: the ruling itself, plus the reads
of `deploy`, `recall` and the attach flag, which showed that a rider's link to the mount's token lands in the
rider's own delta and would be stored by a recall. The owner's line for the queue stands: "Build the entire ready
to build queue." and "The monster templates is a major regression, again they should be the tools to create an
individual. The beastman/warband/village tool is separate." Nothing here touches a template; it is the group
deploy's own behaviour for a stack the generator made.

- **Option 1, with a record of what came back.** The mount token wears `flags["acks-extras"].mountOf`
  (`{group, stack, member}`, the rider's roster record) and no group, stack or member flag, so it is no roster
  body: `deployedBodies`, `deployedTree`, the deletion hook, the combat gangs and the hit-point reads never see
  it and it is counted nowhere. `deploy` returns and announces the riders alone.
- **Found as the chip finds it**: the recorded uuid, else a library creature of the same name, awaiting an
  unindexed shelf. A world actor stands on itself. A library creature is brought in through the stack-base maker
  (`resolveBaseActor`, the way a deployed stack's base is made from its snapshot) once, stamped `mountCopyOf`, and
  a world actor carrying that stamp or the creature as its compendium source is reused first.
- **Where it stands**: the rider's placement shifted right by the rider token's own width in grid spaces of the
  scene's grid; other bodies may overlap. Paired with `attach(rider, mount, "rider")`. Hidden state, elevation and
  level follow the rider.
- **Its hit points**: a mount with no stored delta rolls its hit dice as a stack's bodies do, and the creation
  keeps them over the system's roll; a returning mount takes its stored delta, hit points included.
- **Recall gathers it with its rider**: the mount token is deleted with its rider's and its cleaned delta is
  stored on the rider's record as `mount: {delta, dead}`. A mount at or below zero hit points (the test the roster
  uses for a dead body) stays on the scene, recorded dead, and is not placed again. A rider that fell leaves its
  mount standing, unpaired, and stores nothing (read from "a rider left dead on the scene": a recall deletes the
  fallen rider's token). A rider deleted by hand folds its mount the same way.
- **The attach link does not survive in the stored delta.** A link naming a scene token's actor is dropped when a
  rider's delta is stored (a stored delta is read back at the next deploy, when that token is gone); a link to a
  world actor, a hand-made attachment, stays.
- **No rule figure is a literal and nothing gates the deploy on the mount.** A mount that cannot be found, or a
  seat Foundry does not let make the actor, token or link, gives riders without it and one notice per deploy call,
  naming the mount. No setting.
- *Example:* a stack rolled with a mount the library holds is deployed as 3 bodies: 3 rider tokens and 3 mount
  tokens, each one space to its rider's right. Recall deletes all six and stores each mount's hit points on its
  rider; one mount that came back at 0 is left on the map, and the next deploy places two mounts.

## 2026-11-29 — A printed loadout is a kit; a dropped creature adds its variant to a kit — SUPERSEDED IN PART 2026-11-30 (the bullet "No stat side and no rank": a leader's or guard's kit names a rank), 2026-12-01 (which variant, which words and which items: by position)

The owner's line for the queue: "Build the entire ready to build queue." and "The monster templates is a major
regression, again they should be the tools to create an individual. The beastman/warband/village tool is separate."
The board (MonstersShown, approved by the orchestrator; not an owner ruling) draws both. Nothing here touches a
template's axes or cells: a loadout is a bundle, given by the Kits window as any kit is.

- **A creature dropped on the Variants box of a kit's bundle sheet adds its variant.** Only an Actor drop is taken
  (any other is the sheet's own); the variant is the one the creature's generation stamped
  (`flags["acks-extras"].generated.choices.variant`), a variant already listed adds no second one, and a creature with
  no stamp is refused in one line. A select beside the box lists the family templates' variants the kit does not list,
  for a keyboard. Foundry's ownership of the bundle is the gate. The list stays tick boxes, so unticking is the removal
  (the board's Remove button is that).
- **A loadout the Monstrous Manual prints is read as one sentence, one kit.** The recipe `beastmanLoadouts` reads each
  sentence of the six breed entries' Combat paragraphs (MM pp. 48-53) that holds the clause introducing a loadout;
  the words before it name whose it is and the words after, to the sentence's end, are what it holds. The op is
  generic (`rowsFrom.sentences`, `importer/prose-rows.mjs`), the book id arrives on the row from the recipe's own
  `set`, and the recipe holds the clause as its anchor and no word of the page.
- **Rows are neutral until import.** A row is `row<n>` in print order, its kit id `def.kit.<variant>.row<n>`, its
  name the page's own words and its cite the printed page. A loadout belongs to the variant option its words name,
  a plural tolerated, and is minted by the family import that has that option; a loadout naming none is minted by
  none.
- **Every item and count is the page's, or absent.** The list is split at commas, "and" and semicolons; an article
  and a leading count are read off an entry. A clause that offers a choice ("or") is one entry, whole, and stays text:
  the page does not say which a body carries, and none is picked. A word no library item answers stays text, as a
  troop kit's does, and the bundle lists it as unresolved so a later import links it.
- **No stat side and no rank.** `stat` is null and `suits` lists the variant alone: no rank or troop type is named,
  since the page names none for a loadout. A kit that suits a variant is drawn by Random like a troop kit.
- **The Kits window groups its list by the book a kit was read from**, a kit made by hand last, a heading drawn only
  where more than one group shows.
- *Example:* dropping a creature that was generated as a given variant on a kit that lists none adds that variant;
  dropping it again says it is already listed, and dropping a creature no generation made says it carries no variant.

## 2026-11-30 — A row that states a wearer's level also mints the armour its penalty rides on (T-0729) — SUPERSEDED IN PART 2026-12-16 (a monster reads a loadout, with no effect)

Supersedes in part 2026-11-24 ("A beastman's equipment rows write by figure
key"): the rejected "armour as an inventory item" and the cost line that the
penalty a human or demi-human takes from wearing the armour is not built.

**New evidence.** Kits (2026-11-28) put armour items on bodies, so an armour
item on a monster is no longer unruled. A wearable item's transferred effect now
applies only while the item is worn (`lib/patches/worn-effects.mjs`, lib
2026-11-29), so a penalty can ride on the item and leave with it. The `wearerLevel`
figure was imported (MM p. 55) and had no reader. A kit's suit cannot carry the
mark: a stack's kit sits on the shared base while the row is a per-body share in
the delta, and `copiesOf` re-ids items, so the inherited suit cannot be overridden.

**Ruled.** `gearPayloads` finds the row by its figure, `wearerLevel` as an integer,
never by its label, and mints one unequipped `armor` item in `wearerItems`: the
row's label, page and cookbook id `organisation.gear.<key>.worn`, no armour class
and no armour type of its own, and one transferring effect on the new CSV domain
`nonProficientWearers` naming `human,demi-human`. A blank figure mints nothing.
Generated leaders (`applyGeneratedOrganisation`) and deploy (`carriedGearItems`)
both run through it. `wearerMarkedPieces` reads the domain from the worn effects
and intersects it with `creatureKinds`; `loadout.mjs` adds that mark as one more
disjunct of `nonProficientUse`, outside `enforcementActive()` since the suit and
not the class's training causes it. The existing advisory names the piece, the
"Non-proficient" attack row and the armour class part show it, and the Judge's
control is the item's Effects tab. A wearer of no known race matches neither
token and takes nothing; monsters have no loadout and take nothing.

**Both RR p. 15 terms apply to a wearer above no level.** MM p. 55 states the
wearer as a character of the row's level that is also unproficient, and RR p. 15
gives a character of no level the further penalty and a character above it the
no-level throw. The page states them together, so `weaponThrowRows` adds the
penalty term for a marked wearer as well as the throw term; an unmarked
non-proficient character keeps the one or the other. The figures stay the
imported `nonProficientFigures`; a blank one leaves its term off.

**Rejected.** Marking the kit's suit (above). Marking in the bundle: it links
shared library items. `grantChanges`: it drops scoped rows by design. A variation
document: a second document and an import. Moving the rider: `consumedRows` reads
abilities only.

**What it cost.** A kitted body that is given this item holds two suits, which
equipment reports as multiple armour; a Judge deletes or unequips one. Core
computes armour class for characters only, so nothing is counted twice. The item
states no armour type, so core's default type stands until a Judge sets one.

## 2026-11-30 — The template sheet's Role select offers a Roll

Qualifies "A Role axis always has a default, and a body never rolls its Role
(T-0826)" (2026-11-26): an unpicked Role is still Standard and a generated body
still never rolls it; the Judge may now ask for a roll on the sheet.

**Ruled** (2026-11-30, taken as proposed on the numbered list put to the owner, item 19a: the Role list gains Roll, Standard stays the
default): the family template sheet's Role select (template sheet → Role) lists
*Roll (each role as likely as the next)* beside its default. The Role axis has no
die and no bands, so the roll is an even pick among the roles that stand for the
chosen variant, Standard included. Example: a template whose variant prints
chieftain and shaman rolls Standard, chieftain or shaman a third of the time each.
`axisOffersRoll` (`lib/template-logic.mjs`) names the axes that offer a Roll: a
single-pick axis with a default that is banded, or is the Role axis. The pin is
`ROLL_PIN`, as for a banded axis. `askVariantPins` and the Group generator are
unchanged: only the sheet offers it.

Rejected: a Role die or bands (no printed table exists, and nothing is invented).
Cost: a template with no imported ranks has no Role axis, so it offers nothing.

## 2026-11-30 — Leader and guard gear is read as kits that list a rank no stack has

Supersedes in part "A printed loadout is a kit" (2026-11-29), its bullet "No stat side and no rank". **New
evidence:** that entry cut the leaders' and guards' gear from the windows because a kit naming no rank would dress
the rank and file, and left which rank each is for to the owner. The owner has since ruled: "4b, 5b, 7b, 8b follow
RAW", and 4b is the leader and guard gear as kits. A kit can list a rank, and the rank can be one no stack is, so the
gear is read without ever dressing a stack.

**Ruled.** Five recipes beside the Man loadouts (`loadoutsLeader219`, `loadoutsLeader221`, `loadoutsGuard221`,
`loadoutsLeader225`, `loadoutsLeader231`) read the sentence that introduces each rank's gear (MM pp. 219, 221, 225, 231),
their window the sentence alone and their anchor tolerating the one place the page misspells the clause (`mm-p221-spelling`). Each row
carries the `member` it is for (a Man variant's cookbook id) and its `rank`, `leader` or `guard` (`KIT_RANKS`), set by
the recipe. `loadoutSpecs` binds a row with a member to the option with that id and to no other, whatever its words
say; a family without that option mints none. The kit lists that rank in `suits.roles` and is named by its variant
and the page's words (`ACKS-IMPORTER.kits.name`). The Role axis never gains the two ranks, so `factsOf` cannot answer
them and no stack matches: a Random draw never gives the kit to a stack (the officer's does, below), and the Kits window's suit ticks name them
"Leader (kits only)" and "Guard (kits only)". Where the label sets a clause apart with "while", the loadout is named by
the words after it, and the unit the words before it hand their gear to ("as their \<unit>") is `suits.notUnits`;
`suitReading` misses `units` when the stack's `unit` fact is that kind, a plural tolerated, and a blank unit never
misses. The officer's kits supply `unit` ("A group's officer wears a kit of its own", below). Example: the p. 219 sentence also says the leaders of
one kind of unit take that unit's gear, so its kit lists `leader` and names that kind in `notUnits`.

The guards' gear is printed as two shares, each a kit of its own. **The orchestrator ruled (2026-11-30) that guards
are given by hand**: no kit is read to suit every stack of the variant, so none dresses its rank and file. P. 226
prints no sentence naming gear for its leaders (they are dressed as their units are), so it mints none.

**Cost.** A member a later book reprints (`meta.revisedBy`, read by `deferTarget`) is bound to the option that
carries the reprint's id; `loadoutSpecs` takes the resolver as `replacedBy` and binds a row's member through it as well.
No shipped cookbook gives a Man member such a reprint, so the case is built and unexercised.

## 2026-11-30 — A group's officer wears a kit of its own, things only

The owner: "4b, 5b, 7b, 8b follow RAW". The leader's gear a page prints is the gear of the officer, and an officer is
one actor, never a stack, so the Kits window gains a scope for it. Example: the p. 231 kit lists `leader`, so a tribal
group's officer draws it and the group's stacks, drawn as a whole, do not.

**Ruled.** The Kits window's fourth scope, "The officer", is drawn only where `system.unit.officerUuid` resolves to an
actor the seat owns. The kit's items are made on the officer's actor, stamped as any kit's are, and recorded on it at
`flags.acks-extras.kitOfficer` (`{ref, name, by, off, cite, itemIds}`); a take-off deletes those ids. No stat side is
written: the step says "{name}: things only, no figures change". A kit given to an officer that wears one takes the
first off. The officer is dressed by its own facts (`officerFactsOf`): the variant it was generated as, else the one
variant all the group's stacks share; its generated rank, when it has one, and `leader`, which `suitReading` meets as
any of `facts.roles`; and the kind of its chart row as `unit`, blank for a group on no chart. A draw takes the kits
that suit and name a rank, else those that suit and name none (`officerCandidates`), each as likely as the next. A
guard's kit lists a rank no officer holds, so it is given by hand at stack scope with "Only those that suit" off.
Example: where a leaders' kit names a kind of unit in `notUnits`, the officer of a group whose chart row is of that
kind finds the kit missing and draws the unit's own gear, and the officer of any other kind draws the leaders' kit.

Rejected: the officer's rank on the Role axis (`factsOf` would then answer it for stacks, and the guard's and leader's
kits would dress rank and file). **Cost.** An officer's kit is not shown on the group sheet's rows; the window and the
actor's own items are where it is seen.

## 2026-12-01 — The owner's words on the beastman organisation, carried from its plan

The plan built on them left `main` in 2bea13d25, and they were in no DECISIONS file. The owner, 2026-11-24 and 25:

- "Faction card is affiliation, group card is who's where." "Both are nestable". "And containers that share
  references". "A faction can be at multiple places, a place can contain multiple factions." Example: one village's
  group card sits at one place while its faction card spans two.
- "(Faction > Army > not yet mentioned extension) Village > Warband > Gang > Individual". The three in brackets sit
  above a village and were not that plan's to build.
- "The Roll at Random and Design by selection are tools for the tab. The tabs are different ways to view the data (org
  chart, locations, etc". "I'd rather have tabs with horizontal spread and rows than columns of vertical spread." The
  chart has "collapse and expand options including all at once".
- "PS this should overlap with followers. Follow project rules to merge the code instead of parallel."
- A unit's leader is an actor of its own: "no, RHIP".
- "There's only one head available per breed so will need to use borders/icons for role/upgrades".

Built on session readings the owner has not confirmed: a gang under a faction's chart shows the Faction line with Leave;
the pen on a service card is Open; a lord's cards wear no role frame; and the root's "henchmen" count is every lone
direct follower, mercenaries and specialists included.

## 2026-12-01 — A loadout's variant, name and items are read by position (T-1064) — SUPERSEDED IN PART 2026-12-04 (its hash compare: importer, "A hash may hide a locating word")

**Ruled.** The owner: "don't build/repair anything new without the migration"; "A. What was touched (my pick): the book
or entries being changed move to the new path, and the row shrinks." The rest is the session's pick. Example: the p. 230
row that names no variant mints a raider kit, because `transforms/mm-loadouts.mjs` states its member.

- Supersedes in part "A printed loadout is a kit" (2026-11-29): its "belongs to the variant option its words name" and
  its splitting of the list. **New evidence:** the audit of 2026-11-30 found rows the words bind to no variant, and
  clauses that are no item listed as items.
- A row states its member, a hash of the stored sentence, the words that name it and the words of each item. Another
  printing mints nothing. A choice, and a token the library holds no item for, stay the page's words, as before.
- The words that name a kit are still the page's; a share of a variant is named by the variant and the share.
- The marines of p. 228 carry their sentence's items and those of the sentence it adds to.
- `beastmanLoadouts` still reads sentences; its row (M198) stays.

## 2026-12-01 — A deployed body marked Dead is fallen at recall, with hit points left or not (T-1116)

**Ruled (T-1116, call 2, option A), on the owner's words: "Features should be maintained at the lowest level feasible.
So foundry features > core acks system > acks extras".** Supersedes in part the 2026-11-29 entry "A generation's mount is paired at
deploy and gathered at recall", whose recall line reads a mount at or below zero hit points as "the test the roster
uses for a dead body". A body that came off the field is **fallen when its hit points are at or below zero or the
defeated status is on it** (`bodyDown`, `lib/hp-logic.mjs`). It holds for a stack's bodies (the casualty count a
recall announces and takes off the stack), for a rider's mount (stays on the scene, recorded dead, never placed
again), for an individual recalled from a deploy, and for the occupants window's down count.

**New evidence.** The 2026-11-29 entry named hit points alone and never weighed a body the Judge marked Dead on the
token HUD with hit points left. Core's `Combatant#isDefeated` (`defeated || actor.statuses.has(DEFEATED)`) counts that
body defeated, and Search the fallen (`docs/treasure/DECISIONS.md`) already looted it, so a recall that brought it
back living disagreed with both. Six readers of "is this body down" each answered a little differently; they are one
function now (`docs/lib/DECISIONS.md`, same date).

**Counter (medium):** the 2026-11-29 entry was ruled on its own day and stated the test in passing; a Judge who marks a
body Dead by mistake and recalls before correcting it now loses that body to the casualty count. **Rejected:** hit
points alone, as before (a second answer to a question core and Search the fallen already settle).

- *Example:* a stack's body with hit points left and the Dead status on it comes off the board at recall; the stack
  shrinks by one and the recall announces it, where before it went back into the stack living.

## 2026-12-01 — A monster saves as its stated class at its stated level, an unstated one by its Hit Dice on the fighter line (T-1157) — SUPERSEDED IN PART 2026-12-16 (the read: a class's targets come from its class Item, `chassisBands`, not a published `publishedBands` table; `docs/lib/DECISIONS.md`, "R11 classes")

**Ruled.** The owner: "follow raw, not every monster is fighter (but non-specified is by HD, per RAW)". A stat block that
prints a save class saves as that class at its printed level; one that prints none saves on the fighter line at the level
its Hit Dice give. *Example:* a block printing a crusader save at level 5 writes the crusader's level-5 targets, and a
block printing none with 3 Hit Dice writes the fighter's level-3 row.

The importer's writers (`importing/monster.mjs` `bindMonster`, `monsterProseChannels`, `templateOption` and `bindNpc`, the
first three through `transforms/stat-block-saves.mjs`; `leader-roles.mjs` `leaderSaves`; `importing/actor-import.mjs`) read
the targets from `save-progressions.mjs` `monsterSaveRow({class, level})`: the fighter from the imported `fighterSaves` table
(`docs/importer/DECISIONS.md`, same date), any other class from the progression its class item publishes
(`publishedBands`). An abbreviation is read in any letter case (`saveClassOfAbbr`; `NH` is the fighter at level 0), and one
no class owns writes no class and no targets where it used to become the fighter. A leader keeps its member's class and
moves its level by the Hit Dice difference. A normal person is the fighter at level 0.

Where nothing is imported for the class and level the row is null and no target is written (the rule of 2026-12-01, "Where
a figure has more than one source": null, never a stand-in); an adventure NPC lists the save figures unread
(`derived.unread`). The sheet half is a later slice of the same ticket.

**Supersedes in part** the 2026-11-30 importer entry on AX3's unclassed people (its saves line: the system's grid
`CONFIG.ACKS.monster_saves`, which `savesForLevel` read and nothing else in core reads, is no longer consulted).
**New evidence:** the owner's ruling above, and that core's grid is fighter-only and capped, so a crusader or mage line
could never come out of it.

**Counter (medium):** an import with only the fighter line supplies no non-fighter targets, so a creature printing another
class's save is blank until that class is imported; the alternative, the fighter row under another class's name, wrote a
figure the page does not print. **Rejected:** keeping the system grid for the fighter (a second source for one line).

## 2026-12-03 — The five save targets follow Saves As; a typed figure stands over the row (T-1157)

**Ruled.** The owner: "priority is hand-set, then import, then system, then foundry, then safe-null". The Classification tab's
five targets stay editable. While Saves As resolves to an imported row (`monsterSaveRow`), a target that is core's untouched row
(all five equal to the schema's initials, which read blank) or equals the row the stored Saves As gave takes the submitted
Saves As' row on the next submit; a figure typed over it, or any stored figure that matches neither, is hand-set, stands, and
shows the overridden mark with a reset to the row (`save-progressions.mjs` `saveTargetWrites`). *Example:* a crusader stated at
level 5 whose Judge changes Saves As to level 6 has its five targets move to the level-6 row; one the Judge had typed stays.
An empty input submits nothing. **Rejected:** locking the inputs while a row resolves (no way to state a creature that saves
off the page), and writing the row on render (a render never writes). **Cost:** a creature whose real targets equal core's
initial row reads blank; a creature imported before this keeps its stored fighter targets, which read as hand-set against its
Saves As row until reset. Completes the sheet half named above.

## 2026-12-16 — A monster's Inventory tab is the character's Equipment tab, and it reads a loadout (T-1371)

**Ruled (owner), 2026-12-15.** "The intent was to bring the inventory from full characters over to monsters if they have an inventory, not to create a new tab type". With the 2026-11-28 ruling ("Humanoids, including beastmen, should have an (optional, not used for basic entries, used for advanced beastmen rules) equipment inventory"), the Inventory tab is `equipment/gear-tab.mjs` over the monster's actor: the same builder, rows, controls and drops (worn places, containers, stacks, Draw and Sheathe, weapon sets, the attack card), no list of its own. Every monster that had the tab keeps it, and an empty one shows its load note, the Add buttons and a hint: the Add buttons are the Judge's entry point for a first item ("every value has a control, everything has a manual override or entry point, and nothing is buried in a hidden table"). Nothing is gated by creature type.

**What is listed.** A creature's goods: its goods items less its body (`isNaturalWeapon`: a natural mark, or an unmarked weapon with no cost on the monster chassis) and less its spoils. *Example:* an orc with a sword, a shield, a sack and its imported claws lists the first three; the claws stay on Attacks. A weapon the Add button makes on a creature is marked a wielded weapon (`naturalWeapon: WIELDED_WEAPON`), so a cost-less new weapon never reads as a claw; a weapon dropped on the tab is marked the same way, and a drop on the Attacks tab is not; the Attacks tab's own "+" makes none of that.

**The loadout is read, never enforced.** Supersedes in part 2026-11-24 and 2026-11-30, whose "a monster has no loadout" now means no effect and no enforcement: `getLoadout` answers for a creature with its body weapons left out of the hands, so Draw, Sheathe, the hands badge and weapon sets read the goods only; `managesLoadout` still keeps the loadout effect and the equip limits to characters. *Example:* the same orc drawing its sword shows Main hand, 1 of 2, with its claws drawn or not, and its armour class is untouched. **Left off a monster:** the Unarmed row (its strike is its own natural weapon), the Mount section (a monster is ridden, and its rider shows in the load note), the favourite star, the grip control (`heldGrip` answers the base die for every non-character; widening it changes what monsters roll, so it is on the ROADMAP). **Kept elsewhere and the purse are the character's, unchanged:** a deposit stamps the owner's uuid, which dies with an unlinked token, so storage refuses a token's own copy a deposit; it can still take from a pile, and the purse offers it no place.

**The load note** is the creature's own: its load against its own normal load and maximum, with a tick at normal load. The multiple and the speed share are the imported load rule's (`creatureLoad`); with none imported no maximum and no speed figure is drawn, and the note's tooltip names the page. A rider of unknown weight leaves the load blank, never 0.

**Rejected:** putting the shared code in `lib` (it imports no feature); adding `.item` to gear rows to suit the system's handlers (the system styles `.item`); gating the tab by type. **Cost:** the sheet's `itemEdit`, `itemDelete` and `itemShow` are replaced by handlers that read `[data-item-id]`, which still serve the Attacks, Abilities and Spoils rows.

## 2026-12-17 — The monsters document is loaded at the entries and stored for the sheets that read it at rest (rule tables R11) — SUPERSEDED IN PART 2026-12-17

**Ruled (owner), 2026-12-17.** "a calculator that demands on load is not sequencing correctly". *Example:* the load rule is stored as the `monsterAtRest` world figure, so no seat loads the document at `ready` for an encumbrance bar.

**Entries.** The monster sheet and the character sheet's frame load the document as an explanation; the group generator window, its Generate press, `rollOrganisation`, the carry press, the template generation and the strength attack row load it as commands (`monsters/rule-sets.mjs`: `sheet`, `generate`). The monster import loads it in `warmCasterReads`. A hired unit's reminder loads the henchmen `unit` set.

**Figures.** The card's stored wage per stack is `{each, base, extra, cite, eliteCite}` at version 3, so the group sheet's wage row reads no table; a stack with no `base` is no troop line. Supersedes in part the stored shape of lib 2026-12-15 "R6 completed" (a number per stack), whose row was a reader at rest it did not cover. The load rule, default score and load page are `monsterAtRest`; the readers in `lib/load-rule.mjs` answer from the tables when in hand and from the figure otherwise. The figure's starting version is 1.

**Breed grids.** `beastmanVillage`, `beastmanLeaders`, `beastmanSpecialTroops` and `beastmanTraits` are `jsonMap` catalog rows: a result per printed row, its breed cells in the value.

**Cost.** Not flipped: readers at rest with no load remain (the carry row, the template carry ticks, the bundle sheet's kit suits, the gear items' figure references, the weapon row's natural type).

## 2026-12-17 — The readers of the monsters document that no entry loaded now load it (rule tables R11)

**Ruled (owner), 2026-12-17.** "The objects in the game world should be stable at rest. They call the tables as needed for updates." *Example:* the group sheet loads the organisation table as it opens, so a stack's carry row is drawn from a loaded table and the sheet stores nothing of it.

Not flipped ("Why do I need these steps if it works as is?"); these are the readers the entry above listed as remaining, and they now read a loaded document. This list is wider than that entry's **Cost** line, which no longer holds.

- **The group sheet** awaits the `group-kits` service's `ready` before it draws, which loads the `generate` set where a stack carries a row (`readyForCarryRows`); the carry row reads the table that load holds.
- **The template sheet** awaits the generation's reads (`readyForSheet`, the reads `addGenerateReady` registers, with no choices made) before it draws, which loads the `generate` set for the optional-equipment ticks.
- **The carry resolver**, which lib's Deploy asks, is an entry of the `generate` set and answers no item where the set did not load.
- **The bundle sheet's kit suits** await the `generate` set before the group is built, for the troop rows.
- **The chart's troop options** (`troopOf`) await the `generate` set; `prototypeFor` and `makeLeader` go through a template generation, whose reads already load it.
- **The monster sheet's Reset save** and the **natural-attack roll** (`rollNatural`) are entries of the `generate` set; the Rolls tab's damage-type line reads under the character sheet's frame.
- **An item's use** (`runUse`) loads the tables its figure references name (`refTablesOf`) before the runner resolves them.
- **The group generator's `describe`** has no other caller than the window, which loads the set as it opens; the chart reaches it through no service.
- **`kitRowControls`, `groupKitsService`, `kits-app`, `organisation-preview`, `recipe-editor`** read no table of the monsters document.

**The wage row of a generated stack that carries a service type** shows the beastman troop line's wage again, as it showed before the figure was stored: the card's figure is `{each, troop?}`, `each` the bill (the service type's figure first) and `troop` `{each, base, extra, cite, eliteCite}` the line, so the bill is unchanged. Supersedes the shape this file's entry above gives for the figure.

**Left (reads at rest with no load, answered by no stored figure):** the item strip, the presenter and the effect rows read a figure reference live while an item sheet or a chat card draws; the combat reach and fuse hooks read the same references on a turn; `naturalStrikeData`, an API export, reads the natural-weapon table where a macro calls it; the battle map's footprint and its assistant read the size table (`sizeSquares`, `sizeCite`); the template sheet's and a generation's band reads (`registryBands`) start a table's load and answer blank until it lands. All wait on the one mechanism that loads a draw's tables and greys it while they do.

## 2026-12-23 — Every value a stat block prints has a field, and a template option fills it

**Asked (owner), 2026-12-23.** "that every value is going to the correct home. The templates and the beastmen in particular are in need of some walkthrough and correction". The choices below are the session's.

- **A template option writes the sheet's fields.** Only a column with no field on a creature stays a note on the option (`NOTE_COLUMNS`), under a readable label.
- **Wings are an axis of their own**, since a form's land speed changes with them; a form with no winged speed on the page adds no axis.
- **Speech is an axis of its own**, silent unless picked: only a creature that speaks casts, and it has its own XP. The chance stays a note, since it differs by row and an axis rolls one die.
- **A range keeps both ends.** The first is the value play uses, the second is stored beside it (`countMax`, `levelMax`, `individualMax`, `unitMax`).
- **A half hoard is dealt whole**, and a further type with a condition is left for the Judge to add.
- **Two forms, two sheets.** Asked how a monster printed with two forms should be stored, the owner picked "One linked sheet per form" (2026-12-24). The entry states which characters of the shared stat block are its form's, and each sheet lists the other on its Variants. What belongs to the beast alone (its size, load, senses, proficiencies) is left off the human sheet, and a family template offers the beast form only. The second sheet is patched from the first form's finished build by a transform that names its entries (`transforms/second-forms.mjs`), so no reader of the page's prose runs for it.
- **An attack is read by position**, never by its words: the entry states where each name, throw and damage stands, and one that prints no damage is still an attack. The miles of each mode of travel are read the same way.
- **What a group's page prints for every member is on each member.** The group's row states where the words stand and which members they are for; a lycanthrope's are its beast form's alone.

## 2026-12-24 — A body's mundane parts stand on the Spoils tab, worked out by one press

**Built** (MM pp. 366-373), for the owner's words of 2026-12-24: "getting as much of the project done as possible". A press works out the pelt, meat, horns, feathers and prized weapons and puts them on the sheet as spoil items; the scene's harvest takes them off a body as it takes a special component.

**Chosen in the building, not by the owner.**

- A press adds only the kinds the sheet lacks. The board has a tick that replaces them.
- A creature is matched to the page's rows by its name; the board changes the row. Where fur and hide are both listed, the dearer is taken.
- Animals, monstrosities and vermin are skinned and butchered; anything else by a tick.
- A natural weapon is prized where it carries an attack of its own. The board has a tick for each.
- A creature that should have special components and lists none gets blank ones, their worth shared alike, for the Judge to name.
- A body barred from special components (MM 372) opens with them ruined, and the Judge may untick it.
- Making a pelt into a good posts its labor cost; the project that pays it is the Judge's to start.

## 2026-12-24 — Attributes, Hit Dice gained and age rebuild a creature's figures from its entry

**Built** (MM pp. 349-353). One press works every figure out from the creature as its entry prints it, so an age can be taken back and a press repeated.

**Chosen in the building, not by the owner.**

- The first press takes the sheet as the grown creature its entry prints. The board can start again from the sheet as it stands.
- A figure changed by hand since the last press is left alone and named on the card.
- A creature with a Strength, Dexterity or Constitution entered is aged by its attributes, any other by the age table. The board switches.
- The damage a Hit Die adds goes on the hardest-hitting attack; each attack stays editable.
- A click gains a Hit Die only once the experience is earned. The board gains one without it.
- Proficiencies and tricks are counted on the card and picked by hand.

## 2026-12-24 — A creature's lessons are a record on its Ecology tab

**Built** (MM pp. 354-357). **Chosen in the building, not by the owner.**

- A click names what bars a lesson and stops; the board goes on whatever stands in the way.
- What a creature is to its trainer, and the race lists' affinity, are guessed from its type and name. Both are fields.
- The page prints two figures for approaching a tame creature; the later section's is read.
