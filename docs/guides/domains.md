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
4. Type `Baron` under **Title**. Type `1` under **Base morale**.
5. Open the **Actors** sidebar tab. Drag **Marcus** from the sidebar onto the window. You see **Marcus**. Drag **Barony of Dale** from the sidebar onto **Liege**. You see **Barony of Dale**.

   ![](../releases/v11.8.0/domains-overview.png)

The sheet is the Judge's: a player who can open it reads it and changes nothing.

## The frame

- **The band**, in the window's title bar: the domain's heraldry (click it to
  choose a picture), its **title** before its **name**, and its **morale** —
  the current score, the base score, or both, as your record gives them. A
  blank current score means it stands at its base.
- **Ruler** and **Liege** — each names the actor, or the record's word for
  one: a character dropped on the sheet is the ruler, a domain dropped on the
  Liege its liege, and the pencil chooses from a list. A domain cannot answer to
  one that already answers to it, and the list leaves those out. The × drops the
  actor and keeps the name.
- **The rails** — the peasant and urban families, the hexes, the stronghold's
  value, and the month's revenue, expenses and income. A figure with a **+**
  is at least that much: something on the record has no figure yet. A
  month figure with a half-filled mark is over lines left blank; hover it to
  see which. A click on any figure opens the tab it is kept on.

## Overview

