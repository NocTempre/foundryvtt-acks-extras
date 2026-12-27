# Proficiencies and class powers

The system's own `ability` item, given a real model: several throws instead of
one, targets that scale with level or rank, and selections that light up the
matching proficiency pills.

## The sheet

An **ability** item's sheet opens on its **Description**, with the system's own
fields, and carries four more tabs:

- **Rolls** — every throw the ability makes.
- **Mechanics** — what the ability does as read from your book, and below it the
  system's own Active Effects, folded in rather than kept in a separate tab.
  See *What the imported modifiers do* below.
- **Classification** — category, general or class, times taken and the
  **Selections** a proficiency of this category can take.
- **Links and record** — what it provides to other entries, and where its own
  entry stands.

## What the imported modifiers do

On a character, an imported ability's modifiers change the sheet by
themselves: Armor Class, the saving throw modifier or one save's target,
initiative, avoid surprise, cleaves, and the attack and damage modifiers.
Each modifier row on the ability sheet's Mechanics tab carries a chip saying what happens to
it:

- **applied** — on the sheet while the character holds the ability;
- **applied when met** — on the sheet only while its condition holds, such as
  wearing no heavier than a given armour and carrying no more than a given
  load;
- **at the roll** — narrower than any sheet field (one kind of foe, one
  activity), so nothing is written;
- **situational** — the sheet cannot tell when it applies. The row shows when, in
  your book's own words where the import read them, or as a short label with the
  page to read;
- **read elsewhere** — reactions, proficiency throws, hirelings and markets
  read it in their own windows;
- **not applied** — no field to write, or it sets or caps a figure.

The same goes for the limits, mishaps and falls a row names (*a use limit*,
*a mishap*) and the condition on a reroll, sense, capability or companion
row. A row that belongs to one of the ability's throws carries a second chip
naming it (*Lockpicking only*); it modifies that throw on the Rolls tab and no
other.

A row marked **unverified** was read by the generic scan rather than by a
extraction checked against the page. It still applies. A modifier's tooltip on the
character's Stats tab names every ability that went into it, which ones are
unverified, and which were left out and why.

Two copies of one ability count once. Two abilities that grant the same
capability, or that say they do not stack, give only the larger bonus;
everything else adds.

An Active Effect of your own that writes the same field makes the imported row
stand aside, so the bonus is never counted twice. Monsters' abilities are not
applied.

**Armour Training** raises the armour rungs on the character's Training tab by its
row's step for each rank. One with no imported step shows no figure and adds
nothing until it has a Modifies row with Domain *Armor*.

### Add or correct a row

On a GM seat, on the ability's sheet:

1. Open the **Mechanics** tab. Press **Add a row**. Pick **Modifier** under **Kind**.
2. Type `initiative` under **Target**. Open the **Amount** tab. Type `1` under **Value**. Press **Close Window**.
3. Press **Edit this row** on **Initiative**. Open the **Amount** tab. Type `2` under **Value**. Press **Close Window**.

