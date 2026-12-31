# Domains

A **domain** is a ruler's land, kept as the campaign game keeps it: the
territory and its peasant families, the settlements and strongholds it holds,
the month's revenue and expenses, its morale, and the lieges and vassals around
it.

This is the **record**. A figure you or an imported adventure enters stands. A
line of the ledger left blank is worked out from the Revised Rulebook's tables
once they are imported. One with no figure either way is **unset**, not zero,
and every total that leaves one out says so.

## Make a domain

1. Open the **Actors** sidebar tab. Press **Create Actor**.
2. Type `Barony of Reed` under **Name**. Pick **Domain** under **Type**.
3. Press **Create Actor**. You see **Territory**.
4. Type `Baron` under **Title**. Open the **Month → Morale** tab. Type `1` under **Base morale**.
5. Open the **Overview** tab. Open the **Actors** sidebar tab. Drag **Marcus** from the sidebar onto the window. You see **Marcus**. Drag **Barony of Dale** from the sidebar onto **Liege**. You see **Barony of Dale**.

   ![](../releases/v11.8.0/domains-overview.png)

The sheet is the Judge's: a player who can open it reads it and changes nothing.

## The window

- **The title bar** holds the domain's heraldry (click it to choose a picture)
  and its **title** before its **name**, over the domain's scene where it has one
  (the window's menu, **Header scene**). Nothing else stands over the tabs.
- **Overview** opens first. Its first row names the
  **Ruler** and the **Liege**, the classification, and the alignment (blank
  means the ruler's). A character dropped on the window is the ruler, a domain
  dropped on the Liege its liege, and the button beside each chooses from a list, and
  the plus makes a new one. A name an import wrote with nobody behind it stands
  there with a tag until you fill it. A domain cannot answer to one that
  already answers to it, and the list leaves those out.
- The second row holds the families, the hexes, what the stronghold is worth
  out of what the land asks, the month's income and the **treasury**. A figure
  with a **+** is at least that much: something on the record has no figure yet.
  An income with a half-filled mark is over lines left blank. A click on a figure
  opens the tab it is kept on. The two arrows beside the treasury move coin
  between it and the ruler's purse.
- **The groups at the side** open to show their pages under them: Overview, Month, Territory,
  Holdings, Ledger, Encounters, Realm and Notes. Only the Judge is shown
  Encounters, **Realm month**, **Plan** and the **Judge's notes**.

## Rule one hex

This takes a character with no land to a first month's income. It needs the
Revised Rulebook imported, for its prices and its dice. Your ruler is linked,
the coin is in the treasury, and both morale scores are blank, so the module works
them out.

1. Open the **Overview** tab. Type `60000` under **Treasury (gp)**. Open the **Territory → Hexes** tab. Press **Take the land**.
2. Pick **Cleared and settled** under **How it is gained**. Type `1` under **6-mile hexes**. Pick **Outlands** under **Classification**. Press **Take the land**. The chat shows **Land taken**.
3. Open the **Holdings → Stronghold** tab. Press **Build a stronghold**. Press **Begin**.
4. Open the **Month → This month** tab. Press **Set the days**. Type `90` under **Days**. Press **Work on it**. Press **Take it into use**.
5. Open the **Territory → People** tab. Press **Families with followers**. The chat shows **Families with followers**.
6. Open the **Month → This month** tab. Tick **Domain administered**. Press **Run the month**. The chat shows **Barony of Reed: the month**.

In play the weeks of building pass on the game's calendar, and its button works the
days gone by. Followers come some months after the stronghold stands, once the ruler
has the level for it (RR 337-339).

Every month after that is run from **This month**. Its list holds only what
waits for the ruler, each with its button, or a link to the tab it is done on:

- **Land** with no hexes, a land value nobody has rolled, or one the ruler does
  not know. The value is rolled in secret (RR 338). A survey tells the ruler a
  figure, true or not, and the first revenue tells the truth.
- **A building** being raised. Its button works the days gone by since the last,
  or asks for a number where today is worked already, and pays the workers from the
  treasury. When it is finished the button takes it
  into use, and its cost joins the stronghold's worth.
- **A garrison** that costs less than the families ask (RR 341).
- **Bandits**, while morale is low enough to make them (RR 350-351). They count as
  an army in the land when the month is run. **Bandits beaten** asks how many
  were killed, sends the rest home and raises morale.
- **Monsters** that have come and not left.
- Figures the income leaves out.

The other steps of ruling, where they are done:

- **Survey the land** and **Improve the land** are on **Territory → Hexes**. An
  improvement is a building project: it raises what each family there earns, up to
  the most the rules allow (RR 341).
- **Month → Morale** holds the current score and the base score; a blank current
  score means it stands at its base. It shows the level the people are at, what it does to income,
  levies, recruitment, vassals' loyalty and spies, and what the base morale is made of.
- Upkeep left unpaid wears the stronghold. **Holdings →
  Stronghold** says what each structure has lost, and its own window holds the
  figure under **Worn (gp)** (RR 342).
- A right click on a button opens its figures first. Each roll or sum the module
  does by itself has a switch at Settings tab → Game Settings → ACKS II — Extras →
  Automations.

## Territory

1. Open the **Territory → Hexes** tab. Press **Add tract**.
2. Type `0304, 0305` under **Hex numbers**. Type `120` under **Families**.

A row is a hex, or a run of hexes your record only gives as a total: a typed
count stands in for numbers that are not listed. **Shown** lets players who can read the
sheet see that row's land value.

### On the map

On a hex map, the hexes of a Region are the domain's that its **Domain** field
holds (see [Painting the country](battlemap.md#painting-the-country)). The
**Domains** map mode draws each domain in a colour of its own, a vassal in a
shade of its liege's, with the border heaviest where two realms part. A hex in
a domain reads as the domain's classification unless a Region gives it a
territory of its own.

The **Hexes** tab lists the map's hexes of the domain after its own rows,
each with a mark. **Keep** turns one into a row of the record, or
ties it to a row that counts hexes without naming them. Taking a hex out of the
Region deletes no row; the row is marked until you remove it.

On a hex map with a Region for each of three domains, in the Map modes window:

1. Press **Domains**. You see **Barony of Dale**. The map shows **Reed marshes**.

   ![](../releases/v11.10.0/domains-map-mode.png)

   *The Domains map mode: two realms and a vassal, the vassal a lighter shade of
   its liege, and the Map modes window's legend.*

## Holdings

1. Open the **Holdings → Places** tab. Press **Place: make a new one**.
2. Type `Reedham` under **Name**. Press **Create Actor**. You see **Reedham**.
3. Open the **Holdings → Stronghold** tab. Press **Structure: make a new one**.
4. Type `Watchtower` under **Name**. Press **Create Item**. Type `1000` under **Cost of all (gp)**. You see **Watchtower**.

   ![](../releases/v11.8.0/domains-holdings.png)

5. Press **Close Window**. Open the **Holdings → Places** tab. Open the **Actors** sidebar tab. Drag **Dockside** from the sidebar onto the window. You see **Dockside**.

A place dropped on the sheet is held where it is: the domain lists it, and the
place's own sheet names the domain.

A structure is an item, dropped on the domain, chosen from the list button or made
with the plus; its name opens it. The book's own structures, civilian and
underground ones included (RR 132), are on the list once the tables are imported,
and what is dropped is a copy, so the original keeps its figures. Units and
structural hit points are for each one. The cost is for all of them, so it changes
by hand when **How many** does. The costs, less what is worn, add up to the
stronghold's worth. The trash deletes a structure from the domain. Structures typed
into a domain by an older version are not carried over.

- A holding an import wrote as a name alone is marked with a tag. Its plus makes
  the place, with the families and market class the row gives, and a place
  dropped on it takes the row over.
- **Found a settlement** makes a location with a market, holds it, and opens
  its sheet for its families.
- A **settlement** — a location with a market — counts its own urban families
  and market class, read from its sheet. Change them there.
- A place can be held by one domain only. Dropping one another domain holds is
  refused, with that domain's name — release it there first.
- **Hidden** keeps a holding off the sheet for players. A place that has been deleted stays on
  the list, marked, until you remove the row.
- A held place is never removed by **Clean up empty locations** (Settings tab →
  Game Settings → ACKS II — Extras → Automations), even when nothing is kept in it.

The **Troops** tab beside it raises an army: see [Troops and battles](troops.md).

## Ledger

1. Open the **Ledger → Revenue** tab. Type `3` under **Land: Peasant rate**. You see **Total revenue**.
2. Open the **Ledger → Expenses** tab. Type `100` under **Garrison: Peasant (gp)**. You see **Total expenses**.

   ![](../releases/v2026.11.14/domains.png)

A flat **gp** figure wins over the rate on the same line. **Add line** takes
whatever your record lists beyond these. **Tribute in** adds up the vassals of the Realm group. **Tribute out** is what
this domain pays its liege; a domain with no liege owes nothing.

When a line is blank, or a rate meets families nobody has counted, the totals
count only what is set and say how many lines they left out. Each month run moves
the treasury by the income.

## Run a month

1. Open the **Overview** tab. Type `500` under **Treasury (gp)**.
2. Open the **Month → This month** tab. Press **Run the month**. The chat shows **Barony of Reed: the month**.

The run collects the revenue and tribute, pays the expenses, moves the
treasury, rolls the growth of the peasants and of each settlement, then rolls
for morale (RR 338-352). The card shows each figure and where it came from.

- The fields on **This month** say what most months ask: whether the ruler
  adventured or administered, and what was invested. **Events** holds the rarer
  ones, such as an occupation or a calamity, and counts those that are set.
- A right click on **Run the month** opens every figure first. A changed one can
  be used once or kept for this month; a cleared one is worked out again.
- Each month run is a row on **Past months**. Removing the row does not undo the
  month.
- With no tables imported the month still moves the coin you typed, and rolls
  what you give it figures for.

## Throw for encounters

Only the Judge is shown these tabs.

1. Open the **Encounters → Odds** tab. Type `100` under **Chance a day, %**.
2. Press **Throw for encounters**. The chat shows **Domain encounters**.
3. Open the **Encounters → Monsters** tab. You see **Unnamed monsters**. Press **Creature: make a new one**. Type `Wolves` under **Name**. Press **Create Actor**. You see **Wolves**. Type `20` under **Number**.
4. Press **Reaction**. The chat shows **Reaction to the domain**.
5. Press **Reconnaissance**. The chat shows **Reconnaissance**.

The throw is one for each day since the last (JJ 101). With the **Terrain** set
and the tables imported, it also draws each creature, its number, its battle
rating and why it came. The cards go to the Judge alone.

- **Chance a day, %**, **Hexes** and **Territory class** are worked out from the
  domain while they stand blank. **Open borders**, a stronghold and a garrison
  below what the tables ask change them (JJ 102).
- **Reaction** adds the domain's morale and how the alignments stand. The line
  under a group says what it does now and afterwards, and it changes with
  **Garrison sent** and **Garrison, BR** (JJ 103-105).
- **Reconnaissance** rolls what the ruler learns of the group and what the group
  learns of the garrison (RR 453).
- **Pillage** rolls the spoils, takes the lost families and the stronghold's lost
  value off the domain, and rolls its morale (RR 458-459). Nothing puts them
  back but a hand.
- A right click on any of the four opens its figures first.
- **Read creature** fills a named group's alignment, number and battle rating.
- **Lay the unease** shows while a group left alone looks on the domain as
  neither friend nor foe. It adds to **Calamity** on **Month → Events**.
- With no tables imported every figure is typed on the two tabs.

## Realm

1. Open the **Realm → Vassals** tab. Press **Vassal: make a new one**.
2. Type `March of Sedge` under **Name**. Press **Create Actor**. You see **March of Sedge**.

   ![](../releases/v11.8.0/domains-realm.png)

3. Open the **Actors** sidebar tab. Drag **Marsh Hold** from the sidebar onto the window. You see **Marsh Hold**.

- **Vassals** are domains whose liege is this one: a domain dropped on the
  sheet anywhere but the Liege, or a name on **Other vassals**, becomes one. Its
  ruler is set on its own sheet.
- **Other vassals** are the ones an import, the plan or a record sheet gave as
  figures alone. A vassal is one or the other. The domain it is, dropped on its
  name, takes the row's place. The sheet asks first, since the row's figures go.
- **Make a domain** turns a row into a domain of its own, answering to this
  one, and removes the row. The new domain keeps everything the row said: its
  hexes and peasants as territory, its urban families as a settlement not yet
  on the map, its tribute and additional tax as what it pays, and the rest in
  its notes. This domain's tribute in does not change.

- **Trade range** says whether a vassal lies within the range of trade of the
  lord's largest settlement (RR 347, JJ 203). It takes the listed trade routes, then the
  roads and rivers drawn on the map. With neither it guesses by the straight line and says **about**.
  A henchman's distance does not count.
- **Loyalty** is what its ruler rolls at. The die beside it rolls in secret; a right
  click takes the distance, the range or the loyalty by hand first and can keep them.

A domain dropped on a location's sheet or an organisation's is refused: a
place is held, and a liege set, on the domain's own sheet.

## Grant and revoke a charter of monopoly

1. Open the **Realm → Monopolies** tab. Press **New charter**. You see **Revoke**.

A charter of monopoly is a favor (RR 345-346). A roll of favors and duties adds one
too, and it stands on **Favors** as well as here.

- A charter's row takes the merchandise it covers, dropped on it or from its list. **Trades under it** is the
  domain's ruler until somebody else is dropped there.
- It counts in the markets of the domain and of the vassals below it. The holder's
  day of soliciting opens more stones there, and prices move their way. On the market's
  **Trade → Goods** view the good wears **Monopoly**.
- **Volume ×** and **Price steps** show the imported figures. A typed one wins and wears the gold hands.
- **Grant a vassal a new charter** takes a vassal of this domain and opens its page.
- A good stops a player when the lord holds its charter, or gave it to another vassal, or when the
  lord's own lord gave it to somebody else (RR 346). A clanhold can be granted none (RR 354).
  The Judge is asked and can grant it anyway.
- **Revoke** ends the charter and all it did. Its card says when the duties left call for a loyalty roll.
- **Charters of monopoly count in trade** and **Measure vassals against their lord's trade**, under
  Settings tab → Game Settings → ACKS II — Extras → **Automations**, turn the two off.

## Run the realm's month

Only the Judge is shown this tab. It has a row for the domain and one for each
domain under it, the lowest morale first, and its columns stand in the order a
campaign month takes them (JJ 97-99).

1. Open the **Realm → Realm month** tab. Press **Raising troops: Barony of Reed**.
2. Press **Roll: Raising troops, Barony of Reed**. The chat shows **Vagary of recruitment**.
3. Press **All: Encounters**. The chat shows **Domain encounters**.
4. Press **All: Month's end**. The chat shows **Barony of Reed: the month**.

- **All** runs its column for each domain that still owes it: a vassal whose
  favor or duty was not rolled this month, a ruler raising troops with no vagary
  yet, a month not run. A right click on a row's own button opens its figures.
- The flag marks a ruler raising troops. The same tick, and what the roll came
  to, are fields of **Month → This month**.
- The vagary's card throws what its result calls for and offers the rest as buttons: a
  tribute paid in, a unit hired, a commander relieved (JJ 112). A click does what the
  button says; a right click changes its figures first.
- What lasts is kept on the domain. The cloud beside the roll opens the **Vagaries**
  window, where every figure and its end can be changed.
- As a month begins, a ruler still raising troops is rolled for. **Settings tab → Game
  Settings → ACKS II — Extras → Automations** turns this off.
- Every domain's coin is counted before any month is written, so a lord takes in
  what the vassals paid the month before (JJ 98).
- Hijinks, wages, investments and markets are run from their own windows.

## Roll a vagary of peace

The Vagaries of Peace article gives a ruler at peace a vagary each month. Import its
PDF first. Only the Judge is shown these buttons.

1. Open the **Month → Events** tab. Press **Roll a vagary of peace**. The chat shows **Vagary of peace**.
2. Press **Vagaries**. You see **In force**.

- The card names what comes, makes its throws and offers the rest as buttons: families
  who leave, a building damaged, somebody who arrives. A right click on a button changes
  its figures first, and one on the roll picks the result.
- What lasts is listed in the **Vagaries** window. A change in base morale or in morale
  rolls counts in the domain's month until it ends. What touches only the next morale
  roll is **Vagaries (morale roll)** on **Events**.
- Newcomers let in, and a sage who stays, bring another vagary later. The card that says
  so has the button that rolls it.
- **Settings tab → Game Settings → ACKS II — Extras → Automations → Vagaries of peace**
  rolls one each time a month is run, unless the ruler raised troops in it or has an army
  out. It is off until you turn it on.

## Follow an army's vagaries

An army on campaign meets a vagary of war each week once it has been out a while,
and one in a siege throws twice and keeps the lower (JJ 113). Only the Judge is shown this window.

1. Open the **Unit** tab. Press **Vagaries**. You see **On campaign**.
2. Pick **Besieging** under **Where it is**.
3. Press **Roll a vagary**. The chat shows **Vagary of war**.
4. Open the **In force** tab. Press **Add one by hand**. You see **Add a figure**.

- **Vagaries** is on an army's group sheet, in its unit section. The card and its
  buttons work as a domain's do. A right click on **Roll a vagary** picks the entry, the
  die or the modifier.
- Away from its garrison in an enemy's land, the army is rolled for as the clock moves.
  **Since** is the date it set out. The **Automations** window has a switch for this, and
  one each for the ends of vagaries, a foray's vagaries and their rounds.
- **Enemy army** is one within a week's march, where deserters and
  defectors go. Leave it empty when none is so near. **Artillery with the army** is
  what a siege train's troubles are thrown for.
- Commanders and units are read from the army. With none on record the card says so, and
  the result is settled by hand.

A foray has vagaries too (JJ 116). **Heroic foray** on a place's **Battles** tab rolls how many
come and which, and its window takes either by hand. On their card, **Follow in the fight
on screen** has the Combat Tracker throw each one in its round: fire, stones and
arrows at everybody there, with a button for each creature hurt, and the Hit Dice of
those who arrive.

## Roll a favor or duty

1. Open the **Realm → Favors** tab. Press **Roll a favor or duty**. The chat shows **Favors and duties**.

The roll says what the domain's lord grants or asks this month (RR 345-347). A
favor or duty joins its list, on **Favors** or on **Duties**, a revocation takes the latest one off,
and the card names the loyalty rolls the duties call for. The next month's run
pays what is owed.

- A right click on the button opens a window that takes the entry, the die or the
  gold first.
- Each row holds its gold and how it is paid. A row ticked **Garrison** counts
  toward what the month spends on the garrison; one not ticked **Ongoing** leaves the
  list when the month is run.
- A row added by hand is paid like a rolled one.
- With no tables imported the card says so, and the rows are filled by hand.
