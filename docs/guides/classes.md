# Classes — using them at the table

A class is a document: imported from your own book, or laid out in the class
builder from build values you choose.

## Getting class documents

Every class arrives as a **Class** item (progressions, saves, awards, starting
templates) read from your PDF. Connecting the Revised Rulebook, and By This Axe
if you own it, is the importer's work ([importer](importer.md)); **Import
everything** on the Import tab of Manage imports, or the **Import Everything
(GM)** macro, brings the classes with the rest, and
`acksExtras.importer.importClasses()` imports them alone. A homebrew class is
made from the Items sidebar.

What a class holds (proficiencies, powers, skills, awards, spells, languages)
stands on its sheet as the items themselves. A name opens its item, the cross
takes it off the list, and the list button offers what fits. An item dropped from
the Items sidebar or a compendium is added. A dashed row is a printed name your
library does not hold, and an item dropped on it takes its place. A drop a list does not
take says what it does take. The **Combat** tab, under **Class**, states the class's combat training.

On a class's sheet:

1. Open the **Class → Combat** tab. Type `all` under **Weapons**. You see **Combat training**.

   ![](../releases/v2026.11.14/classes-sheet.png)

   *The class's combat training beside its chassis.*

2. Open the **Magic** tab. You see **Traditions**.

   ![](../releases/v3.3.0/classes-constructor.png)

   *The Casting tab: a tradition and its slots.*

3. Open the **Choices → Templates** tab. You see **Rolled on**.

   ![](../releases/v8.7.0/classes-templates.png)

   *The class's starting templates, one row for each band of its roll table.*

### Make a starting template

A class's starting templates are the rows of its own roll table, and each row
links a template: a **Bundle** item of the Items sidebar with a window of its
own. The rolls are changed in the table's window, which opens from its name.

A template's window lists what a new character is handed. What stands at a place
on the left starts worn, and what is under **Carried** does not; a row drags from
one to the other. An import puts each item at its own place. A count opens to be
changed, and the brain marks a proficiency or a spell only an Intellect bonus
pays for. With an item of your own in place of Reed coat, on the class's sheet:

1. Open the **Items** sidebar tab. Open the **Choices → Templates** tab.
2. Press **New template**. You see **Worn and wielded**.
3. Drag **Reed coat** from the sidebar onto **Body**. You see **Reed coat**.

- A dashed row is a name your library has no item for. A drop on it, or its list
  button, fills it, and **Import everything** looks each one up again. A template
  edited by hand is not written over by a later import.
- The question mark beside **Proficiencies** or **Spells** adds a pick the player
  makes. The cross on the class's page takes a template off the table and leaves
  the item in the library.

### Put an ability on a class

Abilities are items of the type the system calls **Proficiency**, and one you make
works like an imported one, a racial trait or a power no book prints included.
With an ability of your own in place of Reed Sense, on the class's sheet:

1. Open the **Items** sidebar tab. Open the **Levels → Awards** tab.
2. Drag **Reed Sense** from the sidebar onto **Award ladder**.

   ![](../releases/v4.1.0/classes-languages-editor.png)

   *A class's Awards tab, with an ability on its ladder.*

A choice the class offers, its level and what it is picked from, is on the
**Offers** tab beside it. Every other list of a class, a race or a type of magic
takes a drop the same way. The
importer's folders, Class Powers and the rest, are only folders.

## Two versions of an ACKS I class

