# Factions, standing and status

A **faction** is an organisation the party has dealings with: a guild, a
temple, a syndicate, a noble house, the watch. Its **ledger** says how it stands
toward a party or a character, in figures the Judge writes.

Nothing on the ledger is a score the book prints. The module keeps the rows,
adds them up, and carries the total to the places it matters; what a favour is
worth is yours to say.

## Make a faction

1. Open the **Actors** sidebar tab. Press **Create Actor**.
2. Type `Lamplighters` under **Name**. Pick **Faction** under **Type**.
3. Press **Create Actor**. Open the **Profile → Identity** tab. Pick **Guild** under **Kind**.

- **Kind** is a label, with one exception under *Legal authority* below.
- **Seat** is the place it is found at: the first place dropped on the sheet takes it.
  **Leader** is the actor dropped on the leader row.
- **Places** are the other roofs it is behind: a chapter hall, a front, a
  safehouse. Once there is a seat, every further place dropped lands here, with
  what it is typed beside the name; the eye hides one from players, × strikes it
  off, and a place dropped on the **Seat** row of the Ground tab moves the seat instead.
- **Part of** is the organisation this one belongs to: a faction dropped while
  a tab under Profile, or Members, is showing, or picked. A faction cannot be put above one
  it already answers to.
- **Quarters it controls** are picked from every Region marked as a district on
  any scene ([streets and quarters](formation.md#streets-and-quarters)); × releases one.

**Profile → At a glance** opens first and says what a Judge needs at the table: whom to
talk to, what the faction wants, what lies between it and the party, and where it
is strong. Beside it, **Ground** holds the seat, the places and the quarters, and
**Identity** the kind, the color and the pictures.

- **Color** dresses the window in the faction's own shade. Colors that carry a
  meaning, such as red for harm, stay as they are. Empty, it wears the module's.
- **Banner picture** lies across the title bar, behind the name. **Emblem** is the small picture beside the name.
- Members with a title stand under **Who to talk to**, after the leader.
- The figure beside the name is the ledger's total toward the party, from the
  rows players may see. The Judge reads the hidden rows' own total beneath it.

### Write down what it wants

On the faction's sheet:

1. Open the **Profile → At a glance** tab. Press **Add an aim**.
2. Type `A lamp on every corner` under **Aim**. Type `When the council meets` under **When it comes up**.
3. Tick **Hidden from players**. Press **Confirm**. You see **A lamp on every corner**.

The arrow moves an aim up the list, the pen opens it again, and the bin deletes
it. A hidden aim is not shown to players.

### Seat a faction and enrol its people

On the faction's sheet:

1. Open the **Actors** sidebar tab. Open the **Profile → At a glance** tab. Drag **Dockside** from the sidebar onto the window. You see **Dockside**.
2. Open the **People → Members** tab. Drag **Marcus** from the sidebar onto the window. You see **Marcus**.
3. Type `Keeper of the lamps` under **Title**.
4. Press **Hide this member from players**. You see **Judge only**.

Each member is a portrait, and where it stands says what they are doing. A body
that works hijinks has **At home**, **On a job**, **Lying low** and **Held**, read from its
hijinks and its arrests. Any other has **At home**, **Away**, with the party they travel
with, and **Hurt**. A press on a portrait opens that person beside the board, and a
portrait drags like an actor from the sidebar. Past a dozen in one zone the
portraits shrink, the names move to the hover, and a box finds somebody by name.

- **Send on a job** puts the one picked into a hijink's crew, a new one or one ordered already.
- **How many of them belong** is for a portrait that stands for several alike.
- **Members** on **At a glance** counts a group's whole stack, and × strikes a member off.

### Keep its record

**Record** has a row a person, with one letter for each deed. A hijink writes its
own once it is over. Whoever left or died keeps their row.

1. Open the **People → Record** tab. Press **Add a deed**. Type `Lit the harbor` under **What it was**.
2. Press **Save**. You see **Lit the harbor**.

The pen and the bin change a deed and delete it. The deeds of somebody hidden, and
any deed marked **Only the Judge sees it**, are not shown to players.

### Give it a staff

A post is a place to fill, with how many it has and needs and what it pays a month.

1. Open the **People → Staff** tab. Press **Add a post**. Type `Lamp trimmer` under **What the post is called**.
2. Type `2` under **How many it needs**. Type `10` under **Wage**. Press **Save**.
3. Drag **Marcus** from the sidebar onto **Lamp trimmer**. You see **1 of 2**.

Whoever is dropped on a post joins the faction if they had not. A person holds one post at a time.

### Pay it

**Money** is for whoever owns the faction: its treasury, what a month of the staff
costs, and the ledger of what came and went.

1. Open the **People → Money** tab. Type `500` under **Treasury, gp**.
2. Press **Pay a month ahead: 10 gp**. The chat shows **Wages paid**.

The wages run from the day the first post was filled, and the page says how many
months are owed. What is owed is reckoned by the staff and the wages of today, so pay
before you hire or change a wage. The Judge may pay out more than the treasury holds; a
player may not. The dead draw nothing. A right click on the button changes the months or the sum. While
nobody draws a wage the button is grey, and the Judge's right click pays a sum anyway. A
hireling on the leader's own payroll is not paid twice. A player who pays is not
told of hidden staff; the Judge finds a row about them in the ledger.

**Keep a faction's record** and **Keep a faction's money** switch the writing off, under
Settings tab → Game Settings → ACKS II — Extras → **Turn automations on or off**.

### Count the people nobody names

**Strength** counts them: a column per heading (a class, an
order, a troop type), a row per level or kind of row, and a revenue where a row
has one. The total, shown on **At a glance** as well, is worked out.

1. Open the **People → Strength** tab. Press **Column**. Type `Lamp crews` under **Heading**.
2. Press **Row**. You see **Total**.

   ![](../releases/v2026.11.14/factions.png)

   *The Strength tab: a count for the people nobody names, and its total.*

A faction imported from a book whose page prints its strength arrives with the
table filled and the page noted beneath it.
**Notes** has a shared page and a private one only the Judge can read.

### Draw its chart

The **Org chart** tab lists the organisation's units, a card each, with the
bodies each holds counted from its group.

1. Open the **People → Org chart** tab. Press **Add a card**. You see **New card**.
2. Press **Edit this card**. Type `Night watch` under **Label**. Press **Done**. You see **Night watch**.

Each card has an officer line. A character or a creature dropped on it becomes
the row's officer, and the officer it replaces stays in the world, unlinked.
**+ Officer** makes a copy of the creature the row's group holds, or a blank
actor, named by the row. Either way clears the morale figure **+ Make the …**
recorded; the unit's own morale stays on the group's sheet. Only the owner of the
row's group can do it.

A row whose bodies were rolled from dice has a dice button beside **Bodies** that
throws them again; its tooltip gives the dice and the total thrown. Bodies already
on a map stay as they are, and the Judges are told so. A card's **Out at** line, and
**Recall**, leave out a place whose roster marks the group hidden when a player
reads them; the Judge sees and recalls every place.

### Take a row off the chart

On the faction's **Org chart** tab:

1. Press **Edit this card** on **Night watch**. Press **Remove from chart**.

**Remove from chart** deletes nothing, and the rows beneath move up a level.
**Delete…** deletes the row, the rows beneath it and their groups, and its tick,
on by default, the leaders linked to them; leaders you may not delete are listed as
staying. It is not offered on a row that holds the sheet's own group. After every
Delete, **Undo** stays at the top of the tab until the page is reloaded.

**Don't warn me before a Delete again** makes later Deletes act at once, applying the
tick as it was left. The warning's own setting brings it back:
Settings tab → Game Settings → ACKS II — Extras → **Warn before deleting chart rows**.

### Join a group to a faction

The group's own rows come with it. A row the Judge has hidden is not listed to a
player. On a group's sheet (Actors sidebar tab → the group):

1. Open the **Unit** tab. Press **Join a faction…**. Pick **Lamplighters** under **Faction card**. Pick **At the top** under **Under**.
2. Press **Join**. You see **Lamplighters**.

## Who deals with whom

1. Open the **Ties → Relations** tab. Pick **Night Market** under **Organisation**. Press **Add**.
2. Pick **Rival** under **Stance**. Type `The harbour trade` under **What lies between them**.

**Relations** is what this organisation thinks of the others. Dragging a
faction onto the tab adds its row too. The eye hides a row from players; × drops it.

A stance is a word, not a number: nothing adds it to a throw. What a feud costs
is a ledger row, below.

Each side keeps its own row. A guild that believes the syndicate is friendly
while the syndicate has it down as prey is two rows that disagree, and that is
the point. **How others regard it** underneath is the other side of the book,
read here and written on their sheets. **The party and its members** is the
ledger's running total for every subject it names.

Only the Judge writes relations and places. Players who can open the sheet read
them, never a row marked hidden.

## Deal with it from outside

**Dealings** holds what the organisation does for people who are not in it, and how
they get in. Everything there is typed or imported, and players who can open the
sheet see it unless a line is hidden.

### Write down its services

On the faction's sheet:

1. Open the **Dealings → Services** tab. Press **Add a service**.
2. Type `Buys lamp oil` under **What is said**. Pick **Buys goods** under **What it does**. Type `60` under **Share of the worth, in percent**.
3. Press **Save**. You see **Buys lamp oil**.

A line that buys has a **Sell** button, and one that carries a **Send** button: they
ask whose goods, which and how many, and move the coin. Goods that are carried
stay with their owner until you move them. Which goods an organisation will take is
for you to say: the line does not check. A line that turns people away names an
alignment, classes or both, and a player's character who fits is refused.

### Let someone join

On the faction's sheet:

1. Open the **Dealings → Joining** tab. Press **Set the way in**.
2. Type `2d6` under **Dice**. Type `7` under **Total needed**. Press **Save**.
3. Open the **Actors** sidebar tab. Drag **Marcus** from the sidebar onto the window. The chat shows **Marcus asks to join**.
4. Press **Face the interview**. The chat shows **Face the interview**.

- **Ask to join** does the same as the drag, for a character you pick. The fee is
  paid and the wait rolled at once. With no wait and no throw they are in, but a
  player's character waits for you where **Who may ask** says anything.
- The **Interview** tab holds what goes into the throw. **Add what counts** adds a bonus: an ability, a proficiency, a class, the highest
  spell level, a gift, or something you tick for each applicant.
- **Table of outcomes**, on the same tab, takes a rollable table in place of a total. Say beside each
  of its results what it leads to.
- A gift typed for an applicant only counts toward the throw. Move the coin by hand.
- Where the way in is hidden, its cards go to the Judge alone.
- A right click on either button opens its figures first. **Take in** and **Turn
  down** settle it by hand.
- **What a member owes and gets** is a list to read. Nothing is charged from it.

Joining and dealings each have a switch at Settings tab → Game Settings → ACKS II — Extras →
**Turn automations on or off**. Off, the hand controls stay.

## Keep the ledger

1. Open the **Ties → Standing** tab. Press **Record standing**.
2. Pick **Everyone** under **About**. Type `2` under **Standing**.
3. Pick **Favour** under **Source**. Type `Lit the docks` under **Reason**.
4. Press **Confirm**. You see **Lit the docks**.

   ![](../releases/v8.0.0/factions.png)

   *A guild's ledger, with the running total above the rows.*

Dragging an actor or a faction onto the Standing tab opens the same prompt
already about them. Rows are stamped with the day they were written. The rows
about one subject add up, and the totals sit above the ledger; × strikes a row.

A row about a party counts for every member of it, a row about a character
counts for that character alone, and a row about an organisation counts for
everyone on its roster — which is how a feud between two houses reaches the
guildsman standing in front of you. Players who can open the sheet can read the
ledger and cannot write to it.

## Work a hijink

A faction whose **Kind** is **Syndicate** or **Guild** has a **Hijinks** tab.
Any other shows it once it holds a hijink.

1. Open the **People → Money** tab. Type `500` under **Treasury, gp**.
2. Open the **Schemes → Hijinks** tab. Pick **Spying** under **Order a hijink**. Press **Order**. You see **Not started**.
3. Pick **An unnamed ruffian** under **Add to the crew**. Press **Add**. Type `11` under **Throw**.
4. Press **Give the order**. The chat shows **Hijink ordered**.
5. Press **Throw**. The chat shows **Spying**.

The order pays the crew's fees from the treasury and rolls how long the work
takes; the Judge alone sees the days (RR 361-362). The throw is one for each of
the crew. A success puts its takings in the treasury, and whoever is caught
moves to **Caught**, on the **Schemes → Trials** tab, to wait for trial (RR 362-369).

- A member's throw is worked out from their sheet, and a ruffian's from the
  level. A number typed under **Throw** stands in its place.
- A right click on **Give the order**, **Throw**, **Stand trial** or **Collect the
  month's tribute** opens its figures first.
- Throwing before the days are up counts against the crew.
- **Stand trial** rolls the verdict with the lawyer, the bribe and the marks set
  on the row. **Plead guilty** takes the lighter punishment the first time.
- **Collect the month's tribute** counts each member given no hijink this month,
  and the people of the strength table by their level.
- **Change in management** rolls how each member takes a new boss (RR 369).
- With no tables imported every figure is typed on the tab.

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
says so — *\<Syndicate> regards \<Guild> as Hostile* — with no figure beside it.
It is there so you can see the room before you decide; it adds nothing.

The quarter's organisations are listed on every reaction roll made there. The
two rows about the target, and the note about what its organisation thinks of
yours, arrive whenever the roller opens with a target: one a macro names with
`acksExtras.influence.open(actor, {targetActor})`, or the token you have targeted.

An organisation that holds the target on a membership row you have marked
hidden is left out of all of it for a player: no standing row, no note about
what it thinks, and no legal-authority note naming it. A Judge's dialog lists
them as ever.

**It sets the hunt.** A **Wanted** row marks its subject hunted in every
quarter the organisation controls. When the party enters the city inside one,
or ends a turn in one it has crossed into, the party sheet's **Hunted here** ticks itself on the City tab
([in the city](formation.md#in-the-city)) and the Streets tab names who is hunting; the district's hunted table then answers in place of its
ordinary one. Unticked by hand, it stays off for as long as the party stays in that
quarter: the ledger is asked again only when they cross into another or
come back to the city.

**Legal authority.** When a watch or a noble house controls the quarter and
lists the rolling character as a member, the roller says **Legal authority
here** and names it. The note adds nothing. Whether authority applies to this
conversation is still the tick on the dialog.

**It can move a market, if you want it to.** The world setting is 0 by default,
which leaves hiring untouched. With a number set, that much standing, held by the
organisations seated at or holding a market's place (or a place it is inside) or
controlling its quarter, moves that market one class for that recruiter: larger
for goodwill, smaller for ill will. The town's monthly pool never moves.

### Let standing move a market

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Type `1` under **Standing per market step**.
3. Press **Save Changes**.

## Status

The roller's social status row ([influence](influence.md#what-the-surroundings-add))
reads a rank from the separate `acks-domains` module if it is installed, or from
an item on the actor named like `Rank: 2 (Harbourmaster)`: the number is the
rank and is yours to set, the words in brackets are the title. Nobody ranked,
nothing filled.

## From the adventure books

Books that describe a settlement's organisations bring them in as factions.
The importer's **getting started** run has an organisations step: each one
arrives as the kind the importer assigns it, seated at the place the book
keys it to, with the people the book lists for it enrolled from whatever the
world already holds. They stay on the book's shelf until you bring one in, and its
quarters are controlled once its map is in the world; until then nobody hunts
([a settlement's map](importer.md#a-settlements-map)).

Where the book says what a body does for outsiders, how it is joined and what its members
owe, that arrives on **Dealings**.

What the book says a body wants arrives as its aims, with the page, and the color the
book gives it as its **Color**. Both are written when a faction is made, so a
change of yours is kept on the next run.

Where the book prints a body's strength as a table, the step fills the
faction's Strength table from your own copy of the page, and the step's
report says how many were given their figures. A table you have edited is
kept on the next run.

Running the step again makes nothing twice, and a faction missing from the
shelf is made again with its roster.
