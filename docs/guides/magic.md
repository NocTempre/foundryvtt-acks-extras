# Magic

The spell is a document with structure. Every spell — imported from your
book, dragged from a compendium, or made by hand — opens on the ACKS Spell
sheet.

## The spell sheet

On a spell of your own:

1. Open the **Spell → Overview** tab. Press **Add a list**.
2. Type `Arcane` under **Magic type**. Type `1` under **Level**.
3. Open the **Spell → Kind** tab. Pick **Blast** under **Spell type**. Type `Dim` under **Reversed name**.
4. Open the **Casting → Range** tab. Pick **A distance** under **Shape**. Type `60` under **Distance**. You see **Displayed as: 60**.

   ![](../releases/v2026.11.29/magic.png)

   *A spell's Range tab: its shape and its distance.*

A spell on two lists is offered to both traditions' casters, once. *Range* and
*Duration* are a shape with the value and unit that shape needs. *Reversed name*
is what a reversible spell becomes; a reverse kept as a document of its own is
held under *Reverse of*, where its name opens it. A spell that takes creatures has
*Plus, per step* and *Step, in caster levels* under the target's *Number*, and a
*Target range* in feet; a blank adds nothing, and a blank range is the spell's
own. An invocation also has a *Corruption* choice (None, Creates or Souls)
naming the imported multiplier its cast uses; blank reads as None. A spell read by the generic scan
carries an *Unaudited* mark until checked: the printed text is authoritative.

**Description** is the system's own tab. Its level, class, range, duration and
save strings follow the fields above, and one typed by hand stays until the
field beneath it changes.

### Add an effect row

**Mechanics** holds the rows a cast reads: a summoning row calls creatures, and
the others are rolled and written onto the targets from the cast card. The
system's Active Effects stand beside them. A row says what it does, whom it applies
to and its value, flat or per level.

On the same sheet:

1. Open the **Effects → Mechanics** tab. Press **Add an effect**. Pick **Light** under **Kind**.
2. Open the **Amount** tab. Type `35` under **Bright radius**. Press **Close Window**.

A **Light** row's radii, in feet, are blank until typed from your book; the page
is a link under them. Casting puts a light of that reach on the caster, or the recipient
the row names, for the spell's duration, and the party sheet's Gear tab lists it.
A blank radius sheds nothing at that level.

## Casting

### Cast a spell

The **Magic** group of a character has a tab for each list the class casts from
(**Spells** where it names none), in the color of its kind of magic, with a pick of spell levels beside the heading. The slots stand on the
[resource board](character-sheet.md#the-resource-board), as the imported class progression gives them (RR §V.1,
Castings per Day).

On the sheet of Marcus, a caster of your own holding the Ember spell with its
light row:

1. Open the **Magic → Spells** tab. Press **Cast** on **Ember**. The chat shows **Ember**.

A click casts with every value worked out. It asks only for a choice the cast
cannot go without: a target, an option, a creature, a weapon where the target
carries several, or a caster level no class gives. A right click on Cast opens
the whole window, with *Cast once*, which stores nothing, and *Save changes*,
which keeps the values on that spell for later clicks and does not cast. *Clear
saved* goes back to the worked-out ones.

The window's head names the spell, the caster and the caster level with
where it came from; a reversible spell has a *Form* switch. *Situational save
modifier* is added to every target's save, and *Added to damage and healing* to
what the cast rolls. *Targets* lists your targeted tokens,
counted against what the spell takes, each with its distance and a mark beyond
range; an actor or token dropped on it, or *Add my token*, changes the list. A
spell with no slot left, on no list the caster casts from, kept in the spell book
only, with an attack throw and several targets, or a caster whose conditions stop
casting, blocks a Player with the reason and warns a Judge, who may cast anyway.

