# The character sheet

A character opens on the module's own sheet: the name in the window
header, the portrait with its figures and resources, and tabs organised by what you do at
the table rather than by document type. Which sheet a world opens on is the
Judge's choice ([Appearance](appearance.md#choose-what-the-world-opens-on));
this sheet is the default. It and the system's sheet read and write the same
fields.

## Switch to the system's sheet

Any actor can be moved to another sheet. On a character of your own:

1. Press **Toggle Controls**. Press **Configure Sheet**. You see **This Sheet**.

## Rolls

Every throw is a row, and the whole row is the button. A proficiency or power
that makes no throw is a row too, under **Post to chat**, ending in an eye:
it posts the ability's card, the one the Abilities tab's eye posts. For an
ability, a row's pin is its own favourite star. A row rolls at once, and a right
click opens its figures first
([Proficiencies and powers](abilities.md#roll-a-throw)). Two differ: a click on
an attack opens the attack window, and one on Morale its page. In a fight the
Combat Tracker rolls initiative, and its row there takes a typed result. The
figure a surprise or initiative row adds is set on the **Rolls → Throws** tab under **Roll
modifiers**, which [Edit](#stats) brings, or by an Active Effect.

**Listen and Search always roll blind** (RR 265), from this sheet, the
system's and the Follower Card alike. A player's card goes to the Judge with
its result, and the player sees only that the throw was made; a Judge's own
throw is whispered to that Judge. The board offers no choice of who sees the
roll; **Reveal To Everyone**, on the card's right-click menu in the chat log,
shows the table a throw once it is made. Every seat also reads a public line
with the character's name, the throw and "Rolled for the Judges.", with no
figure and no result; a character no player owns announces nothing. A class's
own Searching or Listening ability is a proficiency throw, seen by whoever
that throw's edit window names.

On a character of your own:

1. Open the **Rolls** tab. You see **Listen**.

   ![](../releases/v2026.11.14/character-sheet.png)

   *A character at the table: the row
   beside the portrait, and the Rolls tab with every throw a row of its own.*

2. Right-click **Listen**. You see **Roll once**.

   ![](../releases/v10.2.0/character-sheet-blind-throw.png)

   *The Listen throw's board on a player's seat: its figures, and nothing that
   chooses who sees the roll.*

## The portrait row

The XP bar on the Class tab goes gold when the threshold is reached and reads
*Level up*; the tab goes gold with it and carries the wizard.

Beside the portrait stand the five saves and Influence. A save cell shows its
glyph; the target is in its tooltip and on Rolls. A condition that
a save clears rides on that cell — its image, its clock, the save's glyph in
the corner — and a modifier in force on the save colours it with the number.
Clicking rolls the save. A press on the portrait opens it large.

Next to them: hit points, the fill being the fraction
(red at zero, where a click opens Mortal Wounds); armour class inside the
shield, the shirt or a dashed box, cycling with the shield, without it and
unarmoured on click; movement for the mode you are in, amber or red when the
load slows you, with a menu of the six modes; the grip, two hands open or
clenched, joined on one haft for a two-handed weapon, with the cleave count
beside them and a menu to draw, sheathe, change grip or switch
[weapon sets](equipment.md#weapon-sets); and
the party: how many of the character's henchmen are on the scene, with an
asterisk for each summon present (`1**` is one henchman and two summons),
red while a henchman is down with a calamity pending. A click on it lists who is
here, where a pick selects the token and the owner can open the roster.
When the character marches in a formation that is on the scene, the cell is
the formation and opens the party sheet.

A character that holds a spell has one more column: the
wand's cast menu, where an owner can also release a creature bound to the
character by hand, over the newest active casts, each
filled to the time it has left, with a `+n` for the casts that did not fit.

## The resource board

The rest of the row, on every tab, is what the character uses up. Each cell
shows what is left, and one that has a most is filled to it.

- **Slots** — a row for each list cast from, a cell for each spell level. A
  press opens the list at that level. A list cast from points has one cell,
  which names what a spell of each level costs when pointed at.
- **Supplies** — food and water in days, with *Hungry* and its like in the
  word's place once a body goes without; what you see by, a burning source with
  the turns it has left, with a menu to light, douse, shutter or ready a torch;
  then torches, oil, ammunition and whatever else you count. A press opens
  Equipment.
- **Powers** — each ability with a number of uses, and fate points where the
  world plays with them. A press opens Abilities. With two lists or more they
  share the Supplies row.

A right click on a cell sets its figure by hand, or for food and water how the
character is; its **Keep on the folded card** box stars it. While **Edit** is on, a press on a
counted thing takes it off the board, and the empty socket takes an item or an
ability, dropped or picked. What is put there comes before the board's own picks.

### Choose what the board counts

On the sheet of Marcus, a character of your own carrying rope:

1. Press **Edit**. Press **Count a thing or a power**. Press **Rope**.

## Folding

A folded sheet is the table card: the band, the portrait, its figures and, along
the bottom, the starred rolls, timers and counts. The fold is remembered per
user, so an observer can fold a sheet they cannot edit.

1. Open the **Rolls** tab. Press **Pin to the folded card** on **Listen**.
2. Press **Open — click to fold to the table card**. You see **Listen**.

   ![](../releases/v6.4.0/character-sheet-folded.png)

   *The folded card, with the throw pinned to it.*

3. Press **Folded — click to open the sheet**.

## Equipment

The Load bar's fill is the burden you move under. Where worn gear relieves part
of what you carry — an adventurer's harness, a slung shield, worn clothing — a
dashed phantom runs on from the fill to your true weight. A weapon held in both
hands spans Main hand and Off hand as one row. The count on a place is magic
items against the form's allowance or armour and weapons against the one place,
whichever is larger, and clothing takes no room. Dropping a thing on a place
wears or draws it, on a container stores it, and on the right column takes it
off or out.

A wielded weapon's d20 button opens the Attack Throw dialog on the token you
have targeted. The tooltip on the button, or on the damage line under the
weapon's name, lists the modifiers the roll would carry, each by what it comes
from; a bonus that applies only in some case is listed apart and not counted.
The dialog's *Direction* row opens on Flank / Rear for a melee attack when the
map puts the attacker at the target's flank or rear and something holds the
target's facing (another opponent already engaging it, a hidden or sneaking
attacker, a blinded or deafened target). A line under it says how the side is
achieved, or that the attack is Front and why; a missile or thrown attack is
never picked, and a hex grid is not read. Your own pick stays yours, and a
target already vulnerable is not picked. The *Pick it for me* box under the
line switches the pick off and on for you, and is also **Settings tab → Game
Settings → ACKS II — Extras → Pick Flank / Rear for me in the attack dialog**.
**Read the attack's side from the map**, in the same place, is the Judge's
switch for every seat. Targeting another token reopens the dialog on it with
what you had set; clearing the target leaves it where it is. A direction picked
by hand against a vulnerable target takes the larger of the two figures, not
both. The Influence dialog follows the targeted token the same way.

### Set a pack down and take from it

A container set down is on the ground: anyone standing at it can take from it,
and it stays when you move on. **Kept elsewhere** lists it as "On the ground ·
\<name>" with an **At risk** tag, and someone else standing there sees it too.
You take your own goods from anywhere, and anyone else's only where you stand.
What you take lands loose, a container with what is in it; a stack's number box
left blank takes the lot. Picked up, the pack returns where it was worn.
**Open** shows only to a seat with Observer on the pile. An owner sets down a
container carried at the top level (one inside another goes down with it), never
from an unlinked token's actor. With a character of your own on the scene,
carrying a **Backpack**:

1. Open the **Gear → Equipment** tab. Press **Edit**. Press **Annotate gear**.
2. Open the **Items** sidebar tab. Drag **Coil of rope** from the sidebar onto the window. Drag **Coil of rope** onto **Backpack**.
3. Press **Set this container and everything in it down where you stand** on **Backpack**. You see **At risk**.

   ![](../releases/v7.0.0/character-sheet-load.png)

   *The Equipment tab with the pack set down: what it holds is at risk.*

4. Press **Show what is in the pile** on **Backpack**. Press **Take** on **Coil of rope**.
5. Press **Pick everything up, carried** on **Backpack**.

### Mount an animal

The **Mount** line names what you ride and what it is bearing. An animal dropped
anywhere on the sheet is mounted, as is a monster dropped on that line
([mounts](vehicles.md#mounts-and-animals-in-harness)). With a monster of your
own in place of Bess:

1. Open the **Gear → Equipment** tab. Open the **Actors** sidebar tab. Drag **Bess** from the sidebar onto **Mount**.
   You see **Bess**.

   ![](../releases/v11.1.0/character-sheet-mount.png)

   *The Equipment tab after an animal was dropped on it: the Mount line names
   it, with the controls to dismount and to open it.*

2. Press **Dismount**.

A dropped bundle — a kit from the Items directory, a class template's package —
brings its goods, each row as the items it names. A stack you already carry is
topped up when the arriving goods are identical to it; anything else arrives as
a stack of its own. A row whose item is gone is filled from the library item of
the same name and type; one that still finds nothing is named in a warning, and
the rest arrive.

### Coin and stacks

A coin row shows how many there are, with what they are worth and what they
weigh beneath. Your purse counts toward your load to the coin: its sheet states
how many of that coin make a stone, and the Judge can set a rate of the coin's
own there. Part of a purse, or of any stack that is not worn, divides off into a
pile of its own. A pile dropped on another row of the same thing joins it again;
coin and gear dropped on the sheet of another character, creature or hireling
are handed over whole, never copied, and join the pile they match there. You
must own both sheets. With ten gold of your own:

1. Open the **Gear → Equipment** tab. Press **Divide the stack** on **Gold**.
2. Type `4` under **How many to take off, of 10**. Press **Divide the stack**.

   ![](../releases/v10.0.0/character-sheet-coin.png)

   *A purse, a pile of gold divided off with the scissors.*

### Where coin is paid from, and where it lands

Coin is kept in stores: what you carry loose, each container you carry, and
each place keeping coin for you — a vault, a bank, a market's strongroom.
**Gear → Purse** states what is on hand and what is kept elsewhere, and
offers two choices once there is more than one store.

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

The same choices sit under the Money header of the system's own sheet, on a
hireling's card and on a hired unit's sheet. Where one store holds the same coin
in more than one row, they can be folded into one. With the two piles above:

1. Open the **Gear → Purse** tab. Press **Gather coin**.

   ![](../releases/v10.1.0/character-sheet-coin.png)

   *The Purse tab, stating what is on hand.*

A payment, a deposit or a withdrawal that touches a place your seat cannot
write to — a bank the Judge runs, an abbey you left your gold at — is carried
out by the Judge's seat on your behalf. With no Judge connected it is refused
and says so; nothing is taken.

## Stats

What is not a throw. The throw targets that Rolls reads out are set on a tab
beside it, **Throws**, which shows while Edit is on. The targets are numbers a
roll must meet; the four under **Roll modifiers** are added to a roll.
The field holds the stored figure, and the note beside its label gives the total
Rolls adds. An item or ability changes Avoid Surprise through an Active Effect
on `system.surprise.avoidsurprise`.

**Morale** is one of those targets on a hireling and on a character no player
owns — an NPC the Judge built as a character — and Rolls lists its roll. The
sheet of a player's own character shows no Morale (RR ch. 6, Morale).

The sheet opens for play: figures read as words, and what sets the character up
stays out of the way on every tab. **Edit**, in the title bar, brings the typed
scores and figures, the training, the class, and what adds or deletes an ability,
an effect, gear or a regard. A new character shows **Generate scores** and
**Choose class** without it.

Every field you can type into holds the figure you typed — the stored value,
never the sum an effect makes of it. Where an effect changes a field (a
proficiency, an item, an effect written by hand) the field is marked, and
hovering it names the figure in force. That is why an AC modifier of 0 can sit
beside an AC that shows the effect applied: the modifier is yours, the AC is
the sheet's arithmetic. The system's own character and monster sheets do the
same, with the field underlined.

**Training** is where a character's combat training is read, and set while Edit is on. A pill's
tooltip says where the training came from when it was not the class.

### Edit the training

While Edit is on, a pill grants or withdraws a weapon, a group, a style, an armour rung
(it sets the ceiling, and the ceiling pressed again clears it) or the shield
(the Weapon & Shield style). A pill that another source lit refuses and names
the source. A dot marks a pill moved off what the class prints, and **Reset to
class** puts that back. A character with no class gets a *Training, by hand*
effect on the first edit, which applying a class later replaces.

1. Open the **Rolls → Training** tab. Press **Edit**.
2. Press **Weapon & Shield**.

   ![](../releases/v6.5.0/character-sheet-stats.png)

   *The training as it was left.*

## Class, Magic, Followers, Notes, Effects

1. Open the **Class** tab. You see **Choose class**.

   ![](../releases/v6.4.0/character-sheet-class.png)

   *The Class tab of a character with no class yet.*

While the XP bar is full, Class shows what the next level changes, grants and
asks. Magic appears for a caster, a gnostic invoker included
([casting](magic.md#casting)). A Secret block in the notes or in the biography
is read by the Judge only
([The item sheet](equipment.md#the-item-sheet), Hidden text).

Under the prose, the Notes tab shows who thinks what of the character:
organisations that hold something about them, people, animals and troops. Each
row's arrow opens what its figure is made of, a picture opens that sheet, and a
name opens the stored attitude. An ability that sways a group is named beside
its heading. For troops the filled step is the score that lasts, and an outlined
one is in force only for now, such as after an inspection. A player sees only
what Foundry shows them, and never a row the Judge marked hidden.

The Effects tab's **From items** lists what the items you hold bring, each with
a switch to turn it off. A star on any row keeps it on the folded card.

## Homeland, size and age

The tags' window, in the title bar's menu while **Edit** is on, holds, beyond alignment, title and age:

- **Homeland** — *People* lists the peoples your world imported
  ([Rules tables](importer.md#rules-tables)); *Place* is any text.
- **Size and weight** — a weight outside the chosen size's band warns and is
  saved anyway. The bands read from your Revised Rulebook (RR p. 20).
- **Age** — *Race* is the Character Aging row read (RR p. 19; blank takes the
  class's race, else human); a blank *Birthday* means the clock never ages the
  character.

### State alignment and homeland

1. Press **Edit**. Press **Toggle Controls**. Press **Edit alignment, title, age, fate points, homeland, size and weight**.
2. Type `Neutral` under **Alignment**. Type `Reed village` under **Place**. Press **Save**.
3. Open the **Notes** tab. You see **Reed village**.

Each tag at the head of the Notes tab says in its tooltip where its figure came from;
weight shows dashed, the imported man-sized body weight, until one is stated.

**Starting age.** Import Everything writes each class's starting-age formula
(RR p. 19). The class box of the Scores Generator states it and, on apply, rolls
it, sets the age and posts the roll to chat; in Edit Tags the die beside *Age*
rolls it into the box. A character whose age was rolled at creation takes
today's date as its birthday.

### Give a class a starting age

A class the import did not reach takes a formula by hand. On the class's sheet:

1. Open the **Overview** tab. Type `3d6` under **Starting age**.

**The age effect.** With the age tables imported, Effects tab → Managed by the
module holds one effect, "Age: …", adding the age adjustments to the
scores in force; a score never falls below its class's requirement or the
imported floor, and the tooltip names the bound that held one. It is rewritten
when Edit Tags, chargen or the system sheet changes the age or race, or when
you press the age tag on the Notes tab, which is dashed while the effect is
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
read as the first such day from today), standing until the save is answered; a
blank month goes back to the rolled date.

**Homeland language.** A human whose homeland people is paired with a language
gains that language item, spending one pick of the class's languages, when the
class is applied and when Edit Tags changes the people. The Abilities tab lists
it with the line "Homeland" and its people; the homeland tag's tooltip names it.
The Judge's pairings are under Settings tab → Game Settings → ACKS II — Extras →
Homeland languages → **Pair languages**: a row per imported people, with a
*State* of imported, not paired, not found or override, and **Save** keeps only
the changed rows. A world that imported before this reads the pairings after
[Manage Imports](importer.md) → Rebuild tab → Rules tables → Every rules table.

## Held creatures: escape

A character held by Grabbed, Restrained, Webbed or Wrestled has a press for each
way out, one cause at a time (two webs are two rows); a success ends that cause
alone. Each press is on the cause's row in Effects tab → "Riding on a save", in
the Escape group of the Rolls tab, and in the menu of the portrait row's Paralysis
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

**Free**, on a character's **Rolls** tab, a monster's **Attacks** tab or a
Follower Card's title band, opens Cut and Burn for each web on a creature you target. The attack is
the freer's own, you need not own the webbed creature, and the Judge's client
writes the result; a burn from outside needs the fire's figures imported.
A freer whose conditions rule its attack out is refused on a Player's seat with a
notice naming them; on a Judge's seat the press goes ahead.

## Wounds and scars

A core Mortal Wounds or Tampering with Mortality result card in the Chat sidebar
offers **Record wound on** the character it speaks for, which writes a permanent
wound effect carrying core's result text. Deleting a wound asks first and cites
RR p. 517. "Scarring: Notable" or "Scarring: Gruesome" is held as one effect
under Managed by the module once the recorded wounds not suppressed add up to it
and the scarring row is imported (RR p. 517); a hand cannot delete it. Its
intimidation bonus reaches an influence reaction roll made with the intimidation
tone and its penalty the other two tones; the impersonation figure waits on the
Disguise throw's box ([below](#disguise)).

### Record a wound by hand

1. Open the **Rolls → Effects** tab. Press **Edit**. Press **Add wound**.
2. Open the **Duration** tab. Press **Close Window**.
3. Pick **Notable** under **Scar tier**. Press **Suppress this wound's effects** on **Wound**. You see **Suppressed**.

   ![](../releases/v6.5.0/character-sheet-effects.png)

   *The Effects tab with a wound whose effects are suppressed.*

4. Press **Delete** on **Wound**. Press **Yes**. You see **Add wound**.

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
- **Loyalty** — for a henchman with an employer, a picked kind and **Record**
  write the roster's loyalty entry once; deleting a mortal wound
  compensates it.

## Disguise

A person can wear another name and face. The **Disguise** tab is in the
character sheet's Notes group and the monster sheet's Lore group. A
**Disguise** chip (a mask) in the Follower Card's title band opens it.

1. Open the **Notes → Disguise** tab. Tick **A persona**.
2. Type `Old Peg` under **Name**. Press **Put on**. You see **Make the disguise**.

   ![](../releases/v11.10.0/character-sheet-notes.png)

   *The Disguise tab with a persona put on.*

3. Press **Take off**. You see **Put on**.
4. Tick **A real person**.

*A real person* is for a particular person's face. An actor dropped on the
section gives its name and picture and marks a real person.

While a mask is worn the band shows the true name, read-only, to the person's
owners and the Judge. **Make the disguise** rolls the Disguise throw, whispers
the result to the wearer's owners and the Judges, and the section's tag says
whether it convinces (on a player's seat a secret result reads *Made*). A
Judge's **Test an observer**, with an actor dropped or one token controlled,
rolls that observer's throw to see through the mask, out of the players' sight;
a success takes the mask off and tells the observer's and wearer's owners.

The Disguise throw's board (a right click on the throw's button on the Abilities
tab, or on its row on the Rolls tab) offers *Persona*, *Other sex*, *Other race* and *Other age*,
*Persona* ticked by a worn persona, and an *Impersonating* box above the
modifier, ticked by a real person's face and locked on a player's
seat. Its hint names each part of a recorded effect that waits on the box, such
as a scarring standing's. Ticked at a notable standing, the throw takes the
scarring figure and the card lists it; at a gruesome one a player's throw is
refused with a notice and posts nothing, and a Judge's posts with a warning. A
click rolls with the box as it would open. The throw arrives with Import
Everything (RR p. 109).

## The official sheet (PDF)

A character kept on the official fillable character sheet comes into Foundry
from the PDF itself, and goes back out into the blank sheet. You need the
fillable edition; a printed or flattened sheet has nothing to read and is
refused.

### Open the official sheet window

The *Official Character Sheet (PDF)* macro in the *ACKS Extras Macros*
compendium opens it too, on your selected token's character, or your own.

1. Press **Toggle Controls**. Press **Official sheet (PDF)**. You see **Export**.

   ![](../releases/v11.3.0/character-sheet-pdf-export.png)

   *A character's own window for the official sheet.*

### Make a character from a sheet

Anyone allowed to create characters can start one from a filled sheet.

1. Open the **Actors** sidebar tab. You see **Import sheet**.

### Importing

- Before anything is written, the window says what it found: the class and
  level, and how many of the proficiencies, languages and spells this world
  holds. **Import** writes it.
- Where the sheet lists henchmen your roster lacks and you may create
  characters, **Create the henchmen the roster does not hold** makes them;
  otherwise they are written into the notes.
- On a Judge's seat, when the sheet carries a domain page and this world has the
  domain actor type (the `acks-domains` module), **Write the domain page into the
  character's domain** is ticked by default: the page is written into the domain
  the character rules, making one if none answers. Unticked, or imported from a
  player's seat, the page stays in the character's notes.

The report says what was written and what was added, and lists two more
things (and a third, **Hands**, when the sheet puts more in hand than the
character has hands, explained under *Where gear goes* below):

- **To check**: where the sheet and the character disagree. Nothing in this
  list was written. A value the class decides (saves, the attack throw) has
  **Keep sheet value** for a house ruling. A value with the wand mark is set by
  an Active Effect, and writing it would count the effect twice. The rest the
  character works out for itself, so its cause is where it is fixed.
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
name, which must be on the character, so the backpack itself is listed on the
back. A weapon at the belt or on the back is carried, not drawn. Hidden items
are carried and named in the notes. The import does not raise "Not enough
hands" notifications while it places gear. Where the sheet asks for more hands
than the character has, the report's **Hands** section lists what was carried
instead: the sheet's lists are kept in the sheet's order until the hands are
full, then whatever was held before and the sheet did not place.

**Exporting.** Export writes into the official sheet from **Your Books**, the
same window your rulebooks are connected in (the *Your ACKS Books (this seat)*
macro opens it; [connecting a book](importer.md#connect)). The sheet has its
own row there. **Add to server**, on the Judge's seat, puts the fillable blank
on the server once, and every seat opens it on joining, players included: its
journal in the *Your Books* folder is shared with them, and removing their
access on that journal keeps them from it. A player can still connect a copy of
their own on the sheet's row. The export section's **Your Books** button opens
that window.

**Export** downloads the filled sheet. It shows the character as it stands,
effects included. What only the sheet held, such as the domain page and the
ticks, comes from the last import. A list longer than the sheet's rows is cut,
and the window names what was left off.

## Conditions

The status palette on a token is the ACKS II conditions (RR Appendix B) and
the states a combatant declares or takes up in a round (RR 291-303: Readied,
Delayed, Casting, Defending, Countercharging, Cover (waist-high or chest-high), Retreating,
Withdrawing), in place of Foundry's generic list. A click puts one on the
creature and a second takes it off; the icon's tooltip names it.

With a token's status palette open on the map:

1. The map shows **Marcus**.

   ![](../releases/v11.2.0/lib-conditions.png)

   *A token's status palette: the ACKS II conditions and the states of a round.*

2. Open the **Combat Encounters** sidebar tab. You see **Bog runner**.

   ![](../releases/v11.2.0/lib-conditions-tracker.png)

   *The tracker, where each combatant's conditions show beside its name.*

A condition is read by every roll it bears on — the creature's attack throws
and damage, its saving throws, its proficiency and adventuring throws, its
morale, surprise and speed — and by attacks made against it. What it changed
is named where the roll is shown: a term on the attack card, a row on the
[Combat Morale page](influence.md#combat-morale), a notice beside any other
roll. A condition that bears on a roll only in a circumstance the roll does not
state is told to you with its figure and left for you to add.

The figures are your book's, and arrive with the rules tables from your Revised
Rulebook ([importing from your books](importer.md)); until then a condition can
be set and lifted, nothing is applied, and you are told so.

The combat tracker lifts a condition that ends with the creature's turn when
that turn begins, and one that ends with the fight when the combat is deleted.
A round begins once its initiative is rolled: while the tracker waits on the
roll, nothing is lifted. If you play a round without rolling, it begins when
you move the tracker on.

A Defending mark put on an ally during its defender's turn is the defender's: it
is lifted when the defender's turn comes again, and it is the defender's
declared spell that stands it down. Readied and Casting are also taken off by
damage and by a failed saving throw, and Readied when the creature's token moves
while another combatant acts (RR 293-295). Whoever caused the loss is told, and
one click on the palette puts the state back.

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
the portrait row is lit, with a tower in its corner and the melee Armor Class
bonus beside it as "+N"; its tooltip adds the bonus for each kind of attack and
the Blast save that apply (RR 294). A thrown or missile bonus and the save count
only for a character holding a shield, and with the Defend figures not imported
the tower shows with no number. The tower status on the token's right-click
palette sets it.

### Arranging the palette

The Judge decides what the palette offers and in what order. A tile is dragged,
or moved with the arrow keys, Home, End, Delete and Enter; Foundry's own
statuses and the combat tracker's marks wait under *Off the palette*. Nothing
changes until **Save**, and **Reset to default** keeps the statuses you made.

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Press **Arrange the palette**.

   ![](../releases/v11.2.0/lib-status-palette.png)

   *The window as it opens: the statuses on the palette in their order, each
   with the controls that move it or take it off.*

3. Press **New status**. Type `Marsh fever` under **Name**. Press **Keep**.
4. Press **Save**. You see **Marsh fever**.

An Active Effect dragged onto the window from a character's Effects tab, by its
row under Timers or Modifiers in force, becomes a status that carries that
effect's changes and duration; it acts through Foundry's own effects, and the
conditions' figures are not read for it.

## Macros

The *ACKS Extras Macros* compendium (Compendium Packs sidebar tab) carries:

- **Adjust Hit Points (GM)** opens the hit-point window on the canvas's
  selected tokens, to change their hit points together. The same window is
  the **Adjust hit points** button in the Token controls (scene controls, GM
  only) and opens from a party's sheet.
- **Official Character Sheet (PDF)** opens the official-sheet window
  ([above](#the-official-sheet-pdf)).
