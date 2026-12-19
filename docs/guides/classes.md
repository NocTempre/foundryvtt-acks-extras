# Classes — using them at the table

A class is a document: imported from your own book, or laid out in the class
builder from build values you choose.

## Getting class documents

Import them from your own book: connect the Revised Rulebook — and By This
Axe, if you own it — in the importer, then run **Import everything** on the
Import tab of **Settings tab → Game Settings → ACKS II — Extras → Manage
imports** (or the **Import Everything (GM)** macro in **Compendium Packs →
ACKS II — Extras → Macros → ACKS Extras Macros → Import from your books**;
`acksExtras.importer.importClasses()` imports the classes alone). Every class
arrives as a **Class** item — progressions, saves, awards, starting templates —
read from your PDF. Or build homebrew from scratch: **Items sidebar → Create
Item → Class** opens the same constructor.

![](../releases/v3.3.0/classes-constructor.png)

*The constructor's Casting editor: traditions, slot grid, pool schedule and
caster-level ladder.*

The constructor is built to be read at a glance: each reference row leads with
the name of the document it points at — click it to open that document — and
a reference nothing answers is marked so a broken row looks broken. Every list
is a drop zone: drag an ability from the Items sidebar or a compendium onto the
awards, a template, the inventory or a race's rungs and traits, and drag a
weapon, armour, an item or a spell onto a starting template to add it to the
list it belongs in. A drop a list does not take tells you what it does take.
The Overview tab states the class's combat training — weapons, the heaviest
armour and the fighting styles — which is what a character made from the class
is trained in.

![](../releases/v2026.11.14/classes-sheet.png)

*The Overview tab: the class's combat training beside its chassis.*

![](../releases/v8.7.0/classes-templates.png)

*A starting template: abilities, gear and spells by name, a reference nothing
answers marked, the whole row a drop zone.*

A row whose spells were still printed names when its package was built (the
spells were not in the world yet) relinks them on the next *Build packages*
on the Templates tab (a class import or repair runs the same pass): each
spell a document answers joins the package and leaves the printed row. A
package you edited by hand is left as it is and counted as skipped in the
report.

![](../releases/v9.1.0/classes-templates.png)

*The same template once packaged: the package names what it hands over, the
relinked spells among them.*

The same constructor records what a class speaks and how many more tongues it
may choose.

![](../releases/v4.1.0/classes-languages-editor.png)

*What a class speaks and how many more it may choose, beside its award ladder.*

## Two versions of an ACKS I class

