# Searching a scene

When the party stops to search a room or a battlefield, the scene search puts
everything there is to look at on one screen. The Judge and the players pick who
looks at each thing, the party's clock pays for the time, and finds come out of
the treasure rolled when the scene opened (RR ch. 6, Searching).

## Open a scene

Two buttons open one: **Search the scene**, on the card a fight posts in Chat
when it ends with fallen foes who carried something, and **Search here**, on the
party sheet's Expedition → Turn plan tab. A player in the party may
press the latter; it runs as the Judge's, is announced with the player's name,
and shows the players nothing until the Judge does. The Judge's macro **Search
Here (GM)**, in the *ACKS Extras Macros* compendium, does the same without the
party sheet, for the party whose token is selected or the one on the scene in view.

The scene opens at the place the party's token stands in, the nearest where areas
overlap, and from a fight's card at the place the fight was at; with no place, it says
so and nothing opens. The treasure is rolled then and dealt face down.

**The card's Deal block** sets the deal made when Search the scene is pressed: Table style,
the Arms and armor column, Special treasure and Met in their lair (off, the Judge
is warned and the deal goes on). Once the scene is open a line replaces it, and a
seat that cannot edit the card sees none. Treasure tables, there and on a
treasure pot's rail, opens the ACKS Extras — Rules Tables compendium on them, for a
seat that may modify world settings. A body's **Table** mark opens its table.

**The fallen are in the search whichever button opens it.** Search here brings in those
of a fight fought at that place whose card nobody has pressed, on that card's Deal block. A
search already open takes them in too, from either button, and keeps what was found.

**A card opens one scene.** After it ends, the Judge's press reopens it with the
same place, treasure and finds, and a player's press is refused.

## The screen

The screen opens in a window named after the place, one per party.

- **The bar** counts the places still to look into and holds **Round** and
  **Spend a turn**, each with the number of checks waiting for it. The Judge also
  has **Show the scene**, which opens the screen for every player with a
  character in the party. Until then a player reads "The Judge has not shown the
  scene yet."
- **The party** stands under it, a tile for each member. The one pressed is who is looking:
  each check they can make has a button to assign them, and the others are grey
  and say why.
- **Look into**, the first tab, has one entry for the room and one for each thing and
  each body, with its checks. A clue found is written on its entry.
- **Looked through**, a tab, lists what is finished. **Look again** puts one back.
- **Found**, a tab, lists each item found under who found it and where. **Share it
  out** opens the treasure pot.

A player sees only what the Judge has shown. The Judge also has the
tabs **Notes**, on the place, and **What happened**, throw by throw.

## Search a place

This is a party of your own, with Mara in it, standing at Old gatehouse, a
location of your own. The party sheet is open.

1. Open the **Expedition → Turn plan** tab. Press **Search here**. You see **1 place still to look into**.
2. Press **Mara**. You see **Looking now: press a lit check**.
3. Press **Assign Mara** on **Search methodically**. You see **Spend a turn (1 check)**.
4. Press **Spend a turn (1 check)**. You see **Turn 1**.
5. Press **End search**. You see **Post what turned up, and who found it, to chat**.
6. Press **End search**.

A member's tile can also be dragged onto a check. **Round** resolves every hasty
check assigned, a round each, at once. **Spend a turn** spends one turn on the
party's clock, and a longer check resolves when its last turn is spent. A right
click on either opens the throws first, to change a figure for this once.

On a player's seat both buttons ask the Judge, and a player assigns their own
characters only. Each member throws for themself, and the Judges get a whispered
card with the throw. The table sees what was found, or a line saying there may be
something more here.

**Set by hand.** Beside each check the Judge has three small buttons: not checked,
found nothing, found. Pressing one sets the result with no throw and no turn
spent.

## The room and the bodies

**The room** holds the hoard of the creatures that lived there (JJ 124). One
search of the room finds everything hidden within the searcher's reach
(RR 265). It never turns out a body.

**A body** is searched by itself: what it carried, then what it hid. **Parts to
harvest** on its entry lists what its monster's sheet says can be cut from it
(MM 371-372). A member who can do it has **… harvests it** beside the part. The
work takes turns, which **Spend a turn** pays, and the part then joins the loot.
The tick beside a part is the Judge's, and takes it with no turn spent.

To change a part, the Judge presses the body's name. The **Parts** tab of the column on
the right has each part's kind, worth, turns, and whether anyone may take it. **The table knows
of these parts** lists them on the players' screens. The kind is first guessed
from the part's name, so check it. What a part may hold as a magic component is
not identified here.

The book icon on a body opens its own sheet, for a seat that may open it.

## Hide something