The card has a row for each effect row and, for each target, its save, result and
state: *Applied*, *Pending*, *Missed*, *Awaiting throw* or *For the Judge*.
**Apply to my targets** writes the rolled rows onto your targeted tokens;
**Amount** types a figure over the one rolled or applied, and the hit points
follow it. **Throw** rolls an attack (a right click opens its window first), **Save** and **Roll** answer a row that recurs each
round, and **Undo** takes an entry back. A seat writes its own targets and the
Judge's client the rest, checking the entry against the spell first. A figure on the card has a tooltip with every step from
the rolled amount to the hit points written.

### Repertoire

A list's tab shows every spell by level and then by name, or the one level pressed beside them, and *All levels*
brings them back. The corners of a spell's picture carry its type and its level.

Where a list's caster chooses a repertoire, *Repertoire* reads the spells in it against its places (RR §V.3, Spell
Repertoires); the tooltip names the slots and Intellect bonus the places come
from. An excess shows in the warning colour and nothing refuses it. The
bookmark on a spell's row, in edit mode, keeps it in the spell book only: the spell stands
under *Spell book*, leaves the count, and Cast blocks a Player and warns a Judge. Pressing it
again puts the spell back. A prayerful list has neither count nor bookmark.

**The mark on a spell's row** says how it is known, and a press opens it: the spell book with its
formula and the pages it fills there, the deity a prayed list is prayed to, or who gave it. Orange
says the book was left behind or lost, and that spell alone can then fail when cast (RR p. 181; its
switch is with the other automations). A right click sets any of it by hand. In edit mode the deity
goes in the socket over a prayed list: any faction, or a new one of the kind Deity.

**A spell with a reversed form** is two spells to a caster who studies or is born with magic: each form known
takes a place in the repertoire (RR p. 183, JJ p. 378). A spell nobody marked is known in its normal form. A right click on
its mark sets this under *Form known*, and the line beside the spell's name then says so. The cast window opens on the form that is known. The
other one warns, there and on the card, and still casts. A prayed list knows both forms and asks for neither. The switch is
*Count each form of a reversible spell*, with the other automations.

A spell on two of the class's lists is held for each apart. One dropped on a list's tab is learned there; in
edit mode the round arrows on its row send it to the other list, and the cross takes it off this one. **Cast from** in the cast
window says which list pays. A list's tab also marks the day's study or prayer done or missed; an inherited list asks for none (JJ p. 378).

*Edit*, in the sheet's title bar, shows what sets the Magic tabs up: a new spell, the arrows, the bookmark, the
signatures, the bin, and *Not needed* for a caster with no daily study. A list whose slots come at a later level has its
tab in edit mode alone until then, any spell already on it included. The sheet opens without them.

### Spell signatures

*Spell signature*, on the **Magic → Casting** tab, holds how a caster's magic looks (RR
ch. 5, p. 183): *For every spell*, and *Recognised as*, the order, faith or
person it is known by. In edit mode the pen on a spell's row gives that spell a look of its
own. The cast card shows the look to everyone.

**Recognise** on the card throws for your selected character: Collegiate Wizardry
for an arcane spell, Theology for a divine one, and no throw for a signature of
the character's own *Recognised as*. The eye on *Sensing Power*, on the
**Abilities** tab, lists the arcane spells cast on the scene, as many hours back
as the import gives. A right click on either opens its figures; the Judge's board
for the eye also hides a spell or adds one. A spell cast with no Judge connected
is not recorded.

### Failure throws

A Disfavored caster's prayed spell and a Forgetful caster's studied spell (the
conditions on **Token HUD → Status Effects**) call for a failure throw once the
slot is spent: the card opens with a *Failure throw* row, and a failing result
ends the cast there. The die and band come from your book at import; with none
imported no throw is made, and the row's tooltip names the page. The condition
ends when the Judge toggles it off, and one that came from missed days when that list's day is marked done.

### Invocations

