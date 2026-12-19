# Equipment, containers and fighting styles

Equip limits and a hand budget, fighting styles read from what is equipped, and
containers that carry their own encumbrance.

On the system's own character sheet, core's rows are moved into place rather than
rebuilt, so core's controls keep working; the module's character sheet shows the
same on its Equipment tab ([the character sheet](character-sheet.md#equipment)).

![](../releases/v3.3.0/equipment-light-controls.png)

*The inventory: what is worn and wielded, what is stowed, hands read 1/2 because
the lit lamp is holding one of them — and the lantern's own light controls on
the row where the gear already is.*

## Wear and hands

Equip an item and it lands in a **wear bucket** — head to foot, then off-body.
One taxonomy drives the buckets and the loadout summary, so they cannot disagree.

Hands are counted. A two-handed weapon needs both; a lit torch occupies one, and
you cannot light one with no hand free. The controls sit in their own box beside
core's own.

**"Not enough hands"** means the gear drawn asks for more hands than the
character has. With the default setting the sheet makes room by putting
something away, shields first and then weapons, newest first, and the
notification names what it took. The **Equip-limit enforcement** setting, in
**Settings tab → Game Settings → ACKS II — Extras**, changes this: *Block the
equip* refuses the draw instead, and *Advisory only (never block)* leaves the
gear as it is and only says so.

A weapon held in both hands has no bucket of its own: it is listed under
**Main hand · Off hand**, the two places it spans. A versatile weapon drawn
alone takes the two-handed grip by itself only when the character is trained
in the two-handed style; otherwise it stays in one hand until you set the grip
yourself.

A two-handed grip deals the die the weapon's type prints for that grip, with
the weapon's own modifier carried over. The weapon's melee row, on the item
sheet's Rolls tab, the character sheet's Rolls and Equipment tabs and the
Follower Card, shows that die while the weapon is held in both hands and rolls
it; held in one hand, it shows and rolls the one-handed die. Hover the die to
see which grip it is and where it came from. A weapon whose die you changed to
one its type does not print deals its own damage in either grip.

![](../releases/v11.3.0/equipment-two-handed.png)

*A masterwork Sword's Rolls tab: the melee row, with the die for the grip the
weapon is held in and the masterwork modifier kept.*

**A shield counts only in trained hands.** The sheet counts a shield's own
armour class (RR ch. 3) for a character trained in the Weapon & Shield style,
and Fighting Style Specialization in it adds its imported bonus on top. Without
the style the shield is marked with an advisory and its AC is not counted.

## Weapon sets

A character keeps two sets of what the hands hold, **Melee** and **Ranged**,
and switches between them in one click. They are on the module's character
sheet under **Equipment tab → Weapon sets**, below the Load header.

**Saving a set.** Hold what the set should be and press **Remember what's in
hand** on its row, or pick its **Main** and **Off** hand from the lists. A
weapon that needs both hands leaves Off reading *Both hands*; a weapon that can
be held either way also shows a **Grip** list. The row whose weapons are all
drawn is marked *In hand*.

**Switching.** The other set's row offers two buttons:

- **Sheathe and draw** puts away what the hands hold that the set does not name,
  and draws what it does.
- **Drop and draw** lets the weapons fall instead. A dropped weapon stays on the
  sheet, tagged *On the ground*, out of the Load and the hands; its **Pick up**
  button brings it back. A shield is never dropped: it is slung on either
  gesture.

Each button shows what the switch costs, and hovering it lists every step, what
it costs and the page it was read from. The costs are the Revised Rulebook's,
read with the rules tables (see [Rules tables](importer.md#rules-tables)); until
then the buttons show no total, and the hover names the page. A step the page
gives no cost, such as putting a weapon away with nothing drawn in its place,
leaves the total blank in the same way. Picking up a dropped weapon is a step
of its own, and drawing from a container costs what that container's access
costs.

A character with **Fighting Style Specialization** switches the steps it covers
for free, and the hover names the ability. The ability's waiver arrives with the
book: in a world that had it before, the Judge runs **Update Abilities** (at the
top of the Items sidebar) once.

The same switch is in the menu of the grip cell on the sheet's right rail, one
entry for each way of switching to each set that is not in hand.

On the system's own character sheet the sets show under **Worn & Wielded**, one
line each with what it holds, and the set not in hand has the same two buttons.
Sets are chosen on the module's sheet; once one is saved the line appears, even
with empty hands. A dropped weapon's row there is tagged too, with its own
**Pick up**.

In a combat that has started, a switch posts a chat card with its steps and
total; otherwise a notice says which set is now in hand. A set that would leave
the hands over-full is refused, naming what is in the way. A character under a
condition that stops movement cannot switch where a step costs an action; for
the Judge the switch goes ahead with a warning.

## Lighting a lamp from your own sheet

Every character gets light controls on the lamp itself — one to **light** it,
and once it is burning, **douse / re-light** plus, on a lantern, **open / close
the shutter**. They sit on the row where the gear already is.

You do not need to be in a party to use them. A character marching with nobody
keeps their own lights, and their token lights the room for it. What it costs is
the same either way: a free hand, the lamp, and a flask of oil — one of which is
burnt when you strike it.

The difference is what happens next. A party's lights belong to the marching
order, which burns them down as the dungeon turns pass and warns you when one is
about to go out. A light struck alone has no dungeon turn to burn against, so it
stays lit until you put it out.

Players use these on their own characters: the click is declared to the Judge's
client, which checks the character is yours and carries it out, and the table
sees what was declared. A player needs the lamp, its oil, and a hand free. A
Judge clicking the same control is the Judge, so the gear and the hand are
supplied rather than demanded.

## Where gear is worn

The system itself only equips a **weapon** or a suit of **armour**. This module
lets gear declare its own place, so a cloak, a pair of gloves, a belt pouch or a
backpack can be worn, and every item that is not a weapon or armour gets a
**wear / take off** control on its row.

Run **Annotate Equipment (RAW profiles)** from the *ACKS Extras Macros*
compendium (Compendium Packs sidebar tab) and it fills this in for everything a
character (or the whole world) owns:

- garments land on the body part they name — cloaks on the shoulders, boots on
  the feet, gloves on the hands, belts and sashes at the belt;
- carrying gear lands where it rides, and, for a carrier the imported rulebook
  lists (RR p. 294), with whether drawing from it is **Free** or costs an
  **Action in lieu of movement**; a carrier it does not list stays **Unset**
  until you choose on the item sheet;
- rations, tools, rope, loot and coin declare nothing, because they are carried
  rather than worn — that is what keeps them plain goods.

Gear nobody has annotated gets the control anyway, at the place its name puts it,
and declares that place the first time you wear it. The **Annotate gear** chip
in the Equipment tab's Load header (module sheet), and the wand button in the
Stowed section's header (system sheet), run the same pass for one character's
carrying gear and coin.

The belt and the back take any number of *different* things — a belt, a pouch,
a scabbard, a quiver and a harness hang from one place, and a pack rides beside
a bowcase. Those two places, and the general Worn place, are not capped.

A place counts two things, and clothing is neither. Magic items count by form
(Treasure Tome), and armour and weapons count against what the body carries;
the badge on a place shows the larger count, and hovering it gives both.

**An adventurer's harness secures gear by weight, not by count.** Worn, it
relieves you of the weight its own description states (RR ch. 6). The figure
is the book's and travels with the item: Annotate reads it off the harness's
text into **Secures (stone)** on its Details tab, under **Construction**, and
a harness that says nothing secures nothing until you type it there. The
character sheet's Load bar shows what is relieved as a dashed phantom past the
fill.

**The slot is a guess, and you can correct it.** Open any item, press the
pencil, and find *Worn at* under **Construction** on its **Details** tab:
every place the character sheet's Worn rail knows, in its order, as a strip of
toggles. Three readings matter:

| Reading | Means |
| --- | --- |
| *Auto* lit, some places dashed | the module inferred those places from the item's name and type; nothing is declared yet |
| places lit solid | this is where it sits, whatever it is called. Click a place to add or drop it; the first click turns the guess into your answer |
| nothing lit | it is not worn at all, and this **overrides the name**, so a "Great Helm" you have ruled to be a trophy stays a trophy; *Auto* hands it back to the guess |

A weapon's hand places are lit and locked: holding it is what they mean. The
whole tab keeps this shape: a drop-down wherever an item takes one answer from
a registered list (base type, weapon type, class, size, masterwork, condition,
silver, material, shield variant, helm), a strip of toggles wherever it takes
several (grips, qualities, where it is worn), and *Other tags* only for what no
list names.

![](../releases/v2026.11.14/equipment.png)

*The Details tab armed: under Construction, Auto naming its guess on every
drop-down, the grips dashed from the size and Melee lit from its field, with
Other tags beneath.*

**Clothing is declared once.** Set *Base type* to Clothing under
**Construction** and the rail beside the art shows it. The item then weighs as
clothing whichever sheet, import or macro made the declaration, and the Details
tab's record has no kind of its own to disagree with it. Only an item offers
clothing: core weighs every armour document as armour. *Annotate* settles an
item the rail already calls clothing.

![](../releases/v8.1.0/equipment-record.png)

*An item's Details tab: Construction says what it is and where it is worn, and
the record below it holds only the quantities.*

A place holds a limited number of things, so a wrong guess costs nothing but
that: hovering a place's badge gives its count. Rings have an allowance of
their own (Treasure Tome).

## Silvered weapons

Any weapon can be silvered, not only the one the price list names (RR p. 159).
Open the weapon, go to its **Details** tab, then **Construction**, and set
*Plated* to **Yes** — the silver plating variation from your import is put in
the weapon, the price is scaled by its figure, and the weapon's Silver quality
is ticked. **No** takes the plating off and clears the quality. A weapon that is
already silver cannot be plated, and while the plating is held the Silver chip
under *Qualities* is greyed. With the plating variation not imported, *Yes* is
greyed; a variation of your own can stand in
([writing your own](#writing-your-own)). A weapon is silver by its Silver
quality alone, never by its name.

![](../releases/v3.3.0/equipment-item-sheet.png)

*A silvered weapon's Details tab, under Construction: the Plated control, and
what the plating buys.*

Silver is not a bonus on the weapon's numbers. It changes what the blade
**counts as**: against a monster whose defence carries the *Silver flaw* mark
(RR ch. 6), a silvered weapon is read as dealing extraordinary damage. Set the
mark on the monster's **Defenses** tab, in its Immunities or Resistances,
beside *Mundane* and *Extraordinary*; the stat block lists *Silver flaw* with
that defence.

Masterwork is a separate layer: it edits the weapon's numbers and does not
make it silver (RR p. 159). On a weapon with masterwork, a condition or silver,
a damage, bonus or weight you type is the figure it keeps: changing those later
works from what you typed.

![](../releases/v11.3.0/equipment-typed-layered.png)

*A masterwork Sword with its damage typed on the sheet, then silvered: the
figure typed is the one it keeps.*

![](../releases/v4.9.0/equipment-masterwork-tier.png)

*A sample item's Details tab, under Construction, naming the masterwork tier it
is, with the net effect against its base price.*

![](../releases/v3.3.0/equipment-silver-ammo.png)

*Plain and silver stacks side by side; the silver one declared for firing.*

**Silver arrows are never spent by accident.** With both plain and silver
ammunition in your pack, shots come out of the plain stack until it is empty, and
when a silver round does go the notification says so. Nothing on the sheet
declares "fire the silver ones now" — to shoot silver deliberately, keep it as
the only ammunition to hand, or spend it by hand on the stack.

## Containers

A container is any item that **Holds other items**: tick that under *Options*
on its **Details** tab, or run the Annotate pass
([where gear is worn](#where-gear-is-worn)), which marks the packs, sacks and
quivers a character already carries. Containers you carry rather than wear
list under **Stowed** on the Equipment tab; drop an item onto a container's
bucket to stow it.

- A container shows its own header, load, and controls next to the gear it
  holds — there is no separate window.
- Coins are stowable (they go in a pouch), and they weigh: a purse counts
  toward your load to the coin, wherever it is packed, whether the world's
  roll automation is on or off.
- A container holding coin is a store a payment can draw on, and can be named
  as where you pay from or receive into
  ([where coin is paid from](character-sheet.md#where-coin-is-paid-from-and-where-it-lands)).
- A container's contents fold with the chevron on its header, and a container
  can be locked. Picking a lock does not remove it, so locked and opened are
  tracked separately. Coin behind a lock you cannot open still weighs on you,
  and no payment reaches it.
- **Emptying** a container leaves its contents loose on the actor rather than
  deleting them.

## Ammunition and thrown weapons

Firing a launcher decrements its matching ammo. A bundle of darts decrements
likewise.

A **single** thrown weapon — a hand axe, a lone javelin — is not destroyed. It is
marked *thrown away*, unequipped, and stops weighing on you until recovered.
Press **Pick up** on its row (character sheet → Equipment tab), or run the
**Recover Thrown Weapons** macro (*ACKS Extras Macros* compendium), which also
picks up every weapon dropped by a [weapon set](#weapon-sets) switch.

There is no automatic recovery: recovery is the Judge's call and thrown weapons
come back by being picked up.

**A quiver of arrows is arrows.** A quiver or case sold packed with its
arrows or bolts is the ammunition rather than something to put ammunition in —
the count on the row is what you have, and it goes down as you shoot. It still
rides your belt and is still free to draw from.

If a packed quiver in your world shows a capacity bar reading empty, next to a
name that says how many arrows it holds, run **Annotate carrying gear** (the
wand button in the Stowed section's header, or **Annotate gear** in the module
sheet's Load header) once. It clears the capacity and leaves the count alone,
so a half-empty quiver is not refilled.

The same pass, and the **Annotate Equipment (RAW profiles)** macro, also
settle coin: where a coin's own description states how many make a stone and
the coin carries no rate yet, that count becomes its rate. A rate already
typed on the coin is left alone, and the macro's notice counts coin apart from
the rest.

## Proficiency

With **Always enforce** (the default), a character wielding a weapon with no
Class-Training fighting-style item reads as non-proficient and takes the
non-proficient penalties (RR p. 15). They appear as a row on the system's own
attack card, beside the system's attribute row, so the throw's formula and
every term in it read on one card.

![](../releases/v11.7.0/equipment-attack-card.png)

*The system's attack card for a battle axe the character is not trained in:
the STR Modifier row the system adds and the Non-proficient row this module
adds, summed in the formula above them.*

A character with no training recorded at all (Stats tab, Training block) is
not restricted: every weapon, armour and style reads as trained. Once anything
is recorded, it is enforced, the fighting styles included.

Configure a character's class training (character sheet → Stats tab → Training
block), or give it imported proficiency abilities, and the gate is correct. The
**Proficiency penalties** setting, in **Settings tab → Game Settings → ACKS II —
Extras**, offers **Never enforce** if you would rather not. **Automatic** does
the same, because the module's abilities feature is always loaded.

### What a character is trained in, at a glance

The system character sheet's Inventory tab opens with a **Training** row: the
fighting styles, the weapon classes and the armour ladder, with every slot
always showing. A slot the character is trained in lights up, and one they are
specialized or focused in goes gold. (On the module's character sheet the same
reading is the Stats tab's Training block;
[character sheet](character-sheet.md#stats).) A character with no class applied reads grey throughout — which says
"nothing configured" rather than "not proficient", and those are different
answers.

![The Training row on the Inventory tab](../releases/v4.24.0/equipment-training.png)

It states nothing of its own. It reads the training the class put on the
character, so it is the same answer the enforcement gate above acts on — if a
weapon is being refused, this row is where you see why. The same strip runs
across the bottom of a follower card.

## Variations

A **variation** is one way an item differs from its plain self: masterwork, a
silvering, a notch taken out of the edge, a stranger's crest, a name. Each is a
document, and you put it on an item the way you put a rope in a backpack — drag
it onto the item, and it is listed on the item's **Details** tab under
*Variations* until you take it off.

![Applied variations](../releases/v4.11.0/equipment-variations.png)

Several can be true of one blade at once. Two of the same kind cannot: try to
add a second masterwork and the refusal names the one already there. Each time
anything changes, the item's attack bonus, damage, AC, weight and price are
recomputed from its plain self, so what you see is always the sum of what is on
it now — take everything off and the item is exactly what it was.

**Conceal** hides a variation from the players. They see the item without it and
priced without it, while everything it does still applies. Whether the item is
magical is its own box, **This item is magical**, not a variation's. **Legible**
is the other question: an inscription in a tongue nobody present reads is seen
and not understood.

### Writing your own

You do not need to have imported anything:

1. Open the **Items** sidebar tab. Press **Create Item**.
2. Type `Heirloom` under **Name**. Pick **Variation** under **Type**.
3. Press **Create Item**. Type `quality.heirloom` under **Key**. Pick **Quality** under **Kind**.
4. Type `1` under **Attack bonus**. Type `50` under **Flat surcharge**.

   ![A variation itself](../releases/v4.11.0/equipment-variation-sheet.png)

The **Add** button under *Variations* on an item's Details tab also makes one.

The **key** is the one field worth care. It is namespaced — `masterwork.weaponToHit`,
`material.silver` — and everything before the first dot is the group. An item
carries one variation from each group, so the group is what decides which of
your variations exclude each other. Everything after the dot is yours to name.

> **Masterwork and Plated are these variations**, picked under Construction on
> the same tab: *Masterwork* puts the library's variation for the tier on the
> item in place of any masterwork one it holds, and *Plated* does the same for
> the silver plating. The shield variant is a control of its own, with its own
> figures; put a shield-form variation on an item whose Shield variant field is
> set and it is refused by name, so the same change can never be counted twice.

## Named items and overlays

Optional overlays each have a setting of their own, under **Settings tab →
Game Settings → ACKS II — Extras** (world settings, Judge only):

| Setting | What it turns on |
| --- | --- |
| **Overlay: shield variants (JJ)** | the JJ shield variants, with strap positions |
| **Overlay: combat maneuvers** (on by default) | the special-maneuver helpers |
| **Overlay: item loss from damage (JJ)** | the item-loss macro's rule |
| **Overlay: mounted saves** | the saves a rider owes to stay mounted (RR p. 308) |
| **Overlay: named magic items (JJ)** | named-item rung tracking: a named arm or armour advances on levels gained while wielding it, not on the wielder's absolute level |
| **Overlay: scavenged equipment (RR)** | the scavenged condition tables |
| **Overlay: enclosing helmet** | an enclosing helmet's modifiers on its wearer (RR p. 140) |

Masterwork is not an overlay: it is the *Masterwork* control on the item's
Details tab, which puts a variation in the item; a tier you have not imported is
greyed.

Gear from a class's starting kit is the plain item from your library, and what
the page calls it is a variation inside: the inventory shows that wording in
italics after the item's name, and the item's own sheet lists it on the
**Details** tab with the other variations. An attack roll, a chat card and the
**Rolls** tab name an item with all its variations after it, in brackets. A
variation kept hidden from the players is left out of them.

## The item sheet

Every piece of gear — weapon, armour, item, coin — opens in one sheet whose
shape never changes: a title band, an art row, and a strip of tabs that exist
only when there is something to put on them.

![](../releases/v4.18.0/equipment-item-sheet.png)

*A weapon's sheet: the band as the window header, the rails around the art, two
pinned rolls, and the Rolls tab.*

**The title band** is the window's own header: the name, a quantity badge on a
stack, the value and the weight (in stone — type it in stone, it is stored in
sixths), a scene chip on a chart, and a Damaged / Destroyed tag when the item
has taken harm. Damage cannot be disguised, so that tag shows whatever else the
sheet is hiding.

**On coin the weight reads the other way round.** The badge is **Per stone**:
how many of that coin make a stone, with what the stack weighs beside it. With
the pencil pressed it is a field for a rate of the coin's own; left blank, the
coin weighs as the system weighs coin, and the greyed figure in the field is
that rate. A coin's value is its count at the worth of one, so it has no price
to type and no value mode.

**The art row.** Left of the art, a rail of small cells: what the item is (a
weapon shows its damage-type glyph), where it is worn, and up to two **pinned
rolls** — click a roll's lozenge on the Rolls tab to pin it, and the art carries
it as a button. Right of the art, the state cells: **EQP** wears or wields it
(on a stack it splits one out and equips that; click again to restack), **PIN**
favourites it on the character sheet, **CAP** shows how full a container is,
**LOCK** appears on a locked one. Beside the description, the editor rail:
the **pencil**, which unlocks the whole sheet (until you press it every field is
a reading, pointing at one says so, and only the use controls answer; press it
again when done), then
art, ownership (on a world item), and for the Judge the item's source and
identification.

![](../releases/v11.3.0/equipment-locked-hint.png)

*A sheet as it opens: the pencil unpressed, every field a reading that says so
when pointed at, and the use cells on the rails still live.*

![](../releases/v11.3.0/lib-editor-band.png)

*The same sheet with the pencil pressed: the description editor open beside
the art, its toolbar wrapped onto a second row above the text.*

**The tabs**, always in this order and only when earned:

- **Rolls** — a weapon's attack modes, the special manoeuvres when that overlay
  is on (a monster's weapon lists them as a character's does), a spell book's recorded formulae, a locked container's Pick / Break
  rows. Roll buttons appear only where a real throw exists — the lock rows need
  the character's own Lockpicking or Dungeon Bashing. A pick asks **Hastily** or
  **Methodically** where the ability states both, adds the lock's modifier, and a
  bad failure jams the lock until a Judge clears **Jammed** on the Durability tab's
  The Lock row. A manoeuvre's row shows
  the penalty the throw will carry, its tooltip naming the parts and the pages
  they were read from; the figures come from your own books on import, and a
  manoeuvre whose penalty is not imported shows no figure and rolls
  without one.
- **Chart** — drop a Scene on any item and it becomes a chart of that scene;
  *Update From Exploration* captures the explored fog of war and records how
  much of the scene is charted.
- **Durability** — condition, armour class now-of-full, material; and on a
  container, **the lock**: locked, quality, the pick modifier, the keys that
  open it (drop key items on the row), fragile contents, and the Bash button.
- **Effects** — the item's own Active Effects (hidden from players until a magic
  item is identified), what the bearer grants it (class, proficiencies,
  attributes — read only), and for a named item **The Name**: the pip track,
  the true name (Judge only), guessing and renaming. On an effect the item
  transfers to its bearer, the hand-holding toggle makes it apply while carried,
  worn or not (Items sidebar tab → the item → Effects tab); without it the
  effect applies only while a wearable item is worn.
![](../releases/v4.18.0/equipment-item-sheet-contents.png)

*A backpack's Contents: the capacity bar, the stored gear, and the drop zone
that names what it accepts.*

- **Contents** — a container's load bar, what is inside, and the drop zone that
  names what it accepts and quotes its refusal. A spell book keeps its page
  count and formula list here, the pages used against a capacity read from
  your own book where one is imported (RR p. 145); with none, no bar shows.
- **Appearance** (Judge only) — whether the item is magical, what the players
  know (found / aura seen / identified) and its aura school; and the
  **disguise**: drop any item on the panel, or type what players should see
  (*Apparent name*, *Apparent value (gp)*, *Apparent damage* on a weapon,
  *Apparent AC* on armour, and the *Apparent picture*), and players see that in
  place of the true figures while the real effects keep working. A blank field
  shows the true figure, and the grey text is that figure. *Preview As Player*
  shows what they see. A typed disguise has no description, so players read
  none. The **mask button** in the sheet's title bar (Judge only)
  opens this tab, ticking *Can be disguised* first where it is off, and shows lit
  while the item is disguised. An item that is neither magical nor disguisable
  has no Appearance tab until you press the mask button or tick *Can be
  disguised* on its **Details** tab.
  **Remove Disguise** (the pencil pressed) puts the true figures back.
- **Details** — the price ledger (listed price, plating, masterwork, variations,
  condition, final) with the value mode (Priced / Unknown / N/A), the applied
  variations, the feature switches (*Holds other items*, capacity, *Will
  Accept* kinds and the refusal message; an imported container's capacity is the
  one its price row in the book states, and a container whose row states none
  shows no capacity until you type one), the construction controls (their shape is *Worn at*,
  above), and the core record fields.

**Hidden text is core's Secret block.** A disguise writes the false text and the
true text into the item's one description, the true text inside a Secret block
(Items sidebar tab → the item → its description, edited with the pencil), and
the Appearance tab's mask box shows what players read. Press core's **Reveal**
button on the block to show it to players, and write a Secret block of your own
in any description to keep a note from them. Only the Judge reads Secret blocks
on an item, character or monster sheet. The false name, value, damage, AC and
picture are the disguise's own: core has no Secret for those. Reading it on a
character sheet is under [Notes](character-sheet.md#class-magic-followers-notes-effects).

A disguised or unidentified item shows a player no **Effect rows** (Details tab)
and, on a character sheet's Equipment tab or a monster sheet's Inventory, no
Raise or Use row; the Judge sees them all.

### What an item provides

Food and water carried by a character count toward the camp only at a size. Open
the item: Items sidebar tab (or Actors sidebar tab → an actor → its Inventory
tab → the item's row) → its sheet → **Details** tab → **Provision**, after
arming the sheet with the pencil.

- **Provides** — *As it reads* follows the book import, then the item's name
  (by name only for an item of the item type: a weapon or armour named like a
  ration counts as nothing until a declaration says otherwise); *Food*,
  *Water*, *Game* or *Nothing* says it by hand, on any item. *Nothing* takes
  the item out of every count. A *Game* item counts toward food days once its
  *Days per unit* is set.
- **Days per unit** — how many days one unit lasts. Blank follows the import:
  the size an imported ration or waterskin reads from your book shows greyed in
  the field, and hovering the field says where it came from. A size you type
  wins; clear the field to go back. An item with no size anywhere shows the
  field blank with the page reference in its tooltip, and the camp leaves it out
  of the count until you give it one.
- **Left** — for a water item, the days of water left across the whole stack.
  Blank is a full stack, and the full figure shows greyed in the field.

The line under the fields, **Reads as**, states the kind, the size and where it
came from. Clearing all three controls removes the declaration.

An item of the item type, or armour, offers a **Weather** fieldset on the same
tab: **Keeps out the cold** reads *As it reads* (a whole word of the item's
name, with its page in the tooltip), *Yes* or *No*, and a *Reads as* line says
which. End day and the night's rest read the same answer; a weapon is never
read as clothing.

A once-only item can be set to spend its count with each use. On the Details tab,
under **Effect rows**, press a row's pen to open the row's editor; in its **Reach**
group, where **How it is used** reads **Used up**, tick **Each use spends one**.
Ticked, each use takes one off the item's Quantity once its effect is written, and
at none the item stays in the inventory reading Used up, with its Use press off.
Unticked, a use leaves the Quantity as it is, and a use that is refused or fails
spends nothing. The Quantity stays editable: Actors sidebar tab → an actor →
Inventory (or Equipment) tab → the item's row → its sheet → Quantity.

An item with nothing to roll, no effects, no durability and no contents — coin,
gems, a trinket — drops the tabs and the state rail entirely; a quiet **Details**
button unfolds that one panel when you need it.

![](../releases/v10.0.0/equipment-coin.png)

*Coin in simple mode: the band with its count, the stack's value and Per stone
— the rate, then what the stack weighs — the art, and the record of what one is
worth, how many there are and how many make a stone.*

## Macros

The *ACKS Extras Macros* compendium (Compendium Packs sidebar tab) carries
seven equipment macros. Each acts on the selected token's actor, or on your own
character when nothing is selected.

- **Loadout Inspector** shows the actor's loadout as the module reads it:
  hands in use, the fighting style in force, armour and shield, and any
  violation.
- **Containers** declares every carrying device the actor owns as a container
  (its capacity is the one the importer read from your book, if any), then
  opens the sheet's equipment tab, where containers are worked.
- **Item Loss from Damage** resolves the optional rule for equipment lost to
  an area attack (JJ p. 398): it asks for the hit points after the attack, the
  damage type and the direction, shows which items are destroyed or damaged,
  and on Apply marks them on their own sheets (the item sheet's Durability
  tab). It runs on the figures your own Judges Journal imported and opens no
  window when they are missing. The **Overlay: item loss from damage
  (JJ)** setting must be on in Game Settings.
- **Recover Thrown Weapons** picks up the actor's weapons that were thrown or
  dropped, so they are carried and weigh again.
- **Configure Proficiencies** sets the actor's fighting styles, weapon
  proficiency grants and armour cap from a form of the grant vocabulary.
- **Annotate Equipment (RAW profiles)** stamps the feature's profiles onto the
  actor's gear, or onto every item in the world when nothing is selected
  (above).
- **Uninstall — Strip Equipment Data** removes the equipment feature's own
  data from the world (GM only), for a world that is leaving the module. Flags
  another feature also reads, such as a container's record or an item's place
  in a container, stay.

## Common problems

**A shield gives no bonus.** A shield strapped on the back (a JJ shield
variant) is counted as situational rather than ordinary AC. A shield also counts
only for a character trained in the Weapon & Shield style
([above](#wear-and-hands)).

**"You have no free hand."** Something is already held. Sheathe or stow it — the
**Loadout Inspector** macro shows what is occupying what.

**A torch is an item, not a weapon.** A torch is carried as a stack and becomes
a weapon only when one is readied for use.
