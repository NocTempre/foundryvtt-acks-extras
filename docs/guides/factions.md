# Factions, standing and status

A **faction** is an organisation the party has dealings with: a guild, a
temple, a syndicate, a noble house, the watch. It is an actor like any other,
so it has a sheet, a token, a place in a folder, and a name the reaction roller
can aim at. What it adds is a **ledger**: how this organisation stands toward a
party or a character, in figures the Judge writes.

Nothing on the ledger is a score the book prints. The module keeps the rows,
adds them up, and carries the total to the places it matters; what a favour is
worth is yours to say.

![](../releases/v8.0.0/factions.png)

*A guild's ledger: a favour owed to the party, an offence held against one of
its members, and the running total for each above the rows.*

## Make a faction

Actors sidebar → **Create Actor** → type **Faction**.

**Overview** says what the organisation is and what it holds.

- **Kind** — guild, temple, syndicate, noble house, watch, merchant house or
  other. It is a label, with one exception described under *Legal authority*
  below.
- **Seat** — the place it is found at. Drag a place onto the sheet; the first
  one you drop takes the empty seat.
- **Places** — the other roofs it is behind: a chapter hall, a front, a
  safehouse. Once there is a seat, every further place you drop lands here.
  Type what it is beside the name; the eye hides one from players, and ×
  strikes it off. Dropping a place on the **Seat** row moves the seat instead.
- **Leader** — drag an actor onto the leader row.
- **Part of** — the organisation this one belongs to. Drag a faction onto the
  sheet while Overview or Members is showing, or pick one. A faction cannot be
  put above one it already answers to.