A character whose class casts by gnosis has a list tab with no spell switch and
no pool. An invocation's cast window adds the level (up to the tradition's cap, in
its tooltip), the pace (hasty, regular or methodical), the implement set dropped from the inventory, and a typed situational
modifier. The card posts the throw, the marks and any mishap; the caster's owner
has **Revert** where the throw left marks or a trinket and, where wounds are due, **Mortal Wounds**. A figure not
imported blocks a Player's cast and warns a Judge's.

The gnostic list's own page, under **Magic**, shows stigma against its threshold, corruption with
the wounds due, and the implement sets carried, each stepped by hand by an owner;
**Purify** clears the stigma and posts a card with **Undo**. An item's
**Durability** tab shows its implement set, with **Reset damage**, and offers
**Make an implement set** on gear a gnostic character holds. The portrait frame
darkens in three steps as stigma nears the threshold. Target count and reach
follow the invocation level and the caster-level steps on the spell's sheet: a
token past either blocks a Player's **Apply to my targets** and warns a Judge's.

## Casting a summoning spell

A summoning spell on a character you own asks for the creature and the count from
its own rows where they leave a choice, from the system's sheet button, the Magic tab or a hotbar macro. A
Player's summons calls only a creature that seat can open; another is named by a
neutral label until the Judge gives the Player Observer on it. Each creature's
place is clicked on the map, the slot is spent only after that, and cancelling
spends nothing. The caster carries a record for the spell's imported duration;
when it ends, a chat card counts the creatures still standing, with **Dismiss**.
The character sheet's cast cell and Magic tab show and dismiss them too
([character sheet](character-sheet.md#the-portrait-row)).

For a caster inside a party token ([formation guide](formation.md)), the
creatures join that party as members instead: no token is placed, and the spell's
row counts them. They take the field when a fight deploys the party. A creature
whose control ends hostile leaves and stands beside the party; one that stays is
a member only a Judge dismisses.

In a begun fight, a cast out of the caster's turn is declared: the button reads
**Declare**, the slot is spent at that press, and the creatures are placed on the
caster's turn. A declaration lapses, slot spent, when that turn ends without the
cast or the fight is deleted. A fight has begun once declarations were asked for,
so one left in the **Combat Tracker** tab keeps its casters declaring until it is
ended. A fight with no scene holds the caster too; one on another scene does not. A Judge's cast window
then warns which fight holds the caster and offers **Cast now**, which spends the
slot and places creatures at once with no declaration. A Player has only
**Declare**.

## Magic research

A place's sheet has the research tab: **Work → Research**. The list at its left holds
**Facilities**, where the library, workshop, laboratory and mortuary are typed in gold,
and under it the projects. A click on one opens it beside the list: its figures and
**Finish and throw** on top, and the rest on the pages **Days**, **Components**,
**Costs**, **Subject**, **People** and **Experiment**. A project's researcher is a
character recorded under **Who is here** ([places](location.md#say-who-is-here)).

### Start a project

1. Open the **Work → Research** tab. Press **New project**.
2. Pick **Copying a formula** under **Kind**. Pick **Ember** under **Subject**. Type `1` under **Level of effect**.
3. Press **Start**. You see **Pages to copy**.

**Subject** lists what the people at work carry, then the world's and the library's
documents that suit the kind; dropping one there does the same. A kind that makes a new
thing has **Name of something new** for it. The
project's picture takes the spell, item or creature the work is about. The
costs, or the pages and days, fill in from your book (RR ch. 5 and 8), and each
can be typed over. An item's cost comes from **Design item** on the **Subject** page. A yellow tag
warns of a caster level too low, a facility too small or a repertoire that is
full; it stops only what the page stops for a Player.

| Kind | What a finished project does |
| --- | --- |
| Spell research | writes the spell in the spell book |
| Copying a formula | the same, from a book or scroll at hand, with no throw |
| Practising a spell | puts a spell whose formula is known in the repertoire; done again for a spell already there, gives its other form |
| Item creation | gives the researcher the item |
| Identification | marks the item identified |
| Learning a ritual | puts the ritual in the repertoire |
| Ritual | casts it, then asks where the effect goes |
| Construct design | adds the design to the formulas |
| Construct manufacture, Crossbreeding, Necromancy | makes the creature |
| Reading a treatise | marks the treatise read |

### Keep libraries for members

A place can hold several libraries and workrooms, each with its own value, people and
formulas, beside the one value typed on the research tab, which stays open to all: leave
that one blank where only members may work.

1. Open the **Work → Libraries** tab. Press **Add a room**.
2. Type `Reading room` under **Name**. Type `5000` under **Value (gp)**.
3. Type `1` under **Arcane spells from level**. Type `2` under **To level**.

On the room's **Access** page, membership of the faction that holds the place, a least
caster level and the people under **Always let in** say who may use it. A project reads
the most valuable room its researcher may use; **Worked in** on the project picks
another, such as one fewer people share. A Player who is not let in is refused, and a
Judge is warned.

The room's formulas are every arcane spell your world holds of those levels and types,
and any spell dropped on **Added by hand**. A formula chosen in the **Copy for** socket
on the **Formulas** page starts a copying project, which the research tab then shows.

**Members** at the top of the list shows what the faction asks; the pen changes it. **Pay**
there takes the dues owed from the purse, and a right click pays another sum or marks it
worked off. A finished project's card reminds a member of dues, of the copy owed and of
the faction's share. Nothing is paid by itself, and each reminder is a switch under
**Automations** in the module's settings.

### Work on it and finish

**Pay**, on the **Costs** page, takes the material cost from the researcher's purse; a right click pays
another sum. The **Components** page takes what is dropped on it. **Post days…**, on the **Days**
page, books the days of work, and each is credited once the world's clock has passed it. **Finish and
throw** is live when the work is done: a click throws and posts a card with every
part of the throw, and a right click opens the figures first.

A repertoire with no room shows **Spell it replaces** on the **Subject** page, which takes a spell of that
level, dropped or picked from its list. The spell replaced stays in the spell book. The formulas a
character holds beside their spell books are on the character sheet's
**Magic → Formulas** tab, where a formula found or bought is added by dropping what it makes.

What is filled in for you can be turned off under **Settings tab → Game Settings →
ACKS II — Extras → Automations**.

## Importing your spells

The import reads your Revised Rulebook into one document per printed spell and
sample ritual, in the *Spells* folder of *ACKS Cookbook — Item* (under **From your books**),
stat line on the fields and text closing on its page.

- A book is connected on the **Books** tab of **Manage Imports** (**Settings tab →
  Game Settings → ACKS II — Extras → Manage imports**, or the *Your ACKS Books
  (this seat)* macro), and **Import everything** is on its **Import** tab
  ([importer guide](importer.md)). The macros are under **Compendium Packs →
  ACKS II — Extras → Macros → ACKS Extras Macros**. The spells alone are the *Spells* shelf of the
  **Reimport One Shelf (GM)** macro or of the **Rebuild** tab.
- Running it again doubles nothing, and a printed spell the world lacks lands
  beside the rest.
- *Repair in place* reads the entries again, keeping the cast counter; a
  description you wrote stands until you take the book's in *Your edits and the
  book* ([importer guide](importer.md#repair-in-place)).

Importing a pregenerated character or NPC also imports each spell it names and
puts it on the sheet; one no open book prints is listed as missing in the
biography. Spells import before classes, so starting templates and printed
repertoires find them, and a class's spell picks are held to its repertoire
([classes guide](classes.md#picks-a-character-still-owes)).

## Disabling

The strip removes the spell fields from every spell in the world, keeps the
system's stat-line strings, and ends every cast still on a character or unlinked
token (a sealed door reopens, a held cast posts its end card). The power ledger,
research records and compendium spells stay. It needs the module's code, so it
runs before disabling.

On the Uninstall — Strip Spell Data macro, in **Compendium Packs → ACKS II —
Extras → Macros → ACKS Extras Macros**:

1. You see **Execute Macro**.
