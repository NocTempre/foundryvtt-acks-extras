# Map setup & token scale

**Map setup** fits Foundry's grid to the one drawn on your map, whole pixels and
scale included, from samples drawn on the canvas, then sizes tokens to what they
actually are. GM only.

## Open Map setup

**Battlemap** in the scene controls, the ruler icon, holds the ways of sampling a
map, **Clear all samples**, the road and water presets,
**Map setup** and **Map modes**. The *Maps* folder of the *ACKS Extras Macros*
compendium opens the same windows: **Battlemap Setup (GM)** and **Map Modes (GM)**. Entering the group brings the window up, and
closing it loses nothing: samples and typed numbers belong to the scene. The
scene's configuration is a second way in, which views that scene first. With a
scene of your own in place of Reed fields:

1. Open the **Scenes** sidebar tab. Right-click **Reed fields** in the sidebar. Press **Edit**.
2. Open the **Basics** tab. Press **Map setup…**. You see **What this map's grid is**.

The window's title names the scene it is working on. It opens clear of the
middle, with Apply pinned to the bottom.

## What kind of map is this?

The first answer in the window changes the rest of it, and the window opens on
whatever the scene already uses. In the Map setup window:

1. Pick **Hex grid — rows (pointy top)** under **What this map's grid is**. Tick **Even offset**. You see **Apply hex grid to scene**.
2. Pick **Scale only — no grid** under **What this map's grid is**. You see **Apply scale to scene**.

   ![](../releases/v5.5.0/battlemap-setup.png)

   *Map setup on Scale only, for a map with no grid.*

3. Pick **Square grid** under **What this map's grid is**. You see **Apply grid to scene**.

- **Square grid** is the ordinary battlemap, fitted to the boxes drawn on the
  map's own squares.
- **Hex grid, rows** (pointy top) or **columns** (flat top) suits a wilderness
  sheet. One box tight around one hex becomes one Foundry hex, and every added
  box tightens the fit. The grid lands on the map's hexes either way; **Even
  offset** decides whether Foundry's hex numbering matches the map's.
- **Scale only, no grid** is for a map with no grid to fit. The ruler and token
  sizes become true, the image is never rescaled and the map stays gridless.

## Say what a cell is worth

The unit and the worth of a cell are written to the scene by Apply. Everything
that knows a real length converts through them, so a party on a map of very
large hexes is sized as a party rather than as a county. In the Map setup window:

1. Pick **Scale only — no grid** under **What this map's grid is**.
2. Pick **Miles (mi)** under **Distance units**. Open the **Scale** tab. Type `3` under **One ruler cell is**. You see **Apply scale to scene**.

On a grid the same field reads **One drawn square is** or **One drawn hex is**.
Changing the unit empties it, so a scene never reads a figure in a unit it was
not measured in. A scale bar dragged on the map fills it too, and chips offer
the likely intended value (4.9 becomes 5).

## Set the squares Foundry writes

On a coarse map, one Foundry square can be smaller than one drawn square, and
each drawn square then carries a neat block of them. In the Map setup window:

1. Open the **Grid** tab. Pick **Square grid** under **What this map's grid is**. Type `10` under **One drawn square is**.
2. Open the **Scale** tab. Type `5` under **One Foundry square is**. Type `100` under **Square size (canvas px)**.
3. Tick **Independent X / Y**. Tick **Allow skew**.

Left empty, **One Foundry square is** makes a Foundry square match a drawn one,
and the pixel size keeps the map the size it is now. A warning appears where the
two grids cannot share lines. A hex map has no second choice: one drawn hex is
one Foundry hex, at **Hex size (canvas px)**. Figures read off the picture say
*image px*; sizes the scene is given say *canvas px*.

**Independent X / Y** is for a map scanned stretched, and **Allow skew** for one
scanned crooked; the fit then reports the skew and rotation it found. Where the
image is crooked or its cells are not square, the window offers **Bake corrected
image**, a straightened copy saved beside the original, which is never touched.
A hex apply stretches each side of the image by itself and needs no bake.

## Teach it the grid

More samples make a better fit, and the red preview grid snaps onto the map's
lines as soon as there are enough. The tools are picked in the scene controls and
work on the canvas; closing the window keeps the samples.

- **Draw box** takes a rectangle dragged over the map's own cells; on a square
  map, a couple in different corners serve well. A box may span a block of
  squares, with **across** and **down** on its row saying how many. On a hex map
  each box sits tight around one hex, a few rows apart; a box too far from the
  rest to place is left out until boxes between reach it.
- **Pick corners** takes clicked grid intersections on a square map, and corners
  several squares apart are the most informative. With three or more and **Allow
  skew** ticked the fit sees rotation and skew. On a hex map the tool says so and
  names **Draw box**.