Edits save as you make them. A repair of the ability from your book reads every
row again, so a row you changed returns to what the page prints
([Managing imports](importer.md#managing-imports)).

### Put a modifier on as an effect

For a row the sheet does not apply by itself. On the character's own copy of the
ability:

1. Open the **Mechanics** tab. Press **Start** on **Initiative**. You see **effect on**.

   ![](../releases/v11.14.0/abilities-typed-modifiers.png)

   *The Mechanics tab: a modifier row, started as an effect.*

A situational or conditional row's effect starts turned off, under *Effects*, for
the moment its circumstance holds. *effect stale* after a level change comes with
**Refresh**, which rewrites the figure.

### Remove a row

1. Open the **Mechanics** tab. Press **Delete this row** on **Initiative**. Press **Yes**. You see **No effect rows yet**.

### Bring old abilities up to the current import

1. Open the **Items** sidebar tab. You see **Update Abilities**.

It rewrites every ability in the world, loose items and the copies on characters,
and adopts one with no import id by its name.

### Add a proficiency by hand

On the sheet of a character with no class yet:

1. Open the **Class → Abilities** tab. Press **Edit**. Press **Class proficiency**. You see **New class proficiency**.

   ![](../releases/v3.3.0/classes-category-tabs.png)

   *A proficiency just added, open on its own sheet.*

Where the world has imported proficiencies, a window comes first: **General
proficiency** offers the general list, **Class proficiency** the class's own, and
**Blank** in either makes an empty one.

## Multiple rolls

Core stores **one** roll per ability. This module owns the ability roll path
and routes every way into a roll — the sheet's proficiency row, a chat card
button, `item.use()`, a hotbar macro — to the same place. An ability holds as many throws as it needs; they all work from everywhere, and the
Rolls tab lists all of them.

## Typing in a throw

1. Open the **Rolls** tab. Press **Add a throw**.
2. Type `Read the trail` under **Name**. Type `11` under **Target Number**.

   ![](../releases/v3.3.0/ability-roll-editor.png)

   *One throw's window: what it is called, what it rolls and what it is read against.*

A throw set to The Judges under *Who Sees the Result* posts its result to them
alone and announces who tried it. *Time Taken* is printed on the chat card;
rolling never moves the world clock.

**Read At** is the thing to get right. Most throws are read against class level;
the proficiencies the books rate by how many times they were taken — Animal
Husbandry, Naturalism — are read against **rank**.

## Change or remove a throw

On the ability's sheet:

1. Open the **Rolls** tab. Press **Edit this throw** on **Read the trail**. Type `12` under **Target Number**. Press **Close Window**.

   ![](../releases/v3.0.0/ability-sheet.png)

   *An ability's sheet on its Rolls tab, with one throw.*

2. Press **Delete this throw** on **Read the trail**. Press **Yes**. You see **Add a throw**.

## A throw against an ability score

Some throws are written against a character's own score, or a multiple of its
modifier. In the throw's window:

1. Pick **WIL** under **Score Modifier**.
2. Type `4` under **How many times the modifier counts**. You see **Includes WIL**.

   ![](../releases/v5.5.0/abilities-score.png)

   *A throw taking four times the character's Will modifier.*

The modifier is folded into the target, so the same throw reads 4+ for one
character and 6+ for another, and every surface that shows it names the term. A
throw that must match a number **exactly** takes no modifier: the score is shown,
said plainly to be unapplied.

## Level tables

For a throw whose target changes with level. In the throw's window, the three
shapes a book prints:

1. Pick **Breakpoints** under **Target**. Press **Add a step**. Type `1` under **Step starts at**. Type `14` under **Target at this step**.
2. Pick **Per Level** under **Target**. Type `18` under **At the First Step**. Type `-1` under **Change Per Step**.
3. Pick **Progression** under **Target**. You see **Progresses As**.

   ![](../releases/v4.8.0/abilities-ladder-picker.png)

   *A throw whose target is read from a progression.*

A *Breakpoints* step holds until the next one begins, so it takes one for each
point where the printed number changes. *Per Level* moves down where a target gets
easier. *Progression* is for a throw rated off another class's table, read at a
fraction of the character's level.

## Show an ability to the table

A power that grants a bonus rather than a throw posts its card, with its
description. On the character's sheet:

1. Open the **Class → Abilities** tab. Press **Show** on **Tracking**. The chat shows **Tracking**.

Dragged to the hotbar, an ability that makes no throw posts the same card.

## Roll a throw

On the character's sheet:

1. Open the **Class → Abilities** tab. Press **Roll** on **Tracking**. The chat shows **Tracking**.
2. Open the **Rolls** tab. Right-click **Tracking**. You see **Roll once**.

   ![](../releases/v8.2.0/abilities-roll-dialog.png)

   *The throw's board: its modifier and target, open to change.*

3. Press **Roll once**. The chat shows **Tracking**.

   ![](../releases/v8.2.0/abilities-roll-card.png)

   *The card it posts: the natural die, what was added and the total, above the
   dice.*

A click rolls at once and the card says what moved the target. A right click
opens the throw's board first: the modifier and the target, both open to change,
and a box for each modifier that waits on its condition, such as a penalty for
moving fast. **Roll once** throws with what the board holds; **Save changes**
keeps the figures on the ability for every later throw and rolls nothing. The
boxes are ticked for one throw and never saved.

The card is the one the system uses for every other roll, with the verdict and
the target it was read against, `Success (14+)`, and the book's condition on the
throw under it. A throw on a shared compendium item says so instead of scoring
itself, because there is no character to read its ladder against.

A throw the Judges see always rolls blind. On a throw that succeeds low, a
positive modifier typed on the board makes it harder.

## Selections

Some proficiencies are not finished until you say WHICH: a weapon group, a
fighting style, a manoeuvre, a discipline. On the ability's sheet:

1. Open the **Classification** tab. Pick **Weapon Proficiency** under **Category**. Tick **Axes**.
2. Type `Axes, Sword` under **Other selections**.

   ![](../releases/v3.9.0/combat-trickery.png)

   *The category, and the selections a grant reads.*

The ability's name follows the pick, and the matching proficiency pill lights.

**The open families**, Art/Craft, Profession, Labor and Performance, show no boxes
until your Revised Rulebook's rules tables are imported
([the importer guide](importer.md#rules-tables)); until then, and for a pick the
book does not list, the line under the boxes takes it.

The closed families — Weapon Focus, fighting styles, Combat Trickery,
Elementalism — take no additions, because each entry drives a rule the module
resolves and an extra fighting style would be a box that changes nothing.
Martial Training takes its boxes from the martial options your import read,
one per option. Languages are not on this list either: they are documents you
fill slots with, not words you tick.

### Fill an open language slot

On the ability **Languages (open)**, which a character is given with their class:

1. Open the **Mechanics** tab. Press **Add a language**. Type `Reed tongue` under **…or name one**. Press **Confirm**. You see **Reed tongue**.

   ![](../releases/v4.10.1/abilities-language-slots.png)

   *The open slots a character still has, and the tongue one of them bought — a
   real language document on the character.*

### Weapon proficiency and other picks

**Weapon proficiency** offers *Any weapon*, *All missile weapons* and one box per
melee size beside the weapon groups. A single weapon is a name in the line and
stays as typed, because a box is a whole group.

Fighting styles list the ones the combat rules resolve. A style the rules
cannot place would be a choice that grants nothing, so it is not offered.

## Common problems

**A shared world item shows a ladder instead of a number.** It has no owner to
resolve against, so it presents the ladder itself. That is correct.

**My roll target is 0.** An ability whose roll sits at the schema defaults (`1d20`,
target 0) makes no throw — those are field initials, not a throw anyone entered.
