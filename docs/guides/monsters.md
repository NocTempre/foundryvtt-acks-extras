# The Monstrous Manual stat block

The system's own `monster` actor, given the full stat block: classification,
ecology, defences, attack routines, spoils, and the henchman fields that let a
monster be hired.

## What opens first

A monster opens on its **card** (the Follower Card), the half-page you fight
from: attacks and damage, powers, and spells by level, in a window a little over
half the height of the full block. An **animal** opens on the full block. With a
monster of your own open:

1. You see **Full sheet**.

   ![](../releases/v3.0.0/monster-card.png)

   *What a monster opens on: attacks, powers and spells on one page.*

2. Press **Full sheet**.

   ![](../releases/v2026.11.14/monsters.png)

   *The full sheet on the shared frame: the band, the rails, and the tabs.*

3. Open the **Lore → Encounters** tab.

   ![](../releases/v11.13.0/monsters-count-units.png)

   *The Encounters tab: what is met in each place, each with its noun, count and
   unit.*

The portrait beside the name leads to the full block too. To have one monster
open on the full block every time, its sheet is set under **Configure Sheet**.

A power or spell whose entry carries prose has a **speech bubble** beside it,
which sends the whole entry to chat. Rolling is separate and sits on its own
d20, and a power with no prose gets no button.

Under the vitals, **Number appearing** lists the dungeon and wilderness formulas,
each with a die that rolls it to chat, the same roll the full sheet's Statblock
makes. A line that counts groups has no die: the Statblock shows the count with
its unit, and the roll waits for the Judge.

### Read a power aloud

On the card of a monster with a power, in place of Reed walk:

1. Press **Read aloud — post to chat** on **Reed walk**. The chat shows **Reed walk**.

   ![](../releases/v3.3.0/monster-card-chat.png)

   *A named power posted to chat for the table to read.*

## The sheet