- **Scale bar** takes a drag along the map's printed scale bar, and **reads** on
  the bar's row holds what the bar says. On a hex map the bar suggests what a hex
  is worth, centre to centre; only boxes place the hexes.
- **Remove samples** removes a clicked sample. **Ctrl+Z** removes the newest one,
  and each sample has a remove button in the window's list. The right mouse
  button is left alone, for panning. Typing in a field keeps Ctrl+Z and Escape
  for the field.
- **Clear all samples**, the trash can, removes every sample and says what it
  cleared. Until a new sample, an apply or a change of scene, a **Cleared** line
  in the window carries **Restore**.

The arrow at the head of the tools, **Escape** and the window's own button stop a
tool and keep the samples. With a tool armed:

1. The map shows **Reed fields**.

   ![](../releases/v4.27.1/battlemap.png)

   *A map halfway through setup, boxes drawn over its squares.*

2. Press **Stop sampling**.

The fit card reports the cell size, how many boxes it used and how well the
samples agree; each figure's tooltip says what it was worked out from.

## Apply

A list in the window says what Apply still needs, one line per gap, each naming
the one thing to do and where. Apply waits until it is empty. A box the fit
leaves out says why on its own row, and a warning says when the boxes argue for
the other hex family. A scene already set up says what grid it is.

Above the button, **Apply rewrites** lists one row per change: the grid, what a
cell is worth, how far the image is stretched and shifted, token sizing, and the
party system a party will take here where the scene declares none. Each row reads
as the scene has it, then as after Apply. The confirmation repeats the rows.

- **Apply grid to scene** and **Apply hex grid to scene** rescale and shift the
  background so Foundry's grid sits on the map's, and set the distance per cell.
  Tokens, tiles, walls, notes, drawings and regions move with the map, and
  painted hexes follow the hexes now under them.
- **Apply scale to scene** writes what the map's distances are worth and rescales
  nothing.
- Applying turns token sizing on where a cell is under a mile and off where it is
  a mile or more, even if it was on.
