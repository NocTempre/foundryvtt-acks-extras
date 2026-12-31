# Troops and battles

A ruler raises troops from their own domain, seeks mercenaries across the realm,
and stands up those a vassal sends or a name attracts. Each body stands in a
**company**: a group the ruler leads, with its own wages, morale and loyalty.
Companies go into a battle as units, and what the battle costs them is written
back.

The numbers come from the Revised Rulebook's tables. With nothing imported, every
number is typed.

## Call up a domain's people

These steps start on the sheet of a domain that has a ruler and peasant families.

1. Open the **Holdings → Troops** tab. Type `90` under **How many: Conscripts**. Press **Call up: Conscripts**. The chat shows **Conscripts called up**.
2. Type `60` under **How many: Militia**. Press **Call up: Militia**. The chat shows **Militia called up**.

- **Most** is how many the domain's families give (RR 430-433). Those serving,
  on the way, at home and **Lost** all count against it. The lost stay counted
  until you lower the figure, as new families replace them.
- A clanhold sends **Clan warriors**, who draw no wages.
- Those called are listed as **On the way** above the companies, a row for each part
  that comes. Each part joins when its day passes. The arrow on a row brings that part in at once.
- The domain's morale changes the morale and loyalty of those it gives. A right
  click on **Call up** opens the number, the people, the troop type and that change first.
- While the militia is away, their families bring in no revenue and the domain's
  base morale is lower (RR 432). The house on their row sends them home: they
  keep their training and gear and draw no wages. The flag calls them back.
- Asking for more than the domain has left warns you and goes ahead.

## Whose troops they are

A domain gives troops of its own people, and seeks mercenaries of them. They are
the ones under **People** on the domain's sheet, **Territory → People** tab. At
its first choice, a vault's people are dwarves, a fastness's are elves and
everybody else's are humans.

- The types offered are those that people fields (RR 429). A type the table leaves
  blank for them is not in the list.
- Any window that raises troops has its own **People**, filled in with the
  domain's, for a company of other blood. A vassal's troops start with the
  vassal's own people.
- The table of companies shows each one's **People** and **Quality**: untrained,
  regular, veteran or elite. Dwarven and elven mercenaries are always veterans
  (RR 430), so **Veterans** is ticked and greyed out for them.
- A town the domain holds has the same people to hire
  (see [Say what a market offers](location.md#say-what-a-market-offers)).

## Other troops

**Seek mercenaries**, at the foot of the tab, searches the whole realm for one
troop type (RR 427-428). The fee leaves the treasury, and those found wait on the
market of the domain's largest town, where they are made an offer
(see [Hire a unit as a group](henchmen.md#hire-a-unit-as-a-group)).

**Add troops** stands up a company nobody hired: a vassal's troops, whom the
vassal pays, or followers. When a vassal's troops arrive with the month, the
card has a button that opens this window with their number filled in.

The castle on a company's row counts it as the domain's **garrison**. The line
under the table adds up the wages, the garrison and a week's supplies in the
field (RR 450).

Conscripts and militia arrive untrained, except the militia of a vault or a
fastness (RR 354-355). Their company's own sheet trains and equips them.

## Take companies into a battle

These steps start on the sheet of the place where the armies meet.

1. Open the **Events → Battles** tab. Press **Add a battle**.
2. Press **Bring troops** on **Army A**. Tick **Conscripts of Barony of Reed**. Press **Add**. You see **Units 1**.
3. Press **Add troops** on **Army B**. Pick **light infantry** under **Troops**. Type `2` under **Units**. Type `120` under **Troops in each**. Press **Add**.

- A company is split into units no larger than the book allows (RR 435), sizes
  you can change in that window. A smaller unit is worth its part of the battle
  rating.
- Troops at home, resting or already in this battle are not offered again.
- Place each unit in a zone, then fight the phases with **Next** until an army
  breaks.
- **Count the cost** takes the dead, the deserters and the prisoners from the
  companies they came from. The lightly wounded rest for the time the book gives (RR 470). A company
  that routed, or lost as many as the book calls a calamity, takes it against its
  loyalty, and the card has a button for its **Loyalty roll** (RR 429).

## Do it by hand

Three automations can be switched off (Settings tab → Game Settings → ACKS II —
Extras → Automations): levies that arrive when due, fallen levies counted against
the domain, and battle losses written to the companies. With the last one off, a
battle that is over shows **Write losses back**.
