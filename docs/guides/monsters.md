# The Monstrous Manual stat block

The system's own `monster` actor, given the full stat block: classification,
ecology, defences, attack routines, spoils, and the henchman fields that let a
monster be hired.

## What opens first

A monster opens on its **card** (the Follower Card) — the half-page you fight
from. Attacks and
their damage, the creature's powers, and its spells by level, in a window a
little over half the height of the full block.

![](../releases/v3.0.0/monster-card.png)

*What a monster opens on: attacks, powers and spells on one page.*

A power or spell whose entry carries prose has a **speech bubble** beside it.
Click it and the whole entry goes to chat, so the table reads it instead of
waiting for someone to find the book. Rolling is separate and sits on its own
d20, and a power with no prose gets no button.

![](../releases/v3.3.0/monster-card-chat.png)

*A named power posted to chat for the table to read.*

Under the vitals, **Number appearing** lists the monster's dungeon and
wilderness formulas, each with a die that rolls it to chat — the same roll the
full sheet's Statblock makes. A line that counts groups rather than bodies has
no die: the Statblock shows the count with its unit, and the roll waits for the
Judge.

![](../releases/v11.11.0/monsters-number-appearing.png)

*Number appearing under the vitals, a die beside each formula.*

![](../releases/v11.13.0/monsters-count-units.png)

*The Ecology tab's sides, each with its noun, count and unit; a side in knots is
counted in groups.*

Everything else is one click away on **Full sheet** — the chip in the card's
header band, or the portrait beside the name. If you would rather land on the
full block, choose **Use full sheet** on the monster in the Actors directory's
right-click menu, or set it under **Configure Sheet** on the monster;
the choice is yours and stays. An **animal** opens on the full
block.

## The sheet

![](../releases/v2026.11.14/monsters.png)

*The full sheet on the shared frame: the band, the rails, and the Statblock
tab of an imported creature — every throw a row with its pin.*

**Full sheet** from the card, or open an **animal** actor, and this is the
sheet you get: the same frame as the character sheet. The **band** in the
window header holds the body form's glyph, the Hit Dice rating, the name, the
employer's chip while the creature serves (a dot on it says a calamity's
loyalty throw is owed) and the XP award. The **rails** either side of the
portrait are the reaction roll and the five saves on the left; hit points,
armour class, the speed in force, the attack throw, the lightless range and
the creature's tokens on the scene on the right. Press the chevron on the
tab strip and the sheet **folds** to the band, the rails and the pinned
rows. An animal's combat block uses the monster's own field paths, and the
extended block is where its body form, carrying load and training live.

The tabs:

- **Statblock** — the dashboard: saves, reactions and encounter rolls in
  the first column, attacks, hit points and abilities in the second, and
  the readings in the third — speeds, senses, the load bar, the defence
  pills and a caster's slots. A row is its own button; its pin keeps it on
  the folded card.
- **Classification** — the pen for what the frame reads: types, identity,
  the Hit Dice rating and its roll, saves-as and the five save targets, the
  loads, the attributes, and the **Figures** rule with the core fields the
  system's own sheet shows in its header (hit points, armour class, attack
  throw, morale, initiative, surprise, XP award, alignment, movement), which
  the band and the rails read. The **Body Form** list is read from your own
  Monstrous Manual by the **Rules tables** import (MM p. 389); until it is
  imported the field is blank and disabled, its tooltip is the page reference,
  and a form the monster already holds is kept.
- **Attacks** — the attack routine, natural weapons and their damage types.
- **Abilities** — special abilities, tagged by category and carrying their XP
  contribution.
- **Inventory** — generic items, armor and clothing the monster carries.
  Armor Class is the value set on Classification and is not changed by
  anything carried here. An item that is raised and lowered or used up
  shows its state on its row (Lowered or Raised, Ready or Used up, or
  Always on) with **Raise**, **Lower**, **Use** and **Card** buttons for
  whoever owns the item; **Card** scrolls the chat log to the item's
  card. The same buttons are on the token's HUD (right-click the token),
  and a token inside a raised reach wears a small ring on the canvas.
- **Spoils** — what a body is worth.
- **Defenses & Magic** — immunities, resistances and susceptibilities with
  the silver flaw, and what the creature casts as (class and level). The
  spell page itself is the **Spells** tab, on for any creature that carries
  a spell.
- **Ecology** — habitat, number appearing (each side's noun, count and unit;
  leave the unit blank when the count is bodies), lair chance, treasure.
