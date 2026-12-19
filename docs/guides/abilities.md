# Proficiencies and class powers

The system's own `ability` item, given a real model: several throws instead of
one, targets that scale with level or rank, and selections that light up the
matching proficiency pills.

![](../releases/v3.0.0/ability-sheet.png)

*An ability item's sheet, with its rolls and mechanics.*

## The sheet

Beyond core's fields, an **ability** item's sheet carries two tabs:

- **Mechanics** — *Classification* (category, general or class, times taken and
  the **Selections** a proficiency of this category can take), *Imported
  mechanics*, what the ability does as read from your book, and below it the
  system's own Active Effects, folded in rather than kept in a separate tab.
  See *What the imported modifiers do* below.
- **Rolls** — every throw the ability makes.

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

![](../releases/v11.14.0/abilities-typed-modifiers.png)

*An imported fighting style's Mechanics tab: each modifier row marked
"applied when met", with its Start button for a quick effect.*

The same goes for the limits, mishaps and falls a row names (*a use limit*,
*a mishap*) and the condition on a reroll, sense, capability or companion
row. A row that belongs to one of the ability's throws carries a second chip
naming it (*Lockpicking only*); it modifies that throw on the Rolls tab and no
other.

![](../releases/v11.14.0/abilities-conditions.png)

*A proficiency's Mechanics tab: a modifier read elsewhere, labelled with the
kind of condition and its page, and outcome rows each naming the throw they
belong to.*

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

**Armour Training** raises the armour rungs on the character's Stats tab by its
row's step for each rank. One with no imported step shows no figure and adds
nothing until it has a Modifies row with Domain *Armor*.

### Add or correct a row

On a GM seat, on the ability's sheet:

1. Open the **Mechanics** tab. Press **Add a row**. Pick **Modifier** under **Kind**.
2. Type `initiative` under **Target**. Type `1` under **Value**. Press **Close Window**.
3. Press **Edit this row** on **Initiative**. Type `2` under **Value**. Press **Close Window**.

Edits save as you make them. A repair of the ability from your book reads every
row again, so a row you changed returns to what the page prints
([Managing imports](importer.md#managing-imports)).

### Put a modifier on as an effect

For a row the sheet does not apply by itself. On the character's own copy of the
ability:

1. Open the **Mechanics** tab. Press **Start** on **Initiative**. You see **effect on**.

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

On the character's sheet:

1. Open the **Abilities** tab. Press **General proficiency**.
2. Press **Blank**. You see **New general proficiency**.

Where the world has imported proficiencies, the window offers the general list, or
the class's own from **Class proficiency**, beside *Blank*.

![](../releases/v3.3.0/classes-category-tabs.png)

*The ability list's filter bar: all, fighting, thief skills, general, class, powers, racial.*

## Multiple rolls

Core stores **one** roll per ability. This module owns the ability roll path
and routes every way into a roll — the sheet's proficiency row, a chat card
button, `item.use()`, a hotbar macro — to the same place. Add as many throws
as the ability has; they all work from everywhere, and the Rolls tab lists all
of them.

![](../releases/v3.4.0/abilities-throws.png)

*Every throw an ability offers, each rolling its own.*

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

A *Breakpoints* step holds until the next one begins, so it takes one for each
point where the printed number changes. *Per Level* moves down where a target gets
easier. *Progression* is for a throw rated off another class's table, read at a
fraction of the character's level.

![](../releases/v4.8.0/abilities-ladder-picker.png)

*A progression throw naming a ladder the class publishes, beside the
attack-throw default.*

## Show an ability to the table

A power that grants a bonus rather than a throw posts its card, with its
description. On the character's sheet:

1. Open the **Abilities** tab. Press **Show** on **Tracking**. The chat shows **Tracking**.

Dragged to the hotbar, an ability that makes no throw posts the same card.

## Roll a throw

On the character's sheet:

1. Open the **Abilities** tab. Press **Roll** on **Tracking**.
2. Type `2` under **Situational modifier**. Press **Roll**. The chat shows **Tracking**.

The card is the one the system uses for every other roll, with the verdict and
the target it was read against, `Success (14+)`, and the book's condition on the
throw under it. A throw on a shared compendium item says so instead of scoring
itself, because there is no character to read its ladder against.

![](../releases/v3.7.0/abilities-throw-card.png)

*A throw posted on the system's own card: banner, portrait, condition, verdict.*

Holding Shift, or whichever key the system's skip-dialog setting names, rolls at
once. A throw the Judges see always rolls blind, and the window says so instead of
asking. On a throw that succeeds low, a positive modifier makes it harder.

![](../releases/v8.2.0/abilities-roll-dialog.png)

*What a click on a throw asks: a situational modifier and who sees the roll.*

![](../releases/v8.2.0/abilities-roll-card.png)

*The card it posts: the natural die, what was added and the total, above the
dice.*

## Selections

Some proficiencies are not finished until you say WHICH: a weapon group, a
fighting style, a manoeuvre, a discipline. On the ability's sheet:

1. Open the **Mechanics** tab. Pick **Weapon Proficiency** under **Category**. Tick **Axes**.
2. Type `Axes, Sword` under **Other selections**.

The ability's name follows the pick, and the matching proficiency pill lights.

![](../releases/v3.9.0/combat-trickery.png)

*A proficiency's Mechanics tab: classification, the selections a grant reads,
and its Active Effects.*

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

![](../releases/v4.10.1/abilities-language-slots.png)

*The open slots a character still has, and the tongue one of them bought — a
real language document on the character.*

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