- **Quarters it controls** — pick a district and press **Control**. The list
  offers every Region marked as a district on any scene
  ([streets and quarters](formation.md#streets-and-quarters)); × releases one.

**Members** is the roster. Drag actors onto the sheet to enrol them; the eye
hides a member from players, and × strikes one off. The count in the header
counts a group's whole stack.

Beneath the roster, **Strength** counts the people nobody names: a column per
heading (a class, an order, a troop type), a row per level or per kind of row,
a count in each cell, and a revenue where a row has one. Add columns and rows
with the buttons, type into any cell, and drop a row or column with its ×; the
total row and the shield count in the header are worked out for you. **Hide
from players** hides the whole table. A faction imported from a book whose
page prints its strength arrives with the table filled and the page noted
beneath it.

![](../releases/v2026.11.14/factions.png)

**Notes** has a shared page and a private one only the Judge can read.

### Taking rows off the Org chart

The faction sheet's **Org chart** tab lists the faction's units. Press a card's pen, and the form's foot offers two
ways to take a row off:

- **Remove from chart** (✕) takes off only that row and deletes nothing. The rows beneath it move up a level.
- **Delete…** (the trash can) deletes the row, the rows beneath it and their groups. Its warning has one tick,
  on by default, that also deletes the leaders linked to those rows. Leaders you may not delete are listed as
  staying. Delete is not offered on a row that holds the sheet's own group.

After every Delete, a strip at the top of the tab offers **Undo** until you reload the page.

A card's **Out at** line, and **Recall**, leave out a place whose roster marks the
group hidden when a player reads them; the Judge sees and recalls every place.

Tick **Don't warn me before a Delete again** and later Deletes act at once, applying the tick as you left it. Turn
the warning back on at Settings tab → Game Settings → ACKS II — Extras → **Warn before deleting chart rows**.

### Rolling a row's bodies again

Open the Actors sidebar tab, a faction, its Org chart tab, press a card's pen, and look beside **Bodies** in the form. Where the row's bodies were rolled from dice, a dice button is drawn there. Press it to throw those dice again: the total becomes the row's bodies, and the card stops reading **set by hand**. Hover the Bodies field, or the count on the card, to see the dice and the total thrown. Bodies already on a map stay as they are; the Judges are told so. A row that was never rolled and one whose bodies are a fixed figure show no dice button. Anything else you have typed in the form and not saved stays typed; the press saves only the count. You need to own the row's group and the faction.

### Joining a group under a row

Open the Actors sidebar tab, a group, its **Faction** line, and press **Join a faction…**. Pick the faction, then use the **Under** select to pick where the group's top row goes. **At the top** makes it a top row of the faction's chart. Under lists the faction's rows, a nested row indented under its parent; pick one to nest the group beneath it, and the group's own rows come with it. Change the faction and Under shows that faction's rows. A row the Judge has hidden is not listed to a player. **Cancel** closes the picker and joins nothing.

### Giving a row an officer

Open the Actors sidebar tab, a faction, its Org chart tab, press a card's pen, and look at the officer line in the form. Where the row can offer **+ Make the …** it offers that. Where it cannot (a part of a village, for one), the line offers **＋ Officer**: it makes one actor, a copy of the creature the row's group holds where there is one and otherwise a blank actor, named by the row, and sets it as the row's officer. On any row, drag an actor from the Actors sidebar tab onto the officer line: it becomes the row's officer, and the one it replaces stays in the world, unlinked. While you drag, the line shows a dashed outline and names the actor. Only a character or a creature is taken; any other actor dropped there (a group, a faction, a place, a party, a domain) does nothing. A press or a drop clears the morale figure that **+ Make the …** recorded for the officer it made; the module has no field for that figure, and the unit's own morale stays the **Morale** field on the group's sheet (open it with the card's **Open**). You need to own the row's group (and to be allowed to create actors, for the button).

## Who deals with whom

**Relations** is what this organisation thinks of the others. Pick one in the
picker and press **Add**, or drag a faction onto the tab, then set the
**stance** — allied, friendly, neutral, rival or hostile — and write a line
about what lies between them. The eye hides a row from players; × drops it.

A stance is a word, not a number. It says nothing about the dice, and nothing
adds it to a throw; what a feud costs is a ledger row, below.

Each side keeps its own row. A guild that believes the syndicate is friendly
while the syndicate has it down as prey is two rows that disagree, and that is
the point. **How others regard it** underneath is the other side of the book,
read here and written on their sheets. **The party and its members** is the
ledger's running total for every subject it names, so one tab tells you where
this organisation stands with another organisation, with a character and with
the party at once.

Only the Judge writes relations and places. Players who can open the sheet read
them, and never see a row marked hidden.

## Keep the ledger

On **Standing**, press **Record standing** and say:

- **About** — everyone, one party, one character, or another organisation.
- **Standing** — a signed number. Yours.
- **Source** — favour, offence, crime, wanted, or the Judge's word.
- **Reason** — what happened, for the next time you read the row.

Dragging an actor or a faction onto the Standing tab opens the same prompt
already about them. Rows are stamped with the day they were written. The rows
about one subject add up, and the totals sit above the ledger; × strikes a row.

A row about a party counts for every member of it, a row about a character
counts for that character alone, and a row about an organisation counts for
everyone on its roster — which is how a feud between two houses reaches the
guildsman standing in front of you. Players who can open the sheet can read the
ledger and cannot write to it.

## What standing does

**It prices the reception.** When a character rolls a reaction, the roller
lists **Standing with** each organisation that has a say, with the ledger's
total for that character and their party:

- the organisation itself, when it is the target;
- every organisation the target is a member of;
- every organisation controlling the quarter the party stands in, whoever the
  target is.

These add to the district's own figure and to each other, each organisation
once. Rolls that are not a reception — loyalty, morale, obedience — are left
alone.

When an organisation across the table has written down what it thinks of one
the speaker belongs to, and that stance is anything but neutral, the roller
says so — *<Syndicate> regards <Guild> as Hostile* — with no figure beside it.
It is there so you can see the room before you decide; it adds nothing.

The quarter's organisations are listed on every reaction roll made there. The
two rows about the target, and the note about what its organisation thinks of
yours, arrive whenever the roller opens with a target: the one a macro names
with `acksExtras.influence.open(actor, {targetActor})`, or the token you have
targeted when you press the **Influence** button in a character sheet's header.

An organisation that holds the target on a membership row you have marked
hidden is left out of all of it for a player: no standing row, no note about
what it thinks, and no legal-authority note naming it. A Judge's dialog lists
them as ever.

**It sets the hunt.** A **Wanted** row marks its subject hunted in every
quarter the organisation controls. When the party enters the city inside one,
or crosses into one, the party sheet's **Hunted here** ticks itself on the City tab
([in the city](formation.md#in-the-city)) and names who is hunting; the district's hunted table then answers in place of its
ordinary one. Untick it and your word stands for as long as the party stays in
that quarter: the ledger is asked again only when they cross into another or
come back to the city.

**Legal authority.** When a watch or a noble house controls the quarter and
lists the rolling character as a member, the roller says **Legal authority
here** and names it. The note adds nothing. Whether authority applies to this
conversation is still the tick on the dialog.

**It can move a market, if you want it to.** **Settings tab → Game Settings →
ACKS II — Extras → Standing per market step** is 0 by default, which leaves
hiring untouched. Set it to a number and that much standing, held by the
organisations seated at or holding a market's place (or a place it is inside) or
controlling its quarter, moves that market one class for that recruiter: larger for goodwill, smaller for ill will. The town's own
monthly pool is never moved, only what this recruiter finds in it.

## Status

The reaction roller's social status row fills itself with how many ranks the
speaker stands above the target, when both have a rank. A rank comes from the
separate `acks-domains` module if it is installed, or from an item on the actor named like
`Rank: 2 (Harbourmaster)` — the number is the rank and is yours to set, the
words in brackets are the title. Nobody ranked, nothing filled.

## From the adventure books

Books that describe a settlement's organisations bring them in as factions.
The importer's **getting started** run has an organisations step: each one
arrives as the kind the importer assigns it, seated at the place the book
keys it to, with the people the book lists for it enrolled from whatever the
world already holds. They stay on the book's shelf until you bring one in:
**Compendium Packs** tab → the library's Actor compendium for the book's Judge
shelf (its label ends "Judge — Actor") → right-click the organisation →
**Import Entry**. The quarters it controls arrive with its map: they are
controlled once the map is in the world ([a settlement's map](importer.md#a-settlements-map)),
whichever comes first, and until then nobody hunts.

Where the book prints a body's strength as a table, the step fills the
faction's Strength table from your own copy of the page, and the step's
report says how many were given their figures. A table you have edited is
kept on the next run.

Running the step again makes nothing twice, and a faction you deleted comes
back with its roster.