The full sheet uses the character sheet's frame. The **band** in the window
header holds the body form's glyph, the Hit Dice rating and the name. The
**Service** tab counts a calamity's loyalty throw while one is owed. The **rails** beside the portrait hold the
five saves and the reaction roll, then hit points, armour class, speed,
attack throw, lightless range and the creature's tokens; its spell slots, limited powers and supplies
stand beside them on the [resource board](character-sheet.md#the-resource-board). The
reaction roll is made on the [Influence](influence.md) page for whoever speaks:
a selected character, else your own, else the most charismatic of the party on
the scene (RR 286). A right click opens the page first. The
chevron on the tab strip folds the sheet to the band, the rails and the pinned
rows. An animal's combat block uses the monster's own field paths. Its extended
block is where its body form, carrying load and training live.

- **Statblock** is the dashboard: saves and reactions; attacks, hit points and
  abilities. **In the field**, beside it, holds encounter rolls, speeds, senses,
  load, defences and a caster's slots.
  A row is its own button, and its pin keeps it on the folded card.
- **Make** holds what the creature is, a page each: **Kind** (types and size),
  **Traits** (attributes, age and body), **Rating** (Hit Dice and load), **Saves**,
  **Stats** (the core fields the band and rails read), **Senses** (and speeds) and **Magic**
  (what the creature casts as). The **Body Form** list comes from your Monstrous Manual by the **Rules
  tables** import (MM p. 389); until then the field is blank and disabled, its
  tooltip is the page reference, and a form the monster holds is kept.
- **Attacks** holds the attack routine, natural weapons and damage types. A
  creature armed "by weapon" asks at its first attack what it wields: a weapon
  from the list or dropped in, whose damage can be changed, or a damage typed
  alone. The window says what the creature adds of its own, and fills in
  a multiple of the weapon's dice where the creature deals one. The weapon becomes the creature's own item, and *Arm all alike* gives it
  to its fellows in the fight, or on the map outside one. An attack from the
  sheet in the sidebar keeps nothing on the creature its tokens share, so it asks
  each time.
  Several damages typed on one strike as a book lists them, such as 1d3/1d3/1d9,
  become a strike each when it is saved, named from the strike's own name
  (*2 claws/bite*) or numbered. Two different damages on a weapon that takes one
  hand or both are the damage of each grip.
- **Abilities** holds special abilities by category, with their XP contribution.
- **Inventory** holds items, armour and clothing carried. Armor Class is the
  value set on Stats, unchanged by anything here. An item that is
  raised and lowered or used up shows its state, with **Raise**, **Lower**,
  **Use** and **Card** for its owner; **Card** scrolls chat to the item's card.
  The token HUD carries the same buttons, and a token inside a raised reach
  wears a small ring.
- **Spoils** is what a body is worth.
- **Immune**, **Resistant** and **Susceptible** hold its defenses, the silver
  flaw with them. The **Spells** tab is on for any
  creature that carries a spell.
- **Encounters** holds the number appearing (leave a unit blank when the count
  is bodies) and lair chance. **Variants**, **Life**, **Treasure**, **Training**,
  **Trainable** and **Economy** hold what their names say.
- **Animal**, on an animal only, holds body form, carrying load and training.
- **Service** holds core's retainer fields and the manager picker, and while the
  creature serves, the panel a hireling's sheet shows
  ([henchmen](henchmen.md#keep-a-retinue)).
- **Description** holds the prose, a section at a time, each edited in place.
  The appearance and the tags stand at its head. A
  Secret block is read by the Judge only
  ([hidden text](equipment.md#the-item-sheet)).
- **Effects** holds the system's active effects.

1. Open the **Lore → Description** tab. You see **Combat**.

   ![](../releases/v11.3.0/monsters-description-editor.png)

   *The Description tab, its text in named sections.*

The sheet is a subclass of the system's own, so it keeps every core tab, and
core's plain sheet stays available under **Configure Sheet**. Everything that
reads a monster keeps working, since the actor type is core's.

## Held, freeing and disguise

A monster held by Grabbed, Restrained, Webbed or Wrestled has the character
sheet's [ways out](character-sheet.md#held-creatures-escape), thrown for the
monster. A seat that can edit it gets an **Escape** chip in the card's band and
on each row of "Held: ways out" under the full sheet's Effects tab. **Free** sits
in the card's band and on the full sheet's **Attacks** tab, and **Disguise** opens the
[Disguise section](character-sheet.md#disguise) on its **Lore → Disguise** tab.

## A monster that casts

An imported creature whose entry names spells carries them. A spell it casts "(as
the spell)" or lists among its spell-like abilities is a copy on its Spells tab,
marked with the frequency the page prints. One that casts as a class of a level
gets that class's slots and a repertoire drawn from its list, or the repertoire
the entry prints. A name no imported spell answers stays in the prose, and the
slots stay at zero unless the entry fills them. A creature imported before its
spells were in the world gains them on a repair (Settings tab → Game
Settings → ACKS II — Extras → Manage imports, the **Rebuild** tab). A creature
generated from a template whose row prints a spell column gets slots and a drawn
repertoire at generation. On the full sheet of a monster with a spell of its
own, in place of Reed lantern:

1. Open the **Combat → Spells** tab. You see **Reed lantern**.

   ![](../releases/v9.1.0/monsters-spellcasting.png)

   *A creature that casts: its slots by level and the spells it has for them.*

## A family's leaders

An imported monster family is a template with axes, generated from its own
**Generate** or by dropping it on a group. Where the page names the leaders,
casters and dependants of a band, a **Role** axis sits beside the kind:

- *Standard* generates the ordinary member. A picked role is built from its own
  figures on the page, with attack throw and saves worked out from its Hit Dice.
  A caster's level is rolled, and its slots and spells follow.
- A role the page prints for another kind is greyed out. The template sheet's
  Role select also offers *Roll (each role as likely as the next)*.
- A damage bonus shows on the Statblock after each attack's damage, and the
  system adds it to every melee and missile damage roll.

A leader's attack throw comes from the rulebook's attack-throw ladder (RR ch. 6),
which imports with the rulebook's tables, before the family. Without it a leader
keeps the member's throw, and the tooltip on the throw says so. The ladder's rows
are edited on the table's own sheet (Compendium Packs tab → ACKS Extras — Rules
Tables → Monsters), and a repair of the
template takes the change.

With the AXIOMS Compendium connected and its tables imported before the family, a
family also gets champions, sub-chieftains and chieftains by the AXIOMS leader
procedure. Where the page prints its own leaders, a **Leader figures** axis
chooses *As printed* (the default) or *AXIOMS procedure*. A procedure leader
rolls its hit points from its dice, and its tooltips name what each figure came
from.

A creature outside a family whose page names its leaders gets a template of its
own on import, named for it with "(leaders)", and one whose page gives only its
young a stat block gets one named "(young)". With the AXIOMS tables imported, a
beastman whose page names none gets one too.

### Pick a family's member

On the sheet of a family whose roles include a Chief:

1. Pick **Chief** under **Role**. You see **Generate**.

   ![](../releases/v11.14.0/monsters-roles.png)

   *A family's template: the kind and the role are each an axis, above Generate.*

### Dressing a beastman in a troop kit

With the rulebook's tables imported, a beastman family or leader template gets a
**Kit** axis after Role, one option per troop type the Beastman Troops table
prints for that kind (RR ch. 9). *Stat block*, the default, is the creature as
its page prints it. A troop type gives the rank and file that row's armour class,
damage bonus, movement and morale, and notes the kit's words and page; no items
are gained. A leader takes the row's movement and morale, and its armour class
and damage bonus are worked out at generation. With the AXIOMS tables,
*Unarmoured* gives the kind's natural armour class, read at generation. Tooltips
on armour class, morale and damage name the row each figure came from.

A template built before the tables has no Kit axis until it is repaired. Mounted
troops are not offered.

Importing a family also files one **kit bundle** for each breed and troop type,
in the **Kits** folder of the library's Item compendium. A bundle lists the
library items its row's words name, with the row's figures and the breeds, ranks
and troop type it suits; importing the family again after the equipment links
the words no item answered. Generating a creature does not yet hand over the
items. What a bundle suits is set in the *Kit* group of its sheet's
**Description** tab, and a group with nothing ticked suits any. The Monstrous
Manual's Man variants add kits for their leaders' and caravan guards' gear, by
**Go** on the **Rebuild** tab of Manage Imports. Their rank is **Leader (kits
only)** or **Guard (kits only)**, so *Pick at random* never gives one to a stack.

A template that shows no Role axis, or a creature whose page names leaders but
has no leader template, is repaired the same way, or by the *Reimport One Shelf
(GM)* macro. A family template's sheet shows the actor's picture at its head;
clicking it changes the file, a choice of variant never does, and an empty box's
tooltip gives the page the import recorded.

### Engaged reach (T10)

A beastman generated with a trait that names the creatures it engages carries an
always-on reach of one battle-map square (RR p. 288, p. 291). A ring is made
around its token while it is in a started fight, and goes when it leaves or goes
down. A token that starts its turn beside it, or steps into the square on its own
turn, gets a chat card titled for the trait, "· engaged", with a row per kind of
item and the bearers under **Engaged by**. Owners of the token see the row's
**Save**, and it is whispered to them. A seat that owns every bearer also sees
what the module read, with **Not engaged** to close the row and **Undo** to
reopen it. The token's sheet shows the same in its **In reach of** strip (a character's
**Rolls** tab, a monster's **Attacks** tab): *Save owed*, *Failed* with the time left, or *Immune* with the time left. Time is counted in
rounds while the token's fight runs and in turns otherwise, and several bearers
of one kind make one row.

### Editing a recipe

An imported creature, and each variant of an imported family, carries a
**recipe**: the parts a group of it is made of, as the import read them. Every
change in the recipe editor is written as it is made. A changed part wears a
yellow edge whose tooltip says what the import read. Without permission to edit
the document the window only reads. On a monster's full sheet:

1. Open the **Lore → Variants** tab. Press **Organisation…**.
2. Press **Add a part**.

That door edits the monster's own recipe, which a chart's Roll does not read. A
chart reads the recipe behind **Recipe…** on a faction's or group's **Org chart**
tab, the variant its Roll recorded; groups already rolled keep theirs. **Reset
this part to the import** puts one part back. **Reset all to the import** does it
for every part, asks nothing, removes parts you added and cannot be undone. A
Mount or Beast part is tied to a creature with **Link**; until then a Roll makes
a stack named by the part's label and lists a finding on the Judges' card.

## What an attack card shows

An attack posts the system's own card. What this module knows about the attacker,
such as a maneuver, mount, shield variant, condition or named weapon's bonus,
joins the system's labelled modifiers as rows, so the dice tooltip audits the
whole stack. The card follows the roll mode the attack was rolled under.

## Monsters as hirelings

A monster can be hired like any other follower, although core's own
`addHenchman` takes characters only. Animals are typed here too, which lets the
group and mount features tell an animal from a person. What a beast carries, and
who rides it, sit on the extended block.

## Groups of monsters

A group lists its monsters like an inventory, one row each with art, name and
counts edited where they stand, and anyone with a record of their own nested
under it. With a monster of your own in place of the Bog runner:

1. Open the **Actors** sidebar tab. Press **Create Actor**.
2. Type `Marsh band` under **Name**. Pick **Group** under **Type**.
3. Press **Create Actor**. You see **Group: Marsh band**.
   Drag **Bog runner** from the sidebar onto the window.
4. Press **Roll**. You see **Encounter line**.

   ![](../releases/v11.13.0/group-encounter-dialog.png)

   *One monster's Roll: which line, how it was found, and the line read out.*

5. Press **Roll**. The chat shows **Bog runner**.

   ![](../releases/v11.13.0/group-encounter-card.png)

   *The Judges' card for a roll.*

The Roll sizes that monster's stack at once, and a card only the Judges see shows
each die. Other stacks stay as they are, so a mixed group is rolled a monster at
a time. The dialog opens on the line the scene calls for, dungeon or wilderness,
and offers wandering, in lair, or by lair chance, which throws the chance first.
Every count stays editable, and its tooltip says where it came from. The first
Roll takes the group's noun from the side it read, unless one is typed, and marks
its token hostile and linked. Hit points are rolled as each body is deployed or
individuated.

**Roll again** replaces what that monster's last Roll sized, your change to it
included. A row you typed a count on has no Roll until both counts are zero. A
side counted in units cannot be sized, so the row names those sides, and a
monster counted so on every side, or with no count imported, has no Roll. Once a
body from a rolled stack is out, on record or fallen, that row's Roll refuses.

A family dropped on the sheet asks which variant the stack is, and generates that
creature. The individuate button on a stack made from a label says it has no
creature behind it; a creature dropped on the row links one.

### Add a family to the group

On the group's sheet, with a family of your own in place of Reed folk:

1. Open the **Actors** sidebar tab. Drag **Reed folk** from the sidebar onto the window. You see **Pick the variant these bodies are**.

   ![](../releases/v11.13.0/group-encounter-variant.png)

   *A family asks which variant the stack is; an axis left on its die is rolled.*

### Make a group from a monster

The new group holds the creature already and is filed under Encounters. On a
monster's full sheet, as a Judge:

1. Press **Toggle Controls**. Press **Make an encounter group**. You see **Token shows**.

### Set what players see

**Token shows** sets what every seat reads off the token: **The noun alone**,
over a masked portrait, or **The name and the count**, with the art. Your own
nameplate always reads both. While it is set, a name or art put on the token by
hand is replaced. Foundry's own toggle hides the token. On the sheet of a group made
for an encounter:

1. Pick **The name and the count** under **Token shows**.

   ![](../releases/v11.13.0/group-encounter-sheet.png)

   *An encounter kept as one document: the token's reading, and each monster's
   Roll and its count.*

### Put the group on the map

A row's deploy button places the number in its **Count** field at the group's
token, or at the middle of the scene. With a scene open, on the group's sheet:

1. Open the **Stacks** tab. Press **Deploy**.

- Dragging a row's art or name onto the scene places the row and everyone under
  it, except the fallen, those who left and those already out. Shift places off
  the grid, and Alt places hidden.
- A stack carrying an item reads "n carry \<item>", with a **Raise**, **Lower**
  or **Use** button that sends a carrier out if none is, then acts through it.
  The button shows only where you may place tokens and own the body that would
  act, and a deploy sends those bodies out carrying the item.
- Dragging a row onto another group's sheet moves it and everyone under it, and
  merges it with a row of the same monster. It needs ownership of both, with
  everyone on a map recalled first. Bodies on record may take new numbers.
- Adding a group's token to a combat deploys the whole group, one combatant each,
  and hides the group's token; ending the combat recalls them. Adding it again
  brings them back early. A group with no one to send says so, and a group in a
  party is deployed by the party.

### Name an employer

A group with an employer is a hired unit, paid from the employer's wages
([a hired unit](henchmen.md#keep-a-retinue)); the list holds the characters you
own. With a character of your own in place of Oswin, on the group's sheet:

1. Open the **Unit** tab. Pick **Oswin** under **Employer**.

A generated stack's row in a hired unit shows its wage a month for each body, with
the regular and elite figures and their pages on its tooltip.

### Start a chart

The group becomes one top card of an org chart, and each stack moves to a nested
group on a card beneath it; a single stack stays. The chart is then worked as
[a faction's Org chart](factions.md#taking-rows-off-the-org-chart) is. On a group
that holds stacks and no chart, with none of its bodies on the map:

1. Open the **Chart** tab. Press **Start chart**. You see **Undo**.

**Undo** stays until the sheet is closed or reloaded.

### Give kits

A strip over the stacks counts those wearing a kit, nested groups included, and
**Kits…**, or **Kit** on a stack or body, opens one Kits window aimed at that.

- *Pick at random* draws a suiting kit for each stack (**Draw kits**). *Choose a
  kit* gives the one picked (**Give kit**) or removes it (**Take kit off**).
- Dropping a kit bundle on a body or stack row kits it; anywhere else it kits
  every stack it suits, and the sheet says how many took it and were skipped.
- A kit's items, stat changes and abilities come off with the kit and nothing
  else. A stack with bodies on the map takes none until they are recalled.
- A kit that does not suit is given by hand with *Only those that suit* off.
- Where the group names an officer you own, **Give to** offers **The officer**.
  Only the kit's items go onto the officer, and a leader kit kept for one kind of
  unit is left out for that kind's officer.
- The window lists each kit's ranks by label and says what kind of unit a kit is
  not for. The strip and buttons are drawn for a seat that owns the group.

## Common problems

**The stat block is empty.** The actor is a `monster` never given extras. The
**Make** pages fill them; everything else keys off it.

**Damage types show a neutral icon.** The weapon has no type and the equipment
classifier could resolve none.
