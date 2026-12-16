# Battlemap — decisions

Rulings through v11.14.5: [DECISIONS-through-v11.14.5.md](DECISIONS-through-v11.14.5.md).

## In force

- 2026-09-15 — [The road graph is planar, because a city is not a chain](DECISIONS-through-v11.14.5.md#2026-09-15--the-road-graph-is-planar-because-a-city-is-not-a-chain)
- 2026-09-12 — [What the live walk of the road layer found](DECISIONS-through-v11.14.5.md#2026-09-12--what-the-live-walk-of-the-road-layer-found) — superseded in part by "2026-11-13 — Only what the module and the current system write is served"
- 2026-09-12 — [A road is a wall, on every grid](DECISIONS-through-v11.14.5.md#2026-09-12--a-road-is-a-wall-on-every-grid) — superseded in part by "2026-11-13 — Only what the module and the current system write is served"
- 2026-08-30 — [The tool says what a scene IS: family, units, system](DECISIONS-through-v11.14.5.md#2026-08-30--the-tool-says-what-a-scene-is-family-units-system) — superseded in part by "2026-10-09 — An undeclared map's system is inferred from its scale"; "2026-11-15 — A hex map is set up from its boxes, and Apply says what it rewrites"
- 2026-08-30 — [The right button pans; a sample says what it represents](DECISIONS-through-v11.14.5.md#2026-08-30--the-right-button-pans-a-sample-says-what-it-represents) — superseded in part by "2026-11-15 — A hex map is set up from its boxes, and Apply says what it rewrites"; "2026-11-15 — A box counts across and down"
- 2026-08-26 — [The panel is a window again, dismissed by the toolbar](DECISIONS-through-v11.14.5.md#2026-08-26--the-panel-is-a-window-again-dismissed-by-the-toolbar)
- 2026-08-26 — [The tool group has a resting state, and Escape leaves](DECISIONS-through-v11.14.5.md#2026-08-26--the-tool-group-has-a-resting-state-and-escape-leaves)
- 2026-08-26 — [One entered value, one slot](DECISIONS-through-v11.14.5.md#2026-08-26--one-entered-value-one-slot)
- 2026-08-19 — [Scene fields are written directly, no flag mirror](DECISIONS-through-v11.14.5.md#2026-08-19--scene-fields-are-written-directly-no-flag-mirror)
- 2026-08-19 — [Quarter-square quantization with a quarter-square floor](DECISIONS-through-v11.14.5.md#2026-08-19--quarter-square-quantization-with-a-quarter-square-floor)
- 2026-08-19 — [preCreateToken auto-sizing is opt-in per scene](DECISIONS-through-v11.14.5.md#2026-08-19--precreatetoken-auto-sizing-is-opt-in-per-scene) — superseded in part by "2026-11-15 — A hex map is set up from its boxes, and Apply says what it rewrites"
- 2026-08-19 — [Skew is baked into a corrected image, never simulated](DECISIONS-through-v11.14.5.md#2026-08-19--skew-is-baked-into-a-corrected-image-never-simulated)
- 2026-08-24 — [Gridless is an INPUT, and the correction squares the cells](DECISIONS-through-v11.14.5.md#2026-08-24--gridless-is-an-input-and-the-correction-squares-the-cells)
- 2026-08-19 — [The grid-mode seam: hex and gridless are ruled now, built later](DECISIONS-through-v11.14.5.md#2026-08-19--the-grid-mode-seam-hex-and-gridless-are-ruled-now-built-later) — superseded in part by "2026-08-24 — Gridless is an INPUT, and the correction squares the cells"
- 2026-08-19 — [Related rulings owned elsewhere](DECISIONS-through-v11.14.5.md#2026-08-19--related-rulings-owned-elsewhere)
- 2026-08-20 — [Verify scene writes by reading back; never emit NaN](DECISIONS-through-v11.14.5.md#2026-08-20--verify-scene-writes-by-reading-back-never-emit-nan)
- 2026-08-20 — [Calibration gets a control group; the session owns the state](DECISIONS-through-v11.14.5.md#2026-08-20--calibration-gets-a-control-group-the-session-owns-the-state)
- 2026-08-25 — [The panel is a sidebar tab, and the preview mesh is deaf](DECISIONS-through-v11.14.5.md#2026-08-25--the-panel-is-a-sidebar-tab-and-the-preview-mesh-is-deaf) — superseded in part by "2026-08-26 — The panel is a window again, dismissed by the toolbar"
- 2026-08-28 — [Terrain paints as regions, and the cell key is the identity](DECISIONS-through-v11.14.5.md#2026-08-28--terrain-paints-as-regions-and-the-cell-key-is-the-identity) — superseded in part by "2026-10-24 — The map shows one mode at a time"; "2026-11-16 — Paint is a core grid shape per value"
- 2026-08-29 — [The terrain vocabulary opens to imported keys](DECISIONS-through-v11.14.5.md#2026-08-29--the-terrain-vocabulary-opens-to-imported-keys)
- 2026-08-29 — [Mud and snow leave the brush](DECISIONS-through-v11.14.5.md#2026-08-29--mud-and-snow-leave-the-brush)
- 2026-08-29 — [A hex has sides, corners and centres, and a road is a declared path](DECISIONS-through-v11.14.5.md#2026-08-29--a-hex-has-sides-corners-and-centres-and-a-road-is-a-declared-path) — superseded in part by "2026-09-12 — A road is a wall, on every grid"; "2026-11-13 — Only what the module and the current system write is served"
- 2026-10-09 — [An undeclared map's system is inferred from its scale](DECISIONS-through-v11.14.5.md#2026-10-09--an-undeclared-maps-system-is-inferred-from-its-scale)
- 2026-10-09 — [The brush paints at the book's grain](DECISIONS-through-v11.14.5.md#2026-10-09--the-brush-paints-at-the-books-grain) — superseded in part by "2026-10-15 — A river or a coast is a line"; "2026-10-15 — The country is read from the map, and the Judge's word stands over it"
- 2026-10-09 — [A recipe's grid is aligned the way the calibration aligns one](DECISIONS-through-v11.14.5.md#2026-10-09--a-recipes-grid-is-aligned-the-way-the-calibration-aligns-one)
- 2026-10-15 — [A river or a coast is a line](DECISIONS-through-v11.14.5.md#2026-10-15--a-river-or-a-coast-is-a-line)
- 2026-10-15 — [The country brush paints three layers](DECISIONS-through-v11.14.5.md#2026-10-15--the-country-brush-paints-three-layers) — superseded in part by "2026-10-24 — The climate is the map's"; "2026-10-24 — The map shows one mode at a time"; "2026-11-25 — Closing the palette disarms every brush, and a stroke shows its layer"
- 2026-10-17 — [The country brush's layers are a registry](DECISIONS-through-v11.14.5.md#2026-10-17--the-country-brushs-layers-are-a-registry) — superseded in part by "2026-11-16 — Paint is a core grid shape per value"
- 2026-10-24 — [The brush paints the board alone](DECISIONS-through-v11.14.5.md#2026-10-24--the-brush-paints-the-board-alone)
- 2026-10-24 — [The climate is the map's](DECISIONS-through-v11.14.5.md#2026-10-24--the-climate-is-the-maps) — superseded in part by "2026-11-14 — 32. Four one-time conversions go, one slice per feature" (docs/DECISIONS.md)
- 2026-10-24 — [The map shows one mode at a time](DECISIONS-through-v11.14.5.md#2026-10-24--the-map-shows-one-mode-at-a-time) — superseded in part by "2026-11-14 — 32. Four one-time conversions go, one slice per feature" (docs/DECISIONS.md); "2026-11-25 — Closing the palette disarms every brush, and a stroke shows its layer"
- 2026-10-25 — [A layer can derive the territory](DECISIONS-through-v11.14.5.md#2026-10-25--a-layer-can-derive-the-territory)
- 2026-10-28 — [The map's declaration is on its navigation card](DECISIONS-through-v11.14.5.md#2026-10-28--the-maps-declaration-is-on-its-navigation-card)

## 2026-11-13 — The footprint's square is the book's; the assistant's ladders are the scene's — SUPERSEDED IN PART 2026-11-15, 2026-11-16, 2026-11-25

**Ruled** (owner): "Fix backed values to imports and also expose somewhere as
editable (this is a global rule applying here, fix whenever caught)"; and, on
the trap figures' open question, "Values: import or drop".

**Decision.**

- A footprint's square is read, not stated. `footprintFeet`'s `feetPerSquare`
  has no default and the battlemap imports nothing from the formation: the
  square is the unit the Monster Size table's squares row names in its own
  label (MM ch. 1), imported into `monsters` / `sizeSquare` beside
  `sizeFrontage` and read by `monsters/sizes.mjs` `sizeSquareFeet()`. The Judge
  edits it in the Ruledata Browser (Settings tab → Game Settings → ACKS II —
  Extras → Imported Rules Tables → Open Ruledata Browser) like the frontage.
- With no square, `footprintFeet` answers the override or null, as it already
  does for a category with no frontage; the token keeps its size and the
  rescale warning says the square and frontage are not both imported. A token
  with no category needs the square too, so it keeps its size as well.
- The assistant's chip ladders are the scene's, computed per scene at render:
  the size hotbar is steps of `sceneFeetPerCell(scene)`, the square-size
  ladder steps of `scene.grid.distance`, and an unentered map cell is worth
  the scene's `grid.distance`. A scene with no usable distance offers none.
  Nothing in either ladder is a figure from a page.

**Rejected.**

- *Chips from the imported size categories.* A category's frontage is a count
  of squares, not a distance a Judge picks for a token or a map, and a world
  with no import would show no chips at all.
- *A rules window in the formation module for the square.* The figure is the
  monster book's, beside the frontage it multiplies; a second home would be a
  second thing to import and to edit.

**Cost.**

- A world that has not imported the Monstrous Manual's tables sizes no token
  from a category and no category-less token; it keeps what each token has
  until Manage imports → Rules tables runs. No migration is built (owner
  ruling on earlier data).
- The two ladders are in different units (feet and the scene's own), as the
  fields they sit under already were.

## 2026-11-15 — A hex map is set up from its boxes, and Apply says what it rewrites — SUPERSEDED IN PART 2026-11-16, 2026-11-29

**Ruled** (owner, forwarding a field report "an example of some of the
feedback I've received and agree with"): "Battlemap setup for hex maps is very
unintuitive. I tried to do this with scale bar, but it dont work. I tried with
corners, abut still dont work. And in teh final i tried the Box, but everytime
it says that it needs another samples, and with another hexes with it still
sayas 20% offset or something like this, very stressful experience. And "Apply
hex grid scene" looks like "save changes" button by functionality." On
auto-sizing at map scale: "Yes, and Anything that is outside scale should get a
border (maybe a looking glass effect?) to clarify that it is not to scale", and
asked whether that holds where the scene had it on, "Yes, write it off". On a
loose fit, the standing rule: "players get blocks, judges get warnings".

**Decision.**

- A hex family is fitted to every box drawn around a single hex
  (`fitHexLattice`), on the lattice core's own grid reports for the family
  (`hexProbe`), with each axis scaled by itself, so boxes on different rows
  agree. A box that is not one hex, or too far from the rest to place, is left
  out and counted on the panel; a box drawn between brings a far one in. The
  family the boxes read as is a warning and the Judge's choice stands.
  Confidence is the boxes' edge residual in image pixels against a hand
  accuracy, and a loose fit names its worst box and never disables Apply.
- Corners are refused on a hex family, at the press, naming the box tool. A
  hex box carries no cell count. A scale bar on a hex family suggests the cell's
  worth through the centre spacing and places nothing.
- What Apply still needs is said, one line per gap, each naming the control
  that closes it (`planSetup`). The cell's worth is the Judge's entry, then a
  bar's, then the scene's own distance only while the unit written is the
  scene's; otherwise it is blank and asked for.
- Each apply solves without side effects and one writer writes that solve, so
  the panel's lines and the write read one answer. The done notice names the
  grid and the unit.
- An apply at a mile or more a cell writes token auto-sizing off, whatever the
  scene had; below that it writes it on.

**New evidence** for superseding in part the 2026-11-13 entry, under seven
days old: its sentence that an unentered map cell is worth the scene's
`grid.distance` let a gridless scene, its unit changed to miles, be written at
five miles a hex unasked. A live walk of the report the same day showed it,
with the size chips at 15840' to 190080' after a six-mile apply.

**Supersedes in part.** 2026-08-30 "The tool says what a scene IS": a hex
apply is fitted to every box, not pitched to one (three exact boxes over two
rows read 19.7% loose under the old fit). 2026-08-30 "The right button pans; a
sample says what it represents": a hex box says no count (a three-hex box was
divided on both axes). 2026-08-19 "preCreateToken auto-sizing is opt-in per
scene": the apply turns it on only below a mile a cell (a one-cell token was
created at half a cell after a six-mile apply). 2026-11-13, as above.

**Rejected.**

- *Taking only the first box.* It discards the Judge's best data.
- *Averaging box sizes with no lattice.* It cannot use distant boxes and still
  needs a lattice to score them.
- *Hiding the corners tool on a hex family.* The family is session state, and
  the toolbar would re-render on every change; the refusal at the press says why.
- *Blocking Apply on a loose fit.* A Judge gets warnings.
- *Writing the unit when it is chosen.* A unit without its distance flips the
  scale test.

**Cost.**

- One box alone reads fair at best and often cannot tell the two hex families
  apart; one box around a block of hexes is taken as one large hex with only a
  shape warning. Both are on the panel, not prevented.
- At the reporter's hex size a box far out is unreachable until boxes step out
  to it.
- Placed tokens, tiles and walls do not move with an apply; the confirmation
  says so.

## 2026-11-15 — A box counts across and down

**Ruled** (owner, asked whether a square-grid box's one "spans" count becomes
two): "Two numbers (recommended): “3 across, 1 down”. Any box shape works."

**Decision.** A box on the square and scale-only families carries a count
across and a count down, each 1 unless the Judge says otherwise, and the fit
divides the box's width by the one and its height by the other. A hex box
carries neither.

**Supersedes in part** 2026-08-30 "The right button pans; a sample says what it
represents": its one count divided both axes, so a strip of three squares read
a third as tall as it is wide.

**Rejected.** *One count, labelled as a square block.* It keeps the arithmetic
right only for square blocks, and a strip is the shape a Judge drags along a
row.

**Cost.** Two inputs per box row instead of one.

## 2026-11-15 — The panel says what it writes, and the token section answers to the scale

**Ruled** (owner, forwarding the field report of the entry above): "Token Size
refit functionality is still puzzling to me what is this does, because it says
it is feets", with the rulings already quoted there ("players get blocks,
judges get warnings"; "Yes, write it off").

**Decision.**

- The footer lists what Apply would rewrite, one row per change with units
  (grid, cell worth, image, token sizing, a formation's system), and the
  confirmation lists the same lines as given, so it never re-derives a figure.
  Its placeables sentence shows only where something is placed.
- The cell's worth sits beside the units select. The party system and the
  country selects, which save as they change, sit under their own heading
  below the scale; the units select stays with what Apply writes.
- A single box whose shape reads as the other hex family is told apart from a
  wrong family only by a second box, and the panel says both causes
  (`planSetup`'s `lone`). It stays a warning.
- At a mile or more a cell the token section is one line, since tokens there
  are not sized to footprints. Below it the chips say their unit and their
  parts, the whole-scene rescale sits with them, and a line says whether
  placed tokens are auto-sized and where that is changed.
- A token's size is read from `_source`. The prepared `width` and `height` are
  core's animated values: a size change's first animation frame runs at once
  and the rest only as the canvas ticks.

**Evidence.** On 2026-11-15 the rescale reported "1 token rescaled" on every
press with nothing to see. Read live on core 14 with the pane's ticker frozen,
three presses counted 1, 1, 1 while `_source.width` already held 0.5 and the
prepared width still held 1; with 90 frames driven the prepared width
caught up and the count was 0. The half-cell cause first proposed (core holding
widths to half cells) was refuted: core stores 0.25 as 0.25.

**Rejected.**

- *Re-rendering the token section on token selection.* A `controlToken` hook
  would re-render the form under a field being typed into; the controls say
  instead that they act on the selected tokens, and a press with none selected
  says so.
- *A confirmation that words its own figures.* Two wordings of one answer can
  disagree; the panel's lines are the one wording.

**Cost.** The footer grows with the rows; it scrolls within its own bound so
the button stays on screen.

## 2026-11-15 — A token not drawn to the scene's scale is marked

**Ruled** (owner, answering whether a mile-scale apply leaves token
auto-sizing off): "Yes, and Anything that is outside scale should get a border
(maybe a looking glass effect?) to clarify that it is not to scale." Asked to
build it with three defaults (players see it; the party token never gets it;
each seat can turn it off): "Keep defaults".

**Decision.** A token whose stored size differs from its footprint at the
scene's cell, by more than half the quantum the sizer rounds to on either axis,
carries a magnifying-glass rim drawn as a child of its own container, solid and
in none of the disposition colours. It is judged against the unrounded
footprint, never the sizer's answer, so the floor that keeps a man grabbable
does not call him right. The party token, a marker's token and a scene with no
usable distance are never judged; with nothing imported there is no footprint
and no mark. Every seat sees it, a client setting turns it off per seat, and
nothing is written to any document. Hovering reads the direction and the drawn
size; the Judge and the token's owner also read the footprint in feet and where
it comes from.

**Rejected.**

- *Core's dynamic token ring.* Turning it on writes to the token.
- *A true magnifying filter.* A filter pass per token per frame.
- *Recolouring core's border.* It shows only on hover or selection.
- *Comparing against the sizer's answer.* Its floor hides the owner's example.
- *A stand-in footprint where nothing is imported.* A figure in source.

**Cost.** On a map whose cell is several times the imported square, every
auto-sized small token carries the mark, since the floor draws it larger than
it is. Canvas text does not follow the type-size setting.

## 2026-11-16 — Apply moves what is placed with the map — SUPERSEDED IN PART 2026-11-16

**Ruled** (owner, asked whether Apply should move placed walls, tiles, notes,
drawings, regions and tokens with the map, after a live probe, or keep them in
place): "Move them, build now (Recommended)".

**Decision.** A square or hex apply, and a scale-only apply that changes the
grid size, is written with core's `autoReposition`, so everything placed keeps
its place on the image while the image is rescaled and shifted under the new
grid. A painted cell's polygon moves with it; its cell key, and its shape, are
then taken again from the hex the cell's centre now lies in, since a key names
a cell of the grid and the grid moved against the image.

**New evidence** for superseding in part the 2026-11-15 entry, under seven
days old (its Cost bullet that placed things do not move): the release before
it said they do ("Changing scene dimensions repositions placed tokens, tiles,
and walls proportionally", `apply.confirmShift` in v2026.11.14), and a live
probe on core 14 the same day the owner ruled read what core's option does. On
a hex scene sent an apply-shaped update with it, a wall's ends stayed within
0.0003 of their fraction of the scene's rectangle, a painted cell's polygon not
at all, the grid size written was kept, and no per-document update hook fired.
With the grid changed against the image, the painted cell's polygon stayed on
its feature while its key named a different hex, and the map read no terrain
there; nobody had read how a painted cell is stored when the earlier entry was
written.

**Rejected.**

- *Keeping placed things in place.* Walls, roads and water drift off the
  features they trace, and every painted cell answers for another hex.
- *Moving the module's own placeables by hand.* Core's option already moves
  every embedded kind in the same update.

**Cost.** One apply rewrites every placed thing on the scene, and the re-key
is a second write after it. A token moves by its corner and keeps its size in
cells, so where the cell's pixel size does not change in the image's own
proportion its centre lands a fraction of a pixel off.

## 2026-11-16 — The size chips are the imported size categories

**Ruled** (owner, 2026-11-14, standing): a value nothing imported stays blank,
with the page reference as its tooltip, and no figure in source stands in.

**Decision.** The token section's chips are one per size category whose
frontage and the square are both imported; a chip stamps that category's
footprint and its tooltip says where the figure comes from and how many cells
it draws at here. With nothing imported there are no chips, and the caption's
tooltip is the page reference.

**New evidence** for superseding in part the 2026-11-13 entry (its sentence
that the size hotbar is steps of the scene's cell, and its rejection of chips
from the size categories): at a cell of a hundred feet the steps offered 50 to
600 ft, so the 50 ft chip gave a man a 50 ft footprint; at six miles they read
15840' to 190080'. Frontage times the imported square is a distance in feet,
which `footprintFeet` already computes, so the rejection's ground is gone, and
showing nothing without an import is what the 2026-11-14 ruling requires.

**Rejected.** *Steps of the scene's cell.* They are sizes no creature has.

**Cost.** At a large cell every chip draws at the quarter-cell floor, so the
chips stamp different footprints that look alike on the map; the not-to-scale
mark says which.

## 2026-11-16 — The window is called Map setup

**Ruled** (owner, asked whether to rename the window "Map setup" everywhere:
the title, the toolbar tool and the Scene configuration button as "Map
setup…"): "Map setup (Recommended)".

**Decision.** The window's title (with the scene it sets up), the Battlemap
group's tool and the Scene configuration button say Map setup; the window's
own first heading names the section it heads.

**Rejected.** *Keeping seven names.* A Judge told to open one cannot find it
under another.

**Cost.** The guide, MODEL and the plates named the old words until Phase 4 of
the map setup revision rewrites them.

## 2026-11-16 — The travel-system row says what a party will take

**Decision.** Apply no longer writes the declared travel system: the select
writes it as it changes, and the apply's flag record is written key by key so
it never overwrites one. The footer's travel-system row shows the system the
scene's scale will call for once applied, where none is declared, which is what
a party placed there adopts.

**Evidence.** The row compared the declared system before and after an apply,
and the select had already written it, so the two differed for one render at
most (ledger T-0611).

**Rejected.** *Removing the row.* A foot-scale scene applied at six miles
switches its party to journey without a word on the panel.

**Cost.** None found.

## 2026-11-16 — Paint is a core grid shape per value

**Ruled** (owner, 2026-11-16, on the maps' regions): "Both should be fixed to
using the foundry native regions instead of polygons with unreachable
ack-extra code"; "The new actor types like districts are a UI for the more
complex needs, not a replacement for a fundamental object type"; "Design
principles, composition (extend) better than bespoke"; "Non grid regions for
gridless maps like city districts", and imported Regions "Keep locked". The
owner's "no legacy support" stands for worlds painted before this.

**Decision.** A paint layer's value is still one Region flag and still one
Region per value per layer, but the Region's cells are core's own `grid` shape
(`GridShapeData`): forest on hexes 3:4 and 3:5 is one Region,
`terrain = "forestDeciduous"`, with one shape holding both offsets and no
polygon. `terrainHexes`, `territoryHexes` and `domainHexes` (the paint flag,
not the vassal row's field of the same name) are gone, and a `PAINT_LAYERS`
entry is `{flag}`.

- **Point reads** are core's `testPoint` on each non-hole grid shape of the
  layer, the Regions in the scene's order, the first to claim the hex winning.
  **Enumerations** (`layerPlan`, `derivedHexes`, a domain's `paintedHexesOf`)
  read the same shapes' offsets through `layerCellsOf`, each hex once under its
  first claim, so the two agree where a hand edit left a hex doubly claimed.
  `lib/regions.mjs` `gridCellsOf(region)` is the offsets read.
- **Writes** are one Region update per cell: the cell leaves every grid shape
  of the layer and enters the value's Region's first grid shape, a Region
  emptied is deleted and a missing one created, and the writes of a scene run
  one after another. A brush Region is created unlocked, so core's grid tool
  reaches it; "Keep locked" is for the Regions an import draws.
- **Apply** reads every grid shape's cell centres as fractions of the scene
  rectangle before `scene.update` and looks each up on the new grid after it,
  the nearest centre keeping a collision. It covers every grid shape on the
  scene, the paint layers' and the zones an import drew alike, which closes a
  drift the zone Regions of the native-regions slices had under Apply.
- **Old worlds** keep their polygon Regions, which core still draws; they hold
  no grid shape, so no read or brush write finds them and the brush paints a
  new Region beside them. No notice, check or lang string says so.

**Supersedes in part** three entries. *2026-08-28 Terrain paints as regions*:
the cell key as aligned flag and the claim that a point test "needs a rendered
placeable". *2026-10-17 The country brush's layers are a registry*: a layer's
pair of flags, `hexesFlag`, and `PAINT_LAYERS` as pairs. *2026-11-16 Apply
moves what is placed with the map* (under seven days old): the re-key's
mechanism, a polygon's centroid naming the cell. Kept from all three: one
Region per value, one value per hex per layer, the layers' visibility, hex
grids only.

**New evidence** for the 2026-11-16 entry: a grid shape carries no pixels, so
there is no polygon to move with the image and nothing to read a centroid off,
and core's reposition leaves a grid shape's offsets as they were
(`Scene#repositionObjects`, `case "grid"` moves only `origin`). What drifts is
which cell lies under each offset, which a read of the cell's place taken
before the write and looked up after it answers exactly. The earlier entry
rebuilt a polygon per hex because the cell had to be stored beside its shape;
the shape now is the cell.

**Rejected.**

- *A RegionBehavior sub-type for the value.* Its value would be a per-client
  registry's (a raw uuid in core's form for a domain), it changes
  `documentTypes` and so needs a world relaunch, and the palette is already
  the UI that sets a value. Counter-argument (medium): a behavior would let
  core's Region config set the value and reuse the zone reads of the
  native-regions slices; it loses on a vocabulary that is dynamic (imported
  terrains, the world's domains) and on the relaunch.
- *`region.testPoint` for paint reads.* It rebuilds the Region's clipper
  polygons on each ask, so a drag pays for it per stroke; it cannot match the
  enumeration, which reads offsets; and it answers false where the elevation is
  undefined.
- *A stored cell index* (a set kept beside the shapes). Core caches the offset
  set in each grid shape already; a second copy is the aligned-flags problem
  this entry removes.

**Cost.** A map drawn before this reads empty until it is painted again. A hole
or a non-grid shape a Judge adds to a paint Region paints nothing, and is
carried through the next write untouched. Every write replaces the Region's
whole `shapes` array (about 16 bytes a cell; the offsets field has no maximum),
and an Apply takes a read of every grid cell before it writes.

## 2026-11-25 — Closing the palette disarms every brush, and a stroke shows its layer

**Ruled** (owner, 2026-11-25, on the B02 design board for ledger rows T-0599,
T-0600 and T-0602): "A on all three".

**Decision.**

- **Closing the palette disarms the brush, whoever armed it.** A brush the
  toolbar armed also rests the Battlemap group on its resting tool when the
  group and the Country brush are still the active pair, so the tool is no
  longer lit and the next press on it arms the brush and opens the palette
  again. A brush a sheet armed is disarmed as before.
- **A stroke shows the layer it paints.** The first stroke on a layer the
  map view does not show (another mode, or the handout view on) switches the
  view to that layer's mode with the handout off and opens the Map modes
  window, the switch arming already makes. The press that opens a stroke
  decides it, an erase included; a Terrain stroke changes nothing, since
  core's own regions draw the terrain under every mode and the handout. A
  mode or the handout picked with no stroke after it stays as picked.

**Supersedes in part** *2026-10-15 The country brush paints three layers*:
"Closing the palette disarms a brush the toolbar did not arm", and so the
toolbar's exemption it implied. Kept: a sheet can arm the brush, and the
rejection of a sheet-armed brush left armed, whose reason now covers both.
Also *2026-10-24 The map shows one mode at a time*, its Q4a: a mode no longer
stays off until the Judge picks it again once the brush paints its layer, and
the handout switch is turned off by a stroke on a layer it hides. Kept: the
mode is the client's and outlives the brush and every control; a pick with no
stroke after it stands.

**New evidence.** A toolbar-armed brush left armed on close kept catching the
canvas with nothing on screen to say so, which is the 2026-10-15 reason
applied to the toolbar's own case; and the lit tool swallowed the next press
(core's `SceneControls` ignores a press on the active tool), so the palette
could not be reopened from the toolbar until another tool was picked. Under
the 2026-10-24 rule that arming shows a layer, a hand pick of Terrain or the
handout after arming left later territory strokes writing where nothing drew
them.

**Rejected.**

- *Keep the toolbar's brush armed and reopen the palette on the next press*:
  the canvas stays caught while nothing says so, the case the 2026-10-15
  rejection already named.
- *Refuse a stroke on a hidden layer*: it puts a gate on the Judge's own
  surface where a switch the brush already makes on arming says the same.
- *Switch the view on every pick while armed*: it overrides a choice the
  Judge just made; the stroke is the moment the Judge asks to see the layer.

**Cost.** A Judge who picks Terrain to look under a territory brush and then
paints sees the view switch back on the first stroke.

## 2026-11-25 — The square's size in feet is a unit of measure and stays in source — SUPERSEDED IN PART 2026-11-25, 2026-11-26

The owner, the same day, on the import of the rounds to a dungeon turn: "Too
aggressive, rounds per turn is very generic rules, not IP", and as the test:
"If it is a generic concept that actual IP relies on to describe itself
mechanically, it's likely it doesn't need imported." (`docs/lib/DECISIONS.md`,
2026-11-25; the test is in `.claude/rules/ip-doctrine.md`.) An audit of what
was already imported found one more such concept, the size in feet of one
square of the battle map: the size categories' frontage cells are counts of
squares, so the square is the unit they are written in. Asked "Move the
battle-map square's size in feet back into source as well?", with the buttons
"Yes, move it" and "Keep it imported", the owner chose:

"Yes, move it"

The words are the button's; the choice is the owner's.

This supersedes in part "The footprint's square is the book's" (2026-11-13,
above): its first Decision bullet, that the square is read and not stated, its
second, on a world with no square, and the first bullet of its Cost. The
ladders, and what that entry rejected, stand.

**Ruled.**

- The square's feet is a constant in `monsters/sizes.mjs` with its page
  reference (MM p. 11), and `sizeSquareFeet()` answers it and never null. The
  `monsters` / `sizeSquare` table, its recipe and its declaration are gone.
- A category's frontage stays imported (`sizeFrontage`): it is a figure the
  page sets. A token with no category is one square and is sized in a world
  that has imported nothing; a token with a category still waits on its
  frontage.
- The owner, asked whether the six frontages should be stated in source as
  well: "Size category to scale is probably safe to treat as IP, rounding
  conventions only if it creates no extra work beyond the one import." The
  row the import reads is the page's frontage in squares, which is each
  category's frontage already rounded by the page. So the one import carries
  both, and no second import or source table is built for the rounding. That
  reading of the second clause is the session's.

**Cost.**

- The Judge no longer edits the square in the Ruledata Browser, and a hover
  that cited the import shows the page reference stated in source.
- A world that imported the square between v2026.11.14 and v2026.11.24.1
  keeps its `sizeSquare` table. The rules-table import carries forward every
  table its layer holds, so a re-import does not drop it, and the Ruledata
  Browser lists a table whose edit changes nothing. No tool removes it.
- The formation's wide frontage (`formation` / `wideFrontageFeet`, RR p. 288)
  is a second import that the audit read as the same unit. It is left
  imported: the march frontage and the rank interval beside it are figures the
  page sets, and a column needs all three.

## 2026-11-25 — Every size the sizer writes carries a stamp

The ruling is [lib's, 2026-11-25](../lib/DECISIONS.md#2026-11-25--a-body-keeps-the-size-a-hand-gave-its-token-told-from-the-modules-own-by-a-stamp):
a group body keeps the size a hand gave its token across a gather, and the footprint lock is the one mechanism that keeps
auto-size off it. This feature's part: the preCreate auto-size, Map setup's "Rescale tokens on scene" and the chips'
reset write `flags.acks-extras.sizeStamp` with the size, and a chip and the custom size do not. The flag names are in
lib's constants and re-exported here. The cost it adds here is that Rescale skips a locked body until the reset clears its lock.

## 2026-11-26 — The hex family is read from two boxes, and a map regular in its image is read in its own proportions — SUPERSEDED IN PART 2026-11-27

**Ruled** (owner, 2026-11-25, on the defects in this release): "Bugs: just fix
them." Design calls are the batch's, by three principles: every value has a
control, everything has a manual override or entry point, and nothing is
buried in a hidden table. The release hub approved the reworded
`ACKS-BATTLEMAP.warn.familyAmbiguous`.

**Decision.**

- The lattice decides the family once two used boxes hold two node positions
  along at least one axis, with the centres rising with the nodes along every
  axis they spread on, and the other family's lattice places at least two of
  them. The threshold it replaces, three boxes spread on both axes with three
  placed on the other family, was set by map setup slice A2 (2a1f8030) and
  was in no entry here. The ambiguity line asks for one more box a few hexes
  away instead of three across and down.
- `fitHexLattice` reads a stretched scene's boxes a second time at the
  image's own proportions, and that reading answers (`read: "image"`) only
  where it places more boxes than the canvas reading and carries no family
  warning. Apply already scales each axis by itself, so the scene comes out
  in the image's proportions and the hexes regular on it.

**Evidence** (offline at the fit's interface, 200 seeded draws of ±3 px edge
noise per set, 150 px hexes, re-measured on `main` before the change):
pointy rows stretched 1.25x on canvas, chosen as rows, read the other family
in 200 of 200 draws for a diagonal pair and for a row of four; after, 3 to 4
of 200 for the pair and 0 for the row. A second box beside a lone box read as
the other family now clears the line, which `familyMismatchLone` promised and
the old gate did not keep. Flat columns regular in the image on a 4:3 scene
got no fit in 200 of 200 draws for every set; after, every set fits with
every box used and no warning. The wrong family on a true canvas never reads
clean, before or after. At the reported hex (the 30.7 by 47.3 px box on the
4:3 scene), over all four types with edge and with position noise, for a
diagonal pair, two neighbours in a row and a row of four: the right family
reads the other family in no draw before or after, and its ambiguous reads
fall from 74 to 99 of 200 for a pair to 2 to 9; the wrong family reads clean
in no draw, and is now told by the lattice in 165 to 196 of 200 where the
shape told it before.

**Supersedes in part.** Nothing in force here; the threshold was a slice's.

**Rejected.**

- *Reading every stretched scene in the image's proportions.* The walk's own
  map is a squashed image that its scene draws true; the canvas reading is
  the right one there, and it keeps answering.
- *A two-frame shape test for a stretch carried in the image as well.* It
  flips the "block drawn first is left out" case (T-0608) and waits on a
  ruling on `HEX_SHAPE_LEAN`.
- *A panel line naming which reading answered.* Nothing a Judge does changes
  with it, and Apply writes the scene's new width and height, which Scene
  configuration shows.

**Cost.**

- Two boxes give the lattice less to go on: a hand's noise lifts two boxes'
  RMS past `TIGHT_PX` now and then, and the call falls back to the shape, as
  it did before for every pair.
- A row of exact boxes read on the other family's lattice gives the lattice
  no direction (the nodes zigzag, the centres do not), so the shape decides
  it, as before.
- A lone box keeps only its aspect, and a 1.25x stretch of one family is the
  other family squeezed. A box around a block beside one honest box on a
  stretched scene of regular image hexes still takes the block for the hex,
  as the canvas reading did.

## 2026-11-26 — Map UI defects: dependent fields wait, the opacity shows its figure, and the map speaks the party sheet's mode names

Three calls from the map UI defect batch, drawn on one board and approved by the release hub under the owner's
"Bugs: just fix them" ruling (every value has a control, everything has a manual override, nothing hidden):

- **A wall row's dependent fields are disabled until their layer is chosen.** Under "Not a road" the street kind and
  name, and under "Not water" the boat tick and name, took input that the write then dropped. They are disabled until a
  surface or a kind is picked, and enabled at once when one is, so nothing typed is thrown away. Rejected: writing
  them anyway onto a wall with no layer (a value no reader consults).
- **The Map modes window's opacity shows its figure and waits on a mode.** The slider gained its percentage as text
  beside it, a name and a tooltip; on Terrain, which draws no overlay, it is disabled with the reason as a visible
  line. Rejected: hiding it on Terrain (the stored figure would vanish with it).
- **The map tools use the party sheet's names for the three modes**: Delve, Journey, In the city, in place of
  Dungeon, Wilderness, Settlement, and the clearing entry and the setup select say "Not declared", the face's own word
  for that state. The party sheet is where the mode runs; the map only declares it, so its words follow. No formation
  string moved. Cost: a Judge used to the old labels on the scene card, the picker and Map setup reads new ones.

## 2026-11-26 — A world's square table is the Judge's override of the stated square

Supersedes in part "The square's size in feet is a unit of measure and stays in
source" (2026-11-25, above): its Ruled bullet that the `monsters` / `sizeSquare`
table is not read, the first bullet of its Cost in part (a world that holds the
table does edit the square in the Ruledata Browser), and its second, that an
upgraded world's table is listed and "changes nothing". That entry is under seven days old, so
the new evidence is named. The owner, 2026-11-25, on the design choices of the
release hub: "make the call yourself and build, as long as it follows the repo's
design rules and has had a reasonable pass for these general principles: every
value has a control, everything has a manual override or entry point, and
nothing is buried in a hidden table." On this row the owner had earlier said
"only if they were dropped for "Not IP" grounds"; the entry above is such a
drop, and its Cost records what it left: a table a world already holds, listed
and editable in the Ruledata Browser, that nothing reads. The hub's call, T-0781: "Departs from the earlier direction, on the new
principles. Do not drop the orphan table. Make the listed table the Judge's
override of the constant stated in source".

**Ruled.**

- `sizeSquareFeet()` answers the `feet` of the world's `monsters` /
  `sizeSquare` table, row `squares`, where it holds a positive figure, read
  through `lib/tables.mjs` `getDoc` so a Judge's override layer wins, and
  `SQUARE_FEET` otherwise. It still never answers null. A blank, zero,
  negative, non-numeric or missing-row figure leaves the constant.
- The constant stays in source with its page reference (MM p. 11), and a
  token with no size category is one square in a world that holds no table. No
  recipe produces the table and `expectTables` does not declare it: a
  declaration would list it as outstanding in every world, and the import
  stays one the module no longer makes.
- An example: a world that imported `sizeSquare` while the square was imported
  lists it in the Ruledata Browser (Settings tab → Game Settings → ACKS II —
  Extras → Imported Rules Tables → Open Ruledata Browser). A Judge who edits its
  `feet` to 7 now has `footprintFeet({})` answer 7 on each side and a category
  of 7 × 3 squares answer 49 by 21 feet; clearing the edit returns the stated
  square.

**Rejected.** Dropping the table from every world (a tool, or the importer
discarding it): the value would have lost its control, against the owner's
principle. Declaring it with `expectTables` so a fresh world is offered it: the
square is a unit the module states, so a fresh world has nothing to import.

**Strongest counter, MEDIUM.** A Judge's table now shadows a constant the
owner ruled a unit of measure, so a world can hold two squares: the footprint
counts in the table's and engagement (`engagementFeet()`) in the constant's.
Not HIGH: the table exists only where a Judge or an earlier import put it, and
engagement is ruled the adjacent square of the book, not the footprint's unit.

**Cost.** A table with no recipe and no declaration is listed in the Ruledata
Browser by what a layer holds and never by an outstanding list, so a world that
never held one cannot reach the override there.

## 2026-11-27 — The placement auto-size keeps a re-created token's hand size

The preCreate auto-size ran over every created token, so a token that formation
re-creates from its stashed `toObject()` (combat start and end, join, leave,
disband, an orphan prune), or that is pasted, lost a width and height a hand set
in Token Config. The owner's design principle is override: a hand's value wins
over automation, and the explicit re-fit stays the Judge's.

**Ruled.** The hook keeps a created token's size where it differs from its base
actor's prototype token and either differs from the token's `sizeStamp` or the
token has none. The size chips' reset and Map setup's "Rescale tokens on scene"
remain the explicit ways to re-fit.

**Rejected.**

- Stamping formation's snapshot instead: a Token Config resize writes no stamp,
  so the snapshot could not tell a hand's size on a token the module never sized.
- Locking every re-created body: a lock outlives the gather and stops later
  re-fits.

**Cost.** A token placed at a prototype size that the prototype later changed
keeps the old size through a re-create, until Rescale or the reset chip re-fits it.

## 2026-11-27 — The brush paints a neighbourhood, Escape puts it down, and its layer pick is a tab

Three calls from defect batch B18, drawn on one board and approved by the batch
under the owner's "Bugs: just fix them" ruling (2026-11-25) and its three
principles: every value has a control, everything has a manual override or
entry point, nothing is buried in a hidden table. Brush sizes are the owner's
own request ("would be cool to select larger brush sizes", ledger row T-0910),
taken off ROADMAP's brush row, which keeps the flood fill.

- **The palette offers three brush sizes**: the hex under the pointer, it and
  the ring around it, it and two rings. The faces count the cells (1, 7, 19)
  and the tooltips say which. A press paints the whole footprint, its cells
  outside the scene's rectangle dropped, in one write of the layer's regions
  inside the scene's write queue: one update carries every strip and the
  value's add, an emptied region goes in one delete, a new value's region in
  one create. A drag writes again only when its centre hex changes, and Erase
  takes the same footprint. The footprint walks core's `getAdjacentOffsets`
  ring by ring, so every hex type is right with no parity rule of the
  module's own. The size is the client's, like the layer: kept while the
  window is open, never stored.
- **Escape puts an armed brush down** and rests the group where the toolbar
  armed it, as the capture modes' Escape does (*2026-08-26 The tool group has
  a resting state, and Escape leaves*); the palette stays open on its
  disarmed hint. A key typed in a field is the field's. Before this, core's
  dismiss binding answered Escape by closing every open window, the palette
  among them, and the palette's close disarmed: the brush went down only with
  everything else on screen.
- **The palette's layer pick is a row of tabs under a visible "Brush paints"
  caption, and the Map modes window keeps its pills under "Map shows".** The
  two groups drew the same rounded chips with the same two words and no
  caption, one choosing the layer a stroke writes and the other the layer the
  map draws (T-0601). Tabs fit the palette because a pick there swaps the
  swatch set beneath it.

**Rejected.**

- *A free radius or a slider*: it hides how many hexes a press writes, which
  the three faces state; a further size is one more entry in the offered list.
- *A write per cell of the footprint*: nineteen queued region updates for one
  hex of drag.
- *Escape left to core's dismiss*: it closes the Judge's other windows to put
  the brush down.
- *Renaming either group's buttons*: the words are the layers' and the modes'
  own names, which other surfaces use; the caption says what the pick decides.

**Cost.** A large brush dragged across a border moves every hex of its
footprint, those another value holds included, as a one-hex paint always has
for its hex. Escape is held only while the brush is armed; with it down,
Escape closes windows as core does.

## 2026-11-27 — Removing samples: one word for it, and Clear all samples has a way back

From defect batch B18 (T-0635), approved as the entry above. The capture tool
**Eraser** shared its word with the palette's **Erase**, which unpaints hexes,
and **Wipe** cleared every sample at once with no hint and no way back.

- The capture tool is **Remove samples** (`fa-xmark`, the glyph of a sample
  row's own remove button), and its hint stays "Click a sample to remove it."
  A sample row's button is named "Remove this sample".
- **Wipe is Clear all samples**, still one press with no confirm. Its notice
  names what it cleared, and Map setup shows a "Cleared: …" line with
  **Restore**, which puts back exactly what was cleared. The line goes when a
  new sample is drawn, Apply runs or the scene changes. With nothing to clear
  the press says so and changes nothing. A bake still clears the samples with
  no Restore: they describe the image the bake replaced.

**Rejected.**

- *A confirm before clearing*: a prompt in the way of the Judge's own press,
  where a way back costs the press nothing.
- *Keeping Restore after a new sample*: the restored set would mix with
  samples drawn since, for a fit the Judge has already moved past.

**Cost.** The cleared set is held by this client's session and is lost on a
reload.

## 2026-11-27 — The image reading answers where the canvas finds no hex, a row reads its family from either lattice, and a strip does not outrank a hex

Three fit defects from batch B18 (T-0866, T-0594's row of four, T-0936),
decided under the owner's "Bugs: just fix them" ruling and its three
principles; a Judge is warned, never blocked, by a fit that may be wrong.

**Decision.**

- **The image reading answers where the canvas reading finds no hex**, with
  its warning, and where it places more boxes than the canvas reading and
  carries no family warning the canvas reading is free of. Hexes regular in
  the image on a stretched scene, with the other family chosen, were refused
  on every box ("no box is one hex", Apply disabled) because the one reading
  that placed them also said the family was wrong; they now fit with the
  other-family line, as the same boxes do on a true canvas.
- **Two used boxes are always placed on both families' lattices, and the
  lattice tells the family when either placement has a direction** (two node
  positions along an axis, the centres rising along every axis spread on). A
  row of boxes zigzags between two node heights on one family's lattice
  while its centres stay level, and rises on the other's; one direction is
  enough to tell which lattice holds the boxes.
- **Between two groups of boxes that agree among themselves, the one smaller
  by more than the size spread on some axis and larger by more than it on
  none is the hex.** A box around two side-by-side hexes is as tall as one
  hex and twice as wide, so "smaller on both axes", the old test, never told
  it from the honest box under a hand's noise, and the box drawn first won.

**New evidence** (offline at the fit's interface, 400 seeded draws of edge
noise per set, re-measured on the batch's tip):

- flat columns regular in the image on a 4:3 scene, rows chosen: no fit in
  400 of 400 draws for one box, a pair, a row of four and a walk of five;
  after, every draw fits with the other-family line (one box by shape; a pair
  by lattice in 394, by shape in 6; the row and the walk by lattice);
- pointy rows stretched 1.25x wide with columns chosen, a row of four: read
  clean in 66 of 400 draws, after 0; the mirror, flat columns 1.25x tall with
  rows chosen and four along i, 58 of 400, after 0;
- a two-hex strip drawn before one honest box at 30.7 px hexes: the strip
  set the hex in 130 of 400 draws, after 0, at 75 and 150 px 0 before and
  after. No assertion of the battlemap suites flipped but the guard row
  below; one that tolerated the clean row of four was tightened.

**Supersedes in part** *2026-11-26 The hex family is read from two boxes*:
its Decision bullet 2 (the image reading stands only with no family
warning), its Decision bullet 1 where the centres had to rise on the chosen
family's own placement, and its Cost bullet 2 (a row of exact boxes on the
other family's lattice left the call to the shape). Kept: two boxes are
enough, the other family must place two, and the canvas reading answers a
scene whose image is squashed and drawn true.

**Rejected.**

- *Gating the strip on a shape test alone*: the lone strip and the lone
  honest box differ only in aspect, which is the family question over again.
- *Widening `HEX_SHAPE_LEAN` from 0.12 to 0.2 or 0.25* (T-0594(c), the ruling
  the 2026-11-26 entry left waiting). It fits flat columns stretched 1.25x,
  refused today on every box (at 0.25 every box in 400 of 400 draws, at
  150 px and 75 px), but in 120 seeded draws per layout two blocks drawn
  beside one honest box took the hex more often in 48 of 448 layouts, worst
  60 to 120 of 120 (pointy rows, odd, 150 px, diagonal blocks), and a strip
  drawn first at 30.7 px took it in 1 of 400 draws on each type where it took
  it in none; 0.2 is worse in the same 48. Any bound leaves a cliff, so the
  bound stays and the entry point for a map past it is a per-box "this box is
  one hex" control (ROADMAP).

**Cost.** A lone straight strip of two on a stretched scene with the right
family chosen, refused before, now fits as one hex in 172 of 400 draws,
each time with the line that the box may be a block. The guard row "pointy
rows, odd/even, flat: the block alone" reads one box by shape with that line
instead of failing.

## 2026-11-29 — The battlemap tools keep core's own role test

The owner's standing rule is to follow Foundry's permissions and invent none ([../DECISIONS.md](../DECISIONS.md), 2026-11-26). Core draws the Walls, Lighting, Sounds and Tiles scene-control groups on `game.user.isGM` alone (`client/canvas/layers/walls.mjs`, `lighting.mjs`, `sounds.mjs`, `tiles.mjs`, a `visible` test) and gives a document's creation the Assistant role by default (`common/abstract/document.mjs`, `metadata.permissions`), so a test on the scene's ownership or on Create Regions in these tools would be one Foundry does not make: it would invent a permission. The roadmap's row 10 is closed unbuilt and the tools stay the Judge's, as core's own role test. *Strongest counter (weak to medium):* a Scene has ownership and Create Regions defaults to Player, but the tools also write walls and behaviors, which no grant reaches.

## 2026-11-29 — A shared outline bias is fitted out, and a far box is seated where the boxes read better (T-0593)

**Ruled** (owner): "Build the deferred held by measurement".

A hex map's boxes drawn a few px too big all round (one bias every outline
shares) put a far box a hex short or long: the bias is in the sides, so it
stretches the hex size the far nodes are read at, and the centres of the boxes
already placed do not carry it.

**Decision.**

- **A shared outline bias is fitted out.** The fit's reading of a set of boxes
  carries one distance every box is drawn outside or inside its hex, held
  toward zero by one observation of an edge's own variance, so boxes whose
  centres say nothing of it read as drawn true.
- **A box is seated at the node that reads better.** A reachable box takes the
  node it is nearest, unless the boxes placed so far and this one read better
  by `SEAT_Z` standard deviations on a neighbouring node, with a hand
  explaining every box. After the placement, the same boxes are placed again as
  if each were drawn up to the hand's noise outside or inside its hex, and that
  placement stands where the boxes read better on it. No refusal and no new
  warning: the fit answers a node, and the family, confidence and warning lines
  are the ones already shown.

**New evidence** (offline at the fit's interface, 520 draws per row, a
cluster of 3 to 7 boxes each drawn 4% too big and one box 15 to 40 hexes
away): the far box along j landed right in 362 draws, refused in 92 and wrong
in 66 (17 of the wrong read "fair" with no warning); it is now right in 428,
refused in 92 and wrong in 0. Along i it is right in 406, and boxes drawn 4%
too small (far box along j, then i) are right in 394 and 363, with none
wrong. The earlier suite's assertions run against the changed fit: 58,033
pass, 0 fail.

**Rejected.**

- *A refusal bound*: it turns a wrong placement into no placement and leaves
  the Judge the same map to set up by hand.
- *The bias term in the reach* (measured 2026-11-27): it placed fewer boxes
  right (167) and left wrong ones; the reach decides whether a box can be
  placed, and the bias belongs to which node it is placed on.

**Cost.**

- Displacing one box changes the placement of others, and a box that read
  right before reads wrong in about 3 of 16,800 draws measured.
- The fit weighs the ring of neighbouring nodes for each placed box and
  re-places the set four more times: worst case 157 ms at 24 boxes on a stretched scene.
- Residuals, in ROADMAP row 9: a cluster in one line with the far box off the
  line; the bias on x and on y opposite ways; 30 px hexes with a shared bias;
  position noise of 3 px on top of the bias.

## 2026-11-29 — A box on a hex map can be ticked One hex (T-0594(c))

The control 2026-11-27 named (its Rejected bullet on widening
`HEX_SHAPE_LEAN`: "any bound leaves a cliff, so the bound stays and the entry
point for a map past it is a per-box 'this box is one hex' control") is built,
to the approved board, under the owner's "Build the deferred held by
measurement".

**Decision.**

- **A box on a hex family carries a Map setup tick, One hex**, stored on the
  sample as `oneHex: true` and absent when off. A ticked box passes the shape
  gate whatever its proportions, and an unticked box of the proportions of a
  ticked one (within `HEX_SHAPE_LEAN` and the hand) passes with it. The size
  consensus keeps the largest group of boxes that agree among the groups that
  hold a ticked box, so a ticked box is never the one outvoted by an unticked
  block.
- **The tick is offered where the Judge can still use it**: on a box the fit
  left out as not one hex, on a ticked box, and on every box while the fit
  finds none. A box in the fit on its own shape has no tick. The row's tooltip
  says which of the states holds, and the "no box is one hex" line adds the tick
  as the second way out.
- **A box admitted on the tick alone has no vote in the family.** Its
  proportions are not a hex's, so the shape reading leaves it out and, where no
  used box votes, the family is read as ambiguous; the lattice still tells the
  family where two used boxes have a direction, as before.

**New evidence** (offline at the fit's interface, 400 seeded draws per row,
right family chosen, 150 px hexes): flat columns drawn stretched 1.25x wide
fit no box in 394 to 398 draws for a single box, a pair, a row of four and a
walk of five; with the first box ticked, the row of four and the walk of five
are used whole and read clean in 400 of 400, the pair in 394 (6 read ambiguous
by shape) and the single box in 398 with the ambiguous-family line (the other
2 read clean). Pointy
rows stretched 1.25x tall fit no box in 374 to 394 draws; with the first box
ticked they fit as the columns do (the pair in 393). No placement read wrong
with the tick. The earlier suite's assertions with
nothing ticked: 58,033 pass, 0 fail.

**Supersedes in part** *2026-11-15 A hex map is set up from its boxes*: its
Decision bullet 1's sentence that a box that is not one hex is left out and
counted on the panel; it is now left out only until the Judge ticks it. Kept:
a hex box carries no cell count, and a loose fit warns and never blocks Apply.

**Rejected.**

- *Widening `HEX_SHAPE_LEAN`* (2026-11-27): the cliff stays.
- *Counting a tick as a vote in the family*: a box admitted on the Judge's word
  beside a family warning would answer the family from the one box the Judge
  said is out of the ordinary.

**Cost.**

- A map past the shape range is fitted only after the Judge ticks a box on it;
  it is no longer refused with no way in, and no box is ticked for the Judge.
- A ticked box that is not one hex is fitted as one: the Judge's word stands and
  the loose-fit and out-of-reach lines are the only check on it.

## 2026-12-02 — The not-to-scale mark is turned off until it has a new look

The owner: "The pink "magnifying glasses" need to go. Not the look I meant and
they don't look good. Turn off for now and make a note that the feature needs a
new UI built".

**Decision.** The battlemap entry no longer installs the mark: no token draws
it, no hover readout is drawn, and its client setting is not registered, so no
inert toggle is left in the settings. `scale-mark.mjs` stays, since the Map
setup card reads its `sourceLine`, and the mark's verdict and figures are what
a new look will show. The new look is ROADMAP row 13.

**Rejected.** Keeping the mark behind its setting, off by default: a setting
whose only state is the look the owner ruled out is a control for nothing.

**Cost.** A token drawn at a size other than its footprint carries no sign of it
until the new look ships.

## 2026-12-03 — A wall's sector is its own colour on the Walls layer

The owner, shown a joined picture of AX2's map with area O's walls brown and
every other area's red: "The brown walls looked correct, and I like the idea of
different color walls for each zone as a Judge UI enhancement, should back rule
that to AX-1 for the different faction regions." Then: "The backfill is for
another session."

**Ruled** (the architect's design on those words, 2026-12-03; only the quotes
are the owner's):

- **The thing is a sector.** The owner's "zone" there meant a lettered section
  of AX2's map (area O), and AX1's "faction regions" are the same thing: a set
  of walls the Judge sees in one colour. "Zone" stays the encounter zone's
  (`kind.sceneZone`, a Region with the encounter-zone behaviour), and AX2's
  `ax2.zone1` spans sections A and C, so the two cannot share a word. "Region"
  stays core's document. No feature, lang key, register or cookbook names a
  sector today.
- **A wall carries `flags["acks-extras"].sector = {key}`.** `key` is a locator:
  the letter or number the map's key opens with ("O"), or an ordinal for a
  group whose printed name is content ("3" for a faction region). It is a wall
  layer, read and written through `lib/wall-layers.mjs` like the road and water
  layers. Nothing is stored on the scene. The one label shown is the neutral
  "Sector O", built from the key; no printed name is carried or shown.
- **The colour comes from the key**, through a new lib `color.mjs`
  `keyColor(key)`: a letter or number becomes an ordinal (A = 0; "12" = 12),
  the hue steps by the golden angle per ordinal and the tone cycles in a short
  second band, so neighbouring keys sit far apart; any other key falls back to
  a mixed hash. It is the same on every client and never written.
  `hashedColor` is neither used nor retuned: A to T hash to twenty olives
  (`#9ca630` to `#77a630`), and `domainColors` defaults to it. The palette's
  figures are the design board's.
- **It is drawn by one wrap**: a libWrapper WRAPPER on
  `foundry.canvas.placeables.Wall.prototype._getWallColor`, the method's one
  owner, in `lib/patches/wall-tint.mjs` with a `registerWallTint(fn)` seam. The
  battlemap's sector tint answers for category `normal` only; every other
  category and every door state (open, locked, secret, terrain, invisible,
  ethereal, window, blank) keeps core's colour, which carries what a sector
  cannot. The line, the endpoints and the direction icon take the one value.
  A change under the module's flags on a wall sets that wall's `refreshLine`
  (an `updateWall` hook), since core's `_onUpdate` does not for a flag; the
  toggle runs `canvas.walls.setAllRenderFlags({refreshLine: true})`; the
  colour is cached per key, since core refreshes every wall at each Walls tool
  change.
- **Who sees it is core's decision.** Wall lines draw only while the Walls
  layer is active, and core shows the Walls control to a GM alone
  (`client/canvas/layers/walls.mjs`). The feature adds no role test. The
  Judge's control is a toggle tool, "Sector colours", on the Walls scene
  control, its state a client setting, on by default and kept out of the
  settings window. A scene with no sectors looks exactly as core draws it.
- **The hand path:** a Sector row on the wall's configuration sheet
  (`wallSheetFields`), the key with its swatch, an empty key clearing it; and a
  "Set sector…" button on the Walls control that writes the selected walls in
  one `updateEmbeddedDocuments`, an empty key clearing. Core's preset slot is
  not armed.
- **The import contract.** A traced segment may carry `sector` (a string
  locator), and `wallSources` passes it into the flag; a segment without one
  writes no `flags` key, so every shipped scene stays byte-identical. Whichever
  reader made the wall sets it, as with `storey`: AX2's area O came off the
  plate and the other sections off their detail maps (kit data), and AX1's
  regions may come from a recipe block. A tracer whose output starts carrying
  `sector` bumps `WALL_TRACE_VERSION` (importer, 2026-11-19, "Wall traces ride
  in the saved text").

**Rejected.**

- Colouring every category by sector: a door, a secret door or a terrain wall
  would stop reading as one.
- The sector on the stroke and the category on the endpoints: both read
  `_getWallColor`, so it takes a second wrapped method, and the endpoints of
  7,700 walls overlap.
- An overlay like `road-markers.mjs`: it redraws everything on every wall
  update, draws every line twice, and needs a role test of its own, which the
  wrap inherits from core.
- Following a Region's colour: AX2's sections have no Regions, and its
  encounter zones span several sections.
- A colour override per sector stored on the scene, or core's preset armed with
  a sector: the first is a surface nobody asked for; the second falls off at the
  next Door or Terrain press, which replaces the whole slot
  (`WallPalette.onClickPreset`).
- Touching the sidebar Walls tab, which groups by category.

**Left out, built only on an ask:** a legend of the scene's sectors, printed
sector names by import, select-by-sector, a colour override per sector.

**Cost.** A door, terrain or invisible wall shows no sector. Two keys that are
not letters or numbers can come out close in colour, and the Judge cannot
change it.

*Strongest counter (medium):* a section's boundary is often drawn by its doors
and terrain walls, which keep core's colour, so the Judge reads the boundary
from the normal walls around them. Medium and not high because doors are short
runs between normal walls: in the AX2 kit, 7,582 of 7,695 walls are door 0.

## 2026-12-10 — A token is sized from tables in hand and resized once after the load (T4e) — SUPERSEDED IN PART 2026-12-11, IN PART 2026-12-15

The `monsters` document's `sizeFrontage`, `sizeSquare` and `sizeBands` tables are RollTables of the rules compendium (`lib/monster-size-codecs.mjs`), loaded on demand. Under the rule-tables plan, a figure is computed where its table is in hand and never from a pending one (`lib/tables.mjs` `held`).

The owner's word 4, 2026-12-10: "Seems like compendium, should only need to recompute when there is a change (load on demand), a calculator that demands on load is not sequencing correctly. Honestly the calendar should work that way too..." The orchestrator reads it as: a derived figure is computed when its table is in hand and stored where its reader finds it. Example: a Player drags a Large monster onto an auto-scale scene on a seat that has not loaded the frontage table; the token is created at the size the actor's prototype carries, and the same seat loads the table and resizes it to its category's frontage a moment later, with the stamp.

**Ruled.**

- *In hand.* `sizingInHand` (`monsters/sizes.mjs`): each of `sizeFrontage` and `sizeSquare` is held, or the compendium holds none (a table nothing produced reads as the blank it is; `sizeSquare` has no extraction and is normally absent). A table the compendium holds that the registry has not loaded, a failed load included, is not in hand.
- *Creation.* `preCreateToken` sizes the token as before where the tables are in hand. Where not, it creates at the size the token arrives with, marks the creation in the operation's options, and the creating client's `createToken` awaits `ensureSizeTables` and resizes once, writing the stamp (`stampOf`), through the same `keepsCreatedSize` judgement. Nothing is resized after a failed load, a deleted token, a hand-resized one or a scene whose auto-scale was switched off meanwhile.
- *The other writers* (`rescaleSceneTokens`, `resetSelectedFootprints`) await the load and write only where the tables are in hand. The assistant's panel awaits it in `_prepareContext` outside a mile-a-cell scene; the monster import warms the frontage with its other reads (`warmCasterReads`); the character sheet's vitals band awaits `sizeBands`.
- *The scale mark* judges from what is held and starts no load at page load: the first hover over a token asks for the tables and the marks draw when they land.
- *A Judge's Ruledata Browser override of a moved table is not carried.* Edit the table in the compendium's own sheet.

**Rejected.** A per-actor footprint snapshot: it depends on the scene's feet per cell, which differs per scene. Cancelling the create and issuing it again after the load: core's drop path awaits the created token, which is inferred and not walked.

**Cost.** A token placed with the tables unloaded is one frame at the size it arrived with, and its size is written twice (creation, then the fit). The sync API `battlemap.sizeForToken` and `footprintFeet` read what is held and answer as blank on a seat that has not loaded the tables. The scale marks of a cold seat appear after its first hover or the assistant's opening.

*Strongest counter (medium):* a stored per-token size would need no load at creation. Medium because the size is a function of the scene's grid as well as the actor's category, so a stored copy is stale on every scene it was not made for.

## 2026-12-11 — A write of a size table refits the tokens the module sized (R3)

Extends 2026-12-10 "A token is sized from tables in hand and resized once after the load" (its creation and `createToken` pair stand unchanged). The new evidence: R3 builds the figure keeper (`docs/lib/DECISIONS.md`, 2026-12-11). Token size is the figure `tokenSize` (`token-scale.mjs`): core's `width` and `height` with the sizing stamp, recomputed on a write of `sizeFrontage` or `sizeSquare` for the tokens of every scene with auto-scale, on one seat. A token whose stored size is neither the stamp's nor, with no stamp, its prototype's keeps its size (`moduleSized`, stricter than the creation's `keepsCreatedSize`: a stamped token a hand resized back to the prototype's size keeps it), and with the tables gone every token keeps the size it has. The writers of the figure (`rescaleSceneTokens`, `resetSelectedFootprints`, the creation pair) store it through the figure's `update`. Example: a Judge corrects the Large frontage; every token the module sized Large on an auto-scaling scene is refit, and a Large token the Judge dragged to another size is not. **Cost:** a token that was never stamped and sits at its prototype's size is refit too, as a fresh placement would be.

## 2026-12-15 — The size tables load at the battle map's entries, and a token stores their answer

The ruling is `docs/lib/DECISIONS.md`, "2026-12-15 — R9 battlemap". Example: the not-to-scale mark's hover readout, when it returns, reads the token's `frontage` flag and loads nothing; Map setup loads the size tables as it opens.
