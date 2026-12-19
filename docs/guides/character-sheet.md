# The character sheet

A character opens on the module's own sheet: the band across the window
header, the portrait between two rails, and tabs organised by what you do at
the table rather than by document type. Which sheet a world opens on is the
Judge's choice ([Appearance](appearance.md#choose-what-the-world-opens-on));
this sheet is the default. The system's sheet is a choice away — **Configure
Sheet** in the window menu (the ⋮ in the title bar) of any actor switches
it — and the two read and write the same fields.

![](../releases/v2026.11.14/character-sheet.png)

*A character at the table: the experience band across the header, the rails
around the portrait, and the Rolls tab with every throw a row of its own.*

## Rolls

Every throw is a row, and the whole row is the button. A proficiency or power
that makes no throw is a row too, under **Post to chat**, ending in an eye:
clicking it posts the ability's card, the one the Abilities tab's eye posts.
The pin on any row keeps it on the folded card; for an ability, the pin is its
own favourite star. An ability's throw asks for a situational modifier first
([Proficiencies and powers](abilities.md#what-a-throw-looks-like-in-chat));
hold Shift to roll at once. The surprise rows, and initiative rolled outside a
combat, roll at once with no window: they add the figure the row shows. That
figure is edited on the Stats tab under **Roll modifiers**, or changed by an
Active Effect, never on Rolls.

![](../releases/v8.2.0/character-sheet-post-row.png)

*A power with no throw under Post to chat, its eye where a throw's die would
be.*

**Listen and Search always roll blind** (RR 265), from this sheet, the
system's and the Follower Card alike. A player's card goes to the Judge with
its result, and the player sees only that the throw was made; a Judge's own
throw is whispered to that Judge. The window says so and offers no choice of
who sees the roll; to show the table a throw once it is made, the Judge
right-clicks its card in the chat log and chooses **Reveal To Everyone**.
Every seat also reads a public line with the character's name, the throw and
"Rolled for the Judges.", with no figure and no result; a character no player
owns announces nothing. A class's own Searching or Listening ability is a
proficiency throw, seen by whoever that throw's edit window names.

![](../releases/v10.2.0/character-sheet-blind-throw.png)

*The Listen throw's window on a player's seat: the roll is blind to
Gamemasters, and nothing in the window chooses who sees it.*

## The band and the rails

The header carries the class glyph, the level title, the name and the XP
bar. The bar goes gold when the threshold is reached and reads *Level up*;
the Class tab goes gold with it and carries the wizard.

Down the left of the portrait: Influence, then the five saves. A save cell
shows its glyph; the target is in its tooltip and on Rolls. A condition that
a save clears rides on that cell — its image, its clock, the save's glyph in
the corner — and a modifier in force on the save colours it with the number.
Clicking rolls the save.

![](../releases/v11.2.0/character-sheet-saves.png)

*The rails of a character in cover: the cover reaches one saving throw, and
only that cell is coloured, with the figure the imported table gives it.*

Down the right: hit points inside the heart with the fill as the fraction
(red at zero, where a click opens Mortal Wounds); armour class inside the
shield, the shirt or a dashed box, cycling with the shield, without it and
unarmoured on click; movement for the mode you are in, amber or red when the
load slows you, with a menu of the six modes; the grip, two hands open or
clenched, joined on one haft for a two-handed weapon, with the cleave count
beside them and a menu to draw, sheathe, change grip or switch
[weapon sets](equipment.md#weapon-sets); what you see by —
a burning source with its reach and burn-down, daylight, a dark sense, or
the dark at 0′ — with a menu to light, douse, shutter or ready a torch; and
the party: how many of the character's henchmen are on the scene, with an
asterisk for each summon present (`1**` is one henchman and two summons),
red while a henchman is down with a calamity pending. Click it for who is
here — a pick selects the token — and, as the owner, to open the roster.
When the character marches in a formation that is on the scene, the cell is
the formation and opens the party sheet.

A character that holds a spell has a second column beside the right rail. Its
top cell, the wand, opens the cast menu: each of the character's spells to
cast, a summoning spell's Cast while none of its creatures stand and its
Dismiss while some do, and, as the owner, to release a creature bound to
the character by hand. The five cells under it
track the character's active casts, newest first, each filled to the time it
has left; a press opens the Effects tab, and a `+n` in the last cell stands
for the casts that did not fit. The Magic tab shows beside each summoning
spell how many of its creatures stand, with a Dismiss button while some do.

The far-right rail is sheet tools only: description, portrait, the alignment
and age and fate tags, ownership, source. The figures the system's Tweaks window
held are the Stats tab's Adjustments group.

## Folding

The chevron before the tab strip folds the sheet to the table card: the
band, the portrait, the rails and, along the bottom, the starred rolls,
timers and counts. The fold is remembered per user, so an observer can fold
a sheet they cannot edit.

![](../releases/v6.4.0/character-sheet-folded.png)

## Equipment

![](../releases/v7.0.0/character-sheet-load.png)

The Load header's underline is the encumbrance bar with the breakpoints as
ticks. The fill is the burden you move under. Where worn gear relieves part of
what you carry — an adventurer's harness, a slung shield, worn clothing — a
dashed, unfilled phantom runs on from the fill to your true weight, the header
reads both figures, and hovering the bar says how much is relieved. Every wear slot lists on the left, head to foot then off-body, and is
a drop target; a weapon held in both hands spans Main hand and Off hand as one
row rather than taking a place of its own; a worn container shows its capacity
bar and its contents. The count on a place is magic items against the form's
allowance or armour and weapons against the one place, whichever is larger,
and clothing takes no room. Loose
gear files on the right by kind, containers you carry rather than wear sit
under Stowed, and every place holding your goods lists under Kept elsewhere.
Drop a thing on a place to wear or draw it, on a container to store it, on
the right column to take it off or out.

A wielded weapon's d20 button opens the Attack Throw dialog on the token you
have targeted. Hover the button, or the damage line under the weapon's name,
for the modifiers the roll would carry, each listed by what it comes from;
a bonus that applies only in some case is listed apart and not counted. The
dialog's *Direction* row opens on Flank / Rear for a melee attack when the map
puts the attacker at the target's flank or rear and something holds the
target's facing (another opponent already engaging it, a hidden or sneaking
attacker, a blinded or deafened target). A line under it says how the side is
achieved, or that the attack is Front and why; a missile or thrown attack is
never picked, and a hex grid is not read. Your own pick stays yours, and a
target already vulnerable is not picked. The *Pick it for me* box under the
line switches the pick off and on for you, and is also **Settings tab → Game
Settings → ACKS II — Extras → Pick Flank / Rear for me in the attack dialog**.
The Judge turns the whole reading off for every seat under **Settings tab →
Game Settings → ACKS II — Extras → Read the attack's side from the map**. Targeting another
token reopens the dialog on it with what you had set; clearing the target
leaves it where it is. A direction picked by hand against a vulnerable target
takes the larger of the two figures, not both. The Influence dialog follows the
targeted token the same way.

**Set a pack down.** To leave a container and everything in it where you stand,
open the Actors sidebar → the character → Equipment tab → the container's
header → **Set down**. Your Load drops, the worn place shows empty, and
**Kept elsewhere** lists the pack as "On the ground · \<name>" with an **At
risk** tag: it is on the ground, anyone standing at it can take from it, and it
stays where you left it when you move on.
**Pick up** on that row puts the pack back where it was worn, with whatever is
still in it; **Open** opens the pile, and shows only to a seat with Observer on it. The control
shows only to the character's owner, on a container you carry at the top level
(one inside another goes down with it), and not on an unlinked token's actor.

**Take from a pile.** To take something out of a pile, open the Actors sidebar →
the character → Equipment tab → **Kept elsewhere** → the pile's row → **Show**,
then press **Take** on a line. A stack has a number box beside it: type how many
to take, or leave it blank for the lot. What you take lands loose, under
**Carried**.
Taking a container brings what is in it. A character standing at someone else's
pile sees the pile's row too, "On the ground · \<owner>'s \<container>", and can
take from it the same way; the row is there while you reach the pile and goes
when you move away. You take your own goods from anywhere, and anyone else's
only where you stand at the pile.

**Mount** names what you ride and what it is bearing, with a control to
dismount and one to open its sheet. On foot it says how to mount: drop an
animal anywhere on the sheet, or a monster on that line
([mounts](vehicles.md#mounts-and-animals-in-harness)).

![](../releases/v11.1.0/character-sheet-mount.png)

*The Equipment tab from a player's seat after an animal was dropped on the
sheet: the Mount line names it, what it is bearing against what it can, and
the controls to dismount and to open it.*

Drop a bundle — a kit from the Items directory, a class template's package —
and its goods arrive, each row as the items it names. A stack you already carry
is topped up when the arriving goods are identical to it; anything else arrives
as a stack of its own. A row whose item is gone is filled from the library item
of the same name and type; one that still finds nothing is named in a warning,
and the rest arrive.

![](../releases/v8.1.0/character-sheet-bundle.png)

*A kit of two swords, six torches and a rope dropped on a character carrying two
torches: the swords under Weapons, one stack of eight torches and the rope under
Gear.*

### Coin and stacks

A coin row always shows how many there are, with what they are worth and what
they weigh beneath. Your purse counts toward your load to the coin: its sheet
states how many of that coin make a stone, and the Judge can type a rate of
the coin's own there.

To hand over part of a purse, or part of any stack that is not worn, press
the scissors on its row, say how many to take off, and drag the new pile
where it is going. Drop a pile on another row of the same thing to join them
again. Coin dropped on another character or a hireling's card is handed over,
never copied, and joins the purse it lands in.

![](../releases/v10.0.0/character-sheet-coin.png)

*A purse on the Equipment tab: each coin a row with its count, its worth and
its weight, a Judge's own coin among them, and a pile of gold divided off with
the scissors, ready to hand over.*

### Where coin is paid from, and where it lands

Coin is kept in stores: what you carry loose, each container you carry, and
each place keeping coin for you — a vault, a bank, a market's strongroom.
Under the coin rows, **Purse** states what is on hand and what is kept
elsewhere, and offers two choices once there is more than one store.

- **Pay from** is the store a payment draws on first. What that store cannot
  cover is drawn from the rest in their usual order: coin carried loose, then
  each container, then each place. Choosing a store never stops a payment
  your coin could make.
- **Receive into** is where coin handed to you is put — wages, the proceeds
  of a sale, a share. Coin that cannot be put there is carried loose.

A container locked to you is passed over: its coin still counts as carried
and still weighs, and no payment opens it. Which stores a payment may reach at
all is the Judge's to set for the world
([location storage](location.md#paying-with-coin-kept-elsewhere)), and a
purchase at a market takes coin on hand or kept at that market
([markets](markets.md#coin-at-a-market)).

Where one store holds the same coin in more than one row, **Gather coin**
folds them into one. The same choices sit under the Money header of the
system's own sheet, on a hireling's card and on a hired unit's sheet.

A payment, a deposit or a withdrawal that touches a place your seat cannot
write to — a bank the Judge runs, an abbey you left your gold at — is carried
out by the Judge's seat on your behalf. With no Judge connected it is refused
and says so; nothing is taken.

![](../releases/v10.1.0/character-sheet-coin.png)

*A player's Equipment tab: the Purse rule stating what is on hand and what is
kept elsewhere, a payment set to draw on the bank first and arriving coin to
go into the pouch, a strongbox the player cannot open, and the two places
keeping coin under Kept elsewhere.*

## Stats

![](../releases/v6.5.0/character-sheet-stats.png)

What is not a throw: the attributes, the training, movement by mode, vision
light by light, the vitals, and the throw targets that Rolls reads.

The throw group holds two kinds of field. The targets (attack throw, saves,
adventuring throws, morale) are numbers a roll must meet. Under **Roll
modifiers** sit the four that are added to a roll instead: the saving throw
modifier, the initiative modifier, Surprise Others and Avoid Surprise. Rolls
shows initiative and the two surprise rows signed, as +2; here you type the
stored figure, and a note beside each of those labels gives the total Rolls
adds, with a tooltip saying how it is made. To change an Avoid Surprise from an item or ability, give the character an
Active Effect on `system.surprise.avoidsurprise`.

![](../releases/v11.14.0/character-sheet-stats-parts.png)

*Roll modifiers with an enclosing helmet worn: Avoid Surprise's tooltip gives
the stored figure, what effects add, and the helmet's part from the imported
table with its page.*

**Morale** is one of those targets on a hireling and on a character no player
owns — an NPC the Judge built as a character — and Rolls lists its roll. The
sheet of a player's own character shows no Morale (RR ch. 6, Morale).

![](../releases/v11.8.0/character-sheet-morale.png)

*A hireling's Stats tab: Morale closes the throw targets, with the wage and loyalty it serves for beneath.*

Every field you can type into holds the figure you typed — the stored value,
never the sum an effect makes of it. Where an effect changes a field (a
proficiency, an item, an effect written by hand) the field is marked, and
hovering it names the figure in force. That is why an AC modifier of 0 can sit
beside an AC that shows the effect applied: the modifier is yours, the AC is
the sheet's arithmetic. The system's own character and monster sheets do the
same, with the field underlined.

![](../releases/v11.3.0/lib-stored-value.png)

*The system's own character sheet, with an effect on Avoid Surprise: the field
holds the stored figure, underlined, and pointing at it gives the figure in
force.*

**Training** is where a character's combat training is read and edited. Every
fighting style, every weapon in the game as its own pill, every armour rung
and the shield; lit when trained, gold when specialised or focused. The view
button regroups the weapons — by category, by size, or as one flat list — and
each group's header is captioned with the kind of choice it is (broad, narrow,
unrestricted). Hover a pill to see where the training came from when it was
not the class: an ability, another effect, the sheet's own profile.

An owner presses **Edit** to arm the pills: click a weapon, a whole group's
toggle, a style, an armour rung (it sets the ceiling; clicking the ceiling
clears it) or the shield (which is the Weapon & Shield style). A pill that
another source lit refuses the click and names the source. A pill moved off
what the class prints wears a dot, and **Reset to class** puts the printed
training back. A character with no class gets a *Training, by hand* effect on
the first edit; applying a class later replaces it.

## Class, Magic, Followers, Notes, Effects

![](../releases/v6.4.0/character-sheet-class.png)

Class shows the bound class document, the XP pair, and — while the bar is
full — what the next level changes, grants and asks, with the Level up button.
Magic appears for a caster, a gnostic invoker included, with the casting pools
and the repertoire ([casting](magic.md#casting)). Followers
renders the hirelings as Follower Cards beside the Roster chip. Notes holds the
notes and the relationships on record, the notes shown whole however long
they run. A Secret block in the notes or in the biography under the portrait
is read by the Judge only; how to write and reveal one is
under [The item sheet](equipment.md#the-item-sheet), Hidden text.

![](../releases/v11.10.0/character-sheet-notes.png)

![](../releases/v6.5.0/character-sheet-effects.png)

Effects is where the timers live — what is burning, what is blessing you, what
is riding on a save — with the counts a player checks between fights (rations,
oil, torches, fate points, a caster's pools) and the modifiers in force. A
star on any row keeps it on the folded card. Under the modifiers, **From items**
lists every effect the items you hold bring, tagged Worn, Not worn, While
carried or Off, with a switch to turn one off, an edit and a press that opens
the item (Actors sidebar tab → the character's sheet → Effects tab).

## Homeland, size and age

**Edit Tags** is the tags tool of the far-right rail (its tooltip reads "Edit
alignment, title, age, …"; Actors sidebar tab → a character's sheet), a dialog
headed "Alignment, title, age, race, fate, homeland, size and weight". Beyond
alignment, title and age it holds:

- **Homeland** — *People*, from the peoples your world imported
  ([Rules tables](importer.md#rules-tables)), and *Place*, any text.
- **Size and weight** — *Size*, *Weight* in stone and *Height*. A weight
  outside the chosen size's band warns and is saved anyway. The size bands read
  from your Revised Rulebook (RR p. 20).
- **Age** — *Race*, which row of the Character Aging table the character reads
  (RR p. 19; blank takes its class's race, else human); *Birthday*, a month of
  the world's calendar and a day (blank: the clock never ages the character);
  and, on a Judge's seat while an old-age save is scheduled, *Next old age save*
  (below).

The tags under the portrait show the homeland, size, weight (dashed, with the
imported man-sized body weight, until one is stated), height and age with its
category; each tooltip says where its figure came from and cites the page.

**Starting age.** Import Everything writes each class's starting-age formula
(RR p. 19); a class it did not reach takes one in *Starting age* on the class
sheet's Overview tab, beside Maximum level and Hit die. The class box of the
Scores Generator states it and, on apply, rolls it, sets the age and posts the
roll to chat; in Edit Tags the die beside *Age* rolls it into the box. A
character whose age was rolled at creation takes today's date as its birthday.

**The age effect.** With the age tables imported, Effects tab → Managed by the
module holds one effect, "Age: …", adding the age adjustments to the
scores in force; a score never falls below its class's requirement or the
imported floor, and the tooltip names the bound that held one. It is rewritten
when Edit Tags, chargen or the system sheet changes the age or race, or when
you press the age tag under the portrait, which is dashed while the effect is
missing or out of date. Window menu → Official sheet reads a score box as the
score in force.

**Birthdays and old age.** Each birthday the world clock passes raises the age
by one, and the Chat sidebar whispers a "turns …" line to the character's owners
and the Judges. With the tables imported, a character that reaches an Old or
Ancient age, or passes the last listed age, owes an old-age Death save: a date
is rolled from the imported window, and when the clock reaches it an "Old age ·
Death save" card appears in the Chat sidebar with **Save** and, for the Judge,
**Mark dead**. The age tag wears an hourglass while a save is owed and reads
"Age … · Died of old age" after Mark dead. A Dead character owes none. On a
Judge's seat *Next old age save* in Edit Tags sets that date (a month and a day,
read as the first such day from today), standing until the save is answered;
blank the month to go back to the rolled date.

**Homeland language.** A human whose homeland people is paired with a language
gains that language item, spending one pick of the class's languages, when the
class is applied and when Edit Tags changes the people. The Abilities tab lists
it with the line "Homeland" and its people; the homeland tag's tooltip names it.
A Judge pairs, changes or clears a people's language in Settings tab → Game
Settings → ACKS II — Extras → Homeland languages → **Pair languages**: a row
per imported people, with a *State* of imported, not paired, not found or
override; press **Save** to keep only the rows you changed. A world that
imported before this reads the pairings after [Manage Imports](importer.md) →
Rebuild tab → Rules tables → Every rules table.

## Held creatures: escape

A character held by Grabbed, Restrained, Webbed or Wrestled has a press for each
way out, one cause at a time (two webs are two rows); a success ends that cause
alone. Each press is on the cause's row in Effects tab → "Riding on a save", in
the Escape group of the Rolls tab, and in the menu of the left rail's Paralysis
cell:

- **Slip** — a Paralysis save. **Break** — a Dungeonbashing throw. A failed slip
  free of a web leaves the creature Helpless until its last web goes.
- **Cut free** (Restrained) tallies the damage dealt against the figure needed,
  shown on the button, and ends the restraint when it is met.
- **Cut** and **Burn** (Webbed) attack the web's imported Armor Class. Cut uses a
  weapon picked from the creature's own, those stating extraordinary slashing
  damage first; Burn is melee or missile, and a hit sets the web alight: the
  creature takes its fire at the start of each of its turns until the web burns
  away. Webs at the printed count also add a Grabbed, which ends below it.

Break, Cut and Burn open a window for the Judge's modifier and any figure the
world lacks. The chat card names every part with its page, and a part not
imported reads pending. The figures come from Import Everything with the
Revised Rulebook connected (RR pp. 303, 507, 514).

**Free** in the title band (a character's or monster's sheet, or its Follower
Card) opens Cut and Burn for each web on a creature you target. The attack is
the freer's own, you need not own the webbed creature, and the Judge's client
writes the result; a burn from outside needs the fire's figures imported.
A freer whose conditions rule its attack out is refused on a Player's seat with a
notice naming them; on a Judge's seat the press goes ahead.

## Wounds and scars

A core Mortal Wounds or Tampering with Mortality result card in the Chat sidebar
offers **Record wound on** the character it speaks for, which writes a permanent
wound effect carrying core's result text. Effects tab → Wounds and scars lists
each wound (**Add wound** writes one by hand) with a scar tier, a suppress
switch, edit, delete (it asks first and cites RR p. 517) and a chevron that shows
its detail. Under the heading, "Scarring: Notable" or "Scarring: Gruesome" is
held as one effect under Managed by the module once the recorded wounds not
suppressed add up to it and the scarring row is imported (RR p. 517); a hand
cannot delete it. Its intimidation bonus reaches an influence reaction roll made
with the intimidation tone and its penalty the other two tones; the
impersonation figure waits on the Disguise throw's box ([below](#disguise)).

With the Revised Rulebook imported, a recorded wound carries what its row
states: conditions, score and movement changes, roll modifiers and scar tier.
The chevron's detail names the row it matched, and **Apply the book's row**
rewrites the wound from the import, asking first where the wound already holds
some. What the module cannot write is on the row, marked "by hand" or "applies
in part". With nothing imported a wound is recorded bare and its tier is set by
hand. More presses on a wound's row:

- **Prime requisite** — written to the class's one key attribute, or waits for a
  score you pick where the class names two or none.
- **Death save each …** — a Death save card in the Chat sidebar for each period
  passed since the wound was recorded, naming the wound; Mark dead stays the
  Judge's. On a Judge's seat the *next* date is a box that takes a month and a day
  and replaces the derived date until that save is answered; a player's seat
  reads it as text. Periods a suppressed wound or a dead character passes are
  not owed on return.
- **Loyalty** — for a henchman with an employer: pick a kind and press
  **Record** to write the roster's loyalty entry once; deleting a mortal wound
  compensates it.

## Disguise

A person can wear another name and face. A **Disguise** chip (a mask) in the
title band of the character sheet, the monster sheet and the Follower Card (where
it opens the full sheet) goes to the **Disguise** section: atop the character
sheet's Notes tab and the monster sheet's Description tab.

1. Open the **Notes** tab. Tick **A persona**.
2. Type `Old Peg` under **Name**. Press **Put on**. You see **As Old Peg**.
3. Press **Take off**. You see **Put on**.

Tick *A real person* for a particular person's face. An actor dropped on the
section gives its name and picture and marks a real person.

While a mask is worn the band shows the true name, read-only, to the person's
owners and the Judge. **Make the disguise** rolls the Disguise throw, whispers
the result to the wearer's owners and the Judges, and the section's tag says
whether it convinces (on a player's seat a secret result reads *Made*). A
Judge's **Test an observer** (drop an actor or control one token) rolls that
observer's throw to see through the mask, out of the players' sight; a success
takes the mask off and tells the observer's and wearer's owners.

The Disguise throw's roll window (Abilities tab, the throw's button; or Rolls
tab, its row) offers *Persona*, *Other sex*, *Other race* and *Other age*,
*Persona* ticked by a worn persona, and an *Impersonating* box above the
situational modifier, ticked by a real person's face and locked on a player's
seat. Its hint names each part of a recorded effect that waits on the box, such
as a scarring standing's. Ticked at a notable standing, the throw takes the
scarring figure and the card lists it; at a gruesome one a player's throw is
refused with a notice and posts nothing, and a Judge's posts with a warning. A
shift-click rolls with the box as it would open. The throw arrives with Import
Everything (RR p. 109).

## The official sheet (PDF)

A character kept on the official fillable character sheet comes into Foundry
from the PDF itself, and goes back out into the blank sheet. You need the
fillable edition; a printed or flattened sheet has nothing to read and is
refused.

**Opening it.** On a character you own, the window menu (the ⋮ in its title
bar) has **Official sheet (PDF)**. To make a new character from a sheet, the
Actors sidebar tab has **Import sheet** for anyone allowed to create
characters. The *Official Character Sheet (PDF)* macro in the *ACKS Extras
Macros* compendium (Compendium Packs sidebar tab) opens it on your selected
token's character, or your own.

**Importing.** Pick the filled sheet. Before anything is written, the window
says what it found: the class and level, and how many of the proficiencies,
languages and spells this world holds. Press **Import**. If the sheet lists
henchmen your roster lacks and you may create characters, tick **Create the
henchmen the roster does not hold** first; otherwise they are written into the
notes. On a Judge's seat, when the sheet carries a domain page and this world
has the domain actor type (the `acks-domains` module), **Write the domain page
into the character's domain** is ticked by default: the page is written into
the domain the character rules, making one if none answers. Untick it, or
import from a player's seat, and the page stays in the character's notes.

![](../releases/v11.3.0/character-sheet-pdf-import.png)

*A filled sheet picked from Import sheet, before anything is written: the class
and level found, how much of each list this world holds, and the henchmen box.*

The report says what was written and what was added, and lists two more
things (and a third, **Hands**, when the sheet puts more in hand than the
character has hands, explained under *Where gear goes* below):

- **To check**: where the sheet and the character disagree. Nothing in this
  list was written. A value the class decides (saves, the attack throw) has
  **Keep sheet value** for a house ruling. A value with the wand mark is set by
  an Active Effect, and writing it would count the effect twice. The rest the
  character works out for itself, so fix the cause instead.
- **Not found**: names this world has no item for. They are kept in the
  character's notes, and an export writes them back onto the sheet.

The sheet's Birthplace box fills the homeland place, and its Size box sets the
size when it names one of the size categories (case and punctuation ignored); a
Size box that names none is marked in the preview, listed under Not found and
kept in the notes. Export writes the stated place and size back.

Everything the character has no field for goes into one block in its notes:
the tick boxes, gems, the magic facilities, and the domain page as tables
where it is not written into a domain. Import
the same sheet again after editing it and the character takes what is new.
Nothing is added twice, and the notes block is replaced, unless you have edited
it, in which case the new one is added beside it.

**Where gear goes.** Armour goes on the body. The main- and off-hand lists
are wielded. The backpack, sack and pouch lists go into a container of that
name, which must be on the character, so list the backpack itself on the
back. A weapon at the belt or on the back is carried, not drawn. Hidden items
are carried and named in the notes. The import does not raise "Not enough
hands" notifications while it places gear. Where the sheet asks for more hands
than the character has, the report's **Hands** section lists what was carried
instead: the sheet's lists are kept in the sheet's order until the hands are
full, then whatever was held before and the sheet did not place. Swap a
carried item into a hand from the character sheet's Equipment tab.

**Exporting.** Export writes into the official sheet from **Your Books**, the
same window your rulebooks are connected in (the *Your ACKS Books (this seat)*
macro opens it; [connecting a book](importer.md#connect)). The sheet has its
own row there. As the Judge, put the fillable blank on the server once with
**Add to server**, and every seat opens it on joining, players included: its
journal in the *Your Books* folder is shared with them. To keep players from
it, remove their access on that journal; a player can still connect a copy of
their own on the sheet's row. The export section's **Your Books** button
opens that window.

Press **Export** and the filled sheet downloads. It shows the character as it
stands, effects included. What only the sheet held, such as the domain page and
the ticks, comes from the last import. A list longer than the sheet's rows is
cut, and the window names what was left off.

![](../releases/v11.3.0/character-sheet-pdf-export.png)

*A character's own window after an export: the sheet open from the server,
and what the export wrote.*

## Conditions

The status palette on a token is the ACKS II conditions (RR Appendix B) and
the states a combatant declares or takes up in a round (RR 291-303: Readied,
Delayed, Casting, Defending, Countercharging, Cover (waist-high or chest-high), Retreating,
Withdrawing), in place of Foundry's generic list. Click one to put it on the
creature and again to take it off; rest the pointer on an icon for its name.

![](../releases/v11.2.0/lib-conditions.png)

*A token's status palette with the states of a round among the conditions:
Defending lit, the tower near the middle, beside Defending with a Shield,
Delayed and Casting.*

A condition is read by every roll it bears on — the creature's attack throws
and damage, its saving throws, its proficiency and adventuring throws, its
morale, surprise and speed — and by attacks made against it. What it changed
is named where the roll is shown: a term on the attack card, a row on the
[Combat Morale page](influence.md#combat-morale), a notice beside any other
roll. A condition that bears on a roll only in a circumstance the roll does not
state is told to you with its figure and left for you to add.

The figures are your book's. Import the rules tables from your Revised
Rulebook ([importing from your books](importer.md)) to supply them; until then
a condition can be set and lifted, nothing is applied, and you are told so.

The combat tracker lifts a condition that ends with the creature's turn when
that turn begins, and one that ends with the fight when the combat is deleted.
A round begins once its initiative is rolled: while the tracker waits on the
roll, nothing is lifted. If you play a round without rolling, it begins when
you move the tracker on.

Mark an ally Defending during its defender's turn and the state is the
defender's: it is lifted when the defender's turn comes again, and it is the
defender's declared spell that stands it down. Readied and Casting are also
taken off by damage and by a failed saving throw, and Readied when the
creature's token moves while another combatant acts (RR 293-295). Whoever
caused the loss is told, and one click on the palette puts the state back.

![](../releases/v11.2.0/lib-conditions-tracker.png)

*The tracker on the first combatant's turn: the second was marked Defending
and Readied during it, and carries both icons. Readied goes when its own turn
begins; the defence stays until the first combatant acts again.*

![](../releases/v11.2.0/lib-conditions-lost.png)

*The notice on the seat that dealt the damage: the creature is no longer
Readied or Casting.*

**Implied statuses.** A condition that implies others, such as Slumbering or
Unconscious, carries them on its effect however it is set (the token's Assign
Status Effects, a spell, a wound, a hold or camp sleep), so Foundry's own
blindness and detection treat a slumbering creature as blind.

**Blinded.** A Blinded creature perceives by touch: its token sees only the
adjacent square, drawn in a touch tone, or the longest of the non-sight senses it
keeps (shadowy senses, echolocation, mechanoreception); lightless vision and
Night Vision are lost, and it is immune to beholding. The token's view follows
the status on or off from the token HUD while *Token vision from ACKS senses* is
on, and Character sheet → Stats tab → Vision shows every sight row at 0′, a *By
touch* row and a *Beholding · Immune* row (RR 507-515).

**Barred attacks and casts.** A Player whose character is under a condition that
rules an attack out is refused with a notice before any roll, and the attack
dialog (the sheet's attack button) leaves the kind out, saying why in one line at
the top of its options; with no weapon the ruled-out kind's button is disabled.
A Judge's attack is made as before, with a footer line on the card naming the
conditions. A spell's missile attack under such a condition is never refused and
names the condition on its card for a Player too. A spell cast under a condition
that rules casting out is refused for a Player and warned for a Judge from the
cast button, the hotbar macro and the cast window. A Hidden target's bar is a
footer line on every seat's card and never blocks.

**Defending's readout.** While a character is Defending, the Armor Class cell of
the right rail is lit, with a tower in its corner and the melee Armor Class
bonus beside it as "+N"; its tooltip adds the bonus for each kind of attack and
the Blast save that apply (RR 294). A thrown or missile bonus and the save count
only for a character holding a shield, and with the Defend figures not imported
the tower shows with no number. Right-click the token → the tower status sets it.

### Arranging the palette

The Judge decides what the palette offers and in what order. **Settings tab →
Game Settings → ACKS II — Extras → Token status palette → Arrange the
palette** opens a window with
the statuses on the palette above the ones off it. Drag a tile to move it, or
onto or off the palette; with a tile focused, the arrow keys, Home, End,
Delete and Enter do the same. Foundry's own statuses and the combat tracker's
marks wait under *Off the palette*, each group with an *Add all*.

![](../releases/v11.2.0/lib-status-palette.png)

*The window as it opens: the statuses on the palette in their order, each with
the controls that move it or take it off, and Save idle until something
changes.*

**New status** makes one of your own from a name and an icon. An Active Effect
dragged onto the window from a character's Effects tab, by its row under
Timers or Modifiers in force, becomes a status that carries that effect's changes
and duration; it acts through Foundry's own effects, and the conditions'
figures are not read for it.

![](../releases/v11.2.0/lib-status-palette-effect.png)

*A timed ward dragged in from a character's Timers row: it lands where it was
dropped, marked as carrying an effect, with the controls to rename or delete
it, and the window says the changes are not saved yet.*

Nothing changes until **Save**. **Reset to default** returns to the list above,
by name, and keeps the statuses you made.

## Macros

The *ACKS Extras Macros* compendium (Compendium Packs sidebar tab) carries:

- **Adjust Hit Points (GM)** opens the hit-point window on the canvas's
  selected tokens, to change their hit points together. The same window is
  the **Adjust hit points** button in the Token controls (scene controls, GM
  only) and opens from a party's sheet.
- **Official Character Sheet (PDF)** opens the official-sheet window
  ([above](#the-official-sheet-pdf)).