An ACKS I class can exist twice: the official conversion imported from the ACKS I
book, named "(ACKS I)", and Arbrethil's community variant, named "(Arbrethil)"
([Online sources](importer.md#online-sources-arbrethils-class-variants) has how the
variants arrive). The world setting **Settings tab → Game Settings → ACKS II —
Extras → ACKS I classes** picks the one a name binds to: **Community variant** (the
default) or **Official conversion**. It decides a name read from an imported
character sheet or an adventure; a character already holding a class keeps it. The
class picker and the Scores Generator offer the chosen version only, unless the
picker's **Show all classes** box or the generator's Judge override lists both.

The divine variants carry their own printed spell list: a spell of another tradition on
it is offered, stored and cast as Divine at the level the list gives it, on the
character sheet's **Magic** tab. A listed name no library holds gets a spell of its own,
filed in the Spells shelf's **Annals of the North** folder, whose description links the
spell it follows.

![](../releases/v2026.11.30.1/classes-divine-magic.png)

Each version's sheet names the other under its header, labelled *ACKS I version* or
*ACKS II version*, and a community class shows a **Credit** link to its post there.

![](../releases/v2026.11.30.1/classes-versions.png)

## On the character sheet

The character sheet's **Class** tab carries the class controls: the **Choose
class** chip (a graduation cap), the **Reopen scores** chip (dice), the
**Legacy** chip, and a gold **Level up** band when the character's experience
qualifies. The system's own character sheet carries the same controls as
small icons beside its class field. Character generation itself happens on the
system's Scores Generator, below.

- **Graduation cap** (*Choose class*) — bind the character to a class document and apply its
  printed numbers for the current level (saves, attack throw, title,
  XP-to-next, hit dice, cleaves, spell slots). The confirm lists every change
  old → new and flags anything you hand-edited since the last apply.

  It also hands over **the abilities that level owes** — Adventuring, every
  power and proficiency the class awards at or below the level you set, and a
  picker for each choice the ladder leaves open. A character bound at 5th
  arrives with all five levels' awards, not with the fifth level's alone. What
  they already carry is not given twice, and what lands is posted to chat.
  Dropping a class document onto the sheet does the same thing. A class name
  typed into the Class field binds nothing and grants no training: the Class
  tab (character sheet → Class tab) keeps showing "no class document bound"
  until the cap is used to apply the class.

  Applying the same class at the same level again hands over any ability the
  level owes that the character does not yet carry: the fields show nothing to
  change, and the abilities are still listed. A class power worth several ranks
  of a proficiency grants as many copies as the class page prints (read at
  import; a page that gives none leaves one), and applying again adds only the
  copies the character lacks.

  ![](../releases/v3.0.0/classes-apply-diff.png)

  *Every change old → new before it lands, with hand edits flagged.*
- **Scores Generator** (a new character) — a new character's sheet offers the
  system's Scores Generator, which this module extends into the whole of
  character generation: the attributes, rolled under the campaign's attribute
  rule (a Judge sets it under **Settings tab → Game Settings → ACKS II —
  Extras → Attribute generation**), the class, and the *Template die*, with
  what is left to choose beside them. The template picker lists what the
  rolled die reaches and stays closed until the die is rolled; a class whose
  entry prints no packages leaves it closed for good — the note under the menu
  says which of the two you are looking at. *Judge override* offers every class
  and template whatever the dice say; it lifts the die, never the empty class.
  *Build without a package* takes no template, and *Add, do not replace* keeps
  what the character already holds. Applying, when the window closes, grants
  the proficiencies (ranks and selections included), the equipment — each
  piece the library's item, with the page's wording as a variation in it — the
  coin, and your
  Intellect bonus proficiency picks. **Reopen scores** (the dice icon, on a
  character who is no longer new) offers the generator again; it replaces
  what the last run granted, and asks first.

  Each template can be a **package**: a bundle item holding the template's
  actual abilities and gear as world documents, linked from the template roll table
  on the class (the importer builds these; the class sheet's Templates tab
  has a *Build packages* button for hand-made classes). If the import got a
  piece wrong — a staff that landed as un-wieldable plain inventory instead
  of a weapon — open the package, fix that one item, and every character
  generated from the template afterwards gets the corrected version. Your
  repairs survive re-imports.

  ![](../releases/v4.14.0/classes.png)

  *A class's Templates tab with its packages built: each band is a bundle of
  real, repairable documents.*
- **Rising arrow** (the gold **Level up** button on the Class tab; when XP
  qualifies) — the level-up window: the hit points rolled from the class's
  imported Hit Dice, the new level's powers granted, class/general proficiency
  picks offered, slots bumped. It posts a summary to chat.

  ![](../releases/v3.0.0/classes-levelup.png)

  *The level-up wizard: the HP reroll it will apply, the powers granted, the
  picks offered.*

![](../releases/v2026.11.14/classes-chargen.png)

*Rolling a character: the attribute rule and the scores, the class above the
template die still to throw, and what is left to choose.*

The graduation cap opens the same three-column page for a character who is
already played: the level being set and the ladder picks that come with it, the
class and its optional starting package, and each choice that level owes.

![Class picker](../releases/v4.11.0/classes-picker.png)

*Binding a class to a played character. The starting package is opt-in and
defaults to none — it is ADDED to what the character already holds rather than
replacing it, because binding a class to someone who has been adventuring is the
opposite act to generating them.*

**A proficiency you already have is an answer.** Each choice lists what the
character already holds first, and picking it closes the choice and grants
nothing, so nothing unwanted is taken and then deleted. Beside the options sit *already covered*, for the proficiency the
choice never listed, and *leave open*, the one answer that closes nothing. A
choice answered anywhere — here, at level-up, or during character generation —
is remembered, so re-applying a class does not walk a 5th-level character
through every decision they have ever made.

**A choice left open waits in the picker, not at the next level-up.** Level-up
asks for the level being gained and nothing else, so a proficiency left open at
5th is not a question 6th will ask. It waits here instead — the picker offers
every unanswered choice up to the character's level, however long ago it was
earned. That is how to build a high-level character and leave the proficiencies
to the player: level them up leaving each choice open, then let them open the
picker on their own sheet — the button is theirs whenever they own the
character — and answer their own. Re-applying rewrites the injected **Class
modifiers** effects, so hand-edits to that block do not survive it.

**One award climbs one level.** Experience added to a character bound to a class
— typed into either sheet, dealt from the party sheet or the formation — stops
one point short of the level after next, and a notice says how much was not
recorded (RR ch. 6, experience from adventuring). Setting the level at the same
time (the picker) sets the experience with it, and a successor started from the
player's legacy fund keeps all of theirs, climbing one press at a time.

**Experience is tracked for player characters and henchmen.** The limit above,
the "ready to level" notice, the level-up arrow and a share of dealt experience
belong to a character a player owns, or to a henchman. A character no player
owns and nobody hired is an NPC: their level is whatever you set, and their
experience follows it. A character you build for a player counts as an NPC
until you give the player ownership.

**Lowering a level undoes what the climbs above it settled.** Type a lower level
and the choices those levels asked are asked again at the next level-up — what
the character still holds is listed first, and answering with it grants nothing
— and hit points return to the maximum the character had at that level, when the
level-up wizard recorded one. Abilities those levels granted stay on the sheet:
delete them by hand if the lost level should take them.

**A typed level brings its class row with it.** Change the level on either
sheet, up or down, and the saves, attack throw, title, experience to next
level, hit dice, cleaves, damage bonus and spell slots change to that level's
row in the same save. The experience moves with it: up to the new level's
threshold, or down to one short of the next level's, unless it already sits
between the two. The same happens when an import or the class picker sets the
level, but a figure the import reads from the sheet wins. A typed raise rolls
no hit points and grants nothing new: use the level-up arrow to climb, or the
class picker to set a level together with everything it owes.

**Leaving 0th level** (RR ch. 6; JJ ch. 9). A character whose level is 0 (a
level-0 hire, say) shows the experience 1st level needs once the experience
tables are imported, and the Class tab says when it is reached. The character's
owner chooses the class, as a Judge can for any character: the arrow (Class tab
→ Choose class) opens the class picker at 1st. Applying keeps the better hit points, grants Adventuring and the class's
1st-level awards, and leaves the experience alone. A dialog then asks what
becomes of each proficiency the character held:

- *Kept*.
- *Replaced by a class power*. A proficiency the new class grants as a power is
  offered this first, and stays on the sheet as that power. One you mark
  replaced yourself, covered by a different power, is removed.
- *Lost*. A class proficiency the new class does not list is offered this first.
- *Erodes*. The dialog counts the general proficiencies held against the 1st-level
  limit. Mark the ones past it: each shows an **Eroding** tag on both sheets
  until you remove it as time passes.

Closing the dialog changes nothing. A chat card lists what was replaced, lost
and marked.

On the system's character sheet, casters get a per-tradition slot strip under
the class field — click a pip to spend, click a spent pip to refund, the bed
icon to rest. The bed restores every spent slot, point and spell count, once a
day, and its tooltip says by what and when it last did: a second press the same
day is refused to a Player and goes through, with a warning, for a Judge. A
journey day closed with a restful night restores the members' castings the same
way ([formation guide](formation.md)). A class with two traditions shows its arcane and divine pools
side by side. On this module's character sheet the pips sit on the Magic tab
instead (Actors sidebar tab → the character's sheet → Magic tab), beside each
list's Slots figure at each level, and the strip keeps the bed icon.

![](../releases/v2026.11.29/classes-casting-strip.png)

*A caster's Magic tab: the casting head with its rest control, and under each
level of the Arcane list its slot pips, one spent, above the spells known.*

### Class modifiers — what the class trained them in

Applying a class copies its combat training onto the character. That copy lives
on the **Effects** tab as a **Class modifiers** section: the fighting styles,
weapon classes and armour rungs the class grants, each one a switch. Click a
slot to grant it, click a lit one to withdraw it.

![The Class modifiers section on the Effects tab](../releases/v4.25.0/classes-modifiers.png)

*A Fighter with the dual-weapon style and crossbows withdrawn — the two outlined
slots. The hand-made effect below keeps its own controls.*

Two things are worth knowing about it:

- **It shows what the CLASS grants, not the character's total.** Training also
  arrives from proficiencies, items and flags, and a slot lit by one of those
  could not honestly be switched off here. The Training row on the system
  character sheet's Inventory tab is the effective total; this is the class's
  share of it.
- **Armour is a ladder.** A click sets the heaviest armour allowed and lights
  every rung below it; clicking the top rung clears the grant entirely.
- **A class trained by size or by missile lights the slots that covers.** A
  grant of every missile weapon and every melee weapon up to medium size lights
  all but Unarmed. Withdrawing one slot rewrites the grant as a list of weapon
  classes, so the size limit is lost — every sword, not only the medium ones.
  Re-applying the class brings the printed clause back.

Re-applying the class restores its full grant, which is how you undo a set of
edits. The effect itself cannot be deleted — see below.

### Effects the module maintains

The Class modifiers training and the Equipment Loadout are machinery, not notes:
deleting either quietly breaks the character, so both refuse deletion and show a
lock where the trash would be. They can still be edited, emptied and disabled —
emptying the training is how you leave a character deliberately untrained, and
it stays that way until the class is applied again. The loadout is rebuilt from
what is equipped, so emptying that one lasts only until the next change.
Deleting the character removes both with it.

## Legacy — the reserve fund, funerals and a will

The **Legacy** chip on the character sheet's Class tab opens the player's legacy (RR ch. 6,
Experience). The fund belongs to the player, so every character that player
owns shows the same ledger; the chip shows the fund once it holds anything.

- **Recording the reserve (the player).** On a character you own, enter the gold
  it spent and press **Into the reserve**: the ledger records the experience it
  is worth at the imported rate. Leave "pay from the purse" on to take the coin
  from the character at the same time. You can strike a mistaken row. A Judge
  can do all of this on any character.
- **A heroic funeral (the Judge).** Whether a death earns one is the Judge's
  call, so only a Judge's window has **Heroic funeral**.
- **Starting a character (the player).** On the new character's window, pick the
  character they follow and press **Start**: their experience rises to the
  figure shown, and any funeral used is marked claimed. The level-up button
  then climbs them.
- **A will.** The character's owner names an heir and an estate; the Judge
  settles it when the time comes, and the heir's vault receives the estate less
  the bank's charge. An heir with no vault is given one
  ([Places and storage](location.md#give-a-character-a-vault)). Only a Judge's
  window has **Settle estate**.
- **Naming the player.** A character nobody owns (a Judge's back-up character)
  needs a player assigned at the top of the window before anything records. An
  owner can name one of the character's own owners there, and a Judge any player.

Import the rules tables once so the rates are read from your book; until then
nothing records.

## Advanced mode — the class builder

The constructor's **Builder** tab is the Judges Journal's custom-class
workflow as a tool for balanced homebrew — it never replaces the simple
constructor, and it never blocks: the printed tables stay hand-editable in
both modes, and the accounting line reports (points spent, power picks
left, the 2nd-level XP cost) rather than enforces.

1. Open the **Items** sidebar tab. Press **Create Item**.
2. Type `Reed Warden` under **Name**. Pick **Class** under **Type**.
3. Press **Create Item**. Open the **Builder** tab.
4. Tick **Advanced mode (Judges Journal class builder)**. You see **Build points spent**.
5. Type `1` under **Hit Die value**. Type `2` under **Fighting value**.

The build values are — Hit Die,
Fighting, Thievery and its chosen skills, one row per **magic
value** (arcane and divine arrive with the Judges Journal import;
ceremonial, gnostic, alchemy, eldritch, fairie or your own tradition are
rows of the same shape once their tables are in the world), and a racial
value spent against a bound **race document** (a racial value of 0 is a rung of
its own: **Derive class tables** adds that rung's XP cost and writes the race's
attribute minimums, its experience past the 8th level and its hit points past the
last die; a class with no race costs nothing for one). Trade-offs and custom powers
have their own lists. **Derive class tables** then shows exactly what it
will write — XP schedule, hit die, maximum level, attack throws, saves-as,
cleaves, casting grids, ladders, racial traits — plus every question the
imported tables could not answer, and applies it as one update you can
tweak afterwards.

![](../releases/v3.8.0/classes-builder.png)

*The Builder tab on an imported Ready-for-Play example: build values, the
accounting line, and Derive.*

Everything numeric comes from your own book: run **Import everything** with
the Judges Journal connected, and the builder tables, the race documents it
prints, and its Ready-for-Play builds stamped onto their classes all land
together — open any of those classes on the Builder tab and Derive works from
the build it carries. Without the builder tables the tab can record your
choices but derives nothing, and Derive stays disabled.

A **race document** (its own item type) carries the racial value ladder:
each rung's XP cost and granted powers, the race's attribute floors, how it
stacks with a magic category, and its later XP increases. Simple-mode
classes may bind one too.

![](../releases/v4.5.0/classes.png)

*A race document's value ladder — rung XP costs, attribute floors, and every
granted power resolved to the definition its rung names.*

**Adding an ability of your own** — a racial trait for a homebrew race, a
power no book prints. Abilities are items of the type the system calls
**Proficiency** (their sheet is *ACKS Ability*): create one from the Items sidebar,
fill in its sheet, and it is an ability like any imported one. Any ability
row on a class — an award on the Awards tab, a template's Abilities list on
the Templates tab, the Inventory lists — is filled by **dragging the item from
the Items sidebar or a compendium onto the row**; the ref writes itself and the
name appears beside it. The folders the importer files abilities under (Class
Powers, Class Training, and the rest) are just folders: an ability dragged from
anywhere, including one you made, works the same way.

## Keeping documents current

After reconnecting your book, repair the **Classes** shelf in place
(**Settings tab → Game Settings → ACKS II — Extras → Manage imports**, its
**Rebuild** tab; or the *Reimport One Shelf (GM)* macro): it rewrites the
imported class documents from the page, and hand edits on them are replaced —
the confirm says so. A description you wrote and a combat training you edited
on the class sheet are kept where the book's would have been rebuilt.
`acksExtras.importer.cookbookUpdateClasses()` writes the book's classes alone,
from the console; it does not reach the community variants or the official ACKS I
updates. The Classes shelf's repair does all three.

## Paths — when a class offers a choice

Some classes are not one thing. A Barbarian's training depends on their region;
some classes choose a dark path; a dwarf has a caste. On the class sheet these are
**Paths**: named groups, each holding options of which a character takes exactly
one, and an option can carry its own weapon, armour and fighting-style training.

![A class sheet's Paths tab, with the Starting Template group an imported class arrives with](../releases/v2026.11.14/classes-paths.png)

**Imported classes get theirs automatically.** Every class you import has a
Starting Template group, and a class whose book prints a variant table — the
Barbarian's regions — gets that group too, with each region's own weapons,
armour and fighting styles.

**You can write your own.** On the Paths tab, **+** adds a group; inside it, **+**
adds an option; each option takes a weapon list, an armour rung and its fighting
styles. A group can instead be pointed at the class's starting templates.

**A class's starting templates are one of these groups.** They are shown in the
list beside the others, with the same rows, package bundles and template-die table the
Templates tab holds.

When you apply a class to a character, you are asked once for each group, with
whatever the character already chose pre-selected; the character sheet's Class
tab lists each group with its choice and lets you change it. Choosing a region grants that
region's training; choosing a different one later swaps it rather than adding a
second. **A group you leave unanswered grants nothing** — the module will not
pick a region for you.

Taking a starting template that names a variant answers the group for you:
a template annotated with a region chooses that region, and the training follows. A template
that names no variant leaves your choice alone, and so does a second template if
you have already chosen.

## Picks a character still owes

A printed starting package does not only hand things over. Sometimes it hands
over a choice, such as a spell left to the character's pick.

Such a row arrives on the character as a marker named for the question it
asks, so the pick is visible on the sheet and is not quietly skipped. The chargen chat card lists it under its own heading, apart from what was
granted and from what could not be resolved. Clicking the marker opens the
chooser; what you pick replaces it.

![](../releases/v5.4.0/open-picks.png)

The list is drawn from the class's own traditions, and — for spells only — from
whatever spell compendia the world has, so a table that has imported no spell
list of its own can still answer the offer. Nothing is chosen for you: the
control opens on "— choose —", so closing it without deciding leaves the pick
standing rather than spending it on whichever option sorted first.

The chooser lists what the character casts at the level being set — a
starting character's first, the level a level-up climbs to — and a class whose
page prints its own repertoire offers that list alone; its Casting tab says how
many spells the list holds.

![](../releases/v9.1.0/classes-spell-pick.png)

*A mage template's spell pick: first-level arcane spells, nothing above, the
ones already on the sheet grouped first.*

![](../releases/v9.1.0/classes-spell-list.png)

*A class whose page prints its repertoire: the Casting tab counts the list
every spell pick is held to.*

Answering is remembered against the character, not against the row's position,
so re-running the generator or re-applying the class never asks twice and never
brings a settled pick back.

## Building a race

**Items sidebar → Create Item → Race** opens the race constructor: attribute minimums, the
racial value ladder — each rung an XP cost, a level cap and the powers it
grants — and the always-on traits. Rungs and traits take an ability dropped
from the Items sidebar or a compendium, once each.

![](../releases/v2026.11.14/classes-race.png)

*A race's minimum attributes and its value rungs, the powers the first rung
grants named on it.*

## What a race adds past the last hit die

A race document's *Extra hit points per level past the last hit die* is the
race's share of the flat hit points a class gains once its Hit Dice stop. The
class-side rate, the level the dice stop at and the race's share are all read
from your own books; the race's share is on the race document (Items sidebar →
the race → its sheet), where you can also type it for a race the importer has
no extraction for. Importing the race again overwrites what you typed.

![](../releases/v5.4.0/race-post-ninth.png)

A build bound to the race picks the bonus up on the next Derive, one with a
racial value of 0 included; the
class's level table then shows the printed flat on every row past the last die
level. Where the world has not imported the class-side rate, the derive writes
no flat at all rather than guessing one; where it has not imported the level
the dice stop at, the derive writes no hit-dice cell, since no row's dice count
is known without it.