- **Animal** — on an animal only: body form, carrying load and training.
- **Service** — core's retainer fields and the manager picker, and, while
  the creature serves, the same Service panel a hireling's character sheet
  shows ([henchmen](henchmen.md#keep-a-retinue)): standing, terms, the employer, the
  ledger and the recorded events.
- **Description** — the prose, a section at a time; each opens for editing
  in place and grows with its text. The appearance is edited on the art row
  instead, from the pen on the tools rail. A Secret block in it is read by the
  Judge only ([hidden text](equipment.md#the-item-sheet)).
- **Effects** — the system's active effects.

![](../releases/v11.3.0/monsters-description-editor.png)

*The Description tab's Appearance open for editing: the toolbar above, and the
text below it in full.*

No new actor type is invented: this is core's `monster`, extended through flags,
so everything that already reads a monster keeps working. The sheet is a
subclass of the system's own, so it keeps every tab core defines — and core's
plain sheet is available under **Configure Sheet** if you want the lean
view for a particular actor.

## Held, freeing and disguise

A monster held by Grabbed, Restrained, Webbed or Wrestled has the character
sheet's [ways out](character-sheet.md#held-creatures-escape), thrown for the
monster, in two places for a seat that can edit it: the **Escape** chip in the
band of Actors sidebar → the monster's Follower Card, and **Escape** on each row
of "Held: ways out" under Full sheet → Effects tab. The same **Free** chip sits in
the band of the full sheet and the Follower Card, and the **Disguise** chip opens
the [Disguise section](character-sheet.md#disguise) atop the Description tab.

## A monster that casts

An imported creature whose entry names spells carries them. A spell it casts
"(as the spell)" or lists among its spell-like abilities is a copy of the
imported document on its Spells tab, marked with the frequency the page
prints beside it; one that casts as a class of a level gets that class's
slots at that level and a repertoire drawn from the class's list; one whose
entry prints a repertoire carries it as printed. A name no imported spell
answers stays in the prose. The Spells tab is on for any creature that
carries a spell, its slots at zero unless the entry fills them. A creature imported while its
spells are not yet in the world gains them on *Repair in place*
(**Settings tab → Game Settings → ACKS II — Extras → Manage imports**, its
**Rebuild** tab); a creature generated from a template whose
row prints a spell column gets its slots and a drawn repertoire at
generation.

![](../releases/v9.1.0/monsters-spellcasting.png)

*A creature that casts as a class: its slots by level and the repertoire
drawn to them.*

## A family's leaders

An imported monster family is a template: drop it on a group, or press its
**Generate**, and pick from its axes. Where the family's page names the
leaders, casters and dependants that come with a band, the template carries a
**Role** axis beside the kind. On *Standard* it generates the ordinary member;
pick a role and the creature is built from that role's own figures on the
page: its hit dice, armour, hit points and damage bonus, with its attack
throw and saves worked out from its hit dice and its experience read from the
page where one is printed. A caster's level is rolled when it is generated,
and its slots and spells follow. A role the page prints for another kind but
not for the one you picked shows greyed out, labelled as not printed for that
choice. The template sheet's Role select (Actors sidebar tab → the template →
its sheet) also offers *Roll (each role as likely as the next)*: Generate then
picks one of the roles the chosen kind has, Standard included. Left unpicked,
Role stays Standard.

![](../releases/v11.14.0/monsters-roles.png)

*A beastman family's template: the kind, the leader figures, the role and the
kit are each an axis, above Generate.*

A damage bonus shows on the Statblock after each attack's damage, and its
tooltip names the two parts. The system adds it to every melee and missile
damage roll.

A leader's attack throw comes from the rulebook's attack-throw ladder (RR
ch. 6), which imports with the rulebook's tables: import those before the
family. Hover a leader's throw or saves on its Statblock to see what they were
worked out from. Without the ladder, a leader keeps the member's throw and the
tooltip says the ladder is not imported. To change the ladder, edit its rows in
the Ruledata Browser (**Settings tab → Game Settings → ACKS II — Extras →
Imported Rules Tables → Open Ruledata Browser**), then repair the template.

With the AXIOMS Compendium connected and its tables imported, a family also
gets champions, sub-chieftains and chieftains worked out by the AXIOMS
leader procedure from each member's own figures; import the family after
those tables. Where the page prints its own leaders, a **Leader figures** axis
before Role chooses between them: *As printed* (the default) or *AXIOMS
procedure*. Where the page prints none, the procedure's leaders are the only
ones and the Leader figures axis is not shown for that kind. A procedure
leader rolls its hit points from its dice; the hit-point note on its Statblock
names what its figures came from, and hovering its armour class on the rail
names the member's armour and the rank's addition.

![](../releases/v11.14.0/monsters-leader-figures.png)

*The same template with Leader figures on the AXIOMS procedure and a chieftain
picked.*

A creature outside a family whose page names its leaders gets a template of
its own beside it when you import it, named for it with "(leaders)". It works
as a family's does, with the creature as its only kind. With the AXIOMS tables
imported, a beastman whose page names no leaders gets one too, with the
procedure's leaders.

![](../releases/v11.14.0/monsters-standalone-leaders.png)

*A creature's own leader template: Leader figures, Role and Kit, with no kind
to pick.*

### Dressing a beastman in a troop kit

With the rulebook's tables imported, a beastman family (and a beastman's own
leader template) gets a **Kit** axis after Role, one option for each infantry
and missile troop type the rulebook's Beastman Troops table prints for that
kind (RR ch. 9). It reads *Stat block* by default, which is the creature as its
own page prints it. Pick a troop type and the rank and file takes that row's
armour class, damage bonus, movement and morale; it gains no items, and the
kit's own words, with the page, are added to its notes. A leader in a kit takes
the row's movement and morale; its armour class and its damage bonus are
worked out when you generate it, from the row's figure and how much more the
leader has than its warrior. With the AXIOMS tables
imported, *Unarmoured* gives the kind's natural armour class instead, read from
the table when you generate, so an edit to it counts without a repair. Hover the
armour class on the rail, the morale row or a weapon's damage tag to see which
row a figure came from; where the AXIOMS die conversion is imported, a weapon's
damage tag also names the die its damage bonus converts it to.

![](../releases/v11.14.0/monsters-kit.png)

*A bugbear generated in a troop kit: hovering its armour class names the troop
row and its page.*

Import the tables before the family, or repair the family in place after
importing them: a template built without them has no Kit axis. Mounted troops
(the rider rows) are not offered.

Importing a family also files one **kit bundle** for each breed and troop type
(**Compendium Packs tab** → the library's Item compendium → **Kits** folder).
A bundle lists the library items its troop row's own words name and carries the
row's figures and the breeds, ranks and troop type it suits; a word no imported
item answers is left out, and importing the family again once the equipment is
imported links it. The template's Kit cells name their bundle, and generating a
creature does not yet hand over its items. What a bundle suits is set in its
own sheet (**Items sidebar tab** → the bundle → the *Kit* group at the end of
its **Description** tab); a group left with nothing ticked suits any.

The Monstrous Manual also gives kits for the gear its Man variants print for
their leaders and their caravan guards. Import the tables, then pick the
Monstrous Manual on the **Rebuild** tab of Manage Imports and press **Go**: each
variant that prints such gear gains a kit named by the variant and the page's
own words, in the same **Kits** folder. Such a kit lists a rank no stack has, on
its sheet (the *Kit* group, **Suits** → **Ranks**): **Leader (kits only)** or
**Guard (kits only)**, so *Pick at random* never gives it to a stack. Give it by
hand (see below).

A group's stacks and bodies are given kits from the group's sheet (see
[Groups of monsters](#groups-of-monsters)).

A family template that shows no Role axis, or a creature whose page names
leaders but has no leader template beside it, is repaired in place: open
**Manage Imports**, pick the shelf or book on the **Rebuild** tab and press
**Go** (the *Reimport One Shelf (GM)* macro asks the same question).

A family template's sheet (**Actors sidebar tab** → a template actor) shows the
actor's own picture at its head, at the sheet's full width; click it to change
the file. A template with none shows a dashed empty box that is the same
control, and its tooltip gives the page the import recorded, when there is one.
Choosing a variant never changes the picture.

### Engaged reach (T10)

A beastman generated with a trait that names the creatures it engages carries
an always-on reach of one battle-map square (RR p. 288, p. 291). It needs no
raising: while the body is in a started fight, a ring is made around its token,
and it goes when the body leaves the fight or goes down.

When one of those bodies is beside a token at the start of that token's turn,
or the token steps into the square on its own turn, the **Chat tab** shows a
card titled for the trait, "· engaged", with one row for each kind of item and
the bearers named in its **Engaged by** column. The owners of the token that
must save see that row with its **Save**, and the same save is whispered to
them. A seat that owns every bearer on a row also sees the line saying what the
module read, and **Not engaged** beside it: pressing it closes the row with no
save and no record, and the row says who closed it; **Undo** on the closed row
opens it again.

The token's own sheet (**Actors tab → the character or monster → the sheet**)
shows the same reach in its **In reach of** strip: *Save owed* with a **Save**
while a row is open, *Failed* with the time left while the failure lasts, and
*Immune* with the time left after a pass: rounds while the token's fight
runs, turns otherwise. Several bearers of one kind make one
row.

### Editing a recipe

An imported creature, and each variant of an imported family, carries a
**recipe**: the parts a group of it is made of, as the import read them from
the pages. The recipe editor shows them, and lets you change a figure, add a
part of your own, or link a mount or a beast to its own entry. Every change is
written as you make it; there is no Save. A part you changed wears a yellow
edge, and its tooltip says what the import read. You need to be allowed to edit
the document; without that the window opens and only reads.

Two doors open it, and each edits a different copy:

- **A monster's own recipe.** `Actors sidebar tab → a monster → its sheet →
   Ecology tab → Encounter → Organisation…`. This edits the monster's own
   recipe. A Roll on an organisation chart does not read it.
- **What a chart's Roll reads.** `Actors sidebar tab → a faction or a group →
   Org chart tab → Recipe…`, beside **Generate…**, where you can edit the
   chart and it has a unit. It opens the variant the
   chart's Roll recorded, so it edits the copy the next Roll will read. Groups
   already rolled keep the recipe they were rolled with.

In the window, **Reset this part to the import** puts one part back as the
import read it. **Reset all to the import**, at the foot, does it for every
part at once, asks nothing, removes the parts you added and cannot be undone.
A part whose role is Mount or Beast is linked to a creature with **Link**; until
it is, a Roll makes a stack named by the part's label and lists a finding on the
Judges' card.

## What an attack card shows

An attack posts the system's own card. What this module knows about the
attacker — a maneuver, a mount, a shield variant, a condition, a named
weapon's bonus — joins the system's labelled modifiers as rows of its own, so
the dice tooltip audits the whole stack in one list. Who reads the card is the
roll mode the attack was rolled under; the module adds no audience setting of
its own.

## Monsters as hirelings

A monster can be hired like any other follower. Core's own `addHenchman` rejects
non-character actors, so the module wires the retainer fields directly.

Animals are typed here too, which is what lets the group and mount features tell
an animal from a person.

What a beast can carry, and who is riding it, sit on the extended block with the
rest of its body.

![](../releases/v4.0.0/monster-load-rider.png)

*The capacity primitive on the sheet: carried weight, MM loads, and the rider
named.*

## Groups of monsters

With a monster of your own in place of the Bog runner:

1. Open the **Actors** sidebar tab. Press **Create Actor**.
2. Type `Marsh band` under **Name**. Pick **Group** under **Type**.
3. Press **Create Actor**. You see **Group: Marsh band**.
   Drag **Bog runner** from the sidebar onto the window.
4. Press **Roll**. You see **Encounter line**.

   ![](../releases/v11.13.0/group-encounter-dialog.png)

   *One monster's Roll: which line, how it was found, and the line read out.*

5. Press **Roll**. The chat shows **Bog runner**.

As a Judge, **Make an encounter group** on the monster's own tools rail makes a
group with the creature already in it, filed under Encounters.

The sheet lists the group like an inventory. Each monster is one row, with its art, its
name and its counts, which you edit where they stand. Anyone with a record of their own
nests under the row. To put a monster on the map, drag the row's art or name onto the
scene: the row and everyone under it go together, except any who have fallen or left
or who are already out. Hold Shift to place them off the grid, or Alt to place them
hidden. To send only some, set the small Count field and press the row's Deploy button,
which places them at the group's token, or at the middle of the scene.

A stack whose bodies were generated carrying an item reads "n carry \<item>" under
its row, and the row carries a **Raise**, **Lower** or **Use** button for it. With
none of the carriers out, the button sends one out where Deploy would and then
acts through it; with one already on the scene it acts through that body. The
button shows only where you may place tokens and own the body that would act.
Deploy sends those bodies out carrying the item too.

To move a monster to another group, open both sheets and drag the row's art or name onto
the other sheet. Everyone under the row goes with it, the fallen and those who left
included. If the other group already has that monster, the two rows become one and the
bodies on record may take new numbers. You need to own both groups, and anyone on a map
has to be recalled first.

Add a group's token to a combat and the whole group goes out: everyone it holds lands
on the scene from the token's square, each with a combatant of their own, and the
group's token hides. Ending the combat recalls them and shows the token again. Add the
token to the same combat again to bring them back early. A group with no one to send
tells the Judges so and changes nothing, and a group that is part of a party is
deployed by the party.

Each monster in the group has its own **Roll** on its row. Choose the dungeon or the wilderness line, and choose wandering, in lair or by lair chance, which throws
that monster's chance first and lets it pick the side. Its line reads out in the dialog
before you press, and the dialog opens on the line the scene calls for.

That monster's stack is sized at once, and a card only the Judges see shows each die.
Every other stack stays as it is, so a mixed group is rolled a monster at a time. Every
count stays editable, and hovering one says where it came from.

![](../releases/v11.13.0/group-encounter-card.png)

*The Judges' card: the lair chance thrown, then the count.*

**Roll again** replaces what that monster's last Roll sized, your change to it included.
A row you typed a count on has no Roll: zero both counts to get it back. A side counted
in units is not a number of bodies, so a Roll cannot size it. The row names those sides,
and a monster counted in units on every side has no Roll, nor has a creature with no
count imported. Once a body from a rolled stack is out, on record or fallen, that row's
Roll refuses, because a new count would erase it.

The first Roll takes the group's noun from the side it read, unless you typed one, and
marks its token hostile and linked to the group. Hit points are not rolled here: each
body rolls its own as it is deployed or individuated.

**What players see.** Token shows, on the sheet, sets what every seat reads off the
token: **The noun alone**, over a masked portrait, or **The name and the count**, with
the art. Your own nameplate always reads the name and the count. While it is set the
token's name and art follow it, so a name or art you set on the token by hand is
replaced. Hide the token with Foundry's own toggle until they meet it.

**Kits.** A strip over the stacks reads how many stacks wear a given kit, those
of the groups nested in it included, and has a **Kits…** button; every stack row
has a **Kit** button and every recorded body has one too. Each opens one Kits
window aimed at the whole group, one stack or one body, with two tools: *Pick at
random* draws a kit for each stack from the kits that suit it (**Draw kits**),
and *Choose a kit* gives the one picked (**Give kit**) or takes it off
(**Take kit off**). Dropping a kit bundle on a body's row gives that body the
kit, on a stack's row that stack, and anywhere else every stack of the group and
of the groups nested in it that it suits; the sheet says how many took it and
how many it skipped. A kit's items, stat changes and abilities go onto the
stack's own creature and come off with the kit and nothing else. A stack with
bodies on the map takes no kit until they are recalled. The strip and the
buttons are drawn for a seat that owns the group. The window's list names each
kit's ranks by their labels (*Rank and file*, *Leader (kits only)*, *Guard (kits
only)*, a leader's title) and says what kind of unit a kit is not for; a kit
that does not suit the pick is given by hand with *Only those that suit* off.

Where the group names an officer you own, the window has a fourth choice under
**Give to**, **The officer**. *Pick at random* draws a kit that names the
officer's rank (its generated rank, or Leader), or else one that names none, and
*Choose a kit* gives one by hand. Only the kit's items go onto the officer's
actor, **Take kit off** removes them, and no figure changes. A leader kit the
page keeps for one kind of unit is left out for the officer of a unit of that
kind.

**Start chart.** A group that holds stacks and no chart shows a **Start chart**
button above the stacks (Actors sidebar tab → the group's sheet). Pressed, the
group becomes one top card of an org chart and each stack moves to a group of
its own on a card beneath it, nested in the group; a single stack stays, and
the group is its one card. A strip above the chart offers **Undo** until the
sheet is closed or reloaded. The chart is worked as
[a faction's Org chart](factions.md#taking-rows-off-the-org-chart) is.

**Employer.** The sheet's **Unit** section has an **Employer** field, which
lists the characters you own, so a beastman band or any other group can be a
hired unit paid from its employer's wages (see
[a hired unit](henchmen.md#keep-a-retinue)). A generated stack's row in a hired
unit, or in a group inside one, shows its wage a month for each body (*Wage: …
gp a month each*, or *Wage: —* where the tables or the kit are missing), with the
regular and the elite figure and their pages on its tooltip.

A family dropped on the sheet asks which variant the stack is, and generates that
creature, as the template's own Generate does. The individuate button on a stack
made from a label and a count says it has no creature behind it; drop a creature
on the row to link one.

![](../releases/v11.13.0/group-encounter-variant.png)

*A family asks which variant the stack is; an axis left on its die is rolled.*

![](../releases/v11.13.0/group-encounter-sheet.png)

*An encounter kept as one document: the token's reading, and each monster's Roll
and its count.*

## Common problems

**The stat block is empty.** The actor is a `monster` but was never given extras.
Fill in the monster sheet's Classification tab; everything else keys off it.

**Damage types show a neutral icon.** The weapon has no type and none could be
resolved from the equipment classifier. That is honest — it shows a neutral icon
rather than guessing.