The Judge drops an item on an entry, or on one of its checks, to hide it there.
Pressing an entry's name opens it in the right column, whose **Waiting** tab lets each item
be moved to another place or check. **End search** lists what was never looked
into, and closes the search on every seat. The next search of the place still
holds what nobody found.

## Share the loot

In the pot, each item says who found it and where. The members of the party are
buttons there: with one of them picked, each item's **Take** button reads
**… takes it** and its tooltip has the load they would carry. With nobody picked,
**Take** asks who.

## Key a place

A thing is a trap, an obstacle or a condition keyed to a place, dragged from the
**Hazards** folder of the library's Item compendium (after **Import everything**) or your Items. Any
other item dropped there goes to the place's goods.

On the sheet of Old cellar, a location of your own, as a Judge, with a trap of
your own in place of the Loose flagstone:

1. Open the **Place → Things** tab. Open the **Items** sidebar tab.
2. Drag **Loose flagstone** from the sidebar onto the window. Press **Loose flagstone**.
3. Open the **Checks** tab. Type `The mortar is fresh` under **Yields**.

Each row summarizes a thing's two checks, and the scene screen shows the same
fields once the Judge presses a thing's name there.

**Holds**, a tab of the same thing, sets the hoards and items found at
it, so a place can be stocked before anyone looks. **A container** adds a chest or
the like with no item, and its **Lock** tab holds the lock and its key. A trap on it
is a thing of its own, and **Behind**, on the trap's **Thing** tab, names the chest's
check that shows it.

### Set how a thing is found

On the same sheet, with that thing open:

1. Open the **Thing** tab. Tick **Hidden from the table**.
2. Type `Something scrapes` under **Line the table sees, optional**.
3. Open the **Checks** tab. Tick **Others may look hastily (RR ch. 6)**.
4. Type `3` under **Turns**.

A hidden thing is unseen until shown, and **Behind (a clue that shows it)** names
another thing whose find shows it. A blank line for the table uses generic words
after a check; each crossing field's tooltip names its page.

### Ask for a proficiency

A check can be a member's own imported throw at their level, whose figure only
the Judges see.

On the same sheet:

1. Open the **Checks** tab. Pick **Proficiency…** under **Check**.

The **Proficiency** picker that then appears names Theology, Naturalism, Magical
Engineering, Loremastery or another your world holds. A member without it gets
the vague hint at a hasty check and cannot be assigned a methodical one. One who
has it with no imported throw cannot be assigned either, and the picker's tooltip
names the page. A proficiency whose page prints no throw is made, not rolled.

### Take a thing off

On the same sheet:

1. Press **Remove**. You see **Nothing is keyed at this place yet**.

The document the thing pointed at stays.

### Set an obstacle's crossing

**Crossing**, for an obstacle only, holds what the party sheet's crossing reads
for this place: a climb's length and depth, a jump's gap and depth, a squeeze's
shape and length, or a swim's water penalty.

On the sheet of Dry well, another location of your own, with Broken span a jump
hazard of your own:

1. Open the **Place → Things** tab. Open the **Items** sidebar tab.
2. Drag **Broken span** from the sidebar onto the window. Press **Broken span**.
3. Open the **Crossing** tab. Type `15` under **Gap (ft)**. Type `10` under **Depth (ft)**.

The penalty list holds the imported steps, *None* and *Larger…*, the last opening
**Larger penalty**. *Not set* or a blank removes the value, leaving the crossing's
own default. A jump's landing save, a stuck member's wiggle and a swim read the
member's own Acrobatics, Contortionism and Swimming abilities (the party sheet's
**Expedition → Crossing** tab); an ability row with no figure cannot roll until it
is imported or given a saving-throw row.

### Make a thing of your own

1. Open the **Items** sidebar tab. Press **Create Item**.
2. Type `Rusted grate` under **Name**. Pick **Trap** under **Type**.
3. Press **Create Item**. You see **Trap: Rusted grate**.

An obstacle or a condition is the **Hazard** type. A keyed place survives the
world-start clean-up of empty places
([Places and storage](location.md#make-a-place)).

## Common problems

- **Search the scene does nothing but warn.** The party's token is not on the
  map, or not inside a place's area: the room has no place, or the token is
  outside it.
- **A player's screen is empty.** The Judge has not pressed Show the scene.
- **A player's Round does nothing.** It asked the Judge. Only the Judge's
  press resolves.
- **The Things tab is missing.** It is a Judge's tab. A player's sheet
  has none.
- **The From the map list is empty.** It lists the doors inside the place's area, and the secret doors of the map where the place is the whole map. Old-style trap zones are not listed; they are keyed as things instead. A place whose Region is on another scene reads as the whole map.
