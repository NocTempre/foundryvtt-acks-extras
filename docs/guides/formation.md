# Exploration formations

A **formation** is the party as one thing: a marching order, one token on the
map, one exploration clock, and party-wide checks that resolve every member.

## Build one

- **Add to party**, on the token HUD of the party's selected tokens, makes a
  party of them on the map.
- A party's sheet opens from its actor in the Actors sidebar.
- The **Party Sheet** macro opens the party's sheet (`Compendium Packs → ACKS II
  — Extras → Macros → ACKS Extras Macros`).

Members take roles — front, flank, rear, mapper, light-bearer — and the order is
the marching order. The party actor itself holds almost nothing; the formation
record holds the state.

When a formation takes the field, member tokens are stashed and one party token
stands in their place. Disbanding restores every stashed token to where it came
from.

Players choose who comes along. Once the party's token is on the map, **Bring
into the party** is on the HUD of a player's own token. **Yours to bring in**,
on the sheet's Order tab, lists their people who are in no party, henchmen with
no token on the map among them; pressing one, or dragging it from the Actors
sidebar, brings it in. A member taken out has their token back beside the party
token if they had one. A player moves only what they own and the table sees each
move in chat. During a combat the moves still work, and a member taken out keeps
the token they are fighting on. The Judge can still add or remove anyone.

A creature a spell called to your side leaves the party when its control ends:
from inside the party token it is set down hostile beside it, and one already
out stays where it stands. The chat card says who left. With no party token on a
scene it stays on the roster, hostile, until **Remove from the formation** takes
it out. Any other member set to Hostile stays, named in a warning on the
**Order** tab. Dropping a departed creature's token on the open sheet, or **Add
to party** on its HUD, puts it back.

### Make a party

1. Open the **Actors** sidebar tab. Press **Create Actor**.
2. Type `Lantern company` under **Name**. Pick **Party Formation** under **Type**.
3. Press **Create Actor**. You see **Lantern company**.

### Add members from the Actors sidebar

1. Open the **Actors** sidebar tab. Open the **People → Order** tab.
2. Drag **Ilsa Varne** from the sidebar onto the window. Drag **Bran Oke** from the sidebar onto the window. You see **Bran Oke**.

   ![](../releases/v11.13.0/formation-membership.png)

   *The Order tab with two members in the column.*

### Take a member out

1. Press **Remove from the formation** on **Bran Oke**.

## The party sheet

The party's name sits in the window's title bar, and its crest opens the
marching order. **Header scene** in the window's menu lays a picture across the bar. The mode it travels in is picked at the head of the **Dungeon**,
**Kept together**, **Wilderness**, **City** or **Sea** tab. A warning stands on the tab that puts it
right, whose name in the side column carries a triangle. Below is the party's picture between rails of square cells, the
same cells in every mode:

- **The saves**, left of the picture: every member throws the one pressed, on
  one card. **Magical source** says the throws are against magic, so each
  member's bonuses against magic count.
- **The figures**: hit points (how many are hurt), supplies (days of food and
  water), mouths (who eats), pace and light, as the mode reads them. Hit points
  open their adjuster, supplies rations, pace switches careful and hurried (on a
  journey it opens Movement), and mouths and light open the marching order and
  the kit.
- **The quick tools**: the encounter throw, the party's checks, a search, the
  pause and experience.
- **The reading**: the mode (on a journey the day, hex and season), the clock,
  the territory and what the party follows, its heads, the pause and whether it is
  astray (your seat).
- **The sheet tools**: picture, ownership, **Tweaks** (the
  wandering-monster table where no zone names one), the **Key** to every
  glyph (**People → Key**) and the chevron that
  folds the tabs away.

Groups down the side hold the tabs. **Expedition** has the one named by the
mode (**Dungeon**, **Kept together**, **Wilderness**, **City** or **Sea**, that mode's actions at its head),
and, while a camp stands, **Camp**. **Surroundings** has the country, its points, waters and
wind, foraging, the sky and **Sightings** (what the road and city turned up, and a journey's log).
**People** has the marching order (**Order**, **Train** or **Company**),
**Skills**, **Standing**, **About** and **Key**, **Gear** the lights, the spells (**Kit**) and the **Maps** and, on your seat alone,
**Judge** your own pages. The chevron folds them away, leaving the frame, remembered per party. Each tab scrolls on
its own and keeps its place, and the window follows the type size setting.

### Roll a save and fold the tabs

1. Press **MAG**. Press **PAR**. The chat shows **saving throw**.
2. Press **Key: what each glyph is**. You see **Key**.
3. Press **Hide the panel**.
4. Press **Show the panel**. You see **Expedition**.

   ![](../releases/v11.4.0/formation-frame.png)

   *The party sheet on its Order tab.*

A player's sheet is the same frame with what they own. An owner of a member has
the saves rail and Supplies press for their own members, the Skills tab and the
methodical search (delve, city or kept together), and the head presses of the party's mode
(Rest a turn, Hurried, a hop to a place not hidden, Next hex, Work the country,
End day), which the Judge's client runs and announces; **Turn** and **Round**
ask the Judge, and a line says so. An owner of every member can deal experience,
the party's owner edits its description, and a Trusted one its image. The
encounter throw, journey search, Pause, Tweaks, Ownership, Undo, Hunted here and
the Judge pages stay yours; hit points only read there, and mouths and light still
open their tabs.

## Deploying, and which way the column points

A combat deploy lays the marching order out as a block: files abreast, ranks
behind, **facing the way the party token faces**. The heading is the token's own
rotation snapped to a cardinal — core rotates the token every time it is dragged
or walked, so the party token records which way the party last marched, and
Shift+scroll on the selected token turns the whole deploy.

An unrotated token faces **south**, so a party whose token has never turned
deploys its column trailing away to the **north**, and one facing north trails
it south.

The party token is **the head of a marching column**. It is one square, and the
rest of the party is drawn behind it on the squares it walked: each member's
portrait on a square tinted in the party's colour, files abreast at the
frontage, ranks following the head around every corner. Turned by hand, the
column straightens out behind the new facing. Walls hold it in: a file with a
wall on the right steps to the left instead, and where the corridor is narrower
than the frontage the members who do not fit march in the next rank. A combat
deploy puts each member's token on the square their portrait stood on. Players
see the column only where they can see the squares it stands on.

With the Revised Rulebook's **Rules tables** imported, the column is spaced as
the book spaces one: each member's square is as wide as their frontage (wider
for a weapon that takes more), files sit side by side and ranks one rank
interval apart. A combat deploy puts each token on its square's spot, even
between grid squares (it snaps when first moved), unless a wall would touch it,
when it takes a grid square. Until the import the column keeps one member to a
square.

- **Rules tables**, in the **Reimport One Shelf (GM)** macro, brings them in
  with your books open on that seat, as does Import Everything (`Compendium
  Packs → ACKS II — Extras → Macros → ACKS Extras Macros → Import from your
  books`).
- The rules tables compendium shows what arrived, and the three frontage rows are
  edited there (`Compendium Packs tab → ACKS Extras — Rules Tables → Formation`).

1. The map shows **Lantern company**.

   ![](../releases/v11.14.2/formation-column.png)

   *A party's marching column behind its token.*

Two controls at the head of **People → About** set this per party:

- **On the map**: *Marching order* (the column above), or *Fixed size*, where
  the party token keeps whatever size you give it and no column is drawn. A
  party left on the world's default follows **Party token on the map**
  (`Settings tab → Game Settings → ACKS II — Extras`).
- **Column tint**: the colour of the column's squares, or left empty the party
  token's disposition colour.

On a hex map, a gridless map or a map measured in miles there is no column:
everyone stands at the party token.

### Set how the column shows

1. Open the **People → Order** tab. Type `2` under **Frontage**.
2. Open the **People → About** tab. Type `#336699` under **Column tint**.
3. Pick **Fixed size** under **On the map**.

### The party token and a fight

**Adding the party token to a combat** (the combat button on its HUD) deploys
the party: every member who can fight goes out as a token with a combatant of
its own, and the party token is hidden. **Adding it to the same combat again**
gathers the party: the members' combatants leave the tracker, their tokens go
back inside the party token, and the party token shows again. **End Combat**
gathers the party too. Gathering from the token leaves the encounter itself in
the tracker until you delete it.

Only the party's own token does this. A copy of it (pasted, or left by a
duplicated scene) keeps its combatant, deploys nobody and whispers you that it
is not the party's token; the party's real token stays in charge, and a copy
moved or turned bills no travel. A party actor's token placed by hand while the
party already has one is refused with a warning. **Repair this world** lists
extra party tokens and fixes the ones safe to remove (`Settings tab → Game
Settings → ACKS II — Extras → Repair this world → Open the repair tool`, or the
**Repair This World (GM)** macro).

## Saved marching orders

A saved order keeps the current arrangement under a name, to be put back or
deleted later. Saving under a name already in use replaces that order. The party
token's HUD carries a **Form up** button, for the Judge and for a player who
owns a member of the party, once an order is saved, that applies a saved order
and gathers everyone on the map back inside the token. With one order saved the
button applies it outright; with several it asks, and offers Delete only to
someone allowed to change world settings. It is refused during a combat.

A saved order records the shape — who stands where, their roles, how many march
abreast — and nothing else, so restoring one can lose an arrangement but never a
character. Someone saved but gone is dropped and the line closes up; someone new
keeps the back rank. A role whose gear the character no longer carries is not
restored, and the chat line names who.

### Keep and load a marching order

1. Open the **People → Order** tab. Press **Save order**.
2. Type `Stair file` under **Name this marching order**. Press **Save order**.
3. You see **Load order**. Press **Load order**. You see **Form up**.

   ![](../releases/v4.8.0/formation-marching-orders.png)

   *Picking a saved marching order.*

4. Pick **Stair file — 2 named, 2 abreast** under **Marching order**. Press **Form up**.
5. You see **Load order**. Press **Load order**.
6. Pick **Stair file — 2 named, 2 abreast** under **Marching order**. Press **Delete**.

