# Equipment, containers and fighting styles

Equip limits and a hand budget, fighting styles read from what is equipped, and
containers that carry their own encumbrance.

On the system's own character sheet, core's rows are moved into place rather than
rebuilt, so core's controls keep working; the module's character sheet shows the
same on its Equipment tab ([the character sheet](character-sheet.md#equipment)).

## Wear and hands

An equipped item lands in a **wear bucket** — head to foot, then off-body. One
taxonomy drives the buckets and the loadout summary, so they cannot disagree.
Hands are counted: a two-handed weapon needs both, and a lit torch occupies one,
so none can be lit with no hand free.

A weapon held in both hands is listed under **Main hand · Off hand**, the two
places it spans. A versatile weapon drawn alone takes the two-handed grip by
itself only when the character is trained in the two-handed style; otherwise it
stays in one hand until the grip is set by hand.

A two-handed grip deals the die the weapon's type prints for that grip, with the
weapon's own modifier carried over. The weapon's melee row (the item sheet's
Rolls tab, the character sheet's Rolls and Equipment tabs and the Follower Card)
shows and rolls the die of the grip in use, and the die's tooltip says which grip
it is and where it came from. A weapon whose die you changed to one its type does
not print deals its own damage in either grip.

**A shield counts only in trained hands.** The sheet counts a shield's own
armour class (RR ch. 3) for a character trained in the Weapon & Shield style,
and Fighting Style Specialization in it adds its imported bonus on top. Without
the style the shield is marked with an advisory and its AC is not counted.

### Change the equip limit

**"Not enough hands"** means the gear drawn asks for more hands than the
character has. By default the sheet makes room by putting something away,
shields first and then weapons, newest first, and the notification names what it
took. *Block the equip* refuses the draw instead, and *Advisory only (never
block)* leaves the gear as it is and only says so.

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Pick **Block the equip** under **Equip-limit enforcement**.
3. Press **Save Changes**.

## Weapon sets

A character keeps two sets of what the hands hold, **Melee** and **Ranged**, and
switches between them in one click, on the module's character sheet. A weapon
that needs both hands leaves Off reading *Both hands*, and one held either way
also has a **Grip** list. **Drop and draw** lets the weapons fall instead of
putting them away: a dropped weapon stays on the sheet, tagged *On the ground*,
out of the Load and the hands, until its **Pick up**. A shield is never dropped;
it is slung either way.

With a character of your own who has a sword and a sling:

1. Open the **Gear → Equipment** tab. Press **Edit**. Press **Draw (equip)** on **Sword**. Press **Remember what's in hand** on **Melee**.
2. Press **Sheathe (unequip)** on **Sword**. Press **Draw (equip)** on **Sling**. Press **Remember what's in hand** on **Ranged**.
3. Press **Sheathe and draw** on **Melee**. You see **In hand**.

Each switch button's tooltip lists every step, what it costs and the page it was
read from. The costs are the Revised Rulebook's, read with the rules tables
([Rules tables](importer.md#rules-tables)); until then no total shows, and the
same goes for a step the page gives no cost, such as putting a weapon away with
nothing drawn in its place. Picking up a dropped weapon is a step of its own,
and drawing from a container costs what that container's access costs.
**Fighting Style Specialization** switches the steps it covers for free, and the
tooltip names the ability; in a world that had the ability before the waiver,
**Update Abilities** at the top of the Items sidebar brings it.

The same switch is in the menu of the grip cell beside the sheet's portrait. On
the system's own character sheet the sets show under **Worn & Wielded** once one
is saved, the set not in hand with the same two buttons.

In a combat that has started, a switch posts a chat card with its steps and
total; otherwise a notice says which set is now in hand. A set that would leave
the hands over-full is refused, naming what is in the way. A character under a
condition that stops movement cannot switch where a step costs an action; for
the Judge the switch goes ahead with a warning.

## Lighting a lamp from your own sheet

A lamp carries its own light controls on its row, with no party needed: a
character marching with nobody keeps their own lights, and their token lights
the room for it. It costs a free hand, the lamp, and a flask of oil, one of which
is burnt on striking. A party's lights burn down as the dungeon turns pass and
warn when one is about to go out; a light struck alone stays lit until put out.
A player's click is declared to the Judge's client, which checks the character
is theirs, and the table sees what was declared; a Judge's click supplies the
gear and the hand. With a lantern and a flask of oil on a character of your own:

1. Open the **Gear → Equipment** tab. Press **Light this source (uses a free hand)** on **Lantern**.

   ![](../releases/v3.3.0/equipment-light-controls.png)

   *The Equipment tab with a lantern lit: the light's own controls are on its
   row, and it holds a hand.*

2. Press **Open / close the lantern shutter** on **Lantern**. Press **Douse / re-light** on **Lantern**.

## Where gear is worn

The system itself only equips a **weapon** or a suit of **armour**. This module
lets gear declare its own place, so a cloak, a pair of gloves, a belt pouch or a
backpack can be worn, and every other item gets a wear / take off control on its
row. Garments land on the body part they name, and carrying gear where it rides;
for a carrier the imported rulebook lists (RR p. 294), drawing from it is
**Free** or an **Action in lieu of movement**, and one it does not list stays
**Unset** until chosen on the item sheet. Rations, tools, rope, loot and coin
declare nothing, because they are carried rather than worn. Gear nobody has
annotated gets the control anyway, at the place its name puts it, and declares
that place the first time it is worn.

The belt and the back take any number of *different* things, and they and the
general Worn place are not capped. Magic items count by form (Treasure Tome),
and armour and weapons count against what the body carries; a place's badge
shows the larger count, and its tooltip gives both. Rings have an allowance of
their own.

**An adventurer's harness secures gear by weight, not by count.** Worn, it
relieves you of the weight its own description states (RR ch. 6). Annotating
reads it off the harness's text into **Secures (stone)**
under **Make → Places**; a harness that says nothing secures nothing until it is
typed there.

The *ACKS Extras Macros* compendium's **Annotate Equipment (RAW profiles)** macro
does this for a character or the whole world. For one character's carrying gear
and coin, on their sheet:

1. Open the **Gear → Equipment** tab. Press **Edit**. Press **Annotate gear**.

### Declare where an item is worn

*Worn at* is a strip of every place the sheet's Worn rail knows. A weapon's hand
places are lit and locked.

| Reading | Means |
| --- | --- |
| *Auto* lit, some places dashed | the module inferred those places from the item's name and type; nothing is declared yet |
| places lit solid | this is where it sits, whatever it is called; the first press turns the guess into your answer |
| nothing lit | it is not worn at all, and this **overrides the name**, so a "Great Helm" you have ruled to be a trophy stays a trophy; *Auto* hands it back to the guess |

On an item's sheet:

1. Press **Edit this item**. Open the **Make → Places** tab.
2. Press **Belt**.

   ![](../releases/v2026.11.14/equipment.png)

   *The Places tab: the slot declared and the rest left on Auto.*

The pages under **Make** keep this shape: a drop-down wherever an item takes one answer
from a registered list, a strip of toggles wherever it takes several, and *Other
tags* only for what no list names.

### Declare clothing

Clothing is declared once: the item then weighs as clothing whichever sheet,
import or macro made the declaration. Only an item offers it, since core weighs
every armour document as armour. On an item's sheet:

1. Press **Edit this item**. Open the **Make → Kind** tab.
2. Pick **Clothing** under **Base type**.

   ![](../releases/v8.1.0/equipment-record.png)

   *A piece of clothing's Kind tab, which says what it is.*

## Silvered weapons

Any weapon can be silvered, not only the one the price list names (RR p. 159).
*Plated* **Yes**, on the weapon's **Make → Quality** tab, puts your
import's silver plating variation in the weapon, scales the price by its figure
and ticks the Silver quality; **No** takes both off. A weapon that is already
silver cannot be plated, and while the plating is held the Silver chip under
*Qualities* is greyed. With the plating variation not imported, *Yes* is greyed;
a variation of your own can stand in ([writing your own](#writing-your-own)). A
weapon is silver by its Silver quality alone, never by its name.

1. Press **Edit this item**. Open the **Make → Quality** tab. You see **Plated**.

   ![](../releases/v3.3.0/equipment-item-sheet.png)

   *A weapon's Quality tab: the Plated control.*

Silver is not a bonus on the weapon's numbers. It changes what the blade
**counts as**: against a monster whose defence carries the *Silver flaw* mark
(RR ch. 6), a silvered weapon is read as dealing extraordinary damage, and the
stat block lists *Silver flaw* with that defence.

Masterwork is a separate layer: it edits the weapon's numbers and does not
make it silver (RR p. 159). On a weapon with masterwork, a condition or silver,
a damage, bonus or weight you type is the figure it keeps: changing those later
works from what you typed.

**Silver arrows are never spent by accident.** With both plain and silver
ammunition in your pack, shots come out of the plain stack until it is empty, and
a notification says when a silver round goes. Nothing on the sheet declares
"fire the silver ones now": keep silver as the only ammunition to hand, or spend
it by hand on the stack.

### Give a monster the silver flaw

The mark sits under Immunities and under Resistances. On a monster's card:

1. Press **Full sheet**. Open the **Combat → Immune** tab. Tick **Silver flaw**.

## Containers

A container is any item that **Holds other items**; the Annotate pass
([where gear is worn](#where-gear-is-worn)) marks the packs, sacks and quivers a
character already carries. Containers carried rather than worn list under
**Stowed**. A container shows its own header, load and controls next to what it
holds, with no separate window. Coins stow and weigh wherever packed, with roll
automation on or off, and a container holding coin is a store a payment can draw
on ([where coin is paid from](character-sheet.md#where-coin-is-paid-from-and-where-it-lands)).
A locked container's coin still weighs and no payment reaches it, and picking a
lock does not remove it. Emptying a container leaves its contents loose on the
actor.

On an item's sheet:

1. Press **Edit this item**. Open the **Make → Options** tab. Tick **Holds other items**.
2. Open the **Use → Contents** tab.

   ![](../releases/v4.18.0/equipment-item-sheet-contents.png)

   *The Contents tab a container gained.*

### Stow, lock and empty

With a character of your own who carries a **Backpack**:

1. Open the **Gear → Equipment** tab. Press **Edit**. Press **Annotate gear**.
2. Open the **Items** sidebar tab. Drag **Coil of rope** from the sidebar onto the window. Drag **Coil of rope** onto **Backpack**.
3. Press **Hide contents** on **Backpack**. Press **Show contents** on **Backpack**.
4. Press **Lock** on **Backpack**. Press **Unlock** on **Backpack**.
5. Press **Empty the container (contents stay on the character)** on **Backpack**.

## Ammunition and thrown weapons

Firing a launcher decrements its matching ammo. A bundle of darts decrements
likewise.

A **single** thrown weapon — a hand axe, a lone javelin — is not destroyed. It is
marked *thrown away*, unequipped, and stops weighing on you until recovered, by
**Pick up** on its row or the **Recover Thrown Weapons** macro, which also picks
up every weapon dropped by a [weapon set](#weapon-sets) switch. There is no
automatic recovery: it is the Judge's call.

**A quiver of arrows is arrows.** A quiver or case sold packed with its arrows or
bolts is the ammunition: the count on the row is what you have, and it goes down
as you shoot. It still rides your belt and is still free to draw from. A packed
quiver showing an empty capacity bar beside a name that states its arrows is
cleared by **Annotate gear**, which leaves the count alone.

Annotating, by the chip or the macro, also settles coin: where a coin's own
description states how many make a stone and it carries no rate yet, that count
becomes its rate. A typed rate is left alone.

## Proficiency

With **Always enforce** (the default), a character wielding a weapon with no
Class-Training fighting-style item reads as non-proficient and takes the
non-proficient penalties (RR p. 15). They appear as a row on the system's own
attack card, beside the system's attribute row, so the throw's formula and
every term in it read on one card.

A character with no training recorded at all is not restricted: every weapon,
armour and style reads as trained. Once anything is recorded, it is enforced,
the fighting styles included. Training comes from the class, from imported
proficiency abilities, or by hand
([edit the training](character-sheet.md#edit-the-training)). **Automatic** acts
as **Never enforce**, since the module's abilities feature is always loaded.
A change takes hold once the world is reloaded: **Yes** at the question it
brings reloads it at once, and **No** leaves it for the next load.

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Press **Turn automations on or off**.
3. Pick **Never enforce (equip limits, styles, and bridged bonuses still apply)** under **Proficiency penalties**. You see **Reload Application?**. Press **No**.

### The penalty on the attack card

With Marcus trained in nothing but Weapon & Shield, and his Two-Handed Sword swung from its
row on the Rolls tab with the system's skip-dialog key held:

1. The chat shows **Non-proficient**.

   ![](../releases/v11.7.0/equipment-attack-card.png)

   *The system's STR Modifier row and this module's Non-proficient row.*

### What a character is trained in, at a glance

The system character sheet's Inventory tab opens with a **Training** row: the
fighting styles, the weapon classes and the armour ladder, with every slot
always showing. A slot the character is trained in lights up, and one they are
specialized or focused in goes gold. (On the module's character sheet the same
reading is the **Rolls → Training** tab;
[character sheet](character-sheet.md#stats).) A character with no class applied
reads grey throughout — which says "nothing configured" rather than "not
proficient", and those are different answers.

It states nothing of its own. It reads the training the class put on the
character, so it is the same answer the enforcement gate above acts on — if a
weapon is being refused, this row is where you see why. The same strip runs
across the bottom of a follower card.

## Variations

A **variation** is one way an item differs from its plain self: masterwork, a
silvering, a notch taken out of the edge, a stranger's crest, a name. Each is a
document, listed on the item's **Details → Price** tab under *Variations* until
taken off.

Several can be true of one blade at once. Two of the same kind cannot: a second
masterwork is refused, naming the one already there. Each change recomputes the
item's attack bonus, damage, AC, weight and price from its plain self, so what
you see is always the sum of what is on it now.

A concealed variation is hidden from the players, who see the item without it
and priced without it, while everything it does still applies. Whether the item
is magical is its own box, **This item is magical**, not a variation's.
**Legible** is the other question: an inscription in a tongue nobody present
reads is seen and not understood.

### Writing your own

You do not need to have imported anything:

1. Open the **Items** sidebar tab. Press **Create Item**.
2. Type `Heirloom` under **Name**. Pick **Variation** under **Type**.
3. Press **Create Item**. Type `quality.heirloom` under **Key**. Pick **Quality** under **Kind**.
4. Open the **What it changes** tab. Type `1` under **Attack bonus**. Type `50` under **Flat surcharge**.

   ![A variation itself](../releases/v4.11.0/equipment-variation-sheet.png)

The **Add** button under *Variations* on an item's Price tab also makes one.

### Put a variation on an item

With the *Heirloom* above and an item's sheet open:

1. Press **Edit this item**. Open the **Details → Price** tab.
2. Open the **Items** sidebar tab. Drag **Heirloom** from the sidebar onto the window. You see **Heirloom**.

   ![](../releases/v4.11.0/equipment-variations.png)

   *An item's Price tab with a variation on it.*

The cross on a variation's tag takes it off again.

The **key** is the one field worth care. It is namespaced — `masterwork.weaponToHit`,
`material.silver` — and everything before the first dot is the group. An item
carries one variation from each group, so the group is what decides which of
your variations exclude each other. Everything after the dot is yours to name.

> **Masterwork and Plated are these variations**, picked under Construction on
> the same tab: *Masterwork* puts the library's variation for the tier on the
> item in place of any masterwork one it holds, and *Plated* does the same for
> the silver plating. The shield variant is a control of its own, with its own
> figures: a shield-form variation is refused by name on an item whose Shield
> variant field is set, so the same change can never be counted twice.

## Named items and overlays

Each optional overlay has a switch of its own, the Judge's:

| Switch | What it turns on |
| --- | --- |
| **Overlay: shield variants (JJ)** | the JJ shield variants, with strap positions |
| **Overlay: combat maneuvers** (on by default) | the special-maneuver helpers |
| **Overlay: item loss from damage (JJ)** | the item-loss macro's rule |
| **Overlay: mounted saves** (on by default) | the saves a rider owes to stay mounted, who on a mount may still attack, and getting on and off in a fight (RR p. 308) |
| **Overlay: named magic items (JJ)** | named-item rung tracking: a named arm or armour advances on levels gained while wielding it, not on the wielder's absolute level |
| **Overlay: scavenged equipment (RR)** | the scavenged condition tables |
| **Overlay: enclosing helmet** | an enclosing helmet's modifiers on its wearer (RR p. 140) |

1. Open the **Settings** sidebar tab. Press **Game Settings**.
2. Open the **ACKS II — Extras** tab. Press **Turn automations on or off**. You see **Overlay: shield variants (JJ)**.

Masterwork is not an overlay: it is the *Masterwork* control on the item's
**Make → Quality** tab, which puts a variation in the item; a tier you have not imported is
greyed.

Gear from a class's starting kit is the plain item from your library, and what
the page calls it is a variation inside: the inventory shows that wording in
italics after the item's name, and the item's own sheet lists it on the
**Price** tab with the other variations. An attack roll, a chat card and the
**Rolls** tab name an item with all its variations after it, in brackets. A
variation kept hidden from the players is left out of them.

## The item sheet

Every piece of gear — weapon, armour, item, coin — opens in one sheet whose
shape never changes: a title band, an art row, and a strip of tabs that exist
only when there is something to put on them.

**The title band** is the window's own header and holds the name. What the item
is worth, its weight in stone (the field counts sixths of one) and a Damaged /
Destroyed tag when it has taken harm stand at the head of **Details** with its
description and tags, or on the sheet itself where it has no tabs. While it is
harmed a tab also wears a triangle: **Durability**, or **Details** where there is
none. The count of a stack is typed in **Record**.
Damage cannot be disguised, so that tag shows whatever else the sheet is hiding.

**On coin the weight reads the other way round.** The badge is **Per stone**:
how many of that coin make a stone, with what the stack weighs beside it. It
takes a rate of the coin's own; left blank, the coin weighs as the system weighs
coin. A coin's value is its count at the worth of one, so it has no price to
type and no value mode.

**The art row.** Left of the art are what the item is, where it is worn, and up
to two **pinned rolls**, pinned by a roll's lozenge on the Rolls tab. Right of it
are the state cells: **EQP** wears or wields it (on a stack it splits one out,
and again restacks), **PIN** favourites it on the character sheet, **CAP** shows
how full a container is, **LOCK** appears on a locked one. A sheet opens with
every field a reading, and only the use controls answer until the pencil is
pressed.

On a weapon's sheet:

1. You see **Rolls**.

   ![](../releases/v4.18.0/equipment-item-sheet.png)

   *A weapon's sheet as it opens: the band as the window header, the rails around
   the art, and the Rolls tab.*

2. Press **Edit this item**. You see **Make**.

   ![](../releases/v11.3.0/lib-editor-band.png)

   *The same sheet with the pencil pressed: every field can be typed in.*

**The tabs**, always in this order and only when earned, stand in groups down the
side (**Use**, **Effects**, **Details**, **Make**, **Judge**):

- **Rolls** — a weapon's attack modes, the special manoeuvres when that overlay
  is on (a monster's weapon lists them as a character's does), a spell book's
  recorded formulae, a locked container's Pick / Break rows. Roll buttons appear
  only where a real throw exists: the lock rows need the character's own
  Lockpicking or Dungeon Bashing. A pick asks **Hastily** or **Methodically**
  where the ability states both, adds the lock's modifier, and a bad failure jams
  the lock until a Judge clears **Jammed** on the Durability tab. A manoeuvre's
  row shows the penalty the throw will carry, its tooltip naming the parts and
  pages; a penalty not imported shows no figure and rolls without one.
- **Chart** — a Scene dropped on any item makes it a chart of that scene.
  *Update From Exploration* captures the explored fog of war and records how
  much of the scene is charted.
- **Durability** — condition, armour class now-of-full, material; and on a
  container, **the lock**: locked, quality, the pick modifier, the keys that
  open it (key items dropped on the row), fragile contents, and Bash.
- **Effects** — the item's own Active Effects (hidden from players until a magic
  item is identified), what the bearer grants it, and for a named item **The
  Name**: the pip track, the true name (Judge only), guessing and renaming. An
  effect the item transfers to its bearer applies while it is carried when its
  hand-holding toggle is on, and otherwise only while a wearable item is worn.

- **Contents** — a container's load bar, what is inside, and the drop zone that
  names what it accepts and quotes its refusal. A spell book keeps its formulas
  here as an inventory, the pages used against a capacity read from
  your own book where one is imported (RR p. 145). In edit mode a spell or a scroll
  dropped there is written in, and one press writes in its bearer's studied spells.
- **Appearance** (under **Judge**, for the Judge only) — whether the item is magical, what the players
  know (found / aura seen / identified), its aura school, and the **disguise**.
  Players see a disguise in place of the true figures while the real effects
  keep working; a blank field shows the true figure, and the grey text is that
  figure. An item neither magical nor disguisable has no Appearance tab. The
  mask button at the head of **Details** opens it, and shows lit while the item is
  disguised.
- **Details** — what it weighs, its worth and the core record fields. Its
  **Price** page has the price ledger (listed price, plating, masterwork,
  variations, condition, final) with the value mode (Priced / Unknown / N/A)
  and the applied variations.
- **Make** — what the thing is: **Kind**, a weapon's **Handling**, **Quality** and
  **Places** (their shape is *Worn at*, above), and **Options**, the feature
  switches: *Holds other items*, capacity, *Will Accept* kinds and the refusal
  message. An imported container's capacity is the one its price row in the book
  states, and a container whose row states none shows none until you type one.

**Hidden text is core's Secret block.** A disguise writes the false text and the
true text into the item's one description, the true text inside a Secret block,
and the Appearance tab's mask box shows what players read. Core's **Reveal**
button on the block shows it to players, and a Secret block of your own in any
description keeps a note from them. Only the Judge reads Secret blocks on an
item, character or monster sheet. The false name, value, damage, AC and picture
are the disguise's own: core has no Secret for those. Reading it on a character
sheet is under [Notes](character-sheet.md#class-magic-followers-notes-effects).

A disguised or unidentified item shows a player no **Effect rows** (Powers tab)
and, on a character sheet's Equipment tab or a monster sheet's Inventory, no
Raise or Use row; the Judge sees them all.

### Chart a scene

On an item's sheet:

1. Press **Edit this item**. Open the **Scenes** sidebar tab. Drag **Reed fields** from the sidebar onto the window.
2. Open the **Use → Chart** tab. You see **Update From Exploration**.

### Disguise an item

A typed disguise has no description, so players read none. On an item's sheet:

1. Press **Edit this item**. Open the **Make → Options** tab. Tick **Can be disguised**.
2. Open the **Judge** tab. Type `Brass ring` under **Apparent name**.
3. Press **Preview As Player**. Open the **Details** tab. Press **Judge view**.
4. Open the **Judge** tab. Press **Remove Disguise**.

### What an item provides

Food and water carried by a character count toward the camp only at a size.

- **Provides** — *As it reads* follows the book import, then the item's name
  (by name only for an item of the item type: a weapon or armour named like a
  ration counts as nothing until a declaration says otherwise). *Food*,
  *Water*, *Game* or *Nothing* says it by hand, on any item; *Nothing* takes the
  item out of every count, and *Game* counts toward food days once its *Days per
  unit* is set.
- **Days per unit** — blank follows the import, whose size shows greyed in the
  field. A size you type wins. An item with no size anywhere shows the field
  blank with the page reference in its tooltip, and the camp leaves it out.
- **Left** — for a water item, the days of water left across the whole stack;
  blank is a full stack.

An item of the item type, or armour, also offers **Keeps out the cold**: *As it
reads* (a whole word of the item's name), *Yes* or *No*. End day and the night's
rest read the same answer; a weapon is never read as clothing. Clearing the
three Provision controls removes the declaration. On an item's sheet:

1. Press **Edit this item**. Open the **Details → Supply** tab.
2. Pick **Food** under **Provides**. Type `3` under **Days per unit**.
3. Pick **Yes** under **Keeps out the cold**.

A once-only item can spend its count with each use: **Each use spends one**, in
the **Reach** page of an effect row's editor where **How it is used** reads
**Used up** (**Effects → Powers** tab, **Effect rows**, the row's pen). Ticked, each use takes
one off the item's Quantity once its effect is written, and at none the item
stays in the inventory reading Used up, with its Use press off. A refused or
failed use spends nothing, and the Quantity stays editable.

A burst, a flask's splash, an engine's shot and a power used once show their area
on the scene while their card is open, as a Region that holds the bodies the card
asks, red for harm and black for a power used once. It goes a few seconds after the last of them has its result. The Judge
alone sees the area of a hidden thrower, of a private roll, or where no player's
character is involved; an effect row's **Players see the ring** decides for its own.
**Take the area off the map** on the Judge's card deletes it sooner and leaves the
rows as they are. **Areas drawn while their card is open** (Settings tab → Game
Settings → ACKS II — Extras → Automations) turns the drawing off.

An item with nothing to roll, no effects, no durability and no contents — coin,
gems, a trinket — drops the tabs and the state rail entirely; a quiet **Details**
button opens its pages.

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
  (JJ)** switch must be on in the Automations window.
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

**"You have no free hand."** Something is already held, and the
**Loadout Inspector** macro shows what is occupying what.

**A torch is an item, not a weapon.** A torch is carried as a stack and becomes
a weapon only when one is readied for use.