An ACKS I class can exist twice: the official conversion from the ACKS I book,
named "(ACKS I)", and Arbrethil's community variant, named "(Arbrethil)"
([Online sources](importer.md#online-sources-arbrethils-class-variants)). The
world setting picks the one a name read from a character sheet or an adventure
binds to, and the class picker and Scores Generator offer that version only,
unless **Show all classes** or the Judge override lists both. A character
already holding a class keeps it.

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Pick **Official conversion** under **ACKS I classes**.
3. Press **Save Changes**.

The divine variants carry their own spell list: a spell of another tradition on
it is offered, stored and cast as Divine at the level the list gives it. A listed
name no library holds gets a spell of its own in the Spells shelf's **Annals of
the North** folder.

Each version's sheet names the other on its **Class → Source** tab, and a community class
shows a **Credit** link to its post.

## Choose a class for a character

Choosing binds a character to a class document and applies its printed numbers
for the level. On a character that has a class, the buttons show once **Edit** in the title
bar is on. With a new character of your own in place of Oswin, on the sheet:

1. Open the **Class** tab. Press **Choose class**. You see **Class for Oswin**.

   ![](../releases/v4.11.0/classes-picker.png)

   *Binding a class to a played character. The starting package is opt-in: it is
   added to what the character already holds.*

The system's own sheet carries the same controls as small icons beside its class
field. A class name typed into that field binds nothing and grants no training,
while a class document dropped on the sheet opens the same window on that class.

- Applying hands over every ability owed up to the level set, Adventuring, powers
  and proficiencies alike, with a picker for each open choice, and posts what
  landed to chat. Nothing already carried is given twice. Applying again at the
  same level hands over only what is missing, a power's extra proficiency ranks
  included.
- The page also sets the level, offers an optional starting package (added to
  what the character holds, none by default), and each choice the level owes.
- A caster whose class row reads *Order Repertoire* (the class sheet's **Casting**
  tab) also receives every spell on that row's list at the levels it can cast (RR
  ch. 5, p. 180): generated, applied, or levelled up to a new spell level. Edit
  the list for another deity, or the character's spells on the **Magic** tab.
- A choice lists what the character already holds first, and picking it closes
  the choice and grants nothing. *Already covered* and *leave open* sit beside
  the options. An answer given anywhere is remembered.
- A choice left open waits in this picker, not at the next level-up, so a
  Judge can level a character and leave the proficiencies to its player.
- Re-applying rewrites the **Class modifiers** effects, hand edits included.

## Generate a new character

A new character's sheet offers the system's Scores Generator, which this module
extends into the whole of generation: attributes rolled under the campaign's
rule (Settings tab → Game Settings → ACKS II — Extras → Attribute generation),
the class, the *Template die* and what is left to choose.

- The class picker lists what the scores allow: every requirement met, and every
  key attribute in the bands of the imported Key Attribute table (RR p. 14).
- The template picker lists what the rolled die reaches and stays closed until
  it is rolled; a class that prints no packages leaves it closed, and the note
  under the menu says which. *Judge override* offers every class and template.
- *Build without a package* takes no template, and *Add, do not replace* keeps
  what the character holds.
- Settings tab → Game Settings → ACKS II — Extras → Automations holds the books' optional rules,
  each off until the Judge turns it on: bonus dice, swapping scores and trading
  points (JJ 387), under the scores once all are rolled; *Build without a
  package* for every player (RR 13); and hit points at 1st level (RR 16, JJ 388).
- Closing by applying grants proficiencies, equipment (the library's item, with
  the page's wording as a variation), coin and Intellect bonus picks. **Reopen
  scores**, on the **Class** tab with **Edit** on, offers the generator again, asks first
  and replaces what the last run granted.
- A template hands over the actual abilities, gear and coin it holds, and what
  starts worn is put on. A template changed later reaches every later character.

On a new character's sheet, with a class of your own in place of Reed Warden:

1. Open the **Rolls → Stats** tab. Press **Generate scores**. You see **Judge override**.
2. Tick **Judge override**. Pick **Reed Warden** under **Class**.

   ![](../releases/v2026.11.14/classes-chargen.png)

   *Rolling a character: the attribute rule and the scores, the class above the
   template die still to throw, and what is left to choose.*

3. Untick **Judge override**.

## Levels and experience

The gold **Level up** button shows when a character has the experience. Its
window rolls hit points from the class's Hit Dice, grants the level's powers,
offers proficiency picks, bumps slots and posts a summary.

1. Open the **Class** tab. Press **Level up**. You see **Hit points**.

   ![](../releases/v3.0.0/classes-levelup.png)

   *The level-up window: the hit points it will apply and what the level grants.*

- Experience added to a character bound to a class stops one point short of the
  level after next, and a notice says how much was not recorded (RR ch. 6,
  experience from adventuring). Setting the level in the picker sets experience
  with it.
- That limit and shares of dealt experience belong to player characters and
  henchmen. Anyone else is an NPC whose experience follows the level you set,
  until a player owns it.
- A notice says when a character has the experience for the next level, whoever
  owns it.
- The experience to leave 0th level is filled in for you. One you type stays.
- A typed level, up or down, sets that row's saves, attack throw, title, next
  experience, hit dice, cleaves, damage bonus and slots, and moves experience
  into the level. An import or the picker does the same, though an imported
  sheet figure wins. It rolls no hit points and grants nothing; a notice says so
  when the level goes up.
- Lowering a level asks those levels' choices again at the next level-up and
  returns hit points to what the wizard recorded. Granted abilities stay on the
  sheet.

**Leaving 0th level** (RR ch. 6; JJ ch. 9). A level-0 character shows the
experience 1st level needs once the experience tables are imported, and the Class
tab says when it is reached. The arrow opens the class picker at 1st; applying
keeps the better hit points, grants Adventuring and the 1st-level awards and
leaves experience alone. A dialog then marks each old proficiency *Kept*,
*Replaced by a class power* (offered first where the class grants it as one),
*Lost* (first for a class proficiency the new class does not list) or *Erodes*
(past the 1st-level limit, tagged **Eroding** until removed). Closing it changes
nothing, and a chat card lists the results.

## Casting on the sheet

Casters on the system's sheet get a slot strip per tradition under the class
field: a pip spends, a spent pip refunds, and the bed icon rests. It asks the table
to sleep, and enough hours of restful sleep bring back every spent slot, point and spell count
([formation](formation.md), "Resting together"). Only so much sleep counts in any
24 hours (RR 179). Pressed too early, it says from what hour sleep counts again and
offers to camp until then. Without the imported hours, the Judge types them. A Judge's
right click restores at once. The icon's tooltip says by what and when it last rested, and a class with two traditions shows its arcane
and divine pools side by side. A journey day closed
with a restful night does the same ([formation](formation.md)). On this module's
sheet the pips sit on each list's **Magic** tab, beside the level.

1. Open the **Magic → Casting** tab. You see **Rest and powers**.

   ![](../releases/v2026.11.29/classes-casting-strip.png)

   *The Casting tab, with the rest that restores what was cast.*

## Class modifiers — what the class trained them in

Applying a class copies its combat training to a **Class modifiers** section of
the character's **Effects** tab: fighting styles, weapon classes and armour
rungs, each a switch that grants or withdraws.

With the **Effects** tab of the system's own sheet open:

1. You see **Class modifiers**.

   ![The Class modifiers section on the Effects tab](../releases/v4.25.0/classes-modifiers.png)

   *What the class trains a character in: a filled slot is granted, an outlined
   one is not.*

- It shows what the CLASS grants. Proficiencies, items and flags add more, and
  the Training row on the system sheet's Inventory tab is the total.
- Armour is a ladder: a rung lights every one below it, and the top rung's second
  click clears the grant.
- A grant by size or missile lights the slots it covers. Withdrawing one
  rewrites it as a list of weapon classes, losing the size limit.
- Re-applying the class restores the full grant.

The training and the Equipment Loadout are machinery: both refuse deletion and
show a lock. They can be edited, emptied and disabled. Emptied training stays so
until the class is applied again; the loadout is rebuilt from what is equipped.

## Legacy — the reserve fund, funerals and a will

The fund belongs to the player (RR ch. 6, Experience), so every character that
player owns shows one ledger. With a character of your own in place of Oswin, on
the sheet:

1. Open the **Class** tab. Press **Legacy**. You see **Legacy — Oswin**.

   ![](../releases/v2026.11.14/classes-legacy.png)

   *A character's legacy window: the reserve fund, a funeral and the will.*

- A character's owner enters the gold it spent and records it with **Into the
  reserve**, at the imported rate, optionally paying from the purse. A mistaken
  row can be struck. A Judge can do this for anyone.
- **Heroic funeral** is the Judge's call, and only a Judge's window has it.
- On a new character's window, picking the one they follow and pressing **Start**
  raises experience to the figure shown and marks a used funeral claimed.
- A will names an heir and an estate; **Settle estate**, in a Judge's window,
  moves it to the heir's vault less the bank's charge, making a vault where there
  is none ([Places and storage](location.md#give-a-character-a-vault)).
- A character nobody owns needs a player named at the top of the window first.
- Nothing records until the rules tables that hold the rates are imported.

## Advanced mode — the class builder

The **Builder** group of tabs is the Judges Journal's custom-class workflow. It never
replaces the simple constructor and never blocks: printed tables stay
hand-editable, and the accounting line reports points spent, power picks left and
the 2nd-level XP cost without enforcing them.

1. Open the **Items** sidebar tab. Press **Create Item**.
2. Type `Reed Warden` under **Name**. Pick **Class** under **Type**.
3. Press **Create Item**. Open the **Builder** tab.
4. Tick **Advanced mode (Judges Journal class builder)**. You see **Build points spent**.
5. Type `1` under **Hit Die value**. Type `2` under **Fighting value**.

   ![](../releases/v3.8.0/classes-builder.png)

   *The build values and the accounting line.*

The build values are Hit Die, Fighting, Thievery and its chosen skills, one row
per magic value (arcane and divine arrive with the Judges Journal import; other
traditions once their tables are in the world) and a racial value spent against a
bound race document, whose rung of 0 also counts. A class with no race pays
nothing for one. Magic, skills, trade-offs and custom powers have a tab each once the mode is on. **Derive
class tables** shows what it will write and every question the tables could not
answer, then applies it as one update.

Every number comes from your book: the Judges Journal import brings the builder
tables, race documents and Ready-for-Play builds. Without them the tab records
choices and Derive stays disabled.

## Keeping documents current

Repairing the **Classes** shelf (the **Rebuild** tab of Manage imports, or the
*Reimport One Shelf (GM)* macro) rewrites imported classes from the page and
loses every change made to them, as its confirmation says. The repair covers community variants and
official ACKS I updates, which
`acksExtras.importer.cookbookUpdateClasses()` does not.

## Paths — when a class offers a choice

A Barbarian's training depends on region, some classes choose a dark path, a
dwarf has a caste. **Paths** are named groups of options of which a character
takes exactly one, and an option can carry weapon, armour and fighting-style
training. On a class sheet of your own:

1. Open the **Levels → Paths** tab. Press **Add a path group**.
2. Press **Add an option**.

   ![](../releases/v2026.11.14/classes-paths.png)

   *The Paths tab: a path group with one option.*

- A class with a printed variant table arrives with that group.
- Applying asks once per group, preselecting the standing choice. The Class tab
  lists each and lets you change it, swapping the training. An unanswered group
  grants nothing.
- A starting template that names an option of the class answers the group; one that names
  none, or a second template, leaves the choice alone.

## Picks a character still owes

A printed starting package can hand over a choice, such as a spell. It arrives as
a marker named for its question, listed apart on the chargen chat card. The
marker opens the chooser, and the pick replaces it.

The list comes from the class's traditions and, for spells, whatever spell
compendia the world has. It opens on "— choose —", so closing it leaves the pick
standing. It offers what the character casts at the level being set, and a class
that prints its own repertoire offers that list alone, counted on its Casting
tab. An answer is remembered on the character and never asked again.

With such a marker opened from the **Abilities** tab, here a starting spell:

1. You see **Make a choice**. Pick **Ember** under **Starting spell**.

   ![](../releases/v9.1.0/classes-spell-pick.png)

   *A starting package's spell pick, one of the spells it offers chosen.*

## Building a race

A race holds attribute minimums, a racial value ladder (each rung an XP cost, a
level cap and powers) and always-on traits. Rungs and traits each take a dropped
ability once. Its extra hit points are the race's share of the flat hit points
past a class's last Hit Die, read from your book or typed for a race the importer
has no extraction for.

1. Open the **Items** sidebar tab. Press **Create Item**.
2. Type `Marsh folk` under **Name**. Pick **Race** under **Type**.
3. Press **Create Item**. Press **Add an attribute minimum**. Open the **Values** tab. Press **Add a racial value rung**. Open the **Basics** tab.

   ![](../releases/v2026.11.14/classes-race.png)

   *A race with an attribute minimum and a value rung added.*

4. Type `3` under **Extra hit points per level past the last hit die**.

Importing a race again overwrites a typed figure. A build bound to the race picks
the bonus up on the next Derive, and the level table shows the flat on rows past
the last die level. Without the imported class-side rate no flat is written, and
without the level the dice stop at no hit-dice cell is.