The ruler's and the liege's names where they have no actor, the classification,
the alignment (blank means the ruler's), and a list of what any figure leaves out.
**Notes** are the domain's own; **Judge's notes** are for you alone.

## Territory

1. Open the **Territory** tab. Press **Add tract**.
2. Type `0304, 0305` under **Hex numbers**. Type `120` under **Families**.

A row is a hex, or a run of hexes your record only gives as a total: a typed
count stands in for numbers that are not listed. **Shown** lets players who can read the
sheet see that row's land value.

### On the map

On a hex map, the Country brush's **Domain** pill paints hexes into a domain
(see [Painting the country](battlemap.md#painting-the-country)). The
**Domains** map mode draws each domain in a colour of its own, a vassal in a
shade of its liege's, with the border heaviest where two realms part. A hex
painted into a domain reads as the domain's classification unless you paint
it a territory of its own.

The Territory tab lists the hexes painted into the domain after its own rows,
each with a paintbrush mark. **Keep** turns one into a row of the record, or
ties it to a row that counts hexes without naming them. Erasing a hex on the
map deletes no row; the row is marked until you remove it.

On a hex map with three domains painted, in the Map modes window:

1. Press **Domains**. You see **Barony of Dale**. The map shows **Reed marshes**.

   ![](../releases/v11.10.0/domains-map-mode.png)

   *The Domains map mode: two realms and a vassal, the vassal a lighter shade of
   its liege, and the Map modes window's legend.*

## Holdings

1. Open the **Holdings** tab. Press **Add a place not yet on the map**.
2. Type `Reedham` under **Place**. Type `200` under **Urban families**.
3. Press **Add structure**. Type `Keep` under **Structure**. Type `1000` under **Cost (gp)**.

   ![](../releases/v11.8.0/domains-holdings.png)

4. Open the **Actors** sidebar tab. Drag **Dockside** from the sidebar onto the window. You see **Dockside**.

A place dropped on the sheet is held where it is: the domain lists it, and the
place's own sheet names the domain. A structure's cost is the whole row's, and the
costs add up to the stronghold value.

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

## Ledger

1. Open the **Ledger** tab. Type `3` under **Land: Per peasant family**.
2. Type `100` under **Garrison: Peasant (gp)**. You see **Monthly income**.

   ![](../releases/v2026.11.14/domains.png)

A flat **gp** figure wins over the rate on the same line. **Add line** takes
whatever your record lists beyond these. **Tribute in** adds up the vassals on the Realm tab. **Tribute out** is what
this domain pays its liege; a domain with no liege owes nothing.

When a line is blank, or a rate meets families nobody has counted, the totals
count only what is set and say how many lines they left out. **Treasury** is
the coin the domain holds. Each month run moves it by the income.

## Run a month

1. Open the **Ledger** tab. Type `500` under **Treasury**.
2. Press **Run the month**. The chat shows **Barony of Reed: the month**.

The run collects the revenue and tribute, pays the expenses, moves the
treasury, rolls the growth of the peasants and of each settlement, then rolls
for morale (RR 338-352). The card shows each figure and where it came from.

- The fields under **This month** say what the rules ask about: whether the
  ruler adventured, what was invested, an occupation or a calamity.
- A right click on **Run the month** opens every figure first. A changed one can
  be used once or kept for this month; a cleared one is worked out again.
- Each month run is a row at the foot of the tab. Removing the row does not undo
  the month.
- With no tables imported the month still moves the coin you typed, and rolls
  what you give it figures for.

## Throw for encounters

Only the Judge is shown this tab.

1. Open the **Encounters** tab. Type `100` under **Chance a day, %**.
2. Press **Throw for encounters**. The chat shows **Domain encounters**. You see **Unnamed monsters**.
3. Type `Wolves` under **Creature**. Type `20` under **Number**.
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
  neither friend nor foe. It adds to **Calamity** on the **Ledger** tab.
- With no tables imported every figure is typed on the tab.

## Realm

1. Open the **Realm** tab. Press **Add vassal**.
2. Type `March of Sedge` under **Vassal**. Type `50` under **Tribute**. You see **March of Sedge**.

   ![](../releases/v11.8.0/domains-realm.png)

3. Open the **Actors** sidebar tab. Drag **Marsh Hold** from the sidebar onto the window. Press **Make a domain**. Press **Yes**. You see **Marsh Hold**.

- **Vassal domains** are domains whose liege is this one: a domain dropped on the
  sheet anywhere but the Liege becomes one.
- **Other vassals** are kept as a row here. A vassal is one or the other.
- **Make a domain** turns a row into a domain of its own, answering to this
  one, and removes the row. The new domain keeps everything the row said: its
  hexes and peasants as territory, its urban families as a settlement not yet
  on the map, its tribute and additional tax as what it pays, and the rest in
  its notes. This domain's tribute in does not change.

A domain dropped on a location's sheet or an organisation's is refused: a
place is held, and a liege set, on the domain's own sheet.

## Run the realm's month

Only the Judge is shown this block. It has a row for the domain and one for each
domain under it, the lowest morale first, and its columns stand in the order a
campaign month takes them (JJ 97-99).

1. Open the **Realm** tab. Press **Raising troops: Barony of Reed**.
2. Press **Roll: Raising troops, Barony of Reed**. The chat shows **Vagary of recruitment**.
3. Press **All: Encounters**. The chat shows **Domain encounters**.
4. Press **All: Month's end**. The chat shows **Barony of Reed: the month**.

- **All** runs its column for each domain that still owes it: a vassal whose
  favor or duty was not rolled this month, a ruler raising troops with no vagary
  yet, a month not run. A right click on a row's own button opens its figures.
- The flag marks a ruler raising troops. The same tick, and what the roll came
  to, are fields of the **Ledger** tab. The effect is the Judge's to play (JJ 112).
- Every domain's coin is counted before any month is written, so a lord takes in
  what the vassals paid the month before (JJ 98).
- Hijinks, wages, investments and markets are run from their own windows.

## Roll a favor or duty

1. Open the **Realm** tab. Press **Roll a favor or duty**. The chat shows **Favors and duties**.

The roll says what the domain's lord grants or asks this month (RR 345-347). A
favor or duty joins its list on this tab, a revocation takes the latest one off,
and the card names the loyalty rolls the duties call for. The next month's run
pays what is owed.

- A right click on the button opens a window that takes the entry, the die or the
  gold first.
- Each row holds its gold and how it is paid. A row ticked **Garrison** counts
  toward what the month spends on the garrison; one not ticked **Ongoing** leaves the
  list when the month is run.
- A row added by hand is paid like a rolled one.
- With no tables imported the card says so, and the rows are filled by hand.