A macro makes the same calls through `acksExtras.formation.marchingOrders`
([reference](https://noctempre.github.io/foundryvtt-acks-extras/reference/api/formation/#marchingorders)).

## Overland travel

The party sheet's first tab, named for the mode and headed by the clock strip,
serves every kind of travel: turns in a dungeon, miles and hours on a journey,
blocks in a city, and **Kept together** on any other map, where walking takes no
time. The mode is picked at the head of that tab. A
map set up as wilderness or city picks it when the party token lands there, as
does, unless you said otherwise, a map with cells a mile or more across (read as
wilderness), including when its grid distance or units are set afterwards. A
party arriving on a monster's lair Scene rolls that lair once, on the wilderness
line; the count is a line on its place sheet
([location](location.md#a-place-that-is-a-lair)).

### Take the party on a journey

1. Open the **Expedition** tab. Pick **Journey** under **Mode**. Open the **Expedition → Wilderness** tab.

   ![](../releases/v2026.11.14/formation-plate.png)

   *The sheet on a journey: the tabs it gains, on the Wilderness tab.*

Every number behind this section is printed in your books and arrives through
**the importer**. Until you have imported them the strip still works, and a step
it cannot price carries no figure — it never guesses a distance, a target or a
toll.

### The day

Dragging the party token walks the day; an hour or more asks the table first (see
[Traveling together](#traveling-together)). The strip reads how fast the order moves
(miles an hour, and miles in a day's march), how far it has come and how many
hours that took against the hours the day holds, which hex it stands in and how
many it has entered, when the next encounter throw falls, and the world clock
with day or night and the hours left to dusk or dawn. The clock runs as the
miles are spent: torches and tracked spells burn down on the road exactly as
they do underground.

The rest of the day stands on tabs of its own, one subject to a tab: **Day**,
**Movement**, **Stores**, **Night** and **Base** beside Wilderness under
**Expedition**, and **Country**, **Points**, **Forage** and **Sky** under
**Surroundings**.

What the order is crossing is read off the map under the party token. The
**Surroundings → Country** tab shows it as four cards — the **ground**,
the **road**, whether the party is **following** a river or a route it already
knows, and the **territory** — with the table its encounters draw on beneath
them; on your seat the **Sky** tab reads the **climate** the same way. Each
answer comes from the hex the token stands in, as the map's Regions say it and
the roads and rivers you drew cross it (see [Painting the
country](battlemap.md#painting-the-country)); where the map says nothing, from
what the scene says of its own country; and on a map that says nothing at all,
from whatever the party had been given before. Players see the cards. Your seat
also shows where each answer came from, and a card whose hex no Region answers
for offers **Draw a Region here**, which shows the map with Foundry's Region tools open.

On a journey the party's picture becomes a drawing of the hex the token stands
in: the scene's own background under it, tinted by the ground a Region gives it, the
roads and rivers that cross it, the points of interest the party has found (on
your seat the ones it has not found as well, as dashed rings) and the party's
mark at its middle. A square grid draws the square; a map with no grid draws a
square one grid unit across. The drawing is not a button: the picture itself is
changed from the sheet tools.

Your own word goes on **Judge → Judge's hand**: one select for
each of the six — ground, encounter table, territory, climate, road and
following — with what the map reads there written beside it. A choice there
stands over the map until cleared. A card your word overrides wears an
**Override** chip with its own clear; a card whose word stands where the map has
nothing to say, yours or one the sheet held from before, wears a pen mark with a
clear of its own. A ground you give takes the encounter table with it, unless
you name a table too. A route the party already knows is declared there by you
alone, because nothing on the map draws one.

The **Expedition → Movement** tab heads with who is setting the party's pace and on what, how many
ride, are carried and walk, and the pace, whose tooltip gives each member's. A
gold chip says when a faster ride is there to take. Below it are five tiles — on
foot, mounted, by vehicle, flying and by vessel. Without your touching them the
lit tile is how the party moves right now, read off who is on what, and it
decides which of everything else the party actually meets. A flier ignores roads
entirely; a vessel ignores the ground, and over a river or a coast it draws its
encounters from the river's table.

Players see all of this and press none of it. A tile you press is your word for
the whole party, shown as **Set for the group**: on foot takes everyone off
everything, mounted and by vehicle put each member on the fastest of that kind
they have, by vessel puts them aboard, and flying moves nobody. Your word
outranks what a member picked for themselves, and their pick comes back when you
clear it. **Back to automatic** clears it, and **Undo the arrangement** puts
everyone back where your last press found them.

What each member travels on is theirs to say, on the Order tab's row beneath
their name: **Automatic**, **On foot**, or a ride, with each ride's pace beside
it. A ride counts for a member when the same player owns both, in the train or
not, and a wagon someone in the party is already in counts for everyone, so a
hireling no player owns can board it. **Fastest for all** at the head of that
tab gives each member their pick, or the fastest they have. A member's speed,
encumbrance and dark-sight chips, a train row's pace and station count and a
stack's body count each say in a tooltip what the figure was made from.

The party also does this by itself. A member who joins takes their ride, and at
each dawn on a journey everyone without a pick of their own takes the fastest
they have, and a note tells you who moved. Nothing moves while your word stands,
in a fight, or for a member who is down, left behind, out on the map, carrying a
casualty or at a station. A world with no calendar has its dawn when you end the
day. A ride nobody is on goes to the first of that player's parties to meet a
dawn, so a spare horse kept for a second party stays with it only while someone
rides it.

The **Sky** section is the day's weather; the **Day** section is one **kind of
day** (a dedicated march, a forced march, or a day in camp), the **ancillary
hours** you give to travel, foraging, hunting, searching or rest (how many a day
kind leaves you is an imported figure), and the hour's own word, the world
clock's or yours. An hour given to travel adds an hour to the day's march. With
no camp standing the Day tab also takes the party's declarations: how many
**traps** the order managed today, and **Water at hand**. While a camp stands
they are on the Camp tab.

The sky's season is read from the world calendar where it can be: the
**Calendar seasons** setting, in Game Settings, lists the generator's
seasons in your calendar's own order, for a calendar whose season names the
module does not know; left blank, the names are matched. Where Simple Calendar
Reborn runs, its calendar and its seasons are the ones read. The Sky section's
season select opens on **From the calendar**, which follows the clock; any
other choice sets the season by hand until **From the calendar** is picked
again.

Above it stand the world's date and time. A seat that may change world settings
moves them there ([Move the world's clock](#move-the-worlds-clock)); with Simple
Calendar Reborn its own window, by **Open calendar**, stands in for **Set…**.

**Fronts**, in the Sky section's weather block, applies a weather front's drift
to each day's throws (JJ ch. 2); until the Judges Journal's rules tables are
imported, ticking it changes nothing.

Under the sky's chips a list says what today's weather does: the penalty on a
search, a survey, the navigation throw and a tracker's hours, on foraging for
firewood or water, how far the party can be seen, a flier's storm, what a
night's rest needs and the sickness a run of such days risks. Every figure is
read from your own weather pages by the importer; until they are imported the
list stays empty, and nothing is charged. Each card that pays one of these
penalties names the weather on its own line.

### Choose how the party moves

1. Open the **Expedition → Movement** tab. Press **On foot**. You see **Set for the group**.

   ![](../releases/v11.13.0/formation-movement.png)

   *How the party moves, set for the group.*

2. Press **Flying**. Type `3` under **Hours aloft**. Type `8` under **Of a day of**.

   ![](../releases/v2026.11.14/formation-flight.png)

   *Flying, with the hours aloft and the length of the day.*

3. Press **Back to automatic**.

### Declare the day

1. Press **Pause the clock**. Press **Resume the clock**.
2. Open the **Expedition → Day** tab. Type `1` under **Traps managed**. Tick **Water at hand**.

**End day**, at the head of the Wilderness tab and of the Dungeon tab, closes the day: it feeds the
order and takes what it fed out of the packs (see The camp), walks every body's
hunger, thirst and exposure one step, writes the miles and hours actually walked
into the log, and moves the calendar to the next dawn. It owes an encounter
throw for each batch of traps managed and carries the odd traps to tomorrow. Two
cards, posted to everyone in chat, follow on a day that has them. **The
weather's toll** carries the sun's burn, the heat's save for a body in heavy
armour, the frostbite save for a hypothermic one and the sickness throw when a
run of bad days comes due; a body that fails is marked Frostbitten or Diseased,
and what that does is resolved from your book (RR 277-279). **The night's rest**
says for each body whether the night was restful and where its fatigue stands,
which the module keeps as the Fatigued condition on the body. A restful night
also brings back a caster's castings once enough of its hours count (RR 179), and on a day set to Camp each
member who can heal naturally adds the day's healing die to their hit points,
once a day; the row says why anyone gets nothing. A march day heals nothing, and
until the rules tables are imported neither does a Camp day.

### Resting together

**End day**, and **Rest** on a caster's sheet, ask the table before any time
passes. The question opens for every connected player who has a character in a
party, since time passes for all of them. The Judge answers for characters
nobody connected plays. Nothing starts until everybody has pressed **Advance**.
**Not yet** holds it back. The hours are the Judge's to change, and the Judge's
**Start now** waits for nobody; both are grey for a player. Closed by whoever asked, or by the Judge, the
question is taken back. Closed by anybody else, the window is only put away, and
**End day** or **Rest** shows it again.

Then the hours run on every screen, about a second and a half to an hour, and
the world's clock moves once, at the end or at a stop. Anyone who was asked can
press **Stop**; a fight's first round and pausing Foundry itself stop it too. A stop
keeps the whole hours that have passed. While no Judge is connected the hours stand
still, and they go on when one is back. A clock moved meanwhile, by a caravan's
**Next day** or by hand, counts toward the rest, so the party still wakes at the
hour the question named. From there the table can be asked for
the rest of the hours, or the Judge ends it: the hours have passed, but the
day stays open, and nobody is fed, healed or given castings. A break of more than
a turn stops that day's healing (RR 301).

Where the clock passes a dawn while the table is still being asked, the party's day
ends there. Its food and water are used, nobody heals, hours slept before the
question count toward the night, and the question stands
for the next dawn.

The night's encounter throws are made once a night, as the hours start (JJ 41), on
a card only the Judge sees, and the rest stops at the hour of the encounter. The Judge's
window says how many hours are left until then, and the Judge can change the
figure.

**End day** runs to the next dawn, and a **Rest** that runs through a dawn closes
the day as **End day** does. Late in the night fewer hours are left than castings
need, so the Judge can type more hours, or a caster can press **Rest** for what is
missing. Only the party that rests has its day closed and its castings back. Two
parties that sleep the same night rest one after the other on the one clock; for
the second, turn **Advance the world clock** off while its day is closed. Settings tab → Game Settings → ACKS II — Extras →
Automations → **Ask the table before the hours pass** turns the question off. The
day then closes at once, as it also does where the module may not move the
world's clock.

### Traveling together

A party token drawn an hour or more across a wilderness map stays where it is
and asks the same question first. The question names the hours and, on a hex
map, the hex the way ends in. They are priced on the ground the way crosses.

Once everybody agrees the hours run and the token goes hex by hex, or an hour's
walk at a time on a map without hexes. Each hex spends its miles, moves the
world's clock and makes its encounter throw as a drag does. The walk stops in
the hex where something is met, once where the day's march is over or dusk has
fallen, and wherever **Stop** is pressed. The party then stands in the hex it
last entered, and hours spent toward the next one do not count. From there the
table can be asked for the rest of the way, or the Judge ends it with **Stay
here**. The Judge can change the hours of the whole way in the question; that
overrides the party's own speed for this way alone. When the march is over the
Judge is asked whether to push on, as below, and a forced march stops the walk
again at its own end. Two parties that march the same day do so one after the
other on the one clock.

A way of less than an hour, and any move while the clock is paused, is walked at
the drag. A way of more than 24 hours is cut there. Dungeons and cities count
their own turns and ask nothing, and neither do a caravan's **Next day**, **Next
hex** and a walk to a place's pin. The switch is the same as for resting.

### When the day has been walked

Once the day's hours have been walked, or the party marches on after dark,
moving the token asks:

1. You see **Push on (forced march)**.

   ![](../releases/v5.8.0/formation-day-end.png)

   *The question put to a party still marching after dark.*

2. Press **Not yet**.

It is never answered for you, since ending a day spends the provisions, settles
the ground, rolls tomorrow's sky and moves the calendar, and pushing on is a
forced march with its price. It is put once, and again if pushing on bought more
road. **Pause the clock**, among the quick tools, stops a drag from spending
anything, for when the token has to be moved and the party has not.

### Move the world's clock

1. Open the **Surroundings → Sky** tab. Press **+1 hour**. Press **−1 hour**.
2. Press **+1 day**. Press **−1 day**.

   ![](../releases/v2026.11.14/formation-weather.png)

   *The Sky section: the season, the day's weather, and the world's clock.*

3. Press **Set…**. Press **Set the date and time**.

### Give your own word for the country

1. Open the **Judge → Judge's hand** tab. Pick **Hills** under **Ground**.
2. Pick **Paved road** under **Road**.

   ![](../releases/v11.4.0/formation-judges-hand.png)

   *The Judge's hand: the ground and the road given by hand.*

3. Open the **Judge → What they see** tab. Tick **Unknown country**. Tick **The believed hex**.

   ![](../releases/v11.4.0/formation-shown-unknown.png)

   *Unknown country, with the believed hex shown to the players.*

### The camp

The **Expedition → Stores** tab is what the party is
living on: how many days of food and water the packs hold across the mouths in
the order, and who is going short. Food and water are **pooled** — one member's
rations feed the whole order — and dealt by a policy you choose in Game Settings
(**How a short day is shared**): evenly, so everyone goes equally short, or by
triage, so as many as possible eat properly. The strip shows the days of food
and water to the players too.

**Make camp**, beside **End day** on the Wilderness tab (and on the City tab
while the party is holed up), puts the members who can sleep to sleep around the
party token, or inside it where one cell spans miles. The Camp tab lists who
is asleep, with the Judge's **Wake**, **Sleep** and **Wake all**; a member who
is down stays out of the camp. **End day** while camped is the night, **Break
camp** wakes and gathers everyone and closes nothing, and moving the party token
breaks the camp.

**End day** spends what it deals. Each mouth's share comes out of its own pack
first (a stack has none), then out of the rest of the order's in marching-grid
order. Food leaves a pack as units: a ration worth several days is eaten a day
at a time, and an emptied stack stays on the sheet at zero. Water leaves the
vessels: each keeps what is left in it, an emptied vessel stays in the pack, and
the days of water on the Stores tab are what the vessels hold now. What is
left in a vessel can be typed on the item (the **Left, days** field under
**Provision** on its **Details → Supply** tab). A barrel with nothing packed in it is a vessel. Water found by foraging is a stack
counted in the days found, no vessel: drinking lowers its quantity as eating
lowers found food, and Vessels and Refill leave it alone. With **Water at hand**, or
following a river, End day has everyone drink there and fills the vessels. The **Supplies** press
and End day spend through one routine and the press marks the member or stack it
fed, so one the press fed for the day is not fed again when you end it, and one
it fed only part of a day is dealt only the rest.

A member short of a day who carries food or water that has no size has that
ladder left as it was, not advanced: **The weather's toll** card names them, the
items and the page that prints the size. End day counts the item once its **Days
per unit** is set (the member's sheet → **Inventory** tab → the item's sheet,
armed with the pencil → **Details → Supply** tab → **Provision**).

An item counts as food or water by what it is: an imported ration or vessel, a
name that reads as one (a ration, a waterskin, an empty barrel) on a good of type item, or the
**Provides** control on its **Supply** tab, which works on any good and also
says the opposite for an item that only looks like one. A vessel may hold only
part of a person's day, so the days of water are the sum of what the vessels
hold, not a count of vessels. The **Food** and **Water** figures on the Stores
tab show their parts in a tooltip: each item carried, its size and where the
size was read, and the people it is shared across. When a day's supply cannot
give everyone a whole day, an even share deals a full portion, a half portion or
none, nothing between; of water, a share under a half is still drunk and counts as such.

**Vessels** lists every water vessel a member carries, with what is left of it
(or *empty*, or the page that prints its size where it has none). **Refill**,
beside the caption, fills every sized vessel carried by a member you own; a
Judge owns every member. It says so when no water is marked near, and fills them still. What is left is also set on the item's **Supply** tab.

**Going without** lists every member with a hunger rung and a thirst rung. The
seat that owns a member gets a menu for each rung and can set it by hand; any
other seat reads the word. A rung set by hand wears a small *set by hand* mark,
and the next **End day** that steps that ladder goes on from the rung set and
takes the mark off. Hunger does not step down on short commons, only when the
body is fed, so a hunger rung set high stays until then. Exposure and
**CON lost**, a field you can type in, stand at the end of each member's row. The
rungs are conditions on the member's token, and the Constitution lost is an effect
that lowers the score on the sheet until it is given back. When none is left, a card
tells the Judge, and nothing else happens to the member. Two boxes in the automations
form (**Settings tab → Game Settings → ACKS II — Extras**) turn off the marks and the drinking.

**The night** is one row a head, on the **Night** tab, of a journey and of any
camp. The **Camp** tab, which stands from Make camp until Break camp, holds the
stores and who sleeps. A marching day is not automatically a day spent unprotected, so the
module does not assume one: each head's row holds the **Hours** in the open and
the marks **Fire**, **Wet**, **Armour**, **Sleepless** and
**Steals** (while foraging). The module reads each member's kit for shelter. In
mild weather the hours field is greyed, because there is nothing to count. A
seat changes the rows it owns; the Judge changes all. **Water at hand**, on the
Day or the Camp tab, is the party's word that water needs no throw; following a river
says so by itself. **Armour** has each such sleeper throw, and the
night's rest card says who slept badly and how many rounds each needs to don
their kit.
On a rest day (**Camp**) with a member who holds Healing, each row also holds
**Tended by**: the module suggests a healer for the worst hurt first, up to how
many that healer can tend, and the list also holds the other healers and **nobody**. A healer with
patients does not recover by rest that day, so a hurt healer is never suggested.
The night's rest card shows what the care added.
A right click on **End day** opens the night's own rolls first: each sleeper in
armour's throw and each body's day of rest, to change for one night or to save.

**Night light**, on the **Surroundings → Sky** tab, is what a night encounter is
seen by: a full moon, a half moon or starlight. A party that shows a light after
dark, or rests by a fire, is seen at any distance. With none set the card reads
the night as by day and says so. The card also names who is asleep.

### Make and break camp

1. Open the **Expedition → Wilderness** tab. Press **Make camp**. You see **Break camp**.

   ![](../releases/v2026.11.29/formation-camp-section.png)

   *The Camp tab after Make camp.*

2. Press **Break camp**. You see **Make camp**.
3. Press **End day**. Press **Start now**. Press **Stop**. Press **End the rest**.

**Work the country**, at the head of the Wilderness tab and at the foot of the **Surroundings → Forage** tab, rolls whatever the
day's hours were spent on: foraging for food, water and firewood, or hunting.
What is found is deposited on the people who found it, and every attempt is
reported — including the ones that turned up nothing. The party's water is
thrown by a member you pick: on the Forage tab, where two or more members
may throw, **Water thrown by** lists them, the best marked *(best)* and, for the
Judge, each one's own throw beside the name. The pick applies to the next Work
the country and is not kept, and the chat card says who threw. Left on *The
party's best*, the best throws as before.

**Search an hour**, the magnifying glass among the quick tools, spends one of
the day's set-aside hours looking, runs the clock an hour, and owes an encounter
throw whatever it finds. **Something here**, at the foot of the **Surroundings → Points** tab,
is how the hour is answered: *From the stock* reads the hex's own stock (below);
*Yes* and *No* are your word, and the stock is left alone. **Looking for**
narrows the search to one point the party has not yet found, or to *Elsewhere* —
a search for something that is not there. A find with one candidate is marked
found; with several, the whispered card lists them for you to mark the one they
came upon. A tracker in the order adds the Tracking bonus; if that figure is not
imported the card carries no line for it and throws without it.

### This hex

Lairs are the map's, not the party's. **Stock this hex** rolls the hex's lairs
from your imported tables (the terrain's dice, the share a settled territory
keeps, and the valuable, dangerous and unique terrain that replaces some) and
draws each through the encounter chain, so a monster lair is the monster the
chain would meet. A typed count overrides the roll, and a terrain with no
imported row asks for one. The stock is kept on the scene, under the hex, so two
parties crossing the same hex find the same things and a party that never comes
back leaves them where they were. The section names the world-clock day the hex
was stocked, so an old stock is plain to see. Nothing restocks a hex by itself:
**Restock** replaces the stock with its finds and its survey, and asks first.

The **Surroundings → Points** tab lists each point with
its kind, whether this party has found it, and three buttons: **Found**, **Make
it a place** (a location actor and a hidden token at the hex's centre, revealed
when the party has found it) and **Remove**. Once the hex is stocked, **Add a
point** places one of your own. **Survey the hex** throws Land Surveying for the
first member of the order who holds it; a success tells the true count, a
botched throw tells a confidently wrong one, and anything else tells nothing
yet. The card shows you the truth beside what the surveyor believes, and **Tell
the party** posts the surveyor's count publicly in the same words either way. A
surveyor also tries by themselves after each search hour until they have an
assessment. **Clear** removes the stock.

A lost party searches and surveys where it really stands — the hidden marker's
hex — not where it believes it is, and cannot make a place there until it knows.

### Encounters

**Encounter throw**, the die among the quick tools on a journey, runs the whole
wilderness chain and whispers one card: every roll, the creature or find, its
distance and the chance to evade. A creature your world or your imported library
holds is linked. **Journey encounter throws** is on by default: every
encounter-table hex the party walks throws by itself — a crossing on a map drawn
at the table's own hex width, or that many miles on any other map; the strip
says when the next one falls — and **End day** throws whatever the day owed. Day
and night are read from the world clock, or from the hour you set in the Day
section.

When the throw lands on a terrain encounter, the card also rolls what that
result leads to. Each table it names is rolled on its own die, and the terrain's
treasure type or ruin modifier is read from the terrain the throw drew on, so
the whole find is on one card. A result that hands off — a double, a monster, an
either-or, a despoiling — is drawn through the chain and shown indented beneath
it. A result the module does not follow, or a table your import lacks, tells you
to draw from your book.

On the sheet of a party on a journey:

1. Press **Encounter throw**. The chat shows **Wilderness encounter throw**.

   ![](../releases/v9.5.0/formation-terrain-encounter.png)

### The navigation throw

Off the road a party can lose its way, and the day's first step away from one
decides it. The first time in a day that the party token is dragged off a road,
or you press **Next hex** there, the navigation throw is made for the order and
whispered to you; a player's drag sets it off, and the player sees nothing of
it. A day, for the throw, ends when the calendar's day changes or when you press
**End day**, whichever comes first, so a clock that keeps no calendar still
counts its days and a march that runs past midnight owes the new day's throw at
its next step off the road. A day spent on a road, along a navigable river or on
a route you have said the party knows owes no throw, and **End day** makes none.

The throw is made against your imported figure for the ground the party believes
it is crossing, with what your import says the order's Navigation and
Pathfinding are worth; the card shows the throw, its target and the weather that
weighed on it. The natural result that fails whatever the bonus comes with the
rules tables; until it is imported the total alone decides, and the card says
so.

**Judge → Navigation** says where the day stands: owed at
the day's first step off the road, thrown today, or nothing owed while the party
follows a road or a route. Beneath it are the last ten throws, newest first: the
day, the hex, the throw against its target, and whether the party kept its way.
**Throw now** makes the throw by hand, for one the march does not make for you,
and counts as the day's.

### Make the throw by hand

1. Open the **Judge → Navigation** tab. Press **Throw now**.

### Getting lost

A failed navigation throw opens the episode at once, whispered to you and not
announced. A hidden marker, the party's true position, appears under the party
token, and from then on the two are told apart. The party token is where the
party *believes* it is, and the map fills in for the players with the ground
they think they crossed. The marker is where they really are, and only you see
it; on a hex map every drag moves it by the same steps, hex for hex, from
wherever it stands. An episode opens only while you are viewing the party's
scene. When you are not, the card says so and offers **Begin the lost episode**,
which opens it once you are viewing the scene with nothing asked: the marker
starts under the party token, and the truth is yours to shift from **Judge →
Where they are** as they walk on. **They strayed…** on **Judge → Astray** opens an episode on your own
word, and asks for the face they wandered off by or rolls it.

### Declare them astray, and end it

Once the party's token has moved on the hex map of the journey:

1. Open the **Judge → Astray** tab. Press **They strayed…**. You see **Which way did they wander?**.
2. Press **Roll for it**. You see **They realise**.

   ![](../releases/v11.4.0/formation-where-they-are.png)

   *The Judge's page with the party astray and unaware of it.*

3. Press **They realise**. You see **They turn back**.

   ![](../releases/v11.4.0/formation-lost-aware.png)

   *The episode once they know it.*

4. Press **They turn back**. You see **Close the episode and credit nothing**.
5. Press **They turn back**. You see **They strayed…**.

What happens to a lost party happens where it really is. Its encounters are
thrown for the marker's hex, by that hex's table and at its cadence, and it
searches and surveys there (see *This hex*). What the players see is drawn where
they believe they are.

**Judge → Where they are** shows both. The **True** plate is the
marker's hex and the **Believed** plate the party token's; while they differ,
the believed plate is dashed and gold, and a badge names the direction the truth
lies in. **Shift the truth** moves the marker one hex toward any of the six
directions, or toward a face rolled blind from the middle cell, and the players
see nothing move: it is how the party comes to stand somewhere other than where
it believes.

**What the party is shown**, on **Judge → What they see**, decides what the players' sheet
says of their position. **The believed hex**, the default, draws and reads the
hex the party token stands in. **Unknown country** blanks it: the players'
picture is an empty frame, no hex is named, and the Country section says
*Unknown country* and nothing more. Your own sheet shows the same under a gold
line, and the section previews a player's sheet beside the choice. Encounters
are thrown the same either way.

Each later day's throw is still made and ends nothing by itself: a success while
they are astray offers **They realise they are lost** on its card. When they
realise, by that press or by **They realise** on that page, the imagined
ground closes over and the players are told the last few days were not where
they thought, though not where they went. Finding a known landmark puts the
country they really crossed onto the map.

From then on the Judge's tab offers the two ways out. **They find the landmark**
credits the ground they really crossed, and can step the party token onto its
true position. **They turn back** closes the episode and credits nothing. A
true-position marker still on the map with no episode open is named on the same
tab, with **Move the party onto it** and **Remove the marker**.

### In the city

The City tab replaces the journey board. The **Expedition → Streets** tab holds the **pace**,
whether the party is on the **avenues** or in the **alleys**, how well it knows
**the way**, and **the hour**, which reads the world clock unless you override
it. The lines beneath say what the board has worked out: what the clock reads,
how far a turn carries the party, which quarter it stands in and which list the
next incident is read from.

### Set the party in a city

1. Open the **Expedition** tab. Pick **In the city** under **Mode**. Open the **Expedition → City** tab.
2. Open the **Expedition → Streets** tab. Pick **Meandering** under **Pace**. Pick **Alleys** under **Streets**.

   ![](../releases/v11.4.0/formation-tabs-by-mode.png)

   *The tabs in a city, on the City tab.*

3. Pick **Walked this route before** under **The way**. Pick **After dark** under **The hour**.
4. Open the **Expedition → City** tab. Tick **Hunted here**.

   ![](../releases/v2026.11.14/formation-city.png)

   *In the city: the pace, the streets, how well the way is known and the hour.*

**A city is walked across, not clicked through.** Moving the party's token marks
turns off exactly as they are in a dungeon — so a turn in the streets costs a
torch, a spell's duration and the rest interval, the same as a turn in a
corridor. Each turn covers the party's blocks, tests its way if the pace and the
route call for it, and gives the street its own chance at them.

How far a turn carries the party depends on **how big a block is on your map**,
and only your map can say, in **Scene Configuration → Basics → Battlemap → A
block is** on a scene set up as a settlement. Left blank, the party is timed by
its walking speed instead; the panel says which of the two is in force.

Being lost in a city is a wrong turning the party notices at once — a short
detour, not an episode. With **Crowded streets slow large parties** on (Game
Settings), a large party moves slower through a settlement; the thresholds and
the reduction come from your imported book, and splitting the party is the way
around it, at the price of each group answering for its own encounters.

Where the party is **holed up**, its movement reports nothing, so each whole day
of world time is thrown for once. A day that does not pass quietly draws from
the lists a street turn reads (hunted, quarter, zone, map city list, then the
imported settlement encounters table in Rollable Tables; with none, no incident)
and is listed on the stay card under its *Day* row, with no map marker and no
*Make it a place*.

### Streets, and quarters

**Streets drawn as walls let the city measure itself along them.** The
**Battlemap** scene control's road tools (*Earthen road*, *Gravel road*, *Paved
road*, *Alley*) are presets that arm core's wall tool, so the next wall drawn is
that road. *Alley* modifies the armed surface: paved and earthen alleys are both
alleys. *Mark the selected walls as roads*, on the **Walls** control, gives the
selected walls the armed road's surface (an alley stays an alley), or with none
armed an earthen road (an avenue on a city scene). In settlement mode a move is
measured along the streets, so a curving avenue is paid for, and the panel says
which way the last move was measured. With no streets drawn it is a straight
line.

Either way the wall's own sheet gains a road row, and that is where the surface,
the street kind and the street's name are changed afterwards — it is the only
place an avenue already drawn becomes an alley. Nothing else about the wall is
touched: a street declared along the front of a building leaves the building
standing.

On the wall's sheet:

1. Pick **Paved road** under **Road**. Pick **Alley** under **Street kind**. Type `Eel row` under **Street name**.

   ![](../releases/v7.7.0/road-wall-row.png)

   *A wall that is a street: its kind and its name.*

Where the party is standing is read off the map, not off the picker: a Judge who
drew an alley does not also have to remember to say so on the panel. The one
thing no street overrules is **holed up** — a party inside is not out on the
street its walls happen to sit on.

**A quarter that keeps its own time is a district.** *Mark as a district* on the
Regions control makes one of a Region drawn over part of the city, and *District
from walls* on the Walls control of a selected closed loop of walls. Either way
the Region gains an **ACKS District** behavior and its sheet opens:

#### Set a district's figures

1. Type `2` under **Throw frequency by day (turns)**. Type `-1` under **Reaction adjustment**.

   ![](../releases/v7.6.0/district-behaviour.png)

   *A district's own figures. A zero inherits.*

Every box is optional, and **a zero means "inherit"**: the layer outside the
district answers for anything left alone, so a quarter dangerous only after dark
fills in the two night boxes alone.

The table is who is about in this quarter, and the second one is who is about
when the party is **hunted here** — the toggle at the head of the City tab.
Being hunted belongs to the city the party is in: leave and come back and it is
gone, while the pace, the place, the route and the hour you set are kept.

**The hour follows the world clock.** Dark or light picks the quarter's day or
night pair and whether the city's list adds its after-dark figure, and the line
under the pickers says which. The Game Settings **The hour it gets light** and
**The hour it gets dark** set where dark begins and ends, blank meaning a
quarter and three quarters of the calendar's day. **The hour** picker overrides
it (*By day* or *After dark*), with the line still showing the clock, until *As
the clock says*.

On the board, **Streets** can read **Avenues** while the line under the pickers
says the party is in an alley: the map has answered. The last line is the
quarter's cadence, each half attributed to the district or the street.

**Reaction adjustment** is what the quarter thinks of strangers, and it is
signed: a negative figure for a quarter that meets outsiders coldly, a positive
one for a quarter that is glad to see them. *Where it applies* narrows it to the
alleys, the avenues, or indoors, because a gazetteer usually says the unwelcome
happens somewhere in particular. When it is owed, the influence roller shows it
as its own row, naming the district — you can see what is being applied and why,
not just a total that moved.

The row sits under **From where they stand** and cannot be typed over, being a
fact about the ground. A throw a quarter's reception has nothing to say about (a
henchman's loyalty, a monster's morale) gets no row.

A zone and a district can overlap, and a district outranks a zone: it is the
quarter's own gazetteer entry, and it is the order the tables are picked in too.
Either tool pressed twice stacks nothing: the existing district is opened.

### Points of interest

**A place's token is a point of interest.** A location actor dropped on the city
map like any actor arrives as a marker: its name on hover, no bars, nobody's
side, no eyes, and a house for a picture until you give it one. It cannot join a
marching order and it is not counted among the map's tenants. With the party
standing beside it the Streets tab says **At** it, with a button to open the place,
and a player can leave goods at the shop they are standing outside.

**A quarter can have a place of its own.** On a district's sheet **The quarter's
place** picks the location actor the quarter is — its market, its notes — or
makes one named after the region. The panel then names it as the quarter's own
place whenever the party is inside the district, wherever in it they stand.

**An incident leaves a marker.** When the street throws something up, the card
says a marker was left where it happened, and a note only you can see stands at
the spot. It lasts as long as **Incident markers last (turns)** says (Game
Settings), in city turns, and the calendar takes it away; 0 means no markers at
all. Where the thing that happened turns out to be a place — the tavern, the
hideout — **Make it a place** on the card asks its name, and a location actor
appears inside the quarter's place with the incident's words as its notes and
its token where the marker stood.

**Hop**, at the head of the City tab, walks the party to any place on the map
for the district-travel figure the book gives — within the quarter, or into a
neighbouring one — spending the turns like any other turns and moving the token
for you. Two quarters neighbour each other when their regions touch. A walk the
book does not price — across quarters that do not touch, from outside any
quarter, or before the figures are imported — is refused with the reason, and
dragging the token still works.

### Flying

The **Flying** tile brings two more fields: how many **hours aloft**, out of a
day of how many, and what the flier is **carrying**. A party that spends only
part of the day in the air is priced on that share. A flier still meets the
ground below it and still feels the weather — except the wind, which bites a
flier by its own rule rather than the one that slows a walker, and the readout
names which replaced which.

## Traps

### Making one

A trap is an **item**. The importer makes them from your own book, or make one
by hand:

1. Open the **Items** sidebar tab. Press **Create Item**.
2. Type `Loose flagstone` under **Name**. Pick **Trap** under **Type**.
3. Press **Create Item**. Type `A step on the third stone` under **Trigger**. Open the **Effect** tab. Type `3` under **Trap level**.
4. Pick **A saving throw** under **Resolves as**. Type `20` under **Pit depth**.

   ![](../releases/v4.9.0/formation-trap-item.png)

   *A trap item: its level, how it resolves, and the damage its pit's depth comes to.*

A trap holds a row for each of its six levels, and the level you pick decides
which row you edit and which one fires.

Three fields are worth a word. **Springs on** is the band of the secret trigger
die: blank reads the band imported from your books, and a typed figure is this
trap's own, higher for a trap easy to set off, lower for a hard one, 0 for one
that never springs. **Attack throw** is the number your own book gives for a
fighter of the trap's level — the module ships no fighter progression, so you
supply the answer rather than the level. **Beating the save is worth** says what
a victim who makes the saving throw avoids: half the damage, all of it, or
nothing, where the rider is the point.

A pit with a depth and a blank damage field has the fall's dice filled in from
it, and *Spiked* adds the spikes (RR ch. 6, Jumping and Leaping; JJ p. 238).
Where the fall table or the spike dice are not imported the pit deals none of
that part; a damage formula you type needs neither.

### Putting one in the dungeon

Two buttons, on the **Walls** scene control:

- **Trap the selected walls** puts a trap layer on whatever is selected — an
  ordinary wall becomes a tripwire, and a door becomes a trapped door. The wall
  keeps doing its own job: a trap blocks nothing.
- **With nothing selected, the same button arms the pencil instead.** It works
  like core's secret-door button beside it: once pressed, every wall drawn from
  then on is a tripwire — a wall that blocks nothing and carries a trap. The dot
  on the button says it is still armed, until any other wall type is pressed.
  Any number of lines can be drawn in one go.
- **Enclose the selected walls as a trap area** takes a closed loop of walls and
  builds the region they contain — for a pit, a collapsing ceiling, anything the
  party stands *in* rather than crosses.

A **Trap item dragged onto it** fills it: onto the wall on the map, the **ACKS
trap** row on a wall's configuration sheet, or onto the **Trap** field of a
region's **Trap Zone** behavior. Dragging onto an untrapped wall lays the layer
and assigns the trap in one go.

You see a marker on each trap showing its state — armed, spotted, disarmed,
spent. **Players see nothing at all while a trap is hidden**, the same way they
see nothing of a secret door until it is found — and once the party HAS found
it, sprung it or disarmed it, they see its marker too. That is what they point
at to work on it.

A trap area is drawn for you and never for them, whichever scene layer they
open.

### Working a trap from its marker

While you are on the **Walls** or **Regions** controls, a trap's marker is a
control, and it takes the same two gestures a door does:

- **Left-click** sets the trap, or makes it safe. An armed trap goes safe; a
  safe one arms again. A trap that has already gone off is *rebuilt* — armed
  again and a fresh secret, with nobody's failed attempts held against it.
- **Right-click** decides whether the party can see it. A ring round the marker
  means they can. It covers their learning of a trap some other way — a warning,
  a map, a captive — and puts one back out of sight.
- **Hovering** it reads which trap it is, what state it is in, and who can see
  it.

Neither gesture rolls anything: they are you moving the mechanism. A character
working on a trap is **Trapbreaking**, below.

1. The map shows **Lantern company**.

   ![](../releases/v4.23.0/formation.png)

   *A ring marks the traps the party knows about.*

Markers are still drawn on every other layer, but they stop answering the mouse
there — so a trap can never be disarmed by a stray click while you are dragging
tokens. Players can never work one from the map at all.

### What happens when the party walks in

All of it is whispered to you, the times nothing happened included; a player's
chat shows none of it.

Trap resolution fires on its own the moment the **party token** moves, with no
prompt. It needs two things, and neither announces itself when missing:

- **The party has to move as the party.** Traps resolve for the party token, so
  a session that moves each character's own token individually gets no trap
  throws at all.
- **A Judge has to be connected.** The automation runs on the GM's client, so a
  party moving in a world with no GM present crosses everything untouched.

Anyone who can search throws first — and not only against the trap in the way. A
thief moving at exploration speed throws against **every** hidden trap the party
passes within reach of, farther with a pole, measured against the ground they
actually walked rather than where they stopped. You hear about it only when
something is spotted; the misses are silent, or the log would be unreadable.
Each character gets one throw per trap per level, which is what a hasty search
costs them.

A front thief who makes it spots the trap before anyone touches it. Then the
**Pole** bearer's pole probes ahead, and then the party, rank by rank, each on
its own secret throw. The first throw inside the trigger band springs it and the
party stops there.

Every distance in that sequence is imported and editable in the rules tables
(`Compendium Packs tab → ACKS Extras — Rules Tables → Formation`): the automatic search's reach bare and with a pole, the
pole's lead, the secret die and its band, and Trapbreaking's reach (RR ch. 6,
Traps and Trapbreaking). The **Scout** and **Pole** role chips on the Order tab
show the figures in force. A figure that is not imported costs only its own
step: with no search reach only the front rank searches and only the trap the
party crossed gets a throw; with no pole lead the pole does not probe; with no
secret die or band nothing is rolled and nothing springs, and you resolve the
crossing by hand.

At combat speed the party has neither the pole nor the hasty search (RR p. 263),
and the card says so.

Damage is **rolled and reported, not applied** — the card gives you the number
and the sheets stay yours. The number is already worked out against the throw: a
missed attack deals nothing, and a made save is worth what the trap's **Beating
the save is worth** field says (half, all of it, or nothing at all if the save
only buys you a choice about where you land).

Once the party's token has walked onto Loose flagstone, an armed trap of yours:

1. The chat shows **Loose flagstone goes off**.

   ![](../releases/v4.9.0/formation-trap-card.png)

### Getting past one

**Trapbreaking**, at the head of the party sheet's Dungeon tab, opens a window
for one character of one party; its title bar names both. It asks three
questions — who is working on it (**Character**), **Which trap**, and by which
**Mode** — and shows you the throw (what it **Needs**, with each part of the
figure listed) before anyone spends the time. Every figure's tooltip says where
it came from, with the page. A second character, or a second party, has a window
of its own; pressing Trapbreaking again for the same character brings that
window forward, and picking another character in the **Character** select hands
the choice to that character's window. The window redraws when the trap, the
party or the character changes.

### Open the Trapbreaking window

1. Open the **Expedition → Dungeon** tab. Press **Trapbreaking**. You see **Which trap**.

   ![](../releases/v2026.11.29/formation-trapbreaking.png)

   *The Trapbreaking window.*

The list holds the traps within the imported Trapbreaking reach, and the dialog
says which reach it used; where that figure is not imported, the dialog names no
reach and only a trap the party is touching is listed (RR ch. 6, combat
actions). Players see the same dialog whenever one of their characters could
actually make the throw, and their attempt is declared to you the way every
other party action is.

The target is picked, never guessed, since a halted party can stand at more than
one trap. A player's list holds only traps the party has found. The Judge's also
lists unfound traps in reach, tagged *not found*, with **Mark spotted** for a
trap found some other way than a throw and **Rebuild it** to make a trap a fresh
secret again.

A character with thieves' tools can work on a trap the party is standing at. The
**Mode** select offers two, and each one's time, bonus and retry limit is on the
page its tooltip names (RR p. 267):

- **Hasty Trapbreaking** — the Trapbreaking skill only. A low enough unmodified
  roll sets it off, and the module refuses that character another hasty try at
  this trap until they gain a level.
- **Methodical Trapbreaking** — a skilled thief adds the methodical bonus; a
  non-thief may try through Adventuring. A plain failure can be tried again. How
  low an unmodified roll must be to set the trap off, and the size of the bonus,
  are figures imported from your book for each column.

**Work on it** makes the throw. Beat it and the question "The trap is beaten"
opens: **Leave disarmed**, which leaves it re-armable, or **Discharge**, which
sets it off and spends it. The choice opens on the thrower's own screen, so a
player's attempt asks that player; the trap is already disarmed while the
question is open, and closing it, or the player being away, leaves it so. A
disarmed trap can be re-armed later with **Re-arm**, beside **Work on it** at
the foot of the window, on a Trapbreaking throw.

As Judge you are warned where a player is blocked (no thieves' tools, or a
failed hasty try at this level): **Work on it** stays enabled and your **Judge's
modifier** rides the throw, as a player's typed one rides theirs. A trap nobody
found, one disarmed or spent, and a character with no Trapbreaking throw disable
it for you too. A player sees the reason beside a disabled **Work on it** and is
blocked by every refusal. A trap on a place lists as "Trap · " and the place's
name, others as "Wall trap" or "Trap area".

**Crudely built** on the trap item marks it crude, and the module applies the
crude adjustments to finding it, removing it, saving against it and its attack
throw (JJ p. 238) once the Judges Journal's rules tables are read; until then a
crude trap adds nothing.

## Doors

**ACKS door actions**, on the **Walls** scene control with a door selected, is
the Judge's. Each door has its own window, so two doors open two windows and
pressing the tool on an open door brings its window forward. The window shows
what the door is built of, how many spikes are in it, and the three things a
party does to one that will not open. The construction and the Judge's two
marks, *Evil* and *Jammed*, are written to the door the moment they are set. An
evil door swings shut once nobody stands by it, and opens for a selected monster
with no throw; a spike, or *Wedged*, holds it (RR p. 267).

- **Spikes**: **Spike it** drives one in, up to the most a door holds, and the
  heave counts every spike (RR p. 267). **Pull one** takes one back out.
- **Bash it open** is the throw, itemized before you take it: the basher is the
  token you have selected, and the window follows when you select another; a
  partner is another member of the basher's party on this scene, a crowbar, how
  far from man-sized the heaver is, and the Judge's own modifier. The number it
  needs is shown, and so is every part of what you have. A botched heave
  rebounds on the heaver: the card carries the damage line, reported and not
  applied, as a trap's card does.
- **Batter** (beside **Bash it**, pinned under the window's body) is the slow
  certainty instead — the window says how many turns an axe wants for that
  construction (RR p. 267), and a construction with no axe figure says so where
  the button would be. The turns are charged to the clock of the formation
  holding the basher, and the notice names them; a basher no formation holds
  spends nothing.

A door beside the party is also a choice on the Turn plan tab
([below](#the-turn-plan)). The door's keys, lock modifier and failed tries are
set under **The lock** in its window.

### Mark a door

In the door's window:

1. Tick **Jammed**.

   ![](../releases/v11.4.0/formation-door-marks.png)

   *A door's window: what it is built of, the Judge's two marks, and the heave.*

## The Dungeon tab

The party sheet's first tab in a dungeon has the clock's actions at its head
([The party sheet](#the-party-sheet) says who presses them) and the turn's
figures under them. The Turn plan, the Crossing and the Base are the tabs beside
it.

### The turn plan

The **Turn plan** says what each member spends a turn the party stands still on;
a member with no choice **Keeps watch**. Every seat reads it; the select,
**Lock** and **Keep watch** show on a row for the Judge and for a player who
owns that member. Once anyone has chosen Rest, a line above the rows says
whether the turn is a rest. A multi-turn choice reads *n of m turns left*, then
*done*.

### Lock a choice and spend turns

1. Open the **Expedition → Turn plan** tab. Pick **Rest** under **What Ilsa Varne does this turn**.
2. Press **Lock** on **Ilsa Varne**. You see **Keep watch**.

   ![](../releases/v2026.11.29/formation-turn-plan.png)

   *The Turn plan with a choice locked.*

3. Press **Keep watch** on **Ilsa Varne**. You see **Keeps watch**.
4. Press **Turn**. Press **Round**. Press **Rest a turn**.

- **Listen**, **Hasty Search**, **Methodical Search** and **Bash Door** are the
  [party throws](#skills): everyone who chose one rolls it together on one
  card whispered to the Judge. A member with no throw for it is refused, as is a
  hasty search while hurried (RR p. 263).
- **Hasty Trapbreaking** and **Methodical Trapbreaking** offer one choice per
  trap the party has found within reach. The throw is made as in [Getting past
  one](#getting-past-one), and the question on a beaten trap goes to whoever
  locked the choice.
- **Rest** makes the turn a rest once every member who owes rest has chosen it
  ([Resting](#resting)). **Ability throw** lists each throw of the member's own
  abilities that states how long it takes, by name (hover the row for the length
  and page), unless a party check, the crossing or the scene search offers it;
  results post on one **Ability throws** card, whispered to the Judge.
- A door within a map cell of the party's token, with no wall between, is listed
  under its name (*Door, north*; *Secret door, north* to a Judge only):
  **Bash open**, **Batter down**, **Use a key**, **Pick the lock, hastily**,
  **Pick the lock, methodically** and **Spike**. Bashes at one door roll
  together; results are rows on a **Doors** card, whispered for a secret door.
  A door held shut by magic refuses a pick when it is resolved, with no roll.

**Turn** and **Rest a turn** spend one turn of the clock and resolve what is
due. **Round** resolves only the choices that last a round (**Listen**, **Hasty
Search**, **Bash Door**, **Bash open**, **Use a key**, a hasty pick, **Spike**,
a battering of one round, a one-round ability throw); any it did not reach
resolve at the next Turn or Rest a turn. The three stand at the plan's foot as
well. **Search here**, beside them, opens the [scene search](scene-search.md) where the party stands, for a
seat that owns a member.

A player's refused lock is not made: the reason shows in a toast and under the
row, and the select greys an impossible choice beside its reason. Other locks go
to the Judge's client and are declared in chat. The Judge's lock past a refusal
stands, noted *A player would be refused: …*, unless there is nothing to work
on. Moving the party token ends every open choice, and chat says whose; where the party is only **Kept together** a move takes no time
and the choices stand. A fight
cancels single-turn choices, keeps longer work's progress and says which on a
**Turn plan interrupted** card. A player's other presses also reach the Judge's
client: **Light** and **Track** on the Gear tab, its **Rest a turn** pill and the
rail's party checks.

### The crossing

**The crossing** is the party's way over one obstacle or gap, a member at a
time. A seat that owns the party actor, the Judge's always, has a **Crossing**
pick (*Easy climb*, *Sheer surface*, *Rappel*, *Crawling traverse*, *Balancing
traverse* narrow or precarious, *Jump*, *Swim · deep water*, *Squeeze ·
chokepoint*), **Begin**, and the setup fields once one is open; every seat sees
the member rows. The card **The party reaches**, whispered to the Judges when
the token enters a place holding an obstacle, has a **Begin** that opens the
crossing with that place's figures ([Searching a scene](scene-search.md)).

### Begin and end a crossing

1. Open the **Expedition → Crossing** tab. Pick **Sheer surface** under **Crossing**.
2. Press **Begin**. Type `30` under **Length (ft)**.
3. Tick **Rope fixed**.

   ![](../releases/v2026.11.29/formation-crossing.png)

   *A crossing begun on a sheer surface, with a rope fixed.*

4. Press **End**. You see **Begin**.

The setup fields: a climb or traverse has **Length (ft)**, **Depth (ft)**,
**Rope fixed** and a **Judge modifier**; a jump **Gap (ft)**, **Run-up**,
**Precarious**, **Charging**, **Depth (ft)** and **Rope fixed**; a squeeze a
**Shape** (*Chokepoint* or *Squeeze*), **Length (ft)** and the modifier; a swim
**Conditions** (*Cold water*, *Rough water*, *Fast-moving water*), a **Penalty**
(*None*, an imported step or *Larger…*), **Movement** and the modifier. A figure
nobody imported is blank, with its page in the tooltip.

**Throw all** (not on a jump) throws one stretch for every member whose row
allows it, leaving a non-Judge party owner's other members to the Judge. **End**
closes the crossing: the Judge's End releases whoever is still stuck or drowning
and names them, and anyone else's is refused while a member is. Each row has
**Throw**, or on a jump **Attempt** and **Climb up**, pressed by a player only
for a member they own and made by the Judge's client. A crossing never changes
hit points.

- **Climbs and traverses.** A row shows the stretches covered, who *May try*
  (its tooltip names the proficiency), the conditions held while on the obstacle
  and the last throw. **Pace** (*Normal*, *Faster*, *Fastest*), on a Climbing
  holder's row where the import prices one, is the member's owner's or the
  Judge's. The party owner sets **Mountaineering kit** on a Mountaineering
  holder's row and on a member's who could be assisted, and **Assisted by**, the
  party's Mountaineering member who leads them, on the latter; other seats read
  **Kit** and **Assisted by** chips, and a mountaineer's row reads **Leads n /
  cap**.
  **Rounds spent** is the slowest member's time, billed once to the party's
  clock. A member hurt on a balancing traverse shows **Balance save due**; their
  owner presses **Save**, and the Judge's **Took damage** puts one due that hit
  points did not.
- **Jumps.** The verdict (*Clears*, *A chance*, *Out of reach*) reads against
  the gap. **Attempt** rolls the distance; where the landing asks a save, its
  owner presses **Roll**, or picks a **Footing** (*Solid ground*, *An edge*,
  *Empty space*) and presses **Failed**. A member left hanging presses **Climb up**.
- **Swims.** In a fight a card prompts at each swimmer's turn; nothing rolls by
  itself. A drowning member shows **Breath** and *Sinks*, a **Rescuer** select
  of the members the seat owns, and **Haul to the surface**, the drowning
  member's owner's or the Judge's.
- **Squeezes.** A stuck member's row offers **Wiggle back** and **Push
  forward**, each with its target and the penalty the failed pushes have added.

## Dealing out experience

The **Rewards** window, opened from the star among the party sheet's quick
tools, has an **Experience** tab that divides an adventure's total between the
party and shows the division before it is given. Only a seat that owns every
member sees the star. While *Deal experience from the formation* is on in Game
Settings, the system party sheet's own Deal XP button is hidden in favour of
**Deal experience** here; with the setting off the system's division is back.

### Deal the experience

With players' characters in the party:

1. Press **Rewards: deal experience and divide treasure**.
2. Type `100` under **Total experience to divide**.

   ![](../releases/v2026.11.29/formation-xp.png)

   *The Rewards window, with experience to divide.*

3. Press **Deal experience**.

Where no player owns any of the characters, as when a Judge plays a party alone,
the button is grey and says so. Their shares are listed, each a player character's,
and a gain can be typed over; the Judge right-clicks **Deal experience** to deal them,
and the card is marked **By hand**. Where such characters have henchmen with them, a
plain click deals to the henchmen alone, so the Judge right-clicks to divide the
total among them all. A line under the shares says who then gets what.

Everyone's share is listed with what they will gain, and anyone taking nothing
is listed too, with why — a mercenary is paid in wages rather than experience, a
pack mule is not a party member. A fallen member still takes their share. Only
**Deal experience** writes anything.

A monster hired as a henchman takes its share too. The system keeps no
experience for a monster, so the share is credited to the monster's own record
and the dialog says so beside it. The monster's sheet shows the total on its
**Service** tab: the **Terms** group's **Experience** row carries it, with where it
came from in its tooltip. The figure is a tally; it does not advance the
monster, which stays the Judge's to do.

Whether a hireling is a henchman, a mercenary or a specialist is read from the
**Category** on the hireling's own sheet, including for a hireling added on the
system sheet rather than hired through a market, and the experience division
follows a change made there.

Its **Treasure** and **Shares** tabs divide a pot: with the party's open **Pot** picked and
each lot's worth and holder and each member's share set, **Divide treasure**
pours the coin by share and settles the rest between members. A Judge has to be
connected to move a pot's cards; with no pot, the figures under **Also holds**
are settled.

## Hit points for the whole party

**Hit points**, the first of the party sheet's figures, opens one window that
lists every member, and applies damage, healing or a new value to all of them at
once. Only a GM can press it; a player's copy reads how many are hurt. The same
window opens on the selected tokens from the **Adjust hit points** button in the
Tokens controls, and from the *Adjust Hit Points (GM)* macro.

### Damage the party and take it back

1. Press **Hit points: nobody hurt**.
2. Tick **Damage**. Type `3` under **Amount**.

   ![](../releases/v8.4.0/lib-hp.png)

   *Three damage about to land.*

3. Press **Apply**.
4. Press **Undo last**.

The window takes **Damage**, **Heal** or **Set to** and an amount: a number, or
dice such as `2d6`, rolled once for everyone or once for each. Each row has its
own multiplier, for a member who takes half or double, and can take an amount of
its own instead. The **After** column shows where each row will land whenever
the amount is a number. **Stop at 0** keeps damage from taking anyone below 0.

The window writes through the system's own damage rule, so each result is what
the system would store for the same damage. The report goes to the GMs alone
unless **Show the report to players** is ticked. **Undo last** puts the last
change back while the window stays open. A character the change takes to 0 or
below gets a **Mortal Wounds** button beside their result.

A hireling or monster whose token is not linked to its actor keeps its own hit
points on that token, and the party sheet counts them down by those, inside the
party token or out of it. They keep those hit points when they step out of the
party token, where the system would otherwise roll a monster new ones.

A group is listed as its bodies on the map. With none on the map it is listed
and left out, and so is a vehicle, which is adjusted on its own sheet.

## The clock

In a dungeon, moving the party token advances the exploration clock in turns. On
a map that is no dungeon, wilderness or city the party is **Kept together** and
walking spends nothing; **Turn**, **Rest a turn**, a search and a fight do, and
only an encounter zone brings wandering monsters there. Torches burn
down, spell durations tick, and the rest cycle tracks when the party is due one.

A lit torch occupies a hand, shines from its bearer's square in the column and
goes out when burnt through. Reach and burn time come from your book through the
importer (until then a lit torch sheds no light and the Gear tab leaves the
figure blank), and the table's own sheet (`Compendium Packs
tab → ACKS Extras — Rules Tables → Light`) changes any of them.

Light Sources opens with a **Light here** line, on every seat. It names the
stage at the party's own token on its scene: daylight, bright light, dim light
or dark. Its tooltip names what decided it (the sky, a placed light, a token's
light, the marching column's light or a carried light), with the light's name
where it has one and its page reference where one is cited. No line is drawn for
a party with no token on its scene, while the party's token is hidden (members
deployed), or on a journey. A token's light is named to a player only where that
player's seat has Observer on the token's actor; otherwise the kind and the page
are all that show.

A light placed on a scene can shed daylight: **Daylight radius**, after the
bright and dim radii (Scene controls → Lighting Controls → the light's
configuration window → Basic Configuration tab → Light Placement), in the
scene's distance unit, where blank sheds none. A point inside it reads as
daylight, even at night, and counts as bright light for the party's light and
the mapper. Foundry still draws only its two radii.

A member who carries a light spell can cast it from the Gear tab: **Cast**,
beside the menu of spells and casters under **Light Sources**, opens the
caster's own cast window (a spell on two of their lists is offered once for
each). The line under the menu reads the list, level and slots used as the Magic
tab words them. A player sees only casters they own, the Judge all. Where the
list refuses, a player's **Cast** is off with the reason beneath, and the Judge
can cast anyway. The light is then listed with its **Shutter** and counts as the
party's light with or without a reach ([magic guide](magic.md#the-spell-sheet));
a blank reach gives the owner's seat **Set reach**, which opens the light's
effect sheet.

On the Gear tab, the tooltip on a tracked spell's turns says whether they were
counted from the spell's own duration, set by hand or adjusted by the Judge.

The light figures and the wandering-monster cadence (below) arrive with the
**Rules tables**. Until they are imported the Gear tab leaves the light figures
blank and no automatic throw is scheduled. Without a full import they arrive by
the macro named under [Deploying](#deploying-and-which-way-the-column-points).

### Track a spell and give out a light

1. Open the **Gear** tab. Type `Glimmer ward` under **Spell or effect name**. Type `4` under **Duration in turns**.
2. Pick **Ilsa Varne** under **Cast by**. Press **Track**. You see **Glimmer ward**.
3. Pick **Ilsa Varne** under **Carried by**. Press **Light**.

   ![](../releases/v11.14.0/formation-lights.png)

   *The Gear tab: a tracked spell, and a light one member carries.*

4. Press **Remove light**.

### Resting

A party that explores past its rest interval is warned, then winded until a
**Rest** turn. Once a party in a dungeon has spent the interval, a **Rest due**
window opens on each seat that owns a member (the Judge's lists all): **Rest**
(the Judge's **Rest for ticked**) locks Rest for the ticked members into the
Turn plan and takes no turn, and **Not now** closes it for that interval. With
**Require rests in the delve** off (Settings tab → Game Settings → ACKS II — Extras → Automations), the clock runs but no turn
counts toward a rest, nobody is winded or warned, the Rest figure
disappears and a winded party is released on its next turn. The wandering-monster
throw has its own switch (below).

### Wandering monsters

The clock also makes the wandering-monster throw and, on an encounter, draws
from a table only you see. An **ACKS Encounter Zone** behavior on a Region sets
the table, cadence and target for one part of a map. Everywhere else, the
formation's own table applies, with **Wandering monster throw frequency
(turns)** and **Wandering monster target value** in Game Settings. The throw's
die, how often it comes, what it needs and the dice of the encounter distance
are read from your Judges Journal by the importer, and their tables' own
sheets (`Compendium Packs tab → ACKS Extras — Rules Tables → Delve Encounters`) change any
of them. Those two settings start blank, which uses the imported
frequency and target, and a number typed there wins over them. Without the die
or the target no throw is made, and the **Encounter check now** quick tool says
why; without the distance dice an encounter still happens, and its card says no
distance was rolled. The die, the target and the distance on a card say in a
tooltip where they came from. The creatures drawn are counted on a card of
yours, and in **Sightings**: **Keep it here** adds them to who is here in the
party's place, **Put on the map** sets hidden tokens beside the party, and a
right click changes the count first, or says it is in its lair. A creature met
in a dungeon or on a journey has its lair chance thrown for it, unless the Region
it stands in answers ([location](location.md#a-place-that-is-a-lair)). At the party's base, both use the base. A **Wandering monster throw frequency (turns)** of
0 stops the automatic throw altogether; **Require rests in the delve** (above)
is the separate switch for the rest.

On the sheet of a party in a dungeon:

1. Press **Encounter check now**. The chat shows **wandering monster throw on**.

   ![](../releases/v11.14.0/formation-encounter-throw.png)

A monster met off its own floor can be adjusted (JJ p. 36), from the zone's
**Dungeon level** and the **Monster level** the table is written for, a field on
the table's **Summary** tab in its edit view, kept by **Save**. When a monster
comes from a table whose level differs from the zone's, a second card gives you
the adjustment and rolls the reaction. If a table's results are other tables,
the level belongs on the tables that name the monsters. Nothing is adjusted
while either level is blank, and a draw from the formation's own table never is,
because it has no zone. A table in a locked compendium opens read-only until it
is imported into the world or the pack is unlocked.

### Give a table its monster level

On the sheet of a rollable table of your own, in its edit view:

1. Open the **Summary** tab. Type `2` under **Monster level**.

   ![](../releases/v8.5.0/formation-monster-level.png)

   *A table's Summary tab in edit view, its Monster level filled in.*

## Handing things out

A player has to own a torch to light one, and a free hand to hold it. **You do
not.** When a Judge gives a member a light from the party sheet, the gear
appears in their pack and a hand is emptied to hold it — the shield goes on the
back before the sword is sheathed, and nothing is put away that did not need to
be. A lantern arrives with its flask of oil. The same applies to roles that need
a kit: a member put to mapping is handed a quill and parchment.

Nothing here blocks you: with no such item in the world to copy, or hands full
of *lit torches*, you are told and it happens anyway.

**Mapping takes both hands**, quill and parchment, for as long as the role is
held, so a mapper has no weapon drawn until the role is set down.

### Give a member the mapper's role

1. Open the **People → Order** tab. Press **Mapper** on **Ilsa Varne**.

## Seeing in the dark

Every token's vision comes from its own sheet, in a party or not. Ordinary eyes
see **only what a light source reveals**. **Lightless vision** (or infravision)
sees its recorded range and a thief's **shadowy senses** their own short radius,
both as dim light: colourless, no reading, no fine detail.

1. The map shows **Ilsa Varne**.

   ![](../releases/v3.3.0/token-vision.png)

   *What one character's own light shows them in the dark.*

**Night vision** is not sight without light: it brightens dim light to daylight
and indoors carries **a multiple of the light it sees by** (MM, Night Vision),
anyone's light, so a night-eyed creature watches from past your torch's edge.
With nothing burning it is as blind as you are.

> A monster with no lightless vision sees indoors with Night Vision on its stat
> block and something lit nearby. Seeing in pitch dark is lightless vision, a
> different line on the sheet.

Monsters answer from their Full Monster sheet's stat block, lightless vision and
echolocation included. The member list shows each character's dark-sight range.

**Each sense behaves like itself, not like eyes.** The module gives each its own
detection mode, and that is the part worth knowing at the table:

| Sense | Finds an invisible creature | Works in magical darkness | Reaches through walls | Stopped by |
| --- | --- | --- | --- | --- |
| Lightless vision | no | no | no | blindness; a **Hidden** character proficient in Hiding |
| Shadowy senses | yes | no | no | deafness, silence, **running** |
| Echolocation | yes | **yes** | no | deafness, silence |
| Mechanoreception (terrestrial) | yes | yes | **yes** — but only creatures that *move* | — |
| Mechanoreception (other) | yes | yes | no | — |

Two of those need a switch Foundry does not ship, so this module offers them as
statuses on the token HUD: **Hidden** and **Running**. Hidden is toggled when
the character declares it; in a fight a move past the combat speed marks Running.
Which statuses the HUD offers is the GM's to arrange (`Settings tab → Game Settings → ACKS II — Extras → Token status
palette → Arrange the palette`).

A token whose **vision you edit by hand** is yours from then on, and the module
leaves it alone. *Token vision from ACKS senses* (Settings tab → Game Settings → ACKS II — Extras → Automations) turns the
whole thing off.

### Re-deriving every scene at once

Tokens are re-derived when you open their scene or change the creature's sheet,
so a scene you have not opened since a token's sheet changed still carries the
token's last settings. Opening a scene brings that scene up to date.

The sweep that does every scene at once has no shipped macro or menu; a script
macro of your own runs it:

```js
const report = await acksExtras.lib.vision.migrateWorld();
ui.notifications.info(`${report.written} of ${report.tokens} tokens rewritten on ${report.scenes} scenes.`);
```

It walks every scene in the world and re-derives every token from its sheet. The
call says nothing by itself, so the second line prints what it did. A count of 0
of 0 in a world that has tokens means it did not run: either *Token vision from
ACKS senses* is off, or more than one GM is connected and the sweep is another's
to run.

Tokens you edited by hand are normally left alone forever — that is the override
working. Call `migrateWorld({ reclaim: true })` instead and it drops that
protection so they follow their sheets again; those edits are not recoverable
afterwards, so the default is to leave them be. The sweep is for after switching
the setting on.

## Sending a scout ahead

Any member can **detach**, by the arrow button in their row, onto their own
token. They stay in the formation (turns, rest, encounters and marching order
keep counting) but carry their own light and see with their own eyes. Players
detach their own character; the GM anyone.

A scout goes any distance unwarned; only the party token's walk spends dungeon turns.
The same button brings them back with everything that happened to them, a fallen
scout to be carried. A player's seat cannot send out a member who is down; the
Judge's press warns and sends them. A refused **Send ahead** or **Anchor** says why
under its row. In a fight the party deploys around the scout.

## A base on a delve

The **Expedition → Base** tab, in a dungeon or while the party is **Kept together**, leaves guards and gear behind
while the party goes on. **Set up a base** asks for a name, one of the party's wagons or a plain camp, and who stays.
The base stands beside the party as a token of its own. A wagon deployed from its own sheet or from the Train is the same base.

Whoever stays leaves the marching order. Their pace and load no longer count for the party, but they still eat, from
their own packs and the base's stores, and their lights still burn. The **Order** tab lists them too. **Leave gear** puts
things in the stores and takes their weight off the party.

**Send someone back** fills in the turns each way from the straight line between the two tokens and that character's
pace. Change them for the way walked. The clock hands over what they went for when they arrive, and puts them back in
their place in the ranks when they return.

The Judge can also put the guards on the map for a fight there, move the base to the party, and roll for a wandering
monster at the base with its own zones. **Gather everyone in** makes it one party again: it takes down an emptied camp
or packs up the wagon, and hands stored gear back to whoever left it if you tick that.

## Skills

The party sheet's **Skills** tab lists every throw the party makes, with a
column for each member. Each target is a button that rolls it for that member.
**All** rolls it for everyone. The best figure in a row is marked, and a throw
nobody can make says so. **Party throws** come first, then every other ability
with a throw that somebody holds. The die among the sheet's quick tools opens
the tab.

**Ask** beside an open ability posts one card for everyone, with a row for each
member who has it. Each player presses their own row, or right-clicks it for the
numbers, and the row fills in. **Roll the rest** is the Judge's, for whoever is
left. A secret throw has no Ask.

Players see the same targets. They can press their own, and the check goes to
the Judge's side to roll. Only the Judge sees that a secret throw was made and
how it came out. Trapbreaking has no button here, since it is made at the trap.

A party check resolves for every member it is made for and posts **one
GM-whispered card**, not a wall of per-member public cards: a table of who
rolled, what they got, the number they needed and whether it landed, with the
modifier stack under each name and anyone who could not attempt it named at the
foot.

A click rolls at once, and the card prints what the die, each modifier and the
total came to. A right click on the same control opens its **override board**
first: each roller's modifier and target, filled in and open to change. **Roll
once** throws with the changed figures and stores nothing. **Save changes** rolls
nothing and keeps the difference on the character, so it counts in every later
roll of that check, and the board shows it the next time. The figures typed back
to what they were worked out as clear it. The board works the same way for a
party save, the journey's search, survey, navigation throw and foraging, a
crossing's hook and jumps, Re-arm, and a row of the skill audit.

### Listen as a party

1. Open the **People → Skills** tab. Press **Roll Listen for everyone**. The chat shows **Listen**.

   ![](../releases/v3.7.0/formation-party-roll-card.png)

   *A check every member made.*

2. Right-click **Roll Listen for everyone**. Press **Roll once**. The chat shows **Listen**.

Party **saving throws** post the same card, and so does the Surprise Matrix
(below) — one shape for every roll the whole party makes at once.

Every number comes from your own imported book by way of the importer — this
module ships no skill ladder. Resolution order:

- first, an explicit **Used for** binding on an ability item;
- otherwise the ladder the item itself carries, at the owner's factored level;
- otherwise the item's imported identity naming its skill.

Anything else falls back to the sheet's roll target.

The GM can overturn what the automation decided — the card is theirs.

## Standing

The party sheet's **Standing** tab sets side by side what others hold about the
party and each member. Organisations come first, with the party's own column and
one for each member. A Judge sees which of them hold the place the party is in.
The arrow opens the reasons, and the plus writes a new one. A row the Judge hid
is totalled apart, for the Judge alone.

People and animals show how they feel about each member, favors owed, and what
an animal is learning. A word opens the stored attitude. Troops show their
morale, which the die rolls, and their loyalty in their employer's column. A
player sees attitudes for the characters they may observe. The same rows are on
each character's own Notes tab ([Attitudes](influence.md#attitudes)).

## Surprise, on one card

Starting a combat opens the system's **Surprise Matrix**, and the square picked
there gives **one card**, not a message per combatant: monsters in one table,
adventurers in the other, each row with name, total and verdict.
A combatant who is asleep is listed as **Asleep** and is not marked surprised.
Once a square is picked:

1. The chat shows **Surprise Results**.

   ![](../releases/v3.7.0/lib-surprise-card.png)

   *The whole encounter on one card.*

A total's tooltip shows the dice and modifiers. The rolls, threshold and
**Surprised** condition are the system's own, unchanged.

**Hidden** monsters' rows go on a second card that only the Judges see.

With **Surprise results on one card** off, the system's original per-combatant
messages return. The setting takes effect on the next encounter — no reload.

## Initiative, on one card

Initiative comes back the same way: **one card**, one row per roll, highest
first, instead of a message per combatant.

A **combat group**, which rolls one die for everyone in it, is one row labelled
as the tracker labels it (`Group 0`) with its members underneath, where the
system's own message names one member.

Which creatures share a roll is still yours to say, and nothing is grouped for
you: the people icon in the combat tracker groups the selected tokens — a stack
of kobolds, a summoner and everything they called up. Everyone else rolls as
themselves and gets their own row.

A **hidden** combatant's number goes on a second Judges-only card; a hidden
member of an open group appears there with the group's total.

With **Initiative results on one card** off, the system's original messages
return. The setting takes effect on the next roll — no reload.

Creatures that roll the same number stand in one order in the tracker on every
player's screen, so End Turn and the turn marker agree for everyone. Within a
tie, a side that outnumbers the other goes last, a hostile creature goes before
a friendly one, and creatures with neither difference go in a fixed order that
you cannot choose.

## Skill audit

**Skill audit**, at the head of the Skills tab, shows which abilities the party
rolls use and lets you force one off or on.

It is also the editor for **custom skills**: flag any ability item to take part
in a party roll, scale it on a thief progression, and set a level factor (0.5
for "as a thief of half his class level").

Each row of **Party abilities** has a dice button that rolls that ability for
the whole party: every member who holds it rolls, and one card whispered to the
Judges lists the totals, the targets and the verdicts. An ability a party check
takes (Hasty Search, say) rolls that check's target, the one the Skills tab
shows, and the card says which check; any other ability rolls its own
throw. A target's tooltip says where it came from, part by part. Members who
made no roll are named under the card with the reason, and if nobody holds the
ability the card says nobody rolled. No round or turn passes.

### Flag a custom skill and roll it

1. Open the **People → Skills** tab. Press **Skill audit**.
2. Pick **Listen** under **Used for: Keen ears**.
3. Press **Roll Keen ears for the party**. The chat shows **Keen ears**.

   ![](../releases/v11.14.0/formation-audit-roll.png)

   *A Party abilities row rolled for the whole party.*

## Common problems

**A binding shows a skill that isn't there.** Its skill was never imported, or
the import was removed, and the binding stays listed until rebound.

**The map went dark.** Scene sync steps are fault-isolated, so one failure costs
only itself, and the console names the step that failed.

**A phantom party keeps coming back.** Records whose party actor was deleted are
pruned at world load. If one survives, its actor still exists somewhere.

**The party crosses a wilderness map and nothing is rolled.** No miles, no
encounter card, no navigation card: the party is still in Delve, which counts
turns and bills nothing on a map whose cells are a mile or more across (you are
told so once, in a whisper). A map counts as a mile or more across by its grid
units: on a hex map gridded by hand and left in feet, Foundry's default, the
cell's distance is read in feet, and nothing switches. Any of these moves the
party to a journey:

- units written as miles in **Scene configuration → Grid tab**, or by the Apply
  of the Battlemap scene control's **Map setup panel** (a party standing on the
  map switches at once);
- **Journey** picked in the selector beside the party's name;
- the map declared a wilderness map by the icon on its card in the scene
  navigation bar ([What kind of map is
  this?](battlemap.md#what-kind-of-map-is-this)).

The encounter card prints the party's evasion target but does not roll it;
surprise, and whether the party may evade, are settled by the system's Surprise
Matrix when combat starts.

**The party walks a dungeon map and no turns pass.** No turn card, the delve
clock still: either the party is still on a **Journey**, which counts miles and hours,
and a dungeon's corridors are not many of either, or it is **Kept together**,
which takes no time for walking. Only a map declared **Delve**, or one whose
encounter zone states a dungeon level, is a dungeon; a map that declares nothing
is not. The mode selector at the head of the first
**Expedition** tab shows which mode the party is in. **Delve** picked there, **Party system here**
on the Battlemap scene control's **Map setup panel**, or the icon on the map's
card in the scene navigation bar each makes it a dungeon (a party standing on
the map switches at once; see [What kind of map is
this?](battlemap.md#what-kind-of-map-is-this)).

**Saves look wrong.** The party actor has no saves of its own: pressing a save
on the party sheet rolls each member's own saves.

## Macros

The *ACKS Extras Macros* compendium carries these in its *Adventures and Fights*
folder:

- **Party Sheet** opens the exploration party sheet (above).
- **Wilderness Fight or Skirmish (GM)** opens a fight in the wilds with nobody
  in it yet, for you to fill. **Fight as a skirmish**, in its window, plays it
  out on a map. Pressed again before you fill it, the macro opens the same one.
- **Bring the Party Here (GM)** stands the party's token in the middle of what you
  are looking at, on the scene in view, and takes it off the scene it left. It
  acts for the party whose token you have selected, else for the only one that is
  elsewhere, else it asks which. A party already here is shown to you. Members out
  on their own stay where they are, and a notice names them.
- **Search Here (GM)** opens the search of the place the party stands in ([Search
  a scene](scene-search.md#open-a-scene)).
- **Selected Door (GM)** opens the window of the door selected on the Walls layer.