- On a scene that declares no system, a party formation that arrives takes the
  one the map calls for, with a notice ([Say how a party travels
  here](#say-how-a-party-travels-here)).

## Say how a party travels here

The choices on the window's **Scene** tab are written to the scene the moment
they are picked; Apply does not write them. In the Map setup window:

1. Open the **Scene** tab. Pick **Journey** under **Party system here**.
2. Pick **Borderlands** under **Territory here**.

   ![](../releases/v11.10.0/battlemap-scene-country.png)

   *Map setup with the party system, the ground and the territory of the whole
   scene.*

**Delve** runs a party's turn clock, **Journey** the day's march, **In the
city** crosses in blocks, and **Kept together** moves the party as one group and
takes no time for its walking. A formation arriving takes that system, and follows a
change while it stands there. A map left *Not declared* calls for the first of
these that fits:

- **Journey**, where a cell is a mile or more.
- **In the city**, where the place the map belongs to has a market, or a district
  is drawn on it.
- **Delve**, where an ACKS Encounter Zone on it states a dungeon level.
- **Kept together**, on any other map in squares, a building inside a city
  included. The city's count of blocks and turns goes on when the party steps out
  again.

On any other map, such as a picture with no grid, a journey or a city goes on
and a delve becomes **Kept together**. So declare your own dungeon maps
**Delve**, here or with the icon on the map's card in the scene navigation bar.
What the book counts as a dungeon, a ruin, a cave, a sewer or a lair among them,
is on JJ p. 235.

**Ground here** and **Territory here** are what a hex nobody painted reads as, and all that a map
with no hexes has. **Climate of this map** is shared by every hex.

Each scene's card in the navigation bar carries an icon for the declared system,
and a faint question mark for none. Clicking it offers the systems and *Not
declared*, and right-clicking it clears the choice. A party standing on the map
switches at once. Players see no icon.

### Say it from the navigation bar

With the icon's picker open:

1. You see **In the city**.

   ![](../releases/v11.12.0/battlemap-scene-nav.png)

   *The systems to choose from.*

2. Press **In the city**.

A journeying party reads all of it: the hex it stands in answers the ground its
speed, road and foraging are priced on, its encounter table, its territory and
its climate. The party sheet shows each answer and where it came from, and its
Judge's hand page overrides any of them ([Overland travel](formation.md#overland-travel)).

## Turn token sizing on or off

Token sizing decides whether tokens dropped on a scene are sized to their
footprints. Apply sets it, and this changes it afterwards.

1. Open the **Scenes** sidebar tab. Right-click **Reed fields** in the sidebar. Press **Edit**.
2. Open the **Basics** tab. Tick **Auto-size tokens**. Press **Save Changes**.

## Size the tokens already placed

The window's **Tokens** tab sets footprints in feet. A monster is
sized by its size category and anything else is one footprint square. A
formation's party token is left to the formation rules. In the Map setup window:

1. Open the **Tokens** tab. Press **Rescale tokens on scene**.

- A chip per size category under **Size categories** stamps that footprint on the
  selected tokens, and **Custom size (feet)** with its tick stamps a figure of
  your own. The arrow button removes the stamp and derives the size from the
  creature again. A stamp survives rescales. Tokens are selected with the
  ordinary **Token** controls, with the window left open.
  Each chip's tooltip says where its figure comes from, and a control pressed
  with nothing selected says so.
- The frontages come from the Monster Size table (MM ch. 1), which the Monstrous
  Manual import brings ([Managing imports](importer.md#managing-imports)). Until
  then there are no chips, a token with a size category keeps its size, and
  Rescale says how many did and what is missing.
- The table is edited on its own sheet (Compendium Packs tab → ACKS Extras —
  Rules Tables → Monsters), and your figure wins.
- A line under the controls says whether tokens placed here are auto-sized. At a
  mile or more a cell the section is that one line, with no controls.

## Painting the country

On a hex map the country is said by Foundry's own Regions. The **Regions** scene
controls draw one. **Draw Grid Spaces** takes a hex at each press, and a double
click on the last hex finishes the Region; the other tools draw any other shape.
With **Select Regions** in hand, a double click on a Region opens its window. On
a hex map the **Appearance** tab there says what country the Region is, and one
Region may say all three:

- **Terrain** is one of the kinds of country the encounter tables know, with any
  further kind the imported travel tables name.
- **Territory** is civilized, borderlands, outlands or unsettled. The Territory
  map mode draws it, for the Judge alone.
- **Domain** holds a domain, dropped there from the **Actors** sidebar tab or
  taken from its list ([Domains](domains.md#on-the-map)).

In the window of a Region drawn on a hex map:

1. Pick **Swamp (marshy)** under **Terrain**. Pick **Borderlands** under **Territory**.

The button at the foot of the window saves it. While a Region has the name
Foundry gave it, a pick also fills in its name, its color and who sees it, all
on the same tab: terrain shows to everyone, territory and domains only on the
**Regions** controls.

What you see is what counts. A Region covers each hex whose center is inside it,
and once it says a country its outline snaps to those hexes. It takes them out
of any other Region that says the same kind of thing and nothing else, and a
notice names what each one lost. Undoing the drawing does not give them back. A Region that
also says something more, such as a place or an encounter zone, keeps its shape:
there the two overlap, the one made last wins, and the notice says so. Foundry's tools also move,
reshape and delete a Region, the ones an import drew or an older version of the
module painted among them; a locked one opens from the **Placeables** sidebar tab.

### Map modes

The map shows one mode at a time over its terrain. **Terrain** is the map as
everyone sees it, **Territory** draws a border in each territory's colour inside
its hexes, and **Domains** does the same for domains. **Trade routes** draws every
[trade route](markets.md#draw-a-trade-route) along its road or river, with its
traders' pictures; a press on a line picks it. The **Map
modes** tool in the scene controls opens the window. In the Map Modes window:

1. Press **Terrain**. Press **Territory**.

   ![](../releases/v11.10.0/battlemap-map-modes.png)

   *The Map modes window on Territory: the legend, what an unpainted hex reads
   as, the opacity and the handout view.*

2. Tick **Handout view**. Untick **Handout view**.
3. Press **Terrain**.

A mode stays on until another is picked. The window lists what each
colour means, what a hex with no border reads as, and the map's climate.
**Opacity** fades the borders and waits on Terrain, which draws none. **Handout
view** hides them, and the road and water markers. Players never see a map mode.

## Rivers and coasts

A river or a coastline is a line, not a painted hex. The **River** and **Coast**
presets in the Battlemap tools arm core's wall tool, so the next walls drawn are
that water, as the road presets do
([Streets, and quarters](formation.md#streets-and-quarters)). On the Walls
controls, **Mark the selected walls as water** takes walls that already exist, as
a coast while the **Coast** preset is armed and a river otherwise. On a wall's
configuration window:

1. Pick **River** under **Water**.
2. Type `Old ford` under **Name**.

   ![](../releases/v11.4.0/battlemap-water-lines.png)

   *A wall's settings: the water row naming a river a boat can follow.*

3. Untick **A boat can follow it**.

A river starts out one a boat can follow and a coastline does not. Under *Not
water* the tick and the name are greyed out. A water line blocks nothing, and one
that still restricts movement says so, because a party cannot travel along it.
On the Walls or Battlemap controls the lines are drawn over the map, a line no
boat can follow dashed; players see none of it.

A party standing on a river a boat can follow is following it, and the party
sheet says so. A party travelling by vessel over any water line draws its
encounters from the river's table.

## Formations

A party token is one square at the head of its marching column, at any scale, and
Rescale tokens leaves it alone. The column, the frontage and a fixed size of your
own are set on the party sheet ([formation](formation.md)).
